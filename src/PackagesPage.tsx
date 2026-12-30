import type { ReactNode } from "react";
import { emojiFor } from "./emoji";
import {
  dayText,
  isLate,
  packageLists,
  PACKAGE_STATUS,
  statusOf,
  type PackageStatus,
} from "./packages";
import { EmojiTile, Faces, Pill } from "./SharedComponents";
import type { Member, Resource } from "./types";

/** Packages on their way, and the ones delivered earlier behind a fold. */
export default function PackagesPage({
  resources,
  members,
  today,
  busy,
  canEdit,
  sharing,
  menu,
  onStatus,
}: {
  resources: Resource[];
  members: Member[];
  today: string;
  busy: boolean;
  canEdit: (r: Resource) => boolean;
  sharing: (r: Resource) => string;
  menu: (r: Resource) => ReactNode;
  onStatus: (r: Resource, status: PackageStatus) => void;
}) {
  const { active, earlier } = packageLists(resources, today),
    row = (r: Resource) => {
      const status = statusOf(r),
        person = members.find((m) => m.id === r.data.assignee),
        when =
          status === "delivered"
            ? r.data.statusOn && "Arrived " + dayText(r.data.statusOn)
            : r.data.expected && "Expected " + dayText(r.data.expected);
      return (
        <li className="package-row" key={r.id}>
          <EmojiTile>{emojiFor(r)}</EmojiTile>
          <div className="package-text">
            <strong>{r.data.title}</strong>
            <small>
              {[when, r.visibility !== "household" && sharing(r)]
                .filter(Boolean)
                .join(" · ")}
            </small>
            {(r.data.carrier || r.data.tracking) && (
              <small>
                {r.data.carrier}{" "}
                {r.data.tracking && (
                  <span className="package-number">{r.data.tracking}</span>
                )}
              </small>
            )}
            {r.data.body && <small className="preserve">{r.data.body}</small>}
          </div>
          <div className="package-end">
            {isLate(r, today) && <Pill>Late</Pill>}
            {person && <Faces members={[person]} size="small" />}
            {canEdit(r) ? (
              <select
                aria-label={"Status of " + r.data.title}
                disabled={busy}
                value={status}
                onChange={(e) => onStatus(r, e.target.value as PackageStatus)}
              >
                {Object.entries(PACKAGE_STATUS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            ) : (
              <Pill>{PACKAGE_STATUS[status]}</Pill>
            )}
            {menu(r)}
          </div>
        </li>
      );
    };
  return (
    <>
      <section className="panel module-card">
        <div className="card-head">
          <h2>On the way</h2>
        </div>
        {active.length > 0 ? (
          <ul className="package-list">{active.map(row)}</ul>
        ) : (
          <p className="muted">Nothing on the way right now.</p>
        )}
      </section>
      {earlier.length > 0 && (
        <details className="package-earlier">
          <summary>Delivered earlier ({earlier.length})</summary>
          <div className="panel module-card">
            <ul className="package-list">{earlier.map(row)}</ul>
          </div>
        </details>
      )}
    </>
  );
}
