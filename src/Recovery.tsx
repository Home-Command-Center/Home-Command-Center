import { useEffect, useState } from "react";
import { request } from "./api";
import type { ResetLink } from "./types";

const when = (at: string) =>
  new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const clock = (at: string) =>
  new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const outcome = (l: ResetLink) =>
  l.used_at
    ? `Used at ${clock(l.used_at)}`
    : l.cancelled_at
      ? "Cancelled, not used"
      : l.open
        ? `Works until ${clock(l.expires_at)}`
        : "Ran out, not used";

/** Makes the saved code that opens the account when the password is forgotten. */
export function RecoveryCode({ onMade }: { onMade?: () => void }) {
  const [status, setStatus] = useState<{
      code: { created_at: string; used_at: string | null } | null;
      links: ResetLink[];
    } | null>(null),
    [code, setCode] = useState(""),
    [copied, setCopied] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const load = () =>
    request<NonNullable<typeof status>>("/recovery")
      .then(setStatus)
      .catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);
  async function make(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      const made = await request<{ code: string }>("/recovery/code", "POST", {
        password: new FormData(form).get("password"),
      });
      form.reset();
      setCopied(false);
      setCode(made.code);
      await load();
      onMade?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function save() {
    const url = URL.createObjectURL(
        new Blob(
          [
            `Home Command Center recovery code\n\n${code}\n\nMade ${when(new Date().toISOString())} for ${location.origin}\nWorks once. It does not open the private space.\n`,
          ],
          { type: "text/plain" },
        ),
      ),
      a = document.createElement("a");
    a.href = url;
    a.download = "home-command-center-recovery-code.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const current = status?.code;
  return (
    <section className="panel module-card recovery" id="recovery-code">
      <div className="card-head">
        <h2>Recovery code</h2>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {code ? (
        <div className="stack">
          <p>
            Keep this somewhere safe outside the app. You will not see it again.
          </p>
          {/* Wraps, so the whole code can be read and written down. */}
          <p className="recovery-code" aria-label="Your recovery code">
            {code}
          </p>
          <div className="actions">
            <button type="button" className="primary" onClick={save}>
              Save as a file
            </button>
            {/* Browsers only allow copying on HTTPS addresses. */}
            {navigator.clipboard && (
              <button
                type="button"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(code)
                    .then(() => setCopied(true))
                    .catch(() => setError("Select the code and copy it."))
                }
              >
                {copied ? "Copied" : "Copy"}
              </button>
            )}
            <button type="button" onClick={() => setCode("")}>
              I have saved it
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="muted">
            Lets you choose a new password if you forget yours. It works once
            and does not open your private space.
          </p>
          {status && (
            <p>
              <strong>
                {!current
                  ? "You have no code yet."
                  : current.used_at
                    ? `Your code was used ${when(current.used_at)}.`
                    : `Your code was made ${when(current.created_at)}.`}
              </strong>
              {current && !current.used_at && " A new one replaces it."}
            </p>
          )}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void make(e.currentTarget);
            }}
          >
            <label>
              Account password
              <input
                name="password"
                type="password"
                required
                maxLength={256}
                autoComplete="current-password"
              />
            </label>
            <div className="actions">
              <button disabled={busy}>
                {current && !current.used_at
                  ? "Replace my code"
                  : "Make a recovery code"}
              </button>
            </div>
          </form>
        </>
      )}
      {!!status?.links.length && (
        <>
          <h3>Password reset links made for you</h3>
          {status.links.map((l) => (
            <div className="overview-row" key={l.id}>
              <span className="reward-name">
                {l.made_by}
                <small>
                  {when(l.created_at)} · {outcome(l)}
                </small>
              </span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

/** Tells people when someone could have opened their account. */
export function RecoveryNotices({
  memberId,
  recovery,
  refresh,
  openPreferences,
  onError,
}: {
  memberId: string;
  recovery: { links: ResetLink[]; codeUsedAt: string | null };
  refresh: () => Promise<void>;
  openPreferences: () => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const act = (path: string, method: string, body: unknown) => {
    setBusy(true);
    void request(path, method, body)
      .then(refresh)
      .catch((e) => onError(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <>
      {recovery.links.map((l) => (
        <div className="recovery-notice" role="status" key={l.id}>
          <span>
            <strong>{l.made_by} made a password reset link for you.</strong>
            <small>
              {when(l.created_at)} · {outcome(l)}
              {l.used_at && " to change your password"}
            </small>
          </span>
          <button
            disabled={busy}
            onClick={() =>
              l.open
                ? act(`/members/${memberId}/reset-link`, "DELETE", {})
                : act("/recovery/seen", "POST", { ids: [l.id] })
            }
          >
            {l.open ? "Cancel the link" : "Got it"}
          </button>
        </div>
      ))}
      {recovery.codeUsedAt && (
        <div className="recovery-notice" role="status">
          <span>
            <strong>Your recovery code was used.</strong>
            <small>{when(recovery.codeUsedAt)} · It cannot be used again</small>
          </span>
          <button onClick={openPreferences}>Make a new code</button>
        </div>
      )}
    </>
  );
}

/** An admin makes a link that lets someone choose a new password. */
export function ResetLinkForm({
  member,
  onDone,
  refresh,
}: {
  member: { id: string; name: string };
  onDone: () => void;
  refresh: () => Promise<void>;
}) {
  const [link, setLink] = useState<{ url: string; until: string } | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function make(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      const made = await request<{ token: string; expires_at: string }>(
        `/members/${member.id}/reset-link`,
        "POST",
        { password: new FormData(form).get("password") },
      );
      setLink({
        // After the #, so the secret part never reaches the server's logs.
        url: location.origin + location.pathname + "#reset=" + made.token,
        until: made.expires_at,
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (link)
    return (
      <div className="avatar-panel">
        <label>
          Give {member.name} this link yourself
          <input readOnly value={link.url} onFocus={(e) => e.target.select()} />
          <small>
            Works once, until {clock(link.until)}. You will not see it again.
          </small>
        </label>
        <div className="actions">
          <button type="button" onClick={onDone}>
            Done
          </button>
        </div>
      </div>
    );
  return (
    <form
      className="avatar-panel"
      onSubmit={(e) => {
        e.preventDefault();
        void make(e.currentTarget);
      }}
    >
      <p>
        {member.name} chooses a new password with it and is signed out
        everywhere. They will see that you made it. Their private space stays
        locked.
      </p>
      <label>
        Your own account password
        <input
          name="password"
          type="password"
          required
          autoFocus
          maxLength={256}
          autoComplete="current-password"
        />
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button className="primary" disabled={busy}>
          Make reset link
        </button>
        <button type="button" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}
