import { useState } from "react";
import type { Member, Resource } from "./types";

/** Lets an adult say who an event from a connected calendar is for. */
export default function EventPeople({
  event,
  members,
  onSave,
}: {
  event: Resource;
  members: Member[];
  onSave: (participants: string[]) => Promise<void>;
}) {
  const saved = event.data.participants || [],
    [chosen, setChosen] = useState(saved),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    changed =
      chosen.length !== saved.length ||
      chosen.some((id) => !saved.includes(id));
  async function save(participants: string[]) {
    setBusy(true);
    setError("");
    try {
      await onSave(participants);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <fieldset className="event-for" disabled={busy}>
      <legend>Who is this for?</legend>
      <div className="view-chips">
        {members.map((m) => (
          <button
            type="button"
            className="chip"
            key={m.id}
            aria-pressed={chosen.includes(m.id)}
            onClick={() =>
              setChosen((now) =>
                now.includes(m.id)
                  ? now.filter((id) => id !== m.id)
                  : [...now, m.id],
              )
            }
          >
            {m.name}
          </button>
        ))}
      </div>
      <p className="fine">
        Only changes this app, not the connected calendar. A repeating event
        changes every time it appears.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {changed && chosen.length > 0 && (
        <button type="button" onClick={() => void save(chosen)}>
          Save people
        </button>
      )}
      {event.data.peopleChosen && (
        <button type="button" className="quiet" onClick={() => void save([])}>
          Choose automatically
        </button>
      )}
    </fieldset>
  );
}
