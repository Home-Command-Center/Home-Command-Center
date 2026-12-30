import test from "node:test";
import assert from "node:assert/strict";
import { validateResource } from "./api.mjs";
import { eventPayload } from "./calendars.mjs";
import { davEvent, parseDavObjects } from "./caldav.mjs";
import { allDayFields, formDays } from "../src/allDay.ts";
import { eventSpan, dayBlocks, eventsOn } from "../src/calendar.ts";
import { todayEntries } from "../src/today.ts";

const zone = "America/Toronto",
  resource = (data) => ({
    id: "3c6abff0-6f85-44c5-8ad7-94ec7588a961",
    kind: "event",
    version: 1,
    data: { title: "Camp", ...data },
  }),
  camp = resource(allDayFields("2026-12-29", "2026-12-31"));

test("an all-day event covers its days in any time zone, above the hours", () => {
  for (const z of [zone, "Pacific/Auckland", "UTC"])
    assert.deepEqual(eventSpan(camp, z), {
      first: "2026-12-29",
      last: "2026-12-31",
    });
  assert.equal(eventsOn([camp], "2026-12-30", zone).length, 1);
  assert.equal(dayBlocks([camp], "2026-12-30", zone).length, 0);
  assert.deepEqual(formDays(camp.data), {
    first: "2026-12-29",
    last: "2026-12-31",
  });
});

test("Today lists an all-day event on each of its days", () => {
  const on = (now) =>
    todayEntries(
      {
        household: { settings: { timezone: zone } },
        resources: [camp],
        completions: [],
      },
      new Date(now),
    ).length;
  assert.deepEqual(
    [
      "2026-12-28T17:00:00Z",
      "2026-12-29T17:00:00Z",
      "2026-12-31T17:00:00Z",
      "2027-01-01T17:00:00Z",
    ].map(on),
    [0, 1, 1, 0],
  );
});

test("a midnight-to-midnight event becomes one day when all day is switched on", () => {
  const start = new Date(2026, 11, 26),
    end = new Date(2026, 11, 27);
  assert.deepEqual(
    formDays({
      title: "x",
      start: start.toISOString(),
      end: end.toISOString(),
    }),
    { first: "2026-12-26", last: "2026-12-26" },
  );
});

test("the server saves whole days, and no stray date on a timed event", () => {
  const save = (data) => validateResource("event", { title: "x", ...data });
  const one = save({ allDay: true, date: "2026-12-26" });
  assert.equal(one.start, "2026-12-26T00:00:00.000Z");
  assert.equal(one.end, "2026-12-27T00:00:00.000Z");
  assert.equal(save(camp.data).end, camp.data.end);
  for (const bad of [
    { date: "2026-02-31" },
    { date: "" },
    { date: "2026-12-26", end: "2026-12-25T00:00:00.000Z" },
    { date: "2026-12-26", end: "soon" },
  ])
    assert.throws(() => save({ allDay: true, ...bad }), { status: 400 });
  const timed = save({
    allDay: false,
    date: "2026-12-23",
    start: "2026-12-26T15:00:00Z",
  });
  assert.equal("date" in timed || "allDay" in timed, false);
});

test("connected calendars receive an all-day event as all day", () => {
  const google = eventPayload("google", camp);
  assert.deepEqual(google.start, { date: "2026-12-29" });
  assert.deepEqual(google.end, { date: "2027-01-01" });
  // Changing the kind of an existing event must clear the other form.
  assert.deepEqual(eventPayload("google", camp, [], true).start, {
    date: "2026-12-29",
    dateTime: null,
  });
  const timed = resource({ start: "2026-12-26T15:00:00Z" });
  assert.equal(eventPayload("google", timed, [], true).start.date, null);
  const microsoft = eventPayload("microsoft", camp);
  assert.equal(microsoft.isAllDay, true);
  assert.equal(microsoft.start.dateTime, "2026-12-29T00:00:00.000");
  assert.equal(microsoft.end.dateTime, "2027-01-01T00:00:00.000");
  assert.equal(eventPayload("microsoft", timed).isAllDay, false);
  const ics = davEvent(camp);
  assert.match(ics, /DTSTART;VALUE=DATE:20261229/);
  assert.match(ics, /DTEND;VALUE=DATE:20270101/);
  const [parsed] = parseDavObjects([{ url: "x", data: ics }]);
  assert.equal(parsed.allDay, true);
  assert.equal(parsed.date, "2026-12-29");
});
