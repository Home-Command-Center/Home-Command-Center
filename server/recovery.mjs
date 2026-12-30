import { randomInt } from "node:crypto";
import {
  digest,
  hashPassword,
  rateLimit,
  token,
  verifyPassword,
} from "./auth.mjs";
import { fail } from "./errors.mjs";
import { admin, sensitive } from "./permissions.mjs";

/** Without letters that are easily misread: I, L, O and U. */
const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** 28 characters of 5 bits each: 140 random bits. */
export const newRecoveryCode = () =>
  Array.from({ length: 7 }, () =>
    Array.from({ length: 4 }, () => LETTERS[randomInt(32)]).join(""),
  ).join("-");
/** What people type back: any case and spacing, O for 0, I or L for 1. */
export const cleanRecoveryCode = (value) =>
  typeof value === "string"
    ? value
        .slice(0, 200)
        .toUpperCase()
        .replace(/[^0-9A-Z]/g, "")
        .replace(/O/g, "0")
        .replace(/[IL]/g, "1")
    : "";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const OPEN = "used_at IS NULL AND cancelled_at IS NULL";

/** Closes every link still open for this person. */
export const cancelResetLinks = (client, memberId) =>
  client.query(
    `UPDATE reset_links SET cancelled_at=now() WHERE member_id=$1 AND ${OPEN}`,
    [memberId],
  );

/** Every way of resetting a password ends here, also the server command.
 *  The private space has its own password and is never touched. */
export async function finishReset(client, memberId, passwordHash) {
  await client.query("UPDATE members SET password_hash=$1 WHERE id=$2", [
    passwordHash,
    memberId,
  ]);
  await client.query(
    "DELETE FROM sessions WHERE member_id=$1 OR created_by=$1",
    [memberId],
  );
  await client.query("DELETE FROM oauth_states WHERE member_id=$1", [memberId]);
  await client.query("DELETE FROM pin_attempts WHERE member_id=$1", [memberId]);
  await cancelResetLinks(client, memberId);
}

export function recoveryService({ pool, tx }) {
  const q = (sql, args) => pool.query(sql, args);

  /** Counts every try, before anything is checked. */
  async function limit(key, most, minutes) {
    await q("DELETE FROM recovery_attempts WHERE until<now()");
    const { count } = (
      await q(
        `INSERT INTO recovery_attempts(key_hash,count,until)
         VALUES($1,1,now()+$2*interval '1 minute')
         ON CONFLICT(key_hash) DO UPDATE SET count=recovery_attempts.count+1
         RETURNING count`,
        [digest(key), minutes],
      )
    ).rows[0];
    if (count > most) fail(429, "Too many attempts. Please try again later.");
  }
  function newPassword(value) {
    if (typeof value !== "string" || value.length < 12 || value.length > 256)
      fail(400, "Use a password between 12 and 256 characters.");
    return value;
  }
  /** Asked every time, so an unlocked computer is not enough. */
  async function confirmPassword(member, value) {
    rateLimit("recovery-confirm:" + member.id, 8);
    const stored = (
      await q(
        "SELECT password_hash FROM members WHERE id=$1 AND disabled_at IS NULL",
        [member.id],
      )
    ).rows[0]?.password_hash;
    if (!stored) fail(403, "This profile has no account password.");
    if (
      typeof value !== "string" ||
      value.length > 256 ||
      !(await verifyPassword(value, stored))
    )
      fail(401, "Account password is incorrect.");
  }

  async function useCode(b) {
    const mail =
      typeof b.email === "string"
        ? b.email.trim().slice(0, 200).toLowerCase()
        : "";
    await limit("code-account:" + mail, 10, 60);
    // Hashed before the lookup, so every answer takes the same work.
    const hash = await hashPassword(newPassword(b.password));
    await tx(async (c) => {
      const member = (
        await c.query(
          `UPDATE recovery_codes r SET used_at=now() FROM members m
           WHERE m.id=r.member_id AND m.email=$1 AND m.disabled_at IS NULL
             AND m.password_hash IS NOT NULL
             AND r.code_hash=$2 AND r.used_at IS NULL
           RETURNING m.id`,
          [mail, digest(cleanRecoveryCode(b.code))],
        )
      ).rows[0];
      if (!member) fail(400, "That email and code do not match.");
      await finishReset(c, member.id, hash);
    });
    return { ok: true };
  }

  async function useLink(b) {
    const hash = await hashPassword(newPassword(b.password)),
      raw = typeof b.token === "string" ? b.token.slice(0, 200) : "";
    return tx(async (c) => {
      const link = (
        await c.query(
          `UPDATE reset_links l SET used_at=now() FROM members m, members maker
           WHERE l.token_hash=$1 AND l.used_at IS NULL AND l.cancelled_at IS NULL
             AND l.expires_at>now()
             AND m.id=l.member_id AND m.disabled_at IS NULL
             AND maker.id=l.created_by AND maker.role='admin'
             AND maker.disabled_at IS NULL
           RETURNING m.id,m.email`,
          [digest(raw)],
        )
      ).rows[0];
      if (!link)
        fail(400, "This link no longer works. Ask an admin for a new one.");
      await finishReset(c, link.id, hash);
      // Only someone holding a working link gets this far.
      return { ok: true, email: link.email };
    });
  }

  async function createLink(actor, memberId, b) {
    if (memberId === actor.id)
      fail(400, "For yourself, make a recovery code in Preferences.");
    await confirmPassword(actor, b.password);
    const raw = token();
    return tx(async (c) => {
      // The same lock as role changes and removals.
      await c.query("SELECT pg_advisory_xact_lock(738202)");
      const people = (
        await c.query(
          "SELECT id,role,email,password_hash FROM members WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL",
          [[actor.id, memberId]],
        )
      ).rows;
      if (people.find((m) => m.id === actor.id)?.role !== "admin")
        fail(403, "Administrator access changed. Sign in again.");
      const target = people.find((m) => m.id === memberId);
      if (!target) fail(404, "Member not found.");
      if (!target.email || !target.password_hash)
        fail(400, "This profile has no account password. Set a new PIN.");
      await cancelResetLinks(c, memberId);
      const { expires_at } = (
        await c.query(
          "INSERT INTO reset_links(member_id,created_by,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour') RETURNING expires_at",
          [memberId, actor.id, digest(raw)],
        )
      ).rows[0];
      return { token: raw, expires_at };
    });
  }

  const linksFor = async (memberId, unseen) =>
    (
      await q(
        `SELECT l.id,m.name AS made_by,l.created_at,l.expires_at,l.used_at,
                l.cancelled_at,
                l.used_at IS NULL AND l.cancelled_at IS NULL
                  AND l.expires_at>now() AS open
         FROM reset_links l JOIN members m ON m.id=l.created_by
         WHERE l.member_id=$1 AND ($2=false OR l.seen_at IS NULL)
         ORDER BY l.created_at DESC LIMIT 20`,
        [memberId, unseen],
      )
    ).rows;
  const codeFor = async (memberId) =>
    (
      await q(
        "SELECT created_at,used_at FROM recovery_codes WHERE member_id=$1",
        [memberId],
      )
    ).rows[0] || null;

  return {
    /** Before sign-in. Null when the path is not one of these. */
    async open(req, path, b) {
      if (
        req.method !== "POST" ||
        !["/api/recovery/use-code", "/api/recovery/use-link"].includes(path)
      )
        return null;
      await limit("address:" + req.socket.remoteAddress, 20, 15);
      return path.endsWith("code") ? useCode(b) : useLink(b);
    },
    /** What this person must be told when they open the app. */
    async notices(memberId) {
      const code = await codeFor(memberId);
      return {
        links: await linksFor(memberId, true),
        codeUsedAt: code?.used_at || null,
      };
    },
    async route(req, path, b, auth) {
      const link = path.match(
        new RegExp(`^/api/members/(${UUID})/reset-link$`, "i"),
      );
      if (link && req.method === "POST")
        return createLink(admin(auth), link[1].toLowerCase(), b);
      if (link && req.method === "DELETE") {
        // The person it is for may close it too.
        const member = sensitive(auth);
        if (member.id !== link[1].toLowerCase()) admin(auth);
        await cancelResetLinks(pool, link[1]);
        return { ok: true };
      }
      if (path === "/api/recovery" && req.method === "GET") {
        const member = sensitive(auth);
        return {
          code: await codeFor(member.id),
          links: await linksFor(member.id, false),
        };
      }
      if (path === "/api/recovery/code" && req.method === "POST") {
        const member = sensitive(auth);
        await confirmPassword(member, b.password);
        const code = newRecoveryCode();
        await q(
          `INSERT INTO recovery_codes(member_id,code_hash) VALUES($1,$2)
           ON CONFLICT(member_id) DO UPDATE
           SET code_hash=excluded.code_hash,created_at=now(),used_at=NULL`,
          [member.id, digest(cleanRecoveryCode(code))],
        );
        return { code };
      }
      if (path === "/api/recovery/seen" && req.method === "POST") {
        const member = sensitive(auth);
        if (!Array.isArray(b.ids) || b.ids.some((id) => typeof id !== "string"))
          fail(400, "Choose the notices to close.");
        // An open link stays in view until it is used, cancelled or over.
        await q(
          `UPDATE reset_links SET seen_at=now()
           WHERE member_id=$1 AND id::text=ANY($2) AND seen_at IS NULL
             AND NOT (${OPEN} AND expires_at>now())`,
          [member.id, b.ids.slice(0, 100)],
        );
        return { ok: true };
      }
      return null;
    },
  };
}
