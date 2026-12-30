import { boardLists } from "../src/meals.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  choresThisWeek,
  choresToday,
  todayEntries,
  dueTime,
  householdDate,
  isFor,
} from "../src/today.ts";
test("expired events clear while unfinished tasks remain overdue; completion removes them", () => {
  const state = {
    household: { settings: { timezone: "America/Toronto" } },
    resources: [
      {
        id: "event",
        kind: "event",
        data: { start: "2026-12-14T12:00:00Z", end: "2026-12-14T13:00:00Z" },
      },
      {
        id: "chore",
        kind: "chore",
        data: { due: "08:00", repeat: "daily", assignee: "kid" },
      },
    ],
    completions: [],
  };
  const now = new Date("2026-12-14T16:00:00Z"),
    entries = todayEntries(state, now);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].overdue, true);
  state.completions.push({
    resource_id: "chore",
    member_id: "kid",
    period: "2026-12-14",
  });
  assert.equal(todayEntries(state, now).length, 0);
  assert.equal(
    new Date(
      dueTime("09:00", new Date("2026-03-08T16:00:00Z"), "America/Toronto"),
    ).toISOString(),
    "2026-03-08T13:00:00.000Z",
  );
});

test("local all-day events without a separate date stay visible for their household day", () => {
  const state = {
    household: { settings: { timezone: "America/Toronto" } },
    resources: [
      {
        id: "all-day",
        kind: "event",
        data: { allDay: true, start: "2026-12-14T05:00:00Z" },
      },
    ],
    completions: [],
  };
  assert.equal(todayEntries(state, new Date("2026-12-14T23:00:00Z")).length, 1);
  assert.equal(todayEntries(state, new Date("2026-12-15T05:00:00Z")).length, 0);
});

test("chores today lists unfinished chores first and counts finished ones", () => {
  const chore = (id, data = {}) => ({
      id,
      kind: "chore",
      data: { title: id, repeat: "daily", assignee: "kid", ...data },
    }),
    done = (id, period, member = "kid", created_at) => ({
      resource_id: id,
      member_id: member,
      period,
      created_at,
    });
  const state = {
    household: { settings: { timezone: "America/Toronto" } },
    resources: [
      chore("done today"),
      chore("open"),
      chore("done yesterday"),
      chore("done by someone else"),
      chore("weekly", { repeat: "weekly" }),
      chore("finished once", { repeat: "once" }),
      chore("finished once today", { repeat: "once" }),
      chore("later", { repeat: "once", due: "2026-12-20T12:00:00Z" }),
      { id: "routine", kind: "routine", data: { repeat: "daily" } },
    ],
    completions: [
      done("done today", "2026-12-16"),
      done("done yesterday", "2026-12-15"),
      done("done by someone else", "2026-12-16", "other"),
      done("weekly", "2026-12-14"),
      done("finished once", "once", "kid", "2026-12-15T15:00:00Z"),
      done("finished once today", "once", "kid", "2026-12-17T01:00:00Z"),
    ],
  };
  // 9pm in Toronto is already the next day in UTC.
  const rows = choresToday(state, new Date("2026-12-17T02:00:00Z"));
  assert.deepEqual(
    rows.map((r) => [r.resource.id, r.done]),
    [
      ["open", false],
      ["done yesterday", false],
      ["done by someone else", false],
      ["done today", true],
      ["weekly", true],
      ["finished once today", true],
    ],
  );
});

test("this week counts each person's chores from Monday to Sunday", () => {
  const chore = (id, assignee, data = {}) => ({
      id,
      kind: "chore",
      data: { title: id, repeat: "daily", assignee, ...data },
    }),
    done = (id, member, period, created_at) => ({
      resource_id: id,
      member_id: member,
      period,
      created_at,
    });
  const state = {
    household: { settings: { timezone: "America/Toronto" } },
    members: ["kid", "adult", "idle"].map((id) => ({ id })),
    resources: [
      chore("daily", "kid"),
      chore("weekly", "kid", { repeat: "weekly" }),
      chore("once", "kid", { repeat: "once" }),
      chore("old once", "kid", { repeat: "once" }),
      chore("anyone", undefined),
      chore("not done yet", "adult", { repeat: "weekly" }),
      { id: "routine", kind: "routine", data: { assignee: "idle" } },
    ],
    completions: [
      done("daily", "kid", "2026-12-13"), // Sunday, last week
      done("daily", "kid", "2026-12-14"),
      done("daily", "kid", "2026-12-16"),
      done("weekly", "kid", "2026-12-14"),
      done("once", "kid", "once", "2026-12-15T15:00:00Z"),
      done("old once", "kid", "once", "2026-12-10T15:00:00Z"),
      done("anyone", "adult", "2026-12-15"),
      done("routine", "idle", "2026-12-15"),
    ],
  };
  assert.deepEqual(
    choresThisWeek(state, new Date("2026-12-17T02:00:00Z")).map((r) => [
      r.member.id,
      r.done,
      r.total,
    ]),
    [
      ["kid", 4, 9],
      ["adult", 1, 2],
    ],
  );
});
test("the Family Board shows household lists only, shopping first", () => {
  const list = (title, visibility = "household") => ({
      kind: "list",
      visibility,
      data: { title },
    }),
    titles = boardLists([
      list("Packing"),
      list("Presents", "private"),
      list("Weekly groceries"),
      { kind: "note", visibility: "household", data: { title: "Shopping" } },
    ]).map((r) => r.data.title);
  assert.deepEqual(titles, ["Weekly groceries", "Packing"]);
});
test("a due time reads in the same style as an event's start", () => {
  const state = {
      household: { settings: { timezone: "UTC" } },
      resources: [
        { id: "c", kind: "chore", data: { due: "19:00", repeat: "daily" } },
        {
          id: "e",
          kind: "event",
          data: { start: "2026-12-14T19:00:00Z", end: "2026-12-14T20:00:00Z" },
        },
      ],
      completions: [],
    },
    labels = todayEntries(state, new Date("2026-12-14T12:00:00Z")).map(
      (e) => e.label,
    );
  assert.equal(labels.length, 2);
  assert.equal(labels[0], labels[1]);
});

test("a person's chip shows what is for them, not what they added for others", () => {
  const item = (kind, data, owner_id = "jane") => ({ kind, owner_id, data });
  const chore = item("chore", { assignee: "jenny" });
  assert.equal(isFor(chore, "jane"), false);
  assert.equal(isFor(chore, "jenny"), true);
  const event = item("event", { participants: ["jenny", "john"] });
  assert.equal(isFor(event, "jane"), false);
  assert.equal(isFor(event, "john"), true);
  // For nobody in particular: anyone may do it or come along.
  assert.equal(isFor(item("chore", {}), "john"), true);
  assert.equal(isFor(item("event", { participants: [] }), "john"), true);
  // Lists and notes only have the person who wrote them.
  assert.equal(isFor(item("note", {}), "jane"), true);
  assert.equal(isFor(item("note", {}), "john"), false);
});

test("due times and days stay right when the clocks change", () => {
  const zone = "America/Toronto",
    at = (due, now) =>
      new Date(dueTime(due, new Date(now), zone)).toISOString();
  // Spring: 02:30 does not exist on 8 March 2026, so it moves on to 03:30.
  assert.equal(at("02:30", "2026-03-08T16:00:00Z"), "2026-03-08T07:30:00.000Z");
  assert.equal(at("08:00", "2026-03-07T16:00:00Z"), "2026-03-07T13:00:00.000Z");
  assert.equal(at("08:00", "2026-03-08T16:00:00Z"), "2026-03-08T12:00:00.000Z");
  // Autumn: 1 November 2026 has 25 hours, and 01:30 happens twice.
  assert.ok(
    ["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"].includes(
      at("01:30", "2026-11-01T17:00:00Z"),
    ),
  );
  assert.equal(at("08:00", "2026-11-01T17:00:00Z"), "2026-11-01T13:00:00.000Z");
  assert.equal(
    householdDate(new Date("2026-11-02T04:59:00Z"), zone),
    "2026-11-01",
  );
  assert.equal(
    householdDate(new Date("2026-11-02T05:00:00Z"), zone),
    "2026-11-02",
  );
});

test("a screen left on for days is right every quarter of an hour", () => {
  const zone = "America/Toronto",
    state = {
      household: { settings: { timezone: zone } },
      resources: [
        {
          id: "chore",
          kind: "chore",
          data: { due: "08:00", repeat: "daily", assignee: "kid" },
        },
        {
          id: "late",
          kind: "event",
          data: { start: "2026-11-01T03:30:00Z", end: "2026-11-01T06:15:00Z" },
        },
        {
          id: "all-day",
          kind: "event",
          data: {
            allDay: true,
            date: "2026-11-01",
            start: "2026-11-01T00:00:00Z",
            end: "2026-11-02T00:00:00Z",
          },
        },
      ],
      completions: [],
    },
    shown = { late: 0, "all-day": 0 },
    overdue = {},
    quarters = (from, to) => (Date.parse(to) - Date.parse(from)) / 900000,
    from = "2026-10-30T04:00:00Z",
    // Five household days, across the 25-hour one.
    steps = quarters(from, "2026-11-04T05:00:00Z");
  for (let i = 0; i < steps; i++) {
    const now = new Date(Date.parse(from) + i * 900000),
      date = householdDate(now, zone),
      entries = todayEntries(state, now);
    for (const id of Object.keys(shown))
      if (entries.some((e) => e.resource.id === id)) shown[id]++;
    if (!entries.find((e) => e.resource.id === "chore")?.overdue) continue;
    overdue[date] = (overdue[date] || 0) + 1;
    // Finished after four hours; it must come back the next day.
    if (overdue[date] === 16)
      state.completions.push({
        resource_id: "chore",
        member_id: "kid",
        period: date,
      });
  }
  assert.deepEqual(overdue, {
    "2026-10-30": 16,
    "2026-10-31": 16,
    "2026-11-01": 16,
    "2026-11-02": 16,
    "2026-11-03": 16,
  });
  // The all-day event fills all 25 hours. The late one shows from midnight on
  // its first day until it ends.
  assert.equal(shown["all-day"], 25 * 4);
  assert.equal(
    shown.late,
    quarters("2026-10-31T04:00:00Z", "2026-11-01T06:15:00Z"),
  );
});
