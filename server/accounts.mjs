import { user, admin, sensitive } from "./permissions.mjs";
import { fail } from "./errors.mjs";
const uuid = (v) =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    v,
  );
export function accountRoutes(pool) {
  const q = (sql, args) => pool.query(sql, args);
  return async (req, res, path, b, auth) => {
    if (path === "/api/sessions" && req.method === "GET") {
      const member = sensitive(auth);
      return {
        sessions: (
          await q(
            `SELECT s.id,s.kind,s.display_mode,s.member_id,m.name,s.created_at,s.expires_at,p.id AS display_id,s.id=$2::uuid AS current FROM sessions s LEFT JOIN members m ON m.id=s.member_id LEFT JOIN sessions p ON p.token_hash=s.parent_display_hash WHERE s.expires_at>now() AND ($3 OR s.member_id=$1 OR s.created_by=$1) ORDER BY s.created_at DESC`,
            [member.id, auth.sessionId, member.role === "admin"],
          )
        ).rows,
      };
    }
    const session = path.match(/^\/api\/sessions\/([^/]+)$/);
    if (session && req.method === "DELETE") {
      const member = sensitive(auth);
      if (!uuid(session[1])) fail(404, "Session not found.");
      const result = await q(
        "DELETE FROM sessions WHERE id=$1 AND ($2 OR member_id=$3 OR created_by=$3) RETURNING id",
        [session[1], member.role === "admin", member.id],
      );
      if (!result.rowCount) fail(404, "Session not found.");
      return { ok: true };
    }
    if (path === "/api/admin/members" && req.method === "GET") {
      admin(auth);
      return {
        members: (
          await q(
            `SELECT m.id,m.name,m.role,m.disabled_at,m.password_hash IS NOT NULL AND m.email IS NOT NULL AS has_password,
              (SELECT l.expires_at FROM reset_links l WHERE l.member_id=m.id AND l.used_at IS NULL AND l.cancelled_at IS NULL AND l.expires_at>now()) AS reset_open_until
             FROM members m ORDER BY m.created_at`,
          )
        ).rows,
      };
    }
    const revoke = path.match(/^\/api\/members\/([^/]+)\/revoke-sessions$/);
    if (revoke && req.method === "POST") {
      admin(auth);
      if (!uuid(revoke[1])) fail(404, "Member not found.");
      await q("DELETE FROM sessions WHERE member_id=$1 OR created_by=$1", [
        revoke[1],
      ]);
      await q("DELETE FROM oauth_states WHERE member_id=$1", [revoke[1]]);
      return { ok: true };
    }
    const memberMatch = path.match(/^\/api\/members\/([^/]+)$/),
      restore = path.match(/^\/api\/members\/([^/]+)\/restore$/);
    if (
      (memberMatch && req.method === "DELETE") ||
      (restore && req.method === "POST")
    ) {
      const actor = admin(auth),
        id = (memberMatch || restore)[1];
      if (!uuid(id)) fail(404, "Member not found.");
      if (id === actor.id && memberMatch)
        fail(400, "You cannot remove your own access.");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(738202)");
        if (
          !(
            await client.query(
              "SELECT 1 FROM members WHERE id=$1 AND role='admin' AND disabled_at IS NULL",
              [actor.id],
            )
          ).rowCount
        )
          fail(403, "Administrator access changed. Sign in again.");
        const member = (
          await client.query("SELECT * FROM members WHERE id=$1 FOR UPDATE", [
            id,
          ])
        ).rows[0];
        if (!member) fail(404, "Member not found.");
        if (restore) {
          await client.query(
            "UPDATE members SET disabled_at=NULL WHERE id=$1",
            [id],
          );
        } else if (!member.disabled_at) {
          if (
            member.role === "admin" &&
            Number(
              (
                await client.query(
                  "SELECT count(*) FROM members WHERE role='admin' AND disabled_at IS NULL",
                )
              ).rows[0].count,
            ) <= 1
          )
            fail(400, "Keep at least one active administrator.");
          await client.query(
            "UPDATE members SET disabled_at=now() WHERE id=$1",
            [id],
          );
          await client.query(
            "DELETE FROM sessions WHERE member_id=$1 OR created_by=$1",
            [id],
          );
          await client.query("DELETE FROM oauth_states WHERE member_id=$1", [
            id,
          ]);
          await client.query(
            "UPDATE reset_links SET cancelled_at=now() WHERE (member_id=$1 OR created_by=$1) AND used_at IS NULL AND cancelled_at IS NULL",
            [id],
          );
          await client.query(
            "DELETE FROM invitations WHERE created_by=$1 AND used_at IS NULL",
            [id],
          );
          await client.query(
            "DELETE FROM calendar_connections WHERE member_id=$1",
            [id],
          );
          await client.query("DELETE FROM pin_attempts WHERE member_id=$1", [
            id,
          ]);
        }
        await client.query("COMMIT");
        return { ok: true };
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    }
    return null;
  };
}
