import { useEffect, useRef, useState } from "react";

/** "‹ 14 – 20 December ›": arrows, and a label that opens a date picker. */
export default function PeriodNav({
  label,
  unit,
  date,
  today,
  onMove,
  onDate,
}: {
  label: string;
  /** What one step moves by, for the arrows' spoken names. */
  unit: string;
  date: string;
  /** Set when today is not on screen, to offer a way back to it. */
  today?: string;
  onMove: (by: 1 | -1) => void;
  onDate: (date: string) => void;
}) {
  const picker = useRef<HTMLInputElement>(null),
    opener = useRef<HTMLButtonElement>(null),
    returning = useRef(false);
  // Browsers that cannot open the picker get a date field in the label's place.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!typing && returning.current) opener.current?.focus();
    returning.current = false;
  }, [typing]);
  return (
    <div className="period-nav">
      {today && (
        <button className="chip" onClick={() => onDate(today)}>
          Today
        </button>
      )}
      <button
        className="quiet"
        aria-label={"Previous " + unit}
        onClick={() => onMove(-1)}
      >
        ‹
      </button>
      {typing ? (
        <input
          className="date-entry"
          type="date"
          autoFocus
          aria-label="Date to show"
          value={date}
          onChange={(e) => e.target.value && onDate(e.target.value)}
          onBlur={() => setTyping(false)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            returning.current = true;
            setTyping(false);
          }}
        />
      ) : (
        <button
          ref={opener}
          className="quiet range-label"
          aria-label={label + ", choose a date"}
          onClick={() => {
            try {
              picker.current!.showPicker();
            } catch {
              setTyping(true);
            }
          }}
        >
          {label}
        </button>
      )}
      <input
        ref={picker}
        className="date-picker"
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={date}
        onChange={(e) => e.target.value && onDate(e.target.value)}
      />
      <button
        className="quiet"
        aria-label={"Next " + unit}
        onClick={() => onMove(1)}
      >
        ›
      </button>
    </div>
  );
}
