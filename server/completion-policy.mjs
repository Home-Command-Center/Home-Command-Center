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
