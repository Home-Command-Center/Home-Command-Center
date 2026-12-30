import { fail } from "./errors.mjs";
export function user(auth) {
  if (!auth?.member) fail(401, "Please sign in.");
  return auth.member;
}
export function adult(auth) {
  const member = user(auth);
  if (member.role === "child") fail(403, "An adult account is required.");
  return member;
}
export function sensitive(auth) {
  const member = user(auth);
  if (!auth.sensitive)
    fail(403, "Enter your account password to continue.", "REAUTH_REQUIRED");
  return member;
}
export function admin(auth) {
  const member = user(auth);
  if (member.role !== "admin")
    fail(403, "An administrator account is required.");
  sensitive(auth);
  return member;
}
