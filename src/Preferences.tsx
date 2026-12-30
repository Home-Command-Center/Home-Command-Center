import { ask } from "./ConfirmDialog";
import { THEMES, getTheme } from "./themes";
import { allowedThemes, memberTheme } from "../server/theme-ids.mjs";
import MemberAvatar from "./MemberAvatar";
import { useEffect, useState } from "react";
import Backups from "./Backups";
import { RecoveryCode } from "./Recovery";
import SetupChecks from "./SetupChecks";
import CalendarConnections from "./CalendarConnections";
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
import { Pill, SwitchRow } from "./SharedComponents";
import { DEFAULT_NIGHT, type Night } from "./night";
import {
  MODULES,
  showsPictures,
  MODULE_LABELS,
  DEFAULT_WIDGETS,
  type Bootstrap,
  type Module,
} from "./types";
/** The hours in which wall screens go dark. */
function NightForm({
  night,
  busy,
  onSave,
}: {
  night: Night;
  busy: boolean;
  onSave: (night: Night) => void;
}) {
  const [value, setValue] = useState(night);
  return (
    <section className="panel module-card">
      <div className="card-head">
        <h2>Wall screens at night</h2>
      </div>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(value);
        }}
      >
        <SwitchRow
          label="Go dark at night"
          checked={value.on}
          onChange={(on) => setValue({ ...value, on })}
        />
        {value.on && (
          <div className="night-times">
            <label>
              From
              <input
                type="time"
                required
                value={value.from}
                onChange={(e) => setValue({ ...value, from: e.target.value })}
              />
            </label>
            <label>
              Until
              <input
                type="time"
                required
                value={value.to}
                onChange={(e) => setValue({ ...value, to: e.target.value })}
              />
            </label>
          </div>
        )}
        <p className="fine">
          The Family Board and Calendar Display show only a dim clock. A touch
          wakes them for a minute.
        </p>
        <button className="primary" disabled={busy}>
          Save
        </button>
      </form>
    </section>
  );
}

export default function Preferences({
  state,
  refresh,
  notify,
  onPreview,
  signOutLabel,
  onSignOut,
}: {
  state: Bootstrap;
  refresh: () => Promise<void>;
  notify: (s: string) => void;
  onPreview: (theme: string | null) => void;
  signOutLabel: string;
  /** Signs out, or locks a wall screen. */
  onSignOut: () => void;
}) {
  const me = state.me!,
    [name, setName] = useState(state.household.name),
    [place, setPlace] = useState(state.household.settings.weather?.label || ""),
    [places, setPlaces] = useState<{ name: string; query: string }[]>(
      (state.household.settings.weather?.places || []).map((p) => ({
        name: p.name,
        query: p.query,
      })),
    ),
    [unit, setUnit] = useState(
      state.household.settings.weather?.unit || "celsius",
    ),
    [timezone, setTimezone] = useState(
      state.household.settings.timezone || "UTC",
    ),
    [legacy, setLegacy] = useState(() => legacyDrafts(me.id)),
    [theme, setTheme] = useState(
      getTheme(
        memberTheme(me, state.household.settings) ||
          state.household.settings.theme,
      ).id as string,
    ),
    [widgets, setWidgets] = useState<string[]>(
      me.preferences?.widgets || [...DEFAULT_WIDGETS],
    ),
    [offline, setOffline] = useState(trusted()),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [queue, setQueue] = useState(pending());
  // Appearance applies as soon as it changes, so people see the result at once.
  const [trying, setTrying] = useState<string | null>(null);
  // Leaving Preferences without keeping a preview puts the saved theme back.
  useEffect(() => () => onPreview(null), [onPreview]);
  function tryTheme(id: string) {
    if (id === theme) {
      setTrying(null);
      onPreview(null);
      return;
    }
    setTrying(id);
    onPreview(id);
  }
  // Sends only what changed, so moving a card never touches the saved theme.
  function saveTheme(next: string) {
    setTrying(null);
    onPreview(null);
    setTheme(next);
    void run(
      () => request("/preferences", "PATCH", { theme: next }),
      "Appearance updated.",
    );
  }
  function saveWidgets(next: string[]) {
    setWidgets(next);
    void run(
      () => request("/preferences", "PATCH", { widgets: next }),
      "Appearance updated.",
    );
  }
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
  const admin = me.role === "admin" && !!state.sensitiveAccess,
    settings = state.household.settings,
    allowed = allowedThemes(settings, me.role),
    // The same list as it applies to everyone except admins.
    forMembers = allowedThemes(settings, "adult"),
    // Cards for modules that are switched off stay chosen, but are not listed.
    available = MODULES.filter(
      (m) =>
        m !== "habits" && // Only on their own page, never on the Overview.
        settings.modules.includes(m) &&
        (!me.allowed_modules || me.allowed_modules.includes(m)),
    ),
    shown = widgets.filter((m) => available.includes(m as Module));
  function move(m: string, direction: number) {
    const next = [...widgets],
      other = shown[shown.indexOf(m) + direction];
    if (!other) return;
    next[widgets.indexOf(m)] = other;
    next[widgets.indexOf(other)] = m;
    saveWidgets(next);
  }
  /** Saves one household setting and leaves the others as they are. */
  const saveHousehold = (change: object, message: string) =>
    void run(
      () =>
        request("/household", "PATCH", {
          name: state.household.name,
          modules: settings.modules,
          ...change,
        }),
      message,
    );
  return (
    <>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      <section className="panel module-card account-card">
        <MemberAvatar
          member={state.members.find((m) => m.id === me.id) || me}
        />
        <span className="reward-name">
          {me.name}
          {me.email && <small>{me.email}</small>}
        </span>
        <button onClick={onSignOut}>{signOutLabel}</button>
      </section>
      {me.email && !state.sensitiveAccess && (
        <section className="panel module-card pin-access">
          <h2>Opened with a PIN</h2>
          <p>
            Your PIN opens everyday tasks. Account management, exports and
            calendar connections require your password.
          </p>
          <button
            onClick={() =>
              void run(
                () => requestReauthentication(),
                state.pinSession
                  ? "Password confirmed for five minutes."
                  : "Password confirmed.",
              )
            }
          >
            Confirm account password
          </button>
        </section>
      )}
      <section className="panel module-card">
        <div className="card-head long-badge">
          <h2>Theme template</h2>
          <Pill>Household default: {getTheme(settings.theme).name}</Pill>
        </div>
        <fieldset className="theme-pick">
          <legend className="sr-only">Tap one to preview the whole app</legend>
          {THEMES.filter((t) => allowed.includes(t.id)).map((t) => (
            <button
              type="button"
              key={t.id}
              aria-pressed={(trying || theme) === t.id}
              disabled={busy}
              onClick={() => tryTheme(t.id)}
            >
              <span className="theme-swatch" aria-hidden="true">
                {[t.bg, t.surface, t.accent, t.ink].map((c, i) => (
                  <span key={i} style={{ background: c }} />
                ))}
              </span>
              {t.name}
            </button>
          ))}
        </fieldset>
        {trying && (
          <div className="preview-bar" role="status">
            <span>
              Previewing <b>{getTheme(trying).name}</b>. The whole app shows it
              until you keep or cancel it.
            </span>
            <button
              className="primary"
              disabled={busy}
              onClick={() => saveTheme(trying)}
            >
              Keep this theme
            </button>
            <button
              onClick={() => {
                setTrying(null);
                onPreview(null);
              }}
            >
              Cancel
            </button>
          </div>
        )}
        {admin && (
          <label className="overview-row inline-setting">
            <span>Default for everyone who has not picked their own</span>
            <select
              value={getTheme(settings.theme).id}
              disabled={busy}
              onChange={(e) =>
                saveHousehold(
                  { theme: e.target.value },
                  "Household default theme saved.",
                )
              }
            >
              {THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {admin && (
          <fieldset className="member-themes" disabled={busy}>
            <legend>Themes other people may pick</legend>
            <div className="view-chips">
              {THEMES.map((t) => {
                const isDefault = t.id === getTheme(settings.theme).id,
                  on = forMembers.includes(t.id);
                return (
                  <button
                    type="button"
                    className="chip"
                    key={t.id}
                    aria-pressed={on}
                    disabled={isDefault}
                    onClick={() => {
                      const next = on
                        ? forMembers.filter((id) => id !== t.id)
                        : [...forMembers, t.id];
                      saveHousehold(
                        {
                          memberThemes:
                            next.length === THEMES.length ? null : next,
                        },
                        "Theme choices saved.",
                      );
                    }}
                  >
                    {t.name}
                    {isDefault && " (default)"}
                  </button>
                );
              })}
            </div>
            <p className="fine">
              Someone using a theme you switch off sees the household default.
              Admins can always pick any theme.
            </p>
          </fieldset>
        )}
      </section>
      <div className="page-columns settings-columns">
        <div className="overview-stack">
          <section className="panel module-card">
            <div className="card-head">
              <h2>Overview widgets</h2>
            </div>
            {[...shown, ...available.filter((m) => !shown.includes(m))].map(
              (m) => {
                const label = MODULE_LABELS[m as Module],
                  place = shown.indexOf(m);
                return (
                  <SwitchRow
                    key={m}
                    label={label}
                    checked={place >= 0}
                    disabled={busy}
                    onChange={(on) =>
                      saveWidgets(
                        on ? [...widgets, m] : widgets.filter((x) => x !== m),
                      )
                    }
                  >
                    {place >= 0 && (
                      <span className="order-buttons">
                        <button
                          className="quiet"
                          aria-label={"Move " + label + " up"}
                          disabled={busy || place === 0}
                          onClick={() => move(m, -1)}
                        >
                          ↑
                        </button>
                        <button
                          className="quiet"
                          aria-label={"Move " + label + " down"}
                          disabled={busy || place === shown.length - 1}
                          onClick={() => move(m, 1)}
                        >
                          ↓
                        </button>
                      </span>
                    )}
                  </SwitchRow>
                );
              },
            )}
          </section>
          {/* Profiles without email have no password; an adult looks after them. */}
          {me.email && state.sensitiveAccess && (
            <RecoveryCode onMade={() => void refresh()} />
          )}
          {me.email && (
            <section className="panel module-card">
              <div className="card-head">
                <h2>Security & export</h2>
              </div>
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = e.currentTarget;
                  const values = Object.fromEntries(new FormData(f));
                  void run(
                    () => request("/pin", "POST", values),
                    "PIN saved.",
                  ).then(() => f.reset());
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
                  6–10 digits. Opens your personal dashboard from the wall
                  display; the vault still needs its own password.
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
                Includes shared content, your private notes/lists, and your
                encrypted vault. Other members’ private content is excluded.
              </p>
            </section>
          )}
          {state.sensitiveAccess && <CalendarConnections refresh={refresh} />}
        </div>
        <div className="overview-stack">
          {admin && (
            <section className="panel module-card">
              <div className="card-head">
                <h2>Household modules</h2>
              </div>
              {MODULES.map((m) => (
                <SwitchRow
                  key={m}
                  label={MODULE_LABELS[m]}
                  checked={settings.modules.includes(m)}
                  disabled={busy}
                  onChange={(on) =>
                    saveHousehold(
                      {
                        modules: on
                          ? [...settings.modules, m]
                          : settings.modules.filter((x) => x !== m),
                      },
                      `${MODULE_LABELS[m]} is ${on ? "on" : "off"} for the household.`,
                    )
                  }
                />
              ))}
            </section>
          )}
          {admin && (
            <NightForm
              night={settings.night || DEFAULT_NIGHT}
              busy={busy}
              onSave={(night) =>
                saveHousehold(
                  { night },
                  night.on
                    ? `Wall screens go dark from ${night.from} to ${night.to}.`
                    : "Wall screens stay on at night.",
                )
              }
            />
          )}
          {me.role === "child" && (
            <section className="panel module-card">
              <div className="card-head">
                <h2>My jobs</h2>
              </div>
              <SwitchRow
                label="Show my jobs as big pictures"
                checked={showsPictures(me)}
                disabled={busy}
                onChange={(pictures) =>
                  void run(
                    () => request("/preferences", "PATCH", { pictures }),
                    "Appearance updated.",
                  )
                }
              />
            </section>
          )}
          <section className="panel module-card">
            <div className="card-head">
              <h2>This device</h2>
            </div>
            <SwitchRow
              label="Keep shared data offline on this device"
              checked={offline}
              disabled={state.sessionKind !== "personal"}
              onChange={async (v) => {
                if (
                  !v &&
                  pending().length &&
                  !(await ask({
                    title: "Turn off offline access?",
                    body: "Changes on this device that have not reached the server yet are lost.",
                    action: "Turn off",
                    danger: true,
                  }))
                )
                  return;
                setOffline(v);
                setTrusted(v);
                void refresh();
              }}
            />
            <p className="fine">
              Only things shared with the household are stored. Private notes,
              lists and your private space always need a connection. Not
              available on shared screens.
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
              Reminders appear while the app is open, and need a secure (HTTPS)
              address.
            </p>
            {legacy.length > 0 && (
              <div role="alert">
                <h3>Recover older drafts</h3>
                <p>
                  The previous offline storage was removed because it could
                  contain private data. These drafts belong to your account and
                  are kept only in memory until you leave or sign out.
                </p>
                <button
                  onClick={() => download("home-legacy-drafts.json", legacy)}
                >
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
                  onClick={async () => {
                    if (
                      await ask({
                        title: "Discard this change?",
                        body: "It has not reached the server yet, so it is lost.",
                        action: "Discard",
                        danger: true,
                      })
                    ) {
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
          {admin && (
            <section className="panel module-card">
              <div className="card-head">
                <h2>Household details</h2>
              </div>
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveHousehold({ name, timezone }, "Household saved.");
                }}
              >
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
                  Used by the server for daily chore and routine completion
                  dates.
                </p>
                <button className="primary" disabled={busy}>
                  Save household
                </button>
              </form>
              <hr />
              <h3>Weather</h3>
              <form
                className="weather-form stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(
                    () =>
                      request("/weather/location", "PUT", {
                        place,
                        unit,
                        places: places.filter(
                          (p) => p.name.trim() || p.query.trim(),
                        ),
                      }).then((r) => {
                        const found = (r as { place?: { label: string } })
                          .place;
                        if (found) setPlace(found.label);
                      }),
                    "Weather location saved.",
                  );
                }}
              >
                <label>
                  Town or city
                  <input
                    value={place}
                    maxLength={80}
                    placeholder="e.g. Toronto"
                    onChange={(e) => setPlace(e.target.value)}
                  />
                </label>
                <label>
                  Units
                  <select
                    value={unit}
                    onChange={(e) =>
                      setUnit(e.target.value as "celsius" | "fahrenheit")
                    }
                  >
                    <option value="celsius">°C</option>
                    <option value="fahrenheit">°F</option>
                  </select>
                </label>
                <fieldset className="other-places">
                  <legend>Other places (up to 3)</legend>
                  {places.map((p, i) => (
                    <div className="place-row" key={i}>
                      <input
                        aria-label="Place name"
                        placeholder="Grandma’s home"
                        maxLength={40}
                        value={p.name}
                        onChange={(e) =>
                          setPlaces(
                            places.map((x, j) =>
                              j === i ? { ...x, name: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <input
                        aria-label="Town or city"
                        placeholder="Chennai"
                        maxLength={80}
                        value={p.query}
                        onChange={(e) =>
                          setPlaces(
                            places.map((x, j) =>
                              j === i ? { ...x, query: e.target.value } : x,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        aria-label={"Remove " + (p.name || "place")}
                        onClick={() =>
                          setPlaces(places.filter((_, j) => j !== i))
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {places.length < 3 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPlaces([...places, { name: "", query: "" }])
                      }
                    >
                      ＋ Add a place
                    </button>
                  )}
                </fieldset>
                <div className="actions">
                  <button className="primary" disabled={busy || !place.trim()}>
                    Save location
                  </button>
                  {state.household.settings.weather && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setPlace("");
                        void run(
                          () => request("/weather/location", "PUT", {}),
                          "Weather turned off.",
                        );
                      }}
                    >
                      Turn off weather
                    </button>
                  )}
                </div>
              </form>
              <p className="fine">
                The server looks up the weather for this town (Open-Meteo, or
                OpenWeather when the server has an API key). Your browser never
                contacts the weather service.
              </p>
            </section>
          )}
          {admin && <Backups timezone={settings.timezone || "UTC"} />}
          {admin && (
            <section className="panel module-card">
              <div className="card-head">
                <h2>Server check</h2>
              </div>
              <SetupChecks />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
