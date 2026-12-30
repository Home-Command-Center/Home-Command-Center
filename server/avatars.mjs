import { createHash } from "node:crypto";
import sharp from "sharp";
import { user, adult } from "./permissions.mjs";
import { fail } from "./errors.mjs";
import { isSingleEmoji } from "./emoji.mjs";

const SOURCES = ["gravatar", "upload", "illustration", "emoji", "initials"];
const escapeXml = (s) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export function initialsOf(name) {
  const words = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const letters = (
    words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1)
  ).map((w) => [...w][0] || "");
  return letters.join("").toLocaleUpperCase() || "?";
}
// Dark or light text, whichever reads better on the member's colour.
function inkFor(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return "#FFFFFF";
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#1B1B1B" : "#FFFFFF";
}
/** Emoji or initials drawn on the member's colour, as a round SVG picture. */
export function badgeAvatar({ color, name, emoji }) {
  const fill = /^#[0-9a-f]{6}$/i.test(color || "") ? color : "#6B5A4A";
  const label = emoji ? emoji : initialsOf(name);
  const size = emoji ? 104 : label.length > 1 ? 74 : 88;
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192"><circle cx="96" cy="96" r="96" fill="${emoji ? "#FAF3E0" : fill}"/>` +
      (emoji
        ? `<circle cx="96" cy="96" r="88" fill="none" stroke="${fill}" stroke-width="12"/>`
        : "") +
      `<text x="96" y="100" text-anchor="middle" dominant-baseline="central" font-family="system-ui, 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif" font-weight="700" font-size="${size}" fill="${inkFor(fill)}">${escapeXml(label)}</text></svg>`,
  );
}
export const gravatarUrl = (email) =>
  "https://gravatar.com/avatar/" +
  createHash("sha256").update(email.trim().toLowerCase()).digest("hex") +
  "?s=192&d=404&r=g";
export async function normalizeAvatar(input) {
  if (!input.length || input.length > 500000)
    fail(400, "Choose an image under 500 KB after resizing.");
  try {
    const image = sharp(input, { limitInputPixels: 16000000, animated: false }),
      metadata = await image.metadata();
    if (!["jpeg", "png", "webp"].includes(metadata.format))
      fail(400, "Use a JPEG, PNG or WebP photo.");
    return await image
      .rotate()
      .resize(192, 192, { fit: "cover" })
      .webp({ quality: 82 })
      .toBuffer();
  } catch (error) {
    if (error.status) throw error;
    fail(
      400,
      "This photo could not be processed. Use a JPEG, PNG or WebP image.",
    );
  }
}
export function illustratedAvatar(id) {
  const seed = createHash("sha256").update(id).digest()[0],
    skin = ["#F3C5A2", "#DDA176", "#A96F4E", "#744A36"][seed % 4],
    shirt = ["#2D6A4F", "#0F3460", "#6E2D40", "#4B1E7A"][seed % 4];
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192"><rect width="192" height="192" rx="96" fill="#FAF3E0"/><path d="M30 192v-25a66 52 0 0 1 132 0v25" fill="${shirt}"/><ellipse cx="96" cy="84" rx="41" ry="48" fill="${skin}"/><path d="M53 82c-8-72 91-76 86 0-8-9-20-14-25-32-18 24-41 16-61 32" fill="#36241E"/><circle cx="81" cy="85" r="4" fill="#36241E"/><circle cx="111" cy="85" r="4" fill="#36241E"/><path d="M83 106q13 11 26 0" fill="none" stroke="#623B2B" stroke-width="4" stroke-linecap="round"/></svg>`,
  );
}
async function remoteAvatar(email, transport) {
  try {
    const response = await transport(gravatarUrl(email), {
      redirect: "error",
      signal: AbortSignal.timeout(3500),
      headers: { Accept: "image/png,image/jpeg,image/webp" },
    });
    if (!response.ok) return null;
    const chunks = [];
    let length = 0;
    for await (const chunk of response.body) {
      length += chunk.length;
      if (length > 500000) throw Error("Image too large");
      chunks.push(chunk);
    }
    return await normalizeAvatar(Buffer.concat(chunks));
  } catch {
    return null;
  }
}
export function avatarService(pool, transport = fetch) {
  const flights = new Map();
  async function image(id) {
    const member = (
      await pool.query(
        "SELECT email,name,color,role FROM members WHERE id=$1 AND disabled_at IS NULL",
        [id],
      )
    ).rows[0];
    if (!member) fail(404, "Member not found.");
    let row = (
      await pool.query("SELECT * FROM member_avatars WHERE member_id=$1", [id])
    ).rows[0];
    if (row?.source === "upload")
      return { bytes: row.image, type: "image/webp" };
    // Children without a chosen picture show their initials (M4-7).
    if (
      row?.source === "emoji" ||
      row?.source === "initials" ||
      (!row && member.role === "child")
    )
      return {
        bytes: badgeAvatar({
          ...member,
          emoji: row?.source === "emoji" ? row.emoji : undefined,
        }),
        type: "image/svg+xml",
      };
    if (
      row?.source !== "illustration" &&
      member.email &&
      (!row || Date.now() - new Date(row.checked_at).getTime() > 86400000)
    ) {
      if (!flights.has(id))
        flights.set(
          id,
          (async () => {
            const bytes = await remoteAvatar(member.email, transport);
            await pool.query(
              "INSERT INTO member_avatars(member_id,source,image) VALUES($1,'gravatar',$2) ON CONFLICT(member_id) DO UPDATE SET image=excluded.image,checked_at=now() WHERE member_avatars.source='gravatar'",
              [id, bytes],
            );
          })().finally(() => flights.delete(id)),
        );
      await flights.get(id);
      row = (
        await pool.query("SELECT * FROM member_avatars WHERE member_id=$1", [
          id,
        ])
      ).rows[0];
    }
    return row?.image
      ? { bytes: row.image, type: "image/webp" }
      : { bytes: illustratedAvatar(id), type: "image/svg+xml" };
  }
  async function update(auth, id, body) {
    const actor = user(auth),
      target = (
        await pool.query(
          "SELECT id,role FROM members WHERE id=$1 AND disabled_at IS NULL",
          [id],
        )
      ).rows[0];
    if (!target) fail(404, "Member not found.");
    if (id !== actor.id) {
      adult(auth);
      if (target.role !== "child")
        fail(403, "Adults manage their own picture.");
    } else if (actor.role === "child")
      fail(403, "An adult must manage a child's picture.");
    if (!SOURCES.includes(body.source))
      fail(400, "Choose Gravatar, emoji, initials, illustration or a photo.");
    if (body.source === "emoji" && !isSingleEmoji(body.emoji))
      fail(400, "Choose a single emoji.");
    let bytes = null;
    if (body.source === "upload") {
      if (
        typeof body.image !== "string" ||
        body.image.length > 700000 ||
        !/[A-Za-z0-9+/]/.test(body.image) ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(body.image) ||
        body.image.length % 4 !== 0
      )
        fail(400, "Invalid photo.");
      bytes = await normalizeAvatar(Buffer.from(body.image, "base64"));
    }
    await pool.query(
      "INSERT INTO member_avatars(member_id,source,image,emoji,checked_at) VALUES($1,$2,$3,$4,CASE WHEN $2='gravatar' THEN now()-interval '2 days' ELSE now() END) ON CONFLICT(member_id) DO UPDATE SET source=excluded.source,image=excluded.image,emoji=excluded.emoji,checked_at=CASE WHEN excluded.source='gravatar' THEN now()-interval '2 days' ELSE now() END",
      [id, body.source, bytes, body.source === "emoji" ? body.emoji : null],
    );
    return { ok: true };
  }
  return { image, update };
}
