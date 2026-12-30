import { migrate, initializeSetup, client } from "./test-support.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { createApi } from "./api.mjs";
import { randomUUID } from "node:crypto";

test(
  "PostgreSQL household permissions, invitations, stars, conflict and wall-display boundaries",
  { skip: !process.env.INTEGRATION },
  async () => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "test_" + randomUUID().replaceAll("-", "");
    await root.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({
      connectionTimeoutMillis: 5000,
      options: `-c search_path=${schema}`,
    });
    try {
      await migrate(pool);
      const setupToken = await initializeSetup(pool);
      const api = createApi(pool);
      const admin = client(api),
        other = client(api),
        child = client(api),
        guest = client(api);
      assert.equal((await guest("/status")).setupRequired, true);
      await admin("/setup", "POST", {
        setupToken,
        household: "Test home",
        name: "Admin",
        email: "admin@example.test",
        password: "a long test password",
      });
      await assert.rejects(
        () =>
          guest("/setup", "POST", {
            household: "Hijack",
            name: "X",
            email: "x@example.test",
            password: "a long test password",
          }),
        (e) => e.status === 409,
      );
      const invite = await admin("/invitations", "POST", { role: "adult" });
      await other("/join", "POST", {
        token: invite.token,
        email: "other@example.test",
        name: "Other",
        password: "another long password",
      });
      await assert.rejects(
        () =>
          guest("/join", "POST", {
            token: invite.token,
            email: "reuse@example.test",
            name: "Reuse",
            password: "another long password",
          }),
        (e) => e.status === 400,
      );
      const childId = (
        await admin("/members", "POST", { name: "Kid", pin: "294715" })
      ).id;
      await admin("/pin", "POST", { pin: "837491" });
      const adminId = (await admin("/bootstrap")).me.id;
      const note = await other("/resources", "POST", {
        kind: "note",
        visibility: "private",
        data: { title: "Private", body: "Never visible to admin" },
      });
      assert.equal(
        (await admin("/bootstrap")).resources.some((r) => r.id === note.id),
        false,
      );
      await assert.rejects(
        () =>
          admin("/resources/" + note.id, "PATCH", {
            data: { title: "Read it" },
            version: 1,
          }),
        (e) => e.status === 404,
      );
      await assert.rejects(
        () => admin("/members/" + adminId, "PATCH", { role: "adult" }),
        (e) => e.status === 400,
      );
      const chore = await admin("/resources", "POST", {
        kind: "chore",
        data: { title: "Dishes", assignee: childId, stars: 3, repeat: "daily" },
      });
      await admin("/display", "POST", {});
      assert.equal((await admin("/bootstrap")).display, true);
      await assert.rejects(
        () =>
          admin("/resources", "POST", {
            kind: "note",
            data: { title: "Nope" },
          }),
        (e) => e.status === 401,
      );
      await assert.rejects(
        () => admin("/vault"),
        (e) => e.status === 401,
      );
      await child("/login", "POST", {
        email: "admin@example.test",
        password: "a long test password",
      });
      await child("/display", "POST", {});
      await child("/unlock", "POST", { memberId: childId, pin: "294715" });
      await assert.rejects(
        () =>
          child("/resources", "POST", {
            kind: "reward",
            data: { title: "Free stars", cost: 1 },
          }),
        (e) => e.status === 403,
      );
      await Promise.all([
        child("/resources/" + chore.id + "/complete", "POST", {}),
        child("/resources/" + chore.id + "/complete", "POST", {}),
      ]);
      assert.equal(
        Number(
          (await child("/bootstrap")).balances.find((b) => b.id === childId)
            .balance,
        ),
        3,
      );
      await admin("/unlock", "POST", { memberId: adminId, pin: "837491" });
      await assert.rejects(
        () => admin("/invitations", "POST", {}),
        (e) => e.code === "REAUTH_REQUIRED",
      );
      await admin("/reauth", "POST", { password: "a long test password" });
      const reward = await admin("/resources", "POST", {
        kind: "reward",
        data: { title: "Movie", cost: 3 },
      });
      const attempts = await Promise.allSettled([
        child("/resources/" + reward.id + "/redeem", "POST", {}),
        child("/resources/" + reward.id + "/redeem", "POST", {}),
      ]);
      assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
      assert.equal(
        Number(
          (await child("/bootstrap")).balances.find((b) => b.id === childId)
            .balance,
        ),
        0,
      );
      const list = await admin("/resources", "POST", {
        kind: "list",
        data: { title: "Groceries", items: [] },
      });
      await admin("/resources/" + list.id, "PATCH", {
        version: 1,
        data: { title: "Groceries", items: [{ text: "Milk" }] },
      });
      await assert.rejects(
        () =>
          admin("/resources/" + list.id, "PATCH", {
            version: 1,
            data: { title: "Stale", items: [] },
          }),
        (e) => e.status === 409,
      );
      assert.equal(
        (await admin("/export")).resources.some((r) => r.id === note.id),
        false,
      );
      const replayId = randomUUID(),
        createBody = {
          id: replayId,
          kind: "list",
          visibility: "household",
          data: { title: "Retry safe", items: [] },
        };
      await admin("/resources", "POST", createBody);
      assert.equal(
        (await admin("/resources", "POST", createBody)).duplicate,
        true,
      );
      await assert.rejects(
        () => other("/resources", "POST", createBody),
        (e) => e.status === 409,
      );
      await child("/resources/" + replayId, "PATCH", {
        version: 1,
        data: { title: "Retry safe", items: [{ text: "Apples", done: true }] },
      });
      const routine = await admin("/resources", "POST", {
        kind: "routine",
        data: {
          title: "Morning",
          assignee: childId,
          repeat: "daily",
          stars: 2,
          steps: ["Get dressed", "Brush teeth"],
        },
      });
      await assert.rejects(
        () => child("/resources/" + routine.id + "/complete", "POST", {}),
        (e) => e.status === 400,
      );
      await child("/resources/" + routine.id + "/progress", "POST", {
        index: 0,
        done: true,
      });
      assert.deepEqual(
        (await child("/bootstrap")).progress.find(
          (p) => p.resource_id === routine.id,
        ).steps,
        [0],
      );
      await Promise.all([
        child("/resources/" + routine.id + "/progress", "POST", {
          index: 1,
          done: true,
        }),
        child("/resources/" + routine.id + "/progress", "POST", {
          index: 1,
          done: true,
        }),
      ]);
      assert.equal(
        Number(
          (await child("/bootstrap")).balances.find((b) => b.id === childId)
            .balance,
        ),
        2,
      );
      await admin("/resources/" + routine.id, "DELETE", {});
      await admin("/resources/" + routine.id, "DELETE", {});
      assert.equal(
        Number(
          (await child("/bootstrap")).balances.find((b) => b.id === childId)
            .balance,
        ),
        2,
        "archiving a routine preserves earned stars",
      );
      const earned = async () =>
        (await child("/bootstrap")).completions.find(
          (c) => c.resource_id === routine.id,
        );
      assert.deepEqual(
        [(await earned()).kind, (await earned()).title],
        ["routine", "Morning"],
        "a star still says what it was for after the routine is deleted",
      );
      await pool.query("UPDATE members SET allowed_modules=$1 WHERE id=$2", [
        ["rewards"],
        childId,
      ]);
      assert.equal(
        "title" in (await earned()),
        false,
        "no names from a module this person may not open",
      );
      await pool.query("UPDATE members SET allowed_modules=NULL WHERE id=$1", [
        childId,
      ]);
      await admin("/household", "PATCH", { name: "Test", modules: ["notes"] });
      await assert.rejects(
        () => child("/resources/" + chore.id + "/complete", "POST", {}),
        (e) => e.status === 403,
      );
    } finally {
      await pool.end();
      await root.query(`DROP SCHEMA ${schema} CASCADE`);
      await root.end();
    }
  },
);
