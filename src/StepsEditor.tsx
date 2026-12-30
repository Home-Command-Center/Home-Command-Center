import { useState } from "react";
import { stepChoices, stepEmoji, stepParts } from "./emoji";

type Row = { key: number; emoji: string; text: string };
let nextKey = 0;
const row = (text = ""): Row => ({ key: nextKey++, ...stepParts(text) });

/** Routine steps, each with its own picture. Saved as one line of text each. */
export default function StepsEditor({
  initial,
  onChange,
}: {
  initial: string[];
  onChange: (steps: string[]) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
      (initial.length ? initial : [""]).map((s) => row(s)),
    ),
    [added, setAdded] = useState(-1);
  function update(next: Row[]) {
    setRows(next);
    onChange(
      next
        .filter((r) => r.text.trim())
        .map((r) => (r.emoji ? r.emoji + " " : "") + r.text.trim()),
    );
  }
  const change = (key: number, part: Partial<Row>) =>
    update(rows.map((r) => (r.key === key ? { ...r, ...part } : r)));
  function addAfter(index: number, texts = [""]) {
    const fresh = texts.map((t) => row(t));
    setAdded(fresh[fresh.length - 1].key);
    update([...rows.slice(0, index + 1), ...fresh, ...rows.slice(index + 1)]);
  }
  return (
    <fieldset className="steps-editor">
      <legend>Steps</legend>
      {rows.map((r, i) => (
        <div className="step-row" key={r.key}>
          <select
            aria-label={`Picture for step ${i + 1}`}
            value={r.emoji}
            onChange={(e) => change(r.key, { emoji: e.target.value })}
          >
            <option value="">{stepEmoji(r.text) || "Auto"}</option>
            {[...new Set([r.emoji, ...stepChoices])]
              .filter(Boolean)
              .map((e) => (
                <option key={e} value={e}>
                  {e}
                </option>
              ))}
          </select>
          <input
            aria-label={`Step ${i + 1}`}
            autoFocus={r.key === added}
            required={rows.length === 1}
            maxLength={280}
            value={r.text}
            placeholder={i === 0 ? "Get dressed" : ""}
            onChange={(e) => change(r.key, { text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (r.text.trim()) addAfter(i);
            }}
            onPaste={(e) => {
              const lines = e.clipboardData
                .getData("text")
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean);
              if (lines.length < 2) return;
              e.preventDefault();
              if (r.text.trim()) addAfter(i, lines);
              else
                update([
                  ...rows.slice(0, i),
                  ...lines.map((s) => row(s)),
                  ...rows.slice(i + 1),
                ]);
            }}
          />
          <button
            type="button"
            className="quiet"
            aria-label={`Remove step ${i + 1}`}
            disabled={rows.length === 1}
            onClick={() => update(rows.filter((x) => x.key !== r.key))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        disabled={rows.length >= 50}
        onClick={() => addAfter(rows.length - 1)}
      >
        ＋ Add step
      </button>
    </fieldset>
  );
}
