import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createPool, databaseAway } from "./pool.mjs";

/** Stands in for a PostgreSQL connection. */
class Client extends EventEmitter {
  _queryable = true;
  connect(done) {
    process.nextTick(done);
  }
  query(_text, _values, done) {
    process.nextTick(() => done(null, { rows: [] }));
  }
  end(done) {
    this._queryable = false;
    process.nextTick(done);
  }
}
const lost = () =>
  Object.assign(new Error("terminating connection"), { code: "57P01" });
function setup() {
  const warnings = [];
  const pool = createPool(
    { Client },
    { warn: (...text) => warnings.push(text.join(" ")) },
  );
  return { pool, warnings };
}

test("losing a waiting connection does not stop the app", async () => {
  const { pool, warnings } = setup();
  const client = await pool.connect();
  client.release();
  client.emit("error", lost());
  assert.deepEqual(warnings, ["Database connection lost: 57P01"]);
  assert.equal(pool.totalCount, 0);
  const next = await pool.connect();
  assert.notEqual(next, client);
  next.release();
  await pool.end();
});

test("losing a connection in use does not stop the app", async () => {
  const { pool, warnings } = setup();
  const client = await pool.connect();
  client._queryable = false;
  client.emit("error", lost());
  client.release();
  assert.deepEqual(warnings, ["Database connection lost: 57P01"]);
  assert.equal(pool.totalCount, 0);
  await pool.end();
});

test("a connection used many times keeps one listener", async () => {
  const { pool } = setup();
  let client;
  for (let i = 0; i < 20; i++) {
    client = await pool.connect();
    client.release();
  }
  assert.equal(client.listenerCount("error"), 1);
  await pool.end();
});

test("a database that is away is told apart from a failed query", () => {
  for (const code of ["57P01", "57P03", "08006", "ECONNREFUSED", "ENOTFOUND"])
    assert.ok(databaseAway({ code }), code);
  for (const message of [
    "Connection terminated unexpectedly",
    "timeout exceeded when trying to connect",
  ])
    assert.ok(databaseAway(new Error(message)), message);
  for (const code of ["23505", "42P01", "57014", "REAUTH_REQUIRED"])
    assert.ok(!databaseAway({ code }), code);
  assert.ok(!databaseAway(new Error("Member not found.")));
  assert.ok(!databaseAway(undefined));
});
