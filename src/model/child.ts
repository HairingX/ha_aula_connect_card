/**
 * What every card works out for each child it shows: the child's state, its days, and its focus
 * day.
 *
 * @packageDocumentation
 */

import { selectChildren } from "../core/children.ts";
import { addDays } from "../core/dates.ts";
import type { ViewContext } from "../core/context.ts";
import { daysKey, type ChildData, type StoreSnapshot } from "../core/store.ts";
import {
  childKey,
  type Child,
  type ChildKey,
  type Day,
  type DayRange,
  type WeekData,
  type WeekPlan,
} from "../core/types.ts";
import type { ContentRules } from "./blocks.ts";
import { buildDays, type DayView } from "./days.ts";
import { childDaysOf, dayGoesOn, type ChildDays } from "./facts.ts";
import { chooseFocus, type Focus } from "./focus.ts";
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
  /** The child's dates as Aula Connect tells them. */
  readonly dates: ChildDays;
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
 * Returns the Mondays of the weeks whose week plan is not in Aula yet, as Aula Connect tells it:
 * the institution has weekly plans, and none holds anything for the week. A week none of whose
 * dates the child attends expects no plan, and is left out.
 */
export function missingPlans(weeks: readonly WeekPlan[], dates: ChildDays): Set<Day> {
  const attended = (monday: Day): boolean =>
    Array.from({ length: 7 }, (_, n) => addDays(monday, n)).some(
      (day) => dates.get(day)?.attends === true,
    );
  return new Set(
    weeks.filter((week) => week.plan === "empty" && attended(week.start)).map((week) => week.start),
  );
}

/** Tells whether the institution has weekly plans: not where every week is told it has none. */
export function hasWeekPlans(weeks: readonly WeekPlan[]): boolean {
  return weeks.length === 0 || weeks.some((week) => week.plan !== "none");
}

/**
 * Returns the children a card shows, each with its days and focus, and the ids not found. Today
 * is every child's focus, where the child attends it, while any child's day goes on.
 */
export function childBases(
  snapshot: StoreSnapshot,
  options: ViewOptions,
  ctx: ViewContext,
  hold: Hold,
): { bases: ChildBasis[]; missing: number[] } {
  const { shown, missing } = selectChildren(snapshot.children.list ?? [], options.children);
  const namer = namerOf(options.subjectNames, options.expandAbbreviations);
  const all = shown.map((child) => {
    const key = childKey(child);
    const entry = snapshot.data.get(key);
    const days = daysOf(entry?.data, snapshot.range, ctx.zone);
    const told = snapshot.days.get(daysKey(key));
    // Dates refused, and none held, are an error rather than on their way.
    const refused = told?.data === undefined ? told?.error : undefined;
    return { child, key, entry, days, dates: childDaysOf(snapshot, child), refused };
  });
  const todayOver = !all.some(({ dates, refused }) =>
    dayGoesOn(dates.get(ctx.today), ctx.minute, ctx.dayZone, refused === undefined),
  );
  const bases = all.map(({ child, key, entry, days, dates, refused }): ChildBasis => {
    const focus = hold(key, chooseFocus({ today: ctx.today, todayOver, dates }));
    let state: ChildState;
    if (entry?.data === undefined) {
      state =
        entry?.error === undefined ? { kind: "loading" } : { kind: "error", error: entry.error };
    } else if (!focus.known)
      state = refused === undefined ? { kind: "loading" } : { kind: "error", error: refused };
    else state = { kind: "ready", stale: entry.stale, error: entry.error };
    const rules = rulesOf(dates, entry, namer, ctx.zone);
    return { child, key, state, days, focus, dates, rules };
  });
  return { bases, missing };
}

function rulesOf(
  dates: ChildDays,
  entry: ChildData | undefined,
  namer: SubjectNamer,
  zone: string,
): ContentRules {
  const weeks = entry?.data?.weeks ?? [];
  return {
    namer,
    changes: entry?.data?.changes ?? [],
    things: entry?.data?.things ?? [],
    used: entry?.data?.used ?? [],
    weekPlan: hasWeekPlans(weeks),
    dates,
    planMissing: missingPlans(weeks, dates),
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
  return { ...basis, days, rules: rulesOf(basis.dates, entry, basis.rules.namer, zone) };
}

/** Returns a day of a child's range. */
export function dayIn(basis: ChildBasis, day: string | undefined): DayView | undefined {
  return day === undefined ? undefined : basis.days.find((view) => view.day === day);
}
