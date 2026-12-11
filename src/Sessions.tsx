import { useEffect, useState } from "react";
import { request } from "./api";
import type { Bootstrap } from "./types";
type Session = {
  id: string;
  kind: string;
  name: string | null;
  expires_at: string;
  current: boolean;
  display_id: string | null;
};
type AccessMember = {
  id: string;
  name: string;
  role: string;
  disabled_at: string | null;
};
export default function Sessions({
  state,
  refresh,
}: {
  state: Bootstrap;
  refresh: () => Promise<void>;
}) {
  const [sessions, setSessions] = useState<Session[]>([]),
    [members, setMembers] = useState<AccessMember[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    setSessions((await request<{ sessions: Session[] }>("/sessions")).sessions);
    if (state.me?.role === "admin")
      setMembers(
        (await request<{ members: AccessMember[] }>("/admin/members")).members,
      );
  }
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  async function act(path: string, method: string, message: string) {
    if (!confirm(message)) return;
    setBusy(true);
    setError("");
    try {
      await request(path, method, {});
      await refresh();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel full">
      <h2>Device sessions & member access</h2>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="fine">
        Revoking a wall display also signs out its unlocked profiles. Removing
        access preserves content and the encrypted vault; it disconnects
        external calendars.
      </p>
      {sessions.map((s) => (
        <div className="setting-row" key={s.id}>
          <span>
            {s.name || "Shared display"} · {s.kind}
            {s.current ? " · this session" : ""}
            <small>Expires {new Date(s.expires_at).toLocaleString()}</small>
          </span>
          <button
            disabled={busy}
            onClick={() =>
              void act(
                "/sessions/" + s.id,
                "DELETE",
                "Revoke this device session?",
              )
            }
          >
            Revoke session
          </button>
        </div>
      ))}
      {members.map((m) => (
        <div className="setting-row" key={m.id}>
          <span>
            {m.name} · {m.disabled_at ? "Access removed" : m.role}
          </span>
          {m.id !== state.me?.id && (
            <div className="actions">
              {!m.disabled_at && (
                <button
                  disabled={busy}
                  onClick={() =>
                    void act(
                      "/members/" + m.id + "/revoke-sessions",
                      "POST",
                      "Sign this member out on every device?",
                    )
                  }
                >
                  Sign out all devices
                </button>
              )}
              <button
                disabled={busy}
                onClick={() =>
                  void act(
                    "/members/" + m.id + (m.disabled_at ? "/restore" : ""),
                    m.disabled_at ? "POST" : "DELETE",
                    m.disabled_at
                      ? "Restore this member’s access?"
                      : "Remove access and disconnect calendars? Owned content will be preserved.",
                  )
                }
              >
                {m.disabled_at ? "Restore access" : "Remove access"}
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
