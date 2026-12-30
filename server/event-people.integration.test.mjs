import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import pg from "pg";
import { calendarService, seal } from "./calendars.mjs";
import { createApi } from "./api.mjs";
import { digest, token } from "./auth.mjs";
import { migrate } from "./migrations.mjs";
import { client, initializeSetup } from "./test-support.mjs";

/** An empty, migrated database that disappears after the test. */
async function database(t) {
  const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
    schema = "people_test_" + randomUUID().replaceAll("-", "");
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
  await migrate(pool);
  return pool;
}

test(
  "imported events show the family members invited, or the ones an adult chose",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const pool = await database(t),
      originalFetch = globalThis.fetch,
      environment = {
        TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
        GOOGLE_CLIENT_ID: "test-client",
        GOOGLE_CLIENT_SECRET: "test-secret",
        PUBLIC_URL: "http://localhost:8081",
      },
      original = Object.keys(environment).map((k) => [k, process.env[k]]);
    t.after(() => {
      globalThis.fetch = originalFetch;
      for (const [k, v] of original)
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    });
    Object.assign(process.env, environment);
    await pool.query(
      `INSERT INTO household(id,name,settings) VALUES(1,'Test','{"modules":["calendar"]}')`,
    );
    const api = createApi(pool),
      people = {};
    for (const [name, role] of [
      ["parent", "adult"],
      ["other", "adult"],
      ["child", "child"],
    ]) {
      const id = randomUUID(),
        session = token();
      await pool.query(
        "INSERT INTO members(id,name,email,role) VALUES($1,$2,$3,$4)",
        [id, name, name + "@example.test", role],
      );
      await pool.query(
        "INSERT INTO sessions(token_hash,member_id,kind,expires_at) VALUES($1,$2,'personal',now()+interval '1 day')",
        [digest(session), id],
      );
      const call = (path, method = "GET", body = {}) =>
        api(
          {
            method,
            headers: { cookie: "hcc_session=" + session },
            socket: { remoteAddress: "people-test" },
          },
          { setHeader() {} },
          "/api" + path,
          body,
        );
      people[name] = {
        id,
        choose: (eventId, participants) =>
          call("/events/people", "PUT", { eventId, participants }),
        events: async () =>
          Object.fromEntries(
            (await call("/bootstrap")).resources.map((r) => [
              r.id.split(":").at(-1),
              r,
            ]),
          ),
      };
    }
    const { parent, other, child } = people,
      connection = randomUUID(),
      calendar = randomUUID(),
      at = (hours) => ({
        dateTime: new Date(Date.now() + hours * 3600000).toISOString(),
      }),
      remoteId = (id) => `remote:${calendar}:${id}`,
      show = (visibility) =>
        pool.query("UPDATE connected_calendars SET visibility=$1", [
          visibility,
        ]);
    await pool.query(
      "INSERT INTO calendar_connections(id,member_id,provider,secret) VALUES($1,$2,'google',$3)",
      [
        connection,
        parent.id,
        seal({ access_token: "test", expires_at: Date.now() + 3600000 }),
      ],
    );
    globalThis.fetch = async (url) =>
      Response.json(
        String(url).includes("calendarList")
          ? { items: [{ id: "primary", summary: "Mine", accessRole: "owner" }] }
          : {
              items: [
                {
                  id: "swim_1",
                  recurringEventId: "swim",
                  summary: "Swimming",
                  start: at(1),
                  end: at(2),
                  attendees: [
                    { email: "Child@example.test", responseStatus: "accepted" },
                    { email: "other@example.test", responseStatus: "declined" },
                    { email: "coach@elsewhere.test" },
                  ],
                },
                {
                  id: "swim_2",
                  recurringEventId: "swim",
                  summary: "Swimming",
                  start: at(169),
                  end: at(170),
                },
                { id: "solo", summary: "Solo", start: at(3), end: at(4) },
              ],
            },
      );
    await pool.query(
      "INSERT INTO connected_calendars(id,connection_id,member_id,remote_id,name,writable,visibility) VALUES($1,$2,$3,'primary','Mine',true,'household')",
      [calendar, connection, parent.id],
    );
    const service = calendarService(pool);
    assert.deepEqual(await service.refresh(parent.id), {
      ok: true,
      errors: [],
    });

    // Matched by account, and nobody else's address is kept.
    let seen = await other.events();
    assert.deepEqual(seen.swim_1.data.participants, [parent.id, child.id]);
    assert.deepEqual(seen.solo.data.participants, [parent.id]);
    assert.equal(seen.swim_1.data.canChoosePeople, true);
    const stored = JSON.stringify(
      (await pool.query("SELECT events FROM connected_calendars")).rows,
    );
    assert.doesNotMatch(stored, /@/);

    // An adult's choice covers every repeat and survives the next refresh.
    await other.choose(remoteId("swim_1"), [child.id, child.id]);
    await service.refresh(parent.id);
    seen = await child.events();
    for (const id of ["swim_1", "swim_2"])
      assert.deepEqual(seen[id].data.participants, [child.id]);
    assert.deepEqual(seen.solo.data.participants, [parent.id]);
    assert.equal(seen.swim_1.data.canChoosePeople, undefined);

    // Children, unknown people and unknown events are refused.
    const refused = (promise, status) =>
      assert.rejects(promise, (e) => e.status === status);
    await refused(child.choose(remoteId("solo"), [child.id]), 403);
    await refused(other.choose(remoteId("solo"), [randomUUID()]), 400);
    await refused(other.choose(remoteId("solo"), "everyone"), 400);
    await refused(other.choose(remoteId("missing"), [child.id]), 404);
    await refused(other.choose("remote:nonsense", [child.id]), 404);
    await refused(other.choose(undefined, [child.id]), 404);

    // "Busy only" hides who is involved from everyone but its owner.
    await show("busy");
    seen = await other.events();
    assert.deepEqual(seen.swim_1.data.participants, [parent.id]);
    assert.equal(seen.swim_1.data.canChoosePeople, undefined);
    await refused(other.choose(remoteId("solo"), [other.id]), 404);
    assert.deepEqual((await parent.events()).swim_1.data.participants, [
      child.id,
    ]);
    await show("private");
    assert.deepEqual(await other.events(), {});
    await refused(other.choose(remoteId("solo"), [other.id]), 404);

    // Choosing nobody goes back to the automatic match.
    await parent.choose(remoteId("swim_2"), []);
    seen = await parent.events();
    assert.deepEqual(seen.swim_1.data.participants, [parent.id, child.id]);
    assert.equal(seen.swim_1.data.peopleChosen, false);
  },
);

test(
  "members can only save themes an admin allows",
  { skip: !process.env.INTEGRATION },
  async (t) => {
    const pool = await database(t),
      setupToken = await initializeSetup(pool),
      api = createApi(pool),
      owner = client(api),
      other = client(api, { ip: "theme-other" }),
      password = "a synthetic theme fixture password",
      saved = async (who) => (await who("/bootstrap")).me.preferences;
    await owner("/setup", "POST", {
      setupToken,
      household: "Fixture",
      name: "Owner",
      email: "owner@example.test",
      password,
    });
    await other("/join", "POST", {
      token: (await owner("/invitations", "POST", {})).token,
      email: "other@example.test",
      name: "Other",
      password,
    });
    await other("/preferences", "PATCH", { theme: "industrial" });
    const limit = (memberThemes) =>
      owner("/household", "PATCH", {
        name: "Fixture",
        modules: ["calendar", "chores"],
        memberThemes,
      });
    await limit(["electric"]);
    // The earlier choice is kept; a new one has to be on the list.
    assert.equal((await saved(other)).theme, "industrial");
    await other("/preferences", "PATCH", { widgets: ["chores"] });
    assert.deepEqual(await saved(other), {
      theme: "industrial",
      widgets: ["chores"],
    });
    await assert.rejects(
      other("/preferences", "PATCH", { theme: "futuristic" }),
      (e) => e.status === 403,
    );
    await other("/preferences", "PATCH", { theme: "electric" });
    await other("/preferences", "PATCH", { theme: "earthy" });
    await owner("/preferences", "PATCH", { theme: "futuristic" });
    await assert.rejects(limit(["unknown"]), (e) => e.status === 400);
    await assert.rejects(limit("electric"), (e) => e.status === 400);
    await limit(null);
    await other("/preferences", "PATCH", { theme: "futuristic" });
  },
);
