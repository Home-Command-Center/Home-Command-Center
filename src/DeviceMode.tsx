import { THEMES, getTheme } from "./themes";
import { useState } from "react";
import { request, pending } from "./api";
import type { Member } from "./types";
export default function DeviceMode({
  refresh,
  members,
  me,
  currentMode = "hub",
  defaultTheme,
  className = "quiet",
}: {
  refresh: () => Promise<void>;
  members: Member[];
  /** Who is signed in; nobody on a locked screen. */
  me?: { id: string } | null;
  currentMode?: "hub" | "board" | "calendar";
  defaultTheme?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState(""),
    // The likely wish: leave a locked screen, or lock an open one.
    [mode, setMode] = useState(currentMode === "hub" ? "board" : "hub"),
    [done, setDone] = useState(""),
    adults = members
      .filter((m) => m.role !== "child")
      .sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin")),
    [memberId, setMemberId] = useState(me?.id || adults[0]?.id || ""),
    [forgot, setForgot] = useState(false),
    locked = currentMode !== "hub",
    // Signed in as someone, a PIN only works for that person.
    canPin =
      !!adults.find((m) => m.id === memberId)?.has_pin &&
      (locked || memberId === me?.id),
    pin = canPin && !forgot;
  return (
    <>
      <button className={className} onClick={() => setOpen(!open)}>
        Device mode
      </button>
      {open && (
        <form
          className="panel stack mode-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const body = Object.fromEntries(new FormData(e.currentTarget));
            setError("");
            try {
              if (pending().length)
                throw new Error("Sync pending changes before changing mode.");
              if (mode === currentMode && mode === "hub")
                throw new Error(
                  "This device already uses Web. Choose Family Board or Calendar Display to lock it to a wall layout.",
                );
              await request("/display/mode", "POST", body);
              setDone(
                mode === "hub"
                  ? "Back to Web on this device."
                  : "Switching this device to " +
                      (mode === "board" ? "Family Board" : "Calendar Display") +
                      "…",
              );
              await refresh();
              // Cookies changed: reload so the new layout always takes over.
              window.location.reload();
            } catch (err) {
              setError((err as Error).message);
            }
          }}
        >
          <h2>Device mode</h2>
          {done && <p role="status">{done}</p>}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <label>
            Mode
            <select
              name="mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as typeof mode)}
            >
              <option value="hub">Web (default)</option>
              <option value="board">Family Board</option>
              <option value="calendar">Calendar Display</option>
            </select>
          </label>
          <label>
            Theme (optional)
            <select name="theme" defaultValue="">
              <option value="">
                Use default — {getTheme(defaultTheme).name}
              </option>
              {THEMES.map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {theme.name}
                </option>
              ))}
            </select>
          </label>
          {mode !== "hub" && (
            <label className="toggle">
              <input type="checkbox" name="remember" value="yes" />
              Stay locked after a restart
            </label>
          )}
          <label>
            Who is changing it?
            <select
              name="memberId"
              value={memberId}
              onChange={(e) => {
                setMemberId(e.target.value);
                setForgot(false);
                setError("");
              }}
            >
              {adults.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label key={memberId + pin}>
            {pin ? "PIN" : "Password"}
            {pin ? (
              <input
                name="pin"
                type="password"
                inputMode="numeric"
                pattern="[0-9]{6,10}"
                title="6 to 10 digits"
                maxLength={10}
                required
                autoComplete="off"
              />
            ) : (
              <input
                name="password"
                type="password"
                required
                maxLength={256}
                autoComplete="current-password"
              />
            )}
          </label>
          {canPin && (
            <button
              type="button"
              className="quiet mode-forgot"
              onClick={() => setForgot(!forgot)}
            >
              {forgot ? "Use PIN instead" : "Use password instead"}
            </button>
          )}
          <div className="mode-actions">
            <button type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="primary">Set device mode</button>
          </div>
        </form>
      )}
    </>
  );
}
