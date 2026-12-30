import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { backupDue, backupError, backupSlot, localTarget } from "./backups.mjs";
const daily = {
    frequency: "daily",
    hour: 3,
    weekday: 0,
    keep: 7,
    updated_at: "2026-01-01T00:00:00Z",
  },
  zone = "America/Toronto",
  slotAt = (settings, time) => backupSlot(settings, zone, new Date(time));

test("a daily backup belongs to the day its local time last came round", () => {
  // 02:59 and 03:00 in Toronto.
  assert.equal(slotAt(daily, "2026-01-10T07:59:00Z"), "2026-01-09");
  assert.equal(slotAt(daily, "2026-01-10T08:00:00Z"), "2026-01-10");
  assert.equal(
    slotAt({ ...daily, frequency: "off" }, "2026-01-10T08:00:00Z"),
    null,
  );
});
test("a weekly backup waits for its day", () => {
  // 5 January 2026 is a Monday.
  const monday = { ...daily, frequency: "weekly", weekday: 1 };
  assert.equal(slotAt(monday, "2026-01-05T07:00:00Z"), "2025-12-29");
  assert.equal(slotAt(monday, "2026-01-05T08:00:00Z"), "2026-01-05");
  assert.equal(slotAt(monday, "2026-01-11T20:00:00Z"), "2026-01-05");
});
test("clock changes neither skip nor repeat a daily backup", () => {
  for (const [from, hour] of [
    // 02:00 does not exist on this night; 01:00 happens twice on the other.
    ["2026-03-07T12:00:00Z", 2],
    ["2026-10-31T12:00:00Z", 1],
  ]) {
    const runs = [],
      settings = { ...daily, hour };
    for (let i = 0; i < 48 * 4; i++) {
      const now = new Date(Date.parse(from) + i * 15 * 60000),
        slot = backupDue(settings, runs, zone, now);
      if (slot) runs.push({ slot, ok: true, finished_at: now });
    }
    // The slot open at the start, then one for each of the two nights.
    assert.equal(new Set(runs.map((r) => r.slot)).size, 3);
    assert.equal(runs.length, 3);
  }
});
test("a missed backup is caught up, a failed one is retried hourly", () => {
  const now = new Date("2026-01-10T15:00:00Z"),
    due = (ok, minutes) =>
      backupDue(
        daily,
        [
          {
            slot: "2026-01-10",
            ok,
            finished_at: new Date(+now - minutes * 60000),
          },
        ],
        zone,
        now,
      );
  assert.equal(backupDue(daily, [], zone, now), "2026-01-10");
  assert.equal(due(false, 30), null);
  assert.equal(due(false, 61), "2026-01-10");
  assert.equal(due(true, 61), null);
});
test("saving a schedule does not start a backup for a time already past", () => {
  const settings = { ...daily, updated_at: "2026-01-10T14:00:00Z" },
    due = (time) => backupDue(settings, [], zone, new Date(time));
  assert.equal(due("2026-01-10T15:00:00Z"), null);
  assert.equal(due("2026-01-11T08:00:00Z"), "2026-01-11");
});
test("only finished backups of this household are ever listed", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "hcc-backups-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const mine = "11111111-1111-4111-8111-111111111111",
    // Same first characters, so only the manifest tells them apart.
    twin = "11111111-2222-4222-8222-222222222222",
    name = (n) => `household-11111111-20260101T0000000${n}0Z.dump`;
  const add = async (file, instance, size = 4) => {
    await writeFile(join(folder, file), "data");
    await writeFile(
      join(folder, file + ".json"),
      JSON.stringify({ instance, file, size }),
    );
  };
  await add(name(1), mine);
  await add(name(2), mine);
  await add(name(3), twin);
  await add(name(4), mine, 99);
  await writeFile(join(folder, name(5)), "no manifest");
  await writeFile(join(folder, name(6) + ".partial"), "cut short");
  await writeFile(join(folder, "household-20260101T000000Z.dump"), "by hand");
  const target = localTarget(folder);
  assert.deepEqual(
    (await target.list(mine)).map((m) => m.file),
    [name(2), name(1)],
  );
  const before = (await readdir(folder)).length;
  await target.clean(mine);
  assert.equal((await readdir(folder)).length, before - 1);
});
test("errors say what to do and never repeat the tool's own words", () => {
  const say = (code, message) =>
    backupError(Object.assign(new Error(message), { code }));
  assert.match(say("ENOENT", "spawn pg_dump ENOENT"), /Update the app/);
  assert.match(say("EACCES", "permission denied, access '/b'"), /folder/);
  assert.match(say("ENOSPC", "write"), /disk is full/);
  assert.match(
    say("", "pg_dump failed: aborting because of server version mismatch"),
    /newer/,
  );
  assert.ok(!say("", "pg_dump failed: host secret-name").includes("secret"));
});
