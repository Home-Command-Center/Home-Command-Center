import { fail } from "./errors.mjs";

/** A number with at most two decimals, inside its limits. */
const number = (v, min, max) =>
  typeof v === "number" &&
  Number.isFinite(v) &&
  Number(v.toFixed(2)) === v &&
  v >= min &&
  v <= max;
const gradeText = (v) => {
  const text = typeof v === "string" ? v.trim() : "";
  if (!text || text.length > 40)
    fail(400, "Enter a grade or level of up to 40 characters.");
  return { type: "grade", text };
};

/** The mark a goal asks for: a percentage, or a grade in the adult's words. */
export function validateNeeded(input) {
  if (input?.type === "grade") return gradeText(input.text);
  if (
    input?.type !== "percent" ||
    !number(input.value, 0, 100) ||
    input.value === 0
  )
    fail(400, "Set the mark needed: a percentage up to 100, or a grade.");
  return { type: "percent", value: input.value };
}
/** A result as typed. Extra credit may go past full marks. */
export function validateMark(input, needed) {
  if (needed.type === "grade") {
    if (input?.type !== "grade") fail(400, "Enter a grade for this goal.");
    return gradeText(input.text);
  }
  if (input?.type === "percent" && number(input.value, 0, 200))
    return { type: "percent", value: input.value };
  if (
    input?.type === "marks" &&
    number(input.total, 0, 10000) &&
    input.total > 0 &&
    number(input.score, 0, input.total * 2)
  )
    return { type: "marks", score: input.score, total: input.total };
  fail(400, "Enter a percentage, or marks such as 18 of 20.");
}
/** Whether a mark reaches the goal, or null when an adult has to decide. */
export function reaches(mark, needed) {
  if (needed.type === "grade") return null;
  // Whole hundredths: floating-point percentages can land on the wrong side.
  const whole = (n) => Math.round(n * 100),
    [score, total] =
      mark.type === "marks" ? [mark.score, mark.total] : [mark.value, 100];
  return whole(score) * 10000 >= whole(needed.value) * whole(total);
}
