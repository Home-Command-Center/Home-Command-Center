import { test } from "node:test";
import assert from "node:assert/strict";
import { environmentChecks } from "./setup.mjs";
const key = Buffer.alloc(32, 1).toString("base64"),
  now = Date.UTC(2026, 0, 1, 12);
const check = (browserOrigin, env = {}, more = {}) =>
  Object.fromEntries(
    environmentChecks(
      { browserOrigin, browserTime: now, backups: { ok: true }, ...more },
      { TOKEN_ENCRYPTION_KEY: key, ...env },
      now,
    ).map((c) => [c.id, c]),
  );

test("a matching HTTPS address passes every check", () => {
  const all = check("https://home.example.test", {
    APP_ORIGIN: "https://home.example.test",
    COOKIE_SECURE: "true",
  });
  for (const c of Object.values(all)) assert.equal(c.status, "ok", c.id);
});
test("plain HTTP on the home network works but is pointed out", () => {
  const all = check("http://192.0.2.10:8080");
  assert.equal(all.https.status, "warn");
  assert.equal(all.address.status, "ok");
  assert.equal(all.cookies, undefined);
  assert.equal(check("http://localhost:8080").https.status, "ok");
});
test("settings that would refuse every save fail with the line to change", () => {
  const other = check("http://192.0.2.10:8080", {
    APP_ORIGIN: "https://home.example.test",
  }).address;
  assert.equal(other.status, "fail");
  assert.match(other.fix, /APP_ORIGIN=http:\/\/192\.0\.2\.10:8080$/);
  for (const wrong of ["home.example.test", "https://home.example.test/"]) {
    const bad = check("https://home.example.test", { APP_ORIGIN: wrong });
    assert.equal(bad.address.status, "fail");
    assert.equal(bad.address.fix, "APP_ORIGIN=https://home.example.test");
  }
  // Behind an HTTPS proxy the server cannot tell on its own.
  assert.equal(check("https://home.example.test").address.status, "fail");
  for (const page of ["http://192.0.2.10", "http://localhost"])
    assert.equal(check(page, { COOKIE_SECURE: "true" }).cookies.status, "fail");
  assert.equal(
    check("http://192.0.2.10", { COOKIE_SECURE: "yes" }).cookies.fix,
    "COOKIE_SECURE=false",
  );
});
test("a missing key, a wrong clock and no backup folder are explained", () => {
  const all = check(
    "http://localhost",
    { TOKEN_ENCRYPTION_KEY: "short", PUBLIC_URL: "nonsense" },
    {
      browserTime: now - 10 * 60000,
      backups: { ok: false, reason: "No folder." },
    },
  );
  for (const id of ["key", "clock", "backups", "public"])
    assert.equal(all[id].status, "warn", id);
  assert.match(all.clock.title, /10 minutes/);
  assert.equal(all.backups.detail, "No folder.");
});
test("an address that is not one is never repeated back", () => {
  const text = JSON.stringify(check("javascript:alert(1)"));
  assert.ok(!text.includes("javascript"));
});
