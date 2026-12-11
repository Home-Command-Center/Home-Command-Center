import { useState } from "react";
import { request } from "./api";
export default function Reauthentication({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel: () => void;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="modal-backdrop">
      <section
        className="panel unlock-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reauth-title"
      >
        <h2 id="reauth-title">Confirm your account password</h2>
        <p>
          Sensitive actions on this display require your password. Access lasts
          five minutes and ends when you lock.
        </p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget,
              password = new FormData(form).get("password");
            setBusy(true);
            setError("");
            void request("/reauth", "POST", { password })
              .then(() => {
                form.reset();
                onDone();
              })
              .catch((e) => setError(e.message))
              .finally(() => setBusy(false));
          }}
        >
          <label>
            Account password
            <input
              name="password"
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              maxLength={256}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={busy}>
            Confirm password
          </button>
          <button type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        </form>
      </section>
    </div>
  );
}
