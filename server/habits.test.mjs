import test from "node:test";
import assert from "node:assert/strict";
import { calendarDate } from "./completion-policy.mjs";
import {
  addDays,
  board,
  boardDays,
  checkProblem,
  dayState,
  streaks,
  validateSchedule,
  weekResult,
} from "./habit-rules.mjs";

const DAILY = { type: "daily" },
  on = (...days) => ({ type: "days", days }),
  times = (n) => ({ type: "times", times: n }),
  /** Monday 2 March 2026 unless another start is given. */
  habit = ({ start = "2026-03-02", schedule = DAILY, ...rest } = {}) => ({
    startedOn: start,
    schedules: [{ from: start, schedule }],
    pauses: [],
    records: {},
    ...rest,
  }),
  record = (state, ...days) => Object.fromEntries(days.map((d) => [d, state])),
  done = (...days) => record("done", ...days),
  states = (h, first, count, today) =>
    Array.from({ length: count }, (_, i) =>
      dayState(h, addDays(first, i), today),
    ),
  streak = (h, today) => {
    const { current, best } = streaks(h, today);
    return [current, best];
  };

test("schedules are checked and tidied", () => {
  assert.deepEqual(validateSchedule({ type: "daily", extra: 1 }), DAILY);
  assert.deepEqual(
    validateSchedule({ type: "days", days: [5, 1, 1] }),
    on(1, 5),
  );
  assert.deepEqual(
    validateSchedule({ type: "days", days: [1, 2, 3, 4, 5, 6, 7] }),
    DAILY,
  );
  assert.deepEqual(validateSchedule({ type: "times", times: 6 }), times(6));
  for (const bad of [
    undefined,
    {},
    { type: "monthly" },
    { type: "days" },
    { type: "days", days: [] },
    { type: "days", days: [0] },
    { type: "days", days: [8] },
    { type: "days", days: ["1"] },
    { type: "times", times: 0 },
    { type: "times", times: 7 },
    { type: "times", times: 1.5 },
    { type: "times", times: "3" },
  ])
    assert.throws(
      () => validateSchedule(bad),
      { status: 400 },
      JSON.stringify(bad),
    );
});

test("boards hold whole weeks, Monday to Sunday", () => {
  const edges = (view, day) => {
    const days = boardDays(view, day);
    assert.equal(new Set(days).size, days.length);
    return [days[0], days.at(-1), days.length];
  };
  // A Sunday belongs to the week that started six days earlier.
  assert.deepEqual(edges("week", "2026-03-01"), [
    "2026-02-23",
    "2026-03-01",
    7,
  ]);
  assert.deepEqual(edges("week", "2026-12-31"), [
    "2026-12-28",
    "2027-01-03",
    7,
  ]);
  // Exactly four weeks, six weeks, and a leap day.
  assert.deepEqual(edges("month", "2027-02-14"), [
    "2027-02-01",
    "2027-02-28",
    28,
  ]);
  assert.deepEqual(edges("month", "2026-08-31"), [
    "2026-07-27",
    "2026-09-06",
    42,
  ]);
  assert.ok(boardDays("month", "2028-02-01").includes("2028-02-29"));
  for (const bad of ["2026-02-30", "2026-13-01", "1999-01-01", "today", "", 7])
    assert.throws(() => boardDays("week", bad), { status: 400 });
  assert.throws(() => boardDays("year", "2026-03-01"), { status: 400 });
});

test("clock changes and the household timezone do not move or repeat days", () => {
  // Clocks change on 8 March in Toronto and on 29 March in Berlin.
  for (const day of ["2026-03-08", "2026-03-29", "2026-10-25", "2026-11-01"]) {
    assert.equal(boardDays("week", day).at(-1), day);
    const start = addDays(day, -3),
      h = habit({
        start,
        records: done(...[0, 1, 2, 3, 4].map((n) => addDays(start, n))),
      });
    assert.deepEqual(streak(h, addDays(day, 1)), [5, 5], day);
  }
  const late = new Date("2026-03-09T03:30:00Z");
  assert.equal(calendarDate(late, "America/Toronto"), "2026-03-08");
  assert.equal(calendarDate(late, "Europe/Berlin"), "2026-03-09");
});

test("each day is done, skipped, missed, not planned or still open", () => {
  const h = habit({
    schedule: on(1, 2, 3, 5),
    records: { ...done("2026-03-02"), ...record("skipped", "2026-03-03") },
  });
  assert.deepEqual(states(h, "2026-03-01", 8, "2026-03-06"), [
    "before",
    "done",
    "skipped",
    "missed",
    "rest",
    "open",
    "rest",
    "rest",
  ]);
  assert.equal(dayState(h, "2026-03-09", "2026-03-06"), "upcoming");
});

test("a streak counts done days and ends only at a missed one", () => {
  const days = ["2026-03-02", "2026-03-03", "2026-03-04"];
  assert.deepEqual(streak(habit(), "2026-03-02"), [0, 0]);
  // Today is not missed until it is over.
  assert.deepEqual(
    streak(habit({ records: done(...days) }), "2026-03-05"),
    [3, 3],
  );
  assert.deepEqual(
    streak(habit({ records: done(...days) }), "2026-03-06"),
    [0, 3],
  );
  // A skipped day neither breaks nor adds.
  assert.deepEqual(
    streak(
      habit({
        records: {
          ...done(...days, "2026-03-06"),
          ...record("skipped", "2026-03-05"),
        },
      }),
      "2026-03-06",
    ),
    [4, 4],
  );
  // Friday to Monday, with nothing planned at the weekend.
  assert.deepEqual(
    streak(
      habit({
        start: "2026-03-06",
        schedule: on(1, 2, 3, 4, 5),
        records: done("2026-03-06", "2026-03-09"),
      }),
      "2026-03-09",
    ),
    [2, 2],
  );
});

test("paused days are neither missed nor part of the streak", () => {
  const h = habit({
    records: done("2026-03-02", "2026-03-03", "2026-03-10"),
    pauses: [{ from: "2026-03-04", until: "2026-03-10" }],
  });
  assert.deepEqual(states(h, "2026-03-03", 3, "2026-03-10"), [
    "done",
    "paused",
    "paused",
  ]);
  assert.deepEqual(streak(h, "2026-03-10"), [3, 3]);
  // The day it resumes counts again.
  assert.deepEqual(
    streak({ ...h, records: done("2026-03-02") }, "2026-03-11"),
    [0, 1],
  );
  const open = habit({
    records: done("2026-03-02"),
    pauses: [{ from: "2026-03-02", until: null }],
  });
  assert.equal(dayState(open, "2026-03-02", "2026-03-20"), "done");
  assert.equal(dayState(open, "2026-04-20", "2026-03-20"), "paused");
  assert.deepEqual(streak(open, "2026-03-20"), [1, 1]);
});

test("a new schedule leaves earlier days as they were", () => {
  const before = habit({ records: done("2026-03-02", "2026-03-04") }),
    after = {
      ...before,
      schedules: [...before.schedules, { from: "2026-03-05", schedule: on(1) }],
    };
  assert.deepEqual(
    states(after, "2026-03-02", 3, "2026-03-06"),
    states(before, "2026-03-02", 3, "2026-03-06"),
  );
  assert.equal(dayState(after, "2026-03-05", "2026-03-06"), "rest");
  // Still counted in days, so the streak goes on.
  assert.deepEqual(streak(after, "2026-03-09"), [1, 1]);
  // From days to weeks it starts again.
  const weekly = {
    ...before,
    schedules: [
      ...before.schedules,
      { from: "2026-03-05", schedule: times(1) },
    ],
  };
  assert.deepEqual(streaks(weekly, "2026-03-09"), {
    unit: "week",
    current: 0,
    best: 0,
  });
  assert.equal(dayState(weekly, "2026-03-03", "2026-03-09"), "missed");
});

test("times a week: the streak counts weeks that reached their goal", () => {
  const h = habit({
    schedule: times(2),
    records: done("2026-03-02", "2026-03-08", "2026-03-10", "2026-03-11"),
  });
  assert.equal(dayState(h, "2026-03-03", "2026-03-12"), "free");
  assert.deepEqual(weekResult(h, "2026-03-02", "2026-03-12"), {
    from: "2026-03-02",
    done: 2,
    goal: 2,
    state: "met",
  });
  // The current week counts as soon as it is reached.
  assert.deepEqual(streaks(h, "2026-03-12"), {
    unit: "week",
    current: 2,
    best: 2,
  });
  // The next week is open until its Sunday is over.
  assert.equal(weekResult(h, "2026-03-16", "2026-03-22").state, "open");
  assert.deepEqual(streak(h, "2026-03-22"), [2, 2]);
  assert.equal(weekResult(h, "2026-03-16", "2026-03-23").state, "missed");
  assert.deepEqual(streak(h, "2026-03-23"), [0, 2]);
  assert.equal(weekResult(h, "2026-02-23", "2026-03-12"), null);
});

test("a week cut short never breaks a streak", () => {
  const met = done("2026-03-02", "2026-03-03", "2026-03-04"),
    h = (rest) => habit({ schedule: times(3), records: met, ...rest }),
    state = (x) => weekResult(x, "2026-03-09", "2026-03-16").state;
  // Paused from Wednesday: two days were not enough for three times.
  const paused = h({ pauses: [{ from: "2026-03-11", until: "2026-03-16" }] });
  assert.equal(state(paused), "short");
  assert.deepEqual(streak(paused, "2026-03-16"), [1, 1]);
  // Paused from Thursday: three days were.
  assert.equal(
    state(h({ pauses: [{ from: "2026-03-12", until: "2026-03-16" }] })),
    "missed",
  );
  const skipped = (count) =>
    h({
      records: {
        ...met,
        ...record(
          "skipped",
          ...Array.from({ length: count }, (_, i) => addDays("2026-03-09", i)),
        ),
      },
    });
  assert.equal(state(skipped(4)), "missed");
  assert.equal(state(skipped(5)), "short");
  // Started on a Saturday.
  assert.equal(
    state(habit({ start: "2026-03-14", schedule: times(3) })),
    "short",
  );
});

test("a week uses the goal it ended with, and past weeks keep theirs", () => {
  const h = habit({
    schedule: times(2),
    records: done("2026-03-02", "2026-03-03", "2026-03-09", "2026-03-10"),
  });
  h.schedules.push({ from: "2026-03-11", schedule: times(4) });
  assert.equal(weekResult(h, "2026-03-02", "2026-03-11").goal, 2);
  assert.equal(weekResult(h, "2026-03-02", "2026-03-11").state, "met");
  assert.equal(weekResult(h, "2026-03-09", "2026-03-11").goal, 4);
  assert.deepEqual(streak(h, "2026-03-11"), [1, 1]);
});

test("a month board joins its weeks across the edges", () => {
  const h = habit({
      start: "2026-02-23",
      schedule: times(2),
      records: done("2026-02-28", "2026-03-01", "2026-03-31", "2026-04-01"),
    }),
    march = board(h, boardDays("month", "2026-03-15"), "2026-04-02");
  assert.equal(march.days.length, 42);
  assert.deepEqual(
    march.weeks.map((w) => [w.from, w.done, w.state]),
    [
      ["2026-02-23", 2, "met"],
      ["2026-03-02", 0, "missed"],
      ["2026-03-09", 0, "missed"],
      ["2026-03-16", 0, "missed"],
      ["2026-03-23", 0, "missed"],
      ["2026-03-30", 2, "met"],
    ],
  );
  assert.deepEqual(march.streak, { unit: "week", current: 1, best: 1 });
});

test("check-ins are for planned days, today and yesterday", () => {
  const h = habit({
      schedule: on(1, 2, 4),
      pauses: [{ from: "2026-03-09", until: "2026-03-10" }],
    }),
    ok = (day, today, x = h) => !checkProblem(x, day, today);
  assert.ok(ok("2026-03-02", "2026-03-02"));
  assert.ok(ok("2026-03-02", "2026-03-03"));
  assert.ok(!ok("2026-03-02", "2026-03-04"));
  assert.ok(!ok("2026-03-05", "2026-03-04"));
  assert.ok(!ok("2026-03-04", "2026-03-04"));
  assert.ok(!ok("2026-03-01", "2026-03-02"));
  assert.ok(!ok("2026-03-09", "2026-03-10"));
  assert.ok(!ok(undefined, "2026-03-10"));
  // What was checked in can still be undone after the plan changed.
  assert.ok(
    ok("2026-03-04", "2026-03-04", { ...h, records: done("2026-03-04") }),
  );
});
