/**
 * The focus day: the date that matters now. It is today, when the child attends today, until the
 * children's day is over; from then, and on dates the child does not attend, it is the next date
 * Aula Connect tells it attends. One rule serves every card, per child, as two children's schools
 * can have different holidays.
 *
 * @packageDocumentation
 */

import { addDays } from "../core/dates.ts";
import type { Day } from "../core/types.ts";
import type { ChildDays } from "./facts.ts";

/**
 * Why a day is in focus, as its title says: "I dag", "I morgen", or its weekday; `browsed` is
 * another day the user went to.
 */
export type FocusReason = "today" | "tomorrow" | "next_school_day" | "browsed" | "none";

/** The focus day of a child at one moment. */
export interface Focus {
  /** The day it is now. */
  readonly today: Day;
  /** The focus day; undefined when no date told is attended. */
  readonly day: Day | undefined;
  /** Why the day is in focus; "none" without one. */
  readonly reason: FocusReason;
  /** Whether today is over, so that the next date attended matters. */
  readonly todayOver: boolean;
  /** Whether today's date is told, as it is not before it has come. */
  readonly known: boolean;
  /** The last date looked at: today while today is not told. */
  readonly horizon: Day;
  /** The dates from today passed over to reach the focus day, or up to the horizon. */
  readonly skipped: readonly Day[];
}

/** What the focus is chosen from. */
export interface FocusInput {
  /** The day it is now. */
  readonly today: Day;
  /** Whether today is over, so that the next date attended matters. */
  readonly todayOver: boolean;
  /** The child's dates as Aula Connect tells them. */
  readonly dates: ChildDays;
}

/**
 * Chooses the focus day: the first date from today Aula Connect tells the child attends, passing
 * over today once it is over. A date whose attendance is not known is passed over as well.
 */
export function chooseFocus({ today, todayOver, dates }: FocusInput): Focus {
  if (!dates.has(today)) {
    return {
      today,
      day: undefined,
      reason: "none",
      todayOver,
      known: false,
      horizon: today,
      skipped: [],
    };
  }
  const skipped: Day[] = [];
  let horizon = today;
  for (let day = today; dates.has(day); day = addDays(day, 1)) {
    horizon = day;
    if (dates.get(day)?.attends === true && !(day === today && todayOver)) {
      const reason =
        day === today ? "today" : day === addDays(today, 1) ? "tomorrow" : "next_school_day";
      return { today, day, reason, todayOver, known: true, horizon, skipped };
    }
    skipped.push(day);
  }
  return { today, day: undefined, reason: "none", todayOver, known: true, horizon, skipped };
}

/** How long after a touch the focus day stays as it was, so it never changes under a finger. */
export const HOLD_MS = 60_000;

/** How long without a touch before what was opened closes again, on a shared screen. */
export const IDLE_RESET_MS = 600_000;

/**
 * Returns the focus to show: the one shown, while the card was touched less than `HOLD_MS` ago
 * and the focus day has changed since; else the one chosen now.
 */
export function heldFocus(
  shown: Focus | undefined,
  chosen: Focus,
  lastInteraction: number,
  now: number,
): Focus {
  if (shown?.day === undefined || shown.day === chosen.day) return chosen;
  return now - lastInteraction < HOLD_MS ? shown : chosen;
}
