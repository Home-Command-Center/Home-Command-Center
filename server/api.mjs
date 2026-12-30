import { THEME_IDS, allowedThemes, resolveTheme } from "./theme-ids.mjs";
import { avatarService } from "./avatars.mjs";
import { isSingleEmoji } from "./emoji.mjs";
import { weatherService } from "./weather.mjs";
import { accountRoutes } from "./accounts.mjs";
import {
  completionDate,
  calendarDate,
  validateDays,
  dayAllowed,
} from "./completion-policy.mjs";
import { recentCompletions, starPage, starsSince } from "./stars.mjs";
import { createSessions } from "./sessions.mjs";
import {
  environmentChecks,
  saveSetupDraft,
  saveSetupProgress,
  setupDraft,
  setupProgress,
  validSetupToken,
} from "./setup.mjs";
import { backupService } from "./backups.mjs";
import { user, adult, admin, sensitive } from "./permissions.mjs";
import { fail } from "./errors.mjs";
import { achievementService } from "./achievements.mjs";
import { habitService } from "./habits.mjs";
import { childService } from "./children.mjs";
import { validateNight } from "./night-rules.mjs";
import { cancelResetLinks, recoveryService } from "./recovery.mjs";
import { statusDate, validatePackage } from "./package-rules.mjs";
import { validateNeeded } from "./achievement-rules.mjs";
export { fail } from "./errors.mjs";
import { calendarService, eventKey, providerConfig } from "./calendars.mjs";
import { randomUUID } from "node:crypto";
import {
  token,
  digest,
  hashPassword,
  verifyPassword,
  cookie,
  sessionCookie,
  rateLimit,
} from "./auth.mjs";
export const MODULES = [
  "calendar",
  "routines",
  "chores",
  "habits",
  "meals",
  "lists",
  "packages",
  "rewards",
  "notes",
  "vault",
];
const mapping = {
  event: "calendar",
  routine: "routines",
  chore: "chores",
  meal: "meals",
  list: "lists",
  reward: "rewards",
  note: "notes",
  reminder: "calendar",
  goal: "rewards",
  package: "packages",
};
const text = (v, max = 200) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
const uuid = (v) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    v,
  );
function password(v) {
  if (typeof v !== "string" || v.length < 12 || v.length > 256)
    fail(400, "Use a password between 12 and 256 characters.");
  return v;
}
function email(v) {
  v = text(v).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))
    fail(400, "Enter a valid email address.");
  return v;
}
export function validateResource(kind, input) {
  if (!Object.hasOwn(mapping, kind)) fail(400, "Unknown module.");
  if (!input || typeof input !== "object" || Array.isArray(input))
    fail(400, "Expected item details.");
  const d = structuredClone(input);
  d.title = text(d.title, 300);
  if (!d.title) fail(400, "A title is required.");
  if (JSON.stringify(d).length > 100000) fail(400, "This item is too large.");
  for (const field of ["body", "recipe", "location", "due"])
    if (d[field] !== undefined && typeof d[field] !== "string")
      fail(400, `Invalid ${field}.`);
  if (d.emoji === "" || d.emoji === null) delete d.emoji;
  if (d.emoji !== undefined && !isSingleEmoji(d.emoji))
    fail(400, "Choose a single emoji.");
  if (d.assignee && !uuid(d.assignee)) fail(400, "Choose a valid member.");
  if (
    d.participants &&
    (!Array.isArray(d.participants) || d.participants.some((p) => !uuid(p)))
  )
    fail(400, "Choose valid participants.");
  if (["chore", "routine"].includes(kind)) {
    d.stars = Number(d.stars || 0);
    if (!Number.isInteger(d.stars) || d.stars < 0 || d.stars > 100)
      fail(400, "Stars must be between 0 and 100.");
    if (!["daily", "weekly", "once", "days"].includes(d.repeat))
      d.repeat = "daily";
    if (d.repeat === "days") {
      d.days = validateDays(d.days);
      if (d.due && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.due))
        fail(400, "Choose a valid time, such as 08:00.");
    } else delete d.days;
  }
  if (kind === "package") return validatePackage(d);
  if (kind === "goal") {
    if (!Number.isInteger(d.stars) || d.stars < 1 || d.stars > 100)
      fail(400, "Stars must be between 1 and 100.");
    if (!["once", "every"].includes(d.counts))
      fail(400, "Choose whether the goal counts once or for every test.");
    d.needed = validateNeeded(d.needed);
  }
  if (kind === "reward") {
    d.cost = Number(d.cost);
    if (!Number.isInteger(d.cost) || d.cost < 1 || d.cost > 100000)
      fail(400, "Set a positive whole-number reward cost.");
  }
  if (kind === "routine") {
    if (!Array.isArray(d.steps) || !d.steps.length || d.steps.length > 50)
      fail(400, "Add 1–50 steps.");
    d.steps = d.steps.map((s) => text(s, 300));
    if (d.steps.some((s) => !s)) fail(400, "Steps cannot be empty.");
  }
  if (kind === "list") {
    if (!Array.isArray(d.items) || d.items.length > 500)
      fail(400, "Invalid list items.");
    if (d.items.some((i) => !i || typeof i !== "object" || !text(i.text, 500)))
      fail(400, "List items need text.");
    d.items = d.items.map((i) => ({
      id: uuid(i.id) ? i.id : randomUUID(),
      text: text(i.text, 500),
      done: !!i.done,
    }));
  }
  if (["event", "reminder"].includes(kind)) {
    if (d.allDay) {
      // Whole days are kept as dates; the end is the day after the last one.
      const day = (value) => {
          const t = Date.parse(value + "T00:00:00Z");
          return /^\d{4}-\d{2}-\d{2}$/.test(value || "") &&
            Number.isFinite(t) &&
            new Date(t).toISOString().slice(0, 10) === value
            ? t
            : NaN;
        },
        first = day(d.date),
        end = d.end ? day(String(d.end).slice(0, 10)) : first + 86400000;
      if (!Number.isFinite(first)) fail(400, "Choose a valid date.");
      if (!(end > first))
        fail(400, "The last day must not be before the first.");
      d.allDay = true;
      d.start = new Date(first).toISOString();
      d.end = new Date(end).toISOString();
    } else {
      delete d.allDay;
      delete d.date;
    }
    if (!d.start || !Number.isFinite(Date.parse(d.start)))
      fail(400, "Choose a valid start time.");
    if (
      d.end &&
      (!Number.isFinite(Date.parse(d.end)) ||
        Date.parse(d.end) < Date.parse(d.start))
    )
      fail(400, "End must be after start.");
    d.delivery = "local";
  }
  if (kind === "meal") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || ""))
      fail(400, "Choose a meal date.");
    if (
      d.slot !== undefined &&
      !["breakfast", "lunch", "dinner"].includes(d.slot)
    )
      fail(400, "Choose breakfast, lunch or dinner.");
  }
  return d;
}
export function completionPeriod(repeat, date, days) {
  const day = new Date(date + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== date
  )
    fail(400, "Invalid date.");
  if (repeat === "once") return "once";
  if (repeat === "days") dayAllowed(days, date);
  if (repeat === "weekly") {
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    return day.toISOString().slice(0, 10);
  }
  return date;
}
export function createApi(
  pool,
  {
    avatarTransport = fetch,
    weatherTransport = fetch,
    backups = backupService(pool),
  } = {},
) {
  const q = (s, a) => pool.query(s, a),
    calendars = calendarService(pool),
    accounts = accountRoutes(pool);
  async function tx(fn) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const r = await fn(c);
      await c.query("COMMIT");
      return r;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  const achievements = achievementService({ pool, tx, enabled });
  const habits = habitService({ pool, tx });
  const recovery = recoveryService({ pool, tx });
  const avatars = avatarService(pool, avatarTransport);
  const weather = weatherService(weatherTransport);
  const sessions = createSessions(pool),
    auth = sessions.authenticate,
    session = sessions.issue;
  const children = childService({ pool, tx, sessions, email, password });
  async function resource(id, a, write = false, includeArchived = false) {
    if (!uuid(id)) fail(404, "Item not found.");
    const r = (await q("SELECT * FROM resources WHERE id=$1", [id])).rows[0];
    if (
      !r ||
      (!includeArchived && r.archived_at) ||
      (r.visibility === "private" &&
        r.owner_id !== a?.member?.id &&
        !r.shares?.[a?.member?.id])
    )
      fail(404, "Item not found.");
    if (write) {
      const u = user(a);
      if (
        r.owner_id !== u.id &&
        r.shares?.[u.id] !== "edit" &&
        !(
          r.visibility === "household" &&
          (u.role !== "child" || r.kind === "list")
        )
      )
        fail(403, "Only the owner or an adult can edit this item.");
    }
    return r;
  }
  async function sharing(kind, visibility, shares, ownerId) {
    if (!["note", "list", "package"].includes(kind))
      return { visibility: "household", shares: {} };
    if (
      visibility !== undefined &&
      !["private", "household"].includes(visibility)
    )
      fail(400, "Choose private or household sharing.");
    if (
      shares !== undefined &&
      (!shares || typeof shares !== "object" || Array.isArray(shares))
    )
      fail(400, "Invalid sharing choices.");
    const selected = shares || {};
    if (
      Object.entries(selected).some(
        ([id, permission]) =>
          !uuid(id) || !["view", "edit"].includes(permission) || id === ownerId,
      )
    )
      fail(400, "Choose valid members and view/edit permission.");
    const ids = Object.keys(selected);
    if (ids.length > 1000) fail(400, "Too many sharing choices.");
    if (
      ids.length &&
      (
        await q(
          "SELECT id FROM members WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL",
          [ids],
        )
      ).rowCount !== ids.length
    )
      fail(400, "Shared member not found.");
    return {
      visibility: visibility || "private",
      shares: visibility === "household" ? {} : selected,
    };
  }
  /** Today's date for the household, whatever clock the device has. */
  const householdToday = async () =>
    calendarDate(
      new Date(),
      (
        await q(
          "SELECT settings->>'timezone' AS zone FROM household WHERE id=1",
        )
      ).rows[0]?.zone || "UTC",
    );
  async function enabled(kind, auth) {
    if (
      auth?.member?.allowed_modules &&
      !auth.member.allowed_modules.includes(mapping[kind] || kind)
    )
      fail(403, "This module is not enabled for your account.");
    const h = (await q("SELECT settings FROM household WHERE id=1")).rows[0];
    if (
      h?.settings.modules &&
      !h.settings.modules.includes(mapping[kind] || kind)
    )
      fail(403, "This module is disabled.");
  }
  async function membersExist(d) {
    const ids = [
      ...new Set([d.assignee, ...(d.participants || [])].filter(Boolean)),
    ];
    if (
      ids.length &&
      (
        await q(
          "SELECT id FROM members WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL",
          [ids],
        )
      ).rowCount !== ids.length
    )
      fail(400, "Member not found.");
  }
  return async (req, res, path, b) => {
    const method = req.method;
    let a = await auth(req);
    const calendarDisplay = a?.display?.display_mode === "calendar";
    if (
      calendarDisplay &&
      !["/api/bootstrap", "/api/status", "/api/display/mode"].includes(path) &&
      !(path === "/api/weather" && method === "GET") &&
      !/^\/api\/members\/[a-f0-9-]{36}\/avatar$/.test(path)
    )
      fail(
        403,
        "This device is locked to Calendar Display. An adult can change its mode with a PIN or password.",
      );
    if (
      path.startsWith("/api/oauth/") ||
      path.startsWith("/api/calendars") ||
      path === "/api/providers"
    ) {
      if (
        a?.member?.allowed_modules &&
        !a.member.allowed_modules.includes("calendar") &&
        b.purpose !== "login"
      )
        fail(403, "Calendar access is not enabled for your account.");
      if (
        a?.member &&
        !(
          path === "/api/providers" ||
          (path.startsWith("/api/oauth/") && b.purpose === "login") ||
          path.endsWith("/callback")
        )
      )
        sensitive(a);
      return calendars.route(req, res, path, b, a);
    }
    if (path === "/api/display/mode" && method === "POST") {
      if (!a) fail(401, "Register or sign in on this device first.");
      if (!["board", "calendar", "hub"].includes(b.mode))
        fail(400, "Choose a device mode.");
      const themeIds = THEME_IDS;
      if (
        b.theme !== undefined &&
        b.theme !== "" &&
        !themeIds.includes(b.theme)
      )
        fail(400, "Choose a built-in theme.");
      rateLimit("device-mode:" + req.socket.remoteAddress, 8);
      const actor = (
        await q(
          "SELECT id,password_hash,pin_hash FROM members WHERE role IN ('admin','adult') AND disabled_at IS NULL AND (id=$1 OR email=$2)",
          [
            uuid(b.memberId) ? b.memberId : null,
            b.memberId ? null : text(b.email).toLowerCase(),
          ],
        )
      ).rows[0];
      const withPin = b.pin !== undefined;
      if (withPin) {
        // Elsewhere a PIN would open another person's account.
        if (!a.display && (!actor || actor.id !== a.member?.id))
          fail(403, "Use the account password on this device.");
        if (!actor) fail(401, "PIN is incorrect.");
        await sessions.checkPin(res, actor.id, b.pin);
      } else if (
        typeof b.password !== "string" ||
        b.password.length > 256 ||
        !(await verifyPassword(b.password, actor?.password_hash))
      )
        fail(401, "The account or password is incorrect.");
      const settings =
        (await q("SELECT settings FROM household")).rows[0]?.settings || {};
      const deviceTheme = b.theme || resolveTheme(settings.theme);
      if (b.mode === "hub") {
        if (a.display)
          await q("DELETE FROM sessions WHERE token_hash=$1", [
            a.display.token_hash,
          ]);
        const cookies = await session(
          req,
          res,
          actor.id,
          "personal",
          deviceTheme,
          withPin,
        );
        res.setHeader("Set-Cookie", [
          ...cookies,
          sessionCookie(req, "", 0, "hcc_display"),
        ]);
      } else
        await sessions.lock(
          req,
          res,
          { ...a, member: { id: actor.id } },
          b.mode,
          deviceTheme,
          b.remember === "yes",
        );
      return { ok: true };
    }
    if (calendarDisplay)
      a = { ...a, kind: "display", member: null, sensitive: false };
    if (path === "/api/status" && method === "GET")
      return {
        setupRequired: !(await q("SELECT id FROM household")).rowCount,
        googleConfigured: providerConfig().google,
        // Only the template id, so the sign-in page can match the household.
        theme: resolveTheme(
          (await q("SELECT settings FROM household")).rows[0]?.settings?.theme,
        ),
      };
    if (path === "/api/setup/check" && method === "GET") {
      // Open to anyone until there is a household, because a wrong address
      // also stops the setup token from being sent.
      if ((await q("SELECT id FROM household")).rowCount) admin(a);
      const query = new URL(req.url, "http://localhost").searchParams;
      return {
        checks: environmentChecks({
          browserOrigin: query.get("origin"),
          browserTime: Number(query.get("time") || NaN),
          backups: await backups.ready(),
        }),
      };
    }
    if (path === "/api/setup/progress" && method === "PUT") {
      admin(a);
      await saveSetupProgress(pool, b);
      return { ok: true };
    }
    if (path === "/api/setup" || path.startsWith("/api/setup/")) {
      if (method !== "POST" && method !== "PUT") fail(404, "Not found.");
      if ((await q("SELECT id FROM household")).rowCount)
        fail(409, "Household is already set up.");
      if (!(await validSetupToken(pool, b.setupToken))) {
        // Only wrong tokens count, so correcting a form never locks anyone out.
        rateLimit("setup:" + req.socket.remoteAddress, 6);
        fail(
          403,
          "That setup token is not right. A restart makes a new one, so copy the latest from the server logs.",
        );
      }
    }
    if (path === "/api/setup/claim" && method === "POST")
      return setupDraft(pool);
    if (path === "/api/setup/draft" && method === "PUT") {
      await saveSetupDraft(pool, b.step, b.data);
      return { ok: true };
    }
    if (path === "/api/setup" && method === "POST") {
      const name = text(b.name),
        home = text(b.household),
        mail = email(b.email),
        hash = await hashPassword(password(b.password)),
        id = randomUUID();
      if (!name || !home) fail(400, "Enter your name and household name.");
      calendarDate(
        new Date(),
        typeof b.timezone === "string" ? b.timezone : "UTC",
      );
      await tx(async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(738201)");
        if ((await c.query("SELECT id FROM household")).rowCount)
          fail(409, "Household is already set up.");
        if (!(await validSetupToken(c, b.setupToken)))
          fail(403, "Setup token is invalid or has expired.");
        await c.query(
          "INSERT INTO household(id,name,settings) VALUES(1,$1,$2)",
          [
            home,
            {
              modules: MODULES,
              timezone: typeof b.timezone === "string" ? b.timezone : "UTC",
            },
          ],
        );
        await c.query(
          `INSERT INTO members(id,name,email,role,password_hash) VALUES($1,$2,$3,'admin',$4)`,
          [id, name, mail, hash],
        );
        await c.query("DELETE FROM installation_setup");
        await c.query("DELETE FROM setup_state");
        // The wizard carries on from here; other callers are finished.
        if (b.guided === true)
          await c.query("INSERT INTO setup_state(id,step) VALUES(1,'modules')");
      });
      await session(req, res, id);
      return { ok: true };
    }
    if (path === "/api/login" && method === "POST") {
      rateLimit("login:" + req.socket.remoteAddress);
      const u = (
        await q(
          "SELECT * FROM members WHERE email=$1 AND disabled_at IS NULL",
          [text(b.email).toLowerCase()],
        )
      ).rows[0];
      if (
        typeof b.password !== "string" ||
        b.password.length > 256 ||
        !(await verifyPassword(b.password, u?.password_hash))
      )
        fail(401, "Email or password is incorrect.");
      await session(req, res, u.id);
      return { ok: true };
    }
    if (path === "/api/join" && method === "POST") {
      rateLimit("join:" + req.socket.remoteAddress);
      const raw = text(b.token),
        mail = email(b.email),
        hash = await hashPassword(password(b.password)),
        id = randomUUID(),
        name = text(b.name);
      if (!name) fail(400, "Enter your name.");
      if (b.pin !== undefined && !/^\d{6,10}$/.test(b.pin))
        fail(400, "Use a PIN with 6–10 digits.");
      const pinHash = b.pin ? await hashPassword(b.pin) : null;
      await tx(async (c) => {
        const i = (
          await c.query(
            "SELECT * FROM invitations WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE",
            [digest(raw)],
          )
        ).rows[0];
        if (!i) fail(400, "Invitation is invalid or expired.");
        if (i.allowed_modules && !pinHash)
          fail(400, "Choose your own PIN to accept this invitation.");
        await c.query(
          "INSERT INTO members(id,name,email,role,password_hash,pin_hash,allowed_modules) VALUES($1,$2,$3,$4,$5,$6,$7)",
          [id, name, mail, i.role, hash, pinHash, i.allowed_modules],
        );
        await c.query(
          "UPDATE invitations SET used_at=now() WHERE token_hash=$1",
          [digest(raw)],
        );
      });
      await session(req, res, id);
      return { ok: true };
    }
    const recovered = await recovery.open(req, path, b);
    if (recovered) return recovered;
    const child = await children.open(req, res, path, b);
    if (child) return child;
    if (path === "/api/logout" && method === "POST") {
      await sessions.logout(req, res);
      return { ok: true };
    }
    const avatar = path.match(/^\/api\/members\/([a-f0-9-]{36})\/avatar$/);
    if (
      !a &&
      !(
        avatar &&
        method === "GET" &&
        uuid(avatar[1]) &&
        (await children.shown(avatar[1]))
      )
    )
      fail(401, "Please sign in.");
    if (avatar && req.method === "GET")
      return { binary: await avatars.image(avatar[1]) };
    if (avatar && req.method === "PUT") return avatars.update(a, avatar[1], b);
    const accountResult = await accounts(req, res, path, b, a);
    if (accountResult !== null) return accountResult;
    const recoveryResult = await recovery.route(req, path, b, a);
    if (recoveryResult !== null) return recoveryResult;
    const childResult = await children.route(req, path, b, a);
    if (childResult !== null) return childResult;
    if (path === "/api/bootstrap" && method === "GET") {
      const household = (
        await q("SELECT name,settings FROM household WHERE id=1")
      ).rows[0];
      const members = (
        await q(
          "SELECT m.id,m.name,m.role,m.color,m.pin_hash IS NOT NULL AS has_pin,m.allowed_modules,a.checked_at::text AS avatar_version,CASE WHEN a.source='gravatar' AND a.image IS NULL AND a.checked_at>now()-interval '1 day' THEN 'gravatar-missing' ELSE COALESCE(a.source,CASE WHEN m.role='child' THEN 'initials' WHEN m.email IS NULL THEN 'illustration' ELSE 'gravatar' END) END AS avatar_source FROM members m LEFT JOIN member_avatars a ON a.member_id=m.id WHERE m.disabled_at IS NULL ORDER BY m.created_at",
        )
      ).rows;
      const resources = (
        await q(
          `SELECT * FROM resources WHERE archived_at IS NULL AND kind<>'goal' AND (visibility='household' OR owner_id=$1 OR shares ? $1::text) ORDER BY updated_at DESC`,
          [a.member?.id || null],
        )
      ).rows.filter(
        (r) =>
          !household.settings.modules ||
          household.settings.modules.includes(mapping[r.kind]),
      );
      const allowed = calendarDisplay
        ? ["calendar"]
        : a.member?.allowed_modules || MODULES;
      for (let i = resources.length - 1; i >= 0; i--)
        if (!allowed.includes(mapping[resources[i].kind]))
          resources.splice(i, 1);
      const writtenCopies = (
        await q(
          "SELECT d.calendar_id,d.remote_id FROM calendar_deliveries d JOIN resources r ON r.id=d.resource_id WHERE d.remote_id IS NOT NULL AND r.archived_at IS NULL",
        )
      ).rows;
      const writtenIds = new Set(
        writtenCopies.map((d) => d.calendar_id + ":" + d.remote_id),
      );
      const remoteCalendars = (
        await q(
          "SELECT id,member_id,visibility,events,synced_at FROM connected_calendars WHERE member_id=$1 OR visibility<>'private'",
          [a.member?.id || null],
        )
      ).rows;
      const chosenPeople = new Map(
        (
          await q(
            "SELECT calendar_id,event_key,participants FROM calendar_event_people",
          )
        ).rows.map((p) => [p.calendar_id + ":" + p.event_key, p.participants]),
      );
      if (
        household.settings.modules?.includes("calendar") &&
        allowed.includes("calendar")
      )
        for (const cal of remoteCalendars)
          for (const e of cal.events || []) {
            if (
              writtenIds.has(cal.id + ":" + e.remoteId) ||
              writtenIds.has(cal.id + ":" + e.remoteId.split("#")[0])
            )
              continue;
            // Someone else's "busy only" event does not say who is involved.
            const hidden =
                cal.visibility === "busy" && a.member?.id !== cal.member_id,
              chosen = chosenPeople.get(cal.id + ":" + eventKey(e));
            resources.push({
              id: "remote:" + cal.id + ":" + e.remoteId,
              kind: "event",
              owner_id: cal.member_id,
              visibility:
                cal.visibility === "private" ? "private" : "household",
              version: 1,
              updated_at: cal.synced_at,
              data: {
                title: hidden ? "Busy" : e.title || "Untitled event",
                body: hidden ? "" : e.body,
                allDay: e.allDay,
                date: e.date,
                start: e.start,
                end: e.end,
                location: hidden ? "" : e.location,
                participants: hidden
                  ? [cal.member_id]
                  : chosen || [
                      ...new Set([cal.member_id, ...(e.people || [])]),
                    ],
                ...(!hidden &&
                  a.member &&
                  a.member.role !== "child" && {
                    canChoosePeople: true,
                    peopleChosen: !!chosen,
                  }),
                delivery: "external",
              },
            });
          }
      // Names and access only. Other people's private calendars stay hidden, and
      // a "busy only" calendar keeps its name to itself.
      const connectedCalendars =
        a.member &&
        household.settings.modules?.includes("calendar") &&
        allowed.includes("calendar")
          ? (
              await q(
                `SELECT cal.id,cal.member_id,c.provider,
                  CASE WHEN cal.visibility='busy' AND cal.member_id<>$1 THEN '' ELSE cal.name END AS name,
                  cal.writable AND (cal.member_id=$1 OR cal.household_writes) AS writable
                 FROM connected_calendars cal JOIN calendar_connections c ON c.id=cal.connection_id
                 WHERE cal.member_id=$1 OR cal.visibility<>'private' ORDER BY cal.member_id,c.provider,cal.name`,
                [a.member.id],
              )
            ).rows
          : [];
      const since = starsSince(),
        completions = await recentCompletions(
          q,
          a.member?.id || null,
          (kind) => allowed.includes(mapping[kind]),
          since,
        );
      const balances = (
        await q(
          "SELECT m.id,COALESCE(c.total,0)-COALESCE(r.total,0) AS balance FROM members m LEFT JOIN (SELECT member_id,sum(stars) total FROM completions GROUP BY member_id)c ON c.member_id=m.id LEFT JOIN (SELECT member_id,sum(cost) total FROM redemptions GROUP BY member_id)r ON r.member_id=m.id",
        )
      ).rows;
      return {
        household: calendarDisplay
          ? {
              ...household,
              settings: { ...household.settings, modules: ["calendar"] },
            }
          : household,
        displayMode: a.display?.display_mode || "hub",
        deviceTheme: a.deviceTheme || null,
        members,
        resources,
        connectedCalendars,
        completions,
        starsSince: since,
        // Only for routines this person or screen is given.
        progress: (
          await q(
            "SELECT * FROM routine_progress WHERE resource_id=ANY($1::uuid[])",
            [resources.filter((r) => r.kind === "routine").map((r) => r.id)],
          )
        ).rows,
        balances: allowed.includes("rewards") ? balances : [],
        redemptions: allowed.includes("rewards")
          ? (
              await q(
                "SELECT * FROM redemptions ORDER BY created_at DESC LIMIT 500",
              )
            ).rows
          : [],
        me: a.member,
        display: a.kind === "display",
        pinSession: a.kind === "pin",
        sessionKind: a.kind,
        sessionExpiresAt: a.expiresAt || null,
        sensitiveAccess: a.sensitive,
        integrations: providerConfig(),
        ...(a.member && { recovery: await recovery.notices(a.member.id) }),
        ...(a.member?.role === "admin" && {
          setup: await setupProgress(pool),
          backupProblem: await backups.problem(),
        }),
      };
    }
    if (path === "/api/stars" && method === "GET") {
      await enabled("reward", a);
      const allowed = a.member?.allowed_modules || MODULES;
      return starPage(
        q,
        a.member?.id || null,
        (kind) => allowed.includes(mapping[kind]),
        new URL(req.url, "http://localhost").searchParams,
      );
    }
    const boardList = path.match(/^\/api\/display\/lists\/([a-f0-9-]{36})$/);
    if (boardList && method === "POST") {
      if (a.kind !== "display" || calendarDisplay)
        fail(403, "A Family Board is required.");
      const r = await resource(boardList[1], a);
      await enabled(r.kind, a);
      if (r.kind !== "list" || r.visibility !== "household")
        fail(403, "Only household lists can be checked on the board.");
      if (
        typeof b.done !== "boolean" ||
        !r.data.items.some((i) => i.id === b.itemId)
      )
        fail(400, "Choose a list item.");
      const data = {
        ...r.data,
        items: r.data.items.map((i) =>
          i.id === b.itemId ? { ...i, done: b.done } : i,
        ),
      };
      const updated = await q(
        "UPDATE resources SET data=$1,version=version+1,updated_at=now() WHERE id=$2 AND version=$3 RETURNING id",
        [data, r.id, b.version],
      );
      if (!updated.rowCount) fail(409, "List changed. Refresh and try again.");
      return { ok: true };
    }
    if (path === "/api/display" && method === "POST") {
      await sessions.lock(req, res, a);
      return { ok: true };
    }
    if (path === "/api/unlock" && method === "POST") {
      if (a.kind !== "display")
        fail(400, "Lock the current profile before switching members.");
      if (!uuid(b.memberId)) fail(400, "Choose a member.");
      await sessions.unlock(req, res, b.memberId, b.pin);
      return { ok: true };
    }
    if (path === "/api/reauth" && method === "POST") {
      user(a);
      rateLimit("reauth:" + a.member.id, 8);
      await sessions.reauthenticate(req, a, b.password);
      return { ok: true };
    }
    if (path === "/api/preferences" && method === "PATCH") {
      const u = user(a),
        theme = b.theme === undefined ? undefined : resolveTheme(b.theme);
      const saved = u.preferences?.theme;
      if (theme && !(saved && theme === resolveTheme(saved))) {
        const { settings } = (
          await q("SELECT settings FROM household WHERE id=1")
        ).rows[0];
        if (!allowedThemes(settings, u.role).includes(theme))
          fail(403, "An admin has not made this theme available.");
      }
      const prefs = {
        // Anything left out stays as it is.
        ...(theme && { theme }),
        ...(Array.isArray(b.widgets) && {
          widgets: [...new Set(b.widgets.filter((v) => MODULES.includes(v)))],
        }),
        ...(typeof b.pictures === "boolean" && { pictures: b.pictures }),
      };
      await q(
        "UPDATE members SET preferences=preferences||$1::jsonb WHERE id=$2",
        [prefs, u.id],
      );
      return { ok: true };
    }
    if (path === "/api/pin" && method === "POST") {
      const u = sensitive(a);
      rateLimit("pin-set:" + u.id, 8);
      if (!/^\d{6,10}$/.test(b.pin || ""))
        fail(400, "Use a PIN with 6–10 digits.");
      const target = b.memberId || u.id;
      if (!uuid(target)) fail(400, "Invalid member.");
      if (target !== u.id) {
        adult(a);
        if (
          (await q("SELECT role FROM members WHERE id=$1", [target])).rows[0]
            ?.role !== "child"
        )
          fail(403, "Adults must set their own PIN.");
      }
      await q("UPDATE members SET pin_hash=$1 WHERE id=$2", [
        await hashPassword(b.pin),
        target,
      ]);
      await q("DELETE FROM pin_attempts WHERE member_id=$1", [target]);
      await q("DELETE FROM sessions WHERE member_id=$1 AND kind='pin'", [
        target,
      ]);
      return { ok: true };
    }
    if (path === "/api/password" && method === "POST") {
      const u = user(a);
      rateLimit("password:" + u.id, 6);
      const s = (
        await q("SELECT password_hash FROM members WHERE id=$1", [u.id])
      ).rows[0];
      if (
        !(await verifyPassword(text(b.currentPassword, 256), s.password_hash))
      )
        fail(401, "Current password is incorrect.");
      await q("UPDATE members SET password_hash=$1 WHERE id=$2", [
        await hashPassword(password(b.password)),
        u.id,
      ]);
      await cancelResetLinks(pool, u.id);
      await q("DELETE FROM sessions WHERE member_id=$1", [u.id]);
      await session(req, res, u.id);
      return { ok: true };
    }
    if (path === "/api/members" && method === "POST") {
      adult(a);
      sensitive(a);
      const name = text(b.name),
        id = randomUUID();
      if (!name) fail(400, "Enter a name.");
      // Younger children use a PIN; older ones can have a password instead.
      const withPassword = b.signIn === "password";
      if (!withPassword && !/^\d{6,10}$/.test(b.pin || ""))
        fail(400, "Use a child PIN with 6–10 digits.");
      const mail = withPassword ? email(b.email) : null,
        hash = await hashPassword(withPassword ? password(b.password) : b.pin);
      await q(
        `INSERT INTO members(id,name,role,pin_hash,password_hash,email,color) VALUES($1,$2,'child',$3,$4,$5,$6)`,
        [
          id,
          name,
          withPassword ? null : hash,
          withPassword ? hash : null,
          mail,
          /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : "#e99866",
        ],
      );
      return { id };
    }
    if (path.startsWith("/api/members/") && method === "PATCH") {
      admin(a);
      const id = path.split("/").pop();
      if (!uuid(id)) fail(404, "Member not found.");
      if (b.role === undefined && b.modules === undefined)
        fail(400, "Choose what to change.");
      if (b.role !== undefined && !["admin", "adult", "child"].includes(b.role))
        fail(400, "Invalid role.");
      // null opens every feature, also ones added later.
      if (
        b.modules !== undefined &&
        b.modules !== null &&
        (!Array.isArray(b.modules) ||
          b.modules.some((m) => !MODULES.includes(m)))
      )
        fail(400, "Invalid modules.");
      await tx(async (c) => {
        await c.query("SELECT pg_advisory_xact_lock(738202)");
        if (
          !(
            await c.query(
              "SELECT 1 FROM members WHERE id=$1 AND role='admin' AND disabled_at IS NULL",
              [a.member.id],
            )
          ).rowCount
        )
          fail(403, "Administrator access changed. Sign in again.");
        const m = (await c.query("SELECT * FROM members WHERE id=$1", [id]))
          .rows[0];
        if (!m || m.disabled_at) fail(404, "Member not found.");
        if (b.modules !== undefined) {
          const chosen = b.modules && [...new Set(b.modules)];
          await c.query("UPDATE members SET allowed_modules=$1 WHERE id=$2", [
            chosen?.length === MODULES.length ? null : chosen,
            id,
          ]);
        }
        if (b.role === undefined) return;
        if (
          m.role === "admin" &&
          b.role !== "admin" &&
          Number(
            (
              await c.query(
                `SELECT count(*) FROM members WHERE role='admin' AND disabled_at IS NULL`,
              )
            ).rows[0].count,
          ) <= 1
        )
          fail(400, "Keep at least one administrator.");
        await c.query("UPDATE members SET role=$1 WHERE id=$2", [b.role, id]);
        // Links made as an admin do not come back if the role does.
        if (b.role !== "admin")
          await c.query(
            "UPDATE reset_links SET cancelled_at=now() WHERE created_by=$1 AND used_at IS NULL AND cancelled_at IS NULL",
            [id],
          );
      });
      return { ok: true };
    }
    if (path === "/api/invitations" && method === "POST") {
      const u = admin(a),
        raw = token(),
        role = b.role === "child" ? "child" : "adult";
      if (
        b.modules !== undefined &&
        (!Array.isArray(b.modules) ||
          b.modules.some((m) => !MODULES.includes(m)))
      )
        fail(400, "Invalid modules.");
      await q(
        `INSERT INTO invitations(token_hash,role,created_by,expires_at,allowed_modules) VALUES($1,$2,$3,now()+interval '7 days',$4)`,
        [
          digest(raw),
          role,
          u.id,
          b.modules === undefined ? null : [...new Set(b.modules)],
        ],
      );
      return { token: raw, role };
    }
    if (path === "/api/weather" && method === "GET") {
      if (!a) fail(401, "Sign in first.");
      const settings =
        (await q("SELECT settings FROM household")).rows[0]?.settings || {};
      const unit = settings.weather?.unit;
      // Locked screens show only the home town, so other places stay private.
      const places =
        a.member && Array.isArray(settings.weather?.places)
          ? settings.weather.places
          : [];
      return {
        ...(await weather.current(settings.weather, unit)),
        places: await Promise.all(
          places.map(async (p) => ({
            name: p.name,
            ...(await weather.current(p, unit)),
          })),
        ),
      };
    }
    if (path === "/api/weather/location" && method === "PUT") {
      admin(a);
      const unit = b.unit === "fahrenheit" ? "fahrenheit" : "celsius";
      const settings =
        (await q("SELECT settings FROM household")).rows[0]?.settings || {};
      // Other places (such as a grandparent's home): up to three, each named.
      const others = Array.isArray(b.places)
        ? b.places
        : settings.weather?.places || [];
      if (others.length > 3) fail(400, "Add up to three other places.");
      const places = [];
      for (const other of others) {
        const name = text(other?.name, 40),
          query = text(other?.query ?? other?.place, 80);
        if (!name || !query) fail(400, "Give each place a name and a town.");
        const known = (settings.weather?.places || []).find(
          (p) => p.name === name && p.query === query,
        );
        places.push(
          known || { name, query, ...(await weather.findPlace(query)) },
        );
      }
      const place = b.place
        ? { ...(await weather.findPlace(b.place)), unit, places }
        : null;
      await q(
        place
          ? "UPDATE household SET settings=settings||jsonb_build_object('weather',$1::jsonb) WHERE id=1"
          : "UPDATE household SET settings=settings-'weather' WHERE id=1",
        place ? [place] : [],
      );
      return { ok: true, place };
    }
    if (path === "/api/household" && method === "PATCH") {
      admin(a);
      const name = text(b.name);
      if (!name) fail(400, "Enter a household name.");
      if (
        !Array.isArray(b.modules) ||
        b.modules.some((m) => !MODULES.includes(m))
      )
        fail(400, "Invalid modules.");
      if (b.theme !== undefined && !THEME_IDS.includes(b.theme))
        fail(400, "Choose a built-in theme.");
      if (
        b.memberThemes !== undefined &&
        b.memberThemes !== null &&
        (!Array.isArray(b.memberThemes) ||
          b.memberThemes.some((id) => !THEME_IDS.includes(id)))
      )
        fail(400, "Choose built-in themes.");
      if (b.timezone !== undefined) {
        if (typeof b.timezone !== "string")
          fail(400, "Choose a valid household timezone.");
        calendarDate(new Date(), b.timezone);
      }
      if (b.childSignIn !== undefined && typeof b.childSignIn !== "boolean")
        fail(400, "Choose whether children can sign in with their PIN.");
      const night = b.night === undefined ? undefined : validateNight(b.night);
      await q(
        "UPDATE household SET name=$1,settings=settings||$2::jsonb WHERE id=1",
        [
          name,
          {
            modules: [...new Set(b.modules)],
            ...(b.timezone !== undefined ? { timezone: b.timezone } : {}),
            ...(b.theme !== undefined ? { theme: b.theme } : {}),
            ...(b.childSignIn !== undefined
              ? { childSignIn: b.childSignIn }
              : {}),
            ...(night && { night }),
            ...(b.memberThemes !== undefined
              ? { memberThemes: b.memberThemes && [...new Set(b.memberThemes)] }
              : {}),
          },
        ],
      );
      return { ok: true };
    }
    if (path === "/api/admin/backups" && method === "GET") {
      admin(a);
      return backups.status();
    }
    if (path === "/api/admin/backups" && method === "PUT") {
      admin(a);
      await backups.save(b);
      return backups.status();
    }
    if (path === "/api/admin/backups/run" && method === "POST") {
      admin(a);
      const ready = await backups.ready();
      if (!ready.ok) fail(409, ready.reason);
      // Large households take a while, so the screen asks for the result.
      void backups
        .start("manual")
        .catch((e) => console.error("Backup failed:", e.message));
      return backups.status();
    }
    if (path === "/api/events/people" && method === "PUT") {
      const me = adult(a);
      await enabled("event", a);
      const [, calendarId, remoteId] =
        /^remote:([0-9a-f-]{36}):(.+)$/s.exec(b.eventId) || [];
      if (!uuid(calendarId)) fail(404, "Event not found.");
      // Only events this person can read, so "busy only" is for its owner.
      const event = (
        await q(
          "SELECT events FROM connected_calendars WHERE id=$1 AND (member_id=$2 OR visibility='household')",
          [calendarId, me.id],
        )
      ).rows[0]?.events?.find((e) => e.remoteId === remoteId);
      if (!event) fail(404, "Event not found.");
      if (
        !Array.isArray(b.participants) ||
        b.participants.some((id) => !uuid(id))
      )
        fail(400, "Choose valid participants.");
      const participants = [...new Set(b.participants)],
        key = eventKey(event);
      await membersExist({ participants });
      // Nobody chosen goes back to choosing automatically.
      if (participants.length)
        await q(
          "INSERT INTO calendar_event_people(calendar_id,event_key,participants) VALUES($1,$2,$3) ON CONFLICT(calendar_id,event_key) DO UPDATE SET participants=excluded.participants,updated_at=now()",
          [calendarId, key, participants],
        );
      else
        await q(
          "DELETE FROM calendar_event_people WHERE calendar_id=$1 AND event_key=$2",
          [calendarId, key],
        );
      return { ok: true };
    }
    if (path === "/api/resources" && method === "POST") {
      const u = user(a);
      await enabled(b.kind, a);
      if (["reward", "chore", "routine", "meal"].includes(b.kind)) adult(a);
      if (b.kind === "goal") await achievements.guardGoal(a);
      const d = validateResource(b.kind, b.data);
      if (b.kind === "goal") await achievements.guardGoal(a, d);
      if (b.kind === "package") d.statusOn = await householdToday();
      await membersExist(d);
      const { visibility, shares } = await sharing(
          b.kind,
          b.visibility,
          b.shares,
          u.id,
        ),
        id = uuid(b.id) ? b.id : randomUUID();
      const inserted = await q(
        "INSERT INTO resources(id,kind,owner_id,visibility,data,shares) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING RETURNING id",
        [id, b.kind, u.id, visibility, d, shares],
      );
      if (!inserted.rowCount) {
        const prior = (
          await q("SELECT owner_id,kind FROM resources WHERE id=$1", [id])
        ).rows[0];
        if (prior?.owner_id === u.id && prior.kind === b.kind)
          return { id, duplicate: true };
        fail(409, "This item identifier is already in use.");
      }
      const delivery = ["event", "reminder"].includes(b.kind)
        ? await calendars.deliver({ id, data: d, version: 1 }, u.id)
        : undefined;
      return { id, delivery };
    }
    const match = path.match(/^\/api\/resources\/([^/]+)$/);
    if (match && ["PATCH", "DELETE"].includes(method)) {
      const r = await resource(match[1], a, true, method === "DELETE");
      await enabled(r.kind, a);
      if (r.kind === "goal") await achievements.guardGoal(a);
      if (method === "DELETE") {
        if (["event", "reminder"].includes(r.kind))
          await calendars.cancel(r, a.member.id);
        await q("UPDATE resources SET archived_at=now() WHERE id=$1", [r.id]);
        return { ok: true };
      }
      const d = validateResource(r.kind, b.data);
      if (r.kind === "goal") await achievements.guardGoal(a, d);
      if (r.kind === "package")
        d.statusOn = statusDate(d, r.data, await householdToday());
      await membersExist(d);
      if (
        ((b.visibility !== undefined && b.visibility !== r.visibility) ||
          (b.shares !== undefined &&
            JSON.stringify(b.shares) !== JSON.stringify(r.shares))) &&
        r.owner_id !== a.member.id
      )
        fail(403, "Only the owner can change sharing.");
      const { visibility, shares } = await sharing(
        r.kind,
        b.visibility ?? r.visibility,
        b.shares ?? r.shares,
        r.owner_id,
      );
      const result = await q(
        "UPDATE resources SET data=$1,visibility=$2,version=version+1,updated_at=now(),shares=$5 WHERE id=$3 AND version=$4 RETURNING version",
        [d, visibility, r.id, b.version, shares],
      );
      if (!result.rowCount)
        fail(409, "This item changed on another device. Reload before saving.");
      const delivery = ["event", "reminder"].includes(r.kind)
        ? await calendars.deliver(
            { ...r, data: d, version: result.rows[0].version },
            a.member.id,
          )
        : undefined;
      return { ...result.rows[0], delivery };
    }
    const complete = path.match(
      /^\/api\/resources\/([^/]+)\/(complete|progress)$/,
    );
    if (complete && method === "POST") {
      const u = user(a),
        r = await resource(complete[1], a);
      await enabled(r.kind, a);
      if (!["routine", "chore"].includes(r.kind))
        fail(400, "This item cannot be completed.");
      const memberId = b.memberId || u.id;
      if (!uuid(memberId)) fail(400, "Choose a member.");
      if (u.role === "child" && memberId !== u.id)
        fail(403, "Complete only your own tasks.");
      if (r.data.assignee && r.data.assignee !== memberId)
        fail(403, "This task belongs to another member.");
      const household = (await q("SELECT settings FROM household WHERE id=1"))
        .rows[0];
      const date = completionDate(
        b.date,
        u.role,
        household.settings.timezone || "UTC",
      );
      const period = completionPeriod(r.data.repeat, date, r.data.days);
      if (complete[2] === "progress") {
        if (
          r.kind !== "routine" ||
          !Number.isInteger(b.index) ||
          b.index < 0 ||
          b.index >= r.data.steps.length ||
          typeof b.done !== "boolean"
        )
          fail(400, "Choose a valid routine step.");
        return tx(async (c) => {
          await c.query(
            "INSERT INTO routine_progress(resource_id,member_id,period) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
            [r.id, memberId, period],
          );
          const progress = (
            await c.query(
              "SELECT steps FROM routine_progress WHERE resource_id=$1 AND member_id=$2 AND period=$3 FOR UPDATE",
              [r.id, memberId, period],
            )
          ).rows[0];
          if (
            (
              await c.query(
                "SELECT id FROM completions WHERE resource_id=$1 AND member_id=$2 AND (period=$3 OR local_date=$4)",
                [r.id, memberId, period, date],
              )
            ).rowCount
          )
            return { ok: true, completed: true };
          const steps = b.done
            ? [...new Set([...progress.steps, b.index])]
            : progress.steps.filter((n) => n !== b.index);
          await c.query(
            "UPDATE routine_progress SET steps=$1,updated_at=now() WHERE resource_id=$2 AND member_id=$3 AND period=$4",
            [steps, r.id, memberId, period],
          );
          const finished = r.data.steps.every((_, i) => steps.includes(i));
          if (finished)
            await c.query(
              "INSERT INTO completions(id,resource_id,member_id,period,stars,local_date) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
              [randomUUID(), r.id, memberId, period, r.data.stars || 0, date],
            );
          return { ok: true, completed: finished };
        });
      }
      if (r.kind === "routine") {
        const steps =
          (
            await q(
              "SELECT steps FROM routine_progress WHERE resource_id=$1 AND member_id=$2 AND period=$3",
              [r.id, memberId, period],
            )
          ).rows[0]?.steps || [];
        if (!r.data.steps.every((_, i) => steps.includes(i)))
          fail(400, "Finish each routine step first.");
      }

      // No award for a period, or a date, that already has one. The database
      // decides, so two taps or a schedule change at the same moment are safe.
      await q(
        "INSERT INTO completions(id,resource_id,member_id,period,stars,local_date) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING",
        [randomUUID(), r.id, memberId, period, r.data.stars || 0, date],
      );
      return { ok: true };
    }
    const redeem = path.match(/^\/api\/resources\/([^/]+)\/redeem$/);
    if (redeem && method === "POST") {
      const u = user(a),
        r = await resource(redeem[1], a);
      await enabled("reward", a);
      if (r.kind !== "reward") fail(400, "Choose a reward.");
      const memberId = b.memberId || u.id;
      if (!uuid(memberId)) fail(400, "Choose a member.");
      if (memberId !== u.id) adult(a);
      return tx(async (c) => {
        if (
          !(
            await c.query("SELECT id FROM members WHERE id=$1 FOR UPDATE", [
              memberId,
            ])
          ).rowCount
        )
          fail(404, "Member not found.");
        const result = await c.query(
          "SELECT (SELECT COALESCE(sum(stars),0) FROM completions WHERE member_id=$1)-(SELECT COALESCE(sum(cost),0) FROM redemptions WHERE member_id=$1) AS balance",
          [memberId],
        );
        if (Number(result.rows[0].balance) < r.data.cost)
          fail(400, "Earn more stars before redeeming.");
        const id = randomUUID();
        await c.query(
          "INSERT INTO redemptions(id,reward_id,member_id,cost,title) VALUES($1,$2,$3,$4,$5)",
          [id, r.id, memberId, r.data.cost, r.data.title],
        );
        return { id };
      });
    }
    if (/^\/api\/redemptions\/[^/]+$/.test(path) && method === "PATCH") {
      adult(a);
      const id = path.split("/").pop();
      if (!uuid(id)) fail(404, "Redemption not found.");
      await q("UPDATE redemptions SET fulfilled=true WHERE id=$1", [id]);
      return { ok: true };
    }
    if (path === "/api/vault" && method === "GET") {
      const u = user(a);
      await enabled("vault", a);
      return (
        (
          await q("SELECT envelope,version FROM vaults WHERE member_id=$1", [
            u.id,
          ])
        ).rows[0] || null
      );
    }
    if (path === "/api/vault" && method === "PUT") {
      const u = user(a);
      await enabled("vault", a);
      // Saving replaces everything in the vault, so a PIN is not enough. A
      // profile without an account password only has its PIN.
      if (
        !a.sensitive &&
        (
          await q(
            "SELECT 1 FROM members WHERE id=$1 AND password_hash IS NOT NULL",
            [u.id],
          )
        ).rowCount
      )
        sensitive(a);
      const e = b.envelope,
        encoded = (v) => typeof v === "string" && /^[A-Za-z0-9+/=]+$/.test(v);
      if (
        !e ||
        e.format !== 1 ||
        e.iterations !== 600000 ||
        !encoded(e.salt) ||
        !encoded(e.passwordWrap?.iv) ||
        !encoded(e.passwordWrap?.ciphertext) ||
        !encoded(e.recoveryWrap?.iv) ||
        !encoded(e.recoveryWrap?.ciphertext) ||
        !encoded(e.content?.iv) ||
        !encoded(e.content?.ciphertext) ||
        JSON.stringify(e).length > 1000000
      )
        fail(400, "Invalid encrypted vault.");
      if (b.version === 0) {
        const r = await q(
          "INSERT INTO vaults(member_id,envelope) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING version",
          [u.id, e],
        );
        if (!r.rowCount)
          fail(409, "A vault already exists. Reload before saving.");
        return r.rows[0];
      }
      const r = await q(
        "UPDATE vaults SET envelope=$1,version=version+1,updated_at=now() WHERE member_id=$2 AND version=$3 RETURNING version",
        [e, u.id, b.version],
      );
      if (!r.rowCount)
        fail(
          409,
          "Vault changed on another device. Lock and reopen before saving.",
        );
      return r.rows[0];
    }
    if (path === "/api/export" && method === "GET") {
      const u = sensitive(a);
      return {
        format: 1,
        exportedAt: new Date().toISOString(),
        member: {
          id: u.id,
          name: u.name,
          email: u.email,
          preferences: u.preferences,
        },
        household: (await q("SELECT name,settings FROM household")).rows[0],
        resources: (
          await q(
            `SELECT * FROM resources WHERE archived_at IS NULL AND (visibility='household' OR owner_id=$1 OR shares ? $1::text)`,
            [u.id],
          )
        ).rows.filter(
          (r) =>
            (!u.allowed_modules ||
              u.allowed_modules.includes(mapping[r.kind])) &&
            // A goal can say what another child is working on.
            (r.kind !== "goal" ||
              (a.kind === "personal" &&
                (u.role !== "child" ||
                  !r.data.assignee ||
                  r.data.assignee === u.id))),
        ),
        // Marks and photos never leave through a wall screen.
        achievements:
          a.kind === "personal" ? await achievements.exported(u.id) : [],
        habits: a.kind === "personal" ? await habits.exported(u.id) : [],
        members: (
          await q("SELECT id,name,role,color FROM members ORDER BY created_at")
        ).rows,
        completions: (
          await q("SELECT * FROM completions WHERE member_id=$1", [u.id])
        ).rows,
        redemptions: (
          await q(
            "SELECT * FROM redemptions WHERE member_id=$1 ORDER BY created_at",
            [u.id],
          )
        ).rows,
        vault:
          (
            await q("SELECT envelope,version FROM vaults WHERE member_id=$1", [
              u.id,
            ])
          ).rows[0] || null,
      };
    }
    const achievement = await achievements.route(req, a, path, b);
    if (achievement !== null) return achievement;
    const habit = await habits.route(req, a, path, b);
    if (habit !== null) return habit;
    fail(404, "Endpoint not found.");
  };
}
