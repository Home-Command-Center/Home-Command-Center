import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createApi } from "./api.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";
test(
  "private defaults and selected view/edit grants are enforced across bootstrap, edits, exports and displays",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const root = new pg.Pool(),
      schema = "sharing_" + randomUUID().replaceAll("-", "");
    await root.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({ options: "-c search_path=" + schema });
    t.after(async () => {
      await pool.end();
      await root.query(`DROP SCHEMA ${schema} CASCADE`);
      await root.end();
    });
    await migrate(pool);
    const api = createApi(pool),
      owner = client(api),
      other = client(api),
      third = client(api),
      password = "synthetic sharing password";
    await owner("/setup", "POST", {
      setupToken: await initializeSetup(pool),
      name: "Owner",
      household: "Fixture",
      email: "owner@example.test",
      password,
    });
    for (const [who, name] of [
      [other, "Other"],
      [third, "Third"],
    ]) {
      const invite = await owner("/invitations", "POST", {});
      await who("/join", "POST", {
        token: invite.token,
        name,
        email: name.toLowerCase() + "@example.test",
        password,
      });
    }
    const otherId = (await other("/bootstrap")).me.id;
    for (const kind of ["list", "note"]) {
      const item = await owner("/resources", "POST", {
        kind,
        data: { title: "Private default", items: [], body: "Secret" },
      });
      assert.ok(
        !(await other("/bootstrap")).resources.some((r) => r.id === item.id),
      );
      assert.ok(
        !(await other("/export")).resources.some((r) => r.id === item.id),
      );
      await owner("/resources/" + item.id, "PATCH", {
        version: 1,
        data: { title: "Selected", items: [], body: "Secret" },
        shares: { [otherId]: "view" },
      });
      assert.ok(
        (await other("/bootstrap")).resources.some((r) => r.id === item.id),
      );
      assert.ok(
        !(await third("/bootstrap")).resources.some((r) => r.id === item.id),
      );
      await assert.rejects(
        other("/resources/" + item.id, "PATCH", {
          version: 2,
          data: { title: "Blocked" },
        }),
        (e) => e.status === 403,
      );
      await owner("/resources/" + item.id, "PATCH", {
        version: 2,
        data: { title: "Selected", items: [], body: "Secret" },
        shares: { [otherId]: "edit" },
      });
      await other("/resources/" + item.id, "PATCH", {
        version: 3,
        data: { title: "Edited with permission", items: [], body: "Updated" },
      });
      await assert.rejects(
        other("/resources/" + item.id, "PATCH", {
          version: 4,
          data: { title: "Leak", items: [] },
          visibility: "household",
        }),
        (e) => e.status === 403,
      );
      await owner("/resources/" + item.id, "PATCH", {
        version: 4,
        data: { title: "Revoked", items: [] },
        shares: {},
      });
      assert.ok(
        !(await other("/bootstrap")).resources.some((r) => r.id === item.id),
      );
      await assert.rejects(
        other("/resources/" + item.id, "PATCH", {
          version: 5,
          data: { title: "Denied", items: [] },
        }),
        (e) => e.status === 404,
      );
    }
    const shared = await owner("/resources", "POST", {
      kind: "list",
      visibility: "household",
      data: { title: "Shopping", items: [] },
    });
    await other("/display", "POST", {});
    assert.ok(
      (await other("/bootstrap")).resources.some((r) => r.id === shared.id),
    );
    assert.ok(
      !(await other("/bootstrap")).resources.some(
        (r) => r.visibility === "private",
      ),
    );
  },
);
