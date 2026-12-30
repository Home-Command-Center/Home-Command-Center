import type { Bootstrap, Resource } from "./types";
import { addDays, eventSpan, weekday, weekStart } from "./calendar.ts";
import { packageToday, statusOf } from "./packages.ts";
const parts = (date: Date, zone: string) =>
  Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
export function householdDate(date: Date, zone: string) {
  const p = parts(date, zone);
  return `${p.year}-${p.month}-${p.day}`;
}
export function dueTime(value: string, now: Date, zone: string) {
  if (!/^\d{2}:\d{2}$/.test(value)) return Date.parse(value);
  const p = parts(now, zone),
    [hour, minute] = value.split(":").map(Number);
  if (hour > 23 || minute > 59) return NaN;
  const target = Date.UTC(+p.year, +p.month - 1, +p.day, hour, minute);
  let guess = target;
  const tried = [];
  for (let i = 0; i < 4; i++) {
    const local = parts(new Date(guess), zone),
      observed = Date.UTC(
        +local.year,
        +local.month - 1,
        +local.day,
        +local.hour,
        +local.minute,
      );
    tried.push(guess);
    if (observed === target) return guess;
    guess += target - observed;
  }
  return Math.max(...tried); // A nonexistent DST time rolls forward.
}
/** Whether an item belongs under this person's chip. Who added it does not
 *  matter, except for lists and notes, which have no other person. */
export function isFor(r: Resource, memberId: string) {
  if (["list", "note"].includes(r.kind)) return r.owner_id === memberId;
  const people = r.data.assignee ? [r.data.assignee] : r.data.participants;
  // For nobody in particular means for anyone.
  return !people?.length || people.includes(memberId);
}
export function taskPeriod(r: Resource, date: string) {
  if (r.data.repeat === "once") return "once";
  if (r.data.repeat === "weekly") return weekStart(date);
  return date;
}
/** Whether a chore or routine is planned for this household date. */
export const plannedOn = (r: Resource, date: string) =>
  r.data.repeat !== "days" || !!r.data.days?.includes(weekday(date));
/** Whether this completion covers the item on this date. After a schedule
 *  change the period differs, but the same date still counts as done. */
export const covers = (
  c: Bootstrap["completions"][number],
  r: Resource,
  date: string,
) =>
  c.resource_id === r.id &&
  (c.period === taskPeriod(r, date) || c.local_date === date);
/** "Mon", or "Monday" for screen readers; 1 is Monday. */
export const dayName = (day: number, weekday: "short" | "long" = "short") =>
  new Intl.DateTimeFormat([], { timeZone: "UTC", weekday }).format(
    // 1 January 2024 was a Monday.
    new Date(Date.UTC(2024, 0, day)),
  );
/** "Mon, Wed, Fri" for selected weekdays, otherwise empty. */
export const daysText = (r: Resource) =>
  r.data.repeat === "days"
    ? (r.data.days || []).map((d) => dayName(d)).join(", ")
    : "";
/** "by 08:00" when the item has a time of day, otherwise empty. */
export const timeText = (r: Resource) =>
  /^\d{2}:\d{2}$/.test(r.data.due || "")
    ? "by " +
      new Intl.DateTimeFormat([], {
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date("2000-01-01T" + r.data.due))
    : "";
export function todayEntries(state: Bootstrap, now = new Date()) {
  const zone = state.household.settings.timezone || "UTC",
    date = householdDate(now, zone),
    hhmm = (t: number) =>
      new Intl.DateTimeFormat([], {
        timeZone: zone,
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(t));
  return state.resources
    .flatMap((r) => {
      if (["event", "reminder"].includes(r.kind)) {
        if (r.data.allDay) {
          const span = eventSpan(r, zone);
          return span && span.first <= date && date <= span.last
            ? [
                {
                  resource: r,
                  time: 0,
                  overdue: false,
                  live: false,
                  label: "All day",
                  endLabel: "",
                },
              ]
            : [];
        }
        const start = Date.parse(r.data.start || ""),
          end = Date.parse(r.data.end || "");
        if (
          !Number.isFinite(start) ||
          householdDate(new Date(start), zone) > date ||
          (Number.isFinite(end)
            ? end <= now.getTime()
            : householdDate(new Date(start), zone) < date)
        )
          return [];
        return [
          {
            resource: r,
            time: start,
            overdue: false,
            live: start <= now.getTime(),
            label: hhmm(start),
            endLabel: Number.isFinite(end) ? hhmm(end) : "",
          },
        ];
      }
      if (r.kind === "package")
        return packageToday(r, date)
          ? [
              {
                resource: r,
                time: Infinity,
                overdue: false,
                live: false,
                label: statusOf(r) === "delivered" ? "Arrived" : "Today",
                endLabel: "",
              },
            ]
          : [];
      if (!["chore", "routine"].includes(r.kind) || !plannedOn(r, date))
        return [];
      if (
        state.completions.some(
          (c) =>
            covers(c, r, date) &&
            (!r.data.assignee || c.member_id === r.data.assignee),
        )
      )
        return [];
      const scheduled = dueTime(r.data.due || "", now, zone);
      if (
        r.data.repeat === "once" &&
        Number.isFinite(scheduled) &&
        householdDate(new Date(scheduled), zone) > date
      )
        return [];
      const time = dueTime(r.data.due || "", now, zone),
        overdue = Number.isFinite(time) && time < now.getTime();
      return [
        {
          resource: r,
          time: Number.isFinite(time) ? time : Infinity,
          overdue,
          live: false,
          label: overdue
            ? "Overdue"
            : Number.isFinite(time)
              ? hhmm(time)
              : "Today",
          endLabel: "",
        },
      ];
    })
    .sort((a, b) =>
      // Infinity minus itself is not a number, which would upset the order.
      a.time === b.time
        ? Number(a.label === "Arrived") - Number(b.label === "Arrived")
        : a.time - b.time,
    );
}
/** Household date a completion was made. One not yet synced was made just now. */
const doneOn = (c: Bootstrap["completions"][number], now: Date, zone: string) =>
  householdDate(c.created_at ? new Date(c.created_at) : now, zone);
/** Chores that count for today, unfinished ones first, for "2 of 5". A one-time
 *  chore counts on the day it is finished, then drops out. */
export function choresToday(state: Bootstrap, now = new Date()) {
  const zone = state.household.settings.timezone || "UTC",
    date = householdDate(now, zone),
    open = todayEntries(state, now)
      .filter((e) => e.resource.kind === "chore")
      .map(({ resource, overdue }) => ({ resource, overdue, done: false })),
    finished = state.resources.filter(
      (r) =>
        r.kind === "chore" &&
        plannedOn(r, date) &&
        !open.some((o) => o.resource === r) &&
        state.completions.some(
          (c) =>
            covers(c, r, date) &&
            (r.data.repeat !== "once" || doneOn(c, now, zone) === date),
        ),
    );
  return [
    ...open,
    ...finished.map((resource) => ({ resource, overdue: false, done: true })),
  ];
}
/** Each person's chores from Monday to Sunday: how many are done, out of how
 *  many the week asks for. People without chores are left out. */
export function choresThisWeek(state: Bootstrap, now = new Date()) {
  const zone = state.household.settings.timezone || "UTC",
    today = householdDate(now, zone),
    monday = weekStart(today),
    sunday = addDays(monday, 6),
    inWeek = (date: string) => monday <= date && date <= sunday,
    open = todayEntries(state, now).map((e) => e.resource),
    counts = new Map(state.members.map((m) => [m.id, { done: 0, total: 0 }]));
  for (const r of state.resources) {
    if (r.kind !== "chore") continue;
    const once = r.data.repeat === "once",
      finished = state.completions.filter(
        (c) =>
          c.resource_id === r.id &&
          inWeek(once ? doneOn(c, now, zone) : c.period),
      );
    for (const c of finished) {
      const count = counts.get(c.member_id);
      if (!count) continue;
      count.done++;
      if (!r.data.assignee) count.total++; // a chore for anyone they took on
    }
    const mine = counts.get(r.data.assignee || "");
    if (mine)
      mine.total += once
        ? Number(finished.length > 0 || open.includes(r))
        : r.data.repeat === "weekly"
          ? 1
          : r.data.repeat === "days"
            ? r.data.days?.length || 0
            : 7;
  }
  return state.members
    .map((member) => {
      const { done, total } = counts.get(member.id)!;
      // A chore that was since given to someone else still counts as done.
      return { member, done, total: Math.max(done, total) };
    })
    .filter((row) => row.total > 0);
}
