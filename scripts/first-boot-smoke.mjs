// Fresh installations and restores use only uniquely named disposable projects.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes, createHash } from "node:crypto";
const directory = await mkdtemp(join(tmpdir(), "hcc-first-boot-")),
  id = randomBytes(4).toString("hex");
const blankEnv = join(directory, "empty.env"),
  override = join(directory, "override.yaml");
await writeFile(blankEnv, "", { mode: 0o600 });
await writeFile(
  override,
  `services:\n  app:\n    image: ${process.env.SMOKE_IMAGE || "homedashboard-app:latest"}\n`,
);
const fingerprint = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const environmentBefore = await readFile(".env")
  .then(fingerprint)
  .catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
function deployment(suffix, port) {
  const project = `hcc-first-boot-${id}-${suffix}`,
    origin = "http://127.0.0.1:" + port,
    cookies = new Map();
  const command = [
    "compose",
    "-p",
    project,
    "--env-file",
    blankEnv,
    "-f",
    resolve("compose.yaml"),
    "-f",
    override,
  ];
  const run = (args, input, encoding = "utf8") =>
    execFileSync("docker", [...command, ...args], {
      input,
      encoding,
      stdio: ["pipe", "pipe", "pipe"],
      env: {
        ...process.env,
        POSTGRES_PASSWORD: "",
        TOKEN_ENCRYPTION_KEY: "",
        APP_PORT: String(port),
        APP_ORIGIN: origin,
        COOKIE_SECURE: "false",
      },
    });
  async function call(path, method = "GET", body, expected = 200) {
    const response = await fetch(origin + "/api" + path, {
      method,
      headers: {
        Connection: "close",
        Cookie: [...cookies].map(([k, v]) => k + "=" + v).join(";"),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const raw of response.headers.getSetCookie()) {
      const [k, v] = raw.split(";")[0].split("=");
      if (v) cookies.set(k, v);
      else cookies.delete(k);
    }
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  }
  const secrets = () =>
    JSON.parse(
      run(["run", "--rm", "--no-deps", "-T", "secrets-init", "--export"]),
    );
  return { run, call, secrets };
}
const source = deployment("source", process.env.FIRST_BOOT_PORT || 8085),
  restored = deployment(
    "restored",
    process.env.FIRST_BOOT_RESTORE_PORT || 8086,
  );
try {
  const config = JSON.parse(source.run(["config", "--format", "json"]));
  assert.equal(config.services.app.environment.PGPASSWORD, "");
  assert.equal(
    config.services["secrets-init"].environment.POSTGRES_PASSWORD,
    "",
  );
  source.run(["up", "-d", "--no-build", "--wait", "--wait-timeout", "90"]);
  console.log("Fresh deployment started without configured credentials.");
  const generated = source.secrets();
  assert.equal(
    Buffer.from(generated.POSTGRES_PASSWORD, "base64url").length,
    32,
  );
  assert.equal(
    Buffer.from(generated.TOKEN_ENCRYPTION_KEY, "base64").length,
    32,
  );
  assert.equal(source.run(["exec", "-T", "app", "id", "-u"]).trim(), "1000");
  source.run([
    "exec",
    "-T",
    "app",
    "node",
    "--input-type=module",
    "-e",
    "import {loadRuntimeSecrets} from './server/runtime-secrets.mjs';import pg from 'pg';await loadRuntimeSecrets();const pool=new pg.Pool();await pool.query('SELECT 1');await pool.end();",
  ]);
  const setupToken = source
    .run(["logs", "--no-color", "app"])
    .match(/First-run setup token .*?: ([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(setupToken);
  const account = {
    household: "First Boot Fixture",
    name: "Fixture Admin",
    email: "bootstrap@example.test",
    password: "synthetic first boot password",
  };
  await source.call("/setup", "POST", { ...account, setupToken });
  await source.call("/resources", "POST", {
    kind: "list",
    visibility: "household",
    data: { title: "Survives restart and restore", items: [] },
  });
  const dump = source.run(
    ["exec", "-T", "db", "pg_dump", "-U", "home", "-d", "home", "-Fc"],
    undefined,
    null,
  );
  console.log(
    "Restarting the disposable deployment with its persisted volumes.",
  );
  source.run(["down"]);
  source.run(["up", "-d", "--no-build", "--wait", "--wait-timeout", "90"]);
  assert.equal(
    fingerprint(source.secrets()),
    fingerprint(generated),
    "Restart must retain both secret values",
  );
  assert.equal((await source.call("/status")).setupRequired, false);
  assert.ok(
    (await source.call("/bootstrap")).resources.some(
      (r) => r.data.title === "Survives restart and restore",
    ),
  );
  const logs = source.run(["logs", "--no-color"]);
  assert.ok(!logs.includes(generated.POSTGRES_PASSWORD));
  assert.ok(!logs.includes(generated.TOKEN_ENCRYPTION_KEY));
  console.log("Importing deployment secrets into a separate fresh volume.");
  restored.run(
    ["run", "--rm", "--no-deps", "-T", "secrets-init", "--import"],
    JSON.stringify(generated),
  );
  restored.run(["up", "-d", "--no-build", "--wait", "--wait-timeout", "90"]);
  restored.run(["stop", "app"]);
  restored.run(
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
    dump,
  );
  restored.run(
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
  restored.run([
    "up",
    "-d",
    "--no-build",
    "--wait",
    "--wait-timeout",
    "90",
    "app",
  ]);
  assert.equal(
    fingerprint(restored.secrets()),
    fingerprint(generated),
    "Restored deployment must retain original calendar key",
  );
  await restored.call("/login", "POST", {
    email: account.email,
    password: account.password,
  });
  assert.ok(
    (await restored.call("/bootstrap")).resources.some(
      (r) => r.data.title === "Survives restart and restore",
    ),
  );
  const environmentAfter = await readFile(".env")
    .then(fingerprint)
    .catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
  assert.equal(environmentAfter, environmentBefore);
  console.log(
    "First-boot smoke passed: no configured password/key, strong generated secrets, non-root file loading, restart persistence, no secret logs, separate-volume credential import and database restore; host .env unchanged.",
  );
} finally {
  try {
    source.run(["down", "-v", "--remove-orphans"]);
  } finally {
    try {
      restored.run(["down", "-v", "--remove-orphans"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}
