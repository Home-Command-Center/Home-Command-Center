import { useState, useEffect } from "react";
import type { Member } from "./types";
import { demoActive } from "./api";
export default function MemberAvatar({ member }: { member: Member }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [member.avatar_version]);
  return (
    <span
      className="avatar"
      style={{ "--member-color": member.color } as React.CSSProperties}
    >
      {demoActive() && member.avatar_source === "emoji" ? (
        <span className="demo-avatar" role="img" aria-label={member.name}>
          {member.avatar_version}
        </span>
      ) : (
        <img
          src={
            demoActive() || failed
              ? import.meta.env.BASE_URL + "avatar-fallback.svg"
              : "/api/members/" +
                member.id +
                "/avatar?v=" +
                encodeURIComponent(member.avatar_version || "initial")
          }
          alt={member.name}
          onError={() => setFailed(true)}
          loading="lazy"
        />
      )}
    </span>
  );
}
