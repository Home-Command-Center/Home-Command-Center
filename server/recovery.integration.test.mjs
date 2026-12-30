import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { createApi } from "./api.mjs";
import { hashPassword } from "./auth.mjs";
import { finishReset } from "./recovery.mjs";
import { migrate, initializeSetup, client } from "./test-support.mjs";

const options = { skip: !process.env.INTEGRATION },
  first = "synthetic first password",
  second = "synthetic second password",
  status = (code) => (e) => e.status === code;

/** Admin Jane, adult John, child Jenny with an account, child Jimmy with a PIN. */
async function home(t) {
  const root = new pg.Pool(),
    schema = "recovery_" + randomUUID().replaceAll("-", "");
  await root.query(`CREATE SCHEMA ${schema}`);
  const pool = new pg.Pool({ options: "-c search_path=" + schema });
  t.after(async () => {
    await pool.end();
    await root.query(`DROP SCHEMA ${schema} CASCADE`);
    await root.end();
  });
  await migrate(pool);
  // Each device has its own address, so one does not use up another's tries.
  const device = () => client(createApi(pool), { ip: randomUUID() });
  const jane = device();
  await jane("/setup", "POST", {
    setupToken: await initializeSetup(pool),
    name: "Jane",
    household: "Fixture",
    email: "jane@example.test",
    password: first,
  });
  const join = async (name, role) => {
    const call = device(),
      { token } = await jane("/invitations", "POST", { role });
    await call("/join", "POST", {
      token,
      name,
      email: name.toLowerCase() + "@example.test",
      password: first,
      pin: "482915",
    });
    return call;
  };
  const john = await join("John", "adult"),
    jenny = await join("Jenny", "child");
  await jane("/members", "POST", { name: "Jimmy", pin: "739164" });
  const people = Object.fromEntries(
    (await jane("/bootstrap")).members.map((m) => [m.name, m.id]),
  );
  const signIn = async (name, password) => {
    const call = device();
    await call("/login", "POST", {
      email: name.toLowerCase() + "@example.test",
      password,
    });
    return call;
  };
  const link = (name, by = jane, password = first) =>
    by(`/members/${people[name]}/reset-link`, "POST", { password });
  const use = (token) =>
    device()("/recovery/use-link", "POST", { token, password: second });
  return { pool, device, jane, john, jenny, people, signIn, link, use };
}

test(
  "a recovery code works once and ends that person's sessions",
  options,
  async (t) => {
    const { pool, device, jane, john, signIn } = await home(t);
    for (const body of [{}, { password: "not the password" }])
      await assert.rejects(john("/recovery/code", "POST", body), status(401));
    const { code } = await john("/recovery/code", "POST", { password: first });
    // Only a hash is stored.
    const stored = JSON.stringify(
      (await pool.query("SELECT * FROM recovery_codes")).rows,
    );
    assert.ok(!stored.includes(code));
    assert.ok(!stored.includes(code.replaceAll("-", "")));

    const wall = await signIn("John", first);
    await wall("/display", "POST");
    assert.equal((await wall("/bootstrap")).display, true);

    const locked = device(),
      body = {
        email: " JOHN@example.test",
        code: code.toLowerCase(),
        password: second,
      };
    // A password that is too short does not use the code up.
    await assert.rejects(
      locked("/recovery/use-code", "POST", { ...body, password: "short" }),
      status(400),
    );
    const both = await Promise.allSettled([
      locked("/recovery/use-code", "POST", body),
      device()("/recovery/use-code", "POST", body),
    ]);
    assert.deepEqual(both.map((r) => r.status).sort(), [
      "fulfilled",
      "rejected",
    ]);
    await assert.rejects(john("/bootstrap"), status(401));
    await assert.rejects(wall("/bootstrap"), status(401));
    assert.equal((await jane("/bootstrap")).me.name, "Jane");
    await assert.rejects(signIn("John", first), status(401));
    // Using a code signs nobody in by itself.
    await assert.rejects(locked("/bootstrap"), status(401));

    const back = await signIn("John", second);
    assert.ok((await back("/bootstrap")).recovery.codeUsedAt);
    const next = await back("/recovery/code", "POST", { password: second });
    assert.equal((await back("/bootstrap")).recovery.codeUsedAt, null);
    // A newer code cancels the one before it.
    await back("/recovery/code", "POST", { password: second });
    await assert.rejects(
      device()("/recovery/use-code", "POST", { ...body, code: next.code }),
      status(400),
    );
  },
);

test(
  "every wrong code gets the same answer, and tries are limited",
  options,
  async (t) => {
    const { pool, device, john, signIn } = await home(t);
    const { code } = await john("/recovery/code", "POST", { password: first });
    const attempt = (email, value, call = device()) =>
      call("/recovery/use-code", "POST", {
        email,
        code: value,
        password: second,
      }).then(
        () => "worked",
        (e) => `${e.status} ${e.message}`,
      );
    const wrong = "400 That email and code do not match.";
    assert.equal(await attempt("john@example.test", "AAAA-AAAA"), wrong);
    assert.equal(await attempt("john@example.test", undefined), wrong);
    assert.equal(await attempt("nobody@example.test", code), wrong);
    assert.equal(await attempt("jane@example.test", code), wrong);
    assert.equal(await attempt(undefined, code), wrong);
    // Known and unknown people reach the same limit.
    for (const [email, tried] of [
      ["john@example.test", 2],
      ["nobody@example.test", 1],
    ]) {
      for (let i = tried; i < 10; i++)
        assert.equal(await attempt(email, "X"), wrong);
      assert.match(await attempt(email, code), /^429 /);
    }
    // Normal sign-in is not affected.
    await signIn("John", first);
    // One address that tries many people is limited too.
    const one = device();
    for (let i = 0; i < 20; i++)
      assert.equal(await attempt(`x${i}@example.test`, "X", one), wrong);
    assert.match(await attempt("x@example.test", "X", one), /^429 /);
    await pool.query(
      "UPDATE recovery_attempts SET until=now()-interval '1 second'",
    );
    assert.equal(await attempt("john@example.test", code), "worked");
    assert.equal(await attempt("john@example.test", code), wrong);
  },
);

test(
  "a reset link works once, and the person sees who made it",
  options,
  async (t) => {
    const { pool, jane, john, jenny, people, signIn, link, use } =
      await home(t);
    const made = await link("John"),
      minutes = (new Date(made.expires_at) - Date.now()) / 60000;
    assert.ok(minutes > 58 && minutes < 61);
    const stored = (await pool.query("SELECT * FROM reset_links")).rows;
    assert.ok(!JSON.stringify(stored).includes(made.token));
    // While it is open the notice cannot be closed.
    let [notice] = (await john("/bootstrap")).recovery.links;
    assert.equal(notice.made_by, "Jane");
    assert.equal(notice.open, true);
    assert.equal(notice.token_hash, undefined);
    await john("/recovery/seen", "POST", { ids: [notice.id] });
    assert.equal((await john("/bootstrap")).recovery.links.length, 1);
    assert.equal((await jenny("/bootstrap")).recovery.links.length, 0);
    const listed = (await jane("/admin/members")).members;
    assert.ok(listed.find((m) => m.id === people.John).reset_open_until);
    assert.equal(listed.find((m) => m.id === people.Jimmy).has_password, false);

    const both = await Promise.allSettled([use(made.token), use(made.token)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [
      "fulfilled",
      "rejected",
    ]);
    assert.equal(both.find((r) => r.value).value.email, "john@example.test");
    await assert.rejects(john("/bootstrap"), status(401));
    assert.equal((await jenny("/bootstrap")).me.name, "Jenny");

    const back = await signIn("John", second);
    [notice] = (await back("/bootstrap")).recovery.links;
    assert.ok(notice.used_at && !notice.open);
    // Nobody else can close it. After closing it, the history stays.
    await jenny("/recovery/seen", "POST", { ids: [notice.id] });
    assert.equal((await back("/bootstrap")).recovery.links.length, 1);
    await back("/recovery/seen", "POST", { ids: [notice.id] });
    assert.equal((await back("/bootstrap")).recovery.links.length, 0);
    assert.equal((await back("/recovery")).links[0].made_by, "Jane");
  },
);

test(
  "expired, replaced and cancelled links are refused",
  options,
  async (t) => {
    const { pool, jane, john, jenny, people, link, use } = await home(t);
    const path = `/members/${people.John}/reset-link`,
      refused = (token) => assert.rejects(use(token), status(400));
    await refused("not-a-token");
    await refused(undefined);

    let made = await link("John");
    await pool.query(
      "UPDATE reset_links SET expires_at=now()-interval '1 second'",
    );
    await refused(made.token);
    // An expired link does not stand in the way of a new one.
    const old = await link("John");
    made = await link("John");
    await refused(old.token);
    await jane(path, "DELETE");
    await refused(made.token);
    // The person it is for can cancel it too, others cannot.
    made = await link("John");
    await assert.rejects(jenny(path, "DELETE"), status(403));
    await john(path, "DELETE");
    await refused(made.token);
    // Changing the password in the usual way closes it.
    made = await link("John");
    await john("/password", "POST", {
      currentPassword: first,
      password: second,
    });
    await refused(made.token);
    // Removing the person closes it, also after they are let back in.
    made = await link("John");
    await jane("/members/" + people.John, "DELETE");
    await refused(made.token);
    await jane(`/members/${people.John}/restore`, "POST");
    await refused(made.token);
  },
);

test("links from an admin who lost access stop working", options, async (t) => {
  const { jane, john, people, link, use } = await home(t);
  const member = "/members/" + people.John,
    role = (value) => jane(member, "PATCH", { role: value });
  await role("admin");
  let made = await link("Jenny", john);
  await role("adult");
  await assert.rejects(use(made.token), status(400));
  await role("admin");
  await assert.rejects(use(made.token), status(400));
  made = await link("Jenny", john);
  await jane(member, "DELETE");
  await jane(member + "/restore", "POST");
  await assert.rejects(use(made.token), status(400));
});

test(
  "only an admin who confirms the password makes links",
  options,
  async (t) => {
    const { jane, john, jenny, device, people, signIn, link } = await home(t);
    await assert.rejects(link("Jenny", john), status(403));
    await assert.rejects(link("John", jenny), status(403));
    await assert.rejects(link("John", device()), status(401));
    await assert.rejects(link("John", jane, "wrong password"), status(401));
    await assert.rejects(
      jane(`/members/${people.John}/reset-link`, "POST"),
      status(401),
    );
    await assert.rejects(link("Jane"), status(400));
    await assert.rejects(link("Jimmy"), status(400));
    await assert.rejects(
      jane(`/members/${randomUUID()}/reset-link`, "POST", { password: first }),
      status(404),
    );
    // A wall screen, then the same screen opened with an admin's PIN.
    await jane("/pin", "POST", { pin: "918273" });
    const wall = await signIn("Jane", first),
      calls = [
        () => link("John", wall),
        () => wall("/recovery"),
        () => wall("/recovery/code", "POST", { password: first }),
        () => wall("/recovery/seen", "POST", { ids: [] }),
      ];
    await wall("/display", "POST");
    for (const call of calls) await assert.rejects(call(), status(401));
    assert.equal((await wall("/bootstrap")).recovery, undefined);
    await wall("/unlock", "POST", { memberId: people.Jane, pin: "918273" });
    for (const call of calls)
      await assert.rejects(call(), (e) => e.code === "REAUTH_REQUIRED");
    // A child who only has a PIN.
    await wall("/display", "POST");
    await wall("/unlock", "POST", { memberId: people.Jimmy, pin: "739164" });
    await assert.rejects(
      wall("/recovery/code", "POST", { password: first }),
      status(403),
    );
  },
);

test(
  "a reset never touches the private space, and the server command works",
  options,
  async (t) => {
    const { pool, people, john, link, use, signIn } = await home(t);
    const wrap = { iv: "c3ludGg=", ciphertext: "c3ludGhldGlj" };
    await john("/vault", "PUT", {
      version: 0,
      envelope: {
        format: 1,
        iterations: 600000,
        salt: "c3ludGg=",
        passwordWrap: wrap,
        recoveryWrap: wrap,
        content: wrap,
      },
    });
    const before = await john("/vault");
    await use((await link("John")).token);
    const back = await signIn("John", second);
    assert.deepEqual(await back("/vault"), before);

    // scripts/reset-password.mjs needs a terminal, so its last step is run here.
    const script = await readFile(
      new URL("../scripts/reset-password.mjs", import.meta.url),
      "utf8",
    );
    assert.match(script, /await finishReset\(client, member\.id/);
    const open = await link("John"),
      c = await pool.connect();
    try {
      await finishReset(c, people.John, await hashPassword(first));
    } finally {
      c.release();
    }
    await assert.rejects(back("/bootstrap"), status(401));
    await assert.rejects(use(open.token), status(400));
    assert.deepEqual(await (await signIn("John", first))("/vault"), before);
  },
);
