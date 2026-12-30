import type { ReactNode } from "react";
import type { Bootstrap, Resource } from "./types";
import {
  choresThisWeek,
  choresToday,
  daysText,
  householdDate,
  plannedOn,
  timeText,
} from "./today";
import ChoreRow from "./ChoreRow";
import { Faces, Pill, ProgressBar } from "./SharedComponents";

function detail(r: Resource, zone: string, overdue = false) {
  const due = r.data.due || "",
    day =
      r.data.repeat === "once" && Number.isFinite(Date.parse(due))
        ? new Intl.DateTimeFormat([], {
            timeZone: zone,
            weekday: "short",
            day: "numeric",
            month: "short",
          }).format(new Date(due))
        : "";
  return [
    overdue ? "Overdue" : "",
    r.data.repeat === "weekly"
      ? "Weekly"
      : r.data.repeat === "once"
        ? "One time"
        : daysText(r),
    timeText(r) || (day && "by " + day),
    r.data.body || "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Chores page: Today beside This week, then one-time chores outside today. */
export default function Chores({
  state,
  resources,
  filter,
  clock,
  busy,
  canComplete,
  complete,
  menu,
}: {
  state: Bootstrap;
  resources: Resource[];
  filter: string;
  clock: Date;
  busy: boolean;
  canComplete: (r: Resource) => boolean;
  complete: (r: Resource) => void;
  menu: (r: Resource) => ReactNode;
}) {
  const shown = { ...state, resources },
    zone = state.household.settings.timezone || "UTC",
    date = householdDate(clock, zone),
    today = choresToday(shown, clock),
    week = choresThisWeek(shown, clock).filter(
      (row) => filter === "everyone" || row.member.id === filter,
    ),
    other = resources
      .filter((r) => r.kind === "chore" && !today.some((t) => t.resource === r))
      .map((resource) => ({
        resource,
        // One for other weekdays is waiting for its next day, not finished.
        done:
          resource.data.repeat !== "days" &&
          state.completions.some((c) => c.resource_id === resource.id),
      }))
      .sort((a, b) => Number(a.done) - Number(b.done)),
    row = (r: Resource, done: boolean, overdue = false) => (
      <ChoreRow
        key={r.id}
        chore={r}
        done={done}
        person={state.members.find((m) => m.id === r.data.assignee)}
        disabled={busy || !canComplete(r) || !plannedOn(r, date)}
        detail={
          (plannedOn(r, date) ? "" : "Not today · ") + detail(r, zone, overdue)
        }
        onDone={() => complete(r)}
      >
        {menu(r)}
      </ChoreRow>
    );
  return (
    <div className="page-columns">
      <section className="panel module-card">
        <div className="card-head">
          <h2>Today</h2>
          {today.length > 0 && (
            <Pill>
              {today.filter((c) => c.done).length} of {today.length}
            </Pill>
          )}
        </div>
        {today.map((c) => row(c.resource, c.done, c.overdue))}
        {!today.length && <p className="muted">No chores for today.</p>}
      </section>
      <section className="panel module-card">
        <div className="card-head">
          <h2>This week</h2>
        </div>
        {week.map(({ member, done, total }) => (
          <div className="overview-row star-row" key={member.id}>
            <Faces members={[member]} size="small" />
            <span className="row-name">{member.name}</span>
            <ProgressBar
              value={done}
              max={total}
              label={`${member.name}: ${done} of ${total} chores this week`}
            />
            <span className="muted">{done} done</span>
          </div>
        ))}
        {!week.length && (
          <p className="muted">Give a chore to someone to see their week.</p>
        )}
      </section>
      {other.length > 0 && (
        <section className="panel module-card">
          <div className="card-head">
            <h2>Later and finished</h2>
          </div>
          {other.map((c) => row(c.resource, c.done))}
        </section>
      )}
    </div>
  );
}
