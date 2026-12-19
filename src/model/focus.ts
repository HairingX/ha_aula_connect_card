/**
 * The focus day: the school day that matters now. It is today, when today is a school day, until
 * the children's day is over; from then, and on days without school, it is the next school day.
 * One rule serves every card, per child, as two children's schools can have different holidays,
 * and a day ahead the child is off is never its next school day.
 *
 * @packageDocumentation
 */

import { addDays, localTime } from "../core/dates.ts";
import type { Day } from "../core/types.ts";
import { isSchoolDay, isTimetabled, NEVER_OFF, type DayView, type OffOf } from "./days.ts";

/**
 * Why a day is in focus, as its title says: "I dag", "I morgen", or its weekday; `browsed` is
 * another day the user went to.
 */
export type FocusReason = "today" | "tomorrow" | "next_school_day" | "browsed" | "none";

/** The focus day of a child at one moment. */
export interface Focus {
  /** The day it is now. */
  readonly today: Day;
  /** The focus day; undefined when no known day is a school day. */
  readonly day: Day | undefined;
  /** Why the day is in focus; "none" without one. */
  readonly reason: FocusReason;
  /** Whether today is over, so that the next school day matters. */
  readonly todayOver: boolean;
  /** Whether the data has today, as it has not before it has come. */
  readonly known: boolean;
  /** The last day looked at: today while today is not known. */
  readonly horizon: Day;
  /** The days from today passed over to reach the focus day, or up to the horizon. */
  readonly skipped: readonly Day[];
}

/** What the focus is chosen from. */
export interface FocusInput {
  /** The day it is now. */
  readonly today: Day;
  /** Whether today is over, so that the next school day matters. */
  readonly todayOver: boolean;
  /** The days of the range, in order. */
  readonly days: readonly DayView[];
  /** Why the child is off on a day after today, where it is; never off where left out. */
  readonly off?: OffOf;
}

/**
 * Chooses the focus day: the first known school day from today, passing over today once it is
 * over, and every later day the child is off. Friday once over, Saturday and Sunday therefore
 * focus the Monday after.
 */
export function chooseFocus({ today, todayOver, days, off = NEVER_OFF }: FocusInput): Focus {
  const first = days.findIndex((view) => view.day === today);
  if (first < 0 || days[first]?.known !== true) {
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
  const timetabled = isTimetabled(days);
  const skipped: Day[] = [];
  let horizon = today;
  for (const view of days.slice(first)) {
    if (!view.known) break;
    horizon = view.day;
    // Today is the children's while any child's day goes on: the day off says it is closed.
    const school = isSchoolDay(view, timetabled, view.day === today ? NEVER_OFF : off);
    if (school && !(view.day === today && todayOver)) {
      const reason =
        view.day === today
          ? "today"
          : view.day === addDays(today, 1)
            ? "tomorrow"
            : "next_school_day";
      return { today, day: view.day, reason, todayOver, known: true, horizon, skipped };
    }
    skipped.push(view.day);
  }
  return { today, day: undefined, reason: "none", todayOver, known: true, horizon, skipped };
}

/** Chooses the focus day at an instant, in the time zone times are shown in. */
export function focusAt(
  now: Date,
  zone: string,
  todayOver: boolean,
  days: readonly DayView[],
): Focus {
  return chooseFocus({ today: localTime(now, zone).day, todayOver, days });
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
