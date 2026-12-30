import { randomBytes, createHash, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const derive = promisify(scrypt);
export const token = () => randomBytes(32).toString("base64url");
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 64, {
    N: 32768,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt:${salt}:${key.toString("hex")}`;
}
export async function verifyPassword(password, stored) {
  if (!stored) {
    await derive(password, "invalid-account-dummy-salt", 64, {
      N: 32768,
      maxmem: 64 * 1024 * 1024,
    });
    return false;
  }
  const [, salt, encoded] = stored.split(":");
  const key = await derive(password, salt, 64, {
    N: 32768,
    maxmem: 64 * 1024 * 1024,
  });
  const expected = Buffer.from(encoded, "hex");
  return expected.length === key.length && timingSafeEqual(expected, key);
}
export function cookie(req, name = "hcc_session") {
  const value = (req.headers.cookie || "")
    .split(";")
    .find((c) => c.trim().startsWith(name + "="));
  return value ? value.trim().slice(name.length + 1) : "";
}
export function sessionCookie(
  req,
  value,
  maxAge = 604800,
  name = "hcc_session",
) {
  return `${name}=${value}; HttpOnly; SameSite=Strict; Path=/${maxAge === null ? "" : "; Max-Age=" + maxAge}${process.env.COOKIE_SECURE === "true" ? "; Secure" : ""}`;
}
const attempts = new Map();
export function rateLimit(key, limit = 12, duration = 900000) {
  const now = Date.now();
  if (attempts.size > 10000)
    for (const [k, v] of attempts) if (v.until < now) attempts.delete(k);
  let item = attempts.get(key);
  if (!item || item.until < now) {
    item = { count: 0, until: now + duration };
    attempts.set(key, item);
  }
  item.count++;
  if (item.count > limit) {
    const error = new Error("Too many attempts. Please try again later.");
    error.status = 429;
    throw error;
  }
}
