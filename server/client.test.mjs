import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  request,
  ApiError,
  setReauthHandler,
  requestReauthentication,
} from "../src/api.ts";
test("request client sends same-origin JSON and retains server error status/code", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    setReauthHandler(null);
  });
  let received;
  globalThis.fetch = async (url, options) => {
    received = { url, ...options };
    return new Response(JSON.stringify({ id: "fixture" }));
  };
  assert.deepEqual(await request("/resources", "POST", { kind: "list" }), {
    id: "fixture",
  });
  assert.equal(received.url, "/api/resources");
  assert.equal(received.credentials, "same-origin");
  assert.equal(received.method, "POST");
  assert.equal(received.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(received.body), { kind: "list" });
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ error: "Confirm password", code: "REAUTH_REQUIRED" }),
      { status: 403 },
    );
  await assert.rejects(
    () => request("/export"),
    (e) =>
      e instanceof ApiError && e.status === 403 && e.code === "REAUTH_REQUIRED",
  );
});
test("parallel password-confirmation requests share one prompt", async (t) => {
  t.after(() => setReauthHandler(null));
  let prompts = 0,
    release;
  setReauthHandler(() => {
    prompts++;
    return new Promise((resolve) => {
      release = resolve;
    });
  });
  const first = requestReauthentication(),
    second = requestReauthentication();
  assert.equal(first, second);
  assert.equal(prompts, 1);
  release();
  await Promise.all([first, second]);
});
test("sensitive requests retry once after confirmation and cannot loop on repeated refusal", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    setReauthHandler(null);
  });
  let calls = 0,
    prompts = 0;
  setReauthHandler(async () => {
    prompts++;
  });
  globalThis.fetch = async () => {
    calls++;
    return calls === 1
      ? new Response(
          JSON.stringify({
            error: "Confirm password",
            code: "REAUTH_REQUIRED",
          }),
          { status: 403 },
        )
      : new Response(JSON.stringify({ ok: true }));
  };
  assert.deepEqual(await request("/export"), { ok: true });
  assert.equal(calls, 2);
  assert.equal(prompts, 1);
  calls = 0;
  prompts = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      JSON.stringify({ error: "Still restricted", code: "REAUTH_REQUIRED" }),
      { status: 403 },
    );
  };
  await assert.rejects(
    () => request("/export"),
    (e) => e instanceof ApiError && e.status === 403,
  );
  assert.equal(calls, 2);
  assert.equal(prompts, 1);
});
test("cancelling password confirmation does not retry the original request", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
    setReauthHandler(null);
  });
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(
      JSON.stringify({ error: "Confirm password", code: "REAUTH_REQUIRED" }),
      { status: 403 },
    );
  };
  setReauthHandler(async () => {
    throw new Error("Confirmation cancelled");
  });
  await assert.rejects(() => request("/export"), /Confirmation cancelled/);
  assert.equal(calls, 1);
  setReauthHandler(null);
  await assert.rejects(
    () => requestReauthentication(),
    /Sign in with your account password/,
  );
});

test("a routine step carries its picture at the start of its text", async () => {
  const { stepParts, stepEmoji } = await import("../src/emoji.ts");
  for (const [step, emoji, text] of [
    ["🪥 Brush teeth", "🪥", "Brush teeth"],
    ["🛏️ Make bed", "🛏️", "Make bed"],
    ["👨‍👩‍👧 Say goodbye", "👨‍👩‍👧", "Say goodbye"],
    // Numbers and a lone emoji stay as they were written.
    ["2 glasses", "", "2 glasses"],
    ["🪥", "", "🪥"],
  ])
    assert.deepEqual(stepParts(step), { emoji, text });
  assert.equal(stepEmoji("🌙 Brush teeth"), "🌙");
  assert.equal(stepEmoji("Brush teeth"), "🦷");
  assert.equal(stepEmoji("Say hello"), "");
});
test("touch sizes load after every other style, so compact sizes never win", () => {
  const styles = [
    ...readFileSync(
      new URL("../src/main.tsx", import.meta.url),
      "utf8",
    ).matchAll(/import "(\.\/[^"]+\.css)"/g),
  ].map((match) => match[1]);
  assert.equal(styles.at(-1), "./touch.css");
});
test("reading waits for a restarting database; a change is never sent twice", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  let calls = 0;
  const away = () =>
    new Response(JSON.stringify({ error: "Restarting" }), { status: 503 });
  globalThis.fetch = async () =>
    ++calls === 1 ? away() : new Response(JSON.stringify({ ok: true }));
  assert.deepEqual(await request("/status"), { ok: true });
  assert.equal(calls, 2);
  calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return away();
  };
  await assert.rejects(
    () => request("/resources", "POST", { kind: "list" }),
    (e) => e instanceof ApiError && e.status === 503,
  );
  assert.equal(calls, 1);
});
