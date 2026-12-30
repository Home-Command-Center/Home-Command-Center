import { useEffect, useState } from "react";
import { isNight, type Night } from "./night";

const AWAKE = 60000;
/** Dark hours of a wall screen. A touch or key wakes it for a minute, and does
 *  nothing else: the button under the finger must not be pressed as well. */
export function useNight(night: Night | undefined, now: Date, zone: string) {
  const hours = isNight(night, now, zone),
    // The screen also starts awake, so it stays readable after a PIN.
    [awake, setAwake] = useState(true),
    dark = hours && !awake;
  useEffect(() => {
    if (!hours) setAwake(true);
  }, [hours]);
  useEffect(() => {
    if (!hours) return;
    if (dark) {
      const key = (e: KeyboardEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setAwake(true);
      };
      addEventListener("keydown", key, true);
      return () => removeEventListener("keydown", key, true);
    }
    let timer: ReturnType<typeof setTimeout>;
    const used = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setAwake(false), AWAKE);
    };
    used();
    addEventListener("pointerdown", used);
    addEventListener("keydown", used);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerdown", used);
      removeEventListener("keydown", used);
    };
  }, [hours, dark]);
  return { dark, wake: () => setAwake(true) };
}

/** Almost black, with a dim clock that moves so it never burns in. */
export default function NightScreen({
  now,
  zone,
  onWake,
}: {
  now: Date;
  zone: string;
  onWake: () => void;
}) {
  const minute = Math.floor(now.getTime() / 60000);
  return (
    <button
      type="button"
      className="night-screen"
      aria-label="Wake the screen"
      onClick={onWake}
    >
      <time
        style={{
          left: 8 + ((minute * 17) % 55) + "%",
          top: 8 + ((minute * 23) % 70) + "%",
        }}
      >
        {new Intl.DateTimeFormat([], {
          timeZone: zone,
          hour: "numeric",
          minute: "2-digit",
        }).format(now)}
      </time>
    </button>
  );
}
