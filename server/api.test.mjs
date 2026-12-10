import { test } from "node:test";
import assert from "node:assert/strict";
import { validateResource, completionPeriod } from "./api.mjs";
test("resource validation rejects invalid stars, times, steps, and reward costs", () => {
  for (const [kind, data] of [
    ["reward", { title: "Movie", cost: -1 }],
    ["chore", { title: "Dishes", stars: 101 }],
    ["routine", { title: "Morning", steps: [] }],
    ["event", { title: "Dentist", start: "invalid" }],
    [
      "event",
      {
        title: "Dentist",
        start: "2026-12-09T12:00Z",
        end: "2026-12-09T11:00Z",
      },
    ],
  ])
    assert.throws(() => validateResource(kind, data));
});
test("recurrence uses stable daily, Monday weekly and one-time periods", () => {
  assert.equal(completionPeriod("daily", "2026-12-09"), "2026-12-09");
  assert.equal(completionPeriod("weekly", "2026-12-13"), "2026-12-07");
  assert.equal(completionPeriod("weekly", "2026-12-14"), "2026-12-14");
  assert.equal(completionPeriod("once", "2026-12-09"), "once");
  assert.throws(() => completionPeriod("daily", "2026-02-31"));
});
test("calendar delivery cannot be forged as externally synchronized", () => {
  const d = validateResource("event", {
    title: "Dentist",
    start: "2026-12-09T12:00Z",
    delivery: "google",
  });
  assert.equal(d.delivery, "local");
});
