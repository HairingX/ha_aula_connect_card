/**
 * Made-up coming and going of Ida and Oskar, as `aula_connect/plans/subscribe` sends it: Ida
 * collected by her mother on Thursdays every week, deciding herself on a Friday, a closed day, and
 * the names who may collect each child.
 *
 * @packageDocumentation
 */

import { addDays, isWeekend } from "../../src/core/dates.ts";
import type { Day } from "../../src/core/types.ts";

/** Ida's weekly Thursday: comes at 8:00, collected at 15:30 by her mother, until Christmas. */
export const THURSDAYS = {
  id: 11,
  type: "picked_up_by",
  entry: "08:00",
  exit: "15:30",
  exit_with: "Lise Testesen (Mor)",
  self_decider_start: null,
  self_decider_end: null,
  comment: "Tager cyklen med",
  spare_time: null,
  repeat: "weekly",
  repeat_from: "2026-10-01",
  repeat_to: "2026-12-17",
  default_entry: false,
  default_exit: false,
  outside_opening_hours: false,
} as const;

/** Ida's Friday 30 October: she decides herself from 14:00, after football. */
export const FRIDAY = {
  id: 12,
  type: "self_decider",
  entry: "08:15",
  exit: null,
  exit_with: null,
  self_decider_start: "14:00",
  self_decider_end: "15:00",
  comment: null,
  spare_time: { start: "13:00", end: "14:00", comment: "Fodbold" },
  repeat: "never",
  repeat_from: null,
  repeat_to: null,
  default_entry: false,
  default_exit: false,
  outside_opening_hours: false,
} as const;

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
  entry: ["08:00", "07:45"],
  exit: ["15:30", "14:00", "16:00"],
  picked_up_by: ["Lise Testesen (Mor)", "Mormor Grethe"],
};

/** Who may collect Oskar: his parents, his grandmother, and a neighbour. */
export const OSKAR_PICKUP = {
  parents: IDA_PICKUP.parents,
  others: [
    { id: 601, name: "Mormor Grethe" },
    { id: 602, name: "Nabo Hans" },
  ],
};

const TODAY = "2026-10-29";

function lockOf(day: Day): string | null {
  if (day < TODAY) return "past";
  if (day === "2026-11-04") return "closed";
  if (day >= "2027-10-29") return "too_far";
  return null;
}

/**
 * Returns Ida's (1001) or Oskar's coming and going from `start` to `end`, Monday to Friday, as
 * of Thursday 29 October 2026.
 */
export function plansOf(message: Record<string, unknown>): Record<string, unknown> {
  const start = String(message.start);
  const end = String(message.end);
  const ida = message.child_id === 1001;
  const days: Record<string, unknown>[] = [];
  for (let day = start; day < end; day = addDays(day, 1)) {
    if (isWeekend(day)) continue;
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const plan =
      ida && weekday === 4 && day <= THURSDAYS.repeat_to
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
    days.push({ date: day, plan, presence, locked: lockOf(day) });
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
