import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createApi, MODULES } from "./api.mjs";
import { calendarDate } from "./completion-policy.mjs";
import { client, initializeSetup, migrate } from "./test-support.mjs";

const password = "a synthetic packages password",
  denied = (status) => (e) => e.status === status;

test(
  "packages: adding, status dates, surprises, screens and module controls",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "packages_test_" + randomUUID().replaceAll("-", "");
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
      other = client(api, { ip: "packages-other" }),
      wall = client(api, { ip: "packages-wall" }),
      zone = "Pacific/Kiritimati",
      today = calendarDate(new Date(), zone);
    await owner("/setup", "POST", {
      setupToken,
      household: "Fixture",
      name: "Owner",
      email: "owner@example.test",
      password,
      timezone: zone,
    });
    const { token } = await owner("/invitations", "POST", {});
    await other("/join", "POST", {
      token,
      email: "other@example.test",
      name: "Other",
      password,
    });
    const otherId = (await other("/bootstrap")).me.id,
      childId = (
        await owner("/members", "POST", { name: "Child", pin: "294715" })
      ).id;
    await wall("/login", "POST", { email: "owner@example.test", password });
    await wall("/display", "POST", {});

    const modules = (list) =>
        owner("/household", "PATCH", { name: "Fixture", modules: list }),
      seen = async (who) =>
        (await who("/bootstrap")).resources.filter((r) => r.kind === "package"),
      titles = async (who) => (await seen(who)).map((r) => r.data.title).sort(),
      add = async (who, data, rest = {}) =>
        (
          await who("/resources", "POST", {
            kind: "package",
            visibility: "household",
            data,
            ...rest,
          })
        ).id,
      change = async (who, id, data, rest = {}) => {
        const r = (await seen(who)).find((r) => r.id === id);
        await who("/resources/" + id, "PATCH", {
          version: r.version,
          data: { ...r.data, ...data },
          ...rest,
        });
      };
    await modules(MODULES);

    const id = await add(owner, {
      title: "Boots",
      carrier: "UPS",
      tracking: "SYNTHETIC-1",
      assignee: otherId,
      status: "delivered",
      statusOn: "2020-01-01",
    });

    await t.test("the server keeps the status date", async () => {
      const read = async () =>
        (await seen(owner)).find((r) => r.id === id).data;
      assert.equal((await read()).statusOn, today);
      await pool.query(
        `UPDATE resources SET data=data||'{"statusOn":"2026-01-01"}' WHERE id=$1`,
        [id],
      );
      await change(other, id, { body: "Left at the door", statusOn: today });
      assert.equal((await read()).statusOn, "2026-01-01");
      await change(other, id, { status: "problem", statusOn: "2020-01-01" });
      assert.equal((await read()).statusOn, today);
      await assert.rejects(
        add(owner, { title: "Bad", status: "lost" }),
        denied(400),
      );
    });

    await t.test(
      "a surprise stays with its owner and chosen people",
      async () => {
        const gift = await add(
          owner,
          { title: "Gift", assignee: otherId, status: "out" },
          { visibility: "private" },
        );
        assert.deepEqual(await titles(owner), ["Boots", "Gift"]);
        assert.deepEqual(await titles(other), ["Boots"]);
        assert.deepEqual(await titles(wall), ["Boots"]);
        const exported = await other("/export");
        assert.ok(!JSON.stringify(exported).includes("Gift"));
        await assert.rejects(
          other("/resources/" + gift, "PATCH", {
            version: 1,
            data: { title: "Found" },
          }),
          denied(404),
        );
        await assert.rejects(
          other("/resources/" + gift, "DELETE"),
          denied(404),
        );
        await change(owner, gift, {}, { shares: { [otherId]: "view" } });
        assert.deepEqual(await titles(other), ["Boots", "Gift"]);
        assert.deepEqual(await titles(wall), ["Boots"]);
        await assert.rejects(
          change(other, gift, { title: "Mine" }),
          denied(403),
        );
      },
    );

    await t.test("a child adds their own, not changes to others'", async () => {
      await wall("/unlock", "POST", { memberId: childId, pin: "294715" });
      const own = await add(wall, { title: "Comic" });
      await change(wall, own, { status: "shipped" });
      await assert.rejects(
        change(wall, id, { status: "delivered" }),
        denied(403),
      );
      await assert.rejects(
        wall("/resources/" + id + "/complete", "POST", {}),
        denied(400),
      );
    });

    await t.test("an admin can switch the module off and on", async () => {
      const before = await titles(owner);
      await modules(MODULES.filter((m) => m !== "packages"));
      assert.deepEqual(await titles(owner), []);
      await assert.rejects(add(owner, { title: "No" }), denied(403));
      await modules(MODULES);
      assert.deepEqual(await titles(owner), before);
    });
  },
);
