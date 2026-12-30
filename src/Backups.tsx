import { useEffect, useState } from "react";
import { request } from "./api";
import { Pill } from "./SharedComponents";

type Settings = {
  frequency: "off" | "daily" | "weekly";
  hour: number;
  weekday: number;
  keep: number;
};
type Status = {
  settings: Settings;
  available: boolean;
  reason: string | null;
  running: boolean;
  problem: string | null;
  lastSuccess: { at: string; size: number; file: string } | null;
  lastError: { at: string; message: string } | null;
  files: { file: string; at: string; size: number }[];
};
const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const size = (bytes: number) =>
  bytes < 1e6
    ? Math.max(1, Math.round(bytes / 1e3)) + " KB"
    : (bytes / 1e6).toFixed(1) + " MB";
const hour = (h: number) =>
  new Date(2000, 0, 1, h).toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });

export default function Backups({
  timezone,
  suggest = false,
  onSchedule,
}: {
  timezone: string;
  /** Starts the form at "every day" while nothing is chosen yet. */
  suggest?: boolean;
  /** Says whether a schedule is really saved, not just filled in. */
  onSchedule?: (on: boolean) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null),
    [form, setForm] = useState<Settings | null>(null),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(""),
    [busy, setBusy] = useState(false);
  const when = (at: string) =>
    new Date(at).toLocaleString([], {
      timeZone: timezone,
      dateStyle: "medium",
      timeStyle: "short",
    });
  useEffect(() => {
    request<Status>("/admin/backups")
      .then((s) => {
        setStatus(s);
        setForm(
          suggest && s.available && s.settings.frequency === "off"
            ? { ...s.settings, frequency: "daily" }
            : s.settings,
        );
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (status) onSchedule?.(status.settings.frequency !== "off");
  }, [status]);
  // A backup carries on in the server, so keep asking until it is finished.
  useEffect(() => {
    if (!status?.running) return;
    const timer = setTimeout(
      () =>
        request<Status>("/admin/backups")
          .then(setStatus)
          .catch((e) => {
            setError(e.message);
            setStatus({ ...status, running: false });
          }),
      1500,
    );
    return () => clearTimeout(timer);
  }, [status]);
  async function run(fn: () => Promise<Status>, message = "") {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      setStatus(await fn());
      setSaved(message);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel module-card backups-card">
      <div className="card-head">
        <h2>Backups</h2>
        {status && (
          <Pill>
            {status.running
              ? "Backing up…"
              : status.problem || !status.available
                ? "Needs attention"
                : status.settings.frequency === "off"
                  ? "Off"
                  : "On"}
          </Pill>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {status && !status.available && (
        <p className="error" role="alert">
          {status.reason}
        </p>
      )}
      {status?.available &&
        !status.running &&
        (status.problem || status.lastError) && (
          <p className="error" role="alert">
            {status.lastError
              ? `The backup on ${when(status.lastError.at)} did not work. ${status.lastError.message}`
              : status.problem}
          </p>
        )}
      {status && (
        <div className="overview-row">
          <span className="reward-name">
            Last good backup
            <small>
              {status.lastSuccess
                ? `${when(status.lastSuccess.at)} · ${size(status.lastSuccess.size)}`
                : "None yet"}
            </small>
          </span>
          <button
            type="button"
            disabled={busy || status.running || !status.available}
            onClick={() =>
              void run(() => request<Status>("/admin/backups/run", "POST", {}))
            }
          >
            {status.running ? "Backing up…" : "Back up now"}
          </button>
        </div>
      )}
      {form && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () => request<Status>("/admin/backups", "PUT", form),
              "Backup schedule saved.",
            );
          }}
        >
          <div className="backup-fields">
            <label>
              How often
              <select
                value={form.frequency}
                onChange={(e) =>
                  setForm({
                    ...form,
                    frequency: e.target.value as Settings["frequency"],
                  })
                }
              >
                <option value="off">Off</option>
                <option value="daily">Every day</option>
                <option value="weekly">Every week</option>
              </select>
            </label>
            {form.frequency === "weekly" && (
              <label>
                Day
                <select
                  value={form.weekday}
                  onChange={(e) =>
                    setForm({ ...form, weekday: Number(e.target.value) })
                  }
                >
                  {DAYS.map((d, i) => (
                    <option key={d} value={i}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {form.frequency !== "off" && (
              <>
                <label>
                  Time
                  <select
                    value={form.hour}
                    onChange={(e) =>
                      setForm({ ...form, hour: Number(e.target.value) })
                    }
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {hour(h)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Backups to keep
                  <input
                    type="number"
                    min={1}
                    max={90}
                    required
                    value={form.keep || ""}
                    onChange={(e) =>
                      setForm({ ...form, keep: Number(e.target.value) })
                    }
                  />
                </label>
              </>
            )}
          </div>
          <button className="primary" disabled={busy}>
            Save backup schedule
          </button>
          {saved && <p role="status">✓ {saved}</p>}
        </form>
      )}
      {status && status.files.length > 0 && (
        <details>
          <summary>
            {status.files.length === 1
              ? "1 backup kept"
              : `${status.files.length} backups kept`}
          </summary>
          <ul className="backup-files">
            {status.files.map((f) => (
              <li key={f.file}>
                {when(f.at)} · {size(f.size)}
                <small>{f.file}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="fine">
        Backups stay on this machine, so they do not survive a failed disk,
        theft or fire. Copy them somewhere else too, and keep the server’s
        secrets file apart from them. docs/OPERATIONS.md explains both, and how
        to restore.
      </p>
    </section>
  );
}
