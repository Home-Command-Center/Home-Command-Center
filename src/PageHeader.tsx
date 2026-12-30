import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import type { Member } from "./types";
import MemberAvatar from "./MemberAvatar";

/** The one header every Hub page uses: title, chips, search, status, action. */
export default function PageHeader({
  emoji,
  title,
  description,
  status,
  chips,
  search,
  children,
}: {
  emoji: string;
  title: string;
  description: string;
  status: "Synced" | "Changes pending" | "Offline";
  chips?: {
    members: Member[];
    selected: string;
    onSelect: (id: string) => void;
    onAdd?: () => void;
  };
  search?: { value: string; onChange: (value: string) => void };
  /** The page's main action, and any secondary ones before it. */
  children?: ReactNode;
}) {
  const header = useRef<HTMLElement>(null);
  // Chips sit beside the title when everyone fits, otherwise on their own line.
  // Always measured from the one-line layout, so the answer cannot flip-flop.
  const fit = () => {
    const root = header.current,
      row = root?.querySelector(".member-chips");
    root?.classList.remove("is-stacked");
    if (row && row.scrollWidth > row.clientWidth)
      root?.classList.add("is-stacked");
  };
  useLayoutEffect(fit);
  useEffect(() => {
    // The title is watched too: it changes width when the font arrives.
    const observer = new ResizeObserver(fit);
    observer.observe(header.current!);
    observer.observe(header.current!.querySelector("h1")!);
    return () => observer.disconnect();
  }, []);
  return (
    <header className="page-header" ref={header}>
      <h1>
        <span aria-hidden="true">{emoji}</span> {title}
      </h1>
      {(chips || search) && (
        <div className="page-filters">
          {chips && (
            <div className="member-chips" role="group" aria-label="Show">
              <button
                className="chip chip-all"
                aria-pressed={chips.selected === "everyone"}
                onClick={() => chips.onSelect("everyone")}
              >
                Everyone
              </button>
              {chips.members.map((m) => (
                <button
                  key={m.id}
                  className="chip"
                  aria-pressed={chips.selected === m.id}
                  onClick={() => chips.onSelect(m.id)}
                >
                  <MemberAvatar member={m} />
                  <span className="chip-name">{m.name}</span>
                </button>
              ))}
              {chips.onAdd && (
                <button
                  className="chip chip-add"
                  aria-label="Add a person"
                  title="Add a person"
                  onClick={chips.onAdd}
                >
                  ＋
                </button>
              )}
            </div>
          )}
          {search && (
            <input
              className="page-search"
              type="search"
              aria-label="Search this space"
              placeholder="Search this space"
              value={search.value}
              onChange={(e) => search.onChange(e.target.value)}
            />
          )}
        </div>
      )}
      <div className="page-actions">
        <span
          className={"sync-status" + (status === "Synced" ? "" : " is-waiting")}
          role="status"
        >
          <i aria-hidden="true" />
          {status}
        </span>
        {children}
      </div>
      <p className="page-description">{description}</p>
    </header>
  );
}
