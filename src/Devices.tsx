import { ask } from "./ConfirmDialog";
import { useEffect, useState } from "react";
import { request, requestReauthentication } from "./api";
import type { Bootstrap } from "./types";
import DeviceMode from "./DeviceMode";
import { Pill } from "./SharedComponents";

type Session = {
  id: string;
  kind: "personal" | "pin" | "display";
  display_mode?: string;
  name: string | null;
  created_at: string;
  current: boolean;
};
const day = (value: string) =>
  new Date(value).toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Signed-in devices and locked wall screens, with a way to release each. */
export default function Devices({
  state,
  refresh,
}: {
  state: Bootstrap;
  refresh: () => Promise<void>;
}) {
  const [sessions, setSessions] = useState<Session[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    setSessions((await request<{ sessions: Session[] }>("/sessions")).sessions);
  }
  useEffect(() => {
    if (state.sensitiveAccess) void load().catch((e) => setError(e.message));
    // Members change when someone is signed out or removed beside this card.
  }, [state.sensitiveAccess, state.members]);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel module-card">
      <div className="card-head">
        <h2>Devices</h2>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!state.sensitiveAccess && (
        <>
          <p className="muted">
            Confirm your account password to see and sign out devices.
          </p>
          <button
            disabled={busy}
            onClick={() => void run(() => requestReauthentication())}
          >
            Confirm password
          </button>
        </>
      )}
      {state.sensitiveAccess &&
        sessions.map((s) => {
          const wall = s.kind === "display",
            name = wall
              ? "Shared screen"
              : s.kind === "pin"
                ? `${s.name} on a shared screen`
                : `${s.name}’s device`;
          return (
            <div className="overview-row device-row" key={s.id}>
              <span className="reward-name">
                {name}
                <small>Since {day(s.created_at)}</small>
              </span>
              <span className="row-end">
                {wall && (
                  <Pill>
                    {s.display_mode === "calendar"
                      ? "Calendar Display"
                      : "Family Board"}{" "}
                    · locked
                  </Pill>
                )}
                {s.current && <Pill>This device</Pill>}
                <button
                  disabled={busy}
                  aria-label={`${wall ? "Release" : "Sign out"} ${name}, since ${day(s.created_at)}`}
                  onClick={async () => {
                    if (
                      await ask(
                        wall
                          ? {
                              title: "Release this shared screen?",
                              body: "It goes back to the sign-in page, and anyone unlocked on it is signed out.",
                              action: "Release",
                            }
                          : s.current
                            ? {
                                title: "Sign out this device?",
                                body: "You will need to sign in again.",
                                action: "Sign out",
                              }
                            : {
                                title: `Sign out ${name}?`,
                                action: "Sign out",
                              },
                      )
                    )
                      void run(() =>
                        request("/sessions/" + s.id, "DELETE", {}),
                      );
                  }}
                >
                  {wall ? "Release" : "Sign out"}
                </button>
              </span>
            </div>
          );
        })}
      {state.me && state.me.role !== "child" && (
        <div className="overview-row device-row">
          <span className="reward-name">
            Turn this device into a wall screen
            <small>Family Board or Calendar Display</small>
          </span>
          <span className="row-end">
            <DeviceMode
              members={state.members}
              me={state.me}
              currentMode="hub"
              className=""
              defaultTheme={state.household.settings.theme}
              refresh={refresh}
            />
          </span>
        </div>
      )}
    </section>
  );
}
