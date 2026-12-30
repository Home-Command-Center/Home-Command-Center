import type { Member, Resource } from "./types";
import { emojiFor } from "./emoji";
import { PACKAGE_STATUS, statusOf } from "./packages";
import { EmojiTile, Faces } from "./SharedComponents";

type Entry = {
  resource: Resource;
  overdue: boolean;
  live: boolean;
  label: string;
  endLabel: string;
};

function detail(r: Resource, overdue: boolean) {
  if (overdue) return "Still needs doing";
  if (r.kind === "chore")
    return r.data.stars
      ? `Chore · ${r.data.stars} star${r.data.stars === 1 ? "" : "s"}`
      : "Chore";
  if (r.kind === "routine")
    return `Routine · ${r.data.steps?.length || 0} steps`;
  // The tracking number stays on the Packages page, away from the wall.
  if (r.kind === "package")
    return [PACKAGE_STATUS[statusOf(r)], r.data.carrier]
      .filter(Boolean)
      .join(" · ");
  if (r.kind === "reminder") return "Reminder";
  return r.data.location || "";
}

export default function TodayEntry({
  entry: { resource: r, overdue, live, label, endLabel },
  members,
  onOpen,
}: {
  entry: Entry;
  members: Member[];
  /** Opens the page this item belongs to. */
  onOpen?: () => void;
}) {
  const ids = [
      ...new Set(
        [r.data.assignee, ...(r.data.participants || [])].filter(Boolean),
      ),
    ],
    people = members.filter((m) => ids.includes(m.id)),
    first = people[0],
    sub = [
      detail(r, overdue),
      people.length > 1 ? `${people.length} people` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <article
      className={
        "today-entry" + (overdue ? " overdue" : "") + (live ? " live" : "")
      }
    >
      <time>
        {label}
        {endLabel && <small>to {endLabel}</small>}
        {live && <span className="now-badge">Now</span>}
      </time>
      <EmojiTile colour={first?.color}>{emojiFor(r)}</EmojiTile>
      <div className="entry-text">
        <strong>
          {onOpen ? (
            <button className="entry-open" onClick={onOpen}>
              {r.data.title}
            </button>
          ) : (
            r.data.title
          )}
        </strong>
        {sub && <small>{sub}</small>}
      </div>
      <Faces members={people} />
    </article>
  );
}
