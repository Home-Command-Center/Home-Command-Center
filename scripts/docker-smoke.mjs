// Creates and removes only its own disposable Compose project and volume.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
const project = "hcc-smoke-" + randomBytes(4).toString("hex"),
  directory = await mkdtemp(join(tmpdir(), "hcc-smoke-"));
const port = process.env.SMOKE_PORT || "8082",
  origin = "http://127.0.0.1:" + port;
const config = join(directory, "override.yaml"),
  envFile = join(directory, "smoke.env");
await writeFile(
  config,
  `services:\n  app:\n    image: ${process.env.SMOKE_IMAGE || "homedashboard-app:latest"}\n`,
);
await writeFile(
  envFile,
  "POSTGRES_PASSWORD=" +
    randomBytes(32).toString("hex") +
    "\nAPP_PORT=" +
    port +
    "\n",
  { mode: 0o600 },
);
const command = [
  "compose",
  "-p",
  project,
  "--env-file",
  envFile,
  "-f",
  resolve("compose.yaml"),
  "-f",
  config,
];
const run = (args, input, encoding = "utf8") =>
  execFileSync("docker", [...command, ...args], {
    encoding,
    input,
    env: {
      ...process.env,
      APP_PORT: port,
      COOKIE_SECURE: "false",
      APP_ORIGIN: origin,
    },
    stdio: ["pipe", "pipe", "pipe"],
  });
async function ready() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(origin + "/api/health")).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Error("Smoke app health timeout");
}
const cookies = new Map();
async function call(path, method = "GET", body, expected = 200) {
  const response = await fetch(origin + "/api" + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      cookie: [...cookies].map(([k, v]) => k + "=" + v).join(";"),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const cookie of response.headers.getSetCookie()) {
    const [key, value] = cookie.split(";")[0].split("=");
    if (value) cookies.set(key, value);
    else cookies.delete(key);
  }
  const data = await response.json();
  assert.equal(response.status, expected, JSON.stringify(data));
  return data;
}
try {
  run(["up", "-d", "--no-build"]);
  await ready();
  assert.equal(run(["exec", "-T", "app", "id", "-u"]).trim(), "1000");
  const setupToken = run(["logs", "--no-color", "app"]).match(
    /First-run setup token .*?: ([A-Za-z0-9_-]+)/,
  )?.[1];
  assert.ok(setupToken, "First-run token is logged");
  const details = {
    name: "Smoke Owner",
    household: "Smoke Home",
    email: "smoke@example.test",
    password: "only a smoke test password",
    timezone: "America/Toronto",
  };
  await call("/setup", "POST", details, 403);
  await call("/setup", "POST", { ...details, setupToken });
  await call("/pin", "POST", { pin: "837491" });
  const member = (await call("/bootstrap")).me.id;
  await call("/resources", "POST", {
    kind: "list",
    visibility: "household",
    data: { title: "Persisted list", items: [] },
  });
  await call("/resources", "POST", {
    kind: "note",
    visibility: "private",
    data: { title: "Private restore fixture", body: "Preserve ownership" },
  });
  const routine = await call("/resources", "POST", {
    kind: "routine",
    visibility: "household",
    data: {
      title: "Restore routine",
      repeat: "daily",
      steps: ["First", "Second"],
      stars: 2,
    },
  });
  await call("/resources/" + routine.id + "/progress", "POST", {
    index: 0,
    done: true,
  });
  // The app's own backup, made with the tools inside the image.
  const checks = (await call("/setup/check?origin=" + origin)).checks;
  assert.equal(checks.find((c) => c.id === "backups").status, "ok");
  let backup = await call("/admin/backups/run", "POST", {});
  for (let i = 0; i < 60 && backup.running; i++) {
    await new Promise((r) => setTimeout(r, 500));
    backup = await call("/admin/backups");
  }
  assert.equal(backup.lastError, null, JSON.stringify(backup.lastError));
  assert.equal(backup.files.length, 1);
  const saved = run(
    ["exec", "-T", "app", "cat", "/backups/" + backup.files[0].file],
    undefined,
    null,
  );
  assert.equal(saved.length, backup.files[0].size);
  assert.match(
    run(["exec", "-T", "db", "pg_restore", "--list"], saved, "utf8"),
    /TABLE DATA public resources/,
  );
  await call("/display", "POST", {});
  const base = cookies.get("hcc_display");
  assert.ok(base);
  await call("/unlock", "POST", { memberId: member, pin: "837491" });
  assert.equal(
    (await call("/export", "GET", undefined, 403)).code,
    "REAUTH_REQUIRED",
  );
  run(["restart", "app"]);
  await ready();
  assert.equal((await call("/bootstrap")).pinSession, true);
  assert.equal(cookies.get("hcc_display"), base);
  run([
    "exec",
    "-T",
    "db",
    "psql",
    "-U",
    "home",
    "-d",
    "home",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    "UPDATE sessions SET expires_at=now()-interval '1 second' WHERE kind='pin'",
  ]);
  const expired = await call("/bootstrap");
  assert.equal(expired.display, true);
  assert.ok(expired.resources.some((r) => r.data.title === "Persisted list"));
  await call("/display", "POST", {});
  assert.equal(cookies.get("hcc_display"), base);
  const dump = run(
    ["exec", "-T", "db", "pg_dump", "-U", "home", "-d", "home", "-Fc"],
    undefined,
    null,
  );
  run(["exec", "-T", "db", "createdb", "-U", "home", "restore_fixture"]);
  run(
    [
      "exec",
      "-T",
      "db",
      "pg_restore",
      "--single-transaction",
      "-U",
      "home",
      "-d",
      "restore_fixture",
    ],
    dump,
  );
  const sql = (query) =>
    run([
      "exec",
      "-T",
      "db",
      "psql",
      "-At",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "home",
      "-d",
      "restore_fixture",
      "-c",
      query,
    ]).trim();
  assert.equal(sql("SELECT count(*) FROM resources"), "3");
  assert.equal(sql("SELECT count(*) FROM routine_progress"), "1");
  assert.equal(
    sql("SELECT count(*) FROM schema_migrations"),
    String(
      (await readdir("server/migrations")).filter((name) =>
        /^\d+_.*\.sql$/.test(name),
      ).length,
    ),
  );
  assert.ok(Number(sql("SELECT count(*) FROM sessions")) > 0);
  run(
    [
      "exec",
      "-T",
      "db",
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "home",
      "-d",
      "restore_fixture",
    ],
    await readFile("scripts/invalidate-restored-auth.sql"),
  );
  assert.equal(sql("SELECT count(*) FROM sessions"), "0");
  assert.equal(sql("SELECT count(*) FROM oauth_states"), "0");
  assert.equal(sql("SELECT count(*) FROM resources"), "3");
  run(["exec", "-T", "db", "dropdb", "-U", "home", "restore_fixture"]);
  const denied = await fetch(origin + "/api/display", {
    method: "POST",
    headers: {
      Origin: "https://untrusted.example",
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(denied.status, 403);
  const headers = await fetch(origin + "/api/health");
  assert.ok(
    headers.headers
      .get("content-security-policy")
      ?.includes("frame-ancestors 'none'"),
  );
  assert.equal(headers.headers.get("cache-control"), "no-store");
  await call("/login", "POST", {
    email: details.email,
    password: details.password,
  });
  const active = (await call("/sessions")).sessions;
  const display = active.find((s) => s.kind === "display");
  await call("/sessions/" + display.id, "DELETE", {});
  await call("/bootstrap", "GET", undefined, 401);
  console.log(
    "Docker smoke passed: fresh setup guard, non-root app, persistence/restart, restricted PIN, expiry fallback, backup/restore, display revocation, CSRF and CSP.",
  );
} finally {
  try {
    run(["down", "-v", "--remove-orphans"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
