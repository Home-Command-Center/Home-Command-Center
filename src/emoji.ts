import type { Resource } from "./types";

// Default picture for each kind of item; an item may carry its own emoji.
const byKind: Record<string, string> = {
  event: "📅",
  reminder: "🔔",
  chore: "🧹",
  routine: "🌅",
  meal: "🍲",
  list: "📝",
  note: "📌",
  reward: "⭐",
  goal: "🎓",
  habit: "🌱",
  package: "📦",
};

// Friendly guesses from common words, so new items look right without setup.
const byWord: [RegExp, string][] = [
  [/dentist|teeth|tooth/i, "🦷"],
  [/doctor|physio|clinic|hospital/i, "🩺"],
  [/piano|music|guitar|violin/i, "🎹"],
  [/swim/i, "🏊"],
  [/football|soccer/i, "⚽"],
  [/homework|study|reading/i, "📚"],
  [/school|class/i, "🏫"],
  [/book/i, "📖"],
  [/birthday|party|cake/i, "🎂"],
  [/dishwasher|dishes/i, "🍽️"],
  [/dinner|lunch|breakfast|meal/i, "🍽️"],
  [/grocer|shopping/i, "🛒"],
  [/fish/i, "🐠"],
  [/dog/i, "🐶"],
  [/\bcat\b/i, "🐱"],
  [/plant|garden|water/i, "🪴"],
  [/shoe/i, "👟"],
  [/dressed|clothes|pyjamas|pajamas/i, "👕"],
  [/\bbag\b|backpack/i, "🎒"],
  [/\bbins?\b|trash|rubbish/i, "🗑️"],
  [/laundry|washing/i, "🧺"],
  [/bedtime|sleep|\bbed\b/i, "🛏️"],
  [/morning|wake/i, "⏰"],
  [/bath|shower/i, "🛁"],
  [/school run|drive|\bcar\b/i, "🚗"],
  [/flight|travel|holiday|trip|packing/i, "✈️"],
  [/zoo/i, "🦁"],
  [/film|movie/i, "🎬"],
  [/game/i, "🎮"],
  [/gift/i, "🎁"],
  [/wi-?fi/i, "📶"],
  [/plumber|repair/i, "🔧"],
  [/grandma|grandpa|visit/i, "👵"],
];

// Choices offered in the editor, per kind of item (M4-8).
export const emojiChoices: Record<string, string[]> = {
  event: [
    "📅",
    "🩺",
    "🦷",
    "🏫",
    "🎹",
    "⚽",
    "🏊",
    "🎂",
    "✈️",
    "🎬",
    "👵",
    "🚗",
  ],
  package: ["📦", "👕", "👟", "📚", "🧸", "💻", "🔧", "🪑", "💊", "🎁"],
  reminder: ["🔔", "💊", "🗑️", "💳", "📞", "🎁", "🔧", "📦", "🐶", "🪴"],
  chore: [
    "🧹",
    "🍽️",
    "🧺",
    "🗑️",
    "🛏️",
    "👟",
    "🐠",
    "🐶",
    "🪴",
    "🧽",
    "🚿",
    "🧸",
  ],
  routine: ["🌅", "⏰", "🪥", "🛁", "🛏️", "🎒", "📚", "🥣", "🌙", "🧘"],
  meal: [
    "🍲",
    "🍝",
    "🍕",
    "🌮",
    "🍛",
    "🥗",
    "🍜",
    "🥘",
    "🍔",
    "🥞",
    "🍣",
    "🍚",
  ],
  list: ["📝", "🛒", "🧳", "🎁", "📚", "🏕️", "🧰", "🎄"],
  note: ["📌", "💡", "📎", "❤️", "📶", "🔑", "🏥", "🎓"],
  reward: ["⭐", "🍦", "🎮", "🎬", "🧸", "🍕", "🏞️", "📱", "🎨", "🛝"],
};

/** Pictures offered for one routine step. */
export const stepChoices = [
  "👕",
  "🪥",
  "🛁",
  "🧼",
  "🥣",
  "💧",
  "💊",
  "🎒",
  "👟",
  "🛏️",
  "🧸",
  "📚",
  "🎹",
  "🐶",
  "🧹",
  "🌙",
];
const LEADING =
  /^(\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)\s*(\S.*)$/u;
/** A step is saved as text; an emoji at the start is its chosen picture. */
export function stepParts(step: string) {
  const hit = LEADING.exec(step);
  return hit ? { emoji: hit[1], text: hit[2] } : { emoji: "", text: step };
}
/** The chosen picture, else a guess from the words, else none. */
export function stepEmoji(step: string) {
  return (
    stepParts(step).emoji || byWord.find(([re]) => re.test(step))?.[1] || ""
  );
}

/** The emoji an item shows when no one has chosen one. */
export function automaticEmoji(r: Pick<Resource, "kind" | "data">) {
  const hit = byWord.find(([re]) => re.test(r.data.title || ""));
  return hit ? hit[1] : byKind[r.kind] || "✨";
}

export function emojiFor(r: Pick<Resource, "kind" | "data">) {
  return r.data.emoji || automaticEmoji(r);
}

export const moduleEmoji: Record<string, string> = {
  today: "🏠",
  calendar: "📅",
  routines: "🌅",
  chores: "🧹",
  habits: "🌱",
  meals: "🍲",
  lists: "📝",
  packages: "📦",
  rewards: "⭐",
  notes: "📌",
  vault: "🔒",
  preferences: "🎨",
  people: "👨‍👩‍👧‍👦",
};
