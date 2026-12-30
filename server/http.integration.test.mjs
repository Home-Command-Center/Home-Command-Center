import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { token } from "./auth.mjs";
test(
  "HTTP API enforces setup, CSRF, JSON requests and restricted PIN responses",
  { skip: !process.env.INTEGRATION, timeout: 60000 },
  async (t) => {
    const root = new pg.Pool({ connectionTimeoutMillis: 5000 }),
      schema = "http_test_" + randomUUID().replaceAll("-", "");
    await root.query(`CREATE SCHEMA ${schema}`);
    let child;
    t.after(async () => {
      if (child && child.exitCode === null && child.signalCode === null) {
        const exited = once(child, "exit");
        child.kill("SIGTERM");
        const force = setTimeout(() => child.kill("SIGKILL"), 1500);
        await exited;
        clearTimeout(force);
      }
      await root.query(`DROP SCHEMA ${schema} CASCADE`);
      await root.end();
    });
    const reservation = net.createServer();
    reservation.listen(0, "127.0.0.1");
    await once(reservation, "listening");
    const port = reservation.address().port;
    await new Promise((resolve) => reservation.close(resolve));
    const origin = "http://127.0.0.1:" + port,
      setupToken = token();
    child = spawn(process.execPath, ["server/index.mjs"], {
      env: {
        ...process.env,
        PGOPTIONS: "-c search_path=" + schema,
        PGAPPNAME: schema,
        PORT: String(port),
        APP_ORIGIN: origin,
        COOKIE_SECURE: "false",
        SETUP_TOKEN: setupToken,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let startupError;
    child.on("error", (error) => {
      startupError = error;
    });
    child.stdout.resume();
    child.stderr.resume();
    let ready = false;
    // Up to 30 seconds: a busy computer can be slow to start the server.
    for (let i = 0; i < 300; i++) {
      if (startupError) throw startupError;
      if (child.exitCode !== null)
        throw Error("Isolated HTTP server exited before startup");
      try {
        if ((await fetch(origin + "/api/health")).ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(100);
    }
    assert.ok(ready, "HTTP server became ready");
    const cookies = new Map();
    async function call(path, method = "GET", body, headers = {}) {
      const response = await fetch(origin + "/api" + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          cookie: [...cookies].map(([k, v]) => k + "=" + v).join(";"),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const line of response.headers.getSetCookie()) {
        const [k, v] = line.split(";")[0].split("=");
        if (v) cookies.set(k, v);
        else cookies.delete(k);
      }
      return { response, data: await response.json() };
    }
    let result = await call("/health");
    assert.equal(result.response.status, 200);
    assert.equal(result.response.headers.get("cache-control"), "no-store");
    assert.equal(
      result.response.headers.get("x-content-type-options"),
      "nosniff",
    );
    assert.ok(
      result.response.headers
        .get("content-security-policy")
        .includes("frame-ancestors 'none'"),
    );
    const details = {
      name: "HTTP fixture",
      household: "HTTP fixture",
      email: "http@example.test",
      password: "a synthetic HTTP fixture password",
      timezone: "America/Toronto",
    };
    assert.equal((await call("/setup", "POST", details)).response.status, 403);
    assert.equal(
      (
        await call(
          "/setup",
          "POST",
          { ...details, setupToken },
          { Origin: "https://untrusted.example" },
        )
      ).response.status,
      403,
    );
    assert.equal(
      (
        await call(
          "/setup",
          "POST",
          { ...details, setupToken },
          { "Sec-Fetch-Site": "cross-site" },
        )
      ).response.status,
      403,
    );
    assert.equal(
      (
        await call(
          "/setup",
          "POST",
          { ...details, setupToken },
          { "Content-Type": "text/plain" },
        )
      ).response.status,
      415,
    );
    assert.equal(
      (await call("/setup", "POST", { ...details, setupToken })).response
        .status,
      200,
    );
    assert.equal(
      (await call("/setup", "POST", { ...details, setupToken })).response
        .status,
      409,
    );
    result = await call("/bootstrap");
    const member = result.data.me.id;
    assert.equal(result.data.me.role, "admin");
    assert.equal(
      (await call("/pin", "POST", { pin: "837491" })).response.status,
      200,
    );
    await call("/display", "POST", {});
    const display = cookies.get("hcc_display");
    await call("/unlock", "POST", { memberId: member, pin: "837491" });
    result = await call("/invitations", "POST", {});
    assert.equal(result.response.status, 403);
    assert.equal(result.data.code, "REAUTH_REQUIRED");
    assert.equal(
      (await call("/reauth", "POST", { password: details.password })).response
        .status,
      200,
    );
    assert.equal((await call("/invitations", "POST", {})).response.status, 200);
    await call("/display", "POST", {});
    assert.equal(cookies.get("hcc_display"), display);
    assert.equal((await call("/bootstrap")).data.display, true);

    // PostgreSQL closing every connection, as in a restart, does not stop the app.
    const closed = await root.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name=$1",
      [schema],
    );
    assert.ok(closed.rowCount > 0);
    let recovered = false;
    for (let i = 0; i < 50 && !recovered; i++) {
      assert.equal(child.exitCode, null, "the server is still running");
      const { response } = await call("/bootstrap");
      assert.ok(
        [200, 503].includes(response.status),
        `${response.status} while the database is away`,
      );
      recovered = response.status === 200;
      if (!recovered) await delay(100);
    }
    assert.ok(recovered, "the server answers again");
    assert.equal(child.exitCode, null);
  },
);
