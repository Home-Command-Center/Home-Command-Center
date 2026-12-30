import { fail } from "./errors.mjs";
const PAGE = 20,
  // The screens count one week. Twice that also covers any time zone.
  RECENT_DAYS = 14,
  ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  FIRST_ID = "00000000-0000-0000-0000-000000000000",
  FIELDS =
    "c.*,r.kind,r.data->>'title' AS title,r.data->>'emoji' AS emoji,r.data->>'repeat' AS repeat FROM completions c JOIN resources r ON r.id=c.resource_id",
  VISIBLE =
    "(r.visibility='household' OR r.owner_id=$1 OR r.shares ? $1::text)";
/** Bootstrap sends every completion from this moment on; older stars are paged.
 *  It moves once a day, so pages already on a screen keep fitting. */
export function starsSince(now = new Date()) {
  const day = new Date(now);
  day.setUTCHours(0, 0, 0, 0);
  day.setUTCDate(day.getUTCDate() - RECENT_DAYS);
  return day.toISOString();
}
/** Names what a star was for, even after the chore is deleted, but only for
 *  people who may open that module. */
const named = (rows, mayOpen) =>
  rows.map(({ kind, title, emoji, repeat, ...c }) =>
    mayOpen(kind) ? { ...c, kind, title, emoji, repeat } : c,
  );
/** Recent completions, plus the old ones that keep a one-time task finished. */
export async function recentCompletions(q, memberId, mayOpen, since) {
  const { rows } = await q(
    `SELECT ${FIELDS} WHERE ${VISIBLE} AND (c.created_at>=$2 OR (c.period='once' AND r.archived_at IS NULL AND r.data->>'repeat'='once'))`,
    [memberId, since],
  );
  return named(rows, mayOpen);
}
/** A page starts just before a time, or before one star saved at that time. */
function position(before) {
  if (before === null) return [null, null];
  const [time, id = FIRST_ID, ...rest] = before.split(","),
    ms = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3,6}Z$/.test(time)
      ? Date.parse(time)
      : NaN;
  if (
    !Number.isFinite(ms) ||
    // Rejects days that do not exist, such as 31 February.
    new Date(ms).toISOString().slice(0, 19) !== time.slice(0, 19) ||
    !ID.test(id) ||
    rest.length
  )
    fail(400, "Invalid star history page.");
  return [time, id];
}
/** One page of stars, newest first. `next` starts the page after it. */
export async function starPage(q, memberId, mayOpen, params) {
  const member = params.get("member"),
    [time, id] = position(params.get("before"));
  if (member !== null && !ID.test(member)) fail(400, "Choose a member.");
  const { rows } = await q(
    `SELECT to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS exact_time,${FIELDS}
     WHERE ${VISIBLE} AND c.stars>0${member ? " AND c.member_id=$5" : ""}
      AND ($2::timestamptz IS NULL OR (c.created_at,c.id)<($2::timestamptz,$3::uuid))
     ORDER BY c.created_at DESC,c.id DESC LIMIT $4`,
    [memberId, time, id, PAGE + 1, ...(member ? [member] : [])],
  );
  const page = rows.slice(0, PAGE),
    last = page.at(-1);
  return {
    stars: named(
      page.map(({ exact_time, ...c }) => c),
      mayOpen,
    ),
    // A JavaScript date would drop the microseconds and skip stars.
    next: rows.length > PAGE ? `${last.exact_time},${last.id}` : null,
  };
}
