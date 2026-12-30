import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  THEMES,
  contrast,
  getTheme,
  inkOn,
  themeVariables,
} from "../src/themes.ts";
import { THEME_IDS, allowedThemes, memberTheme } from "./theme-ids.mjs";
import { normalizeAvatar, gravatarUrl, illustratedAvatar } from "./avatars.mjs";
test("all selected palettes meet text contrast without owning a layout", () => {
  for (const t of THEMES) {
    assert.ok(contrast(t.ink, t.surface) >= 4.5, t.name + " text");
    assert.ok(contrast(t.ink, t.soft) >= 4.5, t.name + " sidebar hover");
    assert.ok(contrast(t.muted, t.surface) >= 4.5, t.name + " muted");
    assert.ok(contrast(t.accent, t.on) >= 4.5, t.name + " button");
    for (const name of [
      "--accent-text",
      "--danger-text",
      "--ok-text",
      "--waiting-text",
    ])
      for (const on of ["bg", "surface", "soft"]) {
        const ratio = contrast(themeVariables(t.id)[name], t[on]);
        assert.ok(ratio >= 4.5, `${t.name} ${name} on ${on}: ${ratio}`);
      }
    assert.ok(t.displayFont.includes("Variable"), t.name + " display font");
    assert.ok(t.bodyFont.includes("Variable"), t.name + " body font");
    assert.match(t.radius, /^\d+px$/, t.name + " radius");
    for (const module of [
      "calendar",
      "routines",
      "chores",
      "meals",
      "lists",
      "notes",
      "rewards",
    ])
      assert.match(t.modules[module], /^#[0-9A-F]{6}$/i, t.name + " " + module);
    // A tick is a shape, not text, so WCAG asks for 3:1.
    for (const colour of Object.values(t.modules))
      assert.ok(
        contrast(colour, inkOn(colour)) >= 3,
        t.name + " tick on " + colour,
      );
    assert.ok(!("layout" in t));
  }
  assert.equal(getTheme("signal").id, "earthy");
  assert.equal(getTheme("plum-peach").id, "sunset-coral");
  assert.equal(getTheme("unknown").id, "earthy");
  assert.deepEqual(
    THEMES.map((t) => t.id),
    THEME_IDS,
  );
});

test("contrast follows WCAG and a readable accent stays as it is", () => {
  assert.equal(contrast("#000000", "#FFFFFF"), 21);
  assert.equal(contrast("#777777", "#FFFFFF").toFixed(2), "4.48");
  for (const t of THEMES.filter((t) => t.id !== "industrial"))
    assert.equal(themeVariables(t.id)["--accent-text"], t.accent);
  assert.notEqual(themeVariables("industrial")["--accent-text"], "#E10600");
});

test("an admin's theme limit applies to members and keeps their saved choice", () => {
  const settings = { theme: "earthy", memberThemes: ["electric"] },
    member = (role, theme) => ({ role, preferences: { theme } });
  assert.deepEqual(allowedThemes({ theme: "earthy" }, "child"), THEME_IDS);
  assert.deepEqual(allowedThemes(settings, "adult"), ["earthy", "electric"]);
  assert.deepEqual(allowedThemes(settings, "admin"), THEME_IDS);
  assert.equal(memberTheme(member("child", "electric"), settings), "electric");
  assert.equal(memberTheme(member("child", "industrial"), settings), undefined);
  assert.equal(
    memberTheme(member("child", "industrial"), { theme: "earthy" }),
    "industrial",
  );
  // An older theme name counts as the template it became.
  assert.equal(memberTheme(member("child", "signal"), settings), "earthy");
  assert.equal(memberTheme(member("child"), settings), undefined);
  assert.equal(memberTheme(null, settings), undefined);
});

test("docs/THEMES.md lists the same colours as the app", async () => {
  const lines = (
    await readFile(new URL("../docs/THEMES.md", import.meta.url), "utf8")
  ).split("\n");
  for (const t of THEMES) {
    const listed = lines
      .filter((line) => line.startsWith("| " + t.name))
      .flatMap((line) => line.match(/#[0-9A-F]{6}/g) || []);
    assert.deepEqual(
      listed,
      [
        ...[t.bg, t.surface, t.ink, t.muted, t.accent, t.on, t.soft, t.line],
        ...Object.values(t.modules),
      ],
      t.name,
    );
  }
});
