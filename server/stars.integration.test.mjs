import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createApi, MODULES } from "./api.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";

test(
  "years of stars: a short bootstrap, paged history, visibility and whole balances",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "stars_test_" + randomUUID().replaceAll("-", "");
    await root.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({
      connectionTimeoutMillis: 5000,
      options: "-c search_path=" + schema,
    });
    t.after(async () => {
      await pool.end();
      await root.query(`DROP SCHEMA ${schema} CASCADE`);
      await root.end();
    });
    await migrate(pool);
    const setupToken = await initializeSetup(pool),
      api = createApi(pool),
      owner = client(api),
      other = client(api, { ip: "stars-other" }),
      wall = client(api, { ip: "stars-wall" }),
      password = "a synthetic stars fixture password";
    await owner("/setup", "POST", {
      setupToken,
      household: "Fixture",
      name: "Owner",
      email: "owner@example.test",
      password,
    });
    const invitation = await owner("/invitations", "POST", {});
    await other("/join", "POST", {
      token: invitation.token,
      email: "other@example.test",
      name: "Other",
      password,
    });
    const ownerId = (await owner("/bootstrap")).me.id,
      otherId = (await other("/bootstrap")).me.id,
      add = async (kind, data) =>
        (await owner("/resources", "POST", { kind, data })).id,
      daily = await add("chore", {
        title: "Dishes",
        assignee: ownerId,
        stars: 1,
        repeat: "daily",
      }),
      once = await add("chore", {
        title: "Paint the shed",
        assignee: ownerId,
        stars: 5,
        repeat: "once",
      }),
      onceDeleted = await add("chore", {
        title: "Old deleted job",
        stars: 2,
        repeat: "once",
      }),
      routine = await add("routine", {
        title: "Morning",
        assignee: otherId,
        stars: 1,
        repeat: "daily",
        steps: ["Get up"],
      });
    const finish = (id, member, period, stars, age) =>
      pool.query(
        "INSERT INTO completions(id,resource_id,member_id,period,stars,created_at) VALUES($1,$2,$3,$4,$5,now()-$6::interval)",
        [randomUUID(), id, member, period, stars, age],
      );
    // 1,000 days of dishes, many saved in the same instant to test ties.
    await pool.query(
      `INSERT INTO completions(id,resource_id,member_id,period,stars,created_at)
       SELECT gen_random_uuid(),$1,$2,to_char(now()-n*interval '1 day','YYYY-MM-DD'),1,
        now()-(n/7*7)*interval '1 day'-interval '1 minute' FROM generate_series(0,999) n`,
      [daily, ownerId],
    );
    await finish(once, ownerId, "once", 5, "700 days");
    await finish(onceDeleted, ownerId, "once", 2, "800 days");
    await finish(routine, otherId, "2025-01-01", 1, "400 days");
    await finish(routine, otherId, "2025-01-02", 0, "399 days");
    await owner("/resources/" + onceDeleted, "DELETE", {});

    const boot = await owner("/bootstrap"),
      since = Date.parse(boot.starsSince),
      isRecent = (c) => c.created_at.getTime() >= since;
    await t.test("bootstrap sends recent completions only", () => {
      assert.ok(Number.isFinite(since));
      const recent = boot.completions.filter(isRecent);
      assert.ok(recent.length >= 14 && recent.length <= 28);
      // A week, plus the difference between any two time zones.
      assert.ok(Date.now() - since > 9 * 86400000);
    });
    await t.test("a one-time chore finished long ago stays finished", () => {
      assert.deepEqual(
        boot.completions
          .filter((c) => !isRecent(c))
          .map((c) => [c.resource_id, c.period, c.title]),
        [[once, "once", "Paint the shed"]],
      );
    });
    await t.test("balances and the export count every star", async () => {
      const balance = (id) =>
        Number(boot.balances.find((b) => b.id === id).balance);
      assert.equal(balance(ownerId), 1007);
      assert.equal(balance(otherId), 1);
      assert.equal((await owner("/export")).completions.length, 1002);
    });

    const pages = async (call, query = "") => {
      const all = [];
      let before = boot.starsSince;
      for (let i = 0; before; i++) {
        assert.ok(i < 200, "paging must end");
        const page = await call(
          `/stars?before=${encodeURIComponent(before)}${query}`,
        );
        assert.ok(page.stars.length <= 20);
        all.push(...page.stars);
        before = page.next;
      }
      return all;
    };
    await t.test(
      "older pages continue where bootstrap stops, without gaps or repeats",
      async () => {
        const older = await pages(owner),
          recent = boot.completions.filter(isRecent);
        // 1,000 dishes, two one-time chores and one starred routine.
        assert.equal(older.length + recent.length, 1003);
        assert.equal(
          new Set([...older, ...recent].map((c) => c.id)).size,
          1003,
        );
        assert.ok(older.every((c) => c.stars > 0 && !isRecent(c)));
        const times = older.map((c) => c.created_at.getTime());
        assert.deepEqual(
          times,
          [...times].sort((a, b) => b - a),
        );
        assert.equal(
          older.find((c) => c.resource_id === onceDeleted).title,
          "Old deleted job",
        );
      },
    );
    await t.test("without a start, the first page is the newest", async () => {
      const { stars } = await owner("/stars");
      assert.equal(stars.length, 20);
      assert.ok(isRecent(stars[0]));
    });
    await t.test("one member's stars can be paged alone", async () => {
      const mine = await pages(owner, "&member=" + otherId);
      assert.deepEqual(
        mine.map((c) => [c.member_id, c.title]),
        [[otherId, "Morning"]],
      );
    });
    await t.test("bad page requests are refused", async () => {
      for (const query of [
        "before=yesterday",
        "before=2026-02-31T00:00:00.000Z",
        "before=2026-02-01T00:00:00.000Z,not-an-id",
        "member=everyone",
      ])
        await assert.rejects(
          () => owner("/stars?" + query),
          (e) => e.status === 400,
          query,
        );
    });
    await t.test("a private item's stars stay with its owner", async () => {
      await pool.query(
        "UPDATE resources SET visibility='private' WHERE id=$1",
        [once],
      );
      const has = (rows) => rows.some((c) => c.resource_id === once);
      assert.equal(has(await pages(owner)), true);
      assert.equal(has(await pages(other)), false);
      assert.equal(has((await other("/bootstrap")).completions), false);
      await pool.query(
        "UPDATE resources SET visibility='household' WHERE id=$1",
        [once],
      );
    });
    await t.test("names need access to their module", async () => {
      const allow = (modules) =>
        pool.query("UPDATE members SET allowed_modules=$1 WHERE id=$2", [
          modules,
          otherId,
        ]);
      await allow(["rewards", "routines"]);
      const rows = await pages(other);
      for (const c of rows)
        assert.equal("title" in c, c.resource_id === routine);
      assert.ok(rows.some((c) => "title" in c));
      assert.ok(rows.some((c) => !("title" in c)));
      await allow(["chores"]);
      await assert.rejects(
        () => other("/stars"),
        (e) => e.status === 403,
      );
      await allow(null);
    });
    await t.test("a household without rewards has no history", async () => {
      await owner("/household", "PATCH", {
        name: "Fixture",
        modules: MODULES.filter((m) => m !== "rewards"),
      });
      await assert.rejects(
        () => owner("/stars"),
        (e) => e.status === 403,
      );
      await owner("/household", "PATCH", { name: "Fixture", modules: MODULES });
    });
    await t.test("signed-out visitors and Calendar Display", async () => {
      await assert.rejects(
        () => client(api)("/stars"),
        (e) => e.status === 401,
      );
      await wall("/login", "POST", { email: "owner@example.test", password });
      await wall("/display/mode", "POST", {
        mode: "calendar",
        email: "owner@example.test",
        password,
      });
      assert.equal((await wall("/bootstrap")).displayMode, "calendar");
      await assert.rejects(
        () => wall("/stars"),
        (e) => e.status === 403 && /Calendar Display/.test(e.message),
      );
    });
  },
);
