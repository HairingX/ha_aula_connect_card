/**
 * Made-up coming and going of Ida and Oskar, as `aula_connect/plan/subscribe` sends it: Ida
 * collected by her mother on Thursdays every week, deciding herself on a Friday, a closed day, and
 * the names who may collect each child.
 *
 * @packageDocumentation
 */

import { plansOf as parsePlans } from "../../src/core/api.ts";
import { addDays, isWeekend } from "../../src/core/dates.ts";
import type { Day, Plan } from "../../src/core/types.ts";
import { OPENING_HOURS } from "./family.ts";
import { wirePlans } from "./wire.ts";

/** Ida's weekly Thursday: comes at 8:00, collected at 15:30 by her mother, until Christmas. */
export const THURSDAYS = {
  id: 11,
  exit_type: "picked_up_by",
  entry: "08:00",
  exit: "15:30",
  exit_with: "Lise Testesen (Mor)",
  self_decider_start: null,
  self_decider_end: null,
  comment: "Tager cyklen med",
  spare_time: null,
  repeat: "weekly",
  repeat_start: "2026-10-01",
  repeat_end: "2026-12-18",
  entry_is_default: false,
  exit_is_default: false,
  outside_opening_hours: false,
} as const;

/** Ida's Friday 30 October: she decides herself from 14:00, after football. */
export const FRIDAY = {
  id: 12,
  exit_type: "self_decider",
  entry: "08:15",
  exit: null,
  exit_with: null,
  self_decider_start: "14:00",
  self_decider_end: "15:00",
  comment: null,
  spare_time: { start: "13:00", end: "14:00", comment: "Fodbold" },
  repeat: "never",
  repeat_start: null,
  repeat_end: null,
  entry_is_default: false,
  exit_is_default: false,
  outside_opening_hours: false,
} as const;

/** Returns a plan as the cards read it from what `aula_connect/plan/subscribe` sends. */
export function planOf(sent: Readonly<Record<string, unknown>>): Plan {
  const range = { start: "2026-10-29", end: "2026-10-30" };
  const read = parsePlans(
    wirePlans({ days: [{ date: "2026-10-29", plan: { ...sent } }] }, range),
    range,
  ).days[0]?.plan;
  if (!read) throw new Error("not a plan");
  return read;
}

/** Ida's weekly Thursday, as the cards read it. */
export const THURSDAYS_PLAN = planOf(THURSDAYS);

/** Ida's Friday 30 October, as the cards read it. */
export const FRIDAY_PLAN = planOf(FRIDAY);

/** Who may collect Ida: her parents, and her grandmother. */
export const IDA_PICKUP = {
  parents: [
    { name: "Lise Testesen", relation: "Mor" },
    { name: "Peter Testesen", relation: "Far" },
  ],
  others: [{ id: 501, name: "Mormor Grethe" }],
};

/** What Ida's days were planned with most. */
export const IDA_OFTEN = {
  entry: used(["08:00", "07:45"]),
  exit: used(["15:30", "14:00", "16:00"]),
  picked_up_by: used(["Lise Testesen (Mor)", "Mormor Grethe"]),
};

/** Returns values as Aula Connect counts them, the first used most and last. */
export function used(
  values: readonly string[],
): { value: string; count: number; last_used: Day }[] {
  return values.map((value, index) => ({
    value,
    count: values.length - index,
    last_used: addDays("2026-10-28", -index),
  }));
}

/** Who may collect Oskar: his parents, his grandmother, and a neighbour. */
export const OSKAR_PICKUP = {
  parents: IDA_PICKUP.parents,
  others: [
    { id: 601, name: "Mormor Grethe" },
    { id: 602, name: "Nabo Hans" },
  ],
};

const TODAY = "2026-10-29";

// The institution's hours a day's times are held to: the made-up hours, 17.00 or Friday's 16.00
// beyond them, and none on a closed day.
function boundsOf(day: Day): { earliest: string; latest: string } | null {
  const told = OPENING_HOURS.days.find((item) => item.date === day);
  if (told) return told.open && told.close ? { earliest: told.open, latest: told.close } : null;
  const friday = new Date(`${day}T12:00:00Z`).getUTCDay() === 5;
  return { earliest: "06:30", latest: friday ? "16:00" : "17:00" };
}

function lockOf(day: Day): string | null {
  if (day < TODAY) return "past";
  if (day === "2026-11-04") return "closed";
  if (day >= "2027-10-29") return "too_far";
  return null;
}

/**
 * Returns Ida's (1001) or Oskar's coming and going from `start` to `end`, the weekend's days
 * locked, as of Thursday 29 October 2026.
 */
export function plansOf(message: Record<string, unknown>): Record<string, unknown> {
  const start = String(message.start);
  const end = String(message.end);
  const ida = message.child_id === 1001;
  const days: Record<string, unknown>[] = [];
  for (let day = start; day < end; day = addDays(day, 1)) {
    if (isWeekend(day)) {
      days.push({ date: day, plan: null, presence: null, locked: "weekend" });
      continue;
    }
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const plan =
      ida && weekday === 4 && day < THURSDAYS.repeat_end
        ? THURSDAYS
        : ida && day === "2026-10-30"
          ? FRIDAY
          : null;
    // When the child came and went on each day before the Thursday the scenarios are on, as
    // Aula Connect kept it.
    const presence =
      day < "2026-10-29"
        ? ida
          ? { check_in: "07:10", check_out: "15:20" }
          : { check_in: "07:50", check_out: "14:35" }
        : null;
    days.push({ date: day, plan, presence, locked: lockOf(day), bounds: boundsOf(day) });
  }
  return {
    start,
    end,
    days,
    types: ida
      ? ["picked_up_by", "self_decider", "send_home", "go_home_with"]
      : ["picked_up_by", "send_home"],
    fields: ida
      ? { entry: true, exit: true, spare_time: true }
      : { entry: true, exit: false, spare_time: false },
    custody: true,
    pickup: ida ? IDA_PICKUP : OSKAR_PICKUP,
    often: ida ? IDA_OFTEN : { entry: [], exit: [], picked_up_by: [] },
  };
}

/** The children Ida may go home with, as Aula lists them. */
export const GO_HOME_WITH = {
  children: [
    { name: "Alma Jensen", group: "3.B" },
    { name: "Viggo Holm", group: null },
  ],
};
