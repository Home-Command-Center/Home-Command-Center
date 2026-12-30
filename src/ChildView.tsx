import { useState } from "react";
import type { Bootstrap, Member, Resource } from "./types";
import { emojiFor, stepEmoji, stepParts } from "./emoji";
import {
  choresToday,
  covers,
  householdDate,
  plannedOn,
  todayEntries,
} from "./today";
import MemberAvatar from "./MemberAvatar";
import { Pill } from "./SharedComponents";

function Stars({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <Pill>
      {count} <span aria-hidden="true">★</span>
      <span className="sr-only">{count === 1 ? "star" : "stars"}</span>
    </Pill>
  );
}

/** A child's own jobs for today as large pictures, without adult controls. */
export default function ChildView({
  state,
  me,
  clock,
  busy,
  message,
  error,
  leaveLabel,
  stepsOf,
  onStep,
  onDone,
  onMore,
  onLeave,
}: {
  state: Bootstrap;
  me: Member;
  clock: Date;
  busy: boolean;
  /** Good news and problems, shown above the jobs. */
  message: string;
  error: string;
  leaveLabel: string;
  stepsOf: (r: Resource) => number[];
  onStep: (r: Resource, index: number, checked: boolean) => void;
  onDone: (r: Resource) => void;
  onMore: () => void;
  onLeave: () => void;
}) {
  // A tap asks first, because a finished chore cannot be undone.
  const [asking, setAsking] = useState("");
  const zone = state.household.settings.timezone || "UTC",
    date = householdDate(clock, zone),
    mine = {
      ...state,
      resources: state.resources.filter(
        (r) =>
          ["chore", "routine"].includes(r.kind) &&
          (!r.data.assignee || r.data.assignee === me.id),
      ),
    },
    chores = choresToday(mine, clock),
    open = todayEntries(mine, clock).filter(
      (e) => e.resource.kind === "routine",
    ),
    routines = [
      ...open.map((e) => ({ resource: e.resource, done: false })),
      ...mine.resources
        .filter(
          (r) =>
            r.kind === "routine" &&
            plannedOn(r, date) &&
            state.completions.some(
              (c) => c.member_id === me.id && covers(c, r, date),
            ),
        )
        .map((resource) => ({ resource, done: true })),
    ],
    left = [...chores, ...routines].filter((j) => !j.done).length,
    balance = state.balances.find((b) => b.id === me.id)?.balance;
  return (
    <main className="child-view">
      <header>
        <MemberAvatar member={me} />
        <h1>Hi {me.name.split(" ")[0]}</h1>
        {balance !== undefined && (
          <strong className="child-stars">
            {balance} <span aria-hidden="true">⭐</span>
            <span className="sr-only">stars</span>
          </strong>
        )}
        <span className="child-actions">
          <button type="button" onClick={onMore}>
            More
          </button>
          <button type="button" onClick={onLeave}>
            {leaveLabel}
          </button>
        </span>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="sr-only" role="status">
        {message}
      </p>
      {!left && (
        <section className="panel child-finished">
          <span aria-hidden="true">🎉</span>
          <h2>All done for today!</h2>
        </section>
      )}
      {routines.map(({ resource: r, done }) => (
        <section
          key={r.id}
          className={"panel child-routine" + (done ? " is-done" : "")}
          data-module="routines"
        >
          <h2>
            <span aria-hidden="true">{emojiFor(r)}</span> {r.data.title}
            <Stars count={r.data.stars} />
          </h2>
          <div className="child-steps">
            {(r.data.steps || []).map((step, i) => {
              const checked = done || stepsOf(r).includes(i);
              return (
                <button
                  type="button"
                  key={i}
                  aria-pressed={checked}
                  disabled={busy || done}
                  onClick={() => onStep(r, i, !checked)}
                >
                  <span className="child-picture" aria-hidden="true">
                    {checked ? "✅" : stepEmoji(step) || "👉"}
                  </span>
                  {stepParts(step).text}
                </button>
              );
            })}
          </div>
          {/* Only when the steps were changed after they were ticked. */}
          {!done &&
            (r.data.steps || []).every((_, i) => stepsOf(r).includes(i)) && (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => onDone(r)}
              >
                Finish
              </button>
            )}
        </section>
      ))}
      <div className="child-chores">
        {chores.map(({ resource: r, done }) =>
          asking === r.id && !done ? (
            <section
              key={r.id}
              className="panel child-chore"
              data-module="chores"
            >
              <h2>Did you do it?</h2>
              <p>{r.data.title}</p>
              <div className="child-answers">
                <button
                  type="button"
                  className="primary"
                  autoFocus
                  disabled={busy}
                  onClick={() => {
                    setAsking("");
                    onDone(r);
                  }}
                >
                  <span aria-hidden="true">👍</span> Yes
                </button>
                <button type="button" onClick={() => setAsking("")}>
                  <span aria-hidden="true">✋</span> Not yet
                </button>
              </div>
            </section>
          ) : (
            <button
              type="button"
              key={r.id}
              className={"panel child-chore" + (done ? " is-done" : "")}
              data-module="chores"
              disabled={busy || done}
              onClick={() => setAsking(r.id)}
            >
              <span className="child-picture" aria-hidden="true">
                {done ? "✅" : emojiFor(r)}
              </span>
              <strong>{r.data.title}</strong>
              {done ? (
                <span className="sr-only">Done</span>
              ) : (
                <Stars count={r.data.stars} />
              )}
            </button>
          ),
        )}
      </div>
    </main>
  );
}
