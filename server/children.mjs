import { hashPassword, rateLimit } from "./auth.mjs";
import { fail } from "./errors.mjs";
import { admin } from "./permissions.mjs";
import { cancelResetLinks } from "./recovery.mjs";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PIN = /^\d{6,10}$/;
/** Children who sign in with only a PIN. One with a password signs in like an
 *  adult, so their name is never shown before sign-in. */
const PICKABLE =
  "role='child' AND disabled_at IS NULL AND pin_hash IS NOT NULL AND password_hash IS NULL";

/** Children choose their own face and enter a PIN, without an adult. */
export function childService({ pool, tx, sessions, email, password }) {
  const q = (sql, args) => pool.query(sql, args);

  /** On unless an admin turned it off for the household. */
  const allowed = async () =>
    (await q("SELECT settings FROM household WHERE id=1")).rows[0]?.settings
      .childSignIn ?? true;

  /** Whether this child's picture may be shown on the sign-in page. */
  const shown = async (id) =>
    (await allowed()) &&
    (await q(`SELECT 1 FROM members WHERE id=$1 AND ${PICKABLE}`, [id]))
      .rowCount > 0;

  /** Routes that work without a session. */
  async function open(req, res, path, b) {
    if (path === "/api/children" && req.method === "GET") {
      if (!(await q("SELECT 1 FROM household")).rowCount || !(await allowed()))
        return { children: [] };
      return {
        children: (
          await q(
            `SELECT m.id,m.name,m.color,a.checked_at::text AS avatar_version
             FROM members m LEFT JOIN member_avatars a ON a.member_id=m.id
             WHERE ${PICKABLE} ORDER BY m.created_at`,
          )
        ).rows,
      };
    }
    if (path === "/api/children/sign-in" && req.method === "POST") {
      rateLimit("child-sign-in:" + req.socket.remoteAddress, 20);
      const id =
        typeof b.memberId === "string" &&
        new RegExp(`^${UUID}$`, "i").test(b.memberId)
          ? b.memberId
          : null;
      // The same answer for a wrong PIN and for someone who cannot use this.
      if (!id || !(await shown(id))) fail(401, "PIN is incorrect.");
      await sessions.checkPin(res, id, b.pin);
      // Their own session, but sensitive actions stay closed to a PIN.
      await sessions.issue(req, res, id, "personal", null, true);
      return { ok: true };
    }
    return null;
  }

  /** An admin changes how a child signs in. */
  async function route(req, path, b, auth) {
    const match = path.match(
      new RegExp(`^/api/members/(${UUID})/sign-in$`, "i"),
    );
    if (!match || req.method !== "PUT") return null;
    const id = match[1];
    admin(auth);
    if (!["pin", "password"].includes(b.way))
      fail(400, "Choose a PIN or a password.");
    const withPin = b.way === "pin";
    if (withPin && !PIN.test(b.pin || ""))
      fail(400, "Use a PIN with 6–10 digits.");
    const mail = withPin ? null : email(b.email),
      hash = await hashPassword(withPin ? b.pin : password(b.password));
    await tx(async (c) => {
      const child = (
        await c.query(
          "SELECT role,password_hash FROM members WHERE id=$1 AND disabled_at IS NULL FOR UPDATE",
          [id],
        )
      ).rows[0];
      if (!child) fail(404, "Member not found.");
      if (child.role !== "child")
        fail(403, "Adults choose their own password and PIN.");
      if (withPin) {
        await c.query(
          "UPDATE members SET pin_hash=$1,password_hash=NULL,email=NULL WHERE id=$2",
          [hash, id],
        );
        // Nothing may bring the old password back.
        await cancelResetLinks(c, id);
        await c.query("DELETE FROM recovery_codes WHERE member_id=$1", [id]);
      } else {
        // Someone's existing password is never replaced here.
        if (child.password_hash)
          fail(409, "This child already signs in with a password.");
        await c.query(
          "UPDATE members SET email=$1,password_hash=$2 WHERE id=$3",
          [mail, hash, id],
        );
      }
      await c.query("DELETE FROM pin_attempts WHERE member_id=$1", [id]);
      await c.query(
        "DELETE FROM sessions WHERE member_id=$1 OR created_by=$1",
        [id],
      );
    });
    return { ok: true };
  }
  return { open, route, shown };
}
