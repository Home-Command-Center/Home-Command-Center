import type { ReactNode } from "react";
import type { Member, Resource } from "./types";
import { emojiFor, stepEmoji, stepParts } from "./emoji";
import { daysText, timeText } from "./today";
import { Faces, Pill, ProgressBar } from "./SharedComponents";

/** A routine: who it is for, how far along, and its steps as chips to tap. */
export default function RoutineCard({
  routine: r,
  person,
  steps,
  done,
  overdue,
  notToday,
  disabled,
  onStep,
  onFinish,
  children,
}: {
  routine: Resource;
  person?: Member;
  /** Finished step numbers for this day or week. */
  steps: number[];
  done: boolean;
  overdue: boolean;
  /** Planned for other weekdays, so there is nothing to tick off today. */
  notToday: boolean;
  disabled: boolean;
  onStep: (index: number, checked: boolean) => void;
  onFinish: () => void;
  children?: ReactNode;
}) {
  const all = r.data.steps || [],
    ticked = all.filter((_, i) => done || steps.includes(i)).length,
    stars = r.data.stars || 0,
    earns = stars ? `${stars} star${stars === 1 ? "" : "s"}` : "",
    when = r.data.repeat === "weekly" ? " this week" : " today",
    schedule = [daysText(r), timeText(r)].filter(Boolean).join(" · ");
  return (
    <article className="panel module-card">
      <div className="card-head">
        <h2>
          {emojiFor(r)} {r.data.title}
          {person && ` · ${person.name}`}
        </h2>
        {overdue && !done && <Pill>Overdue</Pill>}
        {notToday && <Pill>Not today</Pill>}
        {person && <Faces members={[person]} size="small" />}
        {children}
      </div>
      {schedule && <p className="muted">{schedule}</p>}
      {r.data.body && <p className="muted">{r.data.body}</p>}
      <div className="routine-progress">
        <ProgressBar
          value={ticked}
          max={all.length}
          label={`${r.data.title}: ${ticked} of ${all.length} steps`}
        />
        <strong>
          {ticked}/{all.length}
        </strong>
      </div>
      <div className="step-chips">
        {all.map((step, i) => {
          const checked = done || steps.includes(i);
          return (
            <button
              key={i}
              className="step-chip"
              aria-pressed={checked}
              disabled={disabled || done || notToday}
              onClick={() => onStep(i, !checked)}
            >
              {checked && <span aria-hidden="true">✓ </span>}
              {stepEmoji(step) && (
                <span className="emoji" aria-hidden="true">
                  {stepEmoji(step)}{" "}
                </span>
              )}
              {stepParts(step).text}
            </button>
          );
        })}
      </div>
      {/* Steps finish a routine by themselves, unless they were edited since. */}
      {!done && !notToday && all.length > 0 && ticked === all.length && (
        <button className="primary" disabled={disabled} onClick={onFinish}>
          Finish routine
        </button>
      )}
      <p className="routine-note">
        {done
          ? `Finished${r.data.repeat === "once" ? "" : when}${earns && ` · ${earns} earned`}`
          : earns && `Finishing earns ${earns}`}
      </p>
    </article>
  );
}
