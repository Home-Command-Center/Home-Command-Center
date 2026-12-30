import type { Member } from "./types";
import MemberAvatar from "./MemberAvatar";

/** Children who sign in with a PIN, as faces to tap on the sign-in page. */
export function ChildFaces({
  members,
  onPick,
}: {
  members: Member[];
  onPick: (child: Member) => void;
}) {
  return (
    <div className="child-faces" role="group" aria-label="Who’s using it?">
      <h3>Who’s using it?</h3>
      <div>
        {members.map((m) => (
          <button type="button" key={m.id} onClick={() => onPick(m)}>
            <MemberAvatar member={m} />
            {m.name}
          </button>
        ))}
      </div>
    </div>
  );
}
