/**
 * A child's dates as Aula Connect tells them, and the cards' own choice of when today is over.
 *
 * @packageDocumentation
 */

import { instant, localTime } from "../core/dates.ts";
import type { StoreSnapshot } from "../core/store.ts";
import { childKey, type Child, type ChildDay, type Day, type PlanLock } from "../core/types.ts";

/** A child's dates by date. */
export type ChildDays = ReadonlyMap<Day, ChildDay>;

/** No dates at all. */
export const NO_DAYS: ChildDays = new Map();

const held = new WeakMap<StoreSnapshot["days"], Map<string, ChildDays>>();

/**
 * Returns a child's dates from every range the store holds of it, by date: where two ranges hold
 * the same date, one kept up to date wins over one let go, and this week and next over any other.
 */
export function childDaysOf(snapshot: StoreSnapshot, child: Child): ChildDays {
  const key = childKey(child);
  let cache = held.get(snapshot.days);
  if (!cache) {
    cache = new Map();
    held.set(snapshot.days, cache);
  }
  const found = cache.get(key);
  if (found) return found;
  const days = new Map<Day, ChildDay>();
  const others = [...snapshot.days]
    .filter(([name]) => name.startsWith(`${key}#days@`))
    .map(([, state]) => state);
  // A range let go keeps the facts it last had, which a range still subscribed renews.
  for (const state of [
    ...others.filter((each) => each.stale),
    ...others.filter((each) => !each.stale),
  ])
    for (const day of state.data?.days ?? []) days.set(day.date, day);
  for (const day of snapshot.days.get(`${key}#days`)?.data?.days ?? []) days.set(day.date, day);
  cache.set(key, days);
  return days;
}

function minutesOf(clock: string): number {
  return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
}

/**
 * Tells whether a child's today goes on at `minute` of it: while it attends and has not gone or
 * stayed away, until its institution closes; while it is expected or in care, all along; and
 * where its presence tells neither, until it leaves by its plan, else until its last lesson ends.
 * A date not yet told goes on while it is `coming`, so that today does not give way for a moment,
 * and is over where it cannot come, as where its dates were refused.
 */
export function dayGoesOn(
  day: ChildDay | undefined,
  minute: number,
  zone: string,
  coming = true,
): boolean {
  if (day === undefined) return coming;
  if (day.attends !== true) return false;
  const phase = day.presence.phase;
  if (phase === "gone" || phase === "not_coming") return false;
  const close = day.institution.hours?.close;
  if (close != null && minute >= minutesOf(close)) return false;
  if (phase === "expected" || phase === "in_care") return true;
  const leaves = day.planned?.leaves_by;
  if (leaves != null) return minute < minutesOf(leaves);
  const end = day.school?.end;
  const at = end == null ? undefined : instant(end);
  return at === undefined || minute < localTime(at, zone).minute;
}

/** Returns the last date before `today` the child attended, as far as its dates tell. */
export function lastAttended(days: ChildDays, today: Day): ChildDay | undefined {
  let last: ChildDay | undefined;
  for (const day of days.values()) {
    if (day.date < today && day.attends === true && (last === undefined || day.date > last.date))
      last = day;
  }
  return last;
}

/** Returns the first date after `after` the child attends, as far as its dates tell. */
export function nextAttended(days: ChildDays, after: Day): Day | undefined {
  let next: Day | undefined;
  for (const day of days.values()) {
    if (day.date > after && day.attends === true && (next === undefined || day.date < next))
      next = day.date;
  }
  return next;
}

/** Why a child is off on a date: its institution is closed, or the child is on vacation. */
export type DayOff = "closed" | "vacation";

/**
 * Returns why a child is off on a date: as its date's kind tells, where the date is told, else as
 * the lock of its coming and going tells.
 */
export function offOn(
  day: ChildDay | undefined,
  locked: PlanLock | null | undefined,
): DayOff | undefined {
  const reason = day === undefined ? locked : day.kind;
  return reason === "closed" || reason === "vacation" ? reason : undefined;
}
