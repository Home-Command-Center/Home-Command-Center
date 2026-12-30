import { useEffect, useRef, useState } from "react";

const DOCK = ["today", "calendar", "chores", "lists"];

/** The phone's bottom bar. "More" opens a sheet with every other page. */
export default function PhoneDock({
  pages,
  current,
  labels,
  icons,
  onOpen,
  signOutLabel,
  onSignOut,
}: {
  /** Every page this person may open, in menu order. */
  pages: string[];
  current: string;
  labels: Record<string, string>;
  icons: Record<string, string>;
  onOpen: (page: string) => void;
  signOutLabel: string;
  /** Signs out, or locks a wall screen. */
  onSignOut?: () => void;
}) {
  const [open, setOpen] = useState(false),
    root = useRef<HTMLDivElement>(null),
    more = useRef<HTMLButtonElement>(null),
    inDock = pages.filter((p) => DOCK.includes(p)),
    others = pages.filter((p) => !DOCK.includes(p));
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
        if (!root.current?.contains(e.target as Node)) setOpen(false);
      },
      escape = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        setOpen(false);
        more.current?.focus();
      };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  function go(page: string) {
    setOpen(false);
    onOpen(page);
    window.scrollTo(0, 0);
  }
  const button = (page: string) => (
    <button
      key={page}
      data-module={page}
      aria-current={page === current ? "page" : undefined}
      onClick={() => go(page)}
    >
      <span className="nav-icon" aria-hidden="true">
        {icons[page]}
      </span>
      {labels[page]}
    </button>
  );
  return (
    <div className="phone-dock" ref={root}>
      {open && (
        <nav className="more-sheet" id="more-sheet" aria-label="More pages">
          {others.map(button)}
          {onSignOut && (
            <button className="sheet-switch" onClick={onSignOut}>
              {signOutLabel}
            </button>
          )}
        </nav>
      )}
      <nav className="mobile-dock" aria-label="Phone navigation">
        {inDock.map(button)}
        <button
          ref={more}
          className={others.includes(current) ? "is-current" : ""}
          aria-expanded={open}
          aria-controls="more-sheet"
          onClick={() => setOpen((v) => !v)}
        >
          <span className="nav-icon" aria-hidden="true">
            ＋
          </span>
          More
        </button>
      </nav>
    </div>
  );
}
