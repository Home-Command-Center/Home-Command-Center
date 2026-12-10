import { migrate } from "./migrations.mjs";
import { initializeSetup } from "./setup.mjs";
import { calendarService } from "./calendars.mjs";
import http from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import pg from "pg";
import { createApi, fail } from "./api.mjs";
const pool = new pg.Pool({ connectionTimeoutMillis: 5000 });
await migrate(pool);
const setupToken = await initializeSetup(pool);
if (setupToken)
  console.log(
    "First-run setup token (valid until setup or server restart): " +
      setupToken,
  );
const calendarWorker = calendarService(pool);
const calendarTimer = setInterval(() => {
  void calendarWorker
    .refreshAll()
    .catch((e) => console.warn("Calendar refresh unavailable:", e.message));
}, 5 * 60000);
calendarTimer.unref();
const api = createApi(pool),
  root = resolve("dist");
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
  );
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store");
      if (!["GET", "HEAD"].includes(req.method)) {
        if (req.headers["sec-fetch-site"] === "cross-site")
          fail(403, "Cross-site requests are not allowed.");
        if (req.headers.origin) {
          const allowed =
            process.env.APP_ORIGIN ||
            `${process.env.COOKIE_SECURE === "true" ? "https" : "http"}://${req.headers.host}`;
          if (req.headers.origin !== allowed)
            fail(403, "Request origin is not allowed.");
        }
        if (!req.headers["content-type"]?.startsWith("application/json"))
          fail(415, "Use application/json.");
      }
      let body = {};
      if (!["GET", "HEAD"].includes(req.method)) {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 1200000) fail(413, "Request is too large.");
          chunks.push(chunk);
        }
        try {
          body = JSON.parse(Buffer.concat(chunks).toString() || "{}");
        } catch {
          fail(400, "Invalid JSON.");
        }
        if (!body || Array.isArray(body) || typeof body !== "object")
          fail(400, "Expected a JSON object.");
      }
      const result =
        path === "/api/health"
          ? (await pool.query("SELECT 1"),
            { status: "ok", database: "postgresql" })
          : await api(req, res, path, body);
      if (result?.redirect) {
        res.writeHead(303, { Location: result.redirect });
        return res.end();
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(result));
    }
    if (!["GET", "HEAD"].includes(req.method)) fail(405, "Method not allowed.");
    const file = resolve(
      root,
      "." + decodeURIComponent(path === "/" ? "/index.html" : path),
    );
    if (!file.startsWith(root + sep)) fail(403, "Forbidden.");
    let content,
      extension = extname(file);
    try {
      content = await readFile(file);
    } catch {
      if (extension) fail(404, "File not found.");
      content = await readFile(resolve(root, "index.html"));
      extension = ".html";
    }
    res.setHeader(
      "Cache-Control",
      extension === ".html" || path === "/sw.js"
        ? "no-cache"
        : "public, max-age=3600",
    );
    res.writeHead(200, {
      "Content-Type": types[extension] || "application/octet-stream",
    });
    res.end(req.method === "HEAD" ? undefined : content);
  } catch (e) {
    const status =
      e.status || (e.code === "23505" || e.code === "23503" ? 409 : 500);
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        error:
          status === 500
            ? "An unexpected error occurred."
            : e.code === "23505"
              ? "This account or item already exists."
              : e.code === "23503"
                ? "This item has related history and cannot be removed."
                : e.message,
        ...(e.code === "REAUTH_REQUIRED" ? { code: e.code } : {}),
      }),
    );
    if (status === 500) console.error(e);
  }
});
server.listen(Number(process.env.PORT || 8080), "0.0.0.0", () =>
  console.log(
    `Home Command Center listening on port ${process.env.PORT || 8080}`,
  ),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(async () => {
      clearInterval(calendarTimer);
      await pool.end();
      process.exit(0);
    }),
  );
