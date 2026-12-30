import test from "node:test";
import assert from "node:assert/strict";
import { validateNight } from "./night-rules.mjs";
import { drift, isNight } from "../src/night.ts";
import { showsPictures } from "../src/types.ts";

const at = (time) => new Date(`2026-01-15T${time}:00Z`);

test("wall screens are dark only inside the chosen hours", () => {
  const overnight = { on: true, from: "21:00", to: "06:30" };
  for (const [time, dark] of [
    ["20:59", false],
    ["21:00", true],
    ["00:00", true],
    ["06:29", true],
    ["06:30", false],
    ["12:00", false],
  ])
    assert.equal(isNight(overnight, at(time), "UTC"), dark, time);
  const nap = { on: true, from: "13:00", to: "14:00" };
  assert.equal(isNight(nap, at("13:30"), "UTC"), true);
  assert.equal(isNight(nap, at("14:00"), "UTC"), false);
  assert.equal(isNight(nap, at("23:00"), "UTC"), false);
  // The household's own clock counts: 02:00 UTC is 21:00 in Toronto.
  assert.equal(isNight(overnight, at("02:00"), "America/Toronto"), true);
  assert.equal(isNight(overnight, at("01:59"), "America/Toronto"), false);
  assert.equal(isNight({ ...overnight, on: false }, at("23:00"), "UTC"), false);
  assert.equal(isNight(undefined, at("23:00"), "UTC"), false);
});

test("night hours are checked before they are saved", () => {
  assert.deepEqual(
    validateNight({ on: true, from: "21:00", to: "06:30", extra: 1 }),
    { on: true, from: "21:00", to: "06:30" },
  );
  for (const bad of [
    null,
    {},
    { on: "yes", from: "21:00", to: "06:30" },
    { on: true, from: "24:00", to: "06:30" },
    { on: true, from: "9:00", to: "06:30" },
    { on: true, from: "21:00", to: "21:00" },
  ])
    assert.throws(() => validateNight(bad), { status: 400 });
});

test("the screen moves a few pixels, and never far", () => {
  const seen = new Set();
  for (let i = 0; i < 16; i++) {
    const { x, y } = drift(new Date(i * 300000));
    assert.ok(Math.abs(x) <= 3 && Math.abs(y) <= 3);
    seen.add(`${x},${y}`);
  }
  assert.equal(seen.size, 16);
});

test("the picture view starts on for children with only a PIN", () => {
  const child = { role: "child" };
  assert.equal(showsPictures(child), true);
  assert.equal(showsPictures({ ...child, email: "a@example.test" }), false);
  assert.equal(
    showsPictures({
      ...child,
      email: "a@example.test",
      preferences: { pictures: true },
    }),
    true,
  );
  assert.equal(
    showsPictures({ ...child, preferences: { pictures: false } }),
    false,
  );
  assert.ok(!showsPictures({ role: "adult", preferences: { pictures: true } }));
  assert.ok(!showsPictures(null));
});
