/**
 * The week card's view: each child's weeks day by day, with this week's days that are over
 * folded, the focus day open, and the weekend one row; or, browsed to, other weeks.
 *
 * @packageDocumentation
 */

import type { ViewContext } from "../core/context.ts";
import {
  addDays,
  daysBetween,
  isWeekend,
  startOfWeek,
  weekday,
  weekNumber,
} from "../core/dates.ts";
import { extraKey, type StoreSnapshot } from "../core/store.ts";
import type { CalendarEvent, Child, Day, DayRange, PackChange } from "../core/types.ts";
import {
  dayContent,
  planBlocks,
  type BlockId,
  type BlockPlan,
  type DayContent,
  type Fact,
} from "./blocks.ts";
import {
  basisFor,
  childBases,
  dayIn,
  type ChildBasis,
  type ChildState,
  type Hold,
  type ViewOptions,
} from "./child.ts";
import { eventKey, heldLessons, holidayOf, holidaySpan, type DayView } from "./days.ts";
import type { ChildDays } from "./facts.ts";
import type { Focus } from "./focus.ts";
import { covers } from "./pack.ts";
import type { SubjectNamer } from "./subjects.ts";
import type { DetailTarget } from "./details.ts";
import { todayRest } from "./today.ts";

/** What the week card's view takes from its configuration. */
export interface WeekViewOptions extends ViewOptions {
  /** The blocks an open day shows, in order. */
  readonly blocks: readonly BlockId[];
}

/** A day of a week, closed or open. */
export interface DayRowView {
  /** The day. */
  readonly day: Day;
  /** What its blocks show. */
  readonly content: DayContent;
  /** Its blocks, when opened. */
  readonly plan: BlockPlan;
  /** Its events lasting the whole day, and birthdays. */
  readonly facts: readonly Fact[];
  /** "I dag" or "I morgen" on its row. */
  readonly relation: "today" | "tomorrow" | undefined;
  /** Whether the day is over. */
  readonly past: boolean;
}

/** Which days a fold of the days that are over holds, when they make a whole. */
export type FoldSpan = "weekdays" | "toSaturday" | "week";

/** A row of a week. */
export type WeekRow =
  | {
      /** The days that are over, folded into one row. */
      readonly kind: "earlier";
      /** The days. */
      readonly days: readonly [DayRowView, ...DayRowView[]];
      /** Whether they are Monday to Friday, to Saturday, or the whole week. */
      readonly span: FoldSpan | undefined;
    }
  | {
      /** Today, once the focus has moved on, while school or an event is still to come. */
      readonly kind: "today";
      /** The day. */
      readonly row: DayRowView;
      /** When school ends, while it has not. */
      readonly ends: string | undefined;
    }
  | {
      /** The focus day, open. */
      readonly kind: "focus";
      /** The day. */
      readonly row: DayRowView;
      /** The focus. */
      readonly focus: Focus;
    }
  | {
      /** A day still to come, closed. */
      readonly kind: "day";
      /** The day. */
      readonly row: DayRowView;
    }
  | {
      /** Saturday and Sunday still to come, when either has something on. */
      readonly kind: "weekend";
      /** The days with something on. */
      readonly days: readonly [DayRowView, ...DayRowView[]];
      /** Whether one of them is today, with something still on. */
      readonly today: boolean;
    }
  | {
      /** The days one holiday covers without lessons. */
      readonly kind: "holiday";
      /** The holiday. */
      readonly event: CalendarEvent;
      /** Its own first day; on the week after its first row, the first of that week's days. */
      readonly first: Day;
      /** Its own last day; on the week after its first row, the last of that week's days. */
      readonly last: Day;
      /** Whether it covers today. */
      readonly today: boolean;
      /** Whether it goes on from the week before and covers the whole of this one. */
      readonly whole: boolean;
    };

/** A week of a child. */
export interface WeekSection {
  /** Its Monday. */
  readonly start: Day;
  /** Its ISO 8601 number. */
  readonly number: number;
  /** The weeks from this week: 0 for this week, 1 for next, -1 for last week. */
  readonly relation: number;
  /** Whether the data does not cover it yet: it is loading, not empty. */
  readonly loading: boolean;
  /** Whether its lessons or events could not be read, so that its days show only the rest. */
  readonly unread: boolean;
  /** Why its data could not be had, when it could not. */
  readonly error: unknown;
  /** Its rows, in date order after the folded days. */
  readonly rows: readonly WeekRow[];
  /** Its number, when its week plan is not in Aula yet and no open day says so. */
  readonly notYet: number | undefined;
  /** The changes to what the child brings that apply on one of its days or more. */
  readonly changes: readonly PackChange[];
  /** Names the subjects the changes name. */
  readonly namer: SubjectNamer;
}

/** A child's weeks. */
export interface WeekChildView {
  /** The child. */
  readonly child: Child;
  /** Whether the child can be shown. */
  readonly state: ChildState;
  /** The child's focus day. */
  readonly focus: Focus;
  /** The weeks shown. */
  readonly weeks: readonly WeekSection[];
  /** The child's dates as Aula Connect tells them. */
  readonly dates: ChildDays;
}

/** The week card's view. */
export interface WeekCardView {
  /** The children shown, in order. */
  readonly children: readonly WeekChildView[];
  /** The configured child ids no child has. */
  readonly missing: readonly number[];
  /** Whether the children go to different schools. */
  readonly differentSchools: boolean;
  /** The weeks the card is browsed away from the weeks it shows by itself. */
  readonly offset: number;
  /** The ISO 8601 numbers of the two weeks shown. */
  readonly numbers: readonly [number, number];
  /** The card's height in units of 50 pixels, roughly, for the masonry view. */
  readonly size: number;
}

function span(days: readonly DayRowView[], weekdays: number): FoldSpan | undefined {
  const weekend = days.filter((row) => isWeekend(row.day));
  if (days.length - weekend.length < weekdays) return undefined;
  if (weekend.length === 0) return "weekdays";
  if (weekend.length === 2) return "week";
  return weekend.some((row) => weekday(row.day) === 6) ? "toSaturday" : undefined;
}

function week(
  basis: ChildBasis,
  start: Day,
  options: WeekViewOptions,
  ctx: ViewContext,
  error: unknown,
): WeekSection {
  const { focus, rules } = basis;
  const today = ctx.today;
  // Only this week folds the days that are over: a week browsed back to shows them all.
  const current = start === startOfWeek(today);
  const views = basis.days.filter((view) => startOfWeek(view.day) === start);
  const section = {
    start,
    number: weekNumber(start),
    relation: daysBetween(startOfWeek(today), start) / 7,
    error: undefined,
    changes: rules.changes.filter((change) => covers(change, start, addDays(start, 6))),
    namer: rules.namer,
    unread: views.some((view) => view.unread),
  };
  if (views.some((view) => !view.known)) {
    return { ...section, error, loading: true, rows: [], notYet: undefined };
  }
  const row = (view: DayView): DayRowView => {
    const content = dayContent(view, rules, ctx.now, view.day === today);
    return {
      day: view.day,
      content,
      plan: planBlocks(content, options.blocks),
      facts: content.facts,
      relation:
        view.day === today ? "today" : view.day === addDays(today, 1) ? "tomorrow" : undefined,
      past: view.day < today,
    };
  };
  // A holiday's days without lessons are one row, unless the holiday is over.
  const holidays = new Map<Day, CalendarEvent>();
  for (const view of views) {
    const holiday = holidayOf(view, basis.dates);
    if (holiday && view.lessons.length === 0) holidays.set(view.day, holiday);
  }
  // Every time of a repeating holiday has the event's id: each is a holiday of its own.
  const same = (a: CalendarEvent | undefined, b: CalendarEvent): boolean =>
    a !== undefined && eventKey(a) === eventKey(b);
  const over = (event: CalendarEvent): boolean =>
    current && [...holidays].filter(([, item]) => same(item, event)).every(([day]) => day < today);
  const todayView = dayIn(basis, today);
  const left =
    focus.day !== today &&
    todayView?.known &&
    (!isWeekend(today) || heldLessons(todayView)) &&
    !holidays.has(today)
      ? todayRest(todayView, ctx.now, ctx.zone)
      : undefined;
  const earlier: DayRowView[] = [];
  const rows: WeekRow[] = [];
  const weekend: DayRowView[] = [];
  let weekendToday = false;
  let lastHoliday: CalendarEvent | undefined;
  for (const view of views) {
    const holiday = holidays.get(view.day);
    if (holiday && !over(holiday)) {
      if (!same(lastHoliday, holiday)) {
        rows.push({
          kind: "holiday",
          event: holiday,
          ...holidaySpan(holiday, view.day),
          today: same(holidays.get(today), holiday),
          whole: false,
        });
      }
      lastHoliday = holiday;
      continue;
    }
    lastHoliday = undefined;
    if (view.day === focus.day) {
      rows.push({ kind: "focus", row: row(view), focus });
    } else if (isWeekend(view.day) && !heldLessons(view)) {
      // A weekend day with nothing on it is left out; one that is over joins the fold.
      const item = row(view);
      if (item.facts.length === 0 && item.plan.timed.length === 0) continue;
      const now =
        view.day === today && todayRest(view, ctx.now, ctx.zone, item.facts) !== undefined;
      if (current && (view.day < today || (view.day === today && !now))) earlier.push(item);
      else {
        weekend.push(item);
        weekendToday ||= now;
      }
    } else if (view.day === today && left) {
      rows.push({ kind: "today", row: row(view), ends: left.ends });
    } else if (current && view.day <= today) earlier.push(row(view));
    else rows.push({ kind: "day", row: row(view) });
  }
  const [saturday, ...sunday] = weekend;
  if (saturday) rows.push({ kind: "weekend", days: [saturday, ...sunday], today: weekendToday });
  const weekdays = views.filter((view) => !isWeekend(view.day)).length;
  const focused = focus.day !== undefined && startOfWeek(focus.day) === start;
  const [first, ...later] = earlier;
  return {
    ...section,
    loading: false,
    rows: first
      ? [{ kind: "earlier", days: [first, ...later], span: span(earlier, weekdays) }, ...rows]
      : rows,
    notYet: rules.planMissing.has(start) && !focused ? section.number : undefined,
  };
}

/**
 * Returns a child's weeks with a holiday that goes on from one shown week into the next: its
 * first row keeps its own dates, and the next week's row the days of that week it covers.
 */
function continued(weeks: readonly WeekSection[]): WeekSection[] {
  const shown = new Set(
    weeks
      .slice(0, 1)
      .flatMap((section) => section.rows)
      .flatMap((row) => (row.kind === "holiday" ? [eventKey(row.event)] : [])),
  );
  return weeks.map((section, index) => {
    if (index === 0) return section;
    const end = addDays(section.start, 6);
    return {
      ...section,
      // A holiday shown the week before began before this week's Monday.
      rows: section.rows.map((row): WeekRow => {
        if (row.kind !== "holiday" || !shown.has(eventKey(row.event))) return row;
        const to = row.last < end ? row.last : end;
        return { ...row, first: section.start, last: to, whole: to === end };
      }),
    };
  });
}

/**
 * Returns the days of the weeks shown `offset` weeks from this week that `range`, the store's,
 * lacks; undefined when it has them all.
 */
export function extraWeeks(range: DayRange, weeks: 1 | 2, offset: number): DayRange | undefined {
  const first = addDays(range.start, 7 * offset);
  const shown = Array.from({ length: weeks }, (_, index) => addDays(first, 7 * index)).filter(
    (start) => start < range.start || start >= range.end,
  );
  const [start] = shown;
  return start === undefined ? undefined : { start, end: addDays(start, 7 * shown.length) };
}

/**
 * Builds the week card's view: this week and next; browsed `offset` weeks away, the two weeks from
 * that many after this week.
 */
export function weekCardView(
  snapshot: StoreSnapshot,
  options: WeekViewOptions,
  ctx: ViewContext,
  hold: Hold,
  offset = 0,
): WeekCardView {
  const { bases, missing } = childBases(snapshot, options, ctx, hold);
  const thisWeek = startOfWeek(ctx.today);
  const extra = extraWeeks(snapshot.range, 2, offset);
  let rows = 0;
  const first = addDays(thisWeek, 7 * offset);
  const second = addDays(first, 7);
  const starts = [first, second];
  const numbers = [weekNumber(first), weekNumber(second)] as const;
  const children = bases.map((basis): WeekChildView => {
    const entry = extra && snapshot.data.get(extraKey(basis.key, extra));
    const other = extra && basisFor(basis, entry, extra, ctx.zone);
    const weeks =
      basis.state.kind === "ready"
        ? continued(
            starts.map((start) =>
              other && start >= extra.start && start < extra.end
                ? week(other, start, options, ctx, entry?.error)
                : week(basis, start, options, ctx, undefined),
            ),
          )
        : [];
    for (const section of weeks) {
      for (const item of section.rows) {
        rows++;
        if (item.kind === "focus") {
          const { timetable, important, plan } = item.row.content;
          rows +=
            timetable.filter((entry) => entry.kind === "lesson").length +
            2 * (important.length + plan.length);
        }
      }
    }
    return {
      child: basis.child,
      state: basis.state,
      focus: basis.focus,
      weeks,
      dates: basis.dates,
    };
  });
  return {
    children,
    missing,
    differentSchools: new Set(bases.map((basis) => basis.child.institution_name)).size > 1,
    offset,
    numbers,
    size: bases.some((basis) => basis.state.kind === "ready") ? 3 + rows : 3 + 14,
  };
}

/** Returns the days a row of a week holds, each with what its blocks show. */
function daysOf(row: WeekRow): readonly DayRowView[] {
  switch (row.kind) {
    case "earlier":
    case "weekend":
      return row.days;
    case "holiday":
      return [];
    default:
      return [row.row];
  }
}

/**
 * Finds a child's lesson or event by its id in the weeks the card shows of it, a repeating event's
 * time by its day `occurrence` too where given: `loading` while the child's data or a week shown
 * has not come, and undefined where none of them has it.
 */
export function findInWeeks(
  shown: WeekChildView,
  id: string,
  occurrence: Day | null = null,
): DetailTarget | "loading" | undefined {
  if (shown.state.kind === "loading" || shown.weeks.some((week) => week.loading)) return "loading";
  const { child } = shown;
  const named = (event: CalendarEvent): boolean =>
    String(event.id) === id && (occurrence === null || event.occurrence === occurrence);
  for (const row of shown.weeks.flatMap((week) => week.rows)) {
    if (row.kind === "holiday" && named(row.event)) {
      return { kind: "event", event: row.event, child };
    }
    for (const day of daysOf(row)) {
      const lesson = day.content.timetable.find(
        (entry) => entry.kind === "lesson" && String(entry.block.lesson.id) === id,
      );
      if (lesson?.kind === "lesson") return { kind: "lesson", row: lesson };
      const event = day.content.view.events.find(named);
      if (event) return { kind: "event", event, child };
    }
  }
  return undefined;
}
