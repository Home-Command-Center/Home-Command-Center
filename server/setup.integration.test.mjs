import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { createApi } from "./api.mjs";
import { backupService } from "./backups.mjs";
import { client, initializeSetup, migrate } from "./test-support.mjs";
const options = { skip: !process.env.INTEGRATION, timeout: 60000 };
const quiet = { log() {}, warn() {}, error() {} };
const refused = (status) => (e) => e.status === status;

/**
 * A database of its own: a backup covers the whole database.
 * It is dropped without FORCE: pool.end() returns before its connections have
 * closed, and a plain DROP waits for them instead of cutting them off.
 */
async function database(t) {
  const root = new pg.Pool(),
    name = "hcc_setup_" + randomUUID().replaceAll("-", "");
  await root.query(`CREATE DATABASE "${name}"`);
  const pool = new pg.Pool({ database: name });
  t.after(async () => {
    await pool.end();
    await root.query(`DROP DATABASE "${name}"`);
    await root.end();
  });
  return { root, pool, name };
}
async function folder(t) {
  const path = await mkdtemp(join(tmpdir(), "hcc-backup-test-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
const owner = {
  household: "Setup fixture",
  timezone: "America/Toronto",
  name: "Owner",
  email: "owner@example.test",
  password: "a synthetic setup password",
};

test(
  "setup resumes after a restart, makes one household and then closes",
  options,
  async (t) => {
    const { pool } = await database(t);
    await migrate(pool);
    const backups = backupService(pool, { directory: await folder(t) }),
      first = await initializeSetup(pool),
      browser = client(createApi(pool, { backups }), { ip: randomUUID() });
    const check = await browser("/setup/check?origin=http%3A%2F%2Flocalhost");
    assert.equal(check.checks.find((c) => c.id === "backups").status, "ok");
    for (const [path, method] of [
      ["/setup/claim", "POST"],
      ["/setup/draft", "PUT"],
    ])
      await assert.rejects(
        () => browser(path, method, { setupToken: "wrong", step: "account" }),
        refused(403),
      );
    assert.deepEqual(
      await browser("/setup/claim", "POST", { setupToken: first }),
      { step: "household", data: {} },
    );
    await browser("/setup/draft", "PUT", {
      setupToken: first,
      step: "account",
      data: { ...owner, setupToken: first },
    });
    const kept = JSON.stringify(
      (await pool.query("SELECT * FROM setup_state")).rows,
    );
    assert.ok(!kept.includes(owner.password) && !kept.includes(first));

    // A restart changes the token and keeps the answers.
    const second = await initializeSetup(pool);
    const again = client(createApi(pool, { backups }), { ip: randomUUID() });
    await assert.rejects(
      () => again("/setup/claim", "POST", { setupToken: first }),
      refused(403),
    );
    const resumed = await again("/setup/claim", "POST", { setupToken: second });
    assert.equal(resumed.step, "account");
    assert.equal(resumed.data.household, owner.household);

    // A mistake in the form does not use up the token, however often it is made.
    for (let i = 0; i < 8; i++)
      await assert.rejects(
        () =>
          again("/setup", "POST", {
            ...owner,
            email: "nonsense",
            setupToken: second,
          }),
        refused(400),
      );
    const body = { ...owner, setupToken: second, guided: true };
    // Two tabs pressing the button together still make one household.
    const both = await Promise.allSettled([
      again("/setup", "POST", body),
      client(createApi(pool, { backups }), { ip: randomUUID() })(
        "/setup",
        "POST",
        body,
      ),
    ]);
    assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM members")).rows[0].n,
      1,
    );
    for (const path of ["/setup", "/setup/claim"])
      await assert.rejects(() => again(path, "POST", body), refused(409));

    const admin = client(createApi(pool, { backups }), { ip: randomUUID() });
    await admin("/login", "POST", owner);
    assert.deepEqual((await admin("/bootstrap")).setup, {
      step: "modules",
      later: [],
    });
    await admin("/setup/progress", "PUT", {
      step: "calendars",
      later: ["people"],
    });
    await assert.rejects(
      () => admin("/setup/progress", "PUT", { step: "nonsense", later: [] }),
      refused(400),
    );
    assert.equal(await initializeSetup(pool), null);
    assert.deepEqual((await admin("/bootstrap")).setup, {
      step: "calendars",
      later: ["people"],
    });
    await admin("/setup/progress", "PUT", { finished: true });
    // A second tab that is still open cannot bring the wizard back.
    await admin("/setup/progress", "PUT", { step: "look", later: [] });
    assert.equal((await admin("/bootstrap")).setup, null);

    // Everything else about setup and backups is for admins only.
    const { token } = await admin("/invitations", "POST", {}),
      adult = client(createApi(pool, { backups }), { ip: randomUUID() });
    await adult("/join", "POST", {
      token,
      name: "Adult",
      email: "adult@example.test",
      password: owner.password,
      pin: "837491",
    });
    for (const [path, method] of [
      ["/admin/backups", "GET"],
      ["/admin/backups", "PUT"],
      ["/admin/backups/run", "POST"],
      ["/setup/check", "GET"],
      ["/setup/progress", "PUT"],
    ]) {
      await assert.rejects(() => adult(path, method), refused(403), path);
      await assert.rejects(
        () => client(createApi(pool, { backups }))(path, method),
        refused(401),
        path,
      );
    }
    const home = await adult("/bootstrap");
    assert.ok(!("setup" in home) && !("backupProblem" in home));
    // A PIN on a shared screen does not open them for an admin either.
    await admin("/pin", "POST", { pin: "837491" });
    await admin("/display", "POST", {});
    await admin("/unlock", "POST", {
      memberId: home.members.find((m) => m.role === "admin").id,
      pin: "837491",
    });
    await assert.rejects(() => admin("/admin/backups"), refused(403));
  },
);

test("setup without the wizard has no steps left over", options, async (t) => {
  const { pool } = await database(t);
  await migrate(pool);
  const setupToken = await initializeSetup(pool),
    admin = client(createApi(pool), { ip: randomUUID() });
  await admin("/setup", "POST", { ...owner, setupToken });
  assert.equal((await admin("/bootstrap")).setup, null);
});

let tools = true;
try {
  execFileSync("pg_dump", ["--version"], { stdio: "ignore" });
} catch {
  tools = false;
}
test(
  "a planned backup is checked, kept to the limit and restores elsewhere",
  {
    ...options,
    skip: options.skip || (!tools && "pg_dump is not installed here"),
  },
  async (t) => {
    const { root, pool, name } = await database(t),
      directory = await folder(t);
    await migrate(pool);
    let time = new Date("2026-01-10T12:00:00Z");
    const make = (more = {}) =>
      backupService(pool, {
        directory,
        env: {
          ...process.env,
          PGDATABASE: name,
          TOKEN_ENCRYPTION_KEY: "must-not-leak",
        },
        now: () => time,
        log: quiet,
        ...more,
      });
    const backups = make(),
      setupToken = await initializeSetup(pool),
      admin = client(createApi(pool, { backups }), { ip: randomUUID() });
    // Nothing to back up before there is a household.
    await backups.tick();
    await admin("/setup", "POST", { ...owner, setupToken });
    await admin("/resources", "POST", {
      kind: "list",
      visibility: "household",
      data: { title: "Kept in the backup", items: [] },
    });
    const schedule = { frequency: "daily", hour: 3, weekday: 0, keep: 2 };
    for (const wrong of [
      { frequency: "hourly" },
      { hour: 24 },
      { weekday: -1 },
      { keep: 0 },
      { keep: "3" },
    ])
      await assert.rejects(
        () => admin("/admin/backups", "PUT", { ...schedule, ...wrong }),
        refused(400),
      );
    await admin("/admin/backups", "PUT", schedule);
    await backups.tick();
    assert.equal((await readdir(directory)).length, 0);
    for (const day of [11, 12, 13]) {
      time = new Date(`2026-01-${day}T09:00:00Z`);
      await backups.tick();
      await backups.tick();
    }
    let status = await admin("/admin/backups");
    assert.equal(status.problem, null);
    assert.equal(status.files.length, 2);
    assert.match(status.files[0].at, /^2026-01-13/);
    assert.equal((await readdir(directory)).length, 4);
    const file = join(directory, status.files[0].file),
      manifest = JSON.parse(await readFile(file + ".json", "utf8"));
    assert.equal(manifest.size, (await stat(file)).size);
    assert.match(manifest.sha256, /^[0-9a-f]{64}$/);
    for (const path of [file, file + ".json"]) {
      assert.equal((await stat(path)).mode & 0o777, 0o600);
      assert.ok(!(await readFile(path)).includes("must-not-leak"));
    }

    // Restore into a separate, empty database.
    const copy = name + "_copy";
    await root.query(`CREATE DATABASE "${copy}"`);
    const restored = new pg.Pool({ database: copy });
    try {
      execFileSync("pg_restore", ["--single-transaction", "-d", copy, file], {
        stdio: "pipe",
      });
      await restored.query(
        await readFile("scripts/invalidate-restored-auth.sql", "utf8"),
      );
      await migrate(restored);
      const there = client(createApi(restored), { ip: randomUUID() });
      await there("/login", "POST", owner);
      assert.ok(
        (await there("/bootstrap")).resources.some(
          (r) => r.data.title === "Kept in the backup",
        ),
      );
    } finally {
      await restored.end();
      await root.query(`DROP DATABASE "${copy}"`);
    }

    // A failure keeps the older backups, tells the admin, and is tried again.
    time = new Date("2026-01-14T09:00:00Z");
    await make({ env: { PATH: "/nonexistent" } }).tick();
    status = await admin("/admin/backups");
    assert.match(status.lastError.message, /backup tool/);
    assert.equal(status.files.length, 2);
    assert.match((await admin("/bootstrap")).backupProblem, /backup tool/);
    assert.equal((await readdir(directory)).length, 4);
    await backups.tick();
    assert.ok((await admin("/admin/backups")).lastError);
    time = new Date("2026-01-14T10:01:00Z");
    await backups.tick();
    assert.equal((await admin("/bootstrap")).backupProblem, null);
    // Nothing for days, for example because the server was off.
    time = new Date("2026-01-18T11:00:00Z");
    assert.match((await admin("/bootstrap")).backupProblem, /4 days/);

    const nowhere = make({ directory: undefined });
    assert.match((await nowhere.ready()).reason, /compose\.yaml/);
  },
);
