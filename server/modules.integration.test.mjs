import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createApi, MODULES } from "./api.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";
test(
  "module APIs enforce preferences, sharing, ownership, conflicts and encrypted-envelope isolation",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "module_test_" + randomUUID().replaceAll("-", "");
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
      other = client(api, { ip: "other-fixture" }),
      kid = client(api, { ip: "kid-fixture" }),
      password = "a synthetic module fixture password";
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
    const child = (
      await owner("/members", "POST", { name: "Child", pin: "294715" })
    ).id;
    await kid("/login", "POST", { email: "owner@example.test", password });
    await kid("/display", "POST", {});
    await kid("/unlock", "POST", { memberId: child, pin: "294715" });
    // Members show where their picture comes from, before and after choosing.
    const sourceOf = async (id) =>
        (await owner("/bootstrap")).members.find((m) => m.id === id)
          .avatar_source,
      ownerId = (await owner("/bootstrap")).me.id;
    assert.equal(await sourceOf(child), "initials");
    assert.equal(await sourceOf(ownerId), "gravatar");
    await owner("/members/" + child + "/avatar", "PUT", {
      source: "emoji",
      emoji: "🦊",
    });
    assert.equal(await sourceOf(child), "emoji");
    await owner("/preferences", "PATCH", {
      theme: "midnight",
      widgets: ["lists", "notes", "lists"],
    });
    // Earlier theme names are accepted and stored as their new template.
    assert.deepEqual((await owner("/bootstrap")).me.preferences, {
      theme: "futuristic",
      widgets: ["lists", "notes"],
    });
    // Saving only a theme leaves the person's chosen cards alone.
    await owner("/preferences", "PATCH", { theme: "earthy" });
    assert.deepEqual((await owner("/bootstrap")).me.preferences, {
      theme: "earthy",
      widgets: ["lists", "notes"],
    });
    await assert.rejects(
      () => other("/household", "PATCH", { name: "Changed", modules: MODULES }),
      (e) => e.status === 403,
    );
    const shared = await owner("/resources", "POST", {
      kind: "list",
      visibility: "household",
      data: { title: "Shared fixture", items: [{ text: "Milk" }] },
    });
    await kid("/resources/" + shared.id, "PATCH", {
      version: 1,
      data: { title: "Shared fixture", items: [{ text: "Milk", done: true }] },
    });
    assert.equal(
      (await owner("/bootstrap")).resources.find((r) => r.id === shared.id).data
        .items[0].done,
      true,
    );
    await assert.rejects(
      () =>
        owner("/resources/" + shared.id, "PATCH", {
          version: 1,
          data: { title: "Stale", items: [] },
        }),
      (e) => e.status === 409,
    );
    const note = await other("/resources", "POST", {
      kind: "note",
      visibility: "private",
      data: { title: "Private fixture", body: "Synthetic private data" },
    });
    assert.equal(
      (await owner("/bootstrap")).resources.some((r) => r.id === note.id),
      false,
    );
    assert.equal(
      (await owner("/export")).resources.some((r) => r.id === note.id),
      false,
    );
    await assert.rejects(
      () => owner("/resources/" + note.id, "DELETE", {}),
      (e) => e.status === 404,
    );
    const meal = await owner("/resources", "POST", {
      kind: "meal",
      visibility: "household",
      data: { title: "Dinner fixture", date: "2026-12-10" },
    });
    await assert.rejects(
      () =>
        kid("/resources/" + meal.id, "PATCH", {
          version: 1,
          data: { title: "Changed dinner", date: "2026-12-10" },
        }),
      (e) => e.status === 403,
    );
    const event = await owner("/resources", "POST", {
      kind: "event",
      visibility: "household",
      data: { title: "Appointment fixture", start: "2026-12-10T16:00:00Z" },
    });
    assert.ok(
      (await owner("/bootstrap")).resources.some((r) => r.id === event.id),
    );
    // This is an opaque storage fixture, not a cryptographic validity test.
    const wrapped = { iv: "YQ==", ciphertext: "YQ==" },
      envelope = {
        format: 1,
        iterations: 600000,
        salt: "YQ==",
        passwordWrap: wrapped,
        recoveryWrap: wrapped,
        content: wrapped,
      };
    assert.equal(
      (await other("/vault", "PUT", { version: 0, envelope })).version,
      1,
    );
    assert.equal(await owner("/vault"), null);
    assert.deepEqual((await other("/vault")).envelope, envelope);
    assert.equal((await owner("/export")).vault, null);
    await assert.rejects(
      () => other("/vault", "PUT", { version: 0, envelope }),
      (e) => e.status === 409,
    );
    assert.equal(
      (await other("/vault", "PUT", { version: 1, envelope })).version,
      2,
    );
    await assert.rejects(
      () => other("/vault", "PUT", { version: 1, envelope }),
      (e) => e.status === 409,
    );
    await owner("/household", "PATCH", {
      name: "Fixture",
      modules: ["notes"],
      timezone: "America/Toronto",
    });
    assert.equal(
      (await owner("/bootstrap")).household.settings.timezone,
      "America/Toronto",
    );
    await assert.rejects(
      () =>
        owner("/resources", "POST", {
          kind: "meal",
          data: { title: "Disabled fixture", date: "2026-12-10" },
        }),
      (e) => e.status === 403,
    );
  },
);
