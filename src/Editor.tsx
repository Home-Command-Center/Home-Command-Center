import { useEffect, useRef, useState } from "react";
import type { Member, Resource, ResourceData } from "./types";
type Props = {
  kind: string;
  item?: Resource;
  members: Member[];
  onClose: () => void;
  onSave: (
    data: ResourceData,
    visibility: "private" | "household",
  ) => Promise<void>;
};
const titles: Record<string, string> = {
  event: "event",
  reminder: "reminder",
  routine: "routine",
  chore: "chore",
  meal: "meal",
  list: "list",
  note: "note",
  reward: "reward",
};
export default function Editor({
  kind,
  item,
  members,
  onClose,
  onSave,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null),
    [data, setData] = useState<ResourceData>(
      item?.data || {
        title: "",
        stars: 1,
        repeat: "daily",
        cost: 10,
        date: new Date().toLocaleDateString("en-CA"),
        items: [],
        steps: [],
        participants: [],
      },
    ),
    [visibility, setVisibility] = useState<"private" | "household">(
      item?.visibility ||
        (["note", "list"].includes(kind) ? "private" : "household"),
    ),
    [steps, setSteps] = useState((item?.data.steps || []).join("\n")),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
    const d = dialog.current;
    return () => d?.close();
  }, []);
  const field = <K extends keyof ResourceData>(
    key: K,
    value: ResourceData[K],
  ) => setData((d) => ({ ...d, [key]: value }));
  async function submit() {
    setBusy(true);
    setError("");
    try {
      await onSave(
        {
          ...data,
          ...(kind === "routine"
            ? {
                steps: steps
                  .split("\n")
                  .map((s) => s.trim())
                  .filter(Boolean),
              }
            : {}),
        },
        visibility,
      );
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <form
        className="editor stack"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="section-heading">
          <div>
            <span className="kicker">MAKE IT YOURS</span>
            <h2>
              {item ? "Edit" : "New"} {titles[kind]}
            </h2>
          </div>
          <button type="button" aria-label="Close editor" onClick={onClose}>
            ×
          </button>
        </div>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <label>
          Title
          <input
            autoFocus
            required
            maxLength={300}
            value={data.title}
            onChange={(e) => field("title", e.target.value)}
          />
        </label>
        {["note", "event", "reminder", "chore", "meal", "reward"].includes(
          kind,
        ) && (
          <label>
            {kind === "note" ? "Note" : "Details"}
            <textarea
              rows={kind === "note" ? 8 : 3}
              value={data.body || ""}
              onChange={(e) => field("body", e.target.value)}
            />
          </label>
        )}
        {["event", "reminder"].includes(kind) && (
          <>
            <div className="form-grid">
              <label>
                Starts
                <input
                  required
                  type="datetime-local"
                  value={
                    data.start
                      ? new Date(
                          Date.parse(data.start) -
                            new Date(data.start).getTimezoneOffset() * 60000,
                        )
                          .toISOString()
                          .slice(0, 16)
                      : ""
                  }
                  onChange={(e) =>
                    field(
                      "start",
                      e.target.value
                        ? new Date(e.target.value).toISOString()
                        : "",
                    )
                  }
                />
              </label>
              <label>
                Ends
                <input
                  type="datetime-local"
                  value={
                    data.end
                      ? new Date(
                          Date.parse(data.end) -
                            new Date(data.end).getTimezoneOffset() * 60000,
                        )
                          .toISOString()
                          .slice(0, 16)
                      : ""
                  }
                  onChange={(e) =>
                    field(
                      "end",
                      e.target.value
                        ? new Date(e.target.value).toISOString()
                        : "",
                    )
                  }
                />
              </label>
            </div>
            <label>
              Location
              <input
                value={data.location || ""}
                onChange={(e) => field("location", e.target.value)}
              />
            </label>
            <fieldset>
              <legend>Include family members</legend>
              {members.map((m) => (
                <label className="toggle" key={m.id}>
                  <input
                    type="checkbox"
                    checked={data.participants?.includes(m.id) || false}
                    onChange={(e) =>
                      field(
                        "participants",
                        e.target.checked
                          ? [...(data.participants || []), m.id]
                          : (data.participants || []).filter(
                              (id) => id !== m.id,
                            ),
                      )
                    }
                  />
                  {m.name}
                </label>
              ))}
            </fieldset>
            <p className="fine">
              Saved to the household calendar. External delivery requires a
              configured calendar provider.
            </p>
          </>
        )}
        {["chore", "routine"].includes(kind) && (
          <>
            <label>
              Assigned to
              <select
                value={data.assignee || ""}
                onChange={(e) => field("assignee", e.target.value)}
              >
                <option value="">Anyone in the household</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="form-grid">
              <label>
                Repeats
                <select
                  value={data.repeat}
                  onChange={(e) => field("repeat", e.target.value)}
                >
                  <option value="daily">Every day</option>
                  <option value="weekly">Every week</option>
                  <option value="once">One time</option>
                </select>
              </label>
              <label>
                Stars per completion
                <input
                  type="number"
                  min="0"
                  max="100"
                  required
                  value={data.stars}
                  onChange={(e) => field("stars", Number(e.target.value))}
                />
              </label>
            </div>
          </>
        )}
        {kind === "routine" && (
          <label>
            Steps (one per line)
            <textarea
              required
              rows={6}
              value={steps}
              onChange={(e) => setSteps(e.target.value)}
              placeholder={"Get dressed\nBrush teeth\nPack your bag"}
            />
          </label>
        )}
        {kind === "meal" && (
          <>
            <label>
              Date
              <input
                required
                type="date"
                value={data.date}
                onChange={(e) => field("date", e.target.value)}
              />
            </label>
            <label>
              Recipe / preparation notes
              <textarea
                rows={4}
                value={data.recipe || ""}
                onChange={(e) => field("recipe", e.target.value)}
              />
            </label>
          </>
        )}
        {kind === "reward" && (
          <label>
            Star cost
            <input
              required
              type="number"
              min="1"
              max="100000"
              value={data.cost}
              onChange={(e) => field("cost", Number(e.target.value))}
            />
          </label>
        )}
        {["note", "list"].includes(kind) && (
          <label>
            Who can see this?
            <select
              value={visibility}
              onChange={(e) =>
                setVisibility(e.target.value as "private" | "household")
              }
            >
              <option value="private">Only me</option>
              <option value="household">Everyone in the household</option>
            </select>
            <span className="fine">
              Private notes and lists use account permissions. Use the vault for
              content encrypted against database access.
            </span>
          </label>
        )}
        <div className="actions end">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Saving…" : "Save " + titles[kind]}
          </button>
        </div>
      </form>
    </dialog>
  );
}
