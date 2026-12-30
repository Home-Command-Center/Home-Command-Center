export type Weather = {
  configured: boolean;
  unavailable?: boolean;
  label?: string;
  temperature?: number;
  high?: number;
  low?: number;
  condition?: string;
  day?: boolean;
  unit?: string;
  provider?: string;
  /** Seconds east of UTC at that place. */
  offset?: number;
  name?: string;
  places?: Weather[];
};

/** Local clock time at a place, from its UTC offset. */
export function placeTime(w: Weather, now: Date) {
  return new Date(now.getTime() + (w.offset || 0) * 1000).toLocaleTimeString(
    [],
    { hour: "numeric", minute: "2-digit", timeZone: "UTC" },
  );
}

const conditions: Record<string, [string, string, string?]> = {
  clear: ["Clear", "☀️", "🌙"],
  partly: ["Partly cloudy", "⛅", "☁️"],
  cloudy: ["Cloudy", "☁️"],
  fog: ["Foggy", "🌫️"],
  drizzle: ["Drizzle", "🌦️"],
  rain: ["Rain", "🌧️"],
  snow: ["Snow", "🌨️"],
  storm: ["Thunderstorm", "⛈️"],
};

export function weatherEmoji(w: Weather | null) {
  const c = conditions[w?.condition || ""];
  if (!c) return "🌤️";
  return w?.day === false && c[2] ? c[2] : c[1];
}
export const weatherLabel = (condition?: string) =>
  conditions[condition || ""]?.[0] || "Weather";

/** The wall strip's weather, such as "11° light rain"; empty when unknown. */
export function weatherWords(w: Weather | null) {
  if (!w?.configured || w.unavailable || !Number.isFinite(w.temperature))
    return "";
  return `${w.temperature}° ${conditions[w.condition || ""]?.[0].toLowerCase() || ""}`.trim();
}
