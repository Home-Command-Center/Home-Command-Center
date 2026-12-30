import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { migrate } from "./migrations.mjs";
import { initializeSetup, validSetupToken } from "./setup.mjs";
import { createSessions } from "./sessions.mjs";
import { accountRoutes } from "./accounts.mjs";
import { hashPassword, digest } from "./auth.mjs";
import { admin } from "./permissions.mjs";
const password = "a synthetic fixture password";
const pin = "837491";
const integration = (name, fn) =>
  test(name, { skip: !process.env.INTEGRATION }, fn);
async function fixture(t) {
  const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
    schema = "auth_test_" + randomUUID().replaceAll("-", "");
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
  const hash = await hashPassword(password),
    pinHash = await hashPassword(pin),
    owner = randomUUID(),
    child = randomUUID();
  await pool.query("INSERT INTO household(id,name) VALUES(1,'Fixture')");
  await pool.query(
    "INSERT INTO members(id,name,role,password_hash,pin_hash) VALUES($1,'Owner','admin',$3,$4),($2,'Child','child',NULL,$4)",
    [owner, child, hash, pinHash],
  );
  return { pool, owner, child };
}
function browser(sessions) {
  const cookies = new Map(),
    headers = {};
  const req = () => ({
    headers: { cookie: [...cookies].map(([k, v]) => k + "=" + v).join(";") },
  });
  const res = {
    setHeader(name, value) {
      headers[name] = value;
      if (name === "Set-Cookie")
        for (const line of [value].flat()) {
          const [name, value] = line.split(";")[0].split("=");
          if (value) cookies.set(name, value);
          else cookies.delete(name);
        }
    },
  };
  return {
    cookies,
    headers,
    req,
    res,
    auth: () => sessions.authenticate(req()),
    issue: (id) => sessions.issue(req(), res, id),
    lock: async () =>
      sessions.lock(req(), res, await sessions.authenticate(req())),
    unlock: (id) => sessions.unlock(req(), res, id, pin),
  };
}
integration(
  "setup tokens rotate, are stored hashed and are cleared after household creation",
  async (t) => {
    const { pool } = await fixture(t);
    await pool.query("DELETE FROM household");
    const first = await initializeSetup(pool);
    assert.ok(await validSetupToken(pool, first));
    assert.equal(await validSetupToken(pool, "wrong"), false);
    assert.equal(
      (await pool.query("SELECT token_hash FROM installation_setup")).rows[0]
        .token_hash,
      digest(first),
    );
    const second = await initializeSetup(pool);
    if (!process.env.SETUP_TOKEN) {
      assert.notEqual(first, second);
      assert.equal(await validSetupToken(pool, first), false);
    }
    await pool.query("INSERT INTO household(id,name) VALUES(1,'Claimed')");
    assert.equal(await initializeSetup(pool), null);
    assert.equal(await validSetupToken(pool, second), false);
  },
);
integration(
  "PIN sessions preserve the display base, require step-up and fall back after expiry",
  async (t) => {
    const { pool, owner } = await fixture(t),
      sessions = createSessions(pool),
      screen = browser(sessions);
    await screen.issue(owner);
    await screen.lock();
    const base = screen.cookies.get("hcc_display");
    await screen.unlock(owner);
    let auth = await screen.auth();
    assert.equal(auth.kind, "pin");
    assert.equal(auth.sensitive, false);
    assert.throws(
      () => admin(auth),
      (e) => e.code === "REAUTH_REQUIRED",
    );
    await assert.rejects(
      () => sessions.reauthenticate(screen.req(), auth, "wrong"),
      (e) => e.status === 401,
    );
    await sessions.reauthenticate(screen.req(), auth, password);
    assert.equal((await screen.auth()).sensitive, true);
    await pool.query(
      "UPDATE sessions SET elevated_until=now()-interval '1 second' WHERE token_hash=$1",
      [auth.sessionHash],
    );
    assert.equal((await screen.auth()).sensitive, false);
    await screen.lock();
    assert.equal(screen.cookies.get("hcc_display"), base);
    await screen.unlock(owner);
    auth = await screen.auth();
    assert.equal(auth.sensitive, false);
    await pool.query(
      "UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",
      [auth.sessionHash],
    );
    assert.equal((await screen.auth()).kind, "display");
    assert.equal(
      (await createSessions(pool).authenticate(screen.req())).kind,
      "display",
    );
    await screen.lock();
    assert.equal(screen.cookies.get("hcc_display"), base);
  },
);
integration(
  "PIN retry delays persist per member and serialize concurrent guesses",
  async (t) => {
    const { pool, owner, child } = await fixture(t),
      sessions = createSessions(pool),
      screen = browser(sessions);
    await screen.issue(owner);
    await screen.lock();
    await assert.rejects(
      () => sessions.unlock(screen.req(), screen.res, owner, "000000"),
      (e) => e.status === 401,
    );
    const restarted = createSessions(pool);
    await assert.rejects(
      () => restarted.unlock(screen.req(), screen.res, owner, pin),
      (e) => e.status === 429,
    );
    await restarted.unlock(screen.req(), screen.res, child, pin);
    assert.equal((await restarted.authenticate(screen.req())).member.id, child);
    await screen.lock();
    await pool.query(
      "UPDATE pin_attempts SET blocked_until=now()-interval '1 second' WHERE member_id=$1",
      [owner],
    );
    const guesses = await Promise.allSettled([
      sessions.unlock(screen.req(), screen.res, owner, "000000"),
      restarted.unlock(screen.req(), screen.res, owner, "000000"),
    ]);
    assert.deepEqual(guesses.map((r) => r.reason.status).sort(), [401, 429]);
    assert.equal(
      (
        await pool.query(
          "SELECT failure_count FROM pin_attempts WHERE member_id=$1",
          [owner],
        )
      ).rows[0].failure_count,
      2,
    );
  },
);
integration(
  "session revocation and member access removal preserve owned records",
  async (t) => {
    const { pool, owner, child } = await fixture(t),
      sessions = createSessions(pool),
      routes = accountRoutes(pool),
      operator = browser(sessions),
      screen = browser(sessions);
    await operator.issue(owner);
    await screen.issue(child);
    await screen.lock();
    const display = (await screen.auth()).sessionId;
    await screen.unlock(child);
    let auth = await operator.auth();
    await routes(
      { method: "DELETE" },
      {},
      "/api/sessions/" + display,
      {},
      auth,
    );
    assert.equal(await screen.auth(), null);
    const note = randomUUID();
    await pool.query(
      "INSERT INTO resources(id,kind,owner_id,visibility,data) VALUES($1,'note',$2,'private',$3)",
      [note, child, { title: "Preserved private fixture" }],
    );
    await screen.issue(child);
    const listed = await routes(
      { method: "GET" },
      {},
      "/api/sessions",
      {},
      auth,
    );
    assert.ok(listed.sessions.every((s) => !("token_hash" in s)));
    await routes({ method: "DELETE" }, {}, "/api/members/" + child, {}, auth);
    assert.equal(await screen.auth(), null);
    assert.equal(
      (await pool.query("SELECT * FROM resources WHERE id=$1", [note]))
        .rowCount,
      1,
    );
    await operator.lock();
    await assert.rejects(
      () => sessions.unlock(operator.req(), operator.res, child, pin),
      (e) => e.status === 401,
    );
    await operator.issue(owner);
    auth = await operator.auth();
    await routes(
      { method: "POST" },
      {},
      "/api/members/" + child + "/restore",
      {},
      auth,
    );
    assert.equal(
      (await pool.query("SELECT disabled_at FROM members WHERE id=$1", [child]))
        .rows[0].disabled_at,
      null,
    );
    await assert.rejects(
      () => routes({ method: "DELETE" }, {}, "/api/members/" + owner, {}, auth),
      (e) => e.status === 400,
    );
  },
);
