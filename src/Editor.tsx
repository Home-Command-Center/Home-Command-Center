import { useEffect, useRef, useState } from "react";
import type { MealSlot, Member, Resource, ResourceData } from "./types";
import { allDayFields, formDays } from "./allDay";
import { dayName } from "./today";
import { CARRIERS, PACKAGE_STATUS, type PackageStatus } from "./packages";
import StepsEditor from "./StepsEditor";
import { automaticEmoji, emojiChoices } from "./emoji";
type Props = {
  kind: string;
  item?: Resource;
  /** Starting values for a new item, such as the meal slot that was tapped. */
  preset?: Partial<ResourceData>;
  members: Member[];
  ownerId: string;
  onClose: () => void;
  onSave: (
    data: ResourceData,
    visibility: "private" | "household",
    shares?: Record<string, "view" | "edit">,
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
  package: "package",
};
/** What a date-and-time input shows for a saved moment. */
const localTime = (value?: string) =>
  value
    ? new Date(Date.parse(value) - new Date(value).getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
    : "";
export default function Editor({
  kind,
  item,
  preset,
  members,
  ownerId,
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
        ...(kind === "meal" ? { slot: "dinner" } : {}),
        ...(kind === "package" ? { status: "ordered" } : {}),
        ...preset,
      },
    ),
    [visibility, setVisibility] = useState<"private" | "household">(
      item?.visibility ||
        (["note", "list"].includes(kind) ? "private" : "household"),
    ),
    [sharingMode, setSharingMode] = useState(
      visibility === "household"
        ? "household"
        : Object.keys(item?.shares || {}).length
          ? "selected"
          : "private",
    ),
    [shares, setShares] = useState<Record<string, "view" | "edit">>(
      item?.shares || {},
    ),
    [steps, setSteps] = useState(item?.data.steps || []),
    [allDay, setAllDay] = useState(!!data.allDay),
    [days, setDays] = useState(() => formDays(data)),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    // A new event starts now or later; an old one can still be corrected.
    [earliest] = useState(() =>
      item ? undefined : localTime(new Date().toISOString()),
    );
  useEffect(() => {
    dialog.current?.showModal();
    const d = dialog.current;
    return () => d?.close();
  }, []);
  const field = <K extends keyof ResourceData>(
    key: K,
    value: ResourceData[K],
  ) => setData((d) => ({ ...d, [key]: value }));
  // Moving the start past the end moves the end too, keeping the length.
  function setStart(value: string) {
    const start = value ? new Date(value).toISOString() : "";
    setData((d) => {
      const from = Date.parse(d.start || ""),
        until = Date.parse(d.end || ""),
        to = Date.parse(start);
      if (!(until < to)) return { ...d, start };
      const length = until > from ? until - from : 3600000;
      return { ...d, start, end: new Date(to + length).toISOString() };
    });
  }
  function switchAllDay(on: boolean) {
    setAllDay(on);
    if (on) setDays(formDays(data));
    // An event saved as all day has no hours yet.
    else if (data.allDay || !data.start) {
      const at = (hour: string) =>
        new Date(`${days.first}T${hour}:00`).toISOString();
      setData((d) => ({
        ...d,
        allDay: false,
        start: at("09:00"),
        end: at("10:00"),
      }));
    }
  }
  async function submit() {
    // Also checked by the server, but offline changes only reach it later.
    if (data.repeat === "days" && !data.days?.length) {
      setError("Pick at least one day.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(
        {
          ...data,
          ...(["event", "reminder"].includes(kind)
            ? allDay
              ? allDayFields(days.first, days.last)
              : { allDay: undefined, date: undefined }
            : {}),
          ...(kind === "routine"
            ? {
                steps,
              }
            : {}),
        },
        visibility,
        sharingMode === "selected" ? shares : {},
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
        <fieldset className="emoji-picker">
          <legend>Picture</legend>
          <button
            type="button"
            aria-pressed={!data.emoji}
            title="Pick automatically from the title"
            onClick={() => field("emoji", "")}
          >
            <span aria-hidden="true">
              {automaticEmoji({ kind, data: { ...data, emoji: undefined } })}
            </span>
            Auto
          </button>
          {(emojiChoices[kind] || []).map((e) => (
            <button
              type="button"
              key={e}
              aria-pressed={data.emoji === e}
              aria-label={"Use " + e}
              onClick={() => field("emoji", e)}
            >
              {e}
            </button>
          ))}
        </fieldset>
        {[
          "note",
          "event",
          "reminder",
          "chore",
          "meal",
          "reward",
          "package",
        ].includes(kind) && (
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
            {(kind === "event" || allDay) && (
              <label className="toggle">
                <input
                  type="checkbox"
                  checked={allDay}
                  onChange={(e) => switchAllDay(e.target.checked)}
                />
                All day
              </label>
            )}
            {allDay ? (
              <div className="form-grid">
                <label>
                  First day
                  <input
                    required
                    type="date"
                    value={days.first}
                    min={earliest?.slice(0, 10)}
                    onChange={(e) => {
                      const first = e.target.value;
                      setDays((d) => ({
                        first,
                        last: d.last < first ? first : d.last,
                      }));
                    }}
                  />
                </label>
                <label>
                  Last day
                  <input
                    required
                    type="date"
                    value={days.last}
                    min={days.first || earliest?.slice(0, 10)}
                    onChange={(e) =>
                      setDays((d) => ({ ...d, last: e.target.value }))
                    }
                  />
                </label>
              </div>
            ) : (
              <div className="form-grid">
                <label>
                  Starts
                  <input
                    required
                    type="datetime-local"
                    value={localTime(data.start)}
                    min={earliest}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </label>
                <label>
                  Ends
                  <input
                    type="datetime-local"
                    min={localTime(data.start) || earliest}
                    value={localTime(data.end)}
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
            )}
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
                  onChange={(e) => {
                    field("repeat", e.target.value);
                    // An older one-time item can hold a full date as its time.
                    if (
                      e.target.value === "days" &&
                      !/^\d{2}:\d{2}$/.test(data.due || "")
                    )
                      field("due", "");
                  }}
                >
                  <option value="daily">Every day</option>
                  <option value="days">On certain days</option>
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
            {data.repeat === "days" && (
              <fieldset className="weekday-picker">
                <legend>Which days?</legend>
                <div className="view-chips">
                  {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                    const on = !!data.days?.includes(day);
                    return (
                      <button
                        type="button"
                        className="chip"
                        key={day}
                        aria-label={dayName(day, "long")}
                        aria-pressed={on}
                        onClick={() =>
                          field(
                            "days",
                            on
                              ? data.days!.filter((d) => d !== day)
                              : [...(data.days || []), day].sort(),
                          )
                        }
                      >
                        {dayName(day)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}
          </>
        )}
        {kind === "routine" && (
          <StepsEditor initial={steps} onChange={setSteps} />
        )}
        {kind === "meal" && (
          <>
            <div className="form-grid">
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
                Meal
                <select
                  value={data.slot || "dinner"}
                  onChange={(e) => field("slot", e.target.value as MealSlot)}
                >
                  <option value="breakfast">Breakfast</option>
                  <option value="lunch">Lunch</option>
                  <option value="dinner">Dinner</option>
                </select>
              </label>
            </div>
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
        {["chore", "routine"].includes(kind) && (
          <label>
            Due time
            <input
              type="time"
              value={data.due || ""}
              onChange={(e) => field("due", e.target.value)}
            />
            <span className="fine">
              Optional. Finishing early or late is fine; unfinished tasks show
              as overdue after this time.
            </span>
          </label>
        )}
        {kind === "package" && (
          <>
            <div className="form-grid">
              <label>
                Who is it for?
                <select
                  value={data.assignee || ""}
                  onChange={(e) => field("assignee", e.target.value)}
                >
                  <option value="">The household</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Status
                <select
                  value={data.status}
                  onChange={(e) =>
                    field("status", e.target.value as PackageStatus)
                  }
                >
                  {Object.entries(PACKAGE_STATUS).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Carrier
                <input
                  list="carriers"
                  maxLength={60}
                  value={data.carrier || ""}
                  onChange={(e) => field("carrier", e.target.value)}
                />
                <datalist id="carriers">
                  {CARRIERS.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </label>
              <label>
                Tracking number
                <input
                  maxLength={80}
                  autoComplete="off"
                  value={data.tracking || ""}
                  onChange={(e) => field("tracking", e.target.value)}
                />
              </label>
            </div>
            <label>
              Expected on
              <input
                type="date"
                value={data.expected || ""}
                onChange={(e) => field("expected", e.target.value)}
              />
            </label>
          </>
        )}
        {["note", "list", "package"].includes(kind) && (
          <label>
            Who can see this?
            <select
              value={sharingMode}
              disabled={!!item && item.owner_id !== ownerId}
              onChange={(e) => {
                setSharingMode(e.target.value);
                setVisibility(
                  e.target.value === "household" ? "household" : "private",
                );
              }}
            >
              <option value="private">Only me</option>
              <option value="selected">Selected people</option>
              <option value="household">Everyone in the household</option>
            </select>
            <span className="fine">
              {kind === "package"
                ? "For a surprise, choose “Only me”. It then stays off shared screens too."
                : "Private notes and lists use account permissions. Use the vault for content encrypted against database access."}
            </span>
          </label>
        )}
        {["list", "note", "package"].includes(kind) &&
          sharingMode === "selected" && (
            <fieldset>
              <legend>Share with selected people</legend>
              {members
                .filter((m) => m.id !== item?.owner_id)
                .map((m) => (
                  <label className="setting-row" key={m.id}>
                    <span>{m.name}</span>
                    <select
                      aria-label={"Access for " + m.name}
                      disabled={!!item && item.owner_id !== ownerId}
                      value={shares[m.id] || "none"}
                      onChange={(e) =>
                        setShares((current) => {
                          const next = { ...current };
                          if (e.target.value === "none") delete next[m.id];
                          else next[m.id] = e.target.value as "view" | "edit";
                          return next;
                        })
                      }
                    >
                      <option value="none">Not shared</option>
                      <option value="view">Can view</option>
                      <option value="edit">Can edit</option>
                    </select>
                  </label>
                ))}
            </fieldset>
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
