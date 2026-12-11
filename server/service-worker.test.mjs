import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const source = await readFile(
  new URL("../public/sw.js", import.meta.url),
  "utf8",
);
function worker({ failAsset = false } = {}) {
  const handlers = {},
    stores = new Map(),
    origin = "https://home.example";
  const key = (value) =>
    new URL(typeof value === "string" ? value : value.url, origin).href;
  let offline = false,
    skipped = false,
    claimed = false;
  const html =
    '<script src="/assets/app.js"></script><link href="/assets/app.css"><script src="https://external.example/assets/tracker.js"></script>';
  const fetch = async (value) => {
    if (offline || (failAsset && key(value).endsWith("app.css")))
      throw Error("offline");
    return new Response(key(value) === origin + "/" ? html : "asset");
  };
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async put(value, response) {
          store.set(key(value), response);
        },
        async addAll(values) {
          const responses = await Promise.all(values.map(fetch));
          values.forEach((value, index) =>
            store.set(key(value), responses[index]),
          );
        },
      };
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name) {
      return stores.delete(name);
    },
    async match(value) {
      for (const store of stores.values())
        if (store.has(key(value))) return store.get(key(value)).clone();
    },
  };
  vm.runInNewContext(source, {
    URL,
    Response,
    caches,
    fetch,
    location: { origin },
    self: {
      addEventListener(name, handler) {
        handlers[name] = handler;
      },
      async skipWaiting() {
        skipped = true;
      },
      clients: {
        async claim() {
          claimed = true;
        },
      },
    },
  });
  async function dispatch(name, request) {
    const pending = [];
    let response;
    handlers[name]({
      request,
      waitUntil(promise) {
        pending.push(promise);
      },
      respondWith(promise) {
        response = promise;
      },
    });
    const result = response ? await response : undefined;
    await Promise.all(pending);
    return result;
  }
  return {
    dispatch,
    stores,
    caches,
    origin,
    offline() {
      offline = true;
    },
    state() {
      return { skipped, claimed };
    },
  };
}
const request = (url, mode = "navigate", method = "GET") => ({
  url,
  mode,
  method,
});
test("first installation precaches both build assets for an offline reload", async () => {
  const w = worker();
  await w.dispatch("install");
  assert.equal(w.state().skipped, true);
  const stored = [...w.stores.values()][0];
  assert.equal(stored.size, 5);
  assert.ok(![...stored.keys()].some((k) => k.includes("external.example")));
  w.offline();
  assert.match(
    await (await w.dispatch("fetch", request(w.origin + "/"))).text(),
    /app.js/,
  );
  assert.equal(
    await (
      await w.dispatch("fetch", request(w.origin + "/assets/app.js", "cors"))
    ).text(),
    "asset",
  );
});
test("failed asset installation preserves the previous shell", async () => {
  const w = worker({ failAsset: true });
  const old = await w.caches.open("home-shell-old");
  await old.put("/", new Response("previous shell"));
  await assert.rejects(w.dispatch("install"), /offline/);
  assert.deepEqual(await w.caches.keys(), ["home-shell-old"]);
  assert.equal(w.state().skipped, false);
});
test("activation removes only obsolete application caches", async () => {
  const w = worker();
  await w.caches.open("unrelated-cache");
  await w.caches.open("home-shell-old");
  await w.dispatch("install");
  await w.dispatch("activate");
  assert.ok(w.stores.has("unrelated-cache"));
  assert.ok(!w.stores.has("home-shell-old"));
  assert.equal(w.state().claimed, true);
});
test("API responses, mutations and other origins never enter the cache", async () => {
  const w = worker();
  for (const r of [
    request(w.origin + "/api/bootstrap"),
    request(w.origin + "/assets/a.js", "cors", "POST"),
    request("https://external.example/assets/a.js"),
  ])
    assert.equal(await w.dispatch("fetch", r), undefined);
  assert.equal(w.stores.size, 0);
});
test("an offline navigation without a saved shell returns an explicit failure", async () => {
  const w = worker();
  w.offline();
  assert.equal(
    (await w.dispatch("fetch", request(w.origin + "/"))).status,
    503,
  );
});
