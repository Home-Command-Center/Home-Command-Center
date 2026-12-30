import { test } from "node:test";
import assert from "node:assert/strict";
import { completionPeriod, validateResource } from "./api.mjs";
import { completionDate } from "./completion-policy.mjs";
import {
  choresThisWeek,
  choresToday,
  daysText,
  householdDate,
  todayEntries,
} from "../src/today.ts";
import { starDay } from "../src/stars.ts";

const zone = "America/Toronto",
  item = (id, data = {}, kind = "chore") => ({
    id,
    kind,
    data: { title: id, repeat: "days", assignee: "kid", ...data },
  }),
  home = (resources, completions = []) => ({
    household: { settings: { timezone: zone } },
    members: [{ id: "kid" }],
    resources,
    completions,
  }),
  ids = (entries) => entries.map((e) => e.resource.id);

test("selected weekdays use the date itself and refuse every other day", () => {
  const days = [1, 3, 7];
  // Monday, Wednesday and Sunday of one week, then a month end and a new year.
  for (const date of [
    "2026-12-14",
    "2026-12-16",
    "2026-12-20",
    "2026-08-31",
    "2027-01-03",
  ])
    assert.equal(completionPeriod("days", date, days), date);
  for (const date of ["2026-12-15", "2026-12-19", "2026-09-01", "2027-01-01"])
    assert.throws(
      () => completionPeriod("days", date, days),
      (e) =>
        e.status === 400 && /Its days are: Monday, Wednesday/.test(e.message),
    );
  assert.throws(() => completionPeriod("days", "2026-02-31", days));
  // 29 February 2028 is a Tuesday.
  assert.equal(completionPeriod("days", "2028-02-29", [2]), "2028-02-29");
});

test("schedules are checked and tidied when saved", () => {
  const save = (data) =>
    validateResource("chore", { title: "Bins", stars: 1, ...data });
  assert.deepEqual(save({ repeat: "days", days: [5, 1, 5] }).days, [1, 5]);
  for (const days of [undefined, [], "1", [0], [8], [1.5], ["1"]])
    assert.throws(() => save({ repeat: "days", days }), /day/);
  for (const due of ["24:00", "8:00", "12:60", "2026-12-14T08:00:00Z"])
    assert.throws(() => save({ repeat: "days", days: [1], due }), /valid time/);
  assert.equal(save({ repeat: "days", days: [1], due: "08:00" }).due, "08:00");
  // The other schedules keep working as before, without stray days.
  for (const repeat of ["daily", "weekly", "once"]) {
    const saved = save({ repeat, days: [1], due: "2026-12-20T12:00:00Z" });
    assert.equal(saved.repeat, repeat);
    assert.equal("days" in saved, false);
    assert.equal(saved.due, "2026-12-20T12:00:00Z");
  }
  assert.equal(save({ repeat: "hourly" }).repeat, "daily");
});

test("an unselected day leaves an item out of every today list and count", () => {
  const tuesday = new Date("2026-12-15T17:00:00Z"),
    wednesday = new Date("2026-12-16T17:00:00Z"),
    state = home(
      [
        item("bins", { days: [1, 3] }),
        item("swim bag", { days: [3], steps: ["Pack"] }, "routine"),
        item("dishes", { repeat: "daily" }),
      ],
      // Done on a Tuesday, before the days were changed.
      [{ resource_id: "bins", member_id: "kid", period: "2026-12-15" }],
    );
  assert.deepEqual(ids(todayEntries(state, tuesday)), ["dishes"]);
  assert.deepEqual(ids(choresToday(state, tuesday)), ["dishes"]);
  assert.deepEqual(ids(todayEntries(state, wednesday)).sort(), [
    "bins",
    "dishes",
    "swim bag",
  ]);
  assert.equal(choresToday(state, wednesday).length, 2);
  assert.match(daysText(state.resources[0]), /^\S+, \S+$/);
  assert.equal(daysText(state.resources[2]), "");
});

test("a time orders the today list and never hides an item", () => {
  const state = home([
      item("any time", { days: [3] }),
      item("evening", { days: [3], due: "19:00" }),
      item("morning", { days: [3], due: "07:30" }),
    ]),
    at = (now) => todayEntries(state, new Date(now));
  // Wednesday 16 December: just after midnight, then just before the next one.
  for (const now of ["2026-12-16T05:01:00Z", "2026-12-17T04:59:00Z"])
    assert.deepEqual(ids(at(now)), ["morning", "evening", "any time"]);
  assert.deepEqual(
    at("2026-12-16T17:00:00Z").map((e) => e.overdue),
    [true, false, false],
  );
  assert.equal(at("2026-12-17T05:00:00Z").length, 0);
});

test("weekdays stay right on the days the clocks change", () => {
  const sunday = item("sunday", { days: [7] });
  for (const [first, last, date] of [
    ["2026-03-08T05:00:00Z", "2026-03-09T03:59:00Z", "2026-03-08"], // 23 hours
    ["2026-11-01T04:00:00Z", "2026-11-02T04:59:00Z", "2026-11-01"], // 25 hours
  ]) {
    const inside = [first, last].map((t) => new Date(t)),
      outside = [
        new Date(Date.parse(first) - 60000),
        new Date(Date.parse(last) + 60000),
      ];
    for (const now of inside) {
      assert.equal(householdDate(now, zone), date);
      assert.equal(todayEntries(home([sunday]), now).length, 1);
      const day = completionDate(null, "child", zone, now);
      assert.equal(completionPeriod("days", day, [7]), date);
    }
    for (const now of outside) {
      assert.equal(todayEntries(home([sunday]), now).length, 0);
      const day = completionDate(null, "child", zone, now);
      assert.throws(() => completionPeriod("days", day, [7]));
    }
  }
});

test("the week asks for the selected days only", () => {
  const done = (period) => ({ resource_id: "bins", member_id: "kid", period }),
    state = home(
      [item("bins", { days: [1, 3, 7] })],
      [done("2026-12-13"), done("2026-12-14"), done("2026-12-20")],
    ),
    count = (now) =>
      choresThisWeek(state, new Date(now)).map((r) => [r.done, r.total]);
  assert.deepEqual(count("2026-12-20T17:00:00Z"), [[2, 3]]);
  // Midnight after Sunday starts a new week.
  assert.deepEqual(count("2026-12-21T05:00:00Z"), [[0, 3]]);
});

test("after a schedule change, a date already finished stays finished", () => {
  // A weekly chore finished on Wednesday, then changed to certain days.
  const state = home(
      [item("bins", { days: [3, 4] })],
      [
        {
          resource_id: "bins",
          member_id: "kid",
          period: "2026-12-14",
          local_date: "2026-12-16",
        },
      ],
    ),
    wednesday = new Date("2026-12-16T17:00:00Z");
  assert.equal(todayEntries(state, wednesday).length, 0);
  assert.deepEqual(
    choresToday(state, wednesday).map((c) => c.done),
    [true],
  );
  assert.equal(todayEntries(state, new Date("2026-12-17T17:00:00Z")).length, 1);
});

test("a star for a selected day shows that day", () => {
  const star = {
    period: "2026-12-16",
    created_at: "2026-12-17T13:00:00Z",
    repeat: "days",
  };
  assert.equal(new Date(starDay(star)).getDate(), 16);
  assert.equal(starDay({ ...star, period: "once" }), star.created_at);
});
