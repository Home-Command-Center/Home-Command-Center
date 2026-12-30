import {
  validateMark,
  type Mark,
  type Needed,
} from "../server/achievement-rules.mjs";
export { reaches } from "../server/achievement-rules.mjs";
export type { Mark, Needed };

export type Goal = {
  id: string;
  version: number;
  data: {
    title: string;
    emoji?: string;
    assignee?: string;
    needed: Needed;
    stars: number;
    counts: "once" | "every";
  };
  /** Children who already have this goal's stars; only for "once". */
  earned_by: string[];
};
export type Result = {
  id: string;
  goal_id: string;
  goal_title: string;
  member_id: string;
  added_by: string | null;
  mark: Mark;
  corrected_mark: Mark | null;
  needed: Needed;
  stars: number;
  tested_on: string;
  note: string;
  review_note: string;
  status: "waiting" | "returned" | "approved" | "withdrawn";
  has_photo: boolean;
  reviewed_by: string | null;
  version: number;
};
export type ResultPage = {
  goals: Goal[];
  results: Result[];
  next: string | null;
};

/** "18 of 20 (90%)". Rounded down, so it never seems to reach a goal it missed. */
export function markText(mark: Mark): string {
  if (mark.type === "grade") return mark.text;
  if (mark.type === "percent") return mark.value + "%";
  const whole = (n: number) => Math.round(n * 100),
    percent = Math.floor((whole(mark.score) * 1000) / whole(mark.total)) / 10;
  return `${mark.score} of ${mark.total} (${percent}%)`;
}
export const neededText = (needed: Needed) =>
  needed.type === "grade" ? needed.text : needed.value + "% or more";

/** A mark while it is being typed. */
export type TypedMark = {
  type: "marks" | "percent";
  score: string;
  total: string;
  value: string;
  text: string;
};
export const typedMark = (mark?: Mark | null): TypedMark => ({
  type: mark?.type === "percent" ? "percent" : "marks",
  score: mark?.type === "marks" ? String(mark.score) : "",
  total: mark?.type === "marks" ? String(mark.total) : "",
  value: mark?.type === "percent" ? String(mark.value) : "",
  text: mark?.type === "grade" ? mark.text : "",
});
/** The finished mark, or null while something is missing or impossible. */
export function markFrom(typed: TypedMark, needed: Needed): Mark | null {
  const number = (v: string) => (v.trim() === "" ? NaN : Number(v));
  try {
    return validateMark(
      needed.type === "grade"
        ? { type: "grade", text: typed.text }
        : typed.type === "percent"
          ? { type: "percent", value: number(typed.value) }
          : {
              type: "marks",
              score: number(typed.score),
              total: number(typed.total),
            },
      needed,
    );
  } catch {
    return null;
  }
}
