import { migrate } from "./migrations.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID, randomBytes } from "node:crypto";
import pg from "pg";
import { calendarService, seal } from "./calendars.mjs";
import { createApi } from "./api.mjs";
import { token, digest } from "./auth.mjs";
test(
  "calendar delivery honors household write consent, falls back to invitations and is retry-safe",
  { skip: !process.env.INTEGRATION },
  async () => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "test_" + randomUUID().replaceAll("-", "");
    await root.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({
      connectionTimeoutMillis: 5000,
      options: `-c search_path=${schema}`,
    });
    const originalFetch = globalThis.fetch,
      originalKey = process.env.TOKEN_ENCRYPTION_KEY;
    const oauthKeys = [
      "GOOGLE_CLIENT_ID",
      "GOOGLE_CLIENT_SECRET",
      "PUBLIC_URL",
    ];
    const originalOAuth = Object.fromEntries(
      oauthKeys.map((k) => [k, process.env[k]]),
    );
    try {
      await migrate(pool);
      process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
      const child = randomUUID(),
        parent = randomUUID(),
        other = randomUUID(),
        connection = randomUUID(),
        calendar = randomUUID(),
        resource = randomUUID();
      await pool.query(
        `INSERT INTO household(id,name,settings) VALUES(1,'Test', '{"modules":["calendar"]}')`,
      );
      for (const [id, name, role] of [
        [child, "Child", "child"],
        [parent, "Parent", "adult"],
        [other, "Other", "adult"],
      ])
        await pool.query(
          "INSERT INTO members(id,name,email,role) VALUES($1,$2,$3,$4)",
          [id, name, name.toLowerCase() + "@example.test", role],
        );
      await pool.query(
        `INSERT INTO calendar_connections(id,member_id,provider,secret) VALUES($1,$2,'google',$3)`,
        [
          connection,
          parent,
          seal({ access_token: "test", expires_at: Date.now() + 3600000 }),
        ],
      );
      await pool.query(
        `INSERT INTO connected_calendars(id,connection_id,member_id,remote_id,name,writable,visibility,household_writes,events) VALUES($1,$2,$3,'primary','Parent calendar',true,'busy',true,$4)`,
        [
          calendar,
          connection,
          parent,
          JSON.stringify([
            {
              remoteId: "sensitive",
              title: "Private medical appointment",
              body: "Never share this",
              start: "2026-12-10T12:00:00Z",
            },
          ]),
        ],
      );
      const r = {
        id: resource,
        version: 1,
        data: {
          title: "Practice",
          start: "2026-12-10T16:00:00Z",
          participants: [parent, other],
        },
      };
      await pool.query(
        `INSERT INTO resources(id,kind,owner_id,visibility,data) VALUES($1,'event',$2,'household',$3)`,
        [resource, child, r.data],
      );
      const calls = [];
      globalThis.fetch = async (url, options) => {
        calls.push({ url, options });
        return new Response(JSON.stringify({ id: "remote-practice" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      };
      const service = calendarService(pool);
      const result = await service.deliver(r, child);
      assert.deepEqual(
        result.results.map((x) => x.status),
        ["written", "invited"],
      );
      assert.equal(calls.length, 1);
      assert.equal(
        JSON.parse(calls[0].options.body).attendees[0].email,
        "other@example.test",
      );
      assert.match(calls[0].url, /sendUpdates=all/);
      await service.deliver(r, child);
      assert.equal(calls.length, 1);
      await service.deliver({ ...r, version: 2 }, child);
      assert.equal(calls.length, 2);
      assert.equal(calls[1].options.method, "PATCH");
      await pool.query(
        "UPDATE connected_calendars SET household_writes=false WHERE id=$1",
        [calendar],
      );
      const refused = await service.deliver({ ...r, version: 3 }, child);
      assert.equal(
        refused.results.every((x) => x.status === "invitation-needed"),
        true,
      );
      assert.equal(calls.length, 2);
      const session = token();
      await pool.query(
        `INSERT INTO sessions(token_hash,member_id,kind,expires_at) VALUES($1,$2,'personal',now()+interval '1 day')`,
        [digest(session), child],
      );
      const api = createApi(pool);
      const bootstrap = await api(
        {
          method: "GET",
          headers: { cookie: "hcc_session=" + session },
          socket: { remoteAddress: "test" },
        },
        { setHeader() {} },
        "/api/bootstrap",
        {},
      );
      const imported = bootstrap.resources.find((x) =>
        x.id.startsWith("remote:"),
      );
      assert.equal(imported.data.title, "Busy");
      assert.equal(imported.data.body, "");
      // The household sees that it is connected, not what a busy one is called.
      const listed = async () =>
        (
          await api(
            {
              method: "GET",
              headers: { cookie: "hcc_session=" + session },
              socket: { remoteAddress: "test" },
            },
            { setHeader() {} },
            "/api/bootstrap",
            {},
          )
        ).connectedCalendars;
      assert.deepEqual(bootstrap.connectedCalendars, [
        {
          id: calendar,
          member_id: parent,
          provider: "google",
          name: "",
          writable: false,
        },
      ]);
      await pool.query(
        "UPDATE connected_calendars SET visibility='private' WHERE id=$1",
        [calendar],
      );
      assert.deepEqual(await listed(), []);
      await pool.query(
        "UPDATE connected_calendars SET visibility='busy' WHERE id=$1",
        [calendar],
      );
      await assert.rejects(
        () => service.cancel(r, child),
        (e) => e.status === 403,
      );
      await pool.query(
        "UPDATE connected_calendars SET household_writes=true WHERE id=$1",
        [calendar],
      );
      await service.cancel(r, child);
      assert.equal(calls.length, 3);
      assert.equal(calls[2].options.method, "DELETE");
      await service.cancel(r, child);
      assert.equal(calls.length, 3, "cancellation is idempotent");
      Object.assign(process.env, {
        GOOGLE_CLIENT_ID: "test-client",
        GOOGLE_CLIENT_SECRET: "test-secret",
        PUBLIC_URL: "http://localhost:8081",
      });
      let oauthCookie = "",
        loginCookies;
      const started = await service.route(
        {
          method: "POST",
          url: "/api/oauth/google/start",
          headers: {},
          socket: { remoteAddress: "oauth-test" },
        },
        {
          setHeader: (k, v) => {
            oauthCookie = [v].flat()[0].split(";")[0];
          },
        },
        "/api/oauth/google/start",
        { purpose: "login" },
        null,
      );
      const authorization = new URL(started.url),
        state = authorization.searchParams.get("state");
      assert.equal(
        authorization.searchParams.get("code_challenge_method"),
        "S256",
      );
      globalThis.fetch = async (url) =>
        new Response(
          JSON.stringify(
            String(url).includes("userinfo")
              ? { email: "parent@example.test", email_verified: true }
              : { access_token: "mock-access", expires_in: 3600 },
          ),
          { headers: { "Content-Type": "application/json" } },
        );
      const callback = {
        method: "GET",
        url: "/api/oauth/google/callback?code=test-code&state=" + state,
        headers: { cookie: oauthCookie },
        socket: { remoteAddress: "oauth-test" },
      };
      await assert.rejects(
        () =>
          service.route(
            { ...callback, headers: { cookie: "hcc_oauth=incorrect" } },
            { setHeader() {} },
            "/api/oauth/google/callback",
            {},
            null,
          ),
        (e) => e.status === 400,
      );
      const signedIn = await service.route(
        callback,
        {
          setHeader: (k, v) => {
            loginCookies = v;
          },
        },
        "/api/oauth/google/callback",
        {},
        null,
      );
      assert.equal(signedIn.redirect, "/#oauth=signed-in");
      const own = await api(
        {
          method: "GET",
          headers: { cookie: loginCookies[0].split(";")[0] },
          socket: { remoteAddress: "oauth-test" },
        },
        { setHeader() {} },
        "/api/bootstrap",
        {},
      );
      assert.equal(own.me.id, parent);
      const displayRaw = token();
      await pool.query(
        "INSERT INTO sessions(token_hash,kind,expires_at,created_by) VALUES($1,'display',now()+interval '30 days',$2)",
        [digest(displayRaw), parent],
      );
      const wall = await service.route(
        {
          method: "POST",
          url: "/api/oauth/google/start",
          headers: { cookie: "hcc_display=" + displayRaw },
          socket: { remoteAddress: "wall-oauth" },
        },
        {
          setHeader: (k, v) => {
            oauthCookie = [v].flat()[0].split(";")[0];
          },
        },
        "/api/oauth/google/start",
        { purpose: "login" },
        { display: { token_hash: digest(displayRaw), raw: displayRaw } },
      );
      const wallState = new URL(wall.url).searchParams.get("state");
      await service.route(
        {
          ...callback,
          url: "/api/oauth/google/callback?code=test&state=" + wallState,
          headers: { cookie: oauthCookie },
        },
        {
          setHeader: (k, v) => {
            loginCookies = v;
          },
        },
        "/api/oauth/google/callback",
        {},
        null,
      );
      const wallBoot = await api(
        {
          method: "GET",
          headers: {
            cookie:
              loginCookies[0].split(";")[0] + "; hcc_display=" + displayRaw,
          },
          socket: { remoteAddress: "wall-oauth" },
        },
        { setHeader() {} },
        "/api/bootstrap",
        {},
      );
      assert.equal(wallBoot.pinSession, true);
      assert.equal(wallBoot.sensitiveAccess, true);
      const wallSession = (
        await pool.query("SELECT * FROM sessions WHERE token_hash=$1", [
          digest(loginCookies[0].split(";")[0].split("=")[1]),
        ])
      ).rows[0];
      assert.equal(wallSession.parent_display_hash, digest(displayRaw));
      assert.ok(new Date(wallSession.expires_at) - Date.now() <= 900000);

      await assert.rejects(
        () =>
          service.route(
            callback,
            { setHeader() {} },
            "/api/oauth/google/callback",
            {},
            null,
          ),
        (e) => e.status === 400,
      );
      const disabledStart = await service.route(
        {
          method: "POST",
          url: "/api/oauth/google/start",
          headers: {},
          socket: { remoteAddress: "disabled-oauth" },
        },
        {
          setHeader: (k, v) => {
            oauthCookie = [v].flat()[0].split(";")[0];
          },
        },
        "/api/oauth/google/start",
        { purpose: "login" },
        null,
      );
      const disabledState = new URL(disabledStart.url).searchParams.get(
        "state",
      );
      await pool.query("UPDATE members SET disabled_at=now() WHERE id=$1", [
        parent,
      ]);
      await assert.rejects(
        () =>
          service.route(
            {
              ...callback,
              url:
                "/api/oauth/google/callback?code=test&state=" + disabledState,
              headers: { cookie: oauthCookie },
            },
            { setHeader() {} },
            "/api/oauth/google/callback",
            {},
            null,
          ),
        (e) => e.status === 403,
      );
    } finally {
      globalThis.fetch = originalFetch;
      if (originalKey) process.env.TOKEN_ENCRYPTION_KEY = originalKey;
      else delete process.env.TOKEN_ENCRYPTION_KEY;
      for (const k of oauthKeys) {
        if (originalOAuth[k] === undefined) delete process.env[k];
        else process.env[k] = originalOAuth[k];
      }
      await pool.end();
      await root.query(`DROP SCHEMA ${schema} CASCADE`);
      await root.end();
    }
  },
);
