import { useEffect, useState } from "react";
import { request } from "./api";

type Check = {
  id: string;
  status: "ok" | "warn" | "fail";
  title: string;
  detail: string;
  fix: string;
};
const marks = {
  ok: ["✓", "Fine"],
  warn: ["!", "Worth a look"],
  fail: ["✕", "Needs fixing"],
};

/** Compares the server's settings with how this browser reaches it. */
export default function SetupChecks({
  onResult,
}: {
  onResult?: (blocked: boolean) => void;
}) {
  const [checks, setChecks] = useState<Check[] | null>(null),
    [error, setError] = useState(""),
    [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    request<{ checks: Check[] }>(
      "/setup/check?" +
        new URLSearchParams({
          origin: location.origin,
          time: String(Date.now()),
        }),
    )
      .then((r) => {
        if (!current) return;
        setChecks(r.checks);
        onResult?.(r.checks.some((c) => c.status === "fail"));
      })
      .catch((e) => current && setError(e.message));
    return () => {
      current = false;
    };
  }, [round]);
  const open = checks?.filter((c) => c.status !== "ok") || [],
    fine = checks?.filter((c) => c.status === "ok") || [];
  return (
    <div className="setup-checks" aria-live="polite">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!checks && !error && <p className="muted">Checking the server…</p>}
      {open.map((c) => (
        <div className={`setup-check is-${c.status}`} key={c.id}>
          <span
            className="check-mark"
            role="img"
            aria-label={marks[c.status][1]}
          >
            {marks[c.status][0]}
          </span>
          <div>
            <strong>{c.title}</strong>
            <p>{c.detail}</p>
            {c.fix && <code>{c.fix}</code>}
          </div>
        </div>
      ))}
      {fine.length > 0 && (
        <details>
          <summary>
            {open.length ? `${fine.length} other checks are fine` : "All good"}
          </summary>
          <ul>
            {fine.map((c) => (
              <li key={c.id}>
                {c.title}
                {c.detail && <small>{c.detail}</small>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {(open.length > 0 || error) && (
        <p className="fine">
          After changing a server setting, recreate the app container, then
          check again. Settings are in the .env file next to compose.yaml.
        </p>
      )}
      <button type="button" onClick={() => setRound(round + 1)}>
        Check again
      </button>
    </div>
  );
}
