import { fail } from "./errors.mjs";

export const PACKAGE_STATUSES = [
  "ordered",
  "shipped",
  "out",
  "delivered",
  "problem",
];
const text = (value, max, name) => {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") fail(400, `Invalid ${name}.`);
  return value.trim().slice(0, max);
};
function day(value) {
  if (!value) return "";
  const t =
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? Date.parse(value + "T00:00:00Z")
      : NaN;
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== value)
    fail(400, "Choose a valid expected date.");
  return value;
}
/** A package with only the fields it uses. The title, picture and person are
 *  already checked. */
export function validatePackage(d) {
  const status = d.status ?? "ordered";
  if (!PACKAGE_STATUSES.includes(status))
    fail(400, "Choose a valid package status.");
  return {
    title: d.title,
    ...(d.emoji && { emoji: d.emoji }),
    ...(d.assignee && { assignee: d.assignee }),
    body: text(d.body, 5000, "details"),
    carrier: text(d.carrier, 60, "carrier"),
    tracking: text(d.tracking, 80, "tracking number"),
    expected: day(d.expected),
    status,
  };
}
/** The household date a package got its status. Only the server sets it, so
 *  "delivered today" does not depend on a device's clock. */
export const statusDate = (next, before, today) =>
  before?.status === next.status && before.statusOn ? before.statusOn : today;
