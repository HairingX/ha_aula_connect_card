/**
 * The focus day: the date that matters now. It is today, when the child attends today, until the
 * children's day is over; from then, and on dates the child does not attend, it is the next date
 * Aula Connect tells it attends. One rule serves every card, per child, as two children's schools
 * can have different holidays.
 *
 * @packageDocumentation
 */

import { addDays } from "../core/dates.ts";
import type { Day, DaysOff } from "../core/types.ts";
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
  /**
   * The run of days off passed over first, and the date it was read of: set where it holds a
   * weekday and ends after tomorrow, as a break rather than a weekend or the day before school.
   */
  readonly daysOff: FocusDaysOff | undefined;
}

/** A run of days off as one date tells it. */
export interface FocusDaysOff {
  /** The date it was read of. */
  readonly on: Day;
  /** The run. */
  readonly fact: DaysOff;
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

// The run of days off the first date passed over is in, where it is a break: one holding a
// weekday, and not ending tomorrow, where tomorrow is simply the next school day. It is read with
// no focus day too, as a run whose end is not known, or not yet held, has no date attended after
// it.
function breakOf(focus: Omit<Focus, "daysOff">, dates: ChildDays): FocusDaysOff | undefined {
  const { today, day } = focus;
  if (day === today) return undefined;
  const on = dates.get(today)?.attends === true ? addDays(today, 1) : today;
  const fact = dates.get(on)?.days_off;
  return fact?.weekend === false && fact.end !== addDays(today, 1) ? { on, fact } : undefined;
}

/**
 * Chooses the focus day: the first date from today Aula Connect tells the child attends, passing
 * over today once it is over. A date whose attendance is not known is passed over as well; a date
 * in a run of days off whose end is told is passed over with the run, to its end, which is chosen
 * where it is not among the dates yet.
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
      daysOff: undefined,
    };
  }
  const skipped: Day[] = [];
  let horizon = today;
  for (let day = today; dates.has(day);) {
    horizon = day;
    const date = dates.get(day);
    if (date?.attends === true && !(day === today && todayOver)) {
      const reason =
        day === today ? "today" : day === addDays(today, 1) ? "tomorrow" : "next_school_day";
      const focus = { today, day, reason, todayOver, known: true, horizon, skipped } as const;
      return { ...focus, daysOff: breakOf(focus, dates) };
    }
    // The run's dates need not all be held: its end is the first date after it attended.
    const end = date?.days_off?.end ?? day;
    const next = end > day ? end : addDays(day, 1);
    for (; day < next; day = addDays(day, 1)) skipped.push(day);
    // The end is told as a date attended, so it matters before what else it tells has come.
    if (end === next && !dates.has(end)) {
      const reason = end === addDays(today, 1) ? "tomorrow" : "next_school_day";
      const focus = { today, day: end, reason, todayOver, known: true, horizon, skipped } as const;
      return { ...focus, daysOff: breakOf(focus, dates) };
    }
  }
  const none = {
    today,
    day: undefined,
    reason: "none",
    todayOver,
    known: true,
    horizon,
    skipped,
  } as const;
  return { ...none, daysOff: breakOf(none, dates) };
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
