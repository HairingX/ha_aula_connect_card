/**
 * When a child's day is over: it has gone home, it does not come, or the institution has closed.
 *
 * @packageDocumentation
 */

import { instant, localTime } from "../core/dates.ts";
import type { Day, PlanDay, TodayData } from "../core/types.ts";
import { dayOff, type DayView } from "./days.ts";
import type { DayHours } from "./hours.ts";
import { schoolHours } from "./lessons.ts";
import { minutesOf } from "./presence.ts";

/** What is known of a child's today, each part undefined where it is not known. */
export interface DayFacts {
  /** Today. */
  readonly day: Day;
  /** Today in the week's data: its lessons. */
  readonly view: DayView | undefined;
  /** The child's day as it is now: its presence and sickness. */
  readonly today: TodayData | undefined;
  /** Today in Coming and going: its plan, and why it cannot be planned. */
  readonly plan: PlanDay | undefined;
  /** The institution's hours today. */
  readonly hours: DayHours | undefined;
}

// Aula's statuses of a child that does not come: sick, reported absent.
const NOT_COMING = new Set<string | null>(["sick", "reported_absent"]);

/**
 * Tells whether a child's day is over at `minute` of today: checked out; not coming, as sick,
 * absent, on vacation or with the institution closed; where its institution registers no
 * presence, after its last lesson or its planned exit; and at the latest when the institution
 * closes.
 */
export function dayOver(facts: DayFacts, minute: number, zone: string): boolean {
  const { day, today, plan, hours } = facts;
  const presence = today?.presence ?? null;
  if (presence?.check_out || presence?.status === "checked_out") return true;
  if (today?.sick.sick_today === true || NOT_COMING.has(presence?.status ?? null)) return true;
  if (dayOff(day, plan, hours) !== undefined) return true;
  if (hours?.close != null && minute >= minutesOf(hours.close)) return true;
  if (presence !== null) return false;
  const lessons = schoolHours(facts.view?.lessons ?? []);
  const end = lessons ? instant(lessons.end) : undefined;
  if (end) return minute >= localTime(end, zone).minute;
  const exit = plan?.plan?.exit;
  return exit != null && minute >= minutesOf(exit);
}
