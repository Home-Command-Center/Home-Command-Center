// Local trusted-CA Caddy smoke; no certificate or secret is committed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import https from "node:https";
const directory = await mkdtemp(join(tmpdir(), "hcc-https-"));
const project = "hcc-https-" + randomBytes(4).toString("hex"),
  port = process.env.HTTPS_SMOKE_PORT || "8443";
const origin = "https://localhost:" + port,
  override = join(directory, "override.yaml"),
  env = join(directory, "test.env");
const command = [
  "compose",
  "-p",
  project,
  "--env-file",
  env,
  "-f",
  resolve("compose.yaml"),
  "-f",
  override,
];
const run = (args) =>
  execFileSync("docker", [...command, ...args], {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      APP_ORIGIN: origin,
      COOKIE_SECURE: "true",
      PUBLIC_URL: origin,
    },
  });
let ca;
const cookies = new Map();
function call(path, method = "GET", body, expected = 200) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      origin + path,
      {
        method,
        ca,
        headers: {
          Origin: origin,
          ...(body ? { "Content-Type": "application/json" } : {}),
          Cookie: [...cookies].map(([k, v]) => k + "=" + v).join(";"),
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => {
          try {
            assert.equal(res.statusCode, expected, text);
            for (const raw of res.headers["set-cookie"] || []) {
              assert.match(raw, /; Secure(?:;|$)/);
              assert.match(raw, /HttpOnly/);
              assert.match(raw, /SameSite=Strict/);
              const [k, v] = raw.split(";")[0].split("=");
              if (v) cookies.set(k, v);
              else cookies.delete(k);
            }
            resolve({ text, headers: res.headers });
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}
try {
  execFileSync(
    "mkcert",
    [
      "-cert-file",
      join(directory, "cert.pem"),
      "-key-file",
      join(directory, "key.pem"),
      "localhost",
      "127.0.0.1",
    ],
    { stdio: "pipe" },
  );
  const caRoot = execFileSync("mkcert", ["-CAROOT"], {
    encoding: "utf8",
  }).trim();
  ca = await readFile(join(caRoot, "rootCA.pem"));
  await writeFile(
    env,
    "POSTGRES_PASSWORD=" + randomBytes(32).toString("hex") + "\n",
    { mode: 0o600 },
  );
  await writeFile(
    join(directory, "Caddyfile"),
    `:443 {\n tls /certs/cert.pem /certs/key.pem\n reverse_proxy app:8080\n}\n`,
  );
  await writeFile(
    override,
    `services:\n  app:\n    image: hcc-m1-candidate:local\n    ports: !reset []\n  caddy:\n    image: caddy:2-alpine\n    ports:\n      - "127.0.0.1:${port}:443"\n    volumes:\n      - "${directory}:/certs:ro"\n      - "${join(directory, "Caddyfile")}:/etc/caddy/Caddyfile:ro"\n    depends_on:\n      app:\n        condition: service_healthy\n`,
  );
  run(["up", "-d", "--no-build", "--wait", "--wait-timeout", "90"]);
  const health = await call("/api/health");
  assert.equal(health.headers["cache-control"], "no-store");
  const token = run(["logs", "--no-color", "app"]).match(
    /First-run setup token .*?: ([A-Za-z0-9_-]+)/,
  )?.[1];
  assert.ok(token);
  await call("/api/setup", "POST", {
    setupToken: token,
    household: "HTTPS Fixture",
    name: "HTTPS Owner",
    email: "https@example.test",
    password: "a synthetic HTTPS fixture password",
  });
  const boot = JSON.parse((await call("/api/bootstrap")).text);
  assert.equal(boot.me.email, "https@example.test");
  await call("/api/resources", "POST", {
    kind: "list",
    visibility: "household",
    data: { title: "HTTPS list", items: [] },
  });
  assert.ok(
    JSON.parse((await call("/api/bootstrap")).text).resources.some(
      (r) => r.data.title === "HTTPS list",
    ),
  );
  assert.match((await call("/")).text, /\/assets\//);
  for (const service of ["db", "app"]) {
    const id = run(["ps", "-q", service]).trim();
    const ports = JSON.parse(
      execFileSync(
        "docker",
        ["inspect", id, "--format", "{{json .NetworkSettings.Ports}}"],
        { encoding: "utf8" },
      ),
    );
    assert.ok(
      Object.values(ports || {}).every(
        (value) => value === null || value.length === 0,
      ),
    );
  }
  console.log(
    "HTTPS smoke passed: trusted local CA + Caddy, exact-origin sign-in/write/reload, Secure/HttpOnly/Strict cookies, no app/database host ports.",
  );
} finally {
  try {
    run(["down", "-v", "--remove-orphans"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
