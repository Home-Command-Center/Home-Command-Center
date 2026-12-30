import test from "node:test";
import assert from "node:assert/strict";
import {
  PACKAGE_STATUSES,
  statusDate,
  validatePackage,
} from "./package-rules.mjs";
import { isLate, packageLists, PACKAGE_STATUS } from "../src/packages.ts";
import { todayEntries } from "../src/today.ts";

const parcel = (id, data) => ({
  id,
  kind: "package",
  data: { title: id, status: "ordered", ...data },
});

test("the server and the screens know the same package statuses", () => {
  assert.deepEqual(Object.keys(PACKAGE_STATUS), PACKAGE_STATUSES);
});

test("a package keeps only its own fields and refuses bad ones", () => {
  assert.deepEqual(
    validatePackage({
      title: "Boots",
      stars: 5,
      statusOn: "2020-01-01",
      carrier: " UPS ",
    }),
    {
      title: "Boots",
      body: "",
      carrier: "UPS",
      tracking: "",
      expected: "",
      status: "ordered",
    },
  );
  for (const bad of [
    { status: "lost" },
    { expected: "2026-02-30" },
    { expected: "tomorrow" },
    { tracking: 5 },
  ])
    assert.throws(
      () => validatePackage({ title: "Boots", ...bad }),
      (e) => e.status === 400,
    );
});

test("the status date moves only when the status does", () => {
  const before = { status: "out", statusOn: "2026-12-20" },
    today = "2026-12-22";
  assert.equal(statusDate({ status: "out" }, before, today), "2026-12-20");
  assert.equal(statusDate({ status: "delivered" }, before, today), today);
  assert.equal(statusDate({ status: "out" }, undefined, today), today);
});

test("active packages come most urgent first; old deliveries leave the list", () => {
  const { active, earlier } = packageLists(
    [
      parcel("here", { status: "delivered", statusOn: "2026-12-20" }),
      parcel("old", { status: "delivered", statusOn: "2026-12-19" }),
      parcel("later", { expected: "2026-12-30" }),
      parcel("undated", {}),
      parcel("sooner", { status: "shipped", expected: "2026-12-24" }),
      parcel("stuck", { status: "problem" }),
      parcel("door", { status: "out" }),
    ],
    "2026-12-22",
  );
  assert.deepEqual(
    active.map((r) => r.id),
    ["door", "stuck", "sooner", "later", "undated", "here"],
  );
  assert.deepEqual(
    earlier.map((r) => r.id),
    ["old"],
  );
  assert.ok(isLate(parcel("a", { expected: "2026-12-21" }), "2026-12-22"));
  assert.ok(!isLate(parcel("a", { expected: "2026-12-22" }), "2026-12-22"));
});

test("today shows what is out for delivery and what arrived today", () => {
  const state = {
    household: { settings: { timezone: "America/Toronto" } },
    completions: [],
    resources: [
      parcel("arrived", { status: "delivered", statusOn: "2026-12-22" }),
      parcel("yesterday", { status: "delivered", statusOn: "2026-12-21" }),
      parcel("shipped", { status: "shipped", expected: "2026-12-22" }),
      parcel("door", { status: "out", statusOn: "2026-12-21" }),
      {
        id: "bins",
        kind: "chore",
        data: { title: "Bins", repeat: "daily", due: "18:00" },
      },
    ],
  };
  // 02:00 UTC is still the evening of the 22nd in Toronto.
  const entries = todayEntries(state, new Date("2026-12-23T02:00:00Z"));
  assert.deepEqual(
    entries.map((e) => [e.resource.id, e.label]),
    [
      ["bins", "Overdue"],
      ["door", "Today"],
      ["arrived", "Arrived"],
    ],
  );
});
