import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
  access,
  open,
  readFile,
  readdir,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { fail } from "./errors.mjs";

const FORMAT = 1,
  RETRY = 60 * 60 * 1000,
  LONGEST = 60 * 60 * 1000;
const NAME = /^household-([0-9a-f]{8})-\d{8}T\d{9}Z\.dump$/;

/**
 * The latest planned backup that has already come round, as its local date.
 * Comparing dates instead of clock times keeps clock changes out of it.
 */
export function backupSlot({ frequency, hour, weekday }, timezone, now) {
  if (frequency === "off") return null;
  const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone || "UTC",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(now)
        .map((p) => [p.type, p.value]),
    ),
    day = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  if (Number(parts.hour) < hour) day.setUTCDate(day.getUTCDate() - 1);
  if (frequency === "weekly")
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() - weekday + 7) % 7));
  return day.toISOString().slice(0, 10);
}

/** The slot to back up now, or null. `runs` are finished attempts. */
export function backupDue(settings, runs, timezone, now) {
  const slot = backupSlot(settings, timezone, now);
  if (!slot) return null;
  // A time that had already passed when the schedule was saved does not count.
  if (backupSlot(settings, timezone, new Date(settings.updated_at)) === slot)
    return null;
  const tries = runs.filter((r) => r.slot === slot);
  if (tries.some((r) => r.ok)) return null;
  const last = Math.max(0, ...tries.map((r) => +new Date(r.finished_at)));
  return +now - last >= RETRY ? slot : null;
}

export function backupError(error) {
  const text = `${error?.code || ""} ${error?.message || ""}`;
  if (/ENOSPC|No space left/i.test(text))
    return "The disk is full. Free some space, then try again.";
  if (error?.code === "ENOENT" && /spawn/.test(text))
    return "This version of the app has no backup tool. Update the app, then try again.";
  if (/EACCES|EPERM|EROFS|ENOENT|ENOTDIR/.test(text))
    return "The app cannot write to the backup folder. Check that the folder exists and that user 1000 may write to it.";
  if (/version mismatch/i.test(text))
    return "The database is newer than the app’s backup tool. Update the app, then try again.";
  if (/took too long/.test(text))
    return "The backup took more than an hour and was stopped.";
  return "The database could not be copied. The app’s logs say why.";
}

/** Backups in a folder on this machine. Other places can offer the same calls. */
export function localTarget(directory) {
  const at = (file) => join(directory, file);
  return {
    path: at,
    async test() {
      if (!directory) throw Object.assign(new Error("No folder"), { unset: 1 });
      await access(directory, constants.W_OK | constants.X_OK);
    },
    /** Only finished backups of this household, newest first. */
    async list(instance) {
      const found = [];
      for (const file of await readdir(directory)) {
        if (NAME.exec(file)?.[1] !== instance.slice(0, 8)) continue;
        try {
          const manifest = JSON.parse(await readFile(at(file + ".json")));
          if (manifest.instance !== instance || manifest.file !== file)
            continue;
          if ((await stat(at(file))).size !== manifest.size) continue;
          found.push(manifest);
        } catch {
          // No readable manifest: not a finished backup, so leave it alone.
        }
      }
      return found.sort((a, b) => (a.file < b.file ? 1 : -1));
    },
    async delete(file) {
      // The manifest goes last: a leftover dump would never be tidied up.
      await unlink(at(file));
      await unlink(at(file + ".json"));
    },
    /** Parts of backups that a restart cut short. */
    async clean(instance) {
      for (const file of await readdir(directory))
        if (
          file.endsWith(".partial") &&
          NAME.exec(file.slice(0, -8))?.[1] === instance.slice(0, 8)
        )
          await unlink(at(file));
    },
  };
}

async function sha256(path) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(path)) hash.update(part);
  return hash.digest("hex");
}

export function backupService(
  pool,
  {
    directory = process.env.BACKUP_DIR,
    env = process.env,
    now = () => new Date(),
    log = console,
  } = {},
) {
  const q = (s, a) => pool.query(s, a),
    target = localTarget(directory);
  let running = null,
    child = null,
    stopped = false;
  // The backup tools get the database settings and nothing else.
  const toolEnv = Object.fromEntries(
    Object.entries(env).filter(([k]) => k === "PATH" || k.startsWith("PG")),
  );
  function tool(name, args, stdout) {
    return new Promise((resolve, reject) => {
      let message = "",
        late = false;
      const p = (child = spawn(name, args, {
        env: toolEnv,
        stdio: ["ignore", stdout, "pipe"],
      }));
      const timer = setTimeout(() => {
        late = true;
        p.kill("SIGKILL");
      }, LONGEST);
      p.stderr.on("data", (part) => {
        message = (message + part).slice(-4000);
      });
      p.once("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      p.once("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else
          reject(
            new Error(
              late ? name + " took too long" : `${name} failed: ${message}`,
            ),
          );
      });
    });
  }
  const settings = async () =>
    (await q("SELECT * FROM backup_settings WHERE id=1")).rows[0];
  async function write(instance) {
    await target.test();
    await target.clean(instance);
    const createdAt = now().toISOString(),
      file = `household-${instance.slice(0, 8)}-${createdAt.replace(/[-:.]/g, "")}.dump`,
      partial = target.path(file + ".partial"),
      manifestPartial = target.path(file + ".json.partial");
    try {
      const handle = await open(partial, "wx", 0o600);
      try {
        await tool("pg_dump", ["-Fc"], handle.fd);
        await handle.sync();
      } finally {
        await handle.close();
      }
      // Reads the finished file back, so a damaged copy is not called a backup.
      await tool("pg_restore", ["--list", partial], "ignore");
      const { version } = JSON.parse(
        await readFile(new URL("../package.json", import.meta.url), "utf8"),
      );
      const manifest = {
        format: FORMAT,
        instance,
        file,
        createdAt,
        app: version,
        migration: (
          await q("SELECT max(version) AS version FROM schema_migrations")
        ).rows[0].version,
        size: (await stat(partial)).size,
        sha256: await sha256(partial),
      };
      await writeFile(
        manifestPartial,
        JSON.stringify(manifest, null, 2) + "\n",
        { mode: 0o600, flag: "wx" },
      );
      await rename(partial, target.path(file));
      await rename(manifestPartial, target.path(file + ".json"));
      return manifest;
    } catch (e) {
      for (const path of [partial, manifestPartial])
        await unlink(path).catch(() => {});
      throw e;
    }
  }
  async function perform(trigger, slot) {
    const started = now(),
      { instance } = await settings();
    let made = null,
      error = null;
    try {
      made = await write(instance);
    } catch (e) {
      // Stopping the app is not a failed backup; it is tried again on start.
      if (stopped) return;
      error = backupError(e);
      log.error("Backup failed:", e.message);
    }
    if (made)
      try {
        const { keep } = await settings();
        for (const old of (await target.list(instance)).slice(keep))
          await target.delete(old.file);
      } catch (e) {
        log.error("Old backups could not be removed:", e.message);
      }
    await q(
      "INSERT INTO backup_runs(id,trigger,slot,ok,file,size,error,started_at,finished_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [
        randomUUID(),
        trigger,
        slot,
        !!made,
        made?.file || null,
        made?.size || null,
        error,
        started,
        now(),
      ],
    );
    await q(
      "DELETE FROM backup_runs WHERE id NOT IN (SELECT id FROM backup_runs ORDER BY finished_at DESC LIMIT 200)",
    );
  }
  function start(trigger, slot = null) {
    if (!running)
      running = perform(trigger, slot).finally(() => {
        running = null;
        child = null;
      });
    return running;
  }
  const lastRuns = async () =>
    (await q("SELECT * FROM backup_runs ORDER BY finished_at DESC LIMIT 50"))
      .rows;
  /** What an admin should know, or null when backups are fine. */
  function problemWith(s, runs) {
    if (s.frequency === "off") return null;
    if (runs[0] && !runs[0].ok) return runs[0].error;
    const good = runs.find((r) => r.ok),
      since = +new Date(good?.finished_at || s.updated_at),
      days = s.frequency === "daily" ? 2 : 9;
    return +now() - since > days * 86400000
      ? `There has been no new backup for ${Math.floor((+now() - since) / 86400000)} days.`
      : null;
  }
  return {
    /** Runs a planned backup when one is due. */
    async tick() {
      if (running) return;
      const home = (await q("SELECT settings FROM household WHERE id=1"))
        .rows[0];
      if (!home) return;
      const slot = backupDue(
        await settings(),
        await lastRuns(),
        home.settings.timezone,
        now(),
      );
      if (slot) await start("schedule", slot);
    },
    start,
    async stop() {
      stopped = true;
      child?.kill("SIGTERM");
      await running?.catch(() => {});
    },
    /** Whether the folder is ready, for the setup check. */
    async ready() {
      try {
        await target.test();
        return { ok: true };
      } catch (e) {
        return {
          ok: false,
          reason: e.unset
            ? "No backup folder is set up. Update compose.yaml to the current version, then recreate the app container."
            : backupError(e),
        };
      }
    },
    problem: async () => problemWith(await settings(), await lastRuns()),
    async status() {
      const s = await settings(),
        runs = await lastRuns(),
        ready = await this.ready(),
        good = runs.find((r) => r.ok);
      return {
        settings: {
          frequency: s.frequency,
          hour: s.hour,
          weekday: s.weekday,
          keep: s.keep,
        },
        available: ready.ok,
        reason: ready.reason || null,
        running: !!running,
        problem: problemWith(s, runs),
        lastSuccess: good
          ? { at: good.finished_at, size: Number(good.size), file: good.file }
          : null,
        lastError:
          runs[0] && !runs[0].ok
            ? { at: runs[0].finished_at, message: runs[0].error }
            : null,
        files: ready.ok
          ? (await target.list(s.instance)).map((m) => ({
              file: m.file,
              at: m.createdAt,
              size: m.size,
            }))
          : [],
      };
    },
    async save(b) {
      const whole = (v, min, max) =>
        Number.isInteger(v) && v >= min && v <= max;
      if (!["off", "daily", "weekly"].includes(b.frequency))
        fail(400, "Choose how often to back up.");
      if (!whole(b.hour, 0, 23)) fail(400, "Choose a time for the backup.");
      if (!whole(b.weekday, 0, 6)) fail(400, "Choose a day for the backup.");
      if (!whole(b.keep, 1, 90)) fail(400, "Keep between 1 and 90 backups.");
      await q(
        "UPDATE backup_settings SET frequency=$1,hour=$2,weekday=$3,keep=$4,updated_at=$5 WHERE id=1",
        [b.frequency, b.hour, b.weekday, b.keep, now()],
      );
    },
  };
}
