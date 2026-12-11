import { useEffect, useRef, useState } from "react";
import { request, download } from "./api";
import {
  createVault,
  unlockVault,
  saveVault,
  recoverVault,
  type Envelope,
} from "./vault-crypto";
export default function Vault() {
  const generation = useRef(0);
  const [stored, setStored] = useState<{
      envelope: Envelope;
      version: number;
    } | null>(null),
    [loaded, setLoaded] = useState(false),
    [key, setKey] = useState<CryptoKey | null>(null),
    [content, setContent] = useState(""),
    [password, setPassword] = useState(""),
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
      if (!stored) {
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
          stored.envelope,
          recovery,
          password,
        );
        if (!current()) return;
        const result = await request<{ version: number }>("/vault", "PUT", {
          envelope: recovered.envelope,
          version: stored.version,
        });
        setStored({ envelope: recovered.envelope, version: result.version });
        if (!current()) return;
        setKey(recovered.key);
        setContent(recovered.text);
      } else {
        const opened = await unlockVault(stored.envelope, password);
        if (!current()) return;
        setKey(opened.key);
        setContent(opened.text);
      }
      setPassword("");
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
  return (
    <section className="vault-panel panel">
      <div className="section-heading">
        <div>
          <span className="kicker">ONLY YOU HOLD THE KEY</span>
          <h2>Room to think</h2>
        </div>
        {(key || busy) && (
          <button onClick={lock}>{key ? "Lock vault" : "Cancel unlock"}</button>
        )}
      </div>
      <p className="muted">
        Your mental-load list is encrypted on this device. Household
        administrators cannot unlock stored content. Keep your recovery key
        somewhere safe.
      </p>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {!loaded && !error ? (
        <p>Loading encrypted vault…</p>
      ) : !key ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
          className="stack narrow"
        >
          <label>
            {!stored
              ? "Create a separate vault password"
              : recoveryMode
                ? "New vault password"
                : "Vault password"}
            <input
              type="password"
              minLength={stored && !recoveryMode ? 1 : 12}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
            />
          </label>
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
          <button className="primary" disabled={busy}>
            {busy
              ? "Working…"
              : !stored
                ? "Create encrypted vault"
                : recoveryMode
                  ? "Recover & set password"
                  : "Unlock vault"}
          </button>
          {stored && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setRecoveryMode(!recoveryMode);
                setError("");
              }}
            >
              {recoveryMode
                ? "Use password instead"
                : "Forgot vault password? Use recovery key"}
            </button>
          )}
          <p className="fine">
            Losing both password and recovery key means losing access. Vaults
            lock when you leave the tab or after five minutes of inactivity.
            Unsaved text is cleared when locked.
          </p>
        </form>
      ) : (
        <>
          {issued ? (
            <div className="recovery">
              <h3>Save your recovery key now</h3>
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
                Your private mental-load list
                <textarea
                  rows={14}
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setSaved("");
                  }}
                  placeholder="What’s on your mind?"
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
