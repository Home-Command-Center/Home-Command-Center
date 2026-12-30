import type { CSSProperties, ReactNode } from "react";
import type { Bootstrap, Resource } from "./types";
import { choresToday, householdDate, timeText, todayEntries } from "./today";
import { addDays, eventSpan, eventsOn } from "./calendar";
import { boardLists, dinnersOn } from "./meals";
import { emojiFor } from "./emoji";
import BoardScroll from "./BoardScroll";
import ChoreRow from "./ChoreRow";
import TodayEntry from "./TodayEntry";
import { Faces, Pill } from "./SharedComponents";

const dayText = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat([], { timeZone: "UTC", ...options }).format(
    new Date(date + "T00:00:00Z"),
  );

function BoardCard({
  module,
  emoji,
  title,
  extra,
  children,
}: {
  module: string;
  emoji: string;
  title: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel board-card" data-module={module}>
      <h2>
        <span>
          <span className="emoji" aria-hidden="true">
            {emoji}
          </span>{" "}
          {title}
        </span>
        {extra}
      </h2>
      <BoardScroll>{children}</BoardScroll>
    </section>
  );
}

/** Family Board: Today beside the next seven days, lists, chores and dinners. */
export default function FamilyBoard({
  state,
  now,
  onTick,
  unlock,
}: {
  state: Bootstrap;
  now: Date;
  onTick: (list: Resource, itemId: string, done: boolean) => void;
  /** Opens the PIN box, with this person chosen when one is given. With a
   *  chore, the PIN finishes it and the board stays locked. */
  unlock: (memberId?: string, chore?: Resource) => void;
}) {
  const zone = state.household.settings.timezone || "UTC",
    modules = state.household.settings.modules,
    shows = (module: "calendar" | "lists" | "chores" | "meals") =>
      !modules || modules.includes(module),
    today = householdDate(now, zone),
    days = Array.from({ length: 7 }, (_, i) => addDays(today, i)),
    entries = todayEntries(state, now),
    chores = choresToday(state, now),
    lists = boardLists(state.resources),
    dinners = days.flatMap((day) =>
      dinnersOn(state.resources, day).map((meal) => ({ day, meal })),
    ),
    people = (r: Resource) =>
      state.members.filter((m) =>
        (r.data.participants || [r.owner_id]).includes(m.id),
      ),
    clock = (value: string) =>
      new Intl.DateTimeFormat([], {
        timeZone: zone,
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(value)),
    ended = (r: Resource) =>
      !r.data.allDay &&
      Date.parse(r.data.end || r.data.start || "") <= now.getTime(),
    // What still matters comes first, so a long list hides the finished part.
    endedLast = (events: Resource[]) => [
      ...events.filter((r) => !ended(r)),
      ...events.filter(ended),
    ],
    doneLast = <T extends { done: boolean }>(items: T[]) => [
      ...items.filter((i) => !i.done),
      ...items.filter((i) => i.done),
    ],
    // An event over several days: its start, whole days, then its end.
    when = (r: Resource, day: string) => {
      const { first, last } = eventSpan(r, zone)!;
      if (r.data.allDay) return "All day";
      if (first === day) return clock(r.data.start!);
      return last === day ? "Until " + clock(r.data.end!) : "All day";
    };
  return (
    <main className="family-board">
      <section className="board-today">
        <h2>
          Today <small>finished items clear on their own</small>
        </h2>
        <BoardScroll>
          {entries.map((entry) => (
            <TodayEntry
              key={entry.resource.id}
              entry={entry}
              members={state.members}
            />
          ))}
          {!entries.length && <p>All done for today.</p>}
        </BoardScroll>
      </section>
      <div className="board-side">
        {shows("calendar") && (
          <section className="board-week">
            <h2>This week</h2>
            <div className="board-days">
              {days.map((day) => (
                <section
                  key={day}
                  className={day === today ? "is-today" : undefined}
                  aria-current={day === today ? "date" : undefined}
                >
                  <h3>
                    {dayText(day, { weekday: "short" })}
                    <span>{dayText(day, { day: "numeric" })}</span>
                  </h3>
                  <BoardScroll>
                    {endedLast(eventsOn(state.resources, day, zone)).map(
                      (r) => {
                        const who = people(r);
                        return (
                          <div
                            className={
                              "board-event" + (ended(r) ? " past" : "")
                            }
                            key={r.id}
                            style={
                              who[0] &&
                              ({ "--tint": who[0].color } as CSSProperties)
                            }
                          >
                            <strong>
                              <span className="emoji" aria-hidden="true">
                                {emojiFor(r)}
                              </span>{" "}
                              {r.data.title}
                            </strong>
                            <span>
                              <small>{when(r, day)}</small>
                              <Faces members={who} size="small" />
                            </span>
                          </div>
                        );
                      },
                    )}
                  </BoardScroll>
                </section>
              ))}
            </div>
          </section>
        )}
        <div className="board-cards">
          {shows("lists") && (
            <BoardCard
              module="lists"
              emoji={lists[0] ? emojiFor(lists[0]) : "🛒"}
              title={lists[0]?.data.title || "Groceries"}
            >
              {lists.map((list, index) => (
                <div key={list.id}>
                  {index > 0 && (
                    <h3>
                      <span className="emoji" aria-hidden="true">
                        {emojiFor(list)}
                      </span>{" "}
                      {list.data.title}
                    </h3>
                  )}
                  {doneLast(list.data.items || []).map((i) => (
                    <label className="check-row" key={i.id}>
                      <input
                        type="checkbox"
                        checked={i.done}
                        onChange={(e) => onTick(list, i.id, e.target.checked)}
                      />
                      <span>{i.text}</span>
                    </label>
                  ))}
                  {!list.data.items?.length && <p>Nothing on this list.</p>}
                </div>
              ))}
              {!lists.length && <p>No shared lists yet.</p>}
            </BoardCard>
          )}
          {shows("chores") && (
            <BoardCard
              module="chores"
              emoji="🧹"
              title="Chores today"
              extra={
                chores.length > 0 && (
                  <Pill>
                    {chores.filter((c) => c.done).length} of {chores.length}
                  </Pill>
                )
              }
            >
              {chores.map(({ resource: r, done }) => (
                <ChoreRow
                  key={r.id}
                  chore={r}
                  done={done}
                  person={state.members.find((m) => m.id === r.data.assignee)}
                  disabled={false}
                  detail={timeText(r)}
                  onDone={() => unlock(r.data.assignee, r)}
                />
              ))}
              {!chores.length && <p>No chores today.</p>}
            </BoardCard>
          )}
          {shows("meals") && (
            <BoardCard module="meals" emoji="🍲" title="Dinners">
              {dinners.map(({ day, meal }) => (
                <div className="board-dinner" key={meal.id}>
                  <span className="emoji" aria-hidden="true">
                    {emojiFor(meal)}
                  </span>
                  <small>
                    {day === today
                      ? "Tonight"
                      : dayText(day, { weekday: "short" })}
                  </small>
                  <strong>{meal.data.title}</strong>
                </div>
              ))}
              {!dinners.length && <p>No dinners planned yet.</p>}
            </BoardCard>
          )}
        </div>
      </div>
    </main>
  );
}
