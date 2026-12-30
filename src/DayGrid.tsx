import type { CSSProperties, ReactNode } from "react";
import type { Member, Resource } from "./types";
import {
  dayBlocks,
  eventSpan,
  eventsOn,
  hourRange,
  minuteOfDay,
} from "./calendar";
import { householdDate } from "./today";
import { emojiFor } from "./emoji";
import { Faces } from "./SharedComponents";

/** One day hour by hour, on the Calendar page and the Calendar Display. */
export default function DayGrid({
  members,
  resources,
  day,
  now,
  zone,
  onOpen,
}: {
  members: Member[];
  resources: Resource[];
  /** Household date, "YYYY-MM-DD". */
  day: string;
  now: Date;
  zone: string;
  /** Opens an event; left out on a locked screen. */
  onOpen?: (r: Resource) => void;
}) {
  const minute = minuteOfDay(now, zone),
    blocks = dayBlocks(resources, day, zone),
    allDay = eventsOn(resources, day, zone).filter((r) => r.data.allDay),
    { from, to } = hourRange(blocks),
    hours = to - from,
    percent = (m: number) => ((m / 60 - from) / hours) * 100,
    hour = (h: number) =>
      new Intl.DateTimeFormat([], { timeZone: "UTC", hour: "numeric" }).format(
        new Date(Date.UTC(2000, 0, 1, h)),
      ),
    time = (value?: string) =>
      value
        ? new Intl.DateTimeFormat([], {
            timeZone: zone,
            hour: "numeric",
            minute: "2-digit",
          }).format(new Date(value))
        : "",
    when = (r: Resource, narrow: boolean) => {
      if (eventSpan(r, zone)!.first < day) return "Until " + time(r.data.end);
      if (narrow) return time(r.data.start);
      return [
        [time(r.data.start), time(r.data.end)].filter(Boolean).join(" – "),
        r.data.location,
      ]
        .filter(Boolean)
        .join(" · ");
    },
    block = (
      r: Resource,
      detail: ReactNode,
      past = false,
      place?: CSSProperties,
      shared = false,
    ) => {
      const who = members.filter((m) =>
          (r.data.participants || [r.owner_id]).includes(m.id),
        ),
        props = {
          className:
            "day-block" + (past ? " past" : "") + (shared ? " shared" : ""),
          style: {
            ...(who[0] && { "--tint": who[0].color }),
            ...place,
          } as CSSProperties,
        },
        content = (
          <>
            <span className="day-text">
              {/* Side by side, the time comes first so a long title cannot
                  push it out. */}
              {shared && (
                <>
                  <small>{detail}</small>{" "}
                </>
              )}
              <strong>
                <span className="emoji" aria-hidden="true">
                  {emojiFor(r)}
                </span>{" "}
                {r.data.title}
              </strong>
              {!shared && (
                <>
                  {" "}
                  <small>{detail}</small>
                </>
              )}
            </span>
            <Faces members={who} size="small" />
          </>
        );
      return onOpen ? (
        <button key={r.id} {...props} onClick={() => onOpen(r)}>
          {content}
        </button>
      ) : (
        <div key={r.id} {...props}>
          {content}
        </div>
      );
    };
  return (
    <>
      {allDay.length > 0 && (
        <div className="all-day">{allDay.map((r) => block(r, "All day"))}</div>
      )}
      <div className="day-hours" style={{ "--hours": hours } as CSSProperties}>
        {Array.from({ length: hours }, (_, i) => (
          <div
            className="day-hour"
            key={i}
            style={{ top: percent((from + i) * 60) + "%" }}
          >
            {hour(from + i)}
          </div>
        ))}
        <div className="day-blocks">
          {blocks.map(({ resource: r, start, end, lane, lanes, room }) => {
            const top = Math.max(0, percent(start));
            return block(
              r,
              when(r, lanes > 1),
              Date.parse(r.data.end || r.data.start!) <= now.getTime(),
              {
                top: top + "%",
                height: Math.min(100, percent(end)) - top + "%",
                left: (lane / lanes) * 100 + "%",
                width: `calc(${100 / lanes}% - ${lane < lanes - 1 ? 6 : 0}px)`,
                "--room": Math.min(100, percent(start + room)) - top + "%",
              } as CSSProperties,
              lanes > 1,
            );
          })}
        </div>
        {day === householdDate(now, zone) &&
          minute >= from * 60 &&
          minute <= to * 60 && (
            <div
              className="day-now"
              role="img"
              aria-label="Now"
              style={{ top: percent(minute) + "%" }}
            />
          )}
      </div>
    </>
  );
}
