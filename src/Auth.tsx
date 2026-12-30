import Logo from "./Logo";
import { getTheme, themeVariables } from "./themes";
import { useEffect, useState } from "react";
import { request } from "./api";
import type { Member } from "./types";
import MemberAvatar from "./MemberAvatar";
import { ChildFaces } from "./ChildSignIn";
export default function Auth({
  onDone,
  googleConfigured = false,
  onCancel,
  theme,
}: {
  onDone: () => Promise<void>;
  googleConfigured?: boolean;
  onCancel?: () => void;
  theme?: string;
}) {
  const hash = () => new URLSearchParams(location.hash.replace(/^#/, ""));
  const invite = hash().get("invite") || "";
  const [resetToken] = useState(() => hash().get("reset") || ""),
    [mode, setMode] = useState<"sign-in" | "join" | "code" | "link" | "child">(
      resetToken ? "link" : invite ? "join" : "sign-in",
    ),
    [email, setEmail] = useState(""),
    [changed, setChanged] = useState(false),
    [children, setChildren] = useState<Member[]>([]),
    [child, setChild] = useState<Member | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const joining = mode === "join",
    recovering = mode === "code" || mode === "link",
    choosing = joining || recovering;
  // The secret part of a reset link does not stay in the address bar.
  useEffect(() => {
    if (resetToken) history.replaceState(null, "", location.pathname);
  }, [resetToken]);
  // Without them the page still works, so a failure stays quiet.
  useEffect(() => {
    if (onCancel) return;
    let gone = false;
    request<{ children: Member[] }>("/children")
      .then((r) => !gone && setChildren(r.children))
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);
  function open(next: typeof mode) {
    setError("");
    setChanged(false);
    setMode(next);
  }
  async function submit(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      const values = Object.fromEntries(new FormData(form));
      // People paste the whole link as often as the code.
      if (values.token)
        values.token = String(values.token).split("invite=").pop()!.trim();
      if (choosing && values.password !== values.confirmPassword)
        throw new Error("Passwords do not match.");
      if (recovering) {
        const done = await request<{ email?: string }>(
          mode === "code" ? "/recovery/use-code" : "/recovery/use-link",
          "POST",
          mode === "code" ? values : { ...values, token: resetToken },
        );
        setEmail(done.email || String(values.email || ""));
        setMode("sign-in");
        setChanged(true);
        return;
      }
      if (mode === "child")
        await request("/children/sign-in", "POST", {
          ...values,
          memberId: child?.id,
        });
      else await request(joining ? "/join" : "/login", "POST", values);
      history.replaceState(null, "", location.pathname);
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="auth-shell"
      data-theme={getTheme(theme).id}
      style={themeVariables(theme)}
    >
      <section className="auth-story">
        <div className="wordmark">
          <Logo />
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
          key={mode}
          className={`auth-card stack ${choosing ? "is-long" : ""}`}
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
          {mode === "sign-in" && children.length > 0 && (
            <ChildFaces
              members={children}
              onPick={(picked) => {
                setChild(picked);
                open("child");
              }}
            />
          )}
          <span className="kicker">
            {joining
              ? "YOU’RE INVITED"
              : recovering
                ? "ACCOUNT RECOVERY"
                : "WELCOME HOME"}
          </span>
          <h2>
            {joining
              ? "Join the household"
              : recovering
                ? "Choose a new password"
                : mode === "child"
                  ? `Hi ${child?.name}`
                  : children.length
                    ? "Everyone else"
                    : "Sign in"}
          </h2>
          <p className="muted">
            {joining
              ? invite
                ? "Your invitation code is filled in. Add your details to join."
                : "Paste your invitation link or its code below."
              : mode === "code"
                ? "Use the recovery code you saved. It works once."
                : mode === "link"
                  ? "An admin made this link for you. It works once."
                  : mode === "child"
                    ? "Enter your PIN."
                    : "Pick up where your family left off."}
          </p>
          {changed && (
            <p className="auth-done" role="status">
              Your password is changed and every device is signed out. Sign in
              with the new one.
            </p>
          )}
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {joining && (
            <label>
              Your name
              <input name="name" autoComplete="name" required maxLength={100} />
            </label>
          )}
          {joining && (
            <label>
              Invitation link or code
              <input
                name="token"
                defaultValue={invite}
                required
                autoComplete="off"
              />
            </label>
          )}
          {mode === "child" && child && (
            <>
              <div className="child-chosen">
                <MemberAvatar member={child} />
              </div>
              <label>
                PIN
                <input
                  className="child-pin"
                  name="pin"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{6,10}"
                  title="6 to 10 digits"
                  minLength={6}
                  maxLength={10}
                  autoComplete="off"
                  autoFocus
                  required
                />
              </label>
            </>
          )}
          {mode !== "link" && mode !== "child" && (
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="username"
                defaultValue={email}
                required
              />
            </label>
          )}
          {mode === "code" && (
            <label>
              Recovery code
              <input
                name="code"
                required
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
            </label>
          )}
          {mode !== "child" && (
            <label>
              {recovering ? "New password" : "Password"}
              <input
                name="password"
                type="password"
                minLength={choosing ? 12 : 1}
                maxLength={256}
                autoComplete={choosing ? "new-password" : "current-password"}
                required
              />
            </label>
          )}
          {choosing && (
            <>
              <label>
                Confirm password
                <input
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  required
                />
              </label>
            </>
          )}
          {joining && (
            <label>
              Your display PIN
              <input
                name="pin"
                type="password"
                inputMode="numeric"
                pattern="[0-9]{6,10}"
                minLength={6}
                maxLength={10}
                autoComplete="new-password"
                required
              />
              <small>
                Choose 6–10 digits for unlocking your profile on a family
                display.
              </small>
            </label>
          )}
          {joining && (
            <p className="fine">
              Use at least 12 characters. Vaults have a separate password and
              recovery key.
            </p>
          )}
          <button className="primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : joining
                ? "Accept invitation"
                : recovering
                  ? "Change password"
                  : "Sign in"}
          </button>
          {recovering && (
            <p className="fine">
              Use at least 12 characters. You are signed out everywhere. Your
              private space keeps its own password and recovery key.
            </p>
          )}
          {mode === "code" && (
            <p className="fine">
              No code? Ask an admin in your household for a reset link. If you
              are the only admin, reset it on the server: see “Forgotten account
              password” in the README.
            </p>
          )}
          {mode === "sign-in" && (
            <button
              type="button"
              className="quiet"
              onClick={() => open("code")}
            >
              Forgot your password?
            </button>
          )}
          <button
            type="button"
            className="quiet"
            onClick={() => open(mode === "sign-in" ? "join" : "sign-in")}
          >
            {joining
              ? "Already a member? Sign in"
              : recovering || mode === "child"
                ? "Back to sign in"
                : "Have an invitation? Join your household"}
          </button>
          {recovering || mode === "child" ? null : googleConfigured ? (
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
          ) : joining ? null : (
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
