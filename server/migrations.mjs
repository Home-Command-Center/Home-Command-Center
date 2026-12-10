import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
const directory = new URL("./migrations/", import.meta.url);
export async function migrate(pool) {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(960110)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const names = (await readdir(directory))
      .filter((n) => /^\d+_[a-z0-9_]+\.sql$/.test(n))
      .sort();
    const applied = (
      await client.query("SELECT version,checksum FROM schema_migrations")
    ).rows;
    for (const existing of applied)
      if (!names.includes(existing.version))
        throw new Error(
          "Database migration is newer than this application: " +
            existing.version,
        );
    for (const name of names) {
      const sql = await readFile(new URL(name, directory), "utf8"),
        checksum = createHash("sha256").update(sql).digest("hex");
      const existing = applied.find((m) => m.version === name);
      if (existing) {
        if (existing.checksum !== checksum)
          throw new Error("Applied migration checksum mismatch: " + name);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations(version,checksum) VALUES($1,$2)",
          [name, checksum],
        );
        await client.query("COMMIT");
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      }
    }
  } finally {
    try {
      await client.query("SELECT pg_advisory_unlock(960110)");
    } finally {
      client.release();
    }
  }
}
