import { isDeepStrictEqual } from "node:util";
import { fail } from "./errors.mjs";
import { isSingleEmoji } from "./emoji.mjs";
import { adult, user } from "./permissions.mjs";
import { calendarDate } from "./completion-policy.mjs";
import {
  addDays,
  board,
  boardDays,
  checkProblem,
  dayState,
  validateSchedule,
} from "./habit-rules.mjs";

const MODULE = "habits",
  // Far more than anyone tracks; they only stop a runaway script.
  MOST_HABITS = 200,
  MOST_SUGGESTIONS = 20,
  ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  PATH =
    /^\/api\/habits(?:\/([0-9a-f-]{36})(?:\/(accept|decline|pause|resume|archive|restore|check))?)?$/i,
  HISTORY = `h.*,h.started_on::text AS started_on,
    (SELECT jsonb_agg(jsonb_build_object('from',s.from_day::text,'schedule',s.schedule) ORDER BY s.from_day) FROM habit_schedules s WHERE s.habit_id=h.id) AS schedules,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('from',p.from_day::text,'until',p.until_day::text) ORDER BY p.from_day) FROM habit_pauses p WHERE p.habit_id=h.id),'[]') AS pauses,
    COALESCE((SELECT jsonb_object_agg(d.day::text,d.state) FROM habit_days d WHERE d.habit_id=h.id),'{}') AS records`,
  // Which step each action takes a habit through.
  STEPS = {
    accept: ["suggested"],
    decline: ["suggested"],
    pause: ["active"],
    resume: ["paused"],
    archive: ["active", "paused"],
    restore: ["archived"],
  };

const isId = (v) => typeof v === "string" && ID.test(v),
  history = (row) => ({
    startedOn: row.started_on,
    schedules: row.schedules,
    pauses: row.pauses,
    records: row.records,
  });

/** What someone typed about a habit. */
function details(b) {
  const title = typeof b.title === "string" ? b.title.trim() : "";
  if (!title || title.length > 120)
    fail(400, "Give the habit a name of up to 120 characters.");
  const emoji = b.emoji || "";
  if (emoji && !isSingleEmoji(emoji)) fail(400, "Choose a single emoji.");
  return { title, emoji, schedule: validateSchedule(b.schedule) };
}
function sharing(value) {
  if (typeof value !== "boolean")
    fail(400, "Choose whether to share this habit.");
  return value;
}

export function habitService({ pool, tx }) {
  const q = (s, a) => pool.query(s, a);

  /** Habits are only for someone signed in to their own account: a PIN opens
   *  a profile on a screen that everybody uses. */
  async function guard(auth) {
    const me = user(auth);
    // A child with only a PIN has a personal session too, but others know the PIN.
    if (auth.kind !== "personal" || !me.email)
      fail(403, "Sign in to your own account to use habits.");
    if (me.allowed_modules && !me.allowed_modules.includes(MODULE))
      fail(403, "This module is not enabled for your account.");
    const settings =
      (await q("SELECT settings FROM household WHERE id=1")).rows[0]
        ?.settings || {};
    // Off unless the household's list names it, so an update never adds it.
    if (!settings.modules?.includes(MODULE))
      fail(403, "This module is disabled.");
    return { me, today: calendarDate(new Date(), settings.timezone || "UTC") };
  }

  /** People who could open a suggestion. A child with only a PIN cannot. */
  const reachable = async (me, c = pool) =>
    (
      await c.query(
        `SELECT id,name FROM members WHERE id<>$1 AND disabled_at IS NULL AND email IS NOT NULL
          AND (allowed_modules IS NULL OR $2=ANY(allowed_modules)) ORDER BY created_at`,
        [me.id, MODULE],
      )
    ).rows;

  /** The owner's own habit, locked until the change is saved. Other people get
   *  the same answer for a private habit as for one that does not exist. */
  async function own(c, me, id) {
    const row = (
      await c.query("SELECT * FROM habits WHERE id=$1 FOR UPDATE", [id])
    ).rows[0];
    if (row?.shared && row.owner_id !== me.id && row.status !== "archived")
      fail(403, "Only the owner can change this habit.");
    if (!row || row.owner_id !== me.id) fail(404, "Habit not found.");
    return row;
  }
  // Read after the lock, so it includes what another device just saved.
  const withHistory = async (c, id) =>
    (await c.query(`SELECT ${HISTORY} FROM habits h WHERE h.id=$1`, [id]))
      .rows[0];
  function current(row, version) {
    if (row.version !== version)
      fail(409, "This habit changed on another device. Open it again.");
  }

  async function list(me, today, params) {
    const day = params.get("date") || today,
      days = boardDays(params.get("view") || "week", day),
      { rows } = await q(
        `SELECT ${HISTORY} FROM habits h JOIN members m ON m.id=h.owner_id
         WHERE h.owner_id=$1 OR (h.shared AND h.status IN ('active','paused')
          AND m.disabled_at IS NULL AND (m.allowed_modules IS NULL OR $2=ANY(m.allowed_modules)))
         ORDER BY h.created_at,h.id`,
        [me.id, MODULE],
      ),
      sent = (
        await q(
          "SELECT id,owner_id,title,emoji FROM habits WHERE suggested_by=$1 AND status='suggested' ORDER BY created_at,id",
          [me.id],
        )
      ).rows,
      shown = (row) => ({
        id: row.id,
        owner_id: row.owner_id,
        title: row.title,
        emoji: row.emoji,
        status: row.status,
        schedule: row.schedules.at(-1).schedule,
        ...board(history(row), days, today),
      }),
      mine = rows.filter((r) => r.owner_id === me.id);
    return {
      today,
      mine: mine
        .filter((r) => r.status !== "suggested")
        .map((r) => ({
          ...shown(r),
          shared: r.shared,
          version: r.version,
          // Whatever board is open, these are the days that can be changed.
          recent: [today, addDays(today, -1)].map((day) => ({
            day,
            state: dayState(history(r), day, today),
            open:
              r.status !== "archived" && !checkProblem(history(r), day, today),
          })),
        })),
      suggestions: mine
        .filter((r) => r.status === "suggested")
        .map((r) => ({
          id: r.id,
          title: r.title,
          emoji: r.emoji,
          schedule: r.schedules.at(-1).schedule,
          suggested_by: r.suggested_by,
          version: r.version,
        })),
      shared: rows.filter((r) => r.owner_id !== me.id).map(shown),
      // Only that it waits. What someone answered is up to them to tell.
      sent,
      people: me.role === "child" ? [] : await reachable(me),
    };
  }

  async function add(auth, me, today, b) {
    if (!isId(b.id)) fail(400, "Invalid habit.");
    const ownerId = b.memberId || me.id,
      suggestion = ownerId !== me.id;
    if (suggestion) {
      adult(auth);
      if (!isId(ownerId)) fail(400, "Choose a member.");
    }
    const { title, emoji, schedule } = details(b),
      shared = suggestion ? false : sharing(b.shared ?? false);
    // A repeated request, such as after a lost connection, adds nothing.
    const repeated = async (c) => {
      const prior = (await c.query("SELECT * FROM habits WHERE id=$1", [b.id]))
        .rows[0];
      if (!prior) return null;
      if (
        prior.owner_id !== ownerId ||
        prior.suggested_by !== (suggestion ? me.id : null)
      )
        fail(409, "This item identifier is already in use.");
      return { id: b.id, duplicate: true };
    };
    return tx(async (c) => {
      const before = await repeated(c);
      if (before) return before;
      if (
        suggestion &&
        !(await reachable(me, c)).some((person) => person.id === ownerId)
      )
        fail(400, "Choose someone who can use habits in their own account.");
      const { count } = (
        await c.query(
          "SELECT count(*)::int AS count FROM habits WHERE owner_id=$1 AND (status='suggested')=$2",
          [ownerId, suggestion],
        )
      ).rows[0];
      if (count >= (suggestion ? MOST_SUGGESTIONS : MOST_HABITS))
        fail(
          400,
          suggestion
            ? "This person has enough suggestions to answer first."
            : "You have reached the limit of 200 habits.",
        );
      const saved = await c.query(
        `INSERT INTO habits(id,owner_id,suggested_by,title,emoji,shared,status,started_on)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO NOTHING`,
        [
          b.id,
          ownerId,
          suggestion ? me.id : null,
          title,
          emoji,
          shared,
          suggestion ? "suggested" : "active",
          suggestion ? null : today,
        ],
      );
      if (!saved.rowCount) return repeated(c);
      await c.query(
        "INSERT INTO habit_schedules(habit_id,from_day,schedule) VALUES($1,$2,$3)",
        [b.id, today, schedule],
      );
      return { id: b.id };
    });
  }

  const edit = (me, today, id, b) =>
    tx(async (c) => {
      const row = await own(c, me, id);
      current(row, b.version);
      if (row.status === "suggested")
        fail(409, "Accept this suggestion before you change it.");
      if (row.status === "archived")
        fail(409, "Restore this habit before you change it.");
      const { title, emoji, schedule } = details(b),
        shared = sharing(b.shared),
        latest = (await withHistory(c, id)).schedules.at(-1);
      if (!isDeepStrictEqual(latest.schedule, schedule))
        await c.query(
          `INSERT INTO habit_schedules(habit_id,from_day,schedule) VALUES($1,GREATEST($2::date,$3::date),$4)
           ON CONFLICT(habit_id,from_day) DO UPDATE SET schedule=excluded.schedule`,
          // A new household timezone can put today before the last change.
          [id, today, latest.from, schedule],
        );
      await c.query(
        "UPDATE habits SET title=$2,emoji=$3,shared=$4,version=version+1 WHERE id=$1",
        [id, title, emoji, shared],
      );
      return { ok: true };
    });

  const startPause = (c, id, today) =>
    c.query(
      `INSERT INTO habit_pauses(habit_id,from_day) VALUES($1,$2)
       ON CONFLICT(habit_id,from_day) DO UPDATE SET until_day=NULL`,
      [id, today],
    );
  async function endPause(c, id, today) {
    // Paused and resumed on the same day: as if nothing happened.
    await c.query(
      "DELETE FROM habit_pauses WHERE habit_id=$1 AND until_day IS NULL AND from_day>=$2",
      [id, today],
    );
    await c.query(
      "UPDATE habit_pauses SET until_day=$2 WHERE habit_id=$1 AND until_day IS NULL",
      [id, today],
    );
  }
  const step = (me, today, id, action, b) =>
    tx(async (c) => {
      const row = await own(c, me, id);
      current(row, b.version);
      if (!STEPS[action].includes(row.status))
        fail(409, "This habit changed on another device. Open it again.");
      if (action === "decline") {
        await c.query("DELETE FROM habits WHERE id=$1", [id]);
        return { ok: true };
      }
      if (action === "accept")
        await c.query(
          "UPDATE habit_schedules SET from_day=$2 WHERE habit_id=$1",
          [id, today],
        );
      // An archived habit is not tracked, so its days count as paused.
      if (["pause", "archive"].includes(action) && row.status === "active")
        await startPause(c, id, today);
      if (["resume", "restore"].includes(action)) await endPause(c, id, today);
      await c.query(
        "UPDATE habits SET status=$2,started_on=COALESCE(started_on,$3::date),version=version+1 WHERE id=$1",
        [
          id,
          { pause: "paused", archive: "archived" }[action] || "active",
          today,
        ],
      );
      return { ok: true };
    });

  /** Sets one day to done or skipped, or clears it with null. */
  const check = (me, today, id, b) =>
    tx(async (c) => {
      const row = await own(c, me, id);
      if (![null, "done", "skipped"].includes(b.state))
        fail(400, "Choose done, skipped or neither.");
      if (row.status === "suggested")
        fail(409, "Accept this suggestion before you check in.");
      if (row.status === "archived")
        fail(409, "Restore this habit before you check in.");
      const problem = checkProblem(
        history(await withHistory(c, id)),
        b.day,
        today,
      );
      if (problem) fail(400, problem);
      if (b.state)
        await c.query(
          `INSERT INTO habit_days(habit_id,day,state) VALUES($1,$2,$3)
           ON CONFLICT(habit_id,day) DO UPDATE SET state=excluded.state`,
          [id, b.day, b.state],
        );
      else
        await c.query("DELETE FROM habit_days WHERE habit_id=$1 AND day=$2", [
          id,
          b.day,
        ]);
      return { ok: true };
    });

  /** Answers /api/habits requests; null means the path is not ours. */
  async function route(req, auth, path, b) {
    const match = path.match(PATH);
    if (!match) return null;
    const { me, today } = await guard(auth),
      [, id, action] = match,
      { method } = req;
    if (id && !isId(id)) fail(404, "Habit not found.");
    if (!id && method === "GET")
      return list(me, today, new URL(req.url, "http://local").searchParams);
    if (!id && method === "POST") return add(auth, me, today, b);
    if (id && !action && method === "PATCH") return edit(me, today, id, b);
    if (action === "check" && method === "PUT") return check(me, today, id, b);
    if (action && action !== "check" && method === "POST")
      return step(me, today, id, action, b);
    return null;
  }

  /** One member's own habits with their whole history. */
  const exported = async (memberId) =>
    (
      await q(
        `SELECT ${HISTORY} FROM habits h WHERE h.owner_id=$1 ORDER BY h.created_at,h.id`,
        [memberId],
      )
    ).rows;
  return { route, exported };
}
