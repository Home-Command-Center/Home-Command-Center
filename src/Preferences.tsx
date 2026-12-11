import { useState } from "react";
import CalendarConnections from "./CalendarConnections";
import Sessions from "./Sessions";
import {
  request,
  download,
  trusted,
  setTrusted,
  pending,
  discard,
  requestReauthentication,
  legacyDrafts,
  clearLegacyDrafts,
} from "./api";
import { MODULES, type Bootstrap } from "./types";
export default function Preferences({
  state,
  refresh,
  notify,
}: {
  state: Bootstrap;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
}) {
  const me = state.me!,
    [name, setName] = useState(state.household.name),
    [timezone, setTimezone] = useState(
      state.household.settings.timezone || "UTC",
    ),
    [legacy, setLegacy] = useState(() => legacyDrafts(me.id)),
    [enabled, setEnabled] = useState<string[]>(
      state.household.settings.modules,
    ),
    [theme, setTheme] = useState(me.preferences?.theme || "signal"),
    [widgets, setWidgets] = useState<string[]>(
      me.preferences?.widgets || [...MODULES],
    ),
    [invite, setInvite] = useState(""),
    [offline, setOffline] = useState(trusted()),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [queue, setQueue] = useState(pending());
  async function run(fn: () => Promise<unknown>, message = "Saved.") {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
      notify(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function move(i: number, direction: number) {
    const next = [...widgets],
      j = i + direction;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setWidgets(next);
  }
  return (
    <div className="settings-grid">
      {error && (
        <div className="error full" role="alert">
          {error}
        </div>
      )}
      {state.pinSession && !state.sensitiveAccess && (
        <section className="panel full">
          <h2>Shared display access</h2>
          <p>
            Your PIN opens everyday tasks. Account management, exports and
            calendar connections require your password.
          </p>
          <button
            onClick={() =>
              void run(
                () => requestReauthentication(),
                "Password confirmed for five minutes.",
              )
            }
          >
            Confirm account password
          </button>
        </section>
      )}
      <section className="panel">
        <span className="kicker">YOUR WORKSPACE</span>
        <h2>Appearance & layout</h2>
        <label>
          Theme
          <select value={theme} onChange={(e) => setTheme(e.target.value)}>
            <option value="signal">Signal · violet & graphite</option>
            <option value="daylight">Daylight · bright & blue</option>
            <option value="midnight">Midnight · dark</option>
          </select>
        </label>
        <h3>Dashboard widget order</h3>
        <p className="fine">
          Use arrows to arrange widgets. Uncheck a module to hide its dashboard
          widget.
        </p>
        {MODULES.filter((m) => !widgets.includes(m)).map((m) => (
          <button
            className="chip"
            key={m}
            onClick={() => setWidgets([...widgets, m])}
          >
            ＋ {m}
          </button>
        ))}
        {widgets.map((m, i) => (
          <div className="setting-row" key={m}>
            <label className="toggle">
              <input
                type="checkbox"
                checked
                onChange={() => setWidgets(widgets.filter((x) => x !== m))}
              />
              {m}
            </label>
            <div className="actions">
              <button
                aria-label={"Move " + m + " up"}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                ↑
              </button>
              <button
                aria-label={"Move " + m + " down"}
                disabled={i === widgets.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
            </div>
          </div>
        ))}
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            void run(() => request("/preferences", "PATCH", { theme, widgets }))
          }
        >
          Save appearance
        </button>
      </section>
      <section className="panel">
        <span className="kicker">PERSONAL DEVICE</span>
        <h2>Offline & notifications</h2>
        <label className="toggle">
          <input
            type="checkbox"
            checked={offline}
            disabled={state.sessionKind !== "personal"}
            onChange={(e) => {
              const v = e.target.checked;
              if (
                !v &&
                pending().length &&
                !confirm(
                  "Disabling offline access discards pending changes on this device. Continue?",
                )
              )
                return;
              setOffline(v);
              setTrusted(v);
              void refresh();
            }}
          />
          Trust this device for offline access
        </label>
        <p className="fine">
          Stores only household-shared data on a personal browser. Private notes
          and lists require an online connection. PIN sessions and wall displays
          cannot enable offline storage. Encrypted vaults require an online
          connection and are never cached.
        </p>
        <button
          onClick={() =>
            void run(async () => {
              if (!("Notification" in window))
                throw new Error(
                  "Notifications are unavailable in this browser.",
                );
              const p = await Notification.requestPermission();
              if (p !== "granted")
                throw new Error("Notification permission was not granted.");
            }, "Notifications enabled while this app is open.")
          }
        >
          Enable browser reminders
        </button>
        <p className="fine">
          Reminders currently appear while the app is open. Background push
          delivery is on the roadmap. HTTPS is needed for PWA installation and
          notifications on personal devices.
        </p>
        {legacy.length > 0 && (
          <div role="alert">
            <h3>Recover older drafts</h3>
            <p>
              The previous offline storage was removed because it could contain
              private data. These drafts belong to your account and are kept
              only in memory until you leave or sign out.
            </p>
            <button onClick={() => download("home-legacy-drafts.json", legacy)}>
              Export my older drafts
            </button>
            <button
              onClick={() => {
                clearLegacyDrafts(me.id);
                setLegacy([]);
              }}
            >
              Discard older drafts
            </button>
          </div>
        )}
        <h3>Pending offline changes ({queue.length})</h3>
        {queue.map((p) => (
          <div className="pending" key={p.id}>
            <span>
              {p.method} {p.path}
              <small>{p.error || "Waiting to reconnect"}</small>
            </span>
            <button onClick={() => download("home-pending-change.json", p)}>
              Export draft
            </button>
            <button
              onClick={() => {
                if (confirm("Discard this queued change?")) {
                  discard(p.id);
                  setQueue(pending());
                }
              }}
            >
              Discard
            </button>
          </div>
        ))}
        <button
          disabled={busy}
          onClick={() =>
            void run(
              () => refresh(),
              "Sync attempted. Conflicts stay in the queue for review.",
            )
          }
        >
          Sync now
        </button>
      </section>
      <section className="panel">
        <span className="kicker">YOUR ACCOUNT</span>
        <h2>Security & export</h2>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const values = Object.fromEntries(new FormData(f));
            void run(() => request("/pin", "POST", values), "PIN saved.").then(
              () => f.reset(),
            );
          }}
        >
          <label>
            Your display PIN
            <input
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="[0-9]{6,10}"
              minLength={6}
              maxLength={10}
              required
              autoComplete="new-password"
            />
          </label>
          <p className="fine">
            6–10 digits. Opens your personal dashboard from the wall display;
            the vault still needs its own password.
          </p>
          <button disabled={busy}>Set PIN</button>
        </form>
        <hr />
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const values = Object.fromEntries(new FormData(f));
            void run(
              () => request("/password", "POST", values),
              "Password updated; other sessions signed out.",
            ).then(() => f.reset());
          }}
        >
          <label>
            Current password
            <input
              name="currentPassword"
              type="password"
              required
              autoComplete="current-password"
            />
          </label>
          <label>
            New password
            <input
              name="password"
              type="password"
              required
              minLength={12}
              maxLength={256}
              autoComplete="new-password"
            />
          </label>
          <button disabled={busy}>Change password</button>
        </form>
        <hr />
        <button
          disabled={busy}
          onClick={() =>
            void run(
              async () =>
                download(
                  "home-command-center-export.json",
                  await request("/export"),
                ),
              "Your export has been downloaded.",
            )
          }
        >
          Export my accessible data
        </button>
        <p className="fine">
          Includes shared content, your private notes/lists, and your encrypted
          vault. Other members’ private content is excluded.
        </p>
      </section>
      {me.role === "admin" && state.sensitiveAccess && (
        <section className="panel">
          <span className="kicker">ADMINISTRATION</span>
          <h2>Your household</h2>
          <label>
            Household name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>
          <label>
            Household timezone
            <input
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              required
              placeholder="America/Toronto"
            />
          </label>
          <p className="fine">
            Used by the server for daily chore and routine completion dates.
          </p>
          <h3>Available modules</h3>
          {MODULES.map((m) => (
            <label className="toggle" key={m}>
              <input
                type="checkbox"
                checked={enabled.includes(m)}
                onChange={(e) =>
                  setEnabled(
                    e.target.checked
                      ? [...enabled, m]
                      : enabled.filter((x) => x !== m),
                  )
                }
              />
              {m}
            </label>
          ))}
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              void run(() =>
                request("/household", "PATCH", {
                  name,
                  modules: enabled,
                  timezone,
                }),
              )
            }
          >
            Save household
          </button>
          <hr />
          <h3>Invite a member</h3>
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () => {
                const r = await request<{ token: string }>(
                  "/invitations",
                  "POST",
                  values,
                );
                setInvite(location.origin + "/#invite=" + r.token);
              }, "Invitation created. It expires in seven days.");
            }}
          >
            <select name="role" aria-label="Invitation role">
              <option value="adult">Adult</option>
              <option value="child">Independent child account</option>
            </select>
            <button disabled={busy}>Create invite</button>
          </form>
          {invite && (
            <label>
              Share this invitation link
              <input
                readOnly
                value={invite}
                onFocus={(e) => e.target.select()}
              />
            </label>
          )}
          <h3>Member roles</h3>
          {state.members.map((m) => (
            <div className="setting-row" key={m.id}>
              <span>{m.name}</span>
              <select
                aria-label={"Role for " + m.name}
                value={m.role}
                disabled={busy}
                onChange={(e) =>
                  void run(() =>
                    request("/members/" + m.id, "PATCH", {
                      role: e.target.value,
                    }),
                  )
                }
              >
                <option value="admin">Admin</option>
                <option value="adult">Adult</option>
                <option value="child">Child</option>
              </select>
            </div>
          ))}
          <hr />
          <h3>Database backup & restore</h3>
          <p className="fine">
            Use the included backup and restore scripts on the server. Full
            database backups contain all members’ records; vault content remains
            encrypted. Store backups securely and test restores separately.
          </p>
          <code>./scripts/backup.sh</code>
        </section>
      )}
      {me.role !== "child" && state.sensitiveAccess && (
        <section className="panel">
          <span className="kicker">PARENT-MANAGED PROFILES</span>
          <h2>Add a child</h2>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget,
                values = Object.fromEntries(new FormData(f));
              void run(
                () => request("/members", "POST", values),
                "Child profile created.",
              ).then(() => f.reset());
            }}
          >
            <label>
              Name
              <input name="name" required maxLength={100} />
            </label>
            <label>
              Child PIN
              <input
                name="pin"
                type="password"
                inputMode="numeric"
                required
                pattern="[0-9]{6,10}"
                minLength={6}
                maxLength={10}
              />
            </label>
            <label>
              Profile color
              <input name="color" type="color" defaultValue="#e99866" />
            </label>
            <button className="primary" disabled={busy}>
              Create child profile
            </button>
          </form>
          <h3>Reset a child PIN</h3>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = e.currentTarget,
                values = Object.fromEntries(new FormData(f));
              void run(
                () => request("/pin", "POST", values),
                "Child PIN updated.",
              ).then(() => f.reset());
            }}
          >
            <label>
              Child
              <select name="memberId" required>
                <option value="">Choose a child</option>
                {state.members
                  .filter((m) => m.role === "child")
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              New PIN
              <input
                name="pin"
                type="password"
                inputMode="numeric"
                required
                pattern="[0-9]{6,10}"
              />
            </label>
            <button disabled={busy}>Reset child PIN</button>
          </form>
        </section>
      )}
      {state.sensitiveAccess && (
        <>
          <Sessions state={state} refresh={refresh} />
          <CalendarConnections refresh={refresh} />
        </>
      )}
    </div>
  );
}
