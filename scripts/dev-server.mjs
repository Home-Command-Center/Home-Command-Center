import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
process.chdir(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
try {
  process.loadEnvFile(".env");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const localDatabase = !process.env.PGHOST;
if (localDatabase) {
  const id = execFileSync("docker", ["compose", "ps", "-q", "db"], {
    encoding: "utf8",
  }).trim();
  if (!id) throw new Error("Start PostgreSQL first: docker compose up db -d");
  process.env.PGHOST = execFileSync(
    "docker",
    [
      "inspect",
      id,
      "--format",
      "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}",
    ],
    { encoding: "utf8" },
  ).trim();
}
process.env.PGUSER ||= "home";
process.env.PGDATABASE ||= "home";
process.env.PGPASSWORD ||= process.env.POSTGRES_PASSWORD;
if (
  (localDatabase || process.env.HCC_USE_COMPOSE_SECRETS === "1") &&
  (!process.env.PGPASSWORD || !process.env.TOKEN_ENCRYPTION_KEY)
) {
  const saved = JSON.parse(
    execFileSync(
      "docker",
      ["compose", "run", "--rm", "--no-deps", "-T", "secrets-init", "--export"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ),
  );
  process.env.PGPASSWORD ||= saved.POSTGRES_PASSWORD;
  process.env.TOKEN_ENCRYPTION_KEY ||= saved.TOKEN_ENCRYPTION_KEY;
}
process.env.PORT ||= process.env.APP_PORT || "8080";
await import("../server/index.mjs");
