import type { ReactNode } from "react";
import type { Bootstrap, Resource } from "./types";
import ChoreRow from "./ChoreRow";
import { choresToday, householdDate, timeText, todayEntries } from "./today";
import { emojiFor, moduleEmoji } from "./emoji";
import { dinnersOn } from "./meals";
import { packageLists, PACKAGE_STATUS, statusOf } from "./packages";
import { EmojiTile, Faces, Pill, ProgressBar } from "./SharedComponents";
import MemberAvatar from "./MemberAvatar";
import StarRow from "./StarRow";
import TodayEntry from "./TodayEntry";
import { type Weather, placeTime, weatherEmoji, weatherLabel } from "./weather";

function Card({
  module,
  title,
  note,
  open,
  children,
}: {
  module: string;
  title: string;
  note?: ReactNode;
  /** Left out when no single page shows what the card holds. */
  open?: (module: string) => void;
  children: ReactNode;
}) {
  return (
    <section className="panel overview-card" data-module={module}>
      <div className="card-head">
        <EmojiTile>{moduleEmoji[module]}</EmojiTile>
        <h2>{title}</h2>
        {note}
        {open && (
          <button
            className="round-button"
            aria-label={"Open " + title}
            title={"Open " + title}
            onClick={() => open(module)}
          >
            →
          </button>
        )}
      </div>
      <div className="card-body">{children}</div>
    </section>
  );
}

function WeatherCard({
  weather,
  clock,
  setLocation,
}: {
  weather: Weather | null;
  clock: Date;
  setLocation?: () => void;
}) {
  const ready = weather?.configured && !weather.unavailable;
  // Nothing to say, and nothing this person can do about it.
  if (!weather?.configured && !setLocation) return null;
  return (
    <section className="panel overview-card weather-now">
      <div className="card-head">
        <EmojiTile>{ready ? weatherEmoji(weather) : "🌤️"}</EmojiTile>
        <div className="weather-text">
          <h2>
            {ready
              ? `${weather.temperature}${weather.unit} · ${weatherLabel(weather.condition)}`
              : "Weather"}
          </h2>
          <small>
            {ready
              ? `${weather.label?.split(",")[0]} · high ${weather.high}°, low ${weather.low}°`
              : weather?.configured
                ? "Unavailable right now"
                : "Choose your town to see it here"}
          </small>
        </div>
        {!weather?.configured && setLocation && (
          <button onClick={setLocation}>Set location</button>
        )}
      </div>
      {(weather?.places || []).map((p) => (
        <div className="overview-row" key={p.name}>
          <strong>{p.name}</strong>
          <span className="row-end">
            {p.offset !== undefined && placeTime(p, clock)}
            {p.unavailable ? (
              <span className="muted">Unavailable</span>
            ) : (
              <>
                {" "}
                {weatherEmoji(p)} {p.temperature}°
              </>
            )}
          </span>
        </div>
      ))}
    </section>
  );
}

export default function Overview({
  state,
  resources,
  filter,
  clock,
  weather,
  widgets,
  busy,
  open,
  openItem,
  create,
  complete,
  canComplete,
  extra,
}: {
  state: Bootstrap;
  /** Items left after the member chips and search. */
  resources: Resource[];
  filter: string;
  clock: Date;
  weather: Weather | null;
  widgets: string[];
  busy: boolean;
  open: (page: string) => void;
  openItem: (r: Resource) => void;
  create?: (kind: string) => void;
  complete: (r: Resource) => void;
  canComplete: (r: Resource) => boolean;
  /** Cards for modules outside the main layout (lists, notes, …). */
  extra: (module: string) => ReactNode;
}) {
  const shown = { ...state, resources },
    entries = todayEntries(shown, clock),
    today = householdDate(clock, state.household.settings.timezone || "UTC"),
    member = (id?: string) => state.members.find((m) => m.id === id);

  const cards: Record<string, () => ReactNode> = {
    chores: () => {
      const chores = choresToday(shown, clock);
      return (
        <Card
          key="chores"
          module="chores"
          title="Chores today"
          open={open}
          note={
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
              person={member(r.data.assignee)}
              disabled={busy || !canComplete(r)}
              detail={timeText(r)}
              onDone={() => complete(r)}
            />
          ))}
          {!chores.length && <p className="muted">No chores for today.</p>}
        </Card>
      );
    },
    meals: () => {
      const meals = dinnersOn(state.resources, today);
      return (
        <Card key="meals" module="meals" title="Tonight" open={open}>
          {meals.map((r) => {
            const cook = member(r.data.assignee);
            return (
              <div className="overview-row" key={r.id}>
                <strong>
                  <span aria-hidden="true">{emojiFor(r)}</span> {r.data.title}
                </strong>
                {cook && (
                  <span className="row-end muted">
                    {cook.name} cooking <Faces members={[cook]} size="small" />
                  </span>
                )}
              </div>
            );
          })}
          {!meals.length && (
            <div className="overview-row">
              <span className="muted">Nothing planned yet.</span>
              {create && (
                <button className="row-end" onClick={() => create("meal")}>
                  Plan a meal
                </button>
              )}
            </div>
          )}
        </Card>
      );
    },
    packages: () => {
      const { active } = packageLists(resources, today);
      return (
        <Card key="packages" module="packages" title="Packages" open={open}>
          {active.slice(0, 4).map((r) => (
            <div className="overview-row" key={r.id}>
              <strong>
                <span aria-hidden="true">{emojiFor(r)}</span> {r.data.title}
              </strong>
              <span className="row-end muted">
                {PACKAGE_STATUS[statusOf(r)]}
              </span>
            </div>
          ))}
          {active.length > 4 && (
            <p className="muted">{active.length - 4} more</p>
          )}
          {!active.length && <p className="muted">Nothing on the way.</p>}
        </Card>
      );
    },
    rewards: () => {
      const children = state.members.filter(
          (m) =>
            m.role === "child" && (filter === "everyone" || m.id === filter),
        ),
        costs = state.resources
          .filter((r) => r.kind === "reward")
          .map((r) => Number(r.data.cost || 1))
          .sort((a, b) => a - b);
      return (
        <Card key="rewards" module="rewards" title="Stars" open={open}>
          {children.map((m) => (
            <StarRow
              key={m.id}
              member={m}
              stars={Number(
                state.balances.find((b) => b.id === m.id)?.balance || 0,
              )}
              costs={costs}
            />
          ))}
          {!children.length && (
            <p className="muted">
              {filter === "everyone"
                ? "Add a child to start collecting stars."
                : "Stars are for children."}
            </p>
          )}
        </Card>
      );
    },
  };
  // The columns are sized to fit one screen, so further cards go below them.
  const main = ["chores", "meals", "rewards"],
    stack = widgets.filter((m) => main.includes(m)),
    others = widgets.filter((m) => !main.includes(m) && m !== "calendar");

  return (
    <>
      <div className="overview-grid">
        {widgets.includes("calendar") && (
          <Card
            module="calendar"
            title="Today"
            note={<small className="muted">clears as you go</small>}
          >
            {entries.map((entry) => (
              <TodayEntry
                key={entry.resource.id}
                entry={entry}
                members={state.members}
                onOpen={() => openItem(entry.resource)}
              />
            ))}
            {!entries.length && <p className="muted">All done for today.</p>}
          </Card>
        )}
        <div className="overview-stack">
          <WeatherCard
            weather={weather}
            clock={clock}
            setLocation={
              state.me?.role === "admin" ? () => open("preferences") : undefined
            }
          />
          {stack.map((m) => cards[m]())}
        </div>
      </div>
      {others.length > 0 && (
        <div className="overview-extra">
          {others.map((m) => cards[m]?.() ?? extra(m))}
        </div>
      )}
    </>
  );
}
