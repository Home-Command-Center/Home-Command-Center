import type { Resource } from "./types";
import { householdDate } from "./today.ts";

export const VIEWS = ["day", "week", "month"] as const;
export type View = (typeof VIEWS)[number];

// Dates are "YYYY-MM-DD" household dates; UTC keeps the arithmetic free of
// daylight-saving jumps.
const parse = (date: string) => new Date(date + "T00:00:00Z"),
  format = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(date: string, days: number) {
  const d = parse(date);
  d.setUTCDate(d.getUTCDate() + days);
  return format(d);
}
/** 1 for Monday to 7 for Sunday. */
export const weekday = (date: string) => parse(date).getUTCDay() || 7;
/** Monday of the week that holds this date. */
export const weekStart = (date: string) =>
  addDays(date, -((parse(date).getUTCDay() + 6) % 7));

/** The days a view shows. A month fills whole weeks, Monday to Sunday. */
export function daysIn(view: View, date: string) {
  if (view === "day") return [date];
  let first = weekStart(date),
    last = addDays(first, 6);
  if (view === "month") {
    const start = date.slice(0, 8) + "01",
      end = parse(start);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    first = weekStart(start);
    last = addDays(weekStart(format(end)), 6);
  }
  const days = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  return days;
}
export function movePeriod(view: View, date: string, by: 1 | -1) {
  if (view !== "month") return addDays(date, by * (view === "week" ? 7 : 1));
  // The 1st, so that moving on from the 31st never skips a short month.
  const d = parse(date.slice(0, 8) + "01");
  d.setUTCMonth(d.getUTCMonth() + by);
  return format(d);
}
export function periodLabel(view: View, date: string, locale?: string) {
  const days = daysIn(view, date),
    text = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
  if (view === "day")
    return text({ weekday: "long", day: "numeric", month: "long" }).format(
      parse(date),
    );
  if (view === "month")
    return text({ month: "long", year: "numeric" }).format(parse(date));
  return rangeLabel(days, locale);
}
/** "14 – 20 December" for a run of days. */
export const rangeLabel = (days: string[], locale?: string) =>
  new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
  }).formatRange(parse(days[0]), parse(days[days.length - 1]));

/** First and last household date an event or reminder covers. */
export function eventSpan(r: Resource, zone: string) {
  const { allDay, date, start = "", end = "" } = r.data,
    from = Date.parse(start),
    until = Date.parse(end);
  let first = "",
    last = "";
  if (allDay) {
    first =
      date ||
      (Number.isFinite(from) ? householdDate(new Date(from), zone) : "");
    // Connected calendars end an all-day event on the day after its last.
    if (first && date && Number.isFinite(until))
      last = addDays(end.slice(0, 10), -1);
  } else if (Number.isFinite(from)) {
    first = householdDate(new Date(from), zone);
    // Ending at midnight belongs to the evening before.
    if (until > from) last = householdDate(new Date(until - 1), zone);
  }
  return first ? { first, last: last > first ? last : first } : null;
}
export function eventsOn(resources: Resource[], date: string, zone: string) {
  return resources
    .filter((r) => {
      if (!["event", "reminder"].includes(r.kind)) return false;
      const span = eventSpan(r, zone);
      return !!span && span.first <= date && date <= span.last;
    })
    .sort(
      (a, b) =>
        Number(!!b.data.allDay) - Number(!!a.data.allDay) ||
        Date.parse(a.data.start || "") - Date.parse(b.data.start || "") ||
        a.data.title.localeCompare(b.data.title),
    );
}

export type DayBlock = {
  resource: Resource;
  /** Minutes after midnight on the household's clock, cut to this day. */
  start: number;
  end: number;
  /** Position among events that overlap: lane 0 of 2 is the left half. */
  lane: number;
  lanes: number;
  /** Minutes until the next event in the same place, or the end of the day. */
  room: number;
};
const DAY = 24 * 60,
  // Shorter events are drawn this long, so their title can be read.
  SHORTEST = 50;
/** Minutes after midnight on the household's clock. */
export function minuteOfDay(date: Date, zone: string) {
  const parts = new Intl.DateTimeFormat("en", {
      timeZone: zone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date),
    get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return get("hour") * 60 + get("minute");
}
/** Timed events of one day, with overlapping ones placed side by side. */
export function dayBlocks(resources: Resource[], date: string, zone: string) {
  const blocks: DayBlock[] = eventsOn(resources, date, zone)
    .filter((r) => !r.data.allDay)
    .map((r) => {
      const { first, last } = eventSpan(r, zone)!,
        start = first < date ? 0 : minuteOfDay(new Date(r.data.start!), zone),
        until = Date.parse(r.data.end || ""),
        end =
          last > date
            ? DAY
            : Number.isFinite(until)
              ? minuteOfDay(new Date(until), zone) || DAY
              : start;
      return {
        resource: r,
        start,
        end: Math.max(start, end),
        lane: 0,
        lanes: 1,
        room: DAY,
      };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  let group: DayBlock[] = [],
    ends: number[] = [];
  for (const block of blocks) {
    // Once every earlier event has ended, the next one starts a new group.
    if (ends.every((end) => end <= block.start)) {
      group = [];
      ends = [];
    }
    const free = ends.findIndex((end) => end <= block.start);
    block.lane = free < 0 ? ends.length : free;
    ends[block.lane] = Math.max(block.end, block.start + SHORTEST);
    group.push(block);
    for (const b of group) b.lanes = ends.length;
  }
  for (const [i, block] of blocks.entries()) {
    // A later group uses the full width, so it ends the room in every lane.
    const next = blocks
      .slice(i + 1)
      .find((b) => b.lane === block.lane || b.lane === 0);
    block.room = (next?.start ?? DAY) - block.start;
  }
  return blocks;
}
/** Hours to draw: 7 to 22, wider when an event needs it. A night shift shows
 *  only its last or first hour, so that it does not squeeze the day. */
export function hourRange(blocks: DayBlock[]) {
  let from = 7,
    to = 22;
  for (const { start, end } of blocks) {
    const first = start === 0 ? Math.max(0, end - 60) : start,
      last = end === DAY ? Math.min(DAY, start + 60) : end;
    from = Math.min(from, Math.floor(first / 60));
    to = Math.max(to, Math.ceil(Math.max(last, first + SHORTEST) / 60));
  }
  return { from, to: Math.min(24, to) };
}
