import { useEffect, useState } from "react";
import {
  MEAL_SLOTS,
  type MealSlot,
  type Resource,
  type ResourceData,
} from "./types";
import { addDays, daysIn, rangeLabel } from "./calendar";
import { emojiFor } from "./emoji";
import { slotOf } from "./meals";
import ItemDetails from "./ItemDetails";
import PeriodNav from "./PeriodNav";

const names: Record<MealSlot, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};
const narrow = "(max-width: 1000px)";
const dayText = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat([], { timeZone: "UTC", ...options }).format(
    new Date(date + "T00:00:00Z"),
  );

/** Meal planner: meals down the side, a week across, or three days on phones. */
export default function MealPlanner({
  meals,
  today,
  date,
  onDate,
  canEdit,
  onPlan,
  onEdit,
  onDelete,
}: {
  meals: Resource[];
  today: string;
  date: string;
  onDate: (date: string) => void;
  canEdit: (r: Resource) => boolean;
  /** Left out for people who may not plan meals. */
  onPlan?: (preset: Partial<ResourceData>) => void;
  onEdit: (r: Resource) => void;
  onDelete: (r: Resource) => void;
}) {
  const [few, setFew] = useState(() => matchMedia(narrow).matches),
    [openId, setOpenId] = useState("");
  useEffect(() => {
    const query = matchMedia(narrow),
      update = () => setFew(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const days = few
      ? [date, addDays(date, 1), addDays(date, 2)]
      : daysIn("week", date),
    opened = meals.find((r) => r.id === openId),
    editable = !!opened && canEdit(opened);
  return (
    <>
      <div className="calendar-bar">
        <PeriodNav
          label={rangeLabel(days)}
          unit={few ? "three days" : "week"}
          date={date}
          today={days.includes(today) ? undefined : today}
          onMove={(by) => onDate(addDays(date, by * days.length))}
          onDate={onDate}
        />
      </div>
      <table className="meal-grid">
        <thead>
          <tr>
            <td />
            {days.map((day) => (
              <th
                key={day}
                scope="col"
                className={day === today ? "is-today" : undefined}
              >
                {dayText(day, { weekday: "short" })}{" "}
                <span>{Number(day.slice(8))}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MEAL_SLOTS.map((slot) => (
            <tr key={slot}>
              <th scope="row">{names[slot]}</th>
              {days.map((day) => {
                const planned = meals.filter(
                  (r) => r.data.date === day && slotOf(r) === slot,
                );
                return (
                  <td
                    key={day}
                    className={day === today ? "is-today" : undefined}
                  >
                    {planned.map((r) => (
                      <button
                        className="meal"
                        key={r.id}
                        onClick={() => setOpenId(r.id)}
                      >
                        <span aria-hidden="true">{emojiFor(r)}</span>
                        {r.data.title}
                      </button>
                    ))}
                    {!planned.length && onPlan && (
                      <button
                        className="meal-empty"
                        aria-label={`Plan ${slot} for ${dayText(day, {
                          weekday: "long",
                          day: "numeric",
                          month: "long",
                        })}`}
                        onClick={() => onPlan({ date: day, slot })}
                      >
                        ＋
                      </button>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {opened && (
        <ItemDetails
          item={opened}
          onClose={() => setOpenId("")}
          onEdit={
            editable
              ? () => {
                  setOpenId("");
                  onEdit(opened);
                }
              : undefined
          }
          onDelete={
            editable
              ? () => {
                  setOpenId("");
                  onDelete(opened);
                }
              : undefined
          }
        >
          <p>
            {names[slotOf(opened)]} ·{" "}
            {dayText(opened.data.date!, {
              weekday: "long",
              day: "numeric",
              month: "long",
            })}
          </p>
          {opened.data.body && <p className="preserve">{opened.data.body}</p>}
          {opened.data.recipe && (
            <>
              <h3>Recipe</h3>
              <p className="preserve">{opened.data.recipe}</p>
            </>
          )}
        </ItemDetails>
      )}
    </>
  );
}
