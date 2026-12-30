import { fail } from "./errors.mjs";

// Days are "YYYY-MM-DD" household dates. Counting them in UTC keeps clock
// changes out of the arithmetic.
const parse = (day) => new Date(day + "T00:00:00Z"),
  format = (date) => date.toISOString().slice(0, 10);
export function addDays(day, count) {
  const date = parse(day);
  date.setUTCDate(date.getUTCDate() + count);
  return format(date);
}
/** Monday is 1 and Sunday is 7. */
const weekday = (day) => ((parse(day).getUTCDay() + 6) % 7) + 1;
export const weekStart = (day) => addDays(day, 1 - weekday(day));
function range(first, last) {
  const days = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The days on a board: one week, or a month filled up to whole weeks. */
export function boardDays(view, day) {
  if (!["week", "month"].includes(view))
    fail(400, "Choose the week or month board.");
  if (
    typeof day !== "string" ||
    !/^20\d{2}-\d{2}-\d{2}$/.test(day) ||
    Number.isNaN(parse(day).getTime()) ||
    format(parse(day)) !== day
  )
    fail(400, "Choose a valid date.");
  let last = day;
  if (view === "month") {
    const end = parse(day.slice(0, 8) + "01");
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    last = format(end);
    day = day.slice(0, 8) + "01";
  }
  return range(weekStart(day), addDays(weekStart(last), 6));
}

export function validateSchedule(input) {
  if (input?.type === "daily") return { type: "daily" };
  if (input?.type === "days") {
    const days = Array.isArray(input.days)
      ? [...new Set(input.days)].sort((a, b) => a - b)
      : [];
    if (
      !days.length ||
      days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)
    )
      fail(400, "Choose at least one day of the week.");
    return days.length === 7 ? { type: "daily" } : { type: "days", days };
  }
  if (input?.type === "times") {
    if (!Number.isInteger(input.times) || input.times < 1 || input.times > 6)
      fail(400, "Choose between 1 and 6 times a week.");
    return { type: "times", times: input.times };
  }
  fail(400, "Choose how often to do this habit.");
}

/* A habit's history, as the functions below read it:
   { startedOn, schedules: [{ from, schedule }] oldest first,
     pauses: [{ from, until }], records: { day: "done" | "skipped" } } */

function scheduleOn(habit, day) {
  const { schedules } = habit;
  return (schedules.findLast((s) => s.from <= day) || schedules[0]).schedule;
}
const paused = (habit, day) =>
  habit.pauses.some((p) => p.from <= day && (!p.until || day < p.until));
const planned = (schedule, day) =>
  schedule.type !== "days" || schedule.days.includes(weekday(day));

/** What one day looks like. A check-in always wins, so a later pause or
 *  schedule never hides something that was done. */
export function dayState(habit, day, today) {
  if (habit.records[day]) return habit.records[day];
  if (day < habit.startedOn) return "before";
  if (paused(habit, day)) return "paused";
  const schedule = scheduleOn(habit, day);
  if (!planned(schedule, day)) return "rest";
  if (day > today) return "upcoming";
  if (day === today) return "open";
  // With a number of times a week, only the whole week can be missed.
  return schedule.type === "times" ? "free" : "missed";
}

/** Why this day cannot be checked in, or "" when it can. */
export function checkProblem(habit, day, today) {
  if (day !== today && day !== addDays(today, -1))
    return "You can check in for today and yesterday only.";
  if (habit.records[day]) return "";
  if (day < habit.startedOn) return "This habit had not started that day.";
  if (paused(habit, day)) return "This habit was paused that day.";
  if (!planned(scheduleOn(habit, day), day))
    return "This habit is not planned for that day.";
  return "";
}

/** One week of a "times a week" habit, or null when it was not one then. */
export function weekResult(habit, monday, today) {
  const days = range(monday, addDays(monday, 6)).filter(
    (day) => day >= habit.startedOn && scheduleOn(habit, day).type === "times",
  );
  if (!days.length) return null;
  const last = days.at(-1),
    goal = scheduleOn(habit, last).times,
    done = days.filter((day) => habit.records[day] === "done").length,
    // Days that could have counted: not skipped, and not paused.
    usable = days.filter(
      (day) =>
        habit.records[day] === "done" ||
        (!habit.records[day] && !paused(habit, day)),
    ).length;
  let state = "open";
  if (done >= goal) state = "met";
  // A start, pause or skipped days left too little room: nobody's fault.
  else if (last < today) state = usable < goal ? "short" : "missed";
  return { from: monday, done, goal, state };
}

/** The current and longest streak, counted in days, or in weeks for a habit
 *  with a number of times a week. Going from one to the other starts again. */
export function streaks(habit, today) {
  const { schedules } = habit,
    weekly = schedules.at(-1).schedule.type === "times",
    other = schedules.findLastIndex(
      (s) => (s.schedule.type === "times") !== weekly,
    ),
    since = other < 0 ? habit.startedOn : schedules[other + 1].from;
  let current = 0,
    best = 0;
  const count = (state) => {
    if (["done", "met"].includes(state)) best = Math.max(best, ++current);
    else if (state === "missed") current = 0;
    // Skipped, paused, unplanned and unfinished days change nothing.
  };
  if (weekly)
    for (let day = weekStart(since); day <= today; day = addDays(day, 7))
      count(weekResult(habit, day, today)?.state);
  else
    for (let day = since; day <= today; day = addDays(day, 1))
      count(dayState(habit, day, today));
  return { unit: weekly ? "week" : "day", current, best };
}

/** What a board shows for one habit. */
export function board(habit, days, today) {
  return {
    streak: streaks(habit, today),
    days: days.map((day) => ({ day, state: dayState(habit, day, today) })),
    weeks: days
      .filter((day) => weekday(day) === 1)
      .map((monday) => weekResult(habit, monday, today))
      .filter(Boolean),
  };
}
