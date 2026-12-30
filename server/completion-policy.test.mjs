import { test } from "node:test";
import assert from "node:assert/strict";
import { completionDate } from "./completion-policy.mjs";
test("completion window uses household dates across midnight and DST boundaries", () => {
  for (const now of ["2026-03-09T03:30:00Z", "2026-11-02T04:30:00Z"]) {
    const today = now.startsWith("2026-03") ? "2026-03-08" : "2026-11-01",
      yesterday = now.startsWith("2026-03") ? "2026-03-07" : "2026-10-31";
    assert.equal(
      completionDate(null, "child", "America/Toronto", new Date(now)),
      today,
    );
    assert.equal(
      completionDate(yesterday, "child", "America/Toronto", new Date(now)),
      yesterday,
    );
    assert.throws(() =>
      completionDate("2026-01-01", "child", "America/Toronto", new Date(now)),
    );
  }
});
test("invalid dates, future dates and unknown timezones are rejected", () => {
  const now = new Date("2026-12-10T20:00:00Z");
  for (const date of ["2026-02-30", "2026-12-11", "2026-12-08"])
    assert.throws(() => completionDate(date, "child", "UTC", now));
  assert.equal(completionDate("2026-11-09", "adult", "UTC", now), "2026-11-09");
  assert.throws(() => completionDate("2026-11-08", "adult", "UTC", now));
  assert.throws(() => completionDate(null, "child", "invalid/timezone", now));
});
