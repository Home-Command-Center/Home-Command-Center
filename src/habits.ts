/** What the server sends about habits. The rules behind the states are in
 *  server/habit-rules.mjs. */
export type Schedule =
  | { type: "daily" }
  /** Monday is 1 and Sunday is 7. */
  | { type: "days"; days: number[] }
  | { type: "times"; times: number };
export type DayState =
  | "done"
  | "skipped"
  | "missed"
  | "open"
  | "upcoming"
  | "rest"
  | "free"
  | "paused"
  | "before";
export type Week = {
  /** The Monday it starts on. */
  from: string;
  done: number;
  goal: number;
  state: "met" | "open" | "missed" | "short";
};
export type Habit = {
  id: string;
  owner_id: string;
  title: string;
  emoji: string;
  status: "active" | "paused" | "archived";
  schedule: Schedule;
  streak: { unit: "day" | "week"; current: number; best: number };
  days: { day: string; state: DayState }[];
  weeks: Week[];
};
export type OwnHabit = Habit & {
  shared: boolean;
  version: number;
  /** Today, then yesterday: the days that can still be changed. */
  recent: { day: string; state: DayState; open: boolean }[];
};
export type Suggestion = {
  id: string;
  title: string;
  emoji: string;
  schedule: Schedule;
  suggested_by: string | null;
  version: number;
};
export type HabitBoard = {
  today: string;
  mine: OwnHabit[];
  shared: Habit[];
  suggestions: Suggestion[];
  sent: { id: string; owner_id: string; title: string; emoji: string }[];
  people: { id: string; name: string }[];
};

/** Every state has its own sign, so none depends on colour alone. */
export const DAY_STATES: Record<DayState, { sign: string; label: string }> = {
  done: { sign: "✓", label: "Done" },
  skipped: { sign: "–", label: "Skipped" },
  missed: { sign: "✕", label: "Missed" },
  open: { sign: "○", label: "Still open" },
  paused: { sign: "Ⅱ", label: "Paused" },
  rest: { sign: "·", label: "Not planned" },
  free: { sign: "·", label: "No check-in" },
  upcoming: { sign: "", label: "Coming up" },
  before: { sign: "", label: "Before it started" },
};

/** Monday to Sunday in the reader's language. 1 January 2024 was a Monday. */
export const weekdayNames = (width: "short" | "long" | "narrow") =>
  [1, 2, 3, 4, 5, 6, 7].map((day) =>
    new Date(Date.UTC(2024, 0, day)).toLocaleDateString([], {
      weekday: width,
      timeZone: "UTC",
    }),
  );
export function scheduleText(schedule: Schedule) {
  if (schedule.type === "daily") return "Every day";
  if (schedule.type === "times")
    return schedule.times === 1 ? "Once a week" : `${schedule.times}× a week`;
  const names = weekdayNames("short");
  return schedule.days.map((day) => names[day - 1]).join(", ");
}
export function streakText({ unit, current }: Habit["streak"]) {
  return current
    ? `${current} ${unit}${current === 1 ? "" : "s"} in a row`
    : "";
}
