import type { Bootstrap } from "./types";
import { householdDate, todayEntries } from "./today";
import BoardScroll from "./BoardScroll";
import DayGrid from "./DayGrid";
import TodayEntry from "./TodayEntry";

/** Calendar Display: today hour by hour, beside what is still to come. */
export default function CalendarDisplay({
  state,
  now,
}: {
  state: Bootstrap;
  now: Date;
}) {
  const zone = state.household.settings.timezone || "UTC",
    entries = todayEntries(state, now);
  return (
    <main className="calendar-display">
      <section className="day-view">
        <h2>Day view</h2>
        <DayGrid
          members={state.members}
          resources={state.resources}
          day={householdDate(now, zone)}
          now={now}
          zone={zone}
        />
      </section>
      <section className="board-today">
        <h2>Still to come</h2>
        <BoardScroll>
          {entries.map((entry) => (
            <TodayEntry
              key={entry.resource.id}
              entry={entry}
              members={state.members}
            />
          ))}
          {!entries.length && <p>Nothing more today.</p>}
        </BoardScroll>
      </section>
    </main>
  );
}
