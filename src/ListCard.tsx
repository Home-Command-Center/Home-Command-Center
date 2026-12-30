import { type ReactNode, useState } from "react";
import type { Item, Resource } from "./types";
import { emojiFor } from "./emoji";
import { uid } from "./api";
import { Pill } from "./SharedComponents";

/** One list: tick, remove and add items in place. */
export default function ListCard({
  list: r,
  sharing,
  editable,
  busy,
  onItems,
  children,
}: {
  list: Resource;
  sharing: string;
  editable: boolean;
  busy: boolean;
  /** Saves the new items; resolves to false when that failed. */
  onItems: (items: Item[]) => Promise<boolean>;
  children?: ReactNode;
}) {
  const [text, setText] = useState(""),
    items = r.data.items || [];
  return (
    <article className="panel module-card">
      <div className="card-head">
        <h2>
          {emojiFor(r)} {r.data.title}
        </h2>
        <Pill>{sharing}</Pill>
        {children}
      </div>
      {items.map((i) => (
        <div className="chore-line" key={i.id}>
          <label className="check-row">
            <input
              type="checkbox"
              disabled={!editable || busy}
              checked={i.done}
              onChange={() =>
                onItems(
                  items.map((x) =>
                    x.id === i.id ? { ...x, done: !x.done } : x,
                  ),
                )
              }
            />
            <span>{i.text}</span>
          </label>
          {editable && (
            <button
              className="quiet item-menu"
              disabled={busy}
              aria-label={"Remove " + i.text}
              onClick={() => onItems(items.filter((x) => x.id !== i.id))}
            >
              ×
            </button>
          )}
        </div>
      ))}
      {!items.length && !editable && <p className="muted">Nothing here yet.</p>}
      {editable && (
        <form
          className="add-item"
          onSubmit={async (e) => {
            e.preventDefault();
            const value = text.trim();
            if (
              value &&
              (await onItems([
                ...items,
                { id: uid(), text: value, done: false },
              ]))
            )
              setText("");
          }}
        >
          <input
            aria-label={"Add item to " + r.data.title}
            placeholder="＋ Add item"
            maxLength={500}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {text.trim() && <button disabled={busy}>Add</button>}
        </form>
      )}
    </article>
  );
}
