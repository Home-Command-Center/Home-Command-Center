import { test } from "node:test";
import assert from "node:assert/strict";
import { starDay, starsEarned } from "../src/stars.ts";

const star = (id, created_at, data = {}) => ({
    resource_id: id,
    member_id: "kid",
    period: created_at?.slice(0, 10) || "2026-12-23",
    stars: 1,
    created_at,
    ...data,
  }),
  since = "2026-12-09T00:00:00.000Z",
  ids = (rows) => rows.map((c) => c.resource_id);

test("stars earned are newest first, with one not yet synced on top", () => {
  assert.deepEqual(
    ids(
      starsEarned(
        [
          star("older", "2026-12-20T10:00:00.000Z"),
          star("newer", "2026-12-21T10:00:00.000Z"),
          star("no stars", "2026-12-21T11:00:00.000Z", { stars: 0 }),
          star("unsynced"),
        ],
        since,
        [],
        "everyone",
      ),
    ),
    ["unsynced", "newer", "older"],
  );
});

test("an old one-time chore waits for its own page instead of leaving a gap", () => {
  const old = star("old once", "2025-02-01T10:00:00.000Z", { period: "once" }),
    recent = star("recent", "2026-12-21T10:00:00.000Z"),
    between = star("between", "2025-08-01T10:00:00.000Z");
  assert.deepEqual(ids(starsEarned([old, recent], since, [], "everyone")), [
    "recent",
  ]);
  assert.deepEqual(
    ids(starsEarned([old, recent], since, [between, old], "everyone")),
    ["recent", "between", "old once"],
  );
});

test("stars earned can show one person", () => {
  const mine = star("mine", "2026-12-21T10:00:00.000Z"),
    theirs = star("theirs", "2026-12-21T11:00:00.000Z", { member_id: "other" });
  assert.deepEqual(ids(starsEarned([mine, theirs], since, [], "kid")), [
    "mine",
  ]);
});

test("an offline copy saved before paging still lists all its stars", () => {
  assert.deepEqual(
    ids(
      starsEarned(
        [star("ancient", "2020-01-01T10:00:00.000Z")],
        undefined,
        [],
        "everyone",
      ),
    ),
    ["ancient"],
  );
});

test("a daily star shows the day it was for, even when ticked off later", () => {
  const late = star("late", "2026-12-23T13:00:00.000Z", {
    period: "2026-12-22",
    repeat: "daily",
  });
  assert.equal(new Date(starDay(late)).getDate(), 22);
  // A week starts on Monday; show the day it was done instead.
  assert.equal(starDay({ ...late, repeat: "weekly" }), late.created_at);
  assert.equal(starDay({ ...late, repeat: undefined }), late.created_at);
});
