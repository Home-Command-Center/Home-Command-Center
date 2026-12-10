import { timingSafeEqual } from "node:crypto";
import { token, digest } from "./auth.mjs";
export async function initializeSetup(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(738201)");
    if ((await client.query("SELECT id FROM household")).rowCount) {
      await client.query("DELETE FROM installation_setup");
      await client.query("COMMIT");
      return null;
    }
    const raw = process.env.SETUP_TOKEN || token();
    if (raw.length < 32 || raw.length > 256)
      throw new Error("SETUP_TOKEN must contain 32–256 characters.");
    await client.query(
      "INSERT INTO installation_setup(id,token_hash) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET token_hash=excluded.token_hash,created_at=now()",
      [digest(raw)],
    );
    await client.query("COMMIT");
    return raw;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
export async function validSetupToken(client, raw) {
  if (typeof raw !== "string" || raw.length > 256) return false;
  const row = (
    await client.query("SELECT token_hash FROM installation_setup WHERE id=1")
  ).rows[0];
  return (
    !!row &&
    timingSafeEqual(
      Buffer.from(digest(raw), "hex"),
      Buffer.from(row.token_hash, "hex"),
    )
  );
}
