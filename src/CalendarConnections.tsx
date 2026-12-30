import { ask } from "./ConfirmDialog";
import { useEffect, useState } from "react";
import { request } from "./api";
type Calendar = {
  id: string;
  name: string;
  writable: boolean;
  visibility: "private" | "household" | "busy";
  household_writes: boolean;
  provider: string;
  synced_at: string | null;
  error: string | null;
};
export default function CalendarConnections({
  refresh,
}: {
  refresh: () => Promise<void>;
}) {
  const [calendars, setCalendars] = useState<Calendar[]>([]),
    [providers, setProviders] = useState<Record<string, boolean>>({}),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    const data = await request<{
      providers: Record<string, boolean>;
      calendars: Calendar[];
    }>("/calendars");
    setProviders(data.providers);
    setCalendars(data.calendars);
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel module-card">
      <div className="card-head">
        <h2>Your connected calendars</h2>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {["google", "microsoft"].map((provider) => (
        <div className="provider" key={provider}>
          <strong>
            {provider === "google" ? "Google Calendar" : "Microsoft / Outlook"}
          </strong>
          <p className="fine">
            {providers[provider]
              ? "Connect your own account. You choose which calendars the household can see."
              : "Server OAuth credentials are not configured yet."}
          </p>
          <div className="actions">
            <button
              disabled={!providers[provider] || busy}
              onClick={() =>
                void run(async () => {
                  const r = await request<{ url: string }>(
                    "/oauth/" + provider + "/start",
                    "POST",
                    {},
                  );
                  location.assign(r.url);
                })
              }
            >
              Connect {provider === "google" ? "Google" : "Microsoft"}
            </button>
            {calendars.some((c) => c.provider === provider) && (
              <button
                disabled={busy}
                onClick={async () => {
                  if (
                    await ask({
                      title: `Disconnect ${provider === "google" ? "Google" : "Microsoft"}?`,
                      body: "Its events disappear from this app. Your own calendar there is not changed.",
                      action: "Disconnect",
                      danger: true,
                    })
                  )
                    void run(() =>
                      request(
                        "/calendars/" + provider + "/disconnect",
                        "POST",
                        {},
                      ),
                    );
                }}
              >
                Disconnect
              </button>
            )}
          </div>
        </div>
      ))}
      <div className="provider">
        <strong>Apple iCloud / Yahoo / CalDAV</strong>
        <p className="fine">
          Connect using your calendar account and an app-specific password. Live
          provider compatibility still requires validation with your account.
        </p>
        {providers.caldav ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget,
                values = Object.fromEntries(new FormData(form));
              void run(async () => {
                await request("/calendars/caldav/connect", "POST", values);
                form.reset();
              });
            }}
          >
            <label>
              Server
              <select name="serverUrl">
                <option value="https://caldav.icloud.com">Apple iCloud</option>
                <option value="https://caldav.calendar.yahoo.com">
                  Yahoo Calendar
                </option>
              </select>
            </label>
            <label>
              Calendar username
              <input
                name="username"
                autoComplete="off"
                required
                maxLength={320}
              />
            </label>
            <label>
              App-specific password
              <input
                name="password"
                type="password"
                autoComplete="off"
                required
                maxLength={256}
              />
            </label>
            <button disabled={busy}>Connect CalDAV</button>
          </form>
        ) : (
          <p className="fine">
            Configure the server token-encryption key to enable CalDAV
            connections.
          </p>
        )}
        {calendars.some((c) => c.provider === "caldav") && (
          <button
            disabled={busy}
            onClick={async () => {
              if (
                await ask({
                  title: "Disconnect CalDAV?",
                  body: "Its events disappear from this app. Your own calendar there is not changed.",
                  action: "Disconnect",
                  danger: true,
                })
              )
                void run(() =>
                  request("/calendars/caldav/disconnect", "POST", {}),
                );
            }}
          >
            Disconnect CalDAV
          </button>
        )}
      </div>
      {calendars.map((c) => (
        <div className="connected-calendar" key={c.id}>
          <div className="section-heading">
            <strong>{c.name}</strong>
            <span className="badge">
              {c.writable ? "Read / write" : "Read only"}
            </span>
          </div>
          <label>
            Visible to
            <select
              disabled={busy}
              value={c.visibility}
              onChange={(e) =>
                void run(() =>
                  request("/calendars/" + c.id, "PATCH", {
                    visibility: e.target.value,
                    householdWrites: c.household_writes,
                  }),
                )
              }
            >
              <option value="private">Only me</option>
              <option value="household">Household · full details</option>
              <option value="busy">Household · busy times only</option>
            </select>
          </label>
          {c.writable && (
            <label className="toggle">
              <input
                type="checkbox"
                disabled={busy}
                checked={c.household_writes}
                onChange={(e) =>
                  void run(() =>
                    request("/calendars/" + c.id, "PATCH", {
                      visibility: c.visibility,
                      householdWrites: e.target.checked,
                    }),
                  )
                }
              />
              Allow household members to add events to this calendar
            </label>
          )}
          <p className="fine">
            {c.synced_at
              ? "Last refreshed " + new Date(c.synced_at).toLocaleString()
              : "Not refreshed yet"}
          </p>
          {c.error && <p className="error">{c.error}</p>}
        </div>
      ))}
      {calendars.length > 0 && (
        <button
          disabled={busy}
          className="primary"
          onClick={() =>
            void run(async () => {
              const result = await request<{ errors: string[] }>(
                "/calendars/refresh",
                "POST",
                {},
              );
              if (result.errors.length)
                throw new Error(result.errors.join(" "));
            })
          }
        >
          {busy ? "Refreshing…" : "Refresh connected calendars"}
        </button>
      )}
      <p className="fine">
        Calendar credentials are encrypted on the server. New events write
        directly where you have permission. Provider connections require live
        authorization before they can be verified.
      </p>
    </section>
  );
}
