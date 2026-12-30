import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import pg from "pg";
import { createApi } from "./api.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";
import { digest } from "./auth.mjs";
import { calendarDate } from "./completion-policy.mjs";
const password = "a long fixture password";
async function fixture(t, { setup = true, legacy = false } = {}) {
  const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
    schema = "test_" + randomUUID().replaceAll("-", "");
  await root.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({
    connectionTimeoutMillis: 5000,
    options: `-c search_path=${schema}`,
  });
  t.after(async () => {
    await pool.end();
    await root.query(`DROP SCHEMA ${schema} CASCADE`);
    await root.end();
  });
  if (legacy) {
    await pool.query(
      await readFile(
        new URL("./migrations/001_prototype_baseline.sql", import.meta.url),
        "utf8",
      ),
    );
    return { pool };
  }
  await migrate(pool);
  const setupToken = await initializeSetup(pool),
    api = createApi(pool),
    owner = client(api, { ip: randomUUID() });
  if (setup)
    await owner("/setup", "POST", {
      setupToken,
      name: "Owner",
      household: "Home",
      email: "owner@example.test",
      password,
      timezone: "America/Toronto",
    });
  return { pool, api, owner, setupToken };
}
const integration = (name, fn) =>
  test(name, { skip: !process.env.INTEGRATION }, fn);
integration(
  "setup requires the installation token, rotates before setup, and cannot be replayed",
  async (t) => {
    const { pool, api, setupToken } = await fixture(t, { setup: false }),
      browser = client(api, { ip: randomUUID() });
    const body = {
      name: "Owner",
      household: "Home",
      email: "owner@example.test",
      password,
    };
    await assert.rejects(
      () => browser("/setup", "POST", body),
      (e) => e.status === 403,
    );
    await assert.rejects(
      () => browser("/setup", "POST", { ...body, setupToken: "incorrect" }),
      (e) => e.status === 403,
    );
    assert.equal(
      Number((await pool.query("SELECT count(*) FROM members")).rows[0].count),
      0,
    );
    const rotated = await initializeSetup(pool);
    assert.notEqual(rotated, setupToken);
    await assert.rejects(
      () => browser("/setup", "POST", { ...body, setupToken }),
      (e) => e.status === 403,
    );
    await browser("/setup", "POST", { ...body, setupToken: rotated });
    await assert.rejects(
      () => browser("/setup", "POST", { ...body, setupToken: rotated }),
      (e) => e.status === 409,
    );
    assert.equal(
      (await pool.query("SELECT * FROM installation_setup")).rowCount,
      0,
    );
  },
);
integration(
  "PIN sessions preserve the display login, scope privileges and recover after timeout",
  async (t) => {
    const { pool, api, owner } = await fixture(t);
    await owner("/pin", "POST", { pin: "837491" });
    const id = (await owner("/bootstrap")).me.id;
    await owner("/display", "POST", {});
    const display = owner.cookies.get("hcc_display");
    assert.ok(display);
    assert.equal(owner.cookies.has("hcc_session"), false);
    await owner("/unlock", "POST", { memberId: id, pin: "837491" });
    assert.equal(owner.cookies.get("hcc_display"), display);
    let boot = await owner("/bootstrap");
    assert.equal(boot.pinSession, true);
    assert.equal(boot.sensitiveAccess, false);
    assert.equal(boot.me.role, "admin");
    assert.equal(
      JSON.stringify(boot).includes(digest(owner.cookies.get("hcc_session"))),
      false,
    );
    await owner("/resources", "POST", {
      kind: "list",
      visibility: "household",
      data: { title: "Groceries", items: [] },
    });
    for (const [path, method, body] of [
      ["/invitations", "POST", {}],
      ["/export", "GET", {}],
      ["/members", "POST", { name: "Kid", pin: "294715" }],
      ["/household", "PATCH", { name: "Hijacked", modules: [] }],
      ["/pin", "POST", { pin: "123456" }],
      ["/sessions", "GET", {}],
      ["/calendars", "GET", {}],
    ])
      await assert.rejects(
        () => owner(path, method, body),
        (e) => e.status === 403 && e.code === "REAUTH_REQUIRED",
        path,
      );
    await assert.rejects(
      () => owner("/reauth", "POST", { password: "wrong password" }),
      (e) => e.status === 401,
    );
    await owner("/reauth", "POST", { password });
    await owner("/invitations", "POST", {});
    await pool.query(
      "UPDATE sessions SET elevated_until=now()-interval '1 second' WHERE token_hash=$1",
      [digest(owner.cookies.get("hcc_session"))],
    );
    await assert.rejects(
      () => owner("/export"),
      (e) => e.code === "REAUTH_REQUIRED",
    );
    await owner("/display", "POST", {});
    assert.equal(owner.cookies.get("hcc_display"), display);
    await owner("/unlock", "POST", { memberId: id, pin: "837491" });
    assert.equal((await owner("/bootstrap")).sensitiveAccess, false);
    await pool.query(
      "UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",
      [digest(owner.cookies.get("hcc_session"))],
    );
    boot = await owner("/bootstrap");
    assert.equal(boot.display, true);
    assert.equal(boot.me, null);
    await owner("/display", "POST", {});
    assert.equal(owner.cookies.get("hcc_display"), display);
    const restarted = client(createApi(pool), { ip: randomUUID() });
    restarted.cookies.set("hcc_display", display);
    assert.equal((await restarted("/bootstrap")).display, true);
    await restarted("/unlock", "POST", { memberId: id, pin: "837491" });
    assert.equal((await restarted("/bootstrap")).me.id, id);
  },
);
integration(
  "PIN delays persist per member across API restarts and do not lock another proxy user",
  async (t) => {
    const { pool, api, owner } = await fixture(t);
    await owner("/pin", "POST", { pin: "837491" });
    const ownerId = (await owner("/bootstrap")).me.id;
    const childId = (
      await owner("/members", "POST", { name: "Kid", pin: "294715" })
    ).id;
    await owner("/display", "POST", {});
    const first = client(api, { ip: "shared-proxy" });
    first.cookies.set("hcc_display", owner.cookies.get("hcc_display"));
    await assert.rejects(
      () => first("/unlock", "POST", { memberId: ownerId, pin: "000000" }),
      (e) => e.status === 401,
    );
    const restarted = client(createApi(pool), { ip: "shared-proxy" });
    restarted.cookies.set("hcc_display", owner.cookies.get("hcc_display"));
    await assert.rejects(
      () => restarted("/unlock", "POST", { memberId: ownerId, pin: "837491" }),
      (e) => e.status === 429,
    );
    await first("/unlock", "POST", { memberId: childId, pin: "294715" });
    assert.equal((await first("/bootstrap")).me.id, childId);
    await pool.query(
      "UPDATE pin_attempts SET blocked_until=now()-interval '1 second' WHERE member_id=$1",
      [ownerId],
    );
    await assert.rejects(
      () => restarted("/unlock", "POST", { memberId: ownerId, pin: "000000" }),
      (e) => e.status === 401,
    );
    let row = (
      await pool.query(
        "SELECT *,extract(epoch FROM(blocked_until-updated_at)) AS delay FROM pin_attempts WHERE member_id=$1",
        [ownerId],
      )
    ).rows[0];
    assert.equal(row.failure_count, 2);
    assert.equal(Number(row.delay), 2);
    await pool.query(
      "UPDATE pin_attempts SET blocked_until=now()-interval '1 second' WHERE member_id=$1",
      [ownerId],
    );
    const another = client(createApi(pool), { ip: "different-ip" });
    another.cookies.set("hcc_display", owner.cookies.get("hcc_display"));
    const attempts = await Promise.allSettled([
      restarted("/unlock", "POST", { memberId: ownerId, pin: "000000" }),
      another("/unlock", "POST", { memberId: ownerId, pin: "000000" }),
    ]);
    assert.deepEqual(attempts.map((r) => r.reason.status).sort(), [401, 429]);
    row = (
      await pool.query("SELECT * FROM pin_attempts WHERE member_id=$1", [
        ownerId,
      ])
    ).rows[0];
    assert.equal(row.failure_count, 3);
  },
);
integration(
  "children cannot farm backdated or future chore/routine stars",
  async (t) => {
    const { api, owner } = await fixture(t),
      childId = (
        await owner("/members", "POST", { name: "Kid", pin: "294715" })
      ).id;
    const chore = (
      await owner("/resources", "POST", {
        kind: "chore",
        data: { title: "Dishes", assignee: childId, stars: 1, repeat: "daily" },
      })
    ).id;
    const routine = (
      await owner("/resources", "POST", {
        kind: "routine",
        data: {
          title: "Morning",
          assignee: childId,
          steps: ["Brush teeth"],
          stars: 1,
          repeat: "daily",
        },
      })
    ).id;
    const device = client(api, { ip: randomUUID() });
    await device("/login", "POST", { email: "owner@example.test", password });
    await device("/display", "POST", {});
    await device("/unlock", "POST", { memberId: childId, pin: "294715" });
    const today = calendarDate(new Date(), "America/Toronto"),
      offset = (n) =>
        new Date(Date.parse(today + "T00:00:00Z") + n * 86400000)
          .toISOString()
          .slice(0, 10);
    for (const date of [offset(-2), offset(-31), offset(1)]) {
      await assert.rejects(
        () =>
          device("/resources/" + chore + "/complete", "POST", {
            date,
            timezone: "Pacific/Kiritimati",
          }),
        (e) => e.status === 403,
      );
      await assert.rejects(
        () =>
          device("/resources/" + routine + "/progress", "POST", {
            date,
            index: 0,
            done: true,
          }),
        (e) => e.status === 403,
      );
    }
    await device("/resources/" + chore + "/complete", "POST", { date: today });
    await device("/resources/" + chore + "/complete", "POST", {
      date: offset(-1),
    });
    await device("/resources/" + chore + "/complete", "POST", {
      date: offset(-1),
    });
    assert.equal(
      Number(
        (await owner("/bootstrap")).balances.find((b) => b.id === childId)
          .balance,
      ),
      2,
    );
    await owner("/resources/" + chore + "/complete", "POST", {
      date: offset(-2),
      memberId: childId,
    });
    assert.equal(
      Number(
        (await owner("/bootstrap")).balances.find((b) => b.id === childId)
          .balance,
      ),
      3,
    );
  },
);
integration(
  "members and individual sessions can be revoked without erasing content",
  async (t) => {
    const { api, owner } = await fixture(t),
      invite = await owner("/invitations", "POST", {}),
      other = client(api, { ip: randomUUID() });
    await other("/join", "POST", {
      token: invite.token,
      name: "Other",
      email: "other@example.test",
      password,
    });
    const otherId = (await other("/bootstrap")).me.id,
      ownerId = (await owner("/bootstrap")).me.id;
    const note = await other("/resources", "POST", {
      kind: "note",
      visibility: "private",
      data: {
        title: "Private",
        body: "Keep encrypted-vault and private ownership intact",
      },
    });
    const sessions = (await owner("/sessions")).sessions;
    assert.ok(sessions.every((s) => !("token_hash" in s)));
    const target = sessions.find((s) => s.member_id === otherId);
    await owner("/sessions/" + target.id, "DELETE", {});
    await assert.rejects(
      () => other("/bootstrap"),
      (e) => e.status === 401,
    );
    await other("/login", "POST", { email: "other@example.test", password });
    await other("/pin", "POST", { pin: "264815" });
    await owner("/members/" + otherId + "/revoke-sessions", "POST", {});
    await assert.rejects(
      () => other("/bootstrap"),
      (e) => e.status === 401,
    );
    await other("/login", "POST", { email: "other@example.test", password });
    await owner("/members/" + otherId, "DELETE", {});
    await assert.rejects(
      () => other("/bootstrap"),
      (e) => e.status === 401,
    );
    await assert.rejects(
      () => other("/login", "POST", { email: "other@example.test", password }),
      (e) => e.status === 401,
    );
    assert.equal(
      (await owner("/bootstrap")).members.some((m) => m.id === otherId),
      false,
    );
    await assert.rejects(
      () =>
        owner("/resources/" + note.id, "PATCH", {
          version: 1,
          data: { title: "Snoop" },
        }),
      (e) => e.status === 404,
    );
    await assert.rejects(
      () => owner("/members/" + ownerId, "DELETE", {}),
      (e) => e.status === 400,
    );
    await assert.rejects(
      () => owner("/members/" + ownerId, "PATCH", { role: "adult" }),
      (e) => e.status === 400,
    );
    const wall = client(api, { ip: randomUUID() });
    await wall("/login", "POST", { email: "owner@example.test", password });
    await wall("/display", "POST", {});
    await assert.rejects(
      () => wall("/unlock", "POST", { memberId: otherId, pin: "264815" }),
      (e) => e.status === 401,
    );
    await owner("/members/" + otherId + "/restore", "POST", {});
    await other("/login", "POST", { email: "other@example.test", password });
    assert.ok(
      (await other("/bootstrap")).resources.some((r) => r.id === note.id),
    );
  },
);
integration(
  "prototype migration preserves records, is repeatable, and detects changed applied SQL",
  async (t) => {
    const { pool } = await fixture(t, { legacy: true }),
      id = randomUUID(),
      resource = randomUUID();
    await pool.query("INSERT INTO household(id,name) VALUES(1,'Existing')");
    await pool.query(
      "INSERT INTO members(id,name,role) VALUES($1,'Owner','admin')",
      [id],
    );
    await pool.query(
      "INSERT INTO resources(id,kind,owner_id,visibility,data) VALUES($1,'list',$2,'household',$3)",
      [resource, id, { title: "Existing list", items: [] }],
    );
    await migrate(pool);
    await migrate(pool);
    assert.equal(
      (
        await pool.query(
          "SELECT title FROM (SELECT data->>'title' AS title FROM resources WHERE id=$1)q",
          [resource],
        )
      ).rows[0].title,
      "Existing list",
    );
    assert.equal(
      (await pool.query("SELECT * FROM schema_migrations")).rowCount,
      (await readdir(new URL("./migrations/", import.meta.url))).filter(
        (name) => /^\d+_.*\.sql$/.test(name),
      ).length,
    );
    await pool.query(
      "UPDATE schema_migrations SET checksum='changed' WHERE version='001_prototype_baseline.sql'",
    );
    await assert.rejects(() => migrate(pool), /checksum mismatch/);
  },
);
integration(
  "concurrent administrators cannot remove or demote each other past the last active admin",
  async (t) => {
    const { api, owner, pool } = await fixture(t),
      other = client(api, { ip: randomUUID() }),
      invite = await owner("/invitations", "POST", {});
    await other("/join", "POST", {
      token: invite.token,
      name: "Other",
      email: "other@example.test",
      password,
    });
    const first = (await owner("/bootstrap")).me.id,
      second = (await other("/bootstrap")).me.id;
    await owner("/members/" + second, "PATCH", { role: "admin" });
    const results = await Promise.allSettled([
      owner("/members/" + second, "DELETE", {}),
      other("/members/" + first, "PATCH", { role: "adult" }),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(
      Number(
        (
          await pool.query(
            "SELECT count(*) FROM members WHERE role='admin' AND disabled_at IS NULL",
          )
        ).rows[0].count,
      ),
      1,
    );
    const remaining = await owner("/status");
    assert.equal(remaining.setupRequired, false);
  },
);
integration(
  "an adult changes the device mode with a PIN, without gaining password rights",
  async (t) => {
    const { pool, api, owner } = await fixture(t),
      mode = (who, body) => who("/display/mode", "POST", body),
      status = (code) => (e) => e.status === code;
    await owner("/pin", "POST", { pin: "837491" });
    const ownerId = (await owner("/bootstrap")).me.id;
    await owner("/members", "POST", { name: "Kid", pin: "294715" });
    const kidId = (await owner("/bootstrap")).members.find(
      (m) => m.name === "Kid",
    ).id;
    const invite = await owner("/invitations", "POST", { role: "adult" }),
      adult = client(api);
    await adult("/join", "POST", {
      token: invite.token,
      name: "Adult",
      email: "adult@example.test",
      password,
      pin: "615243",
    });
    const adultId = (await adult("/bootstrap")).me.id;
    // On an ordinary device, a PIN never opens someone else's account.
    await assert.rejects(
      mode(adult, { mode: "hub", memberId: ownerId, pin: "837491" }),
      status(403),
    );
    await mode(owner, { mode: "calendar", memberId: ownerId, pin: "837491" });
    assert.equal((await owner("/bootstrap")).displayMode, "calendar");
    await assert.rejects(
      mode(owner, { mode: "hub", memberId: kidId, pin: "294715" }),
      status(401),
    );
    await assert.rejects(
      mode(owner, { mode: "hub", memberId: ownerId, pin: "12" }),
      status(400),
    );
    await assert.rejects(
      mode(owner, { mode: "hub", memberId: ownerId, pin: "111111" }),
      status(401),
    );
    // A wrong PIN makes the next try wait, even with the right one.
    await assert.rejects(
      mode(owner, { mode: "hub", memberId: ownerId, pin: "837491" }),
      status(429),
    );
    assert.equal((await owner("/bootstrap")).displayMode, "calendar");
    await mode(owner, { mode: "board", memberId: adultId, pin: "615243" });
    assert.equal((await owner("/bootstrap")).displayMode, "board");
    await pool.query("DELETE FROM pin_attempts");
    await mode(owner, { mode: "hub", memberId: ownerId, pin: "837491" });
    const web = await owner("/bootstrap");
    assert.equal(web.me.id, ownerId);
    assert.equal(web.displayMode, "hub");
    assert.equal(web.sensitiveAccess, false);
    await assert.rejects(
      owner("/pin", "POST", { pin: "111222" }),
      (e) => e.code === "REAUTH_REQUIRED",
    );
    await owner("/reauth", "POST", { password });
    assert.equal((await owner("/bootstrap")).sensitiveAccess, true);
    await owner("/sessions");
  },
);
integration(
  "a PIN alone cannot replace the vault of someone with a password",
  async (t) => {
    const { owner } = await fixture(t);
    const wrap = { iv: "YQ==", ciphertext: "YQ==" },
      envelope = {
        format: 1,
        iterations: 600000,
        salt: "YQ==",
        passwordWrap: wrap,
        recoveryWrap: wrap,
        content: wrap,
      },
      changed = { ...envelope, content: { iv: "Yg==", ciphertext: "Yg==" } };
    await owner("/pin", "POST", { pin: "837491" });
    await owner("/vault", "PUT", { version: 0, envelope });
    const id = (await owner("/bootstrap")).me.id;
    const kid = await owner("/members", "POST", { name: "Kid", pin: "294715" });
    await owner("/display", "POST", {});
    await owner("/unlock", "POST", { memberId: id, pin: "837491" });
    // Opening still works: the vault password is checked in the browser.
    assert.deepEqual((await owner("/vault")).envelope, envelope);
    await assert.rejects(
      () => owner("/vault", "PUT", { version: 1, envelope: changed }),
      (e) => e.status === 403 && e.code === "REAUTH_REQUIRED",
    );
    assert.deepEqual(await owner("/vault"), { envelope, version: 1 });
    await owner("/reauth", "POST", { password });
    assert.equal(
      (await owner("/vault", "PUT", { version: 1, envelope: changed })).version,
      2,
    );
    // A child with only a PIN has no password to give.
    await owner("/display", "POST", {});
    await owner("/unlock", "POST", { memberId: kid.id, pin: "294715" });
    assert.equal(
      (await owner("/vault", "PUT", { version: 0, envelope })).version,
      1,
    );
  },
);
integration(
  "a calendar display and hidden modules get no routine progress",
  async (t) => {
    const { owner } = await fixture(t);
    const { id } = await owner("/resources", "POST", {
      kind: "routine",
      visibility: "household",
      data: { title: "Morning", steps: ["Teeth", "Bag"], repeat: "daily" },
    });
    await owner(`/resources/${id}/progress`, "POST", { index: 0, done: true });
    const progress = async () =>
      (await owner("/bootstrap")).progress.map((p) => p.resource_id);
    assert.deepEqual(await progress(), [id]);
    const { settings } = (await owner("/bootstrap")).household;
    const modules = (list) =>
      owner("/household", "PATCH", {
        name: "Fixture",
        timezone: "UTC",
        modules: list,
      });
    await modules(["calendar"]);
    assert.deepEqual(await progress(), []);
    await modules(settings.modules || ["calendar", "routines"]);
    assert.deepEqual(await progress(), [id]);
    await owner("/display", "POST", {});
    assert.deepEqual(await progress(), [id], "the Family Board shows it");
    await owner("/display/mode", "POST", {
      mode: "calendar",
      email: "owner@example.test",
      password,
    });
    assert.deepEqual(await progress(), []);
  },
);
