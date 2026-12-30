/** The household's quiet hours for wall screens. */
export type Night = { on: boolean; from: string; to: string };
export const DEFAULT_NIGHT: Night = { on: false, from: "21:00", to: "06:30" };

/** Whether wall screens are dark now. The hours may run past midnight. */
export function isNight(night: Night | undefined, now: Date, zone: string) {
  if (!night?.on) return false;
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  return night.from < night.to
    ? night.from <= time && time < night.to
    : night.from <= time || time < night.to;
}

/** A few pixels of movement, so no line stays on the same spot for days. */
export function drift(now: Date) {
  const step = Math.floor(now.getTime() / 300000);
  return { x: -(step % 4), y: -(Math.floor(step / 4) % 4) };
}
