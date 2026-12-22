/**
 * The overview: for each child the day that matters now in a glance, the child's presence today,
 * and the important notes from that day on; and what is coming the next seven days, once for the
 * children it concerns.
 *
 * @packageDocumentation
 */

import type { ViewContext } from "../core/context.ts";
import { addDays, instant, localTime, startOfWeek } from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { CalendarEvent, Child, ChildDay, Day, DaysOff, Plan } from "../core/types.ts";
import { dayContent, importantOf, type DayContent } from "./blocks.ts";
import { eventKey, type DayView } from "./days.ts";
import { lastAttended } from "./facts.ts";
import { earlierComing, entriesOf } from "./family.ts";
import {
  childBases,
  dayIn,
  type ChildBasis,
  type ChildState,
  type Hold,
  type ViewOptions,
} from "./child.ts";
import type { Focus } from "./focus.ts";
import { schoolHours } from "./lessons.ts";
import type { NoteView } from "./notes.ts";

/**
 * How a child's presence is shown. `ask` is a child sick the school day before, not yet checked
 * in: perhaps still sick; `late` is a child not checked in once the time it was to come has
 * passed.
 */
export type PresenceKind = "sick" | "ask" | "late" | "here" | "home" | "away" | "unknown";

/** A child's presence today, in a word or two. */
export interface PresenceView {
  /** What kind of presence it is, which its look follows. */
  readonly kind: PresenceKind;
  /** The text saying it. */
  readonly key: TextKey;
  /** The time the text names, "HH:MM", where it names one. */
  readonly time: string | undefined;
}

/** An important note, and the day it is for. */
export interface ImportantDue {
  /** The note. */
  readonly note: NoteView;
  /** The day it is due. */
  readonly day: Day;
}

/** A child's part of the overview. */
export interface OverviewChild {
  /** The child, its days and focus. */
  readonly basis: ChildBasis;
  /** The child. */
  readonly child: Child;
  /** Whether the child can be shown. */
  readonly state: ChildState;
  /** The day that matters now. */
  readonly focus: Focus;
  /** What the focus day holds; undefined until the child can be shown, or without one. */
  readonly content: DayContent | undefined;
  /** The important notes from the focus day, or the break before it, on, in the order of their days. */
  readonly important: readonly ImportantDue[];
  /** The important notes from today on, in the order of their days. */
  readonly upcoming: readonly ImportantDue[];
  /**
   * The next days the week plan has notes for, from the focus day, or the break before it, on, at
   * most `NEXT_DAYS`; none until the child can be shown, or without a week plan.
   */
  readonly next: readonly DayContent[];
  /** The child's today as Aula Connect tells it, once it has come. */
  readonly today: ChildDay | undefined;
  /** Whether the dates before today that tell the last date it attended are still on their way. */
  readonly earlierComing: boolean;
  /** The child's presence: of the focus day gone by, or of today beside today or a day ahead. */
  readonly presence: PresenceView | undefined;
  /** Where the child is in the focus day, and the times it is to come and go. */
  readonly tile: TileView;
  /** Today's school hours, as ISO 8601 times. */
  readonly hoursToday: { readonly start: string; readonly end: string } | undefined;
  /** The child as each entry has it: one per guardian. */
  readonly entries: readonly Child[];
  /** Whether the institution is named beside the child: only where the children shown are at more than one. */
  readonly showsInstitution: boolean;
}

/** Where a child is in a day: still to come, there, gone again, or not known. */
export type TilePhase = "coming" | "here" | "gone" | "unknown";

/** A time marked on the clock: when the child is due, is late since, or goes home. */
export interface ClockMark {
  /** The time, "HH:MM". */
  readonly time: string;
  /** What it marks. */
  readonly kind: "due" | "late" | "home";
}

/** A child's focus day as its tile says it: where it is, and when it comes and goes. */
export interface TileView {
  /** Where the child is in the day. */
  readonly phase: TilePhase;
  /** Whether the date is closed or a vacation, as Aula Connect tells it: then no plan nor time. */
  readonly off: "closed" | "vacation" | undefined;
  /** The name of what closes the institution, such as "Juleferie"; null where none is told. */
  readonly closure: string | null;
  /** When the institution closes on the date, "HH:MM"; null where it tells none. */
  readonly close: string | null;
  /** Whether the institution's hours are changed for the date, as Aula marks them. */
  readonly changed: boolean;
  /** The day's plan, as Coming and going has it; null for none, none read, or a day off. */
  readonly plan: Plan | null;
  /** When the child is to come, "HH:MM". */
  readonly entry: string | undefined;
  /** When the child is to go, "HH:MM". */
  readonly exit: string | undefined;
  /** When the child came, "HH:MM". */
  readonly checkIn: string | undefined;
  /** When the child went, "HH:MM". */
  readonly checkOut: string | undefined;
  /** How long the child was there, in minutes, once it came and went. */
  readonly stayed: number | undefined;
  /** The time marked on the clock, today alone. */
  readonly mark: ClockMark | undefined;
}

/** Something coming: an event, or a classmate's birthday. */
export type ComingItem =
  | {
      /** An event. */
      readonly kind: "event";
      /** The first day it is on within the week. */
      readonly day: Day;
      /** The event. */
      readonly event: CalendarEvent;
      /** The children it is for. */
      readonly children: readonly Child[];
    }
  | {
      /** A birthday. */
      readonly kind: "birthday";
      /** The day. */
      readonly day: Day;
      /** Whose birthday it is. */
      readonly name: string;
      /** The children in whose group it is. */
      readonly children: readonly Child[];
    };

/** A run of days off, and the children it is theirs. */
export interface DaysOffLine {
  /** The children whose run it is, in the order shown. */
  readonly children: readonly Child[];
  /** The run, as Aula Connect tells it. */
  readonly fact: DaysOff;
}

/** The overview. */
export interface OverviewView {
  /** The children. */
  readonly children: readonly OverviewChild[];
  /** The configured child ids no child has. */
  readonly missing: readonly number[];
  /** The focus day every child shares; undefined when they differ or have none. */
  readonly sameDay: Day | undefined;
  /** The days the overview can be browsed to, and the one it was browsed to; none where no child has a day that matters. */
  readonly browse: OverviewDays | undefined;
  /**
   * The break the children are in or go into, one line per run: of the children's focus, or of
   * the break browsed to; undefined where there is none.
   */
  readonly daysOff: { readonly lines: readonly DaysOffLine[] } | undefined;
  /** What is coming the next seven days, from today. */
  readonly coming: readonly ComingItem[];
  /** How many important notes not ticked done are for the next seven days. */
  readonly importantSoon: number;
  /** The card's height in units of 50 pixels, roughly. */
  readonly size: number;
}

/** The days the overview can be browsed to. */
export interface OverviewDays {
  /** The days with something to show, in order, from Monday this week. */
  readonly days: readonly Day[];
  /** The day that matters now, the earliest child's where the children's differ. */
  readonly now: Day;
  /**
   * Whether every child shares the day that matters, which the overview then comes back to;
   * where they differ, each child is at its own until a day is browsed to, `now` among them.
   */
  readonly shared: boolean;
  /** The day browsed to, every child shown on it; undefined where each is at its day that matters. */
  readonly browsed: Day | undefined;
}

/** How far ahead "Coming up" and the count of important notes look, in days from today. */
export const AHEAD_DAYS = 7;

/** Returns "HH:MM" of an ISO 8601 time in a time zone. */
export function clockOf(text: string, zone: string): string {
  const at = instant(text);
  const minute = at ? localTime(at, zone).minute : 0;
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function minutes(clock: string): number {
  return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
}

function view(kind: PresenceKind, key: TextKey, time?: string | null): PresenceView {
  return { kind, key, time: time ?? undefined };
}

/**
 * Returns a child's presence on a date in a word or two, from the state Aula Connect tells. On
 * today, a child sick the last date it attended is asked about while it is still expected, until
 * today is over; one expected is late once the time it was to come has passed.
 */
export function presenceOf(
  day: ChildDay | undefined,
  ctx: ViewContext,
  todayOver = false,
  before?: ChildDay,
): PresenceView | undefined {
  if (day === undefined) return undefined;
  const { state, phase, check_in: checkIn, check_out: checkOut } = day.presence;
  const today = day.date === ctx.today && !todayOver;
  // Asked until the child is seen to come or to be away, as where no presence is registered.
  if (
    today &&
    before?.presence.state === "sick" &&
    (phase === "expected" || phase === "none" || phase === null)
  )
    return view("ask", "presenceSickYesterday");
  switch (state) {
    case "sick":
      return view("sick", "presenceSick");
    case "absent":
      return view("away", "presenceAbsent");
    case "vacation":
      return view("away", "presenceVacation");
    case "did_not_come":
      return view("away", "presenceDidNotCome");
    case "field_trip":
      return view("away", "presenceTrip");
    case "spare_time_activity":
      return view("away", "presenceActivity");
    case "sleeping":
      return view("here", "presenceSleeping");
    case "physical_placement":
      return view("here", "presencePlacement");
    case "present":
      return checkIn ? view("here", "presenceArrived", checkIn) : view("here", "presenceHere");
    case "gone":
      return checkOut ? view("home", "presenceGone", checkOut) : view("home", "presenceLeft");
    case "not_arrived": {
      const entry = day.planned?.entry;
      return today && entry && ctx.minute >= minutes(entry)
        ? view("late", "presenceNotIn")
        : undefined;
    }
    case "unknown":
      return view("unknown", "presenceUnknown");
    default:
      return undefined;
  }
}

/**
 * Returns where a child is in a date and when it comes and goes, from what Aula Connect tells of
 * the date: none of the times on a date it is closed or on vacation.
 */
export function tileOf(day: ChildDay | undefined, ctx: ViewContext): TileView {
  const kind = day?.kind ?? null;
  const off = kind === "closed" || kind === "vacation" ? kind : undefined;
  const presence = day?.presence;
  const checkIn = presence?.check_in ?? undefined;
  const checkOut = presence?.check_out ?? undefined;
  const phase: TilePhase =
    presence?.phase === "gone"
      ? "gone"
      : presence?.phase === "in_care"
        ? "here"
        : presence?.phase === "unknown"
          ? "unknown"
          : "coming";
  const plan = off === undefined ? (day?.planned ?? null) : null;
  const entry = plan?.entry ?? undefined;
  const exit = plan?.exit ?? undefined;
  const stayed =
    checkIn !== undefined && checkOut !== undefined
      ? Math.max(0, minutes(checkOut) - minutes(checkIn))
      : undefined;
  // The clock marks what is waited for today: the child, while it is expected, then going home.
  const mark: ClockMark | undefined =
    day?.date !== ctx.today
      ? undefined
      : presence?.phase === "expected" && entry !== undefined
        ? { time: entry, kind: ctx.minute >= minutes(entry) ? "late" : "due" }
        : phase === "here" && exit !== undefined
          ? { time: exit, kind: "home" }
          : undefined;
  return {
    phase,
    off,
    closure: off === "closed" ? (day?.institution.closure?.name ?? null) : null,
    close: day?.institution.hours?.close ?? null,
    changed: day?.institution.hours?.kind === "specific",
    plan,
    entry,
    exit,
    checkIn,
    checkOut,
    stayed,
    mark,
  };
}

/** How many of the next days with notes the overview shows. */
export const NEXT_DAYS = 5;

function nextDays(basis: ChildBasis, from: Day, ctx: ViewContext): DayContent[] {
  if (basis.state.kind !== "ready" || !basis.rules.weekPlan) return [];
  return basis.days
    .filter((view) => view.day >= from && view.notes.length > 0)
    .slice(0, NEXT_DAYS)
    .map((view) => dayContent(view, basis.rules, ctx.now, view.day === ctx.today));
}

function importantFrom(basis: ChildBasis, from: Day): ImportantDue[] {
  return basis.days
    .filter((view) => view.day >= from)
    .flatMap((view) => importantOf(view, basis.rules).map((note) => ({ note, day: view.day })));
}

function childOf(
  basis: ChildBasis,
  snapshot: StoreSnapshot,
  list: readonly Child[],
  ctx: ViewContext,
  showsInstitution: boolean,
  browsed: boolean,
): OverviewChild {
  const view = dayIn(basis, basis.focus.day);
  const content =
    basis.state.kind === "ready" && view
      ? dayContent(view, basis.rules, ctx.now, basis.focus.reason === "today")
      : undefined;
  const today = basis.dates.get(ctx.today);
  // The days of a break are still ahead, however far on the day the child is back is.
  const from = basis.focus.daysOff?.on ?? basis.focus.day ?? ctx.today;
  const hoursToday = schoolHours(dayIn(basis, ctx.today)?.lessons ?? []);
  const day = basis.focus.day;
  const shown = day === undefined ? undefined : basis.dates.get(day);
  const tile = tileOf(shown, ctx);
  return {
    basis,
    child: basis.child,
    state: basis.state,
    focus: basis.focus,
    content,
    important: importantFrom(basis, from),
    upcoming: importantFrom(basis, ctx.today),
    next: nextDays(basis, from, ctx),
    today,
    earlierComing: earlierComing(snapshot, basis.child, basis.dates, ctx.today),
    // A day gone by has its own presence, a day ahead browsed to has none yet, and a day ahead in
    // focus has today's beside it.
    presence:
      day !== undefined && day < ctx.today
        ? presenceOf(shown, ctx)
        : basis.focus.reason === "browsed" || (basis.focus.reason === "tomorrow" && browsed)
          ? undefined
          : presenceOf(today, ctx, basis.focus.todayOver, lastAttended(basis.dates, ctx.today)),
    tile,
    hoursToday,
    entries: entriesOf(list, basis.child.child_id),
    showsInstitution,
  };
}

function coming(children: readonly OverviewChild[], ctx: ViewContext): ComingItem[] {
  const last = addDays(ctx.today, AHEAD_DAYS - 1);
  const items = new Map<string, ComingItem>();
  for (const { basis } of children) {
    for (const view of basis.days) {
      if (view.day < ctx.today || view.day > last) continue;
      const add = (key: string, item: ComingItem): void => {
        const known = items.get(key);
        if (!known) items.set(key, item);
        else if (!known.children.includes(basis.child))
          items.set(key, { ...known, children: [...known.children, basis.child] });
      };
      for (const event of view.events) {
        add(`e${eventKey(event)}`, {
          kind: "event",
          day: view.day,
          event,
          children: [basis.child],
        });
      }
      if (!basis.rules.weekPlan) continue;
      for (const birthday of view.birthdays) {
        add(`b${birthday.name}|${view.day}`, {
          kind: "birthday",
          day: view.day,
          name: birthday.name,
          children: [basis.child],
        });
      }
    }
  }
  return [...items.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function hasContent(view: DayView): boolean {
  return (
    view.known &&
    view.lessons.length + view.notes.length + view.events.length + view.birthdays.length > 0
  );
}

// Whether no child shown attends a date, each holding it, and one of them is in a break on it.
function breakOn(bases: readonly ChildBasis[], day: Day): boolean {
  const dates = bases.map((basis) => basis.dates.get(day));
  return (
    dates.every((date) => date !== undefined && date.attends !== true) &&
    dates.some((date) => date?.days_off?.weekend === false)
  );
}

// Each stretch of consecutive dates from `first` to `last` that is a break, by its dates, at the
// date it is stepped to: today where it holds today, else its first date. A stretch is found by
// its dates alone, as a range let go may hold other runs of them than the range subscribed.
function breakSteps(
  bases: readonly ChildBasis[],
  ctx: ViewContext,
  first: Day,
  last: Day,
): Map<Day, Day[]> {
  const steps = new Map<Day, Day[]>();
  let stretch: Day[] = [];
  const close = (): void => {
    const [start] = stretch;
    if (start !== undefined) steps.set(stretch.includes(ctx.today) ? ctx.today : start, stretch);
    stretch = [];
  };
  for (let day = first; day <= last; day = addDays(day, 1)) {
    if (breakOn(bases, day)) stretch.push(day);
    else close();
  }
  close();
  return steps;
}

// The days from Monday this week to the first date attended after its Sunday, or the latest day
// that matters where it is later, that hold something: what the data has of them, or a plan or a
// check-in of the date; and the days that matter, `natural`, in order. A break is one day of them,
// its step, whatever its dates hold.
function browseDays(
  bases: readonly ChildBasis[],
  ctx: ViewContext,
  natural: readonly Day[],
): { readonly days: Day[]; readonly steps: ReadonlySet<Day> } {
  const first = startOfWeek(ctx.today);
  const sunday = addDays(first, 6);
  const after = bases
    .flatMap((basis) =>
      [...basis.dates.values()].filter((day) => day.date > sunday && day.attends === true),
    )
    .map((day) => day.date)
    .sort()[0];
  const last = natural.reduce((latest, day) => (day > latest ? day : latest), after ?? sunday);
  const days = new Set<Day>(natural);
  const within = (day: Day): boolean => day >= first && day <= last;
  for (const basis of bases) {
    for (const view of basis.days) if (within(view.day) && hasContent(view)) days.add(view.day);
    for (const day of basis.dates.values()) {
      if (within(day.date) && (day.planned !== null || day.presence.check_in !== null))
        days.add(day.date);
    }
  }
  const steps = breakSteps(bases, ctx, first, last);
  for (const [step, stretch] of steps) {
    for (const day of stretch) days.delete(day);
    days.add(step);
    // A step forward from a break goes to the earliest end of its runs.
    const [end] = stretch
      .flatMap((day) => bases.map((basis) => basis.dates.get(day)?.days_off?.end ?? ""))
      .filter((end) => end !== "")
      .sort();
    if (end !== undefined) days.add(end);
  }
  return { days: [...days].sort(), steps: new Set(steps.keys()) };
}

// The runs of a break, one line per run, the children with equal runs on one line.
function daysOffLines(runs: readonly [Child, DaysOff | undefined][]): DaysOffLine[] {
  const lines: { children: Child[]; fact: DaysOff }[] = [];
  for (const [child, fact] of runs) {
    if (fact === undefined) continue;
    const same = lines.find(
      (line) =>
        line.fact.start === fact.start &&
        line.fact.end === fact.end &&
        line.fact.weekend === fact.weekend &&
        line.fact.name === fact.name,
    );
    if (same) same.children.push(child);
    else lines.push({ children: [child], fact });
  }
  return lines;
}

function browsedReason(day: Day, today: Day): Focus["reason"] {
  return day === today ? "today" : day === addDays(today, 1) ? "tomorrow" : "browsed";
}

/**
 * Builds the overview, of `browsed` for every child where it is a day it can be browsed to and,
 * where the children share the day that matters, another than it.
 */
export function overviewView(
  snapshot: StoreSnapshot,
  options: ViewOptions,
  ctx: ViewContext,
  hold: Hold,
  browsed?: Day,
): OverviewView {
  const found = childBases(snapshot, options, ctx, hold);
  const { missing } = found;
  // A child whose day that matters is not known yet keeps no other from sharing theirs.
  const natural = [...new Set(found.bases.flatMap((basis) => basis.focus.day ?? []))].sort();
  const together = natural.length <= 1;
  // Where the children's days that matter differ, the days are browsed from the earliest.
  const [now] = natural;
  const { days, steps } =
    now === undefined ? { days: [], steps: new Set<Day>() } : browseDays(found.bases, ctx, natural);
  const shown =
    browsed !== undefined && !(together && browsed === now) && days.includes(browsed)
      ? browsed
      : undefined;
  const bases =
    shown === undefined
      ? found.bases
      : found.bases.map((basis) => {
          const fact = basis.dates.get(shown)?.days_off;
          return {
            ...basis,
            focus: {
              ...basis.focus,
              day: shown,
              reason: browsedReason(shown, ctx.today),
              // A break over before today is a day gone, with nothing ahead to tell of.
              daysOff:
                steps.has(shown) &&
                fact?.weekend === false &&
                (fact.end === null || fact.end > ctx.today)
                  ? { on: shown, fact }
                  : undefined,
            },
          };
        });
  const lines = daysOffLines(bases.map((basis) => [basis.child, basis.focus.daysOff?.fact]));
  const list = snapshot.children.list ?? [];
  const several = new Set(bases.map((basis) => basis.child.institution_name)).size > 1;
  const children = bases.map((basis) =>
    childOf(basis, snapshot, list, ctx, several, shown !== undefined),
  );
  const focused = new Set(children.map((item) => item.focus.day));
  const [shared] = focused;
  const last = addDays(ctx.today, AHEAD_DAYS - 1);
  const importantSoon = children.reduce(
    (sum, item) =>
      sum + item.important.filter((due) => due.day <= last && !due.note.note.done).length,
    0,
  );
  const items = coming(children, ctx);
  return {
    children,
    missing,
    sameDay: focused.size === 1 ? shared : undefined,
    browse: now === undefined ? undefined : { days, now, shared: together, browsed: shown },
    daysOff: lines.length === 0 ? undefined : { lines },
    coming: items,
    importantSoon,
    size: 4 + 4 * children.length + Math.min(items.length, 6),
  };
}
