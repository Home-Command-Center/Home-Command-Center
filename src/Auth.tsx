import { useState } from "react";
import { request } from "./api";
export default function Auth({
  setup,
  onDone,
  googleConfigured = false,
  onCancel,
}: {
  setup: boolean;
  onDone: () => Promise<void>;
  googleConfigured?: boolean;
  onCancel?: () => void;
}) {
  const invite =
    new URLSearchParams(location.hash.replace(/^#/, "")).get("invite") || "";
  const [joining, setJoining] = useState(!!invite),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      const values = Object.fromEntries(new FormData(form));
      await request(setup ? "/setup" : joining ? "/join" : "/login", "POST", {
        ...values,
        ...(setup
          ? { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }
          : {}),
      });
      history.replaceState(null, "", location.pathname);
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-shell">
      <section className="auth-story">
        <div className="wordmark">
          <span className="logo-mark">
            H<span>•</span>
          </span>
          HOME / COMMAND CENTER
        </div>
        <div>
          <span className="kicker">LESS TO KEEP IN YOUR HEAD.</span>
          <h1>
            One household.
            <br />A little more
            <br />
            <em>in sync.</em>
          </h1>
          <p>
            The everyday plans, shared responsibilities, and small wins of life
            at home.
          </p>
        </div>
        <div className="auth-foot">YOUR SERVER. YOUR FAMILY. YOUR SPACE.</div>
      </section>
      <main className="auth-main">
        <form
          className="auth-card stack"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          {onCancel && (
            <button type="button" onClick={onCancel}>
              Return to wall display
            </button>
          )}
          <span className="kicker">
            {setup
              ? "LET’S MAKE THIS HOME"
              : joining
                ? "YOU’RE INVITED"
                : "WELCOME HOME"}
          </span>
          <h2>
            {setup
              ? "Create your household"
              : joining
                ? "Join the household"
                : "Sign in"}
          </h2>
          <p className="muted">
            {setup
              ? "Your first account will be the household administrator."
              : joining
                ? "Use your invitation link or paste its code below."
                : "Pick up where your family left off."}
          </p>
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {setup && (
            <label>
              Installation setup token
              <input
                name="setupToken"
                type="password"
                required
                autoComplete="off"
              />
              <small>Find the one-time token in the app container logs.</small>
            </label>
          )}
          {setup && (
            <label>
              Household name
              <input
                name="household"
                autoComplete="organization"
                placeholder="The Martin household"
                required
                maxLength={100}
              />
            </label>
          )}
          {(setup || joining) && (
            <label>
              Your name
              <input name="name" autoComplete="name" required maxLength={100} />
            </label>
          )}
          {joining && !setup && (
            <label>
              Invitation code
              <input
                name="token"
                defaultValue={invite}
                required
                autoComplete="off"
              />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              minLength={setup || joining ? 12 : 1}
              maxLength={256}
              autoComplete={
                setup || joining ? "new-password" : "current-password"
              }
              required
            />
          </label>
          {(setup || joining) && (
            <p className="fine">
              Use at least 12 characters. Vaults have a separate password and
              recovery key.
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : setup
                ? "Create household"
                : joining
                  ? "Accept invitation"
                  : "Sign in"}
          </button>
          {!setup && (
            <button
              type="button"
              className="quiet"
              onClick={() => setJoining(!joining)}
            >
              {joining
                ? "Already a member? Sign in"
                : "Have an invitation? Join your household"}
            </button>
          )}
          {!setup && googleConfigured ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void request<{ url: string }>("/oauth/google/start", "POST", {
                  purpose: "login",
                })
                  .then((r) => location.assign(r.url))
                  .catch((e) => {
                    setError(e.message);
                    setBusy(false);
                  });
              }}
            >
              Continue with Google
            </button>
          ) : (
            <p className="fine">
              Google sign-in is available after the administrator configures
              OAuth credentials.
            </p>
          )}
        </form>
      </main>
    </div>
  );
}
