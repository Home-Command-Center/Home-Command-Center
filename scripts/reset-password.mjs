import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import pg from "pg";
import { hashPassword } from "../server/auth.mjs";

const email = (process.argv[2] || "").trim().toLowerCase();
if (!email || !process.stdin.isTTY)
  throw new Error(
    "Run interactively: docker compose exec app node scripts/reset-password.mjs member@example.com",
  );
let muted = false;
const output = new Writable({
  write(chunk, encoding, callback) {
    if (!muted) process.stdout.write(chunk);
    callback();
  },
});
const terminal = createInterface({
  input: process.stdin,
  output,
  terminal: true,
});
async function secret(prompt) {
  muted = false;
  const answer = terminal.question(prompt);
  muted = true;
  const value = await answer;
  muted = false;
  process.stdout.write("\n");
  return value;
}
const pool = new pg.Pool();
try {
  const member = (
    await pool.query("SELECT id FROM members WHERE email=$1", [email])
  ).rows[0];
  if (!member) throw new Error("No account has that email address.");
  const password = await secret("New password (input hidden): "),
    confirmation = await secret("Confirm password (input hidden): ");
  if (password.length < 12 || password.length > 256)
    throw new Error("Use between 12 and 256 characters.");
  if (password !== confirmation) throw new Error("Passwords do not match.");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE members SET password_hash=$1 WHERE id=$2", [
      await hashPassword(password),
      member.id,
    ]);
    await client.query(
      "DELETE FROM sessions WHERE member_id=$1 OR created_by=$1",
      [member.id],
    );
    await client.query("DELETE FROM oauth_states WHERE member_id=$1", [
      member.id,
    ]);
    await client.query("DELETE FROM pin_attempts WHERE member_id=$1", [
      member.id,
    ]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
  console.log(
    "Account password reset and sessions signed out. The encrypted vault and its password/recovery key are unchanged.",
  );
} finally {
  terminal.close();
  await pool.end();
}
