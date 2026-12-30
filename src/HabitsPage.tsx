import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Bootstrap } from "./types";
import { request } from "./api";
import { daysIn, movePeriod, periodLabel } from "./calendar";
import { ask } from "./ConfirmDialog";
import HabitCard, { habitEmoji } from "./HabitCard";
import HabitForm from "./HabitForm";
import {
  DAY_STATES,
  scheduleText,
  type HabitBoard,
  type OwnHabit,
} from "./habits";
import Menu from "./Menu";
import PeriodNav from "./PeriodNav";

function Message({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-symbol" aria-hidden="true">
        🌱
      </span>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Your habits and the ones others share. They are loaded here and nowhere
 *  else, and never saved on the device. */
export default function HabitsPage({
  state,
  offline,
  today,
  notify,
}: {
  state: Bootstrap;
  offline: boolean;
  /** The household's date, so the page moves on when a new day starts. */
  today: string;
  notify: (message: string) => void;
}) {
  const [data, setData] = useState<HabitBoard | null>(null),
    [view, setView] = useState<"week" | "month">("week"),
    // Empty follows today.
    [date, setDate] = useState(""),
    [problem, setProblem] = useState(""),
    [error, setError] = useState(""),
    [form, setForm] = useState<{ habit: OwnHabit } | "new" | "suggest" | null>(
      null,
    ),
    // Counts loads, so an answer that comes late cannot undo a newer one.
    latest = useRef(0),
    working = useRef(false),
    // A child with only a PIN has no account of their own.
    personal =
      state.sessionKind === "personal" &&
      !!state.me &&
      (state.me.role !== "child" || !!state.me.email),
    ready = personal && !offline,
    shownDate = date || today;
  async function load() {
    const turn = ++latest.current;
    try {
      const next = await request<HabitBoard>(
        `/habits?view=${view}&date=${shownDate}`,
      );
      if (turn !== latest.current) return;
      setData(next);
      setProblem("");
    } catch (e) {
      if (turn !== latest.current) return;
      setProblem((e as Error).message);
    }
  }
  useEffect(() => {
    if (!ready) return;
    void load();
    const again = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", again);
    return () => {
      latest.current++;
      document.removeEventListener("visibilitychange", again);
    };
  }, [ready, view, shownDate]);

  /** One change at a time; the buttons stay usable so focus is not lost. */
  async function change(work: () => Promise<unknown>, message = "") {
    if (working.current) return;
    working.current = true;
    setError("");
    try {
      await work();
      if (message) notify(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      working.current = false;
      await load();
    }
  }
  const step = (
    habit: { id: string; version: number },
    action: string,
    message: string,
  ) =>
    void change(
      () =>
        request(`/habits/${habit.id}/${action}`, "POST", {
          version: habit.version,
        }),
      message,
    );

  if (!personal)
    return (
      <Message title="Habits stay on your own devices">
        This screen is shared, so habits are not shown here. Open them on your
        own phone or computer, signed in with your email and password.
      </Message>
    );
  if (offline)
    return (
      <Message title="Reconnect to see your habits">
        Habits are private, so they are not saved on this device.
      </Message>
    );
  if (!data)
    return problem ? (
      <Message
        title="Your habits could not be loaded"
        action={<button onClick={() => void load()}>Try again</button>}
      >
        {problem}
      </Message>
    ) : (
      <p className="muted" role="status">
        Loading your habits…
      </p>
    );

  const name = (id: string | null) =>
      state.members.find((m) => m.id === id)?.name || "someone",
    mine = data.mine.filter((h) => h.status !== "archived"),
    archived = data.mine.filter((h) => h.status === "archived"),
    month = view === "month" ? shownDate.slice(0, 7) : undefined,
    menu = (h: OwnHabit) => (
      <Menu
        label="⋯"
        ariaLabel={"Options for " + h.title}
        className="quiet item-menu"
        options={[
          { kind: "edit", label: "Edit", emoji: "✏️" },
          h.status === "paused"
            ? { kind: "resume", label: "Resume", emoji: "▶️" }
            : { kind: "pause", label: "Pause", emoji: "⏸️" },
          { kind: "archive", label: "Archive", emoji: "📦" },
        ]}
        onPick={async (kind) => {
          if (kind === "edit") setForm({ habit: h });
          else if (kind === "pause")
            step(h, "pause", "Paused. Your streak waits for you.");
          else if (kind === "resume") step(h, "resume", "Welcome back!");
          else if (
            await ask({
              title: `Archive “${h.title}”?`,
              body: "It leaves your board and stops counting days. Its history stays, and you can bring it back.",
              action: "Archive",
            })
          )
            step(h, "archive", "Habit archived.");
        }}
      />
    );
  return (
    <div className="habits">
      <div className="calendar-bar">
        <div className="view-chips" role="group" aria-label="Board">
          {(["week", "month"] as const).map((v) => (
            <button
              key={v}
              className="chip"
              aria-pressed={view === v}
              onClick={() => setView(v)}
            >
              {v === "week" ? "Week" : "Month"}
            </button>
          ))}
        </div>
        <PeriodNav
          label={periodLabel(view, shownDate)}
          unit={view}
          date={shownDate}
          today={
            daysIn(view, shownDate).includes(today) &&
            (!month || today.startsWith(month))
              ? undefined
              : today
          }
          onMove={(by) => setDate(movePeriod(view, shownDate, by))}
          onDate={(day) => setDate(day === today ? "" : day)}
        />
        <div className="habit-actions">
          {data.people.length > 0 && (
            <button onClick={() => setForm("suggest")}>Suggest a habit</button>
          )}
          <button className="primary" onClick={() => setForm("new")}>
            ＋ New habit
          </button>
        </div>
      </div>
      {(error || problem) && (
        <div className="error" role="alert">
          {error || problem}
          <button
            className="quiet"
            aria-label="Dismiss error"
            onClick={() => {
              setError("");
              setProblem("");
            }}
          >
            ×
          </button>
        </div>
      )}
      {data.suggestions.length > 0 && (
        <section className="panel module-card habit-section">
          <div className="card-head">
            <h2>Suggested for you</h2>
          </div>
          <p className="muted">
            Nothing is tracked unless you start it. Then it is yours to change.
          </p>
          {data.suggestions.map((s) => (
            <div className="overview-row habit-row" key={s.id}>
              <span className="reward-name">
                <span className="emoji" aria-hidden="true">
                  {habitEmoji(s)}
                </span>{" "}
                {s.title}
                <small>
                  {scheduleText(s.schedule)} · from {name(s.suggested_by)}
                </small>
              </span>
              <span className="row-end">
                <button
                  aria-label={`No thanks to ${s.title}`}
                  onClick={() => step(s, "decline", "Suggestion declined.")}
                >
                  No thanks
                </button>
                <button
                  className="primary"
                  aria-label={`Start ${s.title}`}
                  onClick={() => step(s, "accept", "It’s yours. Enjoy!")}
                >
                  Start
                </button>
              </span>
            </div>
          ))}
        </section>
      )}
      {mine.length > 0 ? (
        <div className="page-columns">
          {mine.map((h) => (
            <HabitCard
              key={h.id}
              habit={h}
              today={data.today}
              month={month}
              note={h.shared ? "Shared with the household" : "Only you"}
              menu={menu(h)}
              recent={h.recent}
              onCheck={(day, value) =>
                void change(() =>
                  request(`/habits/${h.id}/check`, "PUT", {
                    day,
                    state: value,
                  }),
                )
              }
            />
          ))}
        </div>
      ) : (
        <Message
          title="Start with something small"
          action={
            <button className="primary" onClick={() => setForm("new")}>
              Add your first habit
            </button>
          }
        >
          A walk, a page, a glass of water. Only you see it, unless you decide
          to share.
        </Message>
      )}
      {data.shared.length > 0 && (
        <section className="habit-section">
          <h2>Shared by your family</h2>
          <div className="page-columns">
            {data.shared.map((h) => (
              <HabitCard
                key={h.id}
                habit={h}
                today={data.today}
                month={month}
                note={name(h.owner_id)}
              />
            ))}
          </div>
        </section>
      )}
      {(mine.length > 0 || data.shared.length > 0) && (
        <p className="habit-legend">
          {(["done", "skipped", "missed", "open", "paused"] as const).map(
            (s) => (
              <span key={s}>
                <b aria-hidden="true">{DAY_STATES[s].sign}</b>{" "}
                {DAY_STATES[s].label}
              </span>
            ),
          )}
          <span>
            <b aria-hidden="true">·</b> Nothing planned or checked in
          </span>
        </p>
      )}
      {data.sent.length > 0 && (
        <section className="panel module-card habit-section">
          <div className="card-head">
            <h2>Waiting for an answer</h2>
          </div>
          {data.sent.map((s) => (
            <div className="overview-row" key={s.id}>
              <span className="reward-name">
                <span className="emoji" aria-hidden="true">
                  {habitEmoji(s)}
                </span>{" "}
                {s.title}
                <small>For {name(s.owner_id)}</small>
              </span>
            </div>
          ))}
        </section>
      )}
      {archived.length > 0 && (
        <details className="habit-archive">
          <summary>Archived habits ({archived.length})</summary>
          {archived.map((h) => (
            <div className="overview-row" key={h.id}>
              <span className="reward-name">
                <span className="emoji" aria-hidden="true">
                  {habitEmoji(h)}
                </span>{" "}
                {h.title}
              </span>
              <button
                className="row-end"
                aria-label={"Bring back " + h.title}
                onClick={() => step(h, "restore", "Habit is back.")}
              >
                Bring back
              </button>
            </div>
          ))}
        </details>
      )}
      {form && (
        <HabitForm
          habit={typeof form === "object" ? form.habit : undefined}
          people={form === "suggest" ? data.people : undefined}
          onClose={() => setForm(null)}
          onStale={(message) => {
            setForm(null);
            setError(message);
            void load();
          }}
          onSaved={(message) => {
            setForm(null);
            notify(message);
            void load();
          }}
        />
      )}
    </div>
  );
}
