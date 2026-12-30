import test from "node:test";
import assert from "node:assert/strict";
import {
  weatherService,
  conditionFromWmo,
  conditionFromOwm,
} from "./weather.mjs";
import { weatherWords } from "../src/weather.ts";

const reply = (body) => async () => ({ ok: true, json: async () => body });

test("conditions map from both providers", () => {
  assert.equal(conditionFromWmo(0), "clear");
  assert.equal(conditionFromWmo(63), "rain");
  assert.equal(conditionFromWmo(95), "storm");
  assert.equal(conditionFromOwm(800), "clear");
  assert.equal(conditionFromOwm(501), "rain");
  assert.equal(conditionFromOwm(804), "cloudy");
});

test("Open-Meteo is used without a key; results are cached", async () => {
  const urls = [];
  const transport = async (url) => {
    urls.push(url);
    return reply({
      current: { temperature_2m: 11.6, weather_code: 61, is_day: 1 },
      daily: { temperature_2m_max: [14.2], temperature_2m_min: [6.9] },
    })();
  };
  const w = weatherService(transport, "");
  const place = { label: "Town", latitude: 43.6, longitude: -79.4 };
  const now = await w.current(place);
  assert.deepEqual(
    [now.temperature, now.high, now.low, now.condition, now.provider],
    [12, 14, 7, "rain", "Open-Meteo"],
  );
  await w.current(place);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /^https:\/\/api\.open-meteo\.com\//);
});

test("OpenWeather is used when a key is set; failures stay quiet", async () => {
  const urls = [];
  const w = weatherService(async (url) => {
    urls.push(url);
    return reply({
      main: { temp: 70.4, temp_max: 73, temp_min: 60 },
      weather: [{ id: 801, icon: "02n" }],
    })();
  }, "abcdef0123456789abcdef0123456789");
  const now = await w.current(
    { label: "Town", latitude: 1, longitude: 2 },
    "fahrenheit",
  );
  assert.equal(now.provider, "OpenWeather");
  assert.equal(now.unit, "°F");
  assert.equal(now.condition, "partly");
  assert.equal(now.day, false);
  assert.match(urls[0], /units=imperial/);
  const down = weatherService(async () => {
    throw Error("offline");
  }, "");
  assert.equal(
    (await down.current({ label: "Town", latitude: 1, longitude: 2 }))
      .unavailable,
    true,
  );
  assert.deepEqual(await down.current(undefined), { configured: false });
});

test("place search validates input and reports unknown places", async () => {
  const w = weatherService(reply({ results: [] }), "");
  await assert.rejects(w.findPlace(""), /town or city/);
  await assert.rejects(w.findPlace("Nowhere"), /not found/);
  const found = await weatherService(
    reply({
      results: [
        {
          name: "Riverbend",
          admin1: "Ontario",
          country_code: "CA",
          latitude: 1,
          longitude: 2,
        },
      ],
    }),
    "",
  ).findPlace("Riverbend");
  assert.equal(found.label, "Riverbend, Ontario, CA");
});

test("the wall strip says the weather in words, or nothing", () => {
  const w = { configured: true, temperature: 11, condition: "rain" };
  assert.equal(weatherWords(w), "11° rain");
  assert.equal(weatherWords({ ...w, temperature: 0 }), "0° rain");
  assert.equal(weatherWords({ ...w, unavailable: true }), "");
  assert.equal(weatherWords({ configured: false }), "");
  assert.equal(weatherWords(null), "");
});
