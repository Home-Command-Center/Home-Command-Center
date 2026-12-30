import { isDeepStrictEqual } from "node:util";
import sharp from "sharp";
import { fail } from "./errors.mjs";
import { adult, user } from "./permissions.mjs";
import { calendarDate } from "./completion-policy.mjs";
import { reaches, validateMark } from "./achievement-rules.mjs";

const PAGE = 20,
  PHOTO_BYTES = 800000,
  // Base64 of the largest photo, with a little room.
  PHOTO_TEXT = 1070000,
  ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  PATH =
    /^\/api\/achievements(?:\/([0-9a-f-]{36})(?:\/(withdraw|review|photo))?)?$/i,
  EARNED = "Stars were already given for this goal.",
  FIELDS = `a.id,a.goal_id,g.data->>'title' AS goal_title,a.member_id,a.added_by,a.mark,a.corrected_mark,a.needed,a.stars,a.counts,
    a.tested_on::text AS tested_on,a.note,a.review_note,a.status,a.reviewed_by,a.reviewed_at,a.created_at,a.version,
    EXISTS(SELECT 1 FROM achievement_photos p WHERE p.result_id=a.id) AS has_photo`,
  FROM = "FROM achievement_results a JOIN resources g ON g.id=a.goal_id";

const isId = (v) => typeof v === "string" && ID.test(v),
  note = (v) => (typeof v === "string" ? v.trim().slice(0, 500) : "");

/** Marks and photos are only for someone signed in to their own account. */
function personal(auth) {
  const member = user(auth);
  if (auth.kind !== "personal")
    fail(403, "Sign in to your own account to use school achievements.");
  return member;
}

/** Re-saves a photo upright and whole, without location or camera details. */
export async function normalizePhoto(input) {
  if (!input.length || input.length > PHOTO_BYTES)
    fail(400, "Choose a photo under 800 KB after resizing.");
  try {
    const image = sharp(input, { limitInputPixels: 16000000, animated: false }),
      { format } = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(format))
      fail(400, "Use a JPEG, PNG or WebP photo.");
    image
      .rotate()
      .resize(1600, 1600, { fit: "inside", withoutEnlargement: true });
    for (const quality of [82, 65, 45]) {
      const output = await image.clone().webp({ quality }).toBuffer();
      if (output.length <= PHOTO_BYTES) return output;
    }
    fail(400, "This photo is too detailed. Choose a smaller one.");
  } catch (error) {
    if (error.status) throw error;
    fail(
      400,
      "This photo could not be processed. Use a JPEG, PNG or WebP image.",
    );
  }
}
/** A new photo to store, null to remove it, or undefined to leave it alone. */
async function photoFrom(value) {
  if (value === undefined || value === null) return value;
  if (
    typeof value !== "string" ||
    value.length > PHOTO_TEXT ||
    value.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    fail(400, "Invalid photo.");
  return normalizePhoto(Buffer.from(value, "base64"));
}

/** A page starts after one result: waiting or not, when it was saved, its id. */
function position(before) {
  if (before === null) return null;
  const [waiting, time, id, ...rest] = before.split(","),
    ms = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time || "")
      ? Date.parse(time)
      : NaN;
  if (
    !["0", "1"].includes(waiting) ||
    !Number.isFinite(ms) ||
    new Date(ms).toISOString().slice(0, 19) !== time.slice(0, 19) ||
    !isId(id) ||
    rest.length
  )
    fail(400, "Invalid results page.");
  return [waiting === "1", time, id];
}

export function achievementService({ pool, tx, enabled }) {
  const q = (s, a) => pool.query(s, a);

  /** Goals are kept by adults in their own account, for children only. */
  async function guardGoal(auth, data) {
    personal(auth);
    adult(auth);
    if (data?.assignee) await child(data.assignee);
  }
  async function child(id) {
    const found =
      isId(id) &&
      (
        await q(
          "SELECT 1 FROM members WHERE id=$1 AND role='child' AND disabled_at IS NULL",
          [id],
        )
      ).rowCount;
    if (!found) fail(400, "Choose a child.");
  }
  async function testDate(value) {
    const ms = /^\d{4}-\d{2}-\d{2}$/.test(value || "")
      ? Date.parse(value + "T00:00:00Z")
      : NaN;
    if (
      !Number.isFinite(ms) ||
      new Date(ms).toISOString().slice(0, 10) !== value
    )
      fail(400, "Choose the date of the test.");
    const { settings } = (await q("SELECT settings FROM household WHERE id=1"))
      .rows[0];
    if (value > calendarDate(new Date(), settings.timezone || "UTC"))
      fail(400, "The test date cannot be in the future.");
    return value;
  }
  const alreadyEarned = async (goalId, memberId) =>
    (
      await q(
        "SELECT 1 FROM completions WHERE resource_id=$1 AND member_id=$2 AND period='achieved'",
        [goalId, memberId],
      )
    ).rowCount > 0;

  /** One result, for its child or an adult. Locked when `c` is a transaction. */
  async function result(id, me, c) {
    const row = (
      await (c || pool).query(
        `SELECT * FROM achievement_results WHERE id=$1${c ? " FOR UPDATE" : ""}`,
        [id],
      )
    ).rows[0];
    if (!row || (me.role === "child" && row.member_id !== me.id))
      fail(404, "Result not found.");
    return row;
  }
  function open(row, version, ...statuses) {
    if (!statuses.includes(row.status))
      fail(409, "This result was already reviewed or withdrawn.");
    if (row.version !== version)
      fail(409, "This result changed on another device. Open it again.");
  }
  /** The child's own words stay theirs: adults change only what adults added. */
  function changeable(row, me) {
    if (row.member_id !== me.id && row.added_by === row.member_id)
      fail(403, "Send this result back so the child can change it.");
  }
  async function savePhoto(c, id, photo) {
    if (photo === undefined) return;
    await c.query("DELETE FROM achievement_photos WHERE result_id=$1", [id]);
    if (photo)
      await c.query(
        "INSERT INTO achievement_photos(result_id,image) VALUES($1,$2)",
        [id, photo],
      );
  }

  async function list(me, params) {
    const isAdult = me.role !== "child",
      asked = params.get("member"),
      from = position(params.get("before"));
    if (asked !== null && !isId(asked)) fail(400, "Choose a member.");
    const goals = (
      await q(
        `SELECT g.*,COALESCE((SELECT jsonb_agg(c.member_id) FROM completions c WHERE c.resource_id=g.id AND c.period='achieved' AND ($1::uuid IS NULL OR c.member_id=$1)),'[]') AS earned_by
         FROM resources g WHERE g.kind='goal' AND g.archived_at IS NULL
          AND ($1::uuid IS NULL OR COALESCE(g.data->>'assignee','') IN ('',$1::text))
         ORDER BY lower(g.data->>'title'),g.id`,
        [isAdult ? null : me.id],
      )
    ).rows;
    const values = [PAGE + 1],
      where = ["a.status<>'withdrawn'"],
      bind = (v) => "$" + values.push(v);
    if (!isAdult) where.push("a.member_id=" + bind(me.id));
    if (asked) where.push("a.member_id=" + bind(asked));
    // Adults see what waits for them first; children see the newest first.
    const first = isAdult ? "(a.status='waiting')," : "";
    if (from)
      where.push(
        `(${first}a.created_at,a.id)<(${isAdult ? bind(from[0]) + "::boolean," : ""}${bind(from[1])}::timestamptz,${bind(from[2])}::uuid)`,
      );
    const { rows } = await q(
      `SELECT ${FIELDS},to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS exact_time
       ${FROM} WHERE ${where.join(" AND ")}
       ORDER BY ${isAdult ? "(a.status='waiting') DESC," : ""}a.created_at DESC,a.id DESC LIMIT $1`,
      values,
    );
    const page = rows.slice(0, PAGE),
      last = page.at(-1);
    return {
      goals,
      results: page.map(({ exact_time, ...r }) => r),
      next:
        rows.length > PAGE
          ? [Number(last.status === "waiting"), last.exact_time, last.id].join()
          : null,
    };
  }

  async function add(me, b) {
    const memberId = me.role === "child" ? b.memberId || me.id : b.memberId;
    if (!isId(b.id)) fail(400, "Invalid result.");
    if (me.role === "child" && memberId !== me.id)
      fail(403, "Add only your own results.");
    // A repeated request, such as after a lost connection, adds nothing.
    const prior = (await q(`SELECT ${FIELDS} ${FROM} WHERE a.id=$1`, [b.id]))
      .rows[0];
    if (prior) {
      if (prior.added_by !== me.id)
        fail(409, "This item identifier is already in use.");
      if (
        prior.goal_id !== b.goalId ||
        prior.member_id !== memberId ||
        prior.tested_on !== b.testedOn ||
        prior.note !== note(b.note) ||
        prior.has_photo !== !!b.image ||
        !isDeepStrictEqual(prior.mark, validateMark(b.mark, prior.needed))
      )
        fail(409, "This result was already sent. Open it to make changes.");
      return { id: prior.id, duplicate: true };
    }
    await child(memberId);
    const goal =
      isId(b.goalId) &&
      (
        await q(
          "SELECT id,data FROM resources WHERE id=$1 AND kind='goal' AND archived_at IS NULL",
          [b.goalId],
        )
      ).rows[0];
    if (!goal || (goal.data.assignee && goal.data.assignee !== memberId))
      fail(404, "Goal not found.");
    const { needed, stars, counts } = goal.data,
      mark = validateMark(b.mark, needed),
      testedOn = await testDate(b.testedOn);
    if (counts === "once" && (await alreadyEarned(goal.id, memberId)))
      fail(409, EARNED);
    const photo = await photoFrom(b.image);
    await tx(async (c) => {
      const saved = await c.query(
        `INSERT INTO achievement_results(id,goal_id,member_id,added_by,mark,needed,stars,counts,tested_on,note)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO NOTHING`,
        [
          b.id,
          goal.id,
          memberId,
          me.id,
          mark,
          needed,
          stars,
          counts,
          testedOn,
          note(b.note),
        ],
      );
      if (saved.rowCount) await savePhoto(c, b.id, photo);
    });
    return { id: b.id };
  }

  async function edit(me, id, b) {
    const before = await result(id, me);
    changeable(before, me);
    open(before, b.version, "waiting", "returned");
    const mark = validateMark(b.mark, before.needed),
      testedOn = await testDate(b.testedOn),
      photo = await photoFrom(b.image);
    return tx(async (c) => {
      open(await result(id, me, c), b.version, "waiting", "returned");
      await c.query(
        "UPDATE achievement_results SET mark=$2,tested_on=$3,note=$4,review_note='',status='waiting',reviewed_by=NULL,reviewed_at=NULL,version=version+1 WHERE id=$1",
        [id, mark, testedOn, note(b.note)],
      );
      await savePhoto(c, id, photo);
      return { ok: true };
    });
  }

  const withdraw = (me, id, b) =>
    tx(async (c) => {
      const row = await result(id, me, c);
      changeable(row, me);
      open(row, b.version, "waiting", "returned");
      await c.query(
        "UPDATE achievement_results SET status='withdrawn',version=version+1 WHERE id=$1",
        [id],
      );
      await savePhoto(c, id, null);
      return { ok: true };
    });

  function review(auth, id, b) {
    const me = adult(auth);
    if (!["approve", "return"].includes(b.action))
      fail(400, "Approve this result or send it back.");
    if (b.action === "return" && !note(b.note))
      fail(400, "Say what needs to change.");
    return tx(async (c) => {
      const row = await result(id, me, c);
      if (row.member_id === me.id)
        fail(403, "Another adult must review your own result.");
      open(row, b.version, "waiting");
      const approve = b.action === "approve",
        sent =
          approve && b.mark !== undefined
            ? validateMark(b.mark, row.needed)
            : row.mark,
        corrected = isDeepStrictEqual(sent, row.mark) ? null : sent;
      if (approve) {
        if (reaches(sent, row.needed) === false)
          fail(400, "This mark is below the goal.");
        // The unique period is what stops a second award.
        const star = await c.query(
          "INSERT INTO completions(id,resource_id,member_id,period,stars) VALUES(gen_random_uuid(),$1,$2,$3,$4) ON CONFLICT(resource_id,member_id,period) DO NOTHING",
          [
            row.goal_id,
            row.member_id,
            row.counts === "once" ? "achieved" : row.id,
            row.stars,
          ],
        );
        if (!star.rowCount) fail(409, EARNED);
      }
      await c.query(
        "UPDATE achievement_results SET status=$2,corrected_mark=$3,review_note=$4,reviewed_by=$5,reviewed_at=now(),version=version+1 WHERE id=$1",
        [id, approve ? "approved" : "returned", corrected, note(b.note), me.id],
      );
      return { ok: true, stars: approve ? row.stars : 0 };
    });
  }

  async function photo(auth, me, id, method) {
    if (method === "DELETE") adult(auth);
    await result(id, me);
    if (method === "DELETE") {
      await q("DELETE FROM achievement_photos WHERE result_id=$1", [id]);
      return { ok: true };
    }
    const row = (
      await q("SELECT image FROM achievement_photos WHERE result_id=$1", [id])
    ).rows[0];
    if (!row) fail(404, "This result has no photo.");
    return { binary: { bytes: row.image, type: "image/webp" } };
  }

  /** Answers /api/achievements requests; null means the path is not ours. */
  async function route(req, auth, path, b) {
    const match = path.match(PATH);
    if (!match) return null;
    const me = personal(auth),
      [, id, action] = match,
      { method } = req;
    await enabled("reward", auth);
    if (!id && method === "GET")
      return list(me, new URL(req.url, "http://local").searchParams);
    if (!id && method === "POST") return add(me, b);
    if (id && !action && method === "PATCH") return edit(me, id, b);
    if (action === "withdraw" && method === "POST") return withdraw(me, id, b);
    if (action === "review" && method === "POST") return review(auth, id, b);
    if (action === "photo" && ["GET", "DELETE"].includes(method))
      return photo(auth, me, id, method);
    return null;
  }

  /** Everything about one member's results, photos included. */
  async function exported(memberId) {
    const { rows } = await q(
      `SELECT ${FIELDS},encode((SELECT image FROM achievement_photos p WHERE p.result_id=a.id),'base64') AS photo ${FROM} WHERE a.member_id=$1 ORDER BY a.created_at`,
      [memberId],
    );
    return rows;
  }
  return { guardGoal, route, exported };
}
