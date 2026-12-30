import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";

const options = new Set(process.argv.slice(2));
for (const option of options)
  if (!["--integration", "--docker"].includes(option))
    throw new Error(
      "Usage: node scripts/verify.mjs [--integration] [--docker]",
    );
const run = (args, env = process.env) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: "inherit", env });
    child.once("error", reject);
    child.once("exit", (code, signal) =>
      code === 0
        ? resolve()
        : reject(new Error(`${args[0]} failed (${signal || code})`)),
    );
  });
const tests = (await readdir("server")).filter((name) =>
  name.endsWith(".test.mjs"),
);
await run(["scripts/check-secrets.mjs", "--all"]);
await run(["node_modules/typescript/bin/tsc", "--noEmit"]);
await run(["node_modules/vite/bin/vite.js", "build"]);
await run([
  "--test",
  ...tests
    .filter((name) => !name.endsWith("integration.test.mjs"))
    .map((name) => "server/" + name),
]);
if (options.has("--integration")) {
  // Use the supplied PostgreSQL connection only to provision an isolated database.
  // Never run the tests or their fixtures against the operator's database.
  const pool = new pg.Pool();
  const database = "hcc_verify_" + randomUUID().replaceAll("-", "");
  let created = false;
  try {
    await pool.query(`CREATE DATABASE "${database}"`);
    created = true;
    await run(
      [
        "--test",
        ...tests
          .filter((name) => name.endsWith("integration.test.mjs"))
          .map((name) => "server/" + name),
      ],
      {
        ...process.env,
        PGDATABASE: database,
        INTEGRATION: "1",
      },
    );
  } finally {
    try {
      if (created) await pool.query(`DROP DATABASE "${database}" WITH (FORCE)`);
    } finally {
      await pool.end();
    }
  }
}
if (options.has("--docker")) await run(["scripts/docker-smoke.mjs"]);
console.log(
  "Verification passed. Omitted integration/Docker options are not release acceptance.",
);
