import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { createApi, MODULES } from "./api.mjs";
import { calendarDate } from "./completion-policy.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";

const refused = (status, message) => (e) =>
    e.status === status && (!message || message.test(e.message)),
  move = (date, days) =>
    new Date(Date.parse(date + "T00:00:00Z") + days * 86400000)
      .toISOString()
      .slice(0, 10),
  weekday = (date) => new Date(date + "T00:00:00Z").getUTCDay() || 7,
  monday = (date) => move(date, 1 - weekday(date));

test(
  "weekday schedules: refused days, one award per date, schedule and time zone changes",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "schedule_test_" + randomUUID().replaceAll("-", "");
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
      kid = client(api, { ip: "schedule-kid" }),
      password = "a synthetic schedule fixture password";
    await owner("/setup", "POST", {
      setupToken,
      household: "Fixture",
      name: "Owner",
      email: "owner@example.test",
      password,
      timezone: "UTC",
    });
    const ownerId = (await owner("/bootstrap")).me.id,
      kidId = (await owner("/members", "POST", { name: "Kid", pin: "294715" }))
        .id;
    await kid("/login", "POST", { email: "owner@example.test", password });
    await kid("/display", "POST", {});
    await kid("/unlock", "POST", { memberId: kidId, pin: "294715" });

    const today = calendarDate(new Date(), "UTC"),
      add = async (data, kind = "chore") =>
        (
          await owner("/resources", "POST", {
            kind,
            data: { title: "Bins", assignee: kidId, stars: 2, ...data },
          })
        ).id,
      on = (...dates) => ({ repeat: "days", days: dates.map(weekday) }),
      change = async (id, data) => {
        const r = (await owner("/bootstrap")).resources.find(
          (r) => r.id === id,
        );
        await owner("/resources/" + id, "PATCH", {
          version: r.version,
          data: { ...r.data, ...data },
        });
      },
      complete = (who, id, date) =>
        who(`/resources/${id}/complete`, "POST", { memberId: kidId, date }),
      rows = async (id) =>
        (
          await pool.query(
            "SELECT period,local_date,stars FROM completions WHERE resource_id=$1 ORDER BY created_at",
            [id],
          )
        ).rows;

    await t.test("only selected days can be finished", async () => {
      const id = await add(on(today, move(today, -2)));
      await assert.rejects(
        () => complete(owner, id, move(today, -1)),
        refused(400, /not planned for \w+day\. Its days are: /),
      );
      assert.deepEqual(await rows(id), []);
      await complete(kid, id, today);
      await complete(owner, id, move(today, -2));
      assert.equal((await rows(id)).length, 2);
      const closed = await add(on(move(today, -1)));
      // Without a date the server uses today, which is not selected.
      await assert.rejects(() => complete(kid, closed), refused(400));
      await complete(kid, closed, move(today, -1));
    });

    await t.test("a routine step is refused on other days too", async () => {
      const id = await add(
          { ...on(today), title: "Swim bag", steps: ["Towel"] },
          "routine",
        ),
        tick = (date) =>
          kid(`/resources/${id}/progress`, "POST", {
            date,
            index: 0,
            done: true,
          });
      await assert.rejects(() => tick(move(today, -1)), refused(400));
      const both = await Promise.all([tick(today), tick(today)]);
      assert.ok(both.every((r) => r.completed));
      assert.equal((await rows(id)).length, 1);
    });

    await t.test("two requests at once award one time", async () => {
      const id = await add(on(today));
      await Promise.all([
        complete(kid, id, today),
        complete(kid, id, today),
        complete(owner, id, today),
      ]);
      assert.deepEqual(await rows(id), [
        { period: today, local_date: today, stars: 2 },
      ]);
    });

    await t.test("bad schedules are not saved", async () => {
      await assert.rejects(
        () => add({ repeat: "days", days: [] }),
        refused(400, /at least one day/),
      );
      await assert.rejects(
        () => add({ ...on(today), due: "25:00" }),
        refused(400, /valid time/),
      );
    });

    await t.test("who may create and finish stays the same", async () => {
      await assert.rejects(
        () =>
          kid("/resources", "POST", {
            kind: "chore",
            data: { title: "Free stars", stars: 9, ...on(today) },
          }),
        refused(403),
      );
      const id = await add({ ...on(today), assignee: ownerId });
      await assert.rejects(
        () =>
          kid(`/resources/${id}/complete`, "POST", {
            memberId: ownerId,
            date: today,
          }),
        refused(403),
      );
      const old = await add(on(move(today, -3)));
      await assert.rejects(
        () => complete(kid, old, move(today, -3)),
        refused(403),
      );
    });

    await t.test("no schedule change awards a date twice", async () => {
      const schedules = [
        { repeat: "daily" },
        { repeat: "weekly" },
        { repeat: "once" },
        on(today),
      ];
      for (const from of schedules)
        for (const to of schedules) {
          const id = await add(from);
          await complete(kid, id, today);
          const before = await rows(id);
          await change(id, to);
          await Promise.all([
            complete(kid, id, today),
            complete(owner, id, today),
          ]);
          assert.deepEqual(
            await rows(id),
            before,
            `${from.repeat} to ${to.repeat}`,
          );
        }
    });

    await t.test("a routine keeps its award after a change", async () => {
      const id = await add(
          { repeat: "once", title: "Pack", steps: ["Bag"] },
          "routine",
        ),
        tick = () =>
          kid(`/resources/${id}/progress`, "POST", { index: 0, done: true });
      await tick();
      await change(id, on(today));
      assert.equal((await tick()).completed, true);
      assert.equal((await rows(id)).length, 1);
    });

    await t.test("a change keeps history and allows other dates", async () => {
      const id = await add({ repeat: "daily" }),
        dates = [today, move(today, -1), move(today, -2)];
      for (const date of dates) await complete(owner, id, date);
      await change(id, on(move(today, -3)));
      assert.equal((await rows(id)).length, 3);
      await assert.rejects(() => complete(owner, id, today), refused(400));
      await complete(owner, id, move(today, -3));
      assert.equal((await rows(id)).length, 4);
      assert.ok(
        (await owner("/bootstrap")).completions.some(
          (c) => c.resource_id === id && c.local_date === move(today, -3),
        ),
      );
    });

    await t.test("a time zone change never awards a date twice", async () => {
      // 25 hours apart, so these two never share a date.
      const east = "Pacific/Kiritimati",
        west = "Pacific/Pago_Pago",
        zone = (timezone) =>
          owner("/household", "PATCH", {
            name: "Fixture",
            modules: MODULES,
            timezone,
          }),
        there = calendarDate(new Date(), east),
        here = calendarDate(new Date(), west);
      assert.notEqual(there, here);
      await zone(east);
      const id = await add(on(there, here)),
        weekly = await add({ repeat: "weekly" });
      await complete(kid, id);
      await complete(kid, weekly);
      await zone(west);
      await complete(kid, id);
      await complete(kid, id);
      // The first date is still in the future here.
      await assert.rejects(() => complete(owner, id, there), refused(400));
      await zone(east);
      await complete(kid, id);
      await change(weekly, { repeat: "daily" });
      await complete(kid, weekly);
      assert.deepEqual(
        (await rows(id)).map((c) => c.local_date),
        [there, here],
      );
      assert.deepEqual(await rows(weekly), [
        { period: monday(there), local_date: there, stars: 2 },
      ]);
      await zone("UTC");
    });

    await t.test("the upgrade dates old rows without losing any", async () => {
      const daily = await add({ repeat: "daily" }),
        weekly = await add({ repeat: "weekly" }),
        once = await add({ repeat: "once" }),
        insert = (id, period, at) =>
          pool.query(
            "INSERT INTO completions(id,resource_id,member_id,period,stars,created_at) VALUES($1,$2,$3,$4,1,$5)",
            [randomUUID(), id, kidId, period, at],
          );
      // Back to the table as it was before the upgrade, in this test's schema.
      await pool.query(
        'ALTER TABLE completions DROP COLUMN local_date;UPDATE household SET settings=settings||\'{"timezone":"America/Toronto"}\'',
      );
      // 02:00 UTC is still the evening before in Toronto.
      await insert(daily, "2026-06-01", "2026-06-02T15:00:00Z");
      await insert(daily, "2026-06-02", "2026-06-02T15:01:00Z");
      await insert(weekly, "2026-06-01", "2026-06-04T02:00:00Z");
      // Finished for the week before; its real date is not known.
      await insert(weekly, "2026-06-08", "2026-06-16T15:00:00Z");
      await insert(once, "once", "2026-06-04T02:00:00Z");
      // This chore was daily for a while, so two rows claim the same day.
      await insert(once, "2026-06-03", "2026-06-04T03:00:00Z");
      const count = async () =>
          (await pool.query("SELECT count(*) FROM completions")).rows[0].count,
        before = await count();
      await pool.query(
        await readFile(
          new URL("./migrations/015_completion_dates.sql", import.meta.url),
          "utf8",
        ),
      );
      assert.equal(await count(), before);
      const dates = async (id) => (await rows(id)).map((c) => c.local_date);
      assert.deepEqual(await dates(daily), ["2026-06-01", "2026-06-02"]);
      assert.deepEqual(await dates(weekly), ["2026-06-03", null]);
      assert.deepEqual(await dates(once), ["2026-06-03", null]);
    });
  },
);
