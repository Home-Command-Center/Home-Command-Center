// One emoji (including joined family or skin-tone sequences), nothing else.
export function isSingleEmoji(value) {
  return (
    typeof value === "string" &&
    value.length <= 16 &&
    /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️)+$/u.test(value) &&
    /\p{Extended_Pictographic}/u.test(value)
  );
}
