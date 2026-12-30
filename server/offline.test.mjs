import { test } from "node:test";
import assert from "node:assert/strict";
class Storage {
  data = new Map();
  get length() {
    return this.data.size;
  }
  key(i) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k) {
    return this.data.get(k) ?? null;
  }
  setItem(k, v) {
    this.data.set(k, String(v));
  }
  removeItem(k) {
    this.data.delete(k);
  }
  clear() {
    this.data.clear();
  }
}
globalThis.localStorage = new Storage();
const api = await import("../src/api.ts");
const resource = (visibility, title) => ({
  id: "10000000-1000-4000-8000-100000000001",
  kind: "list",
  visibility,
  data: { title },
  version: 1,
});
const boot = (id = "owner") => ({
  sessionKind: "personal",
  sensitiveAccess: true,
  display: false,
  pinSession: false,
  me: { id, name: id, email: "private@example.test", role: "adult" },
  household: { settings: { modules: [] } },
  members: [],
  resources: [
    resource("private", "SECRET PRIVATE TEXT"),
    resource("household", "Shared groceries"),
  ],
  completions: [],
  balances: [],
  redemptions: [],
});
test("offline cache excludes private content and never enables on PIN or display sessions", () => {
  api.forget();
  const data = boot();
  api.setSessionContext(data);
  api.setTrusted(true);
  api.cache(data);
  assert.equal(
    JSON.stringify([...localStorage.data]).includes("SECRET PRIVATE TEXT"),
    false,
  );
  assert.equal(
    JSON.stringify([...localStorage.data]).includes("private@example.test"),
    false,
  );
  assert.equal(api.cached().resources.length, 1);
  api.setSessionContext({ ...data, pinSession: true, sessionKind: "pin" });
  assert.equal(localStorage.length, 0);
  assert.throws(() => api.setTrusted(true));
  api.setSessionContext({
    ...data,
    me: null,
    display: true,
    sessionKind: "display",
  });
  assert.throws(() => api.setTrusted(true));
  assert.equal(api.cached(), null);
});
test("offline queues are shared-only, owner-scoped, survive reload and reject reward redemption", async () => {
  api.forget();
  api.setSessionContext(boot());
  api.setTrusted(true);
  const item = {
    id: "draft",
    path: "/resources",
    method: "POST",
    memberId: "owner",
    kind: "list",
    visibility: "household",
    body: {
      kind: "list",
      visibility: "household",
      data: { title: "Shared list" },
    },
  };
  api.enqueue(item);
  api.cache(boot());
  assert.equal(api.pending().length, 1);
  assert.throws(() =>
    api.enqueue({
      ...item,
      body: { ...item.body, visibility: "private", data: { title: "SECRET" } },
    }),
  );
  assert.throws(() =>
    api.enqueue({ ...item, kind: "reward", path: "/redemptions" }),
  );
  assert.throws(() => api.enqueue({ ...item, memberId: "another" }));
  const reloaded = await import("../src/api.ts?reload-offline");
  assert.ok(reloaded.cached());
  assert.equal(reloaded.pending().length, 1);
  reloaded.setSessionContext(boot("another"));
  assert.equal(reloaded.pending().length, 0);
  assert.equal(localStorage.length, 0);
  api.forget();
});
test("legacy plaintext is removed; drafts can be recovered in memory only by their password-authenticated owner", () => {
  api.forget();
  localStorage.setItem(
    "hcc-pending-v1",
    JSON.stringify([
      { memberId: "owner", body: "PRIVATE DRAFT" },
      { memberId: "other", body: "OTHER SECRET" },
    ]),
  );
  localStorage.setItem("hcc-trusted-cache-v1", "PRIVATE CACHE");
  localStorage.setItem("hcc-trusted", "yes");
  api.setSessionContext({ ...boot(), sessionKind: "pin", pinSession: true });
  assert.equal(localStorage.length, 0);
  assert.equal(api.legacyDrafts("owner").length, 0);
  api.setSessionContext(boot());
  assert.equal(api.legacyDrafts("owner").length, 1);
  assert.equal(api.legacyDrafts("other").length, 0);
  assert.equal(
    JSON.stringify([...localStorage.data]).includes("PRIVATE"),
    false,
  );
  api.clearLegacyDrafts("owner");
  assert.equal(api.legacyDrafts("owner").length, 0);
  api.forget();
});
test("sync removes an accepted draft once and retains conflicts visibly", async () => {
  api.forget();
  api.setSessionContext(boot());
  api.setTrusted(true);
  const item = {
    id: "draft",
    path: "/resources",
    method: "POST",
    memberId: "owner",
    kind: "list",
    visibility: "household",
    body: { kind: "list", visibility: "household" },
  };
  api.enqueue(item);
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return { ok: true, json: async () => ({}) };
    };
    await Promise.all([api.sync("owner"), api.sync("owner")]);
    assert.equal(calls, 1);
    assert.equal(api.pending().length, 0);
    api.enqueue(item);
    globalThis.fetch = async () => ({
      ok: false,
      status: 409,
      json: async () => ({ error: "Version conflict" }),
    });
    await assert.rejects(() => api.sync("owner"));
    assert.equal(api.pending()[0].error, "Version conflict");
  } finally {
    globalThis.fetch = original;
    api.forget();
  }
});

test("an interrupted replay retains the draft and a retry conflict cannot silently discard it", async () => {
  api.forget();
  api.setSessionContext(boot());
  api.setTrusted(true);
  const draft = {
    id: "interrupted",
    path: "/resources",
    method: "POST",
    memberId: "owner",
    kind: "list",
    visibility: "household",
    body: {
      id: "20000000-1000-4000-8000-100000000001",
      kind: "list",
      visibility: "household",
      data: { title: "Keep this draft" },
    },
  };
  api.enqueue(draft);
  const original = globalThis.fetch;
  let accepted = 0;
  try {
    globalThis.fetch = async () => {
      accepted++;
      throw new TypeError("Acknowledgement lost");
    };
    await assert.rejects(api.sync("owner"), /Acknowledgement lost/);
    assert.equal(api.pending().length, 1);
    globalThis.fetch = async () => ({
      ok: false,
      status: 409,
      json: async () => ({ error: "Item already exists" }),
    });
    await assert.rejects(api.sync("owner"), /Item already exists/);
    assert.equal(accepted, 1);
    assert.equal(api.pending()[0].body.data.title, "Keep this draft");
    assert.equal(api.pending()[0].error, "Item already exists");
  } finally {
    globalThis.fetch = original;
    api.forget();
  }
});

test("an in-flight replay cannot remove another member's draft after an account switch", async () => {
  api.forget();
  api.setSessionContext(boot());
  api.setTrusted(true);
  const draft = {
    id: "same-draft-id",
    path: "/resources",
    method: "POST",
    memberId: "owner",
    kind: "list",
    visibility: "household",
    body: { kind: "list", visibility: "household" },
  };
  api.enqueue(draft);
  const original = globalThis.fetch;
  let release;
  try {
    globalThis.fetch = () =>
      new Promise((resolve) => {
        release = () => resolve({ ok: true, json: async () => ({}) });
      });
    const flight = api.sync("owner");
    api.setSessionContext(boot("other"));
    api.setTrusted(true);
    api.enqueue({ ...draft, memberId: "other" });
    release();
    await flight;
    assert.equal(api.pending().length, 1);
    assert.equal(api.pending()[0].memberId, "other");
    assert.ok(
      !JSON.stringify([...localStorage.data]).includes('"memberId":"owner"'),
    );
  } finally {
    globalThis.fetch = original;
    api.forget();
  }
});
