import test from "node:test";
import assert from "node:assert/strict";
import {
  dayBlocks,
  daysIn,
  eventsOn,
  hourRange,
  movePeriod,
  periodLabel,
} from "../src/calendar.ts";
import { dinnersOn } from "../src/meals.ts";

test("views show one day, a Monday week, or whole weeks around a month", () => {
  assert.deepEqual(daysIn("day", "2026-12-16"), ["2026-12-16"]);
  const week = daysIn("week", "2026-12-20"); // a Sunday
  assert.deepEqual([week[0], week.at(-1)], ["2026-12-14", "2026-12-20"]);
  const month = daysIn("month", "2026-02-10");
  assert.deepEqual([month[0], month.at(-1)], ["2026-01-26", "2026-03-01"]);
  assert.equal(month.length % 7, 0);
});

test("moving by a period crosses years, clock changes and short months", () => {
  assert.equal(movePeriod("day", "2026-12-31", 1), "2027-01-01");
  assert.equal(movePeriod("week", "2026-03-09", -1), "2026-03-02");
  assert.equal(movePeriod("month", "2026-01-31", 1), "2026-02-01");
  assert.equal(movePeriod("month", "2026-01-31", -1), "2025-12-01");
  assert.match(
    periodLabel("week", "2026-12-16", "en-GB"),
    /^14\s*–\s*20 December$/,
  );
  assert.equal(periodLabel("month", "2026-12-16", "en-GB"), "December 2026");
});

test("events appear on every household day they cover", () => {
  const event = (id, data, kind = "event") => ({
      id,
      kind,
      data: { title: id, ...data },
    }),
    resources = [
      // 9pm in Toronto, already tomorrow in UTC.
      event("late", { start: "2026-12-16T02:00:00Z" }),
      event("overnight", {
        start: "2026-12-16T03:00:00Z",
        end: "2026-12-16T15:00:00Z",
      }),
      event("until midnight", {
        start: "2026-12-16T01:00:00Z",
        end: "2026-12-16T05:00:00Z",
      }),
      // A connected calendar ends an all-day event on the following day.
      event("trip", {
        allDay: true,
        date: "2026-12-15",
        start: "2026-12-15T00:00:00Z",
        end: "2026-12-17T00:00:00Z",
      }),
      event("local all day", { allDay: true, start: "2026-12-16T05:00:00Z" }),
      event("reminder", { start: "2026-12-16T14:00:00Z" }, "reminder"),
      event("not an event", { start: "2026-12-16T14:00:00Z" }, "meal"),
      event("no date", {}),
    ],
    on = (date) =>
      eventsOn(resources, date, "America/Toronto").map((r) => r.id);
  assert.deepEqual(on("2026-12-15"), [
    "trip",
    "until midnight",
    "late",
    "overnight",
  ]);
  assert.deepEqual(on("2026-12-16"), [
    "trip",
    "local all day",
    "overnight",
    "reminder",
  ]);
  assert.deepEqual(on("2026-12-17"), []);
});

test("tonight shows dinners only; meals saved before meal slots count as dinner", () => {
  const meal = (title, data) => ({
    kind: "meal",
    data: { title, date: "2026-12-16", ...data },
  });
  assert.deepEqual(
    dinnersOn(
      [
        meal("Toast", { slot: "breakfast" }),
        meal("Soup", { slot: "lunch" }),
        meal("Curry", { slot: "dinner" }),
        meal("Dal", {}),
        meal("Pizza", { date: "2026-12-17" }),
      ],
      "2026-12-16",
    ).map((r) => r.data.title),
    ["Curry", "Dal"],
  );
});

const timed = (id, start, end) => ({
    id,
    kind: "event",
    data: { title: id, start, end },
  }),
  places = (blocks) =>
    Object.fromEntries(
      blocks.map((b) => [b.resource.id, `${b.lane + 1}/${b.lanes}`]),
    ),
  at = (time) => `2026-12-14T${time}:00Z`;

test("overlapping events sit side by side and separate ones use the full width", () => {
  const blocks = dayBlocks(
    [
      timed("a", at("09:00"), at("11:00")),
      timed("b", at("10:00"), at("12:00")),
      timed("c", at("11:00"), at("13:00")), // reuses a's lane, still beside b
      timed("d", at("14:00"), at("15:00")),
      timed("e", at("15:00"), at("16:00")), // touching is not overlapping
      { id: "f", kind: "event", data: { allDay: true, date: "2026-12-14" } },
    ],
    "2026-12-14",
    "UTC",
  );
  assert.deepEqual(places(blocks), {
    a: "1/2",
    b: "2/2",
    c: "1/2",
    d: "1/1",
    e: "1/1",
  });
});

test("short events count as long as they are drawn", () => {
  const blocks = dayBlocks(
    [
      timed("call", at("09:00"), at("09:05")),
      timed("reminder", at("09:20")),
      timed("later", at("10:30"), at("11:00")),
    ],
    "2026-12-14",
    "UTC",
  );
  assert.deepEqual(places(blocks), {
    call: "1/2",
    reminder: "2/2",
    later: "1/1",
  });
});

test("an event knows how far it can be drawn before the next one", () => {
  const blocks = dayBlocks(
    [
      timed("a", at("16:00"), at("17:30")),
      timed("b", at("16:30"), at("17:15")),
      timed("c", at("17:40"), at("18:00")), // full width, below both
      timed("d", at("22:00"), at("22:30")),
    ],
    "2026-12-14",
    "UTC",
  );
  assert.deepEqual(
    Object.fromEntries(blocks.map((b) => [b.resource.id, b.room])),
    { a: 100, b: 70, c: 260, d: 120 },
  );
});

test("a night shift is cut at midnight and does not stretch the grid", () => {
  const shift = timed("shift", at("21:00"), "2026-12-15T06:00:00Z"),
    [evening] = dayBlocks([shift], "2026-12-14", "UTC"),
    [morning] = dayBlocks([shift], "2026-12-15", "UTC");
  assert.deepEqual([evening.start, evening.end], [21 * 60, 24 * 60]);
  assert.deepEqual([morning.start, morning.end], [0, 6 * 60]);
  assert.deepEqual(hourRange([evening]), { from: 7, to: 22 });
  assert.deepEqual(hourRange([morning]), { from: 5, to: 22 });
});

test("events use the household clock on daylight-saving days", () => {
  // Toronto moves its clocks on 8 March and 1 November 2026.
  const [spring] = dayBlocks(
      [timed("s", "2026-03-08T13:00:00Z", "2026-03-08T14:00:00Z")],
      "2026-03-08",
      "America/Toronto",
    ),
    [autumn] = dayBlocks(
      [timed("a", "2026-11-01T14:00:00Z", "2026-11-01T15:00:00Z")],
      "2026-11-01",
      "America/Toronto",
    );
  assert.deepEqual([spring.start, spring.end], [9 * 60, 10 * 60]);
  assert.deepEqual([autumn.start, autumn.end], [9 * 60, 10 * 60]);
});

test("the hour grid runs from 7 to 22 and widens for early and late events", () => {
  const range = (...events) =>
    hourRange(dayBlocks(events, "2026-12-14", "UTC"));
  assert.deepEqual(range(), { from: 7, to: 22 });
  assert.deepEqual(range(timed("run", at("05:30"), at("06:15"))), {
    from: 5,
    to: 22,
  });
  assert.deepEqual(range(timed("film", at("21:30"), at("23:10"))), {
    from: 7,
    to: 24,
  });
  assert.deepEqual(range(timed("alarm", at("23:50"))), { from: 7, to: 24 });
});
