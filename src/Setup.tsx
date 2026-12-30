import { useEffect, useRef, useState, type ReactNode } from "react";
import Backups from "./Backups";
import CalendarConnections from "./CalendarConnections";
import Logo from "./Logo";
import MemberAvatar from "./MemberAvatar";
import SetupChecks from "./SetupChecks";
import { RecoveryCode } from "./Recovery";
import { ChildForm, InviteForm, pinField } from "./PeopleForms";
import { SwitchRow } from "./SharedComponents";
import { request } from "./api";
import { THEMES, getTheme, themeVariables } from "./themes";
import { MODULES, MODULE_LABELS, type Bootstrap, type Module } from "./types";

const STEPS = [
  { id: "start", emoji: "🔑", label: "Start" },
  { id: "household", emoji: "🏠", label: "Your home" },
  { id: "account", emoji: "👋", label: "You" },
  { id: "modules", emoji: "🧩", label: "Features" },
  { id: "people", emoji: "🧑‍🤝‍🧑", label: "People" },
  { id: "calendars", emoji: "📅", label: "Calendars" },
  { id: "look", emoji: "🎨", label: "Look and PIN" },
  { id: "backups", emoji: "💾", label: "Backups" },
  { id: "finish", emoji: "🎉", label: "Finish" },
] as const;
type Step = (typeof STEPS)[number]["id"];
const LATER = STEPS.slice(3);
/** Where each step's settings live once setup is over. */
const FIND: Partial<Record<Step, string>> = {
  modules: "Preferences",
  people: "Household",
  calendars: "Preferences",
  look: "Preferences and Household",
  backups: "Preferences",
};
const ABOUT: Record<Module, string> = {
  calendar: "Family plans, with your own calendars beside them",
  routines: "Step-by-step mornings and evenings",
  chores: "Who does what, and what is done",
  habits: "Small things you do for yourself",
  packages: "What is on its way, and for whom",
  meals: "Dinner for the week",
  lists: "Shopping, packing and everything else",
  rewards: "Stars for finished jobs, and what they buy",
  notes: "Things worth keeping",
  vault: "Encrypted, and only for you",
};

function Shell({
  step,
  title,
  intro,
  error,
  later = [],
  children,
}: {
  step: Step;
  title: string;
  intro: string;
  error?: string;
  later?: string[];
  children: ReactNode;
}) {
  const at = STEPS.findIndex((s) => s.id === step),
    heading = useRef<HTMLHeadingElement>(null),
    first = useRef(true);
  // Screen readers and keyboards follow along to the new step.
  useEffect(() => {
    if (first.current) first.current = false;
    else {
      window.scrollTo(0, 0);
      heading.current?.focus();
    }
  }, [step]);
  return (
    <>
      <aside className="setup-rail">
        <div className="setup-brand">
          <Logo />
          <strong>Setting up your home</strong>
        </div>
        <ol>
          {STEPS.map((s, i) => (
            <li
              key={s.id}
              className={i < at ? "is-past" : i === at ? "is-now" : ""}
              aria-current={i === at ? "step" : undefined}
            >
              <span aria-hidden="true">{s.emoji}</span>
              {s.label}
              {i < at && (
                <small>{later.includes(s.id) ? "Later" : "Done"}</small>
              )}
            </li>
          ))}
        </ol>
      </aside>
      <main className="setup-main">
        <p className="setup-count">
          Step {at + 1} of {STEPS.length}
        </p>
        <progress max={STEPS.length} value={at + 1} aria-label="Setup" />
        <h1 ref={heading} tabIndex={-1}>
          <span aria-hidden="true">{STEPS[at].emoji}</span> {title}
        </h1>
        <p className="setup-intro">{intro}</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {children}
      </main>
    </>
  );
}

const TOKEN = "hcc-setup-token";
function savedToken() {
  try {
    return sessionStorage.getItem(TOKEN) || "";
  } catch {
    return "";
  }
}
function keepToken(value: string) {
  try {
    if (value) sessionStorage.setItem(TOKEN, value);
    else sessionStorage.removeItem(TOKEN);
  } catch {
    // Storage is blocked: a reload asks for the token again.
  }
}
const timezones = () =>
  // Older browsers cannot list them; the server still checks what is typed.
  (
    Intl as { supportedValuesOf?: (key: string) => string[] }
  ).supportedValuesOf?.("timeZone") || [];

type Draft = {
  household?: string;
  timezone?: string;
  name?: string;
  email?: string;
};

/** Before the household exists. Everything here needs the setup token. */
export function FirstSetup({ onDone }: { onDone: () => Promise<void> }) {
  const [step, setStep] = useState<"start" | "household" | "account">("start"),
    [token, setToken] = useState(savedToken),
    [draft, setDraft] = useState<Draft>({
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }),
    [blocked, setBlocked] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function claim(value: string) {
    const saved = await request<{
      step: "household" | "account";
      data: Draft;
    }>("/setup/claim", "POST", { setupToken: value });
    keepToken(value);
    setDraft((d) => ({ ...d, ...saved.data }));
    setStep(saved.step);
  }
  // A reload carries on; after a server restart the old token no longer works.
  useEffect(() => {
    if (token)
      void claim(token).catch(() => {
        keepToken("");
        setToken("");
        setError(
          "Paste the newest setup token to carry on. The server makes a new one each time it starts.",
        );
      });
  }, []);
  const save = (next: "household" | "account", data: Draft) =>
    request("/setup/draft", "PUT", { setupToken: token, step: next, data });
  const field = (key: keyof Draft) => ({
    name: key,
    value: draft[key] || "",
    onChange: (e: { target: { value: string } }) =>
      setDraft({ ...draft, [key]: e.target.value }),
  });
  return (
    <div
      className="app setup-app"
      data-mode="hub"
      style={themeVariables(undefined)}
      data-theme={getTheme(undefined).id}
    >
      {step === "start" && (
        <Shell
          key="start"
          step="start"
          title="Welcome home"
          intro="About five minutes, and you can stop and carry on at any point."
          error={error}
        >
          <section className="panel module-card">
            <div className="card-head">
              <h2>Is the server ready?</h2>
            </div>
            <SetupChecks onResult={setBlocked} />
          </section>
          <form
            className="panel module-card stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => claim(token.trim()));
            }}
          >
            <div className="card-head">
              <h2>Show that this is your server</h2>
            </div>
            <label>
              Setup token
              <input
                type="password"
                required
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
            </label>
            <p className="fine">It is in the app’s log. On the server, run:</p>
            <code>docker compose logs app | grep "setup token"</code>
            <div className="actions end">
              <button className="primary" disabled={busy || blocked}>
                Start
              </button>
            </div>
            {blocked && (
              <p className="fine">
                Fix what is marked above first. Setup cannot be saved until
                then.
              </p>
            )}
          </form>
        </Shell>
      )}
      {step === "household" && (
        <Shell
          key="household"
          step="household"
          title="Your home"
          intro="The name appears at the top of every screen."
          error={error}
        >
          <form
            className="panel module-card stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await save("account", {
                  household: draft.household,
                  timezone: draft.timezone,
                });
                setStep("account");
              });
            }}
          >
            <label>
              Household name
              <input
                {...field("household")}
                required
                maxLength={100}
                placeholder="The Martin household"
                autoComplete="organization"
              />
            </label>
            <label>
              Time zone
              <input
                {...field("timezone")}
                required
                list="setup-timezones"
                placeholder="America/Toronto"
              />
              <small>
                Decides when a new day starts for chores and routines.
              </small>
            </label>
            <datalist id="setup-timezones">
              {timezones().map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
            <div className="actions end">
              <button className="primary" disabled={busy}>
                Continue
              </button>
            </div>
          </form>
        </Shell>
      )}
      {step === "account" && (
        <Shell
          key="account"
          step="account"
          title="You"
          intro="This account can change everything, so give it a strong password."
          error={error}
        >
          <form
            className="panel module-card stack"
            onSubmit={(e) => {
              e.preventDefault();
              const values = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () => {
                if (values.password !== values.confirmPassword)
                  throw new Error("Passwords do not match.");
                await save("account", { name: draft.name, email: draft.email });
                await request("/setup", "POST", {
                  ...draft,
                  password: values.password,
                  setupToken: token,
                  guided: true,
                });
                keepToken("");
                await onDone();
              });
            }}
          >
            <label>
              Your name
              <input
                {...field("name")}
                required
                maxLength={100}
                autoComplete="name"
              />
            </label>
            <label>
              Email
              <input
                {...field("email")}
                type="email"
                required
                autoComplete="username"
              />
              <small>For signing in. The app does not send email.</small>
            </label>
            <label>
              Password (at least 12 characters)
              <input
                name="password"
                type="password"
                required
                minLength={12}
                maxLength={256}
                autoComplete="new-password"
              />
            </label>
            <label>
              Password again
              <input
                name="confirmPassword"
                type="password"
                required
                maxLength={256}
                autoComplete="new-password"
              />
            </label>
            <div className="actions end">
              <button type="button" onClick={() => setStep("household")}>
                Back
              </button>
              <button className="primary" disabled={busy}>
                Create household
              </button>
            </div>
          </form>
        </Shell>
      )}
    </div>
  );
}

/** After the household exists: the signed-in admin's optional steps. */
export function LaterSetup({
  state,
  refresh,
}: {
  state: Bootstrap;
  refresh: () => Promise<void>;
}) {
  const settings = state.household.settings,
    { step, later } = state.setup!,
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [wall, setWall] = useState(false),
    [scheduled, setScheduled] = useState(false);
  const me = state.members.find((m) => m.id === state.me?.id)!,
    at = LATER.findIndex((s) => s.id === step);
  async function run(fn: () => Promise<unknown>, message = "") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      await refresh();
      setNotice(message);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const go = (to: Step, skipped = later) =>
    void run(() =>
      request("/setup/progress", "PUT", { step: to, later: skipped }),
    );
  const household = (change: object) =>
    void run(() =>
      request("/household", "PATCH", {
        name: state.household.name,
        modules: settings.modules,
        ...change,
      }),
    );
  const finish = () =>
    void run(async () => {
      await request("/setup/progress", "PUT", { finished: true });
      if (wall) await request("/display", "POST", {});
    });
  const done = later.filter((s) => s !== step),
    text: Record<string, [string, string]> = {
      modules: ["Features", "Switch off what you do not need yet."],
      people: [
        "People",
        "Add children here, and send the other adults a link.",
      ],
      calendars: [
        "Calendars",
        "Connect your own. Others connect theirs once they have joined.",
      ],
      look: [
        "Look and PIN",
        "Everyone starts with this theme and can pick their own later.",
      ],
      backups: ["Backups", "A copy of everything, made by itself."],
      finish: ["You are ready", "Here is what is set up."],
    };
  return (
    <Shell
      step={step}
      title={text[step][0]}
      intro={text[step][1]}
      error={error}
      later={later}
    >
      {step === "modules" && (
        <section className="panel module-card">
          {MODULES.map((m) => (
            <div className="setup-module" key={m}>
              <SwitchRow
                label={MODULE_LABELS[m]}
                checked={settings.modules.includes(m)}
                disabled={busy}
                onChange={(on) =>
                  household({
                    modules: on
                      ? [...settings.modules, m]
                      : settings.modules.filter((x) => x !== m),
                  })
                }
              />
              <small>{ABOUT[m]}</small>
            </div>
          ))}
        </section>
      )}
      {step === "people" && (
        <>
          <section className="panel module-card">
            <div className="setup-people">
              {state.members.map((m) => (
                <span key={m.id}>
                  <MemberAvatar member={m} />
                  {m.name}
                </span>
              ))}
            </div>
          </section>
          <div className="page-columns">
            <ChildForm busy={busy} run={run} />
            <InviteForm state={state} busy={busy} run={run} />
          </div>
        </>
      )}
      {step === "calendars" && (
        <>
          <CalendarConnections refresh={refresh} />
          {(!state.integrations.google || !state.integrations.microsoft) && (
            <p className="fine">
              Google and Microsoft need credentials on the server first.
              docs/CALENDARS.md has the steps. You can add them any time.
            </p>
          )}
        </>
      )}
      {step === "look" && (
        <>
          <section className="panel module-card">
            <div className="card-head">
              <h2>Theme for the household</h2>
            </div>
            <fieldset className="theme-pick" disabled={busy}>
              <legend className="sr-only">Tap one to use it</legend>
              {THEMES.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  aria-pressed={getTheme(settings.theme).id === t.id}
                  onClick={() => household({ theme: t.id })}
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
          </section>
          <form
            className="panel module-card stack"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              void run(
                () =>
                  request(
                    "/pin",
                    "POST",
                    Object.fromEntries(new FormData(form)),
                  ),
                "Your PIN is saved.",
              ).then((ok) => ok && form.reset());
            }}
          >
            <div className="card-head">
              <h2>{me.has_pin ? "Change your PIN" : "Your PIN"}</h2>
            </div>
            <p className="muted">
              Opens your profile on a shared wall screen, for everyday things
              only.
            </p>
            <label>
              PIN (6–10 digits)
              <input name="pin" {...pinField} />
            </label>
            <div className="actions">
              <button disabled={busy}>Save PIN</button>
            </div>
          </form>
        </>
      )}
      {step === "backups" && (
        <Backups
          timezone={settings.timezone || "UTC"}
          suggest
          onSchedule={setScheduled}
        />
      )}
      {step === "finish" && (
        <>
          <section className="panel module-card">
            {LATER.filter((s) => s.id !== "finish").map((s) => (
              <div className="overview-row" key={s.id}>
                <span className="reward-name">
                  <span aria-hidden="true">{s.emoji}</span> {s.label}
                  {later.includes(s.id) && (
                    <small>Left for later. Find it in {FIND[s.id]}.</small>
                  )}
                </span>
                <button disabled={busy} onClick={() => go(s.id)}>
                  {later.includes(s.id) ? "Do it now" : "Change"}
                </button>
              </div>
            ))}
          </section>
          <RecoveryCode />
          <section className="panel module-card">
            <SwitchRow
              label="Use this device as the family’s wall screen"
              checked={wall}
              disabled={!me.has_pin}
              onChange={setWall}
            />
            <p className="fine">
              {me.has_pin
                ? "It locks to the Family Board. You unlock it with your PIN."
                : "Save a PIN under Look and PIN first, so you can unlock it again."}
            </p>
          </section>
        </>
      )}
      {notice && <p role="status">✓ {notice}</p>}
      <div className="setup-actions">
        {at > 0 && (
          <button disabled={busy} onClick={() => go(LATER[at - 1].id)}>
            Back
          </button>
        )}
        {step === "finish" ? (
          <button className="primary" disabled={busy} onClick={finish}>
            {wall ? "Finish and lock this screen" : "Open our home"}
          </button>
        ) : (
          <>
            <button
              disabled={busy}
              onClick={() => go(LATER[at + 1].id, [...done, step])}
            >
              Do this later
            </button>
            {/* A suggested schedule that was never saved is not "done". */}
            {(step !== "backups" || scheduled) && (
              <button
                className="primary"
                disabled={busy}
                onClick={() => go(LATER[at + 1].id, done)}
              >
                Continue
              </button>
            )}
          </>
        )}
      </div>
    </Shell>
  );
}
