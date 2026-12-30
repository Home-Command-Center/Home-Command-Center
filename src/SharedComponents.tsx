import { useId, type CSSProperties, type ReactNode } from "react";
import type { Member } from "./types";
import MemberAvatar from "./MemberAvatar";

export function EmojiTile({
  children,
  colour,
}: {
  children: ReactNode;
  colour?: string;
}) {
  return (
    <span
      className="emoji-tile"
      aria-hidden="true"
      style={
        colour ? ({ "--tile-colour": colour } as CSSProperties) : undefined
      }
    >
      {children}
    </span>
  );
}

export function Faces({
  members,
  size = "medium",
}: {
  members: Member[];
  size?: "small" | "medium" | "large";
}) {
  if (!members.length) return null;
  return (
    <span
      className={`participant-faces faces-${size}`}
      aria-label={"For " + members.map((m) => m.name).join(", ")}
    >
      {members.map((m) => (
        <MemberAvatar key={m.id} member={m} />
      ))}
    </span>
  );
}

export function ProgressBar({
  value,
  max,
  label,
}: {
  value: number;
  max: number;
  label: string;
}) {
  const percent = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div
      className="progress-track"
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.max(0, Math.min(value, max))}
      aria-valuemin={0}
      aria-valuemax={max}
    >
      <span style={{ width: `${percent}%` }} />
    </div>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return <span className="badge status-pill">{children}</span>;
}

/** A setting with its switch at the end of the row. */
export function SwitchRow({
  label,
  checked,
  disabled,
  onChange,
  children,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  /** Extra buttons before the switch. */
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="overview-row switch-row">
      <label htmlFor={id}>{label}</label>
      {children}
      <span className="toggle">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
      </span>
    </div>
  );
}
