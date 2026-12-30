import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { normalizeAvatar, gravatarUrl, illustratedAvatar } from "./avatars.mjs";
test("photos are normalized and metadata removed; SVG uploads are rejected", async () => {
  const input = await sharp({
    create: { width: 450, height: 300, channels: 3, background: "#aabbcc" },
  })
    .jpeg()
    .withMetadata({ exif: { IFD0: { Artist: "Private location metadata" } } })
    .toBuffer();
  const output = await normalizeAvatar(input),
    metadata = await sharp(output).metadata();
  assert.equal(metadata.width, 192);
  assert.equal(metadata.height, 192);
  assert.equal(metadata.exif, undefined);
  assert.equal(metadata.format, "webp");
  await assert.rejects(
    normalizeAvatar(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/>',
      ),
    ),
  );
  assert.equal(gravatarUrl(" A@EXAMPLE.TEST "), gravatarUrl("a@example.test"));
  assert.ok(!gravatarUrl("a@example.test").includes("a@example.test"));
  assert.ok(illustratedAvatar("id").includes(Buffer.from("<svg")));
});
test("emoji and initials pictures are drawn safely on the member colour", async () => {
  const { badgeAvatar, initialsOf } = await import("./avatars.mjs");
  assert.equal(initialsOf("Jane"), "J");
  assert.equal(initialsOf(" jane  doe "), "JD");
  assert.equal(initialsOf("John James van der Doe"), "JD");
  assert.equal(initialsOf(""), "?");
  const initials = badgeAvatar({
    color: "#2D6A4F",
    name: "Jimmy Smith",
  }).toString();
  assert.match(initials, /fill="#2D6A4F"/);
  assert.match(initials, />JS<\/text>/);
  const emoji = badgeAvatar({
    color: "#A52E36",
    name: "x",
    emoji: "🦊",
  }).toString();
  assert.match(emoji, />🦊<\/text>/);
  // Names are escaped and colours are never copied unchecked into the SVG.
  const hostile = badgeAvatar({
    color: '"/><script>',
    name: "<b> &",
  }).toString();
  assert.ok(!hostile.includes("<script>"));
  assert.ok(!hostile.includes("<b>"));
  assert.match(hostile, />&lt;&amp;<\/text>/);
});
