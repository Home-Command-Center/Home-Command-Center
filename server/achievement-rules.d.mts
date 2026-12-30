export type Needed =
  { type: "percent"; value: number } | { type: "grade"; text: string };
export type Mark =
  | { type: "percent"; value: number }
  | { type: "marks"; score: number; total: number }
  | { type: "grade"; text: string };
export function validateNeeded(input: unknown): Needed;
export function validateMark(input: unknown, needed: Needed): Mark;
/** Null means an adult has to decide. */
export function reaches(mark: Mark, needed: Needed): boolean | null;
