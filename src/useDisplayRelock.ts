import { useEffect, useRef } from "react";
// The server deadline is an absolute cap, independent of local activity.
export default function useDisplayRelock(
  active: boolean,
  expiresAt: string | null | undefined,
  onLock: () => Promise<void>,
) {
  const latest = useRef(onLock);
  latest.current = onLock;
  useEffect(() => {
    if (!active) return;
    let idle: ReturnType<typeof setTimeout>;
    const lock = () => {
        void latest.current();
      },
      reset = () => {
        clearTimeout(idle);
        idle = setTimeout(lock, 5 * 60000);
      },
      hide = () => {
        if (document.hidden) lock();
      };
    const parsed = Date.parse(expiresAt || ""),
      remaining = Number.isFinite(parsed) ? parsed - Date.now() : 900000;
    const expiry = setTimeout(lock, Math.max(0, Math.min(900000, remaining)));
    reset();
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(idle);
      clearTimeout(expiry);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [active, expiresAt]);
}
