import { accountRoutes } from "./accounts.mjs";
import { completionDate, calendarDate } from "./completion-policy.mjs";
import { createSessions } from "./sessions.mjs";
import { validSetupToken } from "./setup.mjs";
import { user, adult, admin, sensitive } from "./permissions.mjs";
import { fail } from "./errors.mjs";
export { fail } from "./errors.mjs";
import { calendarService, providerConfig } from "./calendars.mjs";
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
  "meals",
  "lists",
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
    if (!["daily", "weekly", "once"].includes(d.repeat)) d.repeat = "daily";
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
  if (kind === "meal" && !/^\d{4}-\d{2}-\d{2}$/.test(d.date || ""))
    fail(400, "Choose a meal date.");
  return d;
}
export function completionPeriod(repeat, date) {
  const day = new Date(date + "T00:00:00Z");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== date
  )
    fail(400, "Invalid date.");
  if (repeat === "once") return "once";
  if (repeat === "weekly") {
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    return day.toISOString().slice(0, 10);
  }
  return date;
}
export function createApi(pool) {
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
  const sessions = createSessions(pool),
    auth = sessions.authenticate,
    session = sessions.issue;
  async function resource(id, a, write = false, includeArchived = false) {
    if (!uuid(id)) fail(404, "Item not found.");
    const r = (await q("SELECT * FROM resources WHERE id=$1", [id])).rows[0];
    if (
      !r ||
      (!includeArchived && r.archived_at) ||
      (r.visibility === "private" && r.owner_id !== a?.member?.id)
    )
      fail(404, "Item not found.");
    if (write) {
      const u = user(a);
      if (
        r.owner_id !== u.id &&
        !(
          r.visibility === "household" &&
          (u.role !== "child" || r.kind === "list")
        )
      )
        fail(403, "Only the owner or an adult can edit this item.");
    }
    return r;
  }
  async function enabled(kind) {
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
    const method = req.method,
      a = await auth(req);
    if (
      path.startsWith("/api/oauth/") ||
      path.startsWith("/api/calendars") ||
      path === "/api/providers"
    ) {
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
    if (path === "/api/status" && method === "GET")
      return {
        setupRequired: !(await q("SELECT id FROM household")).rowCount,
        googleConfigured: providerConfig().google,
      };
    if (path === "/api/setup" && method === "POST") {
      rateLimit("setup:" + req.socket.remoteAddress, 6);
      if ((await q("SELECT id FROM household")).rowCount)
        fail(409, "Household is already set up.");
      if (!(await validSetupToken(pool, b.setupToken)))
        fail(403, "Enter the one-time setup token from the server logs.");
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
      await tx(async (c) => {
        const i = (
          await c.query(
            "SELECT * FROM invitations WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE",
            [digest(raw)],
          )
        ).rows[0];
        if (!i) fail(400, "Invitation is invalid or expired.");
        await c.query(
          "INSERT INTO members(id,name,email,role,password_hash) VALUES($1,$2,$3,$4,$5)",
          [id, name, mail, i.role, hash],
        );
        await c.query(
          "UPDATE invitations SET used_at=now() WHERE token_hash=$1",
          [digest(raw)],
        );
      });
      await session(req, res, id);
      return { ok: true };
    }
    if (path === "/api/logout" && method === "POST") {
      await sessions.logout(req, res);
      return { ok: true };
    }
    if (!a) fail(401, "Please sign in.");
    const accountResult = await accounts(req, res, path, b, a);
    if (accountResult !== null) return accountResult;
    if (path === "/api/bootstrap" && method === "GET") {
      const household = (
        await q("SELECT name,settings FROM household WHERE id=1")
      ).rows[0];
      const members = (
        await q(
          "SELECT id,name,role,color,pin_hash IS NOT NULL AS has_pin FROM members WHERE disabled_at IS NULL ORDER BY created_at",
        )
      ).rows;
      const resources = (
        await q(
          `SELECT * FROM resources WHERE archived_at IS NULL AND (visibility='household' OR owner_id=$1) ORDER BY updated_at DESC`,
          [a.member?.id || null],
        )
      ).rows.filter(
        (r) =>
          !household.settings.modules ||
          household.settings.modules.includes(mapping[r.kind]),
      );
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
      if (household.settings.modules?.includes("calendar"))
        for (const cal of remoteCalendars)
          for (const e of cal.events || []) {
            if (
              writtenIds.has(cal.id + ":" + e.remoteId) ||
              writtenIds.has(cal.id + ":" + e.remoteId.split("#")[0])
            )
              continue;
            resources.push({
              id: "remote:" + cal.id + ":" + e.remoteId,
              kind: "event",
              owner_id: cal.member_id,
              visibility:
                cal.visibility === "private" ? "private" : "household",
              version: 1,
              updated_at: cal.synced_at,
              data: {
                title:
                  cal.visibility === "busy" && a.member?.id !== cal.member_id
                    ? "Busy"
                    : e.title || "Untitled event",
                body:
                  cal.visibility === "busy" && a.member?.id !== cal.member_id
                    ? ""
                    : e.body,
                allDay: e.allDay,
                date: e.date,
                start: e.start,
                end: e.end,
                location:
                  cal.visibility === "busy" && a.member?.id !== cal.member_id
                    ? ""
                    : e.location,
                participants: [cal.member_id],
                delivery: "external",
              },
            });
          }
      const completions = (
        await q(
          `SELECT c.* FROM completions c JOIN resources r ON r.id=c.resource_id WHERE r.visibility='household' OR r.owner_id=$1`,
          [a.member?.id || null],
        )
      ).rows;
      const balances = (
        await q(
          "SELECT m.id,COALESCE(c.total,0)-COALESCE(r.total,0) AS balance FROM members m LEFT JOIN (SELECT member_id,sum(stars) total FROM completions GROUP BY member_id)c ON c.member_id=m.id LEFT JOIN (SELECT member_id,sum(cost) total FROM redemptions GROUP BY member_id)r ON r.member_id=m.id",
        )
      ).rows;
      return {
        household,
        members,
        resources,
        completions,
        progress: (
          await q(
            `SELECT p.* FROM routine_progress p JOIN resources r ON r.id=p.resource_id WHERE r.archived_at IS NULL AND (r.visibility='household' OR r.owner_id=$1)`,
            [a.member?.id || null],
          )
        ).rows,
        balances,
        redemptions: (
          await q(
            "SELECT * FROM redemptions ORDER BY created_at DESC LIMIT 500",
          )
        ).rows,
        me: a.member,
        display: a.kind === "display",
        pinSession: a.kind === "pin",
        sessionKind: a.kind,
        sessionExpiresAt: a.expiresAt || null,
        sensitiveAccess: a.sensitive,
        integrations: providerConfig(),
      };
    }
    if (path === "/api/display" && method === "POST") {
      await sessions.lock(req, res, a);
      return { ok: true };
    }
    if (path === "/api/unlock" && method === "POST") {
      if (a.kind !== "display")
        fail(400, "Lock the current profile before switching members.");
      if (!uuid(b.memberId)) fail(400, "Choose a member.");
      if (typeof b.pin !== "string" || !/^\d{6,10}$/.test(b.pin))
        fail(400, "Enter a PIN with 6–10 digits.");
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
        prefs = {
          theme: ["signal", "daylight", "midnight"].includes(b.theme)
            ? b.theme
            : "signal",
          widgets: Array.isArray(b.widgets)
            ? [...new Set(b.widgets.filter((v) => MODULES.includes(v)))]
            : MODULES,
        };
      await q("UPDATE members SET preferences=$1 WHERE id=$2", [prefs, u.id]);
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
      if (!/^\d{6,10}$/.test(b.pin || ""))
        fail(400, "Use a child PIN with 6–10 digits.");
      await q(
        `INSERT INTO members(id,name,role,pin_hash,color) VALUES($1,$2,'child',$3,$4)`,
        [
          id,
          name,
          await hashPassword(b.pin),
          /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : "#e99866",
        ],
      );
      return { id };
    }
    if (path.startsWith("/api/members/") && method === "PATCH") {
      admin(a);
      const id = path.split("/").pop();
      if (!uuid(id)) fail(404, "Member not found.");
      if (!["admin", "adult", "child"].includes(b.role))
        fail(400, "Invalid role.");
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
      });
      return { ok: true };
    }
    if (path === "/api/invitations" && method === "POST") {
      const u = admin(a),
        raw = token(),
        role = b.role === "child" ? "child" : "adult";
      await q(
        `INSERT INTO invitations(token_hash,role,created_by,expires_at) VALUES($1,$2,$3,now()+interval '7 days')`,
        [digest(raw), role, u.id],
      );
      return { token: raw, role };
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
      if (b.timezone !== undefined) {
        if (typeof b.timezone !== "string")
          fail(400, "Choose a valid household timezone.");
        calendarDate(new Date(), b.timezone);
      }
      await q(
        "UPDATE household SET name=$1,settings=settings||$2::jsonb WHERE id=1",
        [
          name,
          {
            modules: [...new Set(b.modules)],
            ...(b.timezone !== undefined ? { timezone: b.timezone } : {}),
          },
        ],
      );
      return { ok: true };
    }
    if (path === "/api/resources" && method === "POST") {
      const u = user(a);
      await enabled(b.kind);
      if (["reward", "chore", "routine", "meal"].includes(b.kind)) adult(a);
      const d = validateResource(b.kind, b.data);
      await membersExist(d);
      const visibility =
          ["note", "list"].includes(b.kind) && b.visibility === "private"
            ? "private"
            : "household",
        id = uuid(b.id) ? b.id : randomUUID();
      const inserted = await q(
        "INSERT INTO resources(id,kind,owner_id,visibility,data) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING RETURNING id",
        [id, b.kind, u.id, visibility, d],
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
      await enabled(r.kind);
      if (method === "DELETE") {
        if (["event", "reminder"].includes(r.kind))
          await calendars.cancel(r, a.member.id);
        await q("UPDATE resources SET archived_at=now() WHERE id=$1", [r.id]);
        return { ok: true };
      }
      const d = validateResource(r.kind, b.data);
      await membersExist(d);
      const visibility =
        b.visibility === undefined
          ? r.visibility
          : ["note", "list"].includes(r.kind) && b.visibility === "private"
            ? "private"
            : "household";
      if (visibility !== r.visibility && r.owner_id !== a.member.id)
        fail(403, "Only the owner can change sharing.");
      const result = await q(
        "UPDATE resources SET data=$1,visibility=$2,version=version+1,updated_at=now() WHERE id=$3 AND version=$4 RETURNING version",
        [d, visibility, r.id, b.version],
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
      await enabled(r.kind);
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
      const period = completionPeriod(r.data.repeat, date);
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
                "SELECT id FROM completions WHERE resource_id=$1 AND member_id=$2 AND period=$3",
                [r.id, memberId, period],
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
              "INSERT INTO completions(id,resource_id,member_id,period,stars) VALUES($1,$2,$3,$4,$5) ON CONFLICT(resource_id,member_id,period) DO NOTHING",
              [randomUUID(), r.id, memberId, period, r.data.stars || 0],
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

      await q(
        "INSERT INTO completions(id,resource_id,member_id,period,stars) VALUES($1,$2,$3,$4,$5) ON CONFLICT(resource_id,member_id,period) DO NOTHING",
        [randomUUID(), r.id, memberId, period, r.data.stars || 0],
      );
      return { ok: true };
    }
    const redeem = path.match(/^\/api\/resources\/([^/]+)\/redeem$/);
    if (redeem && method === "POST") {
      const u = user(a),
        r = await resource(redeem[1], a);
      await enabled("reward");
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
      await enabled("vault");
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
      await enabled("vault");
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
            `SELECT * FROM resources WHERE archived_at IS NULL AND (visibility='household' OR owner_id=$1)`,
            [u.id],
          )
        ).rows,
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
    fail(404, "Endpoint not found.");
  };
}
