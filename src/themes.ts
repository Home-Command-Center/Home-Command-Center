import { THEME_ALIASES } from "../server/theme-ids.mjs";
import type { CSSProperties } from "react";
// The six built-in themes. docs/THEMES.md lists them, and a test keeps both the same.
export const THEMES = [
  {
    id: "earthy",
    name: "Earthy & warm",
    bg: "#F3EFE4",
    surface: "#FBF8F1",
    ink: "#2E2218",
    muted: "#6B5A4A",
    accent: "#5A3E2B",
    on: "#FFFFFF",
    soft: "#E6ECDC",
    line: "#D3C9B4",
    displayFont: '"Fraunces Variable", Georgia, serif',
    bodyFont: '"Figtree Variable", system-ui, sans-serif',
    modules: {
      calendar: "#4F6E38",
      routines: "#4F6E38",
      chores: "#A8620F",
      meals: "#8A3F1F",
      lists: "#5A3E2B",
      notes: "#6B5A4A",
      rewards: "#A8620F",
    },
    radius: "14px",
  },
  {
    id: "sunset-coral",
    name: "Sunset Coral",
    bg: "#FFE5DE",
    surface: "#FFF6F3",
    ink: "#351016",
    muted: "#7A4A50",
    accent: "#A52E36",
    on: "#FFFFFF",
    soft: "#FFD4C7",
    line: "#C88680",
    displayFont: '"Fraunces Variable", Georgia, serif',
    bodyFont: '"Figtree Variable", system-ui, sans-serif',
    modules: {
      calendar: "#A52E36",
      routines: "#6B2A5A",
      chores: "#C2410C",
      meals: "#E25454",
      lists: "#351016",
      notes: "#7A4A50",
      rewards: "#B3541E",
    },
    radius: "16px",
  },
  {
    id: "energetic",
    name: "Energetic, modern & vibrant",
    bg: "#F9F9F9",
    surface: "#FFFFFF",
    ink: "#171717",
    muted: "#5D5D5D",
    accent: "#171717",
    on: "#FFF21A",
    soft: "#F1F1F1",
    line: "#DEDEDE",
    displayFont: '"Sora Variable", system-ui, sans-serif',
    bodyFont: '"Figtree Variable", system-ui, sans-serif',
    modules: {
      calendar: "#7B3FF2",
      routines: "#0B8F7A",
      chores: "#171717",
      meals: "#E0442F",
      lists: "#7B3FF2",
      notes: "#5D5D5D",
      rewards: "#B49B00",
    },
    radius: "18px",
  },
  {
    id: "futuristic",
    name: "Dark, bold & futuristic",
    bg: "#171717",
    surface: "#222322",
    ink: "#F2F2F2",
    muted: "#A3A8A3",
    accent: "#39C95A",
    on: "#0B1A0F",
    soft: "#2C2E2C",
    line: "#3A3D3A",
    displayFont: '"Space Grotesk Variable", system-ui, sans-serif',
    bodyFont: '"Figtree Variable", system-ui, sans-serif',
    modules: {
      calendar: "#39C95A",
      routines: "#5FD3C4",
      chores: "#E0B23A",
      meals: "#FF6B5E",
      lists: "#9AA7FF",
      notes: "#C9C9C9",
      rewards: "#E0B23A",
    },
    radius: "10px",
  },
  {
    id: "industrial",
    name: "Industrial & bold",
    bg: "#2A2A2A",
    surface: "#333333",
    ink: "#F0F0F0",
    muted: "#C0C0C0",
    accent: "#E10600",
    // The accent is too dark for text on these greys.
    accentText: "#FF867B",
    on: "#FFFFFF",
    soft: "#3D3D3D",
    line: "#4A4A4A",
    displayFont: '"Archivo Variable", system-ui, sans-serif',
    bodyFont: '"Archivo Variable", system-ui, sans-serif',
    modules: {
      calendar: "#C0C0C0",
      routines: "#C0C0C0",
      chores: "#FF4A3D",
      meals: "#FF4A3D",
      lists: "#C0C0C0",
      notes: "#C0C0C0",
      rewards: "#FFB020",
    },
    radius: "4px",
  },
  {
    id: "electric",
    name: "Electric & dramatic",
    bg: "#050505",
    surface: "#140A22",
    ink: "#F4F2FF",
    muted: "#A9A2C4",
    accent: "#00E5FF",
    on: "#050505",
    soft: "#3B0A6B",
    line: "#2A1A45",
    displayFont: '"Space Grotesk Variable", system-ui, sans-serif',
    bodyFont: '"Figtree Variable", system-ui, sans-serif',
    modules: {
      calendar: "#00E5FF",
      routines: "#7CF5C4",
      chores: "#FFD166",
      meals: "#FF7AA8",
      lists: "#C86BFF",
      notes: "#A9A2C4",
      rewards: "#FFD166",
    },
    radius: "12px",
  },
] as const;
export function getTheme(name?: string) {
  const aliases: Record<string, string> = THEME_ALIASES;
  return (
    THEMES.find((t) => t.id === (aliases[name || ""] || name)) || THEMES[0]
  );
}
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const x = parseInt(hex.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG contrast between two colours, from 1 to 21. */
export function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
/** Near-black or white, whichever reads better on this colour. */
export function inkOn(hex: string) {
  // 0.198 is where both give the same contrast.
  return luminance(hex) > 0.198 ? "#171717" : "#FFFFFF";
}
/** This colour for text: moved towards the template's ink only as far as needed
 *  to read at 4.5:1 on its page, cards and soft surfaces. */
export function textColour(
  hex: string,
  t: { bg: string; surface: string; soft: string; ink: string },
) {
  for (let step = 0; step < 20; step++) {
    const mixed =
      "#" +
      [1, 3, 5]
        .map((i) => {
          const from = parseInt(hex.slice(i, i + 2), 16),
            to = parseInt(t.ink.slice(i, i + 2), 16);
          return Math.round(from + ((to - from) * step) / 20)
            .toString(16)
            .padStart(2, "0");
        })
        .join("")
        .toUpperCase();
    if ([t.bg, t.surface, t.soft].every((on) => contrast(mixed, on) >= 4.5))
      return mixed;
  }
  return t.ink;
}
export function themeVariables(name?: string): CSSProperties {
  const t = getTheme(name);
  return {
    // Scrollbars and date pickers drawn by the browser follow the template.
    colorScheme: inkOn(t.surface) === "#FFFFFF" ? "dark" : "light",
    // Dark parts of an emoji need a light edge on a dark surface.
    "--emoji-edge":
      inkOn(t.surface) === "#FFFFFF" ? "#ffffffb3" : "transparent",
    "--bg": t.bg,
    "--surface": t.surface,
    "--ink": t.ink,
    "--muted": t.muted,
    "--accent": t.accent,
    "--accent-ink": t.on,
    // The accent, delete, waiting and synced colours when they are text or thin lines.
    "--accent-text": textColour("accentText" in t ? t.accentText : t.accent, t),
    "--danger-text": textColour("#BB4D5B", t),
    "--ok-text": textColour("#2E8B57", t),
    "--waiting-text": textColour("#B66B3E", t),
    "--soft": t.soft,
    "--line": t.line,
    "--sidebar": t.surface,
    "--sidebar-muted": t.muted,
    "--font-display": t.displayFont,
    "--font-body": t.bodyFont,
    "--module-calendar": t.modules.calendar,
    "--on-module-calendar": inkOn(t.modules.calendar),
    "--module-routines": t.modules.routines,
    "--on-module-routines": inkOn(t.modules.routines),
    "--module-chores": t.modules.chores,
    "--on-module-chores": inkOn(t.modules.chores),
    "--module-meals": t.modules.meals,
    "--on-module-meals": inkOn(t.modules.meals),
    "--module-lists": t.modules.lists,
    "--on-module-lists": inkOn(t.modules.lists),
    "--module-notes": t.modules.notes,
    "--on-module-notes": inkOn(t.modules.notes),
    "--module-rewards": t.modules.rewards,
    "--on-module-rewards": inkOn(t.modules.rewards),
    "--radius": t.radius,
  } as CSSProperties;
}
