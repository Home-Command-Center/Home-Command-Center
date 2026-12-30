import type { Resource } from "./types";
import { addDays } from "./calendar.ts";

/** In the order a package goes through them. */
export const PACKAGE_STATUS = {
  ordered: "Ordered",
  shipped: "Shipped",
  out: "Out for delivery",
  delivered: "Delivered",
  problem: "Problem",
} as const;
export type PackageStatus = keyof typeof PACKAGE_STATUS;
/** Suggestions only; any other name can be typed. */
export const CARRIERS = [
  "Amazon",
  "Canada Post",
  "DHL",
  "FedEx",
  "Purolator",
  "Royal Mail",
  "UPS",
  "USPS",
];
/** Delivered packages stay on the list this many days after the delivery. */
export const DELIVERED_DAYS = 2;

export const statusOf = (r: Resource): PackageStatus =>
  r.data.status && r.data.status in PACKAGE_STATUS ? r.data.status : "ordered";
export const isLate = (r: Resource, today: string) =>
  statusOf(r) !== "delivered" && !!r.data.expected && r.data.expected < today;

const rank: Record<PackageStatus, number> = {
  out: 0,
  problem: 1,
  shipped: 2,
  ordered: 2,
  delivered: 3,
};
/** Packages still of interest, most urgent first, and those delivered earlier. */
export function packageLists(resources: Resource[], today: string) {
  const all = resources.filter((r) => r.kind === "package"),
    old = (r: Resource) =>
      statusOf(r) === "delivered" &&
      !!r.data.statusOn &&
      addDays(r.data.statusOn, DELIVERED_DAYS) < today;
  return {
    active: all
      .filter((r) => !old(r))
      .sort(
        (a, b) =>
          rank[statusOf(a)] - rank[statusOf(b)] ||
          (a.data.expected || "9").localeCompare(b.data.expected || "9") ||
          a.data.title.localeCompare(b.data.title),
      ),
    earlier: all
      .filter(old)
      .sort((a, b) => b.data.statusOn!.localeCompare(a.data.statusOn!)),
  };
}
/** Whether it belongs on today's list: on its way to the door, or just here. */
export const packageToday = (r: Resource, today: string) =>
  statusOf(r) === "out" ||
  (statusOf(r) === "delivered" && r.data.statusOn === today);

export const dayText = (day: string) =>
  new Date(day + "T00:00:00Z").toLocaleDateString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
