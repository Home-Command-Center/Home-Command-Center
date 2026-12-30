import type { Member } from "./types";
import MemberAvatar from "./MemberAvatar";
import { ProgressBar } from "./SharedComponents";

/** One person's stars, with how far they are from their next reward. */
export default function StarRow({
  member,
  stars,
  costs,
}: {
  member: Member;
  stars: number;
  /** What the rewards cost, cheapest first. */
  costs: number[];
}) {
  // The next reward still out of reach, or the dearest one.
  const goal = costs.find((c) => c > stars) ?? costs.at(-1);
  return (
    <div className="overview-row star-row">
      <MemberAvatar member={member} />
      <span className="row-name">{member.name}</span>
      {goal ? (
        <ProgressBar
          value={stars}
          max={goal}
          label={`${member.name}: ${stars} of ${goal} stars towards the next reward`}
        />
      ) : (
        <span className="row-spacer" />
      )}
      <strong>{stars} ★</strong>
    </div>
  );
}
