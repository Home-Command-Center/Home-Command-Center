import { timingSafeEqual } from "node:crypto";
import { token, digest } from "./auth.mjs";
import { fail } from "./errors.mjs";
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

/** Steps an admin goes through after the household exists, in order. */
export const LATER_STEPS = [
  "modules",
  "people",
  "calendars",
  "look",
  "backups",
  "finish",
];
const FIRST_STEPS = ["household", "account"];

export async function setupDraft(client) {
  const row = (await client.query("SELECT step,data FROM setup_state")).rows[0];
  return {
    step: FIRST_STEPS.includes(row?.step) ? row.step : "household",
    data: row?.data || {},
  };
}
/** Keeps what was typed so far. Anything else, such as a password, is dropped. */
export async function saveSetupDraft(client, step, input) {
  if (!FIRST_STEPS.includes(step)) fail(400, "Unknown setup step.");
  const data = {};
  for (const key of ["household", "timezone", "name", "email"])
    if (typeof input?.[key] === "string")
      data[key] = input[key].trim().slice(0, 200);
  await client.query(
    "INSERT INTO setup_state(id,step,data) VALUES(1,$1,$2) ON CONFLICT(id) DO UPDATE SET step=excluded.step,data=setup_state.data||excluded.data,updated_at=now()",
    [step, data],
  );
}
/** Progress through the later steps, or null when there is nothing left to do. */
export async function setupProgress(client) {
  const row = (await client.query("SELECT step,data FROM setup_state")).rows[0];
  return row && LATER_STEPS.includes(row.step)
    ? { step: row.step, later: row.data.later || [] }
    : null;
}
export async function saveSetupProgress(client, { step, later, finished }) {
  if (finished === true) {
    await client.query("DELETE FROM setup_state");
    return;
  }
  if (
    !LATER_STEPS.includes(step) ||
    !Array.isArray(later) ||
    later.some((s) => !LATER_STEPS.includes(s))
  )
    fail(400, "Unknown setup step.");
  // Only moves a wizard that is still open; another tab may have finished it.
  await client.query(
    "UPDATE setup_state SET step=$1,data=$2,updated_at=now() WHERE id=1",
    [step, { later: [...new Set(later)] }],
  );
}

function origin(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && url.origin === value
      ? url
      : null;
  } catch {
    return null;
  }
}
const isLocal = (host) =>
  /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/.test(host);

/**
 * Compares the server's settings with the address the browser really uses.
 * Each result says what is wrong and which line to change.
 */
export function environmentChecks(
  { browserOrigin, browserTime, backups },
  env = process.env,
  now = Date.now(),
) {
  const checks = [],
    add = (id, status, title, detail = "", fix = "") =>
      checks.push({ id, status, title, detail, fix });
  add("database", "ok", "The database works");

  if (Buffer.from(env.TOKEN_ENCRYPTION_KEY || "", "base64").length === 32)
    add("key", "ok", "The key that protects calendar sign-ins is in place");
  else
    add(
      "key",
      "warn",
      "Calendars cannot be connected yet",
      "The key that protects calendar sign-ins is missing or has the wrong length.",
      "With Docker, start the app with the supplied compose.yaml, which creates the key. Otherwise set TOKEN_ENCRYPTION_KEY to 32 random bytes in base64.",
    );

  const page = origin(browserOrigin),
    wanted = env.APP_ORIGIN || "",
    secure = env.COOKIE_SECURE || "false";
  if (!["true", "false"].includes(secure))
    add(
      "cookies",
      "fail",
      "COOKIE_SECURE has a value the app does not know",
      "It must be true or false.",
      page ? `COOKIE_SECURE=${page.protocol === "https:"}` : "",
    );
  else if (page?.protocol === "http:" && secure === "true")
    add(
      "cookies",
      "fail",
      "Signing in will not work at this address",
      "The server only allows sign-ins over HTTPS, and this page was opened over plain HTTP.",
      "Open the https:// address, or set COOKIE_SECURE=false if you do not use HTTPS.",
    );
  else if (page?.protocol === "https:" && secure !== "true")
    add(
      "cookies",
      "warn",
      "Sign-ins are not limited to HTTPS",
      "You use HTTPS, but the server would also accept sign-ins over plain HTTP.",
      "COOKIE_SECURE=true",
    );

  if (wanted && !origin(wanted))
    add(
      "address",
      "fail",
      "APP_ORIGIN is not a valid address",
      "It needs http:// or https:// and the name, with nothing after it, not even a slash.",
      page ? `APP_ORIGIN=${page.origin}` : "",
    );
  else if (wanted && page && wanted !== page.origin)
    add(
      "address",
      "fail",
      "This is not the address the server expects",
      `The server is set up for ${wanted}, but you opened ${page.origin}. Saving will be refused here.`,
      `Open ${wanted}, or set APP_ORIGIN=${page.origin}`,
    );
  else if (!wanted && page?.protocol === "https:" && secure !== "true")
    add(
      "address",
      "fail",
      "The server does not know its HTTPS address",
      "Saving will be refused until it does.",
      `APP_ORIGIN=${page.origin}`,
    );
  else add("address", "ok", "The address is right", page?.origin || "");

  if (env.PUBLIC_URL && !origin(env.PUBLIC_URL.replace(/\/$/, "")))
    add(
      "public",
      "warn",
      "PUBLIC_URL is not a valid address",
      "Google and Microsoft calendars cannot be connected until it is.",
      page ? `PUBLIC_URL=${page.origin}` : "",
    );

  if (page?.protocol === "https:")
    add("https", "ok", "The connection is private (HTTPS)");
  else if (page && isLocal(page.hostname))
    add(
      "https",
      "ok",
      "This computer can use everything",
      "Other devices need an HTTPS address for the vault and for installing the app.",
    );
  else
    add(
      "https",
      "warn",
      "The connection is not private (plain HTTP)",
      "Everyday use works. The vault, notifications and installing the app on phones need HTTPS.",
      "docs/HTTPS.md explains three ways to add it.",
    );

  if (Number.isFinite(browserTime)) {
    const minutes = Math.round(Math.abs(now - browserTime) / 60000);
    if (minutes >= 2)
      add(
        "clock",
        "warn",
        `The server’s clock differs from this device by ${minutes} minutes`,
        "Chores and events could land on the wrong day.",
        "Turn on automatic time on the server, and check this device too.",
      );
    else add("clock", "ok", "The server’s clock is right");
  }
  if (backups?.ok) add("backups", "ok", "The backup folder is ready");
  else if (backups)
    add("backups", "warn", "Automatic backups are not ready", backups.reason);
  return checks;
}
