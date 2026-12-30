import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { createApi, MODULES } from "./api.mjs";
import { client, initializeSetup, migrate } from "./test-support.mjs";

const password = "a long fixture password";
const integration = (name, fn) =>
  test(name, { skip: !process.env.INTEGRATION }, fn);
const refused = (status, code) => (e) =>
  e.status === status && (!code || e.code === code);

async function fixture(t) {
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
  await migrate(pool);
  const api = createApi(pool),
    // Every browser has its own address, so rate limits do not mix.
    browser = () => client(api, { ip: randomUUID() }),
    owner = browser();
  await owner("/setup", "POST", {
    setupToken: await initializeSetup(pool),
    name: "Owner",
    household: "Home",
    email: "owner@example.test",
    password,
    timezone: "UTC",
  });
  const child = (body) =>
    owner("/members", "POST", { name: "Kid", ...body }).then((r) => r.id);
  const settings = async (change) =>
    owner("/household", "PATCH", { name: "Home", modules: MODULES, ...change });
  return { pool, browser, owner, child, settings };
}

integration("a child with a PIN signs in on any device", async (t) => {
  const { pool, browser, owner, child } = await fixture(t);
  const id = await child({ pin: "294715" }),
    device = browser();
  const { children } = await device("/children");
  assert.deepEqual(
    children.map((c) => [c.id, c.name]),
    [[id, "Kid"]],
  );
  assert.deepEqual(Object.keys(children[0]).sort(), [
    "avatar_version",
    "color",
    "id",
    "name",
  ]);
  assert.ok((await device(`/members/${id}/avatar`)).binary);
  const ownerId = (await owner("/bootstrap")).me.id;
  await assert.rejects(
    () => device(`/members/${ownerId}/avatar`),
    refused(401),
  );
  await assert.rejects(
    () => device("/children/sign-in", "POST", { memberId: id, pin: "111111" }),
    refused(401),
  );
  // The wrong PIN was counted, and even the right one has to wait.
  assert.equal(
    (
      await pool.query(
        "UPDATE pin_attempts SET blocked_until=now()+interval '1 minute' WHERE member_id=$1 RETURNING failure_count",
        [id],
      )
    ).rows[0].failure_count,
    1,
  );
  await assert.rejects(
    () => device("/children/sign-in", "POST", { memberId: id, pin: "294715" }),
    refused(429),
  );
});

integration("a child's own session stays a child's session", async (t) => {
  const { browser, child } = await fixture(t);
  const id = await child({ pin: "294715" }),
    device = browser();
  await device("/children/sign-in", "POST", { memberId: id, pin: "294715" });
  const boot = await device("/bootstrap");
  assert.equal(boot.me.id, id);
  assert.equal(boot.me.role, "child");
  assert.equal(boot.sessionKind, "personal");
  assert.equal(boot.sensitiveAccess, false);
  await assert.rejects(
    () => device("/members", "POST", { name: "Other", pin: "123456" }),
    refused(403),
  );
  await assert.rejects(
    () => device(`/members/${id}`, "PATCH", { modules: null }),
    refused(403),
  );
  await assert.rejects(
    () =>
      device(`/members/${id}/sign-in`, "PUT", { way: "pin", pin: "123456" }),
    refused(403),
  );
  // Others know this PIN, so habits stay closed.
  await assert.rejects(() => device("/habits?view=week"), refused(403));
});

integration("adults and password children are never listed", async (t) => {
  const { browser, owner, child, settings } = await fixture(t);
  await owner("/pin", "POST", { pin: "837491" });
  const ownerId = (await owner("/bootstrap")).me.id,
    older = await child({
      signIn: "password",
      email: "older@example.test",
      password,
    }),
    device = browser();
  assert.deepEqual((await device("/children")).children, []);
  for (const [memberId, pin] of [
    [ownerId, "837491"],
    [older, "294715"],
    [randomUUID(), "294715"],
    ["nobody", "294715"],
  ])
    await assert.rejects(
      () => device("/children/sign-in", "POST", { memberId, pin }),
      refused(401),
    );
  await device("/login", "POST", { email: "older@example.test", password });
  assert.equal((await device("/bootstrap")).me.role, "child");
  // The household can keep PINs to shared screens.
  const younger = await child({ pin: "294715" }),
    tablet = browser();
  assert.equal((await tablet("/children")).children.length, 1);
  await assert.rejects(() => settings({ childSignIn: "no" }), refused(400));
  await settings({ childSignIn: false });
  assert.deepEqual((await tablet("/children")).children, []);
  await assert.rejects(
    () =>
      tablet("/children/sign-in", "POST", { memberId: younger, pin: "294715" }),
    refused(401),
  );
  await assert.rejects(
    () => tablet(`/members/${younger}/avatar`),
    refused(401),
  );
});

integration("an admin changes how a child signs in", async (t) => {
  const { browser, owner, child } = await fixture(t);
  const id = await child({ pin: "294715" }),
    device = browser(),
    change = (body) => owner(`/members/${id}/sign-in`, "PUT", body);
  await device("/children/sign-in", "POST", { memberId: id, pin: "294715" });
  await assert.rejects(() => change({ way: "face" }), refused(400));
  await assert.rejects(
    () => change({ way: "password", email: "kid@example.test", password: "x" }),
    refused(400),
  );
  await change({ way: "password", email: "kid@example.test", password });
  // Old sessions end, and the face is gone from the sign-in page.
  await assert.rejects(() => device("/bootstrap"), refused(401));
  assert.deepEqual((await device("/children")).children, []);
  await device("/login", "POST", { email: "kid@example.test", password });
  assert.equal((await device("/bootstrap")).me.id, id);
  await assert.rejects(
    () => change({ way: "password", email: "kid@example.test", password }),
    refused(409),
  );
  await change({ way: "pin", pin: "583920" });
  await assert.rejects(
    () => device("/login", "POST", { email: "kid@example.test", password }),
    refused(401),
  );
  await device("/children/sign-in", "POST", { memberId: id, pin: "583920" });
  assert.equal((await device("/bootstrap")).me.id, id);
  const ownerId = (await owner("/bootstrap")).me.id;
  await assert.rejects(
    () =>
      owner(`/members/${ownerId}/sign-in`, "PUT", {
        way: "pin",
        pin: "583920",
      }),
    refused(403),
  );
});

integration("an admin changes what a member can open", async (t) => {
  const { pool, browser, owner, child } = await fixture(t);
  const id = await child({ pin: "294715" }),
    device = browser(),
    save = (modules) => owner(`/members/${id}`, "PATCH", { modules }),
    note = () =>
      device("/resources", "POST", {
        kind: "note",
        visibility: "private",
        data: { title: "Idea" },
      });
  await device("/children/sign-in", "POST", { memberId: id, pin: "294715" });
  await note();
  await assert.rejects(() => save(["notes", "secrets"]), refused(400));
  await assert.rejects(
    () => owner(`/members/${id}`, "PATCH", {}),
    refused(400),
  );
  await save(["chores", "chores"]);
  const boot = await device("/bootstrap");
  assert.deepEqual(boot.me.allowed_modules, ["chores"]);
  assert.equal(boot.me.role, "child");
  assert.equal(boot.resources.length, 0);
  await assert.rejects(note, refused(403));
  // Everything again also covers features added later.
  await save([...MODULES]);
  const row = await pool.query(
    "SELECT allowed_modules FROM members WHERE id=$1",
    [id],
  );
  assert.equal(row.rows[0].allowed_modules, null);
  assert.equal((await device("/bootstrap")).resources.length, 1);
});

integration("night hours and the picture view are saved", async (t) => {
  const { browser, owner, settings } = await fixture(t);
  const night = { on: true, from: "21:00", to: "06:30" };
  await settings({ night });
  // Another setting leaves them alone, and a locked screen can read them.
  await settings({ theme: "earthy" });
  await assert.rejects(
    () => settings({ night: { ...night, to: "late" } }),
    refused(400),
  );
  await owner("/display", "POST", {});
  assert.deepEqual((await owner("/bootstrap")).household.settings.night, night);
  const other = browser();
  await other("/login", "POST", { email: "owner@example.test", password });
  await other("/preferences", "PATCH", { pictures: true });
  await other("/preferences", "PATCH", { widgets: ["chores"] });
  assert.equal((await other("/bootstrap")).me.preferences.pictures, true);
});
