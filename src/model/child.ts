/**
 * What every card works out for each child it shows: the child's state, its days, and its focus
 * day.
 *
 * @packageDocumentation
 */

import { selectChildren } from "../core/children.ts";
import type { ViewContext } from "../core/context.ts";
import { startOfWeek } from "../core/dates.ts";
import type { ChildData, StoreSnapshot } from "../core/store.ts";
import {
  childKey,
  type Child,
  type ChildKey,
  type Day,
  type DayRange,
  type WeekData,
} from "../core/types.ts";
import type { ContentRules } from "./blocks.ts";
import { buildDays, dayOff, isSchoolDay, isTimetabled, type DayView, type OffOf } from "./days.ts";
import { dayOver } from "./day-over.ts";
import { chooseFocus, type Focus } from "./focus.ts";
import type { DayHours } from "./hours.ts";
import { plansFor } from "./plans.ts";
import { subjectNamer, type SubjectName, type SubjectNamer } from "./subjects.ts";

/** What every card's view takes from its configuration. */
export interface ViewOptions {
  /** The child ids to show; every child when empty. */
  readonly children: readonly number[];
  /** The configured subject names. */
  readonly subjectNames: readonly SubjectName[];
  /** Whether the built-in names write the common abbreviations out. */
  readonly expandAbbreviations: boolean;
}

/** Returns the focus to show for a child, given the one chosen now: the card holds it a while. */
export type Hold = (key: ChildKey, chosen: Focus) => Focus;

/** Whether a child can be shown yet. */
export type ChildState =
  | {
      /** The child's data is on its way. */
      readonly kind: "loading";
    }
  | {
      /** The child's data could not be had. */
      readonly kind: "error";
      /** Why. */
      readonly error: unknown;
    }
  | {
      /** The child's data is there. */
      readonly kind: "ready";
      /** Whether the data is being renewed. */
      readonly stale: boolean;
      /** Why the data could not be renewed, when it could not. */
      readonly error: unknown;
    };

/** A child, its data as days, and its focus day. */
export interface ChildBasis {
  /** The child. */
  readonly child: Child;
  /** The child's key. */
  readonly key: ChildKey;
  /** Whether the child can be shown. */
  readonly state: ChildState;
  /** The days of the store's range. */
  readonly days: readonly DayView[];
  /** The focus day, as held. */
  readonly focus: Focus;
  /** Why the child is off on a day, where it is. */
  readonly off: OffOf;
  /** What the days' content is made with. */
  readonly rules: ContentRules;
}

const namers = {
  expanded: new WeakMap<readonly SubjectName[], SubjectNamer>(),
  kept: new WeakMap<readonly SubjectName[], SubjectNamer>(),
};

function namerOf(names: readonly SubjectName[], expand: boolean): SubjectNamer {
  const cache = expand ? namers.expanded : namers.kept;
  let namer = cache.get(names);
  if (!namer) {
    namer = subjectNamer(names, expand);
    cache.set(names, namer);
  }
  return namer;
}

const built = new WeakMap<WeekData, { key: string; days: DayView[] }>();

// Data is replaced, never changed, so one child's days are built once for every card and tick.
function daysOf(data: WeekData | undefined, range: DayRange, zone: string): DayView[] {
  if (!data) return buildDays(data, range, zone);
  const key = `${range.start}|${range.end}|${zone}`;
  const cached = built.get(data);
  if (cached?.key === key) return cached.days;
  const days = buildDays(data, range, zone);
  built.set(data, { key, days });
  return days;
}

/**
 * Returns the Mondays of the weeks whose week plan is not in Aula yet: a week the data covers,
 * with a school day, and no note on any of its days. A week without school expects no plan.
 */
export function missingPlans(days: readonly DayView[], weekPlan: boolean): Set<Day> {
  const missing = new Set<Day>();
  if (!weekPlan) return missing;
  const timetabled = isTimetabled(days);
  const weeks = new Map<Day, DayView[]>();
  for (const view of days) {
    if (!view.known) continue;
    const week = startOfWeek(view.day);
    weeks.set(week, [...(weeks.get(week) ?? []), view]);
  }
  for (const [week, views] of weeks) {
    if (
      views.some((view) => isSchoolDay(view, timetabled)) &&
      views.every((view) => view.notes.length === 0)
    )
      missing.add(week);
  }
  return missing;
}

/** Returns what a child's institution tells of its hours on a day, where the card knows it. */
export type HoursOf = (child: Child, day: Day) => DayHours | undefined;

/**
 * Returns why a child is off on a day, by its coming and going for this week and next and its
 * institution's hours, as far as the card knows them.
 */
export function offOf(snapshot: StoreSnapshot, child: Child, hours: HoursOf): OffOf {
  const planned = plansFor(snapshot, child)?.data?.days ?? [];
  return (day) =>
    dayOff(
      day,
      planned.find((found) => found.date === day),
      hours(child, day),
    );
}

// A child's today goes on while it is a school day of the child's and its day is not over; while
// the child's day as it is now is on its way, it is taken to go on, so that today does not give
// way for a moment.
function running(
  snapshot: StoreSnapshot,
  child: Child,
  days: readonly DayView[],
  ctx: ViewContext,
  hours: HoursOf,
): boolean {
  const view = days.find((found) => found.day === ctx.today);
  if (view?.known !== true || !isSchoolDay(view, isTimetabled(days))) return false;
  const state = snapshot.today.get(childKey(child));
  if (state !== undefined && state.data === undefined && state.error === undefined) return true;
  const plan = plansFor(snapshot, child)?.data?.days.find((found) => found.date === ctx.today);
  const facts = { day: ctx.today, view, today: state?.data, plan, hours: hours(child, ctx.today) };
  return !dayOver(facts, ctx.minute, ctx.zone);
}

/**
 * Returns the children a card shows, each with its days and focus, and the ids not found. Today
 * is every child's focus, where it is a school day, while any child's day goes on.
 */
export function childBases(
  snapshot: StoreSnapshot,
  options: ViewOptions,
  ctx: ViewContext,
  hold: Hold,
  hours: HoursOf = () => undefined,
): { bases: ChildBasis[]; missing: number[] } {
  const { shown, missing } = selectChildren(snapshot.children.list ?? [], options.children);
  const namer = namerOf(options.subjectNames, options.expandAbbreviations);
  const all = shown.map((child) => {
    const key = childKey(child);
    const entry = snapshot.data.get(key);
    const days = daysOf(entry?.data, snapshot.range, ctx.zone);
    return { child, key, entry, days, off: offOf(snapshot, child, hours) };
  });
  const todayOver = !all.some(({ child, days }) => running(snapshot, child, days, ctx, hours));
  const bases = all.map(({ child, key, entry, days, off }): ChildBasis => {
    const focus = hold(key, chooseFocus({ today: ctx.today, todayOver, days, off }));
    let state: ChildState;
    if (entry?.data === undefined) {
      state =
        entry?.error === undefined ? { kind: "loading" } : { kind: "error", error: entry.error };
    } else if (!focus.known) state = { kind: "loading" };
    else state = { kind: "ready", stale: entry.stale, error: entry.error };
    const rules = rulesOf(days, entry, namer, ctx.zone);
    return { child, key, state, days, focus, off, rules };
  });
  return { bases, missing };
}

function rulesOf(
  days: readonly DayView[],
  entry: ChildData | undefined,
  namer: SubjectNamer,
  zone: string,
): ContentRules {
  const weekPlan = entry?.data?.week_plan ?? true;
  return {
    namer,
    changes: entry?.data?.changes ?? [],
    things: entry?.data?.things ?? [],
    used: entry?.data?.used ?? [],
    weekPlan,
    timetabled: isTimetabled(days),
    planMissing: missingPlans(days, weekPlan),
    zone,
  };
}

/**
 * Returns a child's basis for other days than the store's range, from the data held for them:
 * its days, and what their content is made with; the state and focus stay the range's.
 */
export function basisFor(
  basis: ChildBasis,
  entry: ChildData | undefined,
  range: DayRange,
  zone: string,
): ChildBasis {
  const days = daysOf(entry?.data, range, zone);
  return { ...basis, days, rules: rulesOf(days, entry, basis.rules.namer, zone) };
}

/** Returns a day of a child's range. */
export function dayIn(basis: ChildBasis, day: string | undefined): DayView | undefined {
  return day === undefined ? undefined : basis.days.find((view) => view.day === day);
}
