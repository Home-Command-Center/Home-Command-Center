import { type CSSProperties, useState } from "react";
import type { Bootstrap, Resource } from "./types";
import {
  VIEWS,
  type View,
  daysIn,
  eventSpan,
  eventsOn,
  movePeriod,
  periodLabel,
} from "./calendar";
import { householdDate } from "./today";
import { emojiFor } from "./emoji";
import EventPeople from "./EventPeople";
import DayGrid from "./DayGrid";
import ItemDetails from "./ItemDetails";
import PeriodNav from "./PeriodNav";
import { Faces, Pill } from "./SharedComponents";

const providers: Record<string, string> = {
  google: "Google",
  microsoft: "Microsoft",
  caldav: "iCloud or Yahoo",
};
const dayText = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat([], { timeZone: "UTC", ...options }).format(
    new Date(date + "T00:00:00Z"),
  );

/** Calendar page: Day, Week or Month, then the connected calendars. */
export default function CalendarPage({
  state,
  resources,
  clock,
  view,
  date,
  onView,
  onDate,
  canEdit,
  onEdit,
  onDelete,
  onPeople,
  onConnect,
}: {
  state: Bootstrap;
  resources: Resource[];
  clock: Date;
  view: View;
  date: string;
  onView: (view: View) => void;
  onDate: (date: string) => void;
  canEdit: (r: Resource) => boolean;
  onEdit: (r: Resource) => void;
  onDelete: (r: Resource) => void;
  /** Says who an event from a connected calendar is for. */
  onPeople: (r: Resource, participants: string[]) => Promise<void>;
  onConnect?: () => void;
}) {
  const [openId, setOpenId] = useState(""),
    zone = state.household.settings.timezone || "UTC",
    today = householdDate(clock, zone),
    days = daysIn(view, date),
    connected = state.connectedCalendars || [],
    opened = resources.find((r) => r.id === openId),
    openedSpan = opened && eventSpan(opened, zone),
    people = (r: Resource) =>
      state.members.filter((m) => r.data.participants?.includes(m.id)),
    time = (value?: string) =>
      value && Number.isFinite(Date.parse(value))
        ? new Intl.DateTimeFormat([], {
            timeZone: zone,
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(value))
        : "",
    when = (r: Resource) =>
      r.data.allDay
        ? "All day"
        : [time(r.data.start), time(r.data.end)].filter(Boolean).join(" – "),
    showDay = (day: string) => {
      onDate(day);
      onView("day");
    },
    event = (r: Resource, day: string) => {
      const who = people(r);
      return (
        <button
          className="calendar-event"
          key={r.id}
          style={
            who[0] && ({ "--event-colour": who[0].color } as CSSProperties)
          }
          onClick={() => setOpenId(r.id)}
        >
          <small>
            {r.data.allDay
              ? "All day"
              : eventSpan(r, zone)!.first < day
                ? "Until " + when(r).split(" – ")[1]
                : time(r.data.start)}
          </small>
          <strong>
            <span className="emoji">{emojiFor(r)}</span> {r.data.title}
          </strong>
          {view !== "month" && who.length > 0 && (
            <span>{who.map((m) => m.name).join(", ")}</span>
          )}
        </button>
      );
    };
  return (
    <>
      <div className="calendar-bar">
        <div className="view-chips" role="group" aria-label="Calendar view">
          {VIEWS.map((v) => (
            <button
              key={v}
              className="chip"
              aria-pressed={view === v}
              onClick={() => onView(v)}
            >
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
        <PeriodNav
          label={periodLabel(view, date)}
          unit={view}
          date={date}
          today={days.includes(today) ? undefined : today}
          onMove={(by) => onDate(movePeriod(view, date, by))}
          onDate={onDate}
        />
      </div>
      {view === "month" && (
        <div className="month-names" aria-hidden="true">
          {days.slice(0, 7).map((d) => (
            <span key={d}>{dayText(d, { weekday: "short" })}</span>
          ))}
        </div>
      )}
      {view === "day" ? (
        <section
          className="panel calendar-day-view"
          aria-label={periodLabel(view, date)}
        >
          {!eventsOn(resources, date, zone).length && (
            <p className="muted">Nothing planned</p>
          )}
          <DayGrid
            members={state.members}
            resources={resources}
            day={date}
            now={clock}
            zone={zone}
            onOpen={(r) => setOpenId(r.id)}
          />
        </section>
      ) : (
        <div className={"calendar-days " + view}>
          {days.map((day) => {
            const events = eventsOn(resources, day, zone),
              shown = view === "month" ? events.slice(0, 3) : events;
            return (
              <section
                key={day}
                className={
                  "calendar-day" +
                  (day === today ? " is-today" : "") +
                  (view === "month" && day.slice(0, 7) !== date.slice(0, 7)
                    ? " is-outside"
                    : "")
                }
              >
                {view === "month" ? (
                  <button
                    className="day-number"
                    aria-label={
                      dayText(day, { day: "numeric", month: "long" }) +
                      `, ${events.length} event${events.length === 1 ? "" : "s"}`
                    }
                    onClick={() => showDay(day)}
                  >
                    {Number(day.slice(8))}
                  </button>
                ) : (
                  <h2>
                    {dayText(day, { weekday: "short" })}
                    <span>{Number(day.slice(8))}</span>
                  </h2>
                )}
                {shown.map((r) => event(r, day))}
                {view === "month" && events.length > 0 && (
                  <span className="event-dots" aria-hidden="true">
                    {shown.map((r) => (
                      <i
                        key={r.id}
                        style={{ background: people(r)[0]?.color }}
                      />
                    ))}
                  </span>
                )}
                {events.length > shown.length && (
                  <button className="quiet more" onClick={() => showDay(day)}>
                    +{events.length - shown.length} more
                  </button>
                )}
                {view !== "month" && !events.length && (
                  <p className="muted">Nothing planned</p>
                )}
              </section>
            );
          })}
        </div>
      )}
      {(connected.length > 0 || onConnect) && (
        <section className="panel module-card connected-card">
          <div className="card-head">
            <h2>Connected calendars</h2>
          </div>
          {connected.map((c) => {
            const owner = state.members.find((m) => m.id === c.member_id);
            return (
              <div className="overview-row" key={c.id}>
                {owner && <Faces members={[owner]} size="small" />}
                <span>
                  {owner?.name} · {providers[c.provider] || c.provider}
                  {c.name && <small>{c.name}</small>}
                </span>
                <span className="row-end">
                  <Pill>{c.writable ? "Read and write" : "Read only"}</Pill>
                </span>
              </div>
            );
          })}
          {onConnect && (
            <div className="overview-row">
              <button className="quiet connect-calendar" onClick={onConnect}>
                ＋ Connect Google, Microsoft, iCloud or Yahoo
              </button>
            </div>
          )}
        </section>
      )}
      {opened && (
        <ItemDetails
          item={opened}
          colour={people(opened)[0]?.color}
          onClose={() => setOpenId("")}
          onEdit={
            canEdit(opened)
              ? () => {
                  setOpenId("");
                  onEdit(opened);
                }
              : undefined
          }
          onDelete={
            canEdit(opened)
              ? () => {
                  setOpenId("");
                  onDelete(opened);
                }
              : undefined
          }
        >
          {openedSpan && (
            <p>
              {[...new Set([openedSpan.first, openedSpan.last])]
                .map((d) =>
                  dayText(d, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                  }),
                )
                .join(" – ")}{" "}
              · {when(opened)}
            </p>
          )}
          {opened.data.location && <p>📍 {opened.data.location}</p>}
          {people(opened).length > 0 && (
            <p className="event-people">
              <Faces members={people(opened)} size="small" />
              {people(opened)
                .map((m) => m.name)
                .join(", ")}
            </p>
          )}
          {opened.data.body && <p className="preserve">{opened.data.body}</p>}
          {opened.data.canChoosePeople && (
            <EventPeople
              // Start again from what was saved.
              key={opened.id + opened.data.participants}
              event={opened}
              members={state.members}
              onSave={(participants) => onPeople(opened, participants)}
            />
          )}
          <Pill>
            {opened.data.delivery === "external"
              ? "Connected calendar"
              : "Household calendar"}
          </Pill>
        </ItemDetails>
      )}
    </>
  );
}
