import { useEffect, useRef, useState } from "react";
import { request, download } from "./api";
import {
  createVault,
  unlockVault,
  saveVault,
  recoverVault,
  type Envelope,
} from "./vault-crypto";
export default function Vault({ ownerName }: { ownerName?: string }) {
  const generation = useRef(0);
  const [stored, setStored] = useState<{
      envelope: Envelope;
      version: number;
    } | null>(null),
    [loaded, setLoaded] = useState(false),
    [key, setKey] = useState<CryptoKey | null>(null),
    [content, setContent] = useState(""),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [showPassword, setShowPassword] = useState(false),
    [recovery, setRecovery] = useState(""),
    [recoveryMode, setRecoveryMode] = useState(false),
    [issued, setIssued] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState("");
  const lock = () => {
    generation.current++;
    setBusy(false);
    setKey(null);
    setContent("");
    setPassword("");
    setConfirmation("");
    setRecovery("");
    setIssued("");
    setSaved("");
  };
  useEffect(() => {
    request<{ envelope: Envelope; version: number } | null>("/vault")
      .then((s) => {
        setStored(s);
        setLoaded(true);
      })
      .catch((e) => setError(e.message));
    const hide = () => {
      if (document.hidden) lock();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      generation.current++;
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  useEffect(() => {
    if (!key) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(lock, 5 * 60000);
    };
    reset();
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [key]);
  async function open() {
    const operation = ++generation.current;
    const current = () => generation.current === operation && !document.hidden;
    setBusy(true);
    setError("");
    try {
      if ((!stored || recoveryMode) && password !== confirmation)
        throw new Error(
          "Vault passwords do not match. Please enter them again.",
        );
      // Another tab may have changed the password via recovery. Never derive a
      // key from an envelope retained before that change.
      const latest = await request<{
        envelope: Envelope;
        version: number;
      } | null>("/vault");
      if (!current()) return;
      setStored(latest);
      if (stored && !latest)
        throw new Error(
          "Your stored vault is unavailable. Reload or contact the server operator; no content was replaced.",
        );
      if (!latest) {
        const made = await createVault(password);
        if (!current()) return;
        const result = await request<{ version: number }>("/vault", "PUT", {
          envelope: made.envelope,
          version: 0,
        });
        setStored({ envelope: made.envelope, version: result.version });
        if (!current()) return;
        setKey(made.key);
        setIssued(made.recoveryKey);
      } else if (recoveryMode) {
        const recovered = await recoverVault(
          latest.envelope,
          recovery,
          password,
        );
        if (!current()) return;
        const result = await request<{ version: number }>("/vault", "PUT", {
          envelope: recovered.envelope,
          version: latest.version,
        });
        setStored({ envelope: recovered.envelope, version: result.version });
        if (!current()) return;
        setKey(recovered.key);
        setContent(recovered.text);
        setRecoveryMode(false);
      } else {
        const opened = await unlockVault(latest.envelope, password);
        if (!current()) return;
        setKey(opened.key);
        setContent(opened.text);
      }
      setPassword("");
      setConfirmation("");
      setRecovery("");
    } catch (e) {
      if (!current()) return;
      setError(
        e instanceof Error
          ? e.name === "OperationError"
            ? "Unable to unlock. Check your password or recovery key."
            : e.message
          : "Unable to open vault.",
      );
    } finally {
      if (generation.current === operation) setBusy(false);
    }
  }
  async function save() {
    if (!stored || !key) return;
    const operation = ++generation.current;
    const current = () => generation.current === operation && !document.hidden;
    setBusy(true);
    setError("");
    try {
      const envelope = await saveVault(stored.envelope, key, content);
      if (!current()) return;
      const r = await request<{ version: number }>("/vault", "PUT", {
        envelope,
        version: stored.version,
      });
      setStored({ envelope, version: r.version });
      if (!current()) return;
      setSaved("Encrypted and saved.");
    } catch (e) {
      if (current()) setError((e as Error).message);
    } finally {
      if (generation.current === operation) setBusy(false);
    }
  }
  const heading = key
    ? issued
      ? "Save your recovery key now"
      : "Your private space is open"
    : !loaded
      ? "Your private space"
      : !stored
        ? "Create your private space"
        : recoveryMode
          ? "Use your recovery key"
          : "Your private space is locked";
  return (
    <section className={"vault-panel panel" + (key ? " is-open" : "")}>
      <div className="vault-heading">
        <span className="vault-lock" aria-hidden="true">
          {key ? "🔓" : "🔒"}
        </span>
        <h2>{heading}</h2>
        {(key || busy) && (
          <button onClick={lock}>{key ? "Lock now" : "Cancel"}</button>
        )}
      </div>
      {loaded && !key && (
        <p className="muted">
          {!stored
            ? `A place only ${ownerName || "you"} can read. Choose a password just for it.`
            : recoveryMode
              ? "Enter the recovery key you saved, then choose a new password."
              : "Enter your vault password to open it. It locks itself when you leave."}
        </p>
      )}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {!loaded ? (
        <p className="muted">
          {error
            ? "Could not load your encrypted vault. Reload the page to retry; no vault was created or replaced."
            : "Loading encrypted vault…"}
        </p>
      ) : !key ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
          className="stack"
        >
          {recoveryMode && (
            <label>
              Recovery key
              <input
                required
                autoComplete="off"
                value={recovery}
                onChange={(e) => setRecovery(e.target.value)}
              />
            </label>
          )}
          <label>
            {!stored
              ? "Create a separate vault password"
              : recoveryMode
                ? "New vault password"
                : "Vault password"}
            <input
              name="vaultPassword"
              type={showPassword ? "text" : "password"}
              minLength={stored && !recoveryMode ? 1 : 12}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={
                !stored || recoveryMode ? "new-password" : "current-password"
              }
            />
          </label>
          <button
            type="button"
            className="quiet"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? "Hide vault password" : "Show vault password"}
          </button>
          {(!stored || recoveryMode) && (
            <label>
              Confirm vault password
              <input
                name="vaultConfirmation"
                type={showPassword ? "text" : "password"}
                value={confirmation}
                required
                minLength={12}
                autoComplete="new-password"
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </label>
          )}
          <div className="vault-actions">
            <button className="primary" disabled={busy}>
              {busy
                ? "Working…"
                : !stored
                  ? "Create private space"
                  : recoveryMode
                    ? "Recover & set password"
                    : "Unlock"}
            </button>
            {stored && (
              <button
                type="button"
                onClick={() => {
                  setRecoveryMode(!recoveryMode);
                  setError("");
                }}
              >
                {recoveryMode ? "Use password instead" : "Use recovery key"}
              </button>
            )}
          </div>
          <p className="fine">
            Only your password or recovery key opens this; lose both and nobody
            can. It locks after five minutes without use or when you leave the
            tab, and unsaved text is cleared.
          </p>
        </form>
      ) : (
        <>
          {issued ? (
            <div className="recovery">
              <p>
                This key can unlock your vault and reset its password. It will
                not be shown again.
              </p>
              <code>{issued}</code>
              <div className="actions">
                <button
                  onClick={() =>
                    download("home-vault-recovery.json", {
                      recoveryKey: issued,
                      instructions:
                        "Store securely outside this application. Anyone with this key and the encrypted vault can decrypt it.",
                    })
                  }
                >
                  Download recovery key
                </button>
                <button onClick={() => setIssued("")}>
                  I saved it securely
                </button>
              </div>
            </div>
          ) : (
            <>
              <label>
                What’s on your mind
                <textarea
                  rows={14}
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setSaved("");
                  }}
                  placeholder="Only you can read this."
                />
              </label>
              <div className="actions">
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => void save()}
                >
                  Encrypt & save
                </button>
                <span role="status">{saved}</span>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
