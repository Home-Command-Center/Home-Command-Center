import {
  addDays,
  board,
  boardDays,
  checkProblem,
  dayState,
  validateSchedule,
  type History,
} from "../../server/habit-rules.mjs";
import type { HabitBoard } from "../habits";
import type { Member } from "../types";

/** A habit as the demo stores it. Its days and streaks come from the same rules
 *  as in the real app. */
export type DemoHabit = History & {
  id: string;
  owner_id: string;
  suggested_by: string | null;
  title: string;
  emoji: string;
  shared: boolean;
  status: "suggested" | "active" | "paused" | "archived";
  version: number;
};
const fail = (message: string): never => {
  throw new Error(message);
};

function list(
  habits: DemoHabit[],
  me: Member,
  members: Member[],
  today: string,
  params: URLSearchParams,
): HabitBoard {
  const days = boardDays(
      params.get("view") || "week",
      params.get("date") || today,
    ),
    mine = habits.filter((h) => h.owner_id === me.id),
    shown = (h: DemoHabit) => ({
      id: h.id,
      owner_id: h.owner_id,
      title: h.title,
      emoji: h.emoji,
      status: h.status as "active" | "paused" | "archived",
      schedule: h.schedules.at(-1)!.schedule,
      ...board(h, days, today),
    });
  return {
    today,
    mine: mine
      .filter((h) => h.status !== "suggested")
      .map((h) => ({
        ...shown(h),
        shared: h.shared,
        version: h.version,
        recent: [today, addDays(today, -1)].map((day) => ({
          day,
          state: dayState(h, day, today),
          open: h.status !== "archived" && !checkProblem(h, day, today),
        })),
      })),
    suggestions: mine
      .filter((h) => h.status === "suggested")
      .map((h) => ({
        id: h.id,
        title: h.title,
        emoji: h.emoji,
        schedule: h.schedules[0].schedule,
        suggested_by: h.suggested_by,
        version: h.version,
      })),
    shared: habits
      .filter(
        (h) =>
          h.owner_id !== me.id &&
          h.shared &&
          ["active", "paused"].includes(h.status) &&
          members.some((m) => m.id === h.owner_id),
      )
      .map(shown),
    sent: habits
      .filter((h) => h.suggested_by === me.id && h.status === "suggested")
      .map(({ id, owner_id, title, emoji }) => ({
        id,
        owner_id,
        title,
        emoji,
      })),
    people:
      me.role === "child"
        ? []
        : members
            .filter((m) => m.id !== me.id)
            .map(({ id, name }) => ({ id, name })),
  };
}

/** Answers a /habits request and changes `habits` in place. Returns undefined
 *  when the demo does not know the path. */
export function habitRequest(
  habits: DemoHabit[],
  me: Member,
  members: Member[],
  today: string,
  path: string,
  method: string,
  data: Record<string, any>,
): unknown {
  const url = new URL(path, "http://demo"),
    [, , id, action, more] = url.pathname.split("/");
  if (more) return undefined;
  if (!id) {
    if (method === "GET")
      return list(habits, me, members, today, url.searchParams);
    if (method !== "POST") return undefined;
    const owner = data.memberId || me.id,
      suggestion = owner !== me.id;
    if (!members.some((m) => m.id === owner)) fail("Choose a person.");
    const habit: DemoHabit = {
      id: data.id || crypto.randomUUID(),
      owner_id: owner,
      suggested_by: suggestion ? me.id : null,
      title: String(data.title || "").trim(),
      emoji: data.emoji || "",
      shared: !suggestion && !!data.shared,
      status: suggestion ? "suggested" : "active",
      version: 1,
      startedOn: today,
      schedules: [{ from: today, schedule: validateSchedule(data.schedule) }],
      pauses: [],
      records: {},
    };
    habits.push(habit);
    return { id: habit.id };
  }
  const habit = habits.find((h) => h.id === id && h.owner_id === me.id);
  if (!habit) return fail("Habit not found.");
  if (action === "check" && method === "PUT") {
    if (![null, "done", "skipped"].includes(data.state))
      fail("Choose done, skipped or neither.");
    const problem = checkProblem(habit, data.day, today);
    if (problem) fail(problem);
    if (data.state) habit.records[data.day] = data.state;
    else delete habit.records[data.day];
    return { ok: true };
  }
  if (!action && method === "PATCH") {
    const schedule = validateSchedule(data.schedule);
    if (
      JSON.stringify(habit.schedules.at(-1)!.schedule) !==
      JSON.stringify(schedule)
    )
      habit.schedules = [
        ...habit.schedules.filter((s) => s.from < today),
        { from: today, schedule },
      ];
    habit.title = String(data.title || "").trim();
    habit.emoji = data.emoji || "";
    habit.shared = !!data.shared;
  } else if (method !== "POST") return undefined;
  else if (action === "decline") {
    habits.splice(habits.indexOf(habit), 1);
    return { ok: true };
  } else if (action === "accept") {
    habit.startedOn = today;
    habit.schedules[0].from = today;
    habit.status = "active";
  } else if (action === "pause" || action === "archive") {
    if (habit.status === "active")
      habit.pauses = [
        ...habit.pauses.filter((p) => p.from !== today),
        { from: today },
      ];
    habit.status = action === "pause" ? "paused" : "archived";
  } else if (action === "resume" || action === "restore") {
    // Paused and resumed on the same day: as if nothing happened.
    habit.pauses = habit.pauses
      .filter((p) => p.until || p.from < today)
      .map((p) => ({ ...p, until: p.until || today }));
    habit.status = "active";
  } else return undefined;
  habit.version++;
  return { ok: true };
}
