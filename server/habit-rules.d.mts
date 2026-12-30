import type { DayState, Habit, Schedule } from "../src/habits";
/** A habit's history, oldest schedule first. */
export type History = {
  startedOn: string;
  schedules: { from: string; schedule: Schedule }[];
  pauses: { from: string; until?: string | null }[];
  records: Record<string, "done" | "skipped">;
};
export function addDays(day: string, count: number): string;
export function boardDays(view: string, day: string): string[];
export function validateSchedule(input: unknown): Schedule;
export function dayState(habit: History, day: string, today: string): DayState;
/** Why this day cannot be checked in, or "" when it can. */
export function checkProblem(
  habit: History,
  day: string,
  today: string,
): string;
export function board(
  habit: History,
  days: string[],
  today: string,
): Pick<Habit, "streak" | "days" | "weeks">;
