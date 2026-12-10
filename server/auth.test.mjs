import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  verifyPassword,
  token,
  digest,
  cookie,
  sessionCookie,
} from "./auth.mjs";
import { user, adult, admin, sensitive } from "./permissions.mjs";
test("password hashes are salted; only the matching password verifies", async () => {
  const password = "a synthetic account password",
    first = await hashPassword(password),
    second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword("wrong", first), false);
  assert.equal(await verifyPassword(password, null), false);
});
test("session tokens and display cookies keep separate names and safe attributes", () => {
  const value = token();
  assert.equal(value.length, 43);
  assert.notEqual(value, token());
  assert.equal(digest(value).length, 64);
  const req = { headers: { cookie: "hcc_session=personal; hcc_display=wall" } };
  assert.equal(cookie(req), "personal");
  assert.equal(cookie(req, "hcc_display"), "wall");
  assert.match(
    sessionCookie(req, value, 900),
    /HttpOnly; SameSite=Strict; Path=\/; Max-Age=900/,
  );
  assert.ok(
    sessionCookie(req, value, 30, "hcc_display").startsWith("hcc_display="),
  );
});
test("PIN authority cannot bypass role or password confirmation guards", () => {
  const member = { id: "fixture", role: "admin" },
    pin = { member, sensitive: false };
  assert.equal(user(pin), member);
  assert.equal(adult(pin), member);
  assert.throws(
    () => admin(pin),
    (e) => e.code === "REAUTH_REQUIRED",
  );
  assert.throws(
    () => sensitive(pin),
    (e) => e.status === 403,
  );
  assert.equal(admin({ ...pin, sensitive: true }), member);
  assert.throws(
    () => admin({ member: { role: "adult" }, sensitive: true }),
    (e) => e.status === 403,
  );
  assert.throws(
    () => adult({ member: { role: "child" } }),
    (e) => e.status === 403,
  );
  assert.throws(
    () => user(null),
    (e) => e.status === 401,
  );
});
