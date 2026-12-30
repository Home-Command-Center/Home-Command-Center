import type { ReactNode } from "react";
import type { Member, Resource } from "./types";
import { emojiFor } from "./emoji";
import { Faces, Pill } from "./SharedComponents";

/** One tickable chore, on the Overview and the Chores page. */
export default function ChoreRow({
  chore: r,
  done,
  person,
  disabled,
  detail,
  onDone,
  children,
}: {
  chore: Resource;
  done: boolean;
  person?: Member;
  disabled: boolean;
  detail?: string;
  onDone: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="chore-line">
      <label className="check-row">
        <input
          type="checkbox"
          checked={done}
          disabled={disabled || done}
          onChange={onDone}
        />
        <span>
          <span className="emoji">{emojiFor(r)}</span> {r.data.title}
          {detail && <small>{detail}</small>}
        </span>
        {!!r.data.stars && (
          <Pill>
            {r.data.stars} <span aria-hidden="true">★</span>
            <span className="sr-only">stars</span>
          </Pill>
        )}
        {person && <Faces members={[person]} size="small" />}
      </label>
      {children}
    </div>
  );
}
