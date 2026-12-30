import type { ResourceData } from "./types";
import { addDays } from "./calendar.ts";

const localDate = (value: string | number) =>
  new Date(value).toLocaleDateString("en-CA");

/** First and last day the form shows for an event. A timed one gives the days
 *  it touches; ending at midnight belongs to the evening before. */
export function formDays(data: ResourceData) {
  const from = Date.parse(data.start || ""),
    until = Date.parse(data.end || "");
  let first = localDate(Date.now()),
    last = "";
  if (data.allDay && data.date) {
    first = data.date;
    if (Number.isFinite(until)) last = addDays(data.end!.slice(0, 10), -1);
  } else if (Number.isFinite(from)) {
    first = localDate(from);
    if (until > from) last = localDate(until - 1);
  }
  return { first, last: last > first ? last : first };
}
/** An all-day event is saved by date, so no time zone can move it. It ends on
 *  the day after its last, as in connected calendars. */
export const allDayFields = (first: string, last: string) => ({
  allDay: true,
  date: first,
  start: first + "T00:00:00.000Z",
  end: addDays(last > first ? last : first, 1) + "T00:00:00.000Z",
});
