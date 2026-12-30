import { type ReactNode } from "react";
import { emojiFor } from "./emoji";
import {
  DAY_STATES,
  scheduleText,
  streakText,
  weekdayNames,
  type Habit,
  type OwnHabit,
  type Week,
} from "./habits";
import { EmojiTile, Pill } from "./SharedComponents";

const dayName = (day: string) =>
    new Date(day + "T00:00:00Z").toLocaleDateString([], {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    }),
  WEEK_STATES: Record<Week["state"], { sign: string; label: string }> = {
    met: { sign: "✓", label: "goal reached" },
    open: { sign: "", label: "so far" },
    missed: { sign: "✕", label: "goal missed" },
    short: { sign: "", label: "cut short, so it does not count" },
  };

export const habitEmoji = (h: { title: string; emoji: string }) =>
  emojiFor({
    kind: "habit",
    data: { title: h.title, emoji: h.emoji || undefined },
  });

/** Monday to Sunday, one row for each week on the board. */
function Days({
  habit,
  today,
  month,
}: {
  habit: Habit;
  today: string;
  /** "2026-12" on the month board, where other months' days are quieter. */
  month?: string;
}) {
  const long = weekdayNames("long"),
    // Only a number of times a week needs a result at the end of the row.
    totals = habit.weeks.length > 0,
    rows = [];
  for (let i = 0; i < habit.days.length; i += 7)
    rows.push(habit.days.slice(i, i + 7));
  return (
    <table className={"habit-days" + (month ? " is-month" : "")}>
      <caption className="sr-only">{habit.title}, day by day</caption>
      <thead>
        <tr>
          {weekdayNames("narrow").map((name, i) => (
            <th key={i} scope="col">
              <span aria-hidden="true">{name}</span>
              <span className="sr-only">{long[i]}</span>
            </th>
          ))}
          {totals && (
            <th scope="col">
              <span className="sr-only">Week</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const week = habit.weeks.find((w) => w.from === row[0].day);
          return (
            <tr key={row[0].day}>
              {row.map(({ day, state }) => (
                <td
                  key={day}
                  className={
                    (day === today ? "is-today" : "") +
                    (month && !day.startsWith(month) ? " is-outside" : "")
                  }
                  aria-current={day === today ? "date" : undefined}
                  title={DAY_STATES[state].label}
                >
                  <span className="sr-only">
                    {dayName(day)}: {DAY_STATES[state].label}
                  </span>
                  <span
                    className="habit-day"
                    data-state={state}
                    aria-hidden="true"
                  >
                    <small>{Number(day.slice(8))}</small>
                    <b>{DAY_STATES[state].sign}</b>
                  </span>
                </td>
              ))}
              {totals && (
                <td>
                  {week && (
                    <>
                      <span className="sr-only">
                        {week.done} of {week.goal},{" "}
                        {WEEK_STATES[week.state].label}
                      </span>
                      <span
                        className="habit-week"
                        aria-hidden="true"
                        title={WEEK_STATES[week.state].label}
                      >
                        {week.done}/{week.goal}
                        <b>{WEEK_STATES[week.state].sign}</b>
                      </span>
                    </>
                  )}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** One habit with its board. Only its owner gets the buttons to check in. */
export default function HabitCard({
  habit,
  today,
  month,
  note,
  menu,
  recent = [],
  onCheck,
}: {
  habit: Habit;
  today: string;
  month?: string;
  /** Who can see it, or whose it is. */
  note: ReactNode;
  menu?: ReactNode;
  recent?: OwnHabit["recent"];
  onCheck?: (day: string, state: "done" | "skipped" | null) => void;
}) {
  const streak = streakText(habit.streak),
    { best, unit, current } = habit.streak;
  return (
    <article className="panel module-card habit-card">
      <div className="card-head">
        <EmojiTile>{habitEmoji(habit)}</EmojiTile>
        <h2>{habit.title}</h2>
        {menu}
      </div>
      <p className="habit-note">
        {/* Not beside the title, which needs the room on a phone. */}
        {habit.status === "paused" ? (
          <Pill>Paused</Pill>
        ) : (
          streak && <Pill>{streak}</Pill>
        )}{" "}
        {scheduleText(habit.schedule)}
        {best > current && ` · Best ${best} ${unit}${best === 1 ? "" : "s"}`}
        {" · "}
        {note}
      </p>
      {recent
        .filter((r) => r.open)
        .map(({ day, state }) => {
          const name = day === today ? "Today" : "Yesterday";
          return (
            <div
              className="habit-check"
              role="group"
              aria-label={`${habit.title}, ${name.toLowerCase()}`}
              key={day}
            >
              <span>{name}</span>
              {(["done", "skipped"] as const).map((choice) => (
                <button
                  key={choice}
                  aria-pressed={state === choice}
                  onClick={() =>
                    onCheck?.(day, state === choice ? null : choice)
                  }
                >
                  <span aria-hidden="true">{DAY_STATES[choice].sign}</span>{" "}
                  {choice === "done"
                    ? "Done"
                    : state === "skipped"
                      ? "Skipped"
                      : "Skip"}
                </button>
              ))}
            </div>
          );
        })}
      <Days habit={habit} today={today} month={month} />
    </article>
  );
}
