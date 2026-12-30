const NAME = "home-shell-v6-logo";

// Cache the HTML only after every referenced build asset is available. A first
// visit can fetch its bundles before the worker controls the page.
async function saveShell(cache, response) {
  if (!response.ok) throw new Error("Shell request failed");
  const html = await response.clone().text();
  const assets = new Set([
    "/icon.svg",
    "/manifest.webmanifest",
    "/avatar-fallback.svg",
  ]);
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const url = new URL(match[1], location.origin);
    if (url.origin === location.origin && url.pathname.startsWith("/assets/"))
      assets.add(url.pathname + url.search);
  }
  await cache.addAll([...assets]);
  await cache.put("/", response.clone());
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(NAME);
      try {
        await saveShell(cache, await fetch("/", { cache: "no-store" }));
      } catch (error) {
        await caches.delete(NAME);
        throw error;
      }
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("home-shell-") && k !== NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== location.origin ||
    url.pathname.startsWith("/api/")
  )
    return;
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok)
            event.waitUntil(
              caches
                .open(NAME)
                .then((cache) => saveShell(cache, response.clone()))
                .catch(() => {}),
            );
          return response;
        })
        .catch(
          async () =>
            (await caches.match("/")) ||
            new Response(
              "The app is not available offline yet. Reconnect and reload.",
              {
                status: 503,
                headers: { "Content-Type": "text/plain; charset=utf-8" },
              },
            ),
        ),
    );
    return;
  }
  if (
    url.pathname.startsWith("/assets/") ||
    ["/icon.svg", "/manifest.webmanifest", "/avatar-fallback.svg"].includes(
      url.pathname,
    )
  )
    event.respondWith(
      caches.match(event.request).then(
        (saved) =>
          saved ||
          fetch(event.request).then((response) => {
            if (response.ok)
              event.waitUntil(
                caches
                  .open(NAME)
                  .then((cache) => cache.put(event.request, response.clone())),
              );
            return response;
          }),
      ),
    );
});
