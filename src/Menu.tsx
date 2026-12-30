import { useEffect, useRef, useState } from "react";

/** A button that opens a short list of things to do. */
export default function Menu({
  label,
  ariaLabel,
  className = "primary",
  options,
  onPick,
}: {
  label: string;
  ariaLabel?: string;
  className?: string;
  options: { kind: string; label: string; emoji: string }[];
  onPick: (kind: string) => void;
}) {
  const [open, setOpen] = useState(false),
    root = useRef<HTMLDivElement>(null),
    toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
        if (!root.current?.contains(e.target as Node)) setOpen(false);
      },
      escape = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        setOpen(false);
        toggle.current?.focus();
      };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  return (
    <div className="add-menu" ref={root}>
      <button
        ref={toggle}
        className={className}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
      </button>
      {open && (
        <div className="add-options">
          {options.map((o) => (
            <button
              key={o.kind}
              onClick={() => {
                setOpen(false);
                onPick(o.kind);
              }}
            >
              <span aria-hidden="true">{o.emoji}</span> {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
