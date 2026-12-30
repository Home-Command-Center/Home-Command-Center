import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createApi, MODULES } from "./api.mjs";
import { calendarDate } from "./completion-policy.mjs";
import { addDays } from "./habit-rules.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";

const PASSWORD = "a synthetic habits password",
  PIN = "294715",
  DAILY = { type: "daily" },
  denied = (status) => (e) => e.status === status;

test(
  "habits: ownership, suggestions, check-ins, privacy and module controls",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "habits_test_" + randomUUID().replaceAll("-", "");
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
      person = (name) => client(api, { ip: "habits-" + name }),
      owner = person("owner"),
      adult = person("adult"),
      jenny = person("jenny"),
      board = person("board"),
      hall = person("hall"),
      // About midday there now, so no test runs across midnight.
      offset = new Date().getUTCHours() - 12,
      timezone = "Etc/GMT" + (offset < 0 ? offset : "+" + offset),
      today = calendarDate(new Date(), timezone),
      yesterday = addDays(today, -1);
    await owner("/setup", "POST", {
      setupToken,
      household: "Fixture",
      name: "Owner",
      email: "owner@example.test",
      password: PASSWORD,
      timezone,
    });
    for (const [who, name, role] of [
      [adult, "Adult", "adult"],
      [jenny, "Jenny", "child"],
    ]) {
      const { token } = await owner("/invitations", "POST", { role });
      await who("/join", "POST", {
        token,
        email: name.toLowerCase() + "@example.test",
        name,
        password: PASSWORD,
      });
    }
    const idOf = async (who) => (await who("/bootstrap")).me.id,
      ownerId = await idOf(owner),
      adultId = await idOf(adult),
      jennyId = await idOf(jenny),
      kidId = (await owner("/members", "POST", { name: "Johnny", pin: PIN }))
        .id;
    for (const [device, mode] of [
      [board, "board"],
      [hall, "calendar"],
    ]) {
      await device("/login", "POST", {
        email: "owner@example.test",
        password: PASSWORD,
      });
      await device("/display/mode", "POST", {
        mode,
        memberId: ownerId,
        password: PASSWORD,
      });
    }

    const add = async (who, change = {}) => {
        const id = randomUUID();
        await who("/habits", "POST", {
          id,
          title: "Secret walk",
          schedule: DAILY,
          ...change,
        });
        return id;
      },
      mine = async (who, id) =>
        (await who("/habits")).mine.find((h) => h.id === id),
      step = async (who, id, action, version) =>
        who(`/habits/${id}/${action}`, "POST", {
          version: version ?? (await mine(who, id)).version,
        }),
      check = (who, id, state, day = today) =>
        who(`/habits/${id}/check`, "PUT", { day, state }),
      edit = async (who, id, change) => {
        const h = await mine(who, id);
        return who("/habits/" + id, "PATCH", {
          title: h.title,
          emoji: h.emoji,
          schedule: h.schedule,
          shared: h.shared,
          version: h.version,
          ...change,
        });
      },
      stateOn = async (who, id, day) =>
        (await who("/habits?date=" + day)).mine
          .find((h) => h.id === id)
          .days.find((d) => d.day === day).state,
      // Only a database can make a habit older than today.
      startEarlier = async (id, days) => {
        for (const sql of [
          "UPDATE habits SET started_on=started_on-$2::int WHERE id=$1",
          "UPDATE habit_schedules SET from_day=from_day-$2::int WHERE habit_id=$1",
        ])
          await pool.query(sql, [id, days]);
      },
      writes = (id) => [
        [
          "/habits/" + id,
          "PATCH",
          { title: "Taken", schedule: DAILY, shared: true, version: 1 },
        ],
        ...["accept", "decline", "pause", "resume", "archive", "restore"].map(
          (action) => [`/habits/${id}/${action}`, "POST", { version: 1 }],
        ),
        [`/habits/${id}/check`, "PUT", { day: today, state: "done" }],
        [`/habits/${id}/check`, "PUT", { day: today, state: null }],
      ];

    const secret = await add(jenny);

    await t.test("everyone makes and changes their own habits", async () => {
      const id = await add(adult, {
        title: " Read ",
        emoji: "📖",
        schedule: { type: "days", days: [3, 1] },
      });
      const h = await mine(adult, id);
      assert.equal(h.title, "Read");
      assert.deepEqual(h.schedule, { type: "days", days: [1, 3] });
      assert.equal(h.shared, false);
      await edit(adult, id, { title: "Read more", schedule: DAILY });
      assert.equal((await mine(adult, id)).title, "Read more");
      await assert.rejects(edit(adult, id, { version: 1 }), denied(409));
      for (const bad of [
        { title: " " },
        { title: "x".repeat(121) },
        { emoji: "words" },
        { schedule: { type: "times", times: 7 } },
        { shared: "yes" },
      ]) {
        await assert.rejects(edit(adult, id, bad), denied(400));
        await assert.rejects(add(adult, bad), denied(400));
      }
      await assert.rejects(
        adult("/habits", "POST", { id: "x", title: "A", schedule: DAILY }),
        denied(400),
      );
      await step(adult, id, "archive");
    });

    await t.test("sending the same habit twice adds one", async () => {
      const id = randomUUID(),
        body = { id, title: "Stretch", schedule: DAILY };
      const answers = await Promise.all([
        adult("/habits", "POST", body),
        adult("/habits", "POST", body),
      ]);
      assert.equal(answers.filter((a) => a.duplicate).length, 1);
      await assert.rejects(owner("/habits", "POST", body), denied(409));
      assert.equal(
        (await adult("/habits")).mine.filter((h) => h.id === id).length,
        1,
      );
    });

    await t.test("a private habit reaches nobody else", async () => {
      for (const who of [owner, adult]) {
        for (const path of [
          "/habits",
          "/habits?view=month",
          "/bootstrap",
          "/export",
          "/stars",
        ])
          assert.ok(
            !JSON.stringify(await who(path)).includes("Secret walk"),
            path,
          );
        for (const [path, method, body] of writes(secret))
          await assert.rejects(who(path, method, body), denied(404), path);
      }
      for (const who of [jenny, board, hall])
        assert.ok(
          !JSON.stringify(await who("/bootstrap")).includes("Secret walk"),
        );
      const own = await jenny("/export");
      assert.deepEqual(
        own.habits.map((h) => h.title),
        ["Secret walk"],
      );
      assert.equal((await mine(jenny, secret)).version, 1);
    });

    await t.test("a shared habit can be seen but not changed", async () => {
      await edit(jenny, secret, { shared: true });
      const seen = (await owner("/habits")).shared;
      assert.deepEqual(
        seen.map((h) => [h.id, h.owner_id]),
        [[secret, jennyId]],
      );
      for (const key of ["version", "recent", "shared", "suggested_by"])
        assert.ok(!(key in seen[0]), key);
      for (const [path, method, body] of writes(secret))
        await assert.rejects(owner(path, method, body), denied(403), path);
      for (const who of [owner, board, hall])
        assert.ok(
          !JSON.stringify(await who("/bootstrap")).includes("Secret walk"),
        );
      assert.deepEqual((await owner("/export")).habits, []);
      // Someone whose access was removed is no longer shown.
      const disabled = (at) =>
        pool.query("UPDATE members SET disabled_at=$1 WHERE id=$2", [
          at,
          jennyId,
        ]);
      await disabled(new Date());
      assert.deepEqual((await owner("/habits")).shared, []);
      await assert.rejects(jenny("/habits"), denied(401));
      await disabled(null);
      await step(jenny, secret, "archive");
      assert.deepEqual((await owner("/habits")).shared, []);
      await step(jenny, secret, "restore");
      await edit(jenny, secret, { shared: false });
      assert.deepEqual((await owner("/habits")).shared, []);
    });

    await t.test("shared screens and PIN sessions are refused", async () => {
      const refused = async (who) => {
        for (const [path, method, body] of [
          ["/habits", "GET", {}],
          ["/habits?view=month", "GET", {}],
          [
            "/habits",
            "POST",
            { id: randomUUID(), title: "Wall", schedule: DAILY },
          ],
          ...writes(secret),
        ])
          await assert.rejects(
            who(path, method, body),
            (e) => [401, 403].includes(e.status),
            method + " " + path,
          );
      };
      await refused(board);
      await refused(hall);
      await board("/unlock", "POST", { memberId: kidId, pin: PIN });
      assert.equal((await board("/bootstrap")).sessionKind, "pin");
      await refused(board);
      await board("/display", "POST", {});
      // Even the owner's password on the wall leaves habits out.
      const habit = await add(owner, { title: "Owner only" });
      await board("/login", "POST", {
        email: "owner@example.test",
        password: PASSWORD,
      });
      await refused(board);
      await board("/reauth", "POST", { password: PASSWORD });
      assert.deepEqual((await board("/export")).habits, []);
      await board("/display", "POST", {});
      await step(owner, habit, "archive");
    });

    await t.test("suggestions start only after a yes", async () => {
      await assert.rejects(
        add(jenny, { memberId: adultId }),
        denied(403),
        "children suggest to nobody",
      );
      assert.deepEqual((await jenny("/habits")).people, []);
      assert.deepEqual(
        (await owner("/habits")).people.map((p) => p.id),
        [adultId, jennyId],
      );
      // A child with only a PIN could never answer.
      for (const memberId of [kidId, randomUUID(), "someone"])
        await assert.rejects(add(owner, { memberId }), denied(400));

      const id = await add(adult, {
        title: "Practise piano",
        memberId: jennyId,
        shared: true,
      });
      const waiting = await jenny("/habits");
      assert.ok(!waiting.mine.some((h) => h.id === id));
      const [offer] = waiting.suggestions;
      assert.equal(offer.id, id);
      assert.equal(offer.suggested_by, adultId);
      assert.deepEqual(
        (await adult("/habits")).sent.map((h) => h.id),
        [id],
      );
      assert.deepEqual((await owner("/habits")).sent, []);
      await assert.rejects(check(jenny, id, "done"), denied(409));
      await assert.rejects(
        jenny("/habits/" + id, "PATCH", {
          title: "Mine",
          schedule: DAILY,
          shared: false,
          version: 1,
        }),
        denied(409),
      );
      const outsiders = async () => {
        for (const who of [adult, owner])
          for (const [path, method, body] of writes(id))
            await assert.rejects(who(path, method, body), denied(404), path);
      };
      await outsiders();
      // It waited five days: they are not held against anyone.
      await pool.query(
        "UPDATE habit_schedules SET from_day=from_day-5 WHERE habit_id=$1",
        [id],
      );
      await step(jenny, id, "accept", 1);
      const accepted = await mine(jenny, id);
      assert.equal(accepted.shared, false);
      assert.equal(await stateOn(jenny, id, yesterday), "before");
      assert.equal(await stateOn(jenny, id, today), "open");
      await outsiders();
      const sender = await adult("/habits");
      assert.deepEqual(sender.sent, []);
      assert.ok(!JSON.stringify(sender).includes("Practise piano"));
      await edit(jenny, id, { title: "Piano my way" });
      await assert.rejects(step(jenny, id, "decline"), denied(409));

      const no = await add(owner, { title: "Tidy up", memberId: jennyId });
      await step(jenny, no, "decline", 1);
      assert.deepEqual((await owner("/habits")).sent, []);
      assert.deepEqual((await jenny("/habits")).suggestions, []);
      // Two answers at once: one counts.
      const both = await add(owner, { title: "Race", memberId: jennyId }),
        answers = await Promise.allSettled([
          step(jenny, both, "accept", 1),
          step(jenny, both, "decline", 1),
        ]);
      assert.equal(answers.filter((a) => a.status === "fulfilled").length, 1);
    });

    await t.test("check-ins: today and yesterday, with undo", async () => {
      const id = await add(adult, { title: "Water" });
      await assert.rejects(check(adult, id, "done", yesterday), denied(400));
      await startEarlier(id, 3);
      assert.equal(await stateOn(adult, id, yesterday), "missed");
      await check(adult, id, "done", yesterday);
      await check(adult, id, "skipped");
      assert.deepEqual((await mine(adult, id)).streak, {
        unit: "day",
        current: 1,
        best: 1,
      });
      await check(adult, id, "done");
      assert.equal((await mine(adult, id)).streak.current, 2);
      await check(adult, id, null, yesterday);
      assert.equal(await stateOn(adult, id, yesterday), "missed");
      for (const day of [
        addDays(today, -2),
        addDays(today, 1),
        "2026-02-30",
        undefined,
        null,
      ])
        for (const state of ["done", null])
          await assert.rejects(
            adult(`/habits/${id}/check`, "PUT", { day, state }),
            denied(400),
          );
      for (const state of ["missed", undefined, true])
        await assert.rejects(check(adult, id, state), denied(400));
    });

    await t.test("two devices checking in at once save one day", async () => {
      const id = await add(adult, { title: "Twice" });
      await Promise.all([
        check(adult, id, "done"),
        check(adult, id, "done"),
        check(adult, id, "done"),
      ]);
      assert.equal(
        (await pool.query("SELECT 1 FROM habit_days WHERE habit_id=$1", [id]))
          .rowCount,
        1,
      );
      assert.equal((await mine(adult, id)).streak.current, 1);
      await Promise.all([
        check(adult, id, "done"),
        check(adult, id, "skipped"),
      ]);
      assert.ok(["done", "skipped"].includes(await stateOn(adult, id, today)));
    });

    await t.test("pausing, archiving and coming back", async () => {
      const id = await add(adult, { title: "Run" });
      await startEarlier(id, 5);
      await step(adult, id, "pause");
      assert.equal(await stateOn(adult, id, today), "paused");
      await assert.rejects(check(adult, id, "done"), denied(400));
      await assert.rejects(step(adult, id, "pause"), denied(409));
      // Paused and resumed on one day leaves nothing behind.
      await step(adult, id, "resume");
      assert.equal(await stateOn(adult, id, today), "open");
      await step(adult, id, "archive");
      await assert.rejects(check(adult, id, "done"), denied(409));
      await assert.rejects(edit(adult, id, { title: "No" }), denied(409));
      await pool.query(
        "UPDATE habit_pauses SET from_day=from_day-3 WHERE habit_id=$1",
        [id],
      );
      await step(adult, id, "restore");
      assert.equal(await stateOn(adult, id, yesterday), "paused");
      assert.equal(await stateOn(adult, id, addDays(today, -4)), "missed");
      assert.equal(await stateOn(adult, id, today), "open");
    });

    await t.test("a new schedule applies from today", async () => {
      const id = await add(adult, { title: "Sketch" });
      await startEarlier(id, 7);
      const weekday = ((new Date(today).getUTCDay() + 6) % 7) + 1,
        other = (weekday % 7) + 1;
      await edit(adult, id, { schedule: { type: "days", days: [other] } });
      assert.equal(await stateOn(adult, id, yesterday), "missed");
      assert.equal(await stateOn(adult, id, today), "rest");
      await assert.rejects(check(adult, id, "done"), denied(400));
      // A second change on the same day replaces the first.
      await edit(adult, id, { schedule: { type: "times", times: 2 } });
      const h = await mine(adult, id);
      assert.equal(h.streak.unit, "week");
      assert.equal(await stateOn(adult, id, yesterday), "missed");
      assert.equal(
        (
          await pool.query("SELECT 1 FROM habit_schedules WHERE habit_id=$1", [
            id,
          ])
        ).rowCount,
        2,
      );
    });

    await t.test("boards refuse strange dates and views", async () => {
      assert.equal(
        (await adult("/habits?view=month&date=2027-02-10")).mine[0].days.length,
        28,
      );
      for (const query of ["view=year", "date=2026-02-30", "date=1e9"])
        await assert.rejects(adult("/habits?" + query), denied(400));
      await assert.rejects(adult("/habits/" + randomUUID()), denied(404));
    });

    await t.test("the module can be off for one person or all", async () => {
      await edit(jenny, secret, { shared: true });
      const allow = (list) =>
        pool.query("UPDATE members SET allowed_modules=$1 WHERE id=$2", [
          list,
          jennyId,
        ]);
      const refused = async (who, id) => {
        await assert.rejects(who("/habits"), denied(403));
        await assert.rejects(add(who), denied(403));
        for (const [path, method, body] of writes(id))
          await assert.rejects(who(path, method, body), denied(403), path);
      };
      await allow(MODULES.filter((m) => m !== "habits"));
      await refused(jenny, secret);
      const without = await owner("/habits");
      assert.deepEqual(without.shared, []);
      assert.ok(!without.people.some((p) => p.id === jennyId));
      await assert.rejects(add(owner, { memberId: jennyId }), denied(400));
      await allow(null);

      const household = (modules) =>
        owner("/household", "PATCH", { name: "Fixture", modules });
      assert.ok(MODULES.includes("habits"));
      await household(MODULES.filter((m) => m !== "habits"));
      for (const who of [owner, jenny]) await refused(who, secret);
      await household(MODULES);
      assert.equal((await owner("/habits")).shared.length, 1);
      // A household from before habits existed: off until an admin adds it.
      await pool.query("UPDATE household SET settings=settings-'modules'");
      await refused(owner, secret);
    });
  },
);
