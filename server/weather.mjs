import { fail } from "./errors.mjs";

// Current weather for the household's town, fetched by the server. Uses
// OpenWeather when OPENWEATHER_API_KEY is set, otherwise Open-Meteo (free, no
// account). Only the town name or coordinates are sent; the browser never
// contacts the weather service. Results are cached briefly.
const GEO = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST = "https://api.open-meteo.com/v1/forecast";
const OWM = "https://api.openweathermap.org";
const TTL = 15 * 60 * 1000;

/** WMO weather code (Open-Meteo) to a simple condition. */
export function conditionFromWmo(code) {
  if (code === 0) return "clear";
  if (code <= 2) return "partly";
  if (code === 3) return "cloudy";
  if (code <= 48) return "fog";
  if (code <= 57) return "drizzle";
  if (code <= 67 || (code >= 80 && code <= 82)) return "rain";
  if (code <= 77 || code === 85 || code === 86) return "snow";
  return "storm";
}
/** OpenWeather condition id to a simple condition. */
export function conditionFromOwm(id) {
  if (id >= 200 && id < 300) return "storm";
  if (id < 400) return "drizzle";
  if (id < 600) return "rain";
  if (id < 700) return "snow";
  if (id < 800) return "fog";
  if (id === 800) return "clear";
  if (id <= 802) return "partly";
  return "cloudy";
}

async function getJson(transport, url) {
  const response = await transport(url, {
    redirect: "error",
    signal: AbortSignal.timeout(4000),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw Error("Weather service returned " + response.status);
  return response.json();
}

export function weatherService(
  transport = fetch,
  apiKey = process.env.OPENWEATHER_API_KEY || "",
) {
  const cache = new Map();
  const key = /^[A-Za-z0-9]{16,64}$/.test(apiKey) ? apiKey : "";
  async function findPlace(place) {
    const name = typeof place === "string" ? place.trim() : "";
    if (name.length < 2 || name.length > 80)
      fail(400, "Enter a town or city name.");
    let data;
    try {
      data = await getJson(
        transport,
        key
          ? `${OWM}/geo/1.0/direct?limit=1&q=${encodeURIComponent(name)}&appid=${key}`
          : `${GEO}?count=1&language=en&format=json&name=${encodeURIComponent(name)}`,
      );
    } catch {
      fail(502, "The weather service could not be reached. Try again later.");
    }
    const hit = key
      ? data?.[0] && {
          name: data[0].name,
          admin1: data[0].state,
          country_code: data[0].country,
          latitude: data[0].lat,
          longitude: data[0].lon,
        }
      : data?.results?.[0];
    if (!hit) fail(404, "That place was not found. Try a nearby city.");
    return {
      label: [hit.name, hit.admin1, hit.country_code]
        .filter(Boolean)
        .join(", ")
        .slice(0, 120),
      latitude: Number(hit.latitude),
      longitude: Number(hit.longitude),
    };
  }
  async function current(location, unit = "celsius") {
    if (!location) return { configured: false };
    const id = [location.latitude, location.longitude, unit].join();
    const hit = cache.get(id);
    if (hit && Date.now() - hit.at < TTL) return hit.value;
    if (cache.size > 50) cache.clear();
    const symbol = unit === "fahrenheit" ? "°F" : "°C";
    try {
      if (key) {
        const data = await getJson(
          transport,
          `${OWM}/data/2.5/weather?lat=${location.latitude}&lon=${location.longitude}` +
            `&units=${unit === "fahrenheit" ? "imperial" : "metric"}&appid=${key}`,
        );
        const value = {
          configured: true,
          provider: "OpenWeather",
          label: location.label,
          temperature: Math.round(Number(data.main.temp)),
          high: Math.round(Number(data.main.temp_max)),
          low: Math.round(Number(data.main.temp_min)),
          condition: conditionFromOwm(Number(data.weather?.[0]?.id)),
          day: String(data.weather?.[0]?.icon || "d").endsWith("d"),
          offset: Number(data.timezone) || 0,
          unit: symbol,
        };
        cache.set(id, { at: Date.now(), value });
        return value;
      }
      const data = await getJson(
        transport,
        `${FORECAST}?latitude=${location.latitude}&longitude=${location.longitude}` +
          `&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min` +
          `&forecast_days=1&timezone=auto&temperature_unit=${unit === "fahrenheit" ? "fahrenheit" : "celsius"}`,
      );
      const value = {
        configured: true,
        provider: "Open-Meteo",
        label: location.label,
        temperature: Math.round(Number(data.current.temperature_2m)),
        high: Math.round(Number(data.daily?.temperature_2m_max?.[0])),
        low: Math.round(Number(data.daily?.temperature_2m_min?.[0])),
        condition: conditionFromWmo(Number(data.current.weather_code)),
        day: !!data.current.is_day,
        offset: Number(data.utc_offset_seconds) || 0,
        unit: symbol,
      };
      cache.set(id, { at: Date.now(), value });
      return value;
    } catch {
      return { configured: true, label: location.label, unavailable: true };
    }
  }
  return { findPlace, current };
}
