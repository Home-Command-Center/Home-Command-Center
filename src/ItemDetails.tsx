import { type ReactNode, useEffect, useRef } from "react";
import type { Resource } from "./types";
import { emojiFor } from "./emoji";
import { EmojiTile } from "./SharedComponents";

/** Pop-up with one event's or meal's details. */
export default function ItemDetails({
  item: r,
  colour,
  children,
  onClose,
  onEdit,
  onDelete,
}: {
  item: Resource;
  colour?: string;
  children: ReactNode;
  onClose: () => void;
  /** Left out when the person may not change this item. */
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="item-details"
      aria-labelledby="details-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <div className="details-body">
        <div className="card-head">
          <EmojiTile colour={colour}>{emojiFor(r)}</EmojiTile>
          <h2 id="details-title">{r.data.title}</h2>
        </div>
        {children}
        <div className="actions">
          {onDelete && (
            <button className="quiet danger" onClick={onDelete}>
              Delete
            </button>
          )}
          {onEdit && <button onClick={onEdit}>Edit</button>}
          <button className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
