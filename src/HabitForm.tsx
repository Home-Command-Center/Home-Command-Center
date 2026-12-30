import { useState } from "react";
import { Dialog, useSaving } from "./Achievements";
import { request, uid } from "./api";
import { weekdayNames, type OwnHabit, type Schedule } from "./habits";
import { SwitchRow } from "./SharedComponents";

/** Adds or edits your own habit, or suggests one to somebody else. */
export default function HabitForm({
  habit,
  people,
  onClose,
  onStale,
  onSaved,
}: {
  habit?: OwnHabit;
  /** Set when suggesting: everyone who can receive a suggestion. */
  people?: { id: string; name: string }[];
  onClose: () => void;
  onStale: (message: string) => void;
  onSaved: (message: string) => void;
}) {
  const { busy, problem, save } = useSaving(onStale),
    // Kept while the form is open, so sending it twice adds one habit.
    [id] = useState(uid),
    [title, setTitle] = useState(habit?.title || ""),
    [emoji, setEmoji] = useState(habit?.emoji || ""),
    [memberId, setMemberId] = useState(""),
    [shared, setShared] = useState(habit?.shared || false),
    [type, setType] = useState<Schedule["type"]>(
      habit?.schedule.type || "daily",
    ),
    [days, setDays] = useState(
      habit?.schedule.type === "days" ? habit.schedule.days : [1, 2, 3, 4, 5],
    ),
    [times, setTimes] = useState(
      habit?.schedule.type === "times" ? habit.schedule.times : 3,
    ),
    long = weekdayNames("long");
  return (
    <Dialog
      title={habit ? "Edit habit" : people ? "Suggest a habit" : "New habit"}
      onClose={onClose}
      onSubmit={() => {
        if (busy) return;
        void save(async () => {
          const body = {
            title,
            emoji: emoji.trim(),
            schedule:
              type === "days"
                ? { type, days }
                : type === "times"
                  ? { type, times }
                  : { type },
          };
          if (habit)
            await request("/habits/" + habit.id, "PATCH", {
              ...body,
              shared,
              version: habit.version,
            });
          else
            await request("/habits", "POST", {
              ...body,
              id,
              ...(people ? { memberId } : { shared }),
            });
          onSaved(
            habit
              ? "Habit saved."
              : people
                ? "Suggestion sent."
                : "Habit added. You can start today.",
          );
        });
      }}
    >
      {problem}
      {people && (
        <label>
          For
          <select
            required
            value={memberId}
            onChange={(e) => setMemberId(e.target.value)}
          >
            <option value="">Choose a person</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="habit-name">
        <label>
          Habit
          <input
            autoFocus
            required
            maxLength={120}
            placeholder="Read for ten minutes"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Emoji
          <input
            maxLength={16}
            placeholder="Auto"
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
          />
        </label>
      </div>
      <label>
        How often
        <select
          value={type}
          onChange={(e) => setType(e.target.value as Schedule["type"])}
        >
          <option value="daily">Every day</option>
          <option value="days">On certain days</option>
          <option value="times">A number of times a week</option>
        </select>
      </label>
      {type === "days" && (
        <div className="habit-weekdays" role="group" aria-label="Days">
          {weekdayNames("short").map((name, i) => {
            const day = i + 1,
              on = days.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-label={long[i]}
                aria-pressed={on}
                onClick={() =>
                  setDays(on ? days.filter((d) => d !== day) : [...days, day])
                }
              >
                {name}
              </button>
            );
          })}
        </div>
      )}
      {type === "times" && (
        <label>
          Times a week
          <select
            value={times}
            onChange={(e) => setTimes(Number(e.target.value))}
          >
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      )}
      {habit && (
        <p className="muted">
          A new schedule starts today. Earlier days stay as they are.
        </p>
      )}
      {people ? (
        <p className="muted">
          They choose whether to start. After that it is theirs alone, and you
          only see it if they share it.
        </p>
      ) : (
        <div>
          <SwitchRow
            label="Share with the household"
            checked={shared}
            onChange={setShared}
          />
          <p className="muted">
            {shared
              ? "Everyone can see this habit and all its days. Only you can change it."
              : "Only you see this habit in the app. Admins do not."}
          </p>
        </div>
      )}
      <div className="actions end">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button className="primary" disabled={busy}>
          {busy ? "Saving…" : people ? "Send suggestion" : "Save"}
        </button>
      </div>
    </Dialog>
  );
}
