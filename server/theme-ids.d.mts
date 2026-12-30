export declare const THEME_IDS: string[];
export declare const DEFAULT_THEME: string;
export declare const THEME_ALIASES: Record<string, string>;
export declare function resolveTheme(id?: string): string;
type ThemeSettings = { theme?: string; memberThemes?: string[] | null };
export function allowedThemes(
  settings: ThemeSettings | undefined,
  role: string | undefined,
): string[];
export function memberTheme(
  member: { role: string; preferences?: { theme?: string } } | null | undefined,
  settings: ThemeSettings | undefined,
): string | undefined;
