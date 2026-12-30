// Creates and removes only its own disposable Compose project and volume.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import {
  createVault,
  saveVault,
  unlockVault,
  recoverVault,
} from "../src/vault-crypto.ts";
const priorImage = process.env.ROLLBACK_PRIOR_IMAGE,
  candidateImage = process.env.ROLLBACK_CANDIDATE_IMAGE;
if (
  !/^sha256:[a-f0-9]{64}$/.test(priorImage || "") ||
  !/^sha256:[a-f0-9]{64}$/.test(candidateImage || "") ||
  priorImage === candidateImage
)
  throw Error(
    "Supply distinct local immutable ROLLBACK_PRIOR_IMAGE and ROLLBACK_CANDIDATE_IMAGE IDs",
  );
const project = "hcc-rollback-" + randomBytes(4).toString("hex"),
  directory = await mkdtemp(join(tmpdir(), "hcc-rollback-"));
const port = process.env.SMOKE_PORT || "8083",
  origin = "http://127.0.0.1:" + port;
const config = join(directory, "override.yaml"),
  envFile = join(directory, "smoke.env");
await writeFile(config, "services:\n  app:\n    image: " + priorImage + "\n");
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
  const vaultPassword = "rollback fixture vault password";
  const made = await createVault(vaultPassword);
  await call("/vault", "PUT", {
    version: 0,
    envelope: await saveVault(
      made.envelope,
      made.key,
      "Rollback vault content",
    ),
  });
  const preUpgradeDump = run(
    ["exec", "-T", "db", "pg_dump", "-U", "home", "-d", "home", "-Fc"],
    undefined,
    null,
  );
  const preUpgradeConfig = await readFile(envFile);
  const recordedPrior = run(["images", "-q", "app"]).trim();
  assert.ok(recordedPrior);
  await writeFile(
    config,
    "services:\n  app:\n    image: " + candidateImage + "\n",
  );
  run(["up", "-d", "--no-build", "app"]);
  await ready();
  assert.ok(
    (await call("/bootstrap")).resources.some(
      (r) => r.data.title === "Persisted list",
    ),
  );
  await call("/resources", "POST", {
    kind: "note",
    visibility: "household",
    data: { title: "After upgrade only", body: "Must disappear on rollback" },
  });
  run(["stop", "app"]);
  run(
    [
      "exec",
      "-T",
      "db",
      "pg_restore",
      "--single-transaction",
      "--clean",
      "--if-exists",
      "-U",
      "home",
      "-d",
      "home",
    ],
    preUpgradeDump,
  );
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
      "home",
    ],
    await readFile("scripts/invalidate-restored-auth.sql"),
  );
  await writeFile(envFile, preUpgradeConfig, { mode: 0o600 });
  await writeFile(config, "services:\n  app:\n    image: " + priorImage + "\n");
  run(["up", "-d", "--no-build", "app"]);
  await ready();
  assert.equal(run(["images", "-q", "app"]).trim(), recordedPrior);
  await call("/bootstrap", "GET", undefined, 401);
  await call("/login", "POST", {
    email: details.email,
    password: details.password,
  });
  const restored = await call("/bootstrap");
  assert.ok(
    restored.resources.some((r) => r.data.title === "Private restore fixture"),
  );
  assert.ok(
    !restored.resources.some((r) => r.data.title === "After upgrade only"),
  );
  const encrypted = await call("/vault");
  assert.equal(
    (await unlockVault(encrypted.envelope, vaultPassword)).text,
    "Rollback vault content",
  );
  assert.equal(
    (
      await recoverVault(
        encrypted.envelope,
        made.recoveryKey,
        "replacement fixture password",
      )
    ).text,
    "Rollback vault content",
  );
  console.log(
    "Prior image rollback passed: " + priorImage + " <- " + candidateImage,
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
  assert.equal(sql("SELECT count(*) FROM schema_migrations"), "2");
  assert.equal(sql("SELECT count(*) FROM vaults"), "1");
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
    "Rollback rehearsal complete: matching prior image/config, transactional restore, accounts/private lists/progress/vault password and recovery key, session invalidation and security smoke.",
  );
} finally {
  try {
    run(["down", "-v", "--remove-orphans"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
