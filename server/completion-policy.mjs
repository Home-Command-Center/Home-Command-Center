import { fail } from "./errors.mjs";
export function calendarDate(now, timezone) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now),
      get = (k) => parts.find((p) => p.type === k).value;
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    fail(400, "Choose a valid household timezone.");
  }
}
export function completionDate(
  requested,
  role,
  timezone = "UTC",
  now = new Date(),
) {
  const today = calendarDate(now, timezone),
    date = requested || today;
  const timestamp =
    typeof date === "string" ? Date.parse(date + "T00:00:00Z") : NaN;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== date
  )
    fail(400, "Invalid completion date.");
  const age = (Date.parse(today + "T00:00:00Z") - timestamp) / 86400000;
  if (role === "child" && (age < 0 || age > 1))
    fail(
      403,
      "Children can complete tasks only for today or yesterday in the household timezone.",
    );
  if (role !== "child" && (age < 0 || age > 31))
    fail(400, "Adults can correct completions within the past 31 days.");
  return date;
}
const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
/** Selected weekdays, 1 for Monday to 7 for Sunday, in order and once each. */
export function validateDays(days) {
  if (!Array.isArray(days) || !days.length) fail(400, "Pick at least one day.");
  if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7))
    fail(400, "Choose valid days of the week.");
  return [...new Set(days)].sort((a, b) => a - b);
}
/** Refuses a date that is not on one of the selected weekdays. */
export function dayAllowed(days, date) {
  // The date is already the household's; UTC keeps clock changes out of it.
  const day = new Date(date + "T00:00:00Z").getUTCDay() || 7;
  if (!days.includes(day))
    fail(
      400,
      `This is not planned for ${DAYS[day - 1]}. Its days are: ${days
        .map((d) => DAYS[d - 1])
        .join(", ")}.`,
    );
}
