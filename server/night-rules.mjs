import { fail } from "./errors.mjs";
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** When wall screens go dark, in the household's time zone. */
export function validateNight(value) {
  if (
    !value ||
    typeof value.on !== "boolean" ||
    !TIME.test(value.from) ||
    !TIME.test(value.to)
  )
    fail(400, "Choose when the screens go dark, such as 21:00 to 06:30.");
  if (value.from === value.to)
    fail(400, "Choose two different times for night mode.");
  return { on: value.on, from: value.from, to: value.to };
}
