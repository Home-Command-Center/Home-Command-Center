import { type ReactNode, useEffect, useRef, useState } from "react";

const ITEMS = ".today-entry, .board-event, .check-row, .board-dinner",
  /** Height of the "3 more" line, which covers the end of the list. */
  LINE = 28;

/** A list on a wall screen that scrolls when it is too long, and says how many
 *  items are still below. */
export default function BoardScroll({ children }: { children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null),
    [more, setMore] = useState(0);
  function count() {
    const box = list.current;
    if (!box) return;
    const below = box.scrollHeight - box.scrollTop - box.clientHeight,
      edge = box.getBoundingClientRect().bottom - LINE;
    setMore(
      below <= 4
        ? 0
        : [...box.querySelectorAll(ITEMS)].filter(
            (item) => item.getBoundingClientRect().bottom > edge,
          ).length,
    );
  }
  // The items change with the data and the clock, so count after each update.
  useEffect(count);
  useEffect(() => {
    const observer = new ResizeObserver(count);
    observer.observe(list.current!);
    // Text changes size when its font arrives.
    void document.fonts.ready.then(count);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="board-list">
      <div className="board-scroll" ref={list} onScroll={count}>
        {children}
      </div>
      {more > 0 && (
        // Screen readers already get the whole list.
        <span className="board-more" aria-hidden="true">
          {more} more ↓
        </span>
      )}
    </div>
  );
}
