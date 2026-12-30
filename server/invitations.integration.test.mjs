import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createApi } from "./api.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";
test(
  "scoped invitations require the recipient PIN and do not trust recipient-supplied module grants",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool(),
      schema = "invitation_" + randomUUID().replaceAll("-", "");
    await root.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({ options: "-c search_path=" + schema });
    t.after(async () => {
      await pool.end();
      await root.query(`DROP SCHEMA ${schema} CASCADE`);
      await root.end();
    });
    await migrate(pool);
    const owner = client(createApi(pool)),
      recipient = client(createApi(pool)),
      password = "synthetic invitation password";
    await owner("/setup", "POST", {
      setupToken: await initializeSetup(pool),
      name: "Owner",
      household: "Fixture",
      email: "owner@example.test",
      password,
    });
    const invite = await owner("/invitations", "POST", {
      role: "adult",
      modules: ["lists"],
    });
    await assert.rejects(
      recipient("/join", "POST", {
        token: invite.token,
        name: "Member",
        email: "member@example.test",
        password,
      }),
      (e) => e.status === 400,
    );
    await recipient("/join", "POST", {
      token: invite.token,
      name: "Member",
      email: "member@example.test",
      password,
      pin: "837491",
      modules: ["vault"],
    });
    const boot = await recipient("/bootstrap");
    assert.deepEqual(boot.me.allowed_modules, ["lists"]);
    assert.ok(boot.members.find((m) => m.id === boot.me.id).has_pin);
    await assert.rejects(recipient("/vault"), (e) => e.status === 403);
    await assert.rejects(
      recipient("/resources", "POST", {
        kind: "note",
        data: { title: "Blocked" },
      }),
      (e) => e.status === 403,
    );
    await assert.rejects(recipient("/providers"), (e) => e.status === 403);
  },
);
