import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import pg from "pg";
import { migrate } from "./migrations.mjs";
import { calendarService, seal } from "./calendars.mjs";
import { createSessions } from "./sessions.mjs";
import { token, digest } from "./auth.mjs";
const integration = (name, fn) =>
  test(name, { skip: !process.env.INTEGRATION }, fn);
async function fixture(t) {
  const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
    schema = "calendar_adapter_test_" + randomUUID().replaceAll("-", "");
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
  const keys = [
      "TOKEN_ENCRYPTION_KEY",
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "MICROSOFT_CLIENT_ID",
      "MICROSOFT_CLIENT_SECRET",
      "PUBLIC_URL",
    ],
    previous = Object.fromEntries(keys.map((k) => [k, process.env[k]])),
    fetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = fetch;
    for (const key of keys)
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
  });
  Object.assign(process.env, {
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    GOOGLE_CLIENT_ID: "fixture-client",
    GOOGLE_CLIENT_SECRET: "fixture-secret",
    MICROSOFT_CLIENT_ID: "fixture-client",
    MICROSOFT_CLIENT_SECRET: "fixture-secret",
    PUBLIC_URL: "http://localhost:8081",
  });
  const parent = randomUUID(),
    child = randomUUID(),
    other = randomUUID();
  await pool.query(
    "INSERT INTO household(id,name) VALUES(1,'Calendar fixture')",
  );
  for (const [id, name, role] of [
    [parent, "Parent", "adult"],
    [child, "Child", "child"],
    [other, "Other", "adult"],
  ])
    await pool.query(
      "INSERT INTO members(id,name,email,role) VALUES($1,$2,$3,$4)",
      [id, name, name.toLowerCase() + "@example.test", role],
    );
  return { pool, parent, child, other, service: calendarService(pool) };
}
integration(
  "calendar adapter honors write consent, invitations, update retries and cancellation",
  async (t) => {
    const { pool, parent, child, other, service } = await fixture(t),
      connection = randomUUID(),
      calendar = randomUUID(),
      resource = {
        id: randomUUID(),
        version: 1,
        data: {
          title: "Fixture practice",
          start: "2026-12-10T16:00:00Z",
          participants: [parent, other],
        },
      };
    await pool.query(
      "INSERT INTO calendar_connections(id,member_id,provider,secret) VALUES($1,$2,'google',$3)",
      [
        connection,
        parent,
        seal({
          access_token: "fixture-token",
          expires_at: Date.now() + 3600000,
        }),
      ],
    );
    await pool.query(
      "INSERT INTO connected_calendars(id,connection_id,member_id,remote_id,name,writable,household_writes) VALUES($1,$2,$3,'primary','Fixture calendar',true,true)",
      [calendar, connection, parent],
    );
    await pool.query(
      "INSERT INTO resources(id,kind,owner_id,visibility,data) VALUES($1,'event',$2,'household',$3)",
      [resource.id, child, resource.data],
    );
    const calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push({ url, options });
      return new Response(JSON.stringify({ id: "fixture-remote-event" }), {
        headers: { "Content-Type": "application/json" },
      });
    };
    assert.deepEqual(
      (await service.deliver(resource, child)).results.map((r) => r.status),
      ["written", "invited"],
    );
    assert.equal(calls.length, 1);
    assert.equal(
      JSON.parse(calls[0].options.body).attendees[0].email,
      "other@example.test",
    );
    await service.deliver(resource, child);
    assert.equal(calls.length, 1);
    await service.deliver({ ...resource, version: 2 }, child);
    assert.equal(calls[1].options.method, "PATCH");
    await pool.query(
      "UPDATE connected_calendars SET household_writes=false WHERE id=$1",
      [calendar],
    );
    assert.ok(
      (await service.deliver({ ...resource, version: 3 }, child)).results.every(
        (r) => r.status === "invitation-needed",
      ),
    );
    assert.equal(calls.length, 2);
    await assert.rejects(
      () => service.cancel(resource, child),
      (e) => e.status === 403,
    );
    await pool.query(
      "UPDATE connected_calendars SET household_writes=true WHERE id=$1",
      [calendar],
    );
    await service.cancel(resource, child);
    assert.equal(calls[2].options.method, "DELETE");
    await service.cancel(resource, child);
    assert.equal(calls.length, 3);
  },
);
integration(
  "Google OAuth checks state and PKCE, binds display login and rejects disabled members",
  async (t) => {
    const { pool, parent, service } = await fixture(t),
      base = token();
    await pool.query(
      "INSERT INTO sessions(token_hash,kind,expires_at,created_by) VALUES($1,'display',now()+interval '30 days',$2)",
      [digest(base), parent],
    );
    async function start() {
      let cookies;
      const result = await service.route(
        {
          method: "POST",
          url: "/api/oauth/google/start",
          headers: { cookie: "hcc_display=" + base },
          socket: { remoteAddress: randomUUID() },
        },
        {
          setHeader(k, v) {
            if (k === "Set-Cookie") cookies = v;
          },
        },
        "/api/oauth/google/start",
        { purpose: "login" },
        { display: { token_hash: digest(base), raw: base } },
      );
      const url = new URL(result.url),
        state = url.searchParams.get("state");
      return {
        url,
        state,
        cookie: [cookies]
          .flat()
          .find((c) => c.startsWith("hcc_oauth="))
          .split(";")[0],
      };
    }
    const request = await start();
    assert.equal(request.url.searchParams.get("code_challenge_method"), "S256");
    const stored = (
      await pool.query(
        "SELECT verifier FROM oauth_states WHERE state_hash=$1",
        [digest(request.state)],
      )
    ).rows[0];
    assert.equal(
      request.url.searchParams.get("code_challenge"),
      Buffer.from(digest(stored.verifier), "hex").toString("base64url"),
    );
    globalThis.fetch = async (url, options) => {
      const identity = String(url).includes("userinfo");
      if (!identity)
        assert.ok(new URLSearchParams(options.body).get("code_verifier"));
      return new Response(
        JSON.stringify(
          identity
            ? { email: "parent@example.test", email_verified: true }
            : { access_token: "fixture-token", expires_in: 3600 },
        ),
        { headers: { "Content-Type": "application/json" } },
      );
    };
    const callback = (state, cookie, res) =>
      service.route(
        {
          method: "GET",
          url: "/api/oauth/google/callback?code=fixture&state=" + state,
          headers: { cookie },
          socket: { remoteAddress: randomUUID() },
        },
        res,
        "/api/oauth/google/callback",
        {},
        null,
      );
    await assert.rejects(
      () => callback(request.state, "hcc_oauth=wrong", { setHeader() {} }),
      (e) => e.status === 400,
    );
    let loginCookies;
    await callback(request.state, request.cookie, {
      setHeader(k, v) {
        if (k === "Set-Cookie") loginCookies = v;
      },
    });
    const auth = await createSessions(pool).authenticate({
      headers: {
        cookie: loginCookies[0].split(";")[0] + "; hcc_display=" + base,
      },
    });
    assert.equal(auth.member.id, parent);
    assert.equal(auth.kind, "pin");
    assert.equal(auth.sensitive, true);
    assert.ok(new Date(auth.expiresAt) - Date.now() <= 900000);
    await assert.rejects(
      () => callback(request.state, request.cookie, { setHeader() {} }),
      (e) => e.status === 400,
    );
    const disabled = await start();
    await pool.query("UPDATE members SET disabled_at=now() WHERE id=$1", [
      parent,
    ]);
    await assert.rejects(
      () => callback(disabled.state, disabled.cookie, { setHeader() {} }),
      (e) => e.status === 403,
    );
    assert.equal(
      (
        await createSessions(pool).authenticate({
          headers: {
            cookie: loginCookies[0].split(";")[0] + "; hcc_display=" + base,
          },
        })
      ).kind,
      "display",
    );
  },
);
integration(
  "Microsoft calendar OAuth start requests delegated scopes and uses PKCE",
  async (t) => {
    const { pool, parent, service } = await fixture(t),
      raw = token();
    await pool.query(
      "INSERT INTO sessions(token_hash,member_id,kind,expires_at) VALUES($1,$2,'personal',now()+interval '1 hour')",
      [digest(raw), parent],
    );
    const req = {
        method: "POST",
        url: "/api/oauth/microsoft/start",
        headers: { cookie: "hcc_session=" + raw },
        socket: { remoteAddress: randomUUID() },
      },
      auth = await createSessions(pool).authenticate(req);
    let cookies;
    const result = await service.route(
        req,
        {
          setHeader(k, v) {
            if (k === "Set-Cookie") cookies = v;
          },
        },
        "/api/oauth/microsoft/start",
        { purpose: "calendar" },
        auth,
      ),
      url = new URL(result.url);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.ok(url.searchParams.get("scope").includes("Calendars.ReadWrite"));
    assert.ok(url.searchParams.get("scope").includes("offline_access"));
    assert.ok([cookies].flat().some((c) => c.startsWith("hcc_oauth=")));
    const stored = (
      await pool.query("SELECT * FROM oauth_states WHERE state_hash=$1", [
        digest(url.searchParams.get("state")),
      ])
    ).rows[0];
    assert.equal(stored.provider, "microsoft");
    assert.equal(stored.purpose, "calendar");
    assert.equal(stored.member_id, parent);
    assert.equal(stored.session_hash, digest(raw));
    assert.equal(
      url.searchParams.get("code_challenge"),
      Buffer.from(digest(stored.verifier), "hex").toString("base64url"),
    );
  },
);
