import { type ReactNode, useEffect, useState } from "react";
import type { Bootstrap, Resource } from "./types";
import { emojiFor } from "./emoji";
import MemberAvatar from "./MemberAvatar";
import StarRow from "./StarRow";
import Achievements from "./Achievements";
import { Pill } from "./SharedComponents";
import { request } from "./api";
import { starDay, starsEarned, type StarPage } from "./stars";

const PAGE = 10,
  day = (value: string) =>
    new Date(value).toLocaleDateString([], { day: "numeric", month: "short" });

/** Balances beside the rewards, with stars earned and spent underneath. Give it
 *  the filter as its key, so each person's lists start from the top. */
export default function Rewards({
  state,
  rewards,
  filter,
  busy,
  offline,
  menu,
  onRedeem,
  onFulfil,
  onStars,
}: {
  state: Bootstrap;
  rewards: Resource[];
  /** The chosen person's id, or "everyone". */
  filter: string;
  busy: boolean;
  offline: boolean;
  menu: (r: Resource) => ReactNode;
  onRedeem: (r: Resource, memberId: string) => void;
  onFulfil: (id: string) => void;
  /** Stars were given here: load the new balances. */
  onStars: () => void;
}) {
  const [shown, setShown] = useState(PAGE),
    [redeemed, setRedeemed] = useState(PAGE),
    // Stars from before the recent ones, a page at a time.
    [loaded, setLoaded] = useState<
      StarPage & { since?: string; failed?: boolean }
    >({ stars: [], next: null }),
    since = state.starsSince,
    // The start moves once a day. Pages loaded before that no longer join up.
    older =
      loaded.since === since
        ? loaded
        : { since, stars: [], next: since || null, failed: false },
    me = state.me,
    adult = !!me && me.role !== "child",
    person = state.members.find(
      (m) => m.id === (filter === "everyone" ? me?.id : filter),
    ),
    starsOf = (id?: string) =>
      Number(state.balances.find((b) => b.id === id)?.balance || 0),
    // Children spend only their own stars.
    mayRedeem = !!person && (adult || person.id === me?.id),
    stars = starsOf(person?.id),
    sorted = [...rewards].sort(
      (a, b) => Number(a.data.cost || 0) - Number(b.data.cost || 0),
    ),
    costs = sorted.map((r) => Number(r.data.cost || 0)),
    history = state.redemptions
      .filter((r) => filter === "everyone" || r.member_id === filter)
      // Waiting ones first, so "Show more" never hides a job for an adult.
      .sort((a, b) => Number(a.fulfilled) - Number(b.fulfilled)),
    earned = starsEarned(state.completions, since, older.stars, filter),
    // Stay ahead of the list, so "Show more" appears only when there is more.
    wanted = earned.length <= shown && !!older.next && !offline,
    loading = wanted && !older.failed;
  useEffect(() => {
    if (!loading) return;
    let current = true;
    const member = filter === "everyone" ? "" : "&member=" + filter;
    request<StarPage>(
      `/stars?before=${encodeURIComponent(older.next!)}${member}`,
    ).then(
      (page) =>
        current &&
        setLoaded({
          since,
          stars: [...older.stars, ...page.stars],
          next: page.next,
        }),
      () => current && setLoaded({ ...older, failed: true }),
    );
    return () => {
      current = false;
    };
  }, [loading, older.next, since, filter]);
  return (
    <>
      <div className="page-columns">
        <section className="panel module-card">
          <div className="card-head">
            <h2>Balances</h2>
          </div>
          {state.members
            .filter(
              (m) =>
                m.role === "child" || m.id === me?.id || m.id === person?.id,
            )
            .map((m) => (
              <StarRow
                key={m.id}
                member={m}
                stars={starsOf(m.id)}
                costs={costs}
              />
            ))}
        </section>
        <section className="panel module-card">
          <div className="card-head">
            <h2>Rewards</h2>
            {mayRedeem && rewards.length > 0 && (
              <Pill>
                For {person!.id === me?.id ? "you" : person!.name} · {stars} ★
              </Pill>
            )}
          </div>
          {sorted.map((r) => {
            const cost = Number(r.data.cost || 0),
              short = cost - stars;
            return (
              <div className="overview-row reward-row" key={r.id}>
                <span className="reward-name">
                  <span aria-hidden="true">{emojiFor(r)}</span> {r.data.title}
                  {r.data.body && <small>{r.data.body}</small>}
                </span>
                <span className="row-end">
                  <Pill>{cost} ★</Pill>
                  <button
                    disabled={!mayRedeem || short > 0 || busy || offline}
                    aria-label={"Redeem " + r.data.title}
                    title={
                      mayRedeem && short > 0
                        ? `${short} more ★ needed`
                        : undefined
                    }
                    onClick={() => onRedeem(r, person!.id)}
                  >
                    Redeem
                  </button>
                  {menu(r)}
                </span>
              </div>
            );
          })}
          {!rewards.length && (
            <p className="muted">
              {adult
                ? "Add a reward for children to save their stars for."
                : "No rewards yet. Ask an adult to add one."}
            </p>
          )}
        </section>
      </div>
      {me && state.sessionKind === "personal" && (
        <Achievements
          state={state}
          filter={filter}
          offline={offline}
          onStars={onStars}
        />
      )}
      <div className="page-columns reward-history">
        <section className="panel module-card">
          <div className="card-head">
            <h2>Stars earned</h2>
          </div>
          {earned.slice(0, shown).map((c) => {
            const who = state.members.find((m) => m.id === c.member_id),
              // A completion made on this screen has no title yet.
              item = state.resources.find((r) => r.id === c.resource_id),
              kind = c.kind || item?.kind || "",
              title = c.title || item?.data.title,
              date = starDay(c, c.repeat || item?.data.repeat);
            return (
              <div
                className="overview-row"
                key={c.resource_id + c.member_id + c.period}
              >
                {who && (
                  <span className="participant-faces">
                    <MemberAvatar member={who} />
                  </span>
                )}
                <span className="reward-name">
                  {title ? (
                    <>
                      <span className="emoji" aria-hidden="true">
                        {emojiFor({
                          kind,
                          data: { title, emoji: c.emoji || item?.data.emoji },
                        })}
                      </span>{" "}
                      {title}
                    </>
                  ) : (
                    "Finished task"
                  )}
                  <small>
                    {[
                      who?.name,
                      kind === "goal"
                        ? "School goal"
                        : kind && kind[0].toUpperCase() + kind.slice(1),
                      c.created_at && date ? day(date) : "Just now",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <span className="row-end">
                  <Pill>+{c.stars} ★</Pill>
                </span>
              </div>
            );
          })}
          {earned.length > shown && (
            <button
              className="quiet"
              aria-label="Show more stars earned"
              onClick={() => setShown(shown + PAGE)}
            >
              Show more
            </button>
          )}
          {loading && <p className="muted">Loading older stars…</p>}
          {wanted && older.failed && (
            <>
              <p className="muted" role="status">
                Older stars could not be loaded.
              </p>
              <button
                className="quiet"
                onClick={() => setLoaded({ ...older, failed: false })}
              >
                Try again
              </button>
            </>
          )}
          {offline && !!older.next && earned.length <= shown && (
            <p className="muted">Reconnect to see older stars.</p>
          )}
          {!earned.length && !older.next && (
            <p className="muted">
              Stars from finished chores, routines and school goals will appear
              here.
            </p>
          )}
        </section>
        <section className="panel module-card">
          <div className="card-head">
            <h2>Redemption history</h2>
          </div>
          {history.slice(0, redeemed).map((r) => {
            const who = state.members.find((m) => m.id === r.member_id);
            return (
              <div className="overview-row" key={r.id}>
                {who && (
                  <span className="participant-faces">
                    <MemberAvatar member={who} />
                  </span>
                )}
                <span className="reward-name">
                  {r.title}
                  <small>
                    {[
                      who?.name,
                      r.cost + " ★",
                      r.created_at && day(r.created_at),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
                <span className="row-end">
                  <Pill>
                    {r.fulfilled ? "Fulfilled" : "Waiting for an adult"}
                  </Pill>
                  {!r.fulfilled && adult && (
                    <button
                      disabled={busy || offline}
                      aria-label={`Mark ${r.title} fulfilled`}
                      onClick={() => onFulfil(r.id)}
                    >
                      Mark fulfilled
                    </button>
                  )}
                </span>
              </div>
            );
          })}
          {history.length > redeemed && (
            <button
              className="quiet"
              aria-label="Show more redemption history"
              onClick={() => setRedeemed(redeemed + PAGE)}
            >
              Show more
            </button>
          )}
          {!history.length && (
            <p className="muted">Redeemed rewards will appear here.</p>
          )}
        </section>
      </div>
    </>
  );
}
