// Built-in theme template ids, shared by the server and the client.
export const THEME_IDS = [
  "earthy",
  "sunset-coral",
  "energetic",
  "futuristic",
  "industrial",
  "electric",
];
export const DEFAULT_THEME = "earthy";
// Earlier ids stay readable so saved preferences keep working.
export const THEME_ALIASES = {
  signal: "earthy",
  daylight: "energetic",
  midnight: "futuristic",
  "cream-forest": "earthy",
  "frost-sapphire": "energetic",
  "midnight-emerald": "futuristic",
  "ink-bone": "industrial",
  "plum-peach": "sunset-coral",
};
/** Themes a member may pick: all, or the admin's choice plus the default. */
export const allowedThemes = (settings, role) =>
  role === "admin" || !Array.isArray(settings?.memberThemes)
    ? THEME_IDS
    : THEME_IDS.filter(
        (id) =>
          settings.memberThemes.includes(id) ||
          id === resolveTheme(settings.theme),
      );
/** A member's own theme while it is allowed. The saved choice is kept. */
export const memberTheme = (member, settings) => {
  const own = member?.preferences?.theme;
  return own && allowedThemes(settings, member.role).includes(resolveTheme(own))
    ? resolveTheme(own)
    : undefined;
};
export const resolveTheme = (id) => {
  const value = THEME_ALIASES[id] || id;
  return THEME_IDS.includes(value) ? value : DEFAULT_THEME;
};
