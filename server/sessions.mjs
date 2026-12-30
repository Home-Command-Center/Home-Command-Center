import {
  token,
  digest,
  cookie,
  sessionCookie,
  verifyPassword,
} from "./auth.mjs";
import { fail } from "./errors.mjs";
import { user } from "./permissions.mjs";
const displayCookie = (req) => cookie(req, "hcc_display");
export function createSessions(pool) {
  const q = (sql, args) => pool.query(sql, args);
  async function transaction(fn) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  async function lookup(raw) {
    if (!raw) return null;
    return (
      (
        await q(
          `SELECT s.*,m.name,m.email,m.role,m.color,m.preferences,m.disabled_at,m.allowed_modules FROM sessions s LEFT JOIN members m ON m.id=s.member_id WHERE s.token_hash=$1 AND s.expires_at>now() AND (s.kind='display' OR (m.id IS NOT NULL AND m.disabled_at IS NULL))`,
          [digest(raw)],
        )
      ).rows[0] || null
    );
  }
  async function base(req) {
    for (const raw of [displayCookie(req), cookie(req)]) {
      const found = await lookup(raw);
      if (found?.kind === "display") return { ...found, raw };
    }
    return null;
  }
  async function existingDisplay(req) {
    for (const raw of [displayCookie(req), cookie(req)]) {
      const found = await lookup(raw);
      if (found?.kind === "display") return { ...found, raw };
    }
    return null;
  }
  async function authenticate(req) {
    const display = await base(req),
      session = await lookup(cookie(req));
    if (
      session?.kind === "personal" ||
      (session?.kind === "pin" &&
        display &&
        session.parent_display_hash === display.token_hash)
    ) {
      const member = {
        id: session.member_id,
        name: session.name,
        email: session.email,
        role: session.role,
        color: session.color,
        preferences: session.preferences,
        allowed_modules: session.allowed_modules,
      };
      return {
        kind: session.kind,
        deviceTheme: display?.device_theme || session.device_theme,
        member,
        display,
        sessionHash: session.token_hash,
        sessionId: session.id,
        expiresAt: session.expires_at,
        // A personal session opened with a PIN has elevated_until set, so it
        // needs the password for sensitive actions, like a PIN session.
        sensitive: session.elevated_until
          ? new Date(session.elevated_until).getTime() > Date.now()
          : session.kind === "personal",
      };
    }
    return display
      ? {
          kind: "display",
          deviceTheme: display.device_theme,
          member: null,
          display,
          sessionHash: display.token_hash,
          sessionId: display.id,
          sensitive: false,
        }
      : null;
  }
  async function issue(
    req,
    res,
    memberId,
    kind = "personal",
    theme = null,
    withPin = false,
  ) {
    const display = await base(req),
      raw = token();
    if (kind === "pin" && !display)
      fail(
        401,
        "The display session has expired. Sign in to register this device again.",
      );
    // Password sign-in on a registered wall screen still inherits its short-lived personal layer.
    const effective = display ? "pin" : kind;
    await q(
      `INSERT INTO sessions(token_hash,member_id,kind,expires_at,parent_display_hash,elevated_until) VALUES($1,$2,$3,now()+$4::interval,$5,now()+$6::interval)`,
      [
        digest(raw),
        memberId,
        effective,
        effective === "pin" ? "15 minutes" : "7 days",
        display?.token_hash || null,
        // Set but already over: sensitive actions ask for the password first.
        withPin
          ? "0 minutes"
          : kind === "personal" && display
            ? "5 minutes"
            : null,
      ],
    );
    if (theme !== null)
      await q("UPDATE sessions SET device_theme=$1 WHERE token_hash=$2", [
        theme,
        digest(raw),
      ]);
    const previous = cookie(req);
    if (previous && digest(previous) !== display?.token_hash)
      await q("DELETE FROM sessions WHERE token_hash=$1", [digest(previous)]);
    const cookies = [
      sessionCookie(req, raw, effective === "pin" ? 900 : 604800),
    ];
    if (display)
      cookies.push(sessionCookie(req, display.raw, 2592000, "hcc_display"));
    res.setHeader("Set-Cookie", cookies);
    return cookies;
  }
  async function lock(req, res, auth, mode, theme, remember = false) {
    let display = await existingDisplay(req);
    if (!display) {
      const member = user(auth),
        raw = token();
      await q(
        `INSERT INTO sessions(token_hash,member_id,kind,expires_at,created_by) VALUES($1,NULL,'display',now()+interval '30 days',$2)`,
        [digest(raw), member.id],
      );
      display = { raw, token_hash: digest(raw) };
    }
    if (mode) {
      await q("UPDATE sessions SET display_mode=$1 WHERE token_hash=$2", [
        mode,
        display.token_hash,
      ]);
      await q("DELETE FROM sessions WHERE parent_display_hash=$1", [
        display.token_hash,
      ]);
    }
    // A remembered display keeps its mode for 30 days; otherwise it lasts
    // for this browser visit (session cookie) and at most 12 hours.
    await q(
      `UPDATE sessions SET remember_display=$1,
         expires_at=CASE WHEN $1 THEN now()+interval '30 days' ELSE LEAST(expires_at, now()+interval '12 hours') END
       WHERE token_hash=$2`,
      [remember, display.token_hash],
    );
    if (theme !== undefined)
      await q("UPDATE sessions SET device_theme=$1 WHERE token_hash=$2", [
        theme,
        display.token_hash,
      ]);
    const previous = cookie(req);
    if (previous && digest(previous) !== display.token_hash)
      await q("DELETE FROM sessions WHERE token_hash=$1", [digest(previous)]);
    res.setHeader("Set-Cookie", [
      sessionCookie(req, "", 0),
      sessionCookie(req, display.raw, remember ? 2592000 : null, "hcc_display"),
    ]);
  }
  async function logout(req, res) {
    for (const raw of [cookie(req), displayCookie(req)])
      if (raw)
        await q("DELETE FROM sessions WHERE token_hash=$1", [digest(raw)]);
    res.setHeader("Set-Cookie", [
      sessionCookie(req, "", 0),
      sessionCookie(req, "", 0, "hcc_display"),
    ]);
  }
  /** Checks a member's PIN; each wrong one makes that member wait longer. */
  async function checkPin(res, memberId, pin) {
    if (typeof pin !== "string" || !/^\d{6,10}$/.test(pin))
      fail(400, "Enter a PIN with 6–10 digits.");
    const result = await transaction(async (client) => {
      const member = (
        await client.query(
          "SELECT id,pin_hash FROM members WHERE id=$1 AND disabled_at IS NULL",
          [memberId],
        )
      ).rows[0];
      if (!member) {
        await verifyPassword(pin, null);
        return { status: 401, message: "PIN is incorrect." };
      }
      await client.query(
        "INSERT INTO pin_attempts(member_id) VALUES($1) ON CONFLICT DO NOTHING",
        [memberId],
      );
      const attempt = (
        await client.query(
          "SELECT *,now() AS current_time FROM pin_attempts WHERE member_id=$1 FOR UPDATE",
          [memberId],
        )
      ).rows[0];
      const now = new Date(attempt.current_time).getTime();
      if (
        attempt.blocked_until &&
        new Date(attempt.blocked_until).getTime() > now
      )
        return {
          status: 429,
          message:
            "Too many PIN attempts. Wait before trying this profile again.",
          retryAfter: Math.ceil(
            (new Date(attempt.blocked_until).getTime() - now) / 1000,
          ),
        };
      if (!(await verifyPassword(pin, member.pin_hash))) {
        const recent = new Date(attempt.updated_at).getTime() > now - 86400000,
          failures = Math.min((recent ? attempt.failure_count : 0) + 1, 20),
          delay = Math.min(2 ** (failures - 1), 300);
        await client.query(
          `UPDATE pin_attempts SET failure_count=$1,blocked_until=now()+$2*interval '1 second',updated_at=now() WHERE member_id=$3`,
          [failures, delay, memberId],
        );
        return { status: 401, message: "PIN is incorrect.", retryAfter: delay };
      }
      await client.query("DELETE FROM pin_attempts WHERE member_id=$1", [
        memberId,
      ]);
      return { status: 200 };
    });
    if (result.retryAfter)
      res.setHeader("Retry-After", String(result.retryAfter));
    if (result.status !== 200) fail(result.status, result.message);
  }
  async function unlock(req, res, memberId, pin) {
    if (!(await base(req)))
      fail(401, "Register this device as a wall display before using a PIN.");
    await checkPin(res, memberId, pin);
    await issue(req, res, memberId, "pin");
  }
  async function reauthenticate(req, auth, password) {
    const member = user(auth),
      stored = (
        await q(
          "SELECT password_hash FROM members WHERE id=$1 AND disabled_at IS NULL",
          [member.id],
        )
      ).rows[0];
    if (
      typeof password !== "string" ||
      password.length > 256 ||
      !(await verifyPassword(password, stored?.password_hash))
    )
      fail(401, "Account password is incorrect.");
    await q(
      "UPDATE sessions SET elevated_until=CASE WHEN kind='personal' THEN NULL ELSE now()+interval '5 minutes' END WHERE token_hash=$1",
      [auth.sessionHash],
    );
  }
  return {
    authenticate,
    checkPin,
    issue,
    lock,
    logout,
    unlock,
    reauthenticate,
  };
}
