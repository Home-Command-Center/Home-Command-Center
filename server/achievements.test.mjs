import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { markFrom, markText, neededText } from "../src/schoolResults.ts";
import { normalizePhoto } from "./achievements.mjs";
import { reaches, validateMark, validateNeeded } from "./achievement-rules.mjs";

const ninety = { type: "percent", value: 90 },
  grade = { type: "grade", text: "A or higher" },
  marks = (score, total) => ({ type: "marks", score, total });

test("a percentage goal is reached exactly at the mark and never by rounding up", () => {
  assert.equal(reaches(marks(18, 20), ninety), true);
  assert.equal(reaches(marks(17.99, 20), ninety), false);
  assert.equal(reaches({ type: "percent", value: 89.99 }, ninety), false);
  assert.equal(reaches({ type: "percent", value: 90 }, ninety), true);
  assert.equal(
    reaches(marks(0.57, 1), { type: "percent", value: 57 }),
    true,
    "0.57 of 1 is exactly 57%, whatever floating point says",
  );
});

test("grades are left for an adult to judge", () => {
  assert.equal(reaches({ type: "grade", text: "B+" }, grade), null);
});

test("marks are checked and kept as typed", () => {
  assert.deepEqual(validateMark({ type: "grade", text: " 4+ " }, grade), {
    type: "grade",
    text: "4+",
  });
  assert.deepEqual(validateMark(marks(22, 20), ninety), marks(22, 20));
  assert.deepEqual(
    validateMark({ type: "percent", value: 95.5, extra: 1 }, ninety),
    { type: "percent", value: 95.5 },
  );
  for (const bad of [
    null,
    "90",
    marks(5, 0),
    marks(-1, 20),
    marks(41, 20),
    marks(1, 10001),
    { type: "percent", value: -1 },
    { type: "percent", value: 201 },
    { type: "percent", value: "90" },
    { type: "percent", value: 1.234 },
    { type: "percent", value: NaN },
    { type: "grade", text: "A" },
  ])
    assert.throws(() => validateMark(bad, ninety), { status: 400 });
  for (const text of ["", "  ", "x".repeat(41), 4])
    assert.throws(() => validateMark({ type: "grade", text }, grade), {
      status: 400,
    });
  assert.throws(() => validateMark(marks(18, 20), grade), { status: 400 });
});

test("a goal needs a sensible percentage or a grade", () => {
  assert.deepEqual(validateNeeded(ninety), ninety);
  assert.deepEqual(validateNeeded(grade), grade);
  for (const bad of [
    undefined,
    { type: "percent", value: 0 },
    { type: "percent", value: 101 },
    { type: "marks", score: 1, total: 2 },
    { type: "grade", text: "" },
  ])
    assert.throws(() => validateNeeded(bad), { status: 400 });
});

test("photos stay whole and upright, and lose their location", async () => {
  const input = await sharp({
      create: { width: 3000, height: 1000, channels: 3, background: "#d9b38c" },
    })
      .withExif({
        IFD0: { Copyright: "Synthetic" },
        IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" },
      })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer(),
    output = await sharp(await normalizePhoto(input)).metadata();
  assert.equal(output.format, "webp");
  assert.deepEqual([output.width, output.height], [533, 1600]);
  assert.equal(output.exif, undefined);
  assert.equal(output.orientation, undefined);
});

test("only ordinary photos of a sensible size are accepted", async () => {
  for (const bad of [
    Buffer.from("not a photo"),
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
    ),
    Buffer.alloc(0),
    Buffer.alloc(900000),
  ])
    await assert.rejects(normalizePhoto(bad), { status: 400 });
});

test("marks read the way people say them, never rounded up", () => {
  assert.equal(markText(marks(18, 20)), "18 of 20 (90%)");
  assert.equal(markText(marks(17.99, 20)), "17.99 of 20 (89.9%)");
  assert.equal(markText({ type: "percent", value: 95.5 }), "95.5%");
  assert.equal(markText({ type: "grade", text: "4+" }), "4+");
  assert.equal(neededText(ninety), "90% or more");
  assert.equal(neededText(grade), "A or higher");
});

test("a half-typed mark is not a mark yet", () => {
  const typed = {
    type: "marks",
    score: "18",
    total: "20",
    value: "",
    text: "",
  };
  assert.deepEqual(markFrom(typed, ninety), marks(18, 20));
  assert.equal(markFrom({ ...typed, total: "" }, ninety), null);
  assert.equal(markFrom({ ...typed, total: "0" }, ninety), null);
  assert.equal(markFrom({ ...typed, type: "percent" }, ninety), null);
  assert.deepEqual(markFrom({ ...typed, text: " B " }, grade), {
    type: "grade",
    text: "B",
  });
});
