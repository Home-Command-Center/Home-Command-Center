import { themeVariables, getTheme } from "./themes";
import { useState, useEffect, type CSSProperties } from "react";
import type { Bootstrap, Resource } from "./types";
import CalendarDisplay from "./CalendarDisplay";
import FamilyBoard from "./FamilyBoard";
import MemberAvatar from "./MemberAvatar";
import DeviceMode from "./DeviceMode";
import { request } from "./api";
import { type Weather, weatherWords } from "./weather";
import { Pill } from "./SharedComponents";
import { drift } from "./night";
import NightScreen, { useNight } from "./NightScreen";
export default function WallDisplay({
  state,
  weather,
  refresh,
  unlock,
}: {
  state: Bootstrap;
  weather: Weather | null;
  refresh: () => Promise<void>;
  unlock: (memberId?: string, chore?: Resource) => void;
}) {
  const [now, setNow] = useState(new Date()),
    [error, setError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(timer);
  }, []);
  const calendar = state.displayMode === "calendar",
    zone = state.household.settings.timezone || "UTC",
    { dark, wake } = useNight(state.household.settings.night, now, zone),
    move = drift(now);
  const tick = async (list: Resource, itemId: string, done: boolean) => {
    try {
      await request("/display/lists/" + list.id, "POST", {
        itemId,
        done,
        version: list.version,
      });
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
    await refresh();
  };
  return (
    <div
      className="app wall-display"
      data-mode={calendar ? "calendar" : "board"}
      data-theme={
        getTheme(state.deviceTheme || state.household.settings.theme).id
      }
      style={
        {
          ...themeVariables(
            state.deviceTheme || state.household.settings.theme,
          ),
          "--drift-x": move.x + "px",
          "--drift-y": move.y + "px",
        } as CSSProperties
      }
    >
      {dark && <NightScreen now={now} zone={zone} onWake={wake} />}
      <header className="wall-strip">
        <div>
          <h1>
            {new Intl.DateTimeFormat([], {
              timeZone: zone,
              weekday: "long",
              day: "numeric",
              month: "long",
            }).format(now)}
          </h1>
          <div className="wall-members">
            {state.members.map((m) => (
              <span key={m.id}>
                <MemberAvatar member={m} />
                {m.name}
              </span>
            ))}
          </div>
        </div>
        <div className="wall-meta">
          <Pill>Locked: {calendar ? "Calendar Display" : "Family Board"}</Pill>
          {weatherWords(weather) && <span>{weatherWords(weather)}</span>}
          {!calendar && (
            <button onClick={() => unlock()}>Unlock profile</button>
          )}
          <DeviceMode
            className=""
            members={state.members}
            currentMode={calendar ? "calendar" : "board"}
            defaultTheme={state.household.settings.theme}
            refresh={refresh}
          />
          <time className="wall-clock">
            {new Intl.DateTimeFormat([], {
              timeZone: zone,
              hour: "numeric",
              minute: "2-digit",
            }).format(now)}
          </time>
        </div>
      </header>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {calendar ? (
        <CalendarDisplay state={state} now={now} />
      ) : (
        <FamilyBoard
          state={state}
          now={now}
          unlock={unlock}
          onTick={(list, itemId, done) => void tick(list, itemId, done)}
        />
      )}
    </div>
  );
}
