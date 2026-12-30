import type { MealSlot, Resource } from "./types";

/** Meals saved before breakfast and lunch existed count as dinner. */
export const slotOf = (r: Resource): MealSlot => r.data.slot || "dinner";
/** The dinners planned for a household date. */
export const dinnersOn = (resources: Resource[], date: string) =>
  resources.filter(
    (r) => r.kind === "meal" && r.data.date === date && slotOf(r) === "dinner",
  );
/** Household lists for the Family Board, the shopping list first. */
export const boardLists = (resources: Resource[]) => {
  const shopping = (r: Resource) => /grocer|shopping/i.test(r.data.title);
  return resources
    .filter((r) => r.kind === "list" && r.visibility === "household")
    .sort((a, b) => Number(shopping(b)) - Number(shopping(a)));
};
