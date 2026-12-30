import type { Bootstrap } from "./types";

export type Star = Bootstrap["completions"][number];
export type StarPage = { stars: Star[]; next: string | null };

/** Stars newest first, for "everyone" or one person: the recent ones, then the
 *  older pages loaded so far. An old one-time chore waits for its page, so the
 *  list never skips the stars in between. */
export function starsEarned(
  completions: Star[],
  since: string | undefined,
  older: Star[],
  filter: string,
) {
  const start = since ? Date.parse(since) : -Infinity,
    // One not yet synced was made just now.
    time = (c: Star) => (c.created_at ? Date.parse(c.created_at) : Infinity),
    recent = completions
      .filter((c) => c.stars > 0 && time(c) >= start)
      .sort((a, b) => (time(a) === time(b) ? 0 : time(b) - time(a)));
  return [...recent, ...older].filter(
    (c) => filter === "everyone" || c.member_id === filter,
  );
}

/** The day a star was for. A task for one day can be ticked off the day after; weekly
 *  and one-time tasks have no single day, so they show when they were done. */
export const starDay = (c: Star, repeat = c.repeat) =>
  // After a schedule change, an older star can still have the period "once".
  (repeat === "daily" || repeat === "days") && c.period !== "once"
    ? c.period + "T12:00:00"
    : c.created_at;
