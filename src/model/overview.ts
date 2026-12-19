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
import type {
  CalendarEvent,
  Child,
  Day,
  Plan,
  PlanDay,
  PlansData,
  TodayData,
} from "../core/types.ts";
import { dayContent, importantOf, type DayContent } from "./blocks.ts";
import { eventKey, isSchoolDay, type DayOff, type DayView } from "./days.ts";
import { entriesOf } from "./family.ts";
import {
  childBases,
  dayIn,
  type ChildBasis,
  type ChildState,
  type Hold,
  type HoursOf,
  type ViewOptions,
} from "./child.ts";
import type { Focus } from "./focus.ts";
import { schoolHours } from "./lessons.ts";
import type { NoteView } from "./notes.ts";
import { plansFor } from "./plans.ts";

/**
 * How a child's presence is shown. `ask` is a child sick the school day before, not yet checked
 * in: perhaps still sick; `late` is a child not checked in once the time it was to come has
 * passed.
 */
export type PresenceKind = "sick" | "ask" | "late" | "here" | "home" | "away";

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
  /** The important notes from the focus day on, in the order of their days. */
  readonly important: readonly ImportantDue[];
  /** The important notes from today on, in the order of their days. */
  readonly upcoming: readonly ImportantDue[];
  /**
   * The next days the week plan has notes for, from the focus day on, at most `NEXT_DAYS`; none
   * until the child can be shown, or without a week plan.
   */
  readonly next: readonly DayContent[];
  /** The child's day as it is now, once it has come. */
  readonly today: TodayData | undefined;
  /** The child's presence today, where the institution registers one. */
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

/** Where a child is in a day: still to come, there, or gone again. */
export type TilePhase = "coming" | "here" | "gone";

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
  /** Why the child is off on the day, where it is: then no plan nor time it is to come or go. */
  readonly off: DayOff | undefined;
  /** The day's plan, as Coming and going has it; null for none, none read, or a day off. */
  readonly plan: Plan | null;
  /** The child's coming and going it is read from, which names who collects it. */
  readonly plans: PlansData | undefined;
  /** When the child is to come, "HH:MM". */
  readonly entry: string | undefined;
  /** When the child is to go, "HH:MM". */
  readonly exit: string | undefined;
  /** Who collects the child, as Aula's day says it; undefined where a plan says it. */
  readonly exitWith: string | undefined;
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

/**
 * Returns a child's presence in a word or two. A child reported sick is sick; one sick the school
 * day before is asked about until it is checked in or today is over; one not checked in is late
 * once the time it was to come has passed, until today is over; otherwise the institution's own
 * status says, with the time it came or went.
 */
export function presenceOf(
  data: TodayData | undefined,
  ctx: ViewContext,
  todayOver = false,
): PresenceView | undefined {
  if (data === undefined) return undefined;
  const view = (kind: PresenceKind, key: TextKey, time?: string | null): PresenceView => ({
    kind,
    key,
    time: time ?? undefined,
  });
  if (data.sick.sick_today) return view("sick", "presenceSick");
  const presence = data.presence;
  if (
    data.sick.since !== null &&
    !presence?.check_in &&
    (presence?.status ?? "not_present") === "not_present" &&
    !todayOver
  )
    return view("ask", "presenceSickYesterday");
  if (presence === null) return undefined;
  switch (presence.status) {
    case "not_present":
      if (presence.check_out) return view("home", "presenceGone", presence.check_out);
      return presence.planned_entry && !todayOver && ctx.minute >= minutes(presence.planned_entry)
        ? view("late", "presenceNotIn")
        : undefined;
    case "sick":
      return view("sick", "presenceSick");
    case "reported_absent":
      return view("away", "presenceAbsent");
    case "field_trip":
      return view("away", "presenceTrip");
    case "sleeping":
      return view("here", "presenceSleeping");
    case "spare_time_activity":
      return view("away", "presenceActivity");
    case "checked_out":
      return view("home", "presenceGone", presence.check_out);
    // A status the cards cannot read tells only that the child came, where it did.
    case "other":
      return presence.check_in ? view("here", "presenceArrived", presence.check_in) : undefined;
    default:
      return presence.check_in
        ? view("here", "presenceArrived", presence.check_in)
        : view("here", "presenceHere");
  }
}

// A day gone by says only what was kept of it: when the child came and went.
function keptPresence(tile: TileView): PresenceView | undefined {
  if (tile.checkOut !== undefined)
    return { kind: "home", key: "presenceGone", time: tile.checkOut };
  return tile.checkIn === undefined
    ? undefined
    : { kind: "here", key: "presenceArrived", time: tile.checkIn };
}

// Away from the institution on a trip or at an activity, a child is still in its day.
const THERE = new Set<string | null>(["present", "field_trip", "sleeping", "spare_time_activity"]);

/**
 * Returns where a child is in a day and when it comes and goes: today by Aula's day as it is now,
 * another day by what was kept of it; the times by the day's plan, else by Aula's day, and none on
 * a day the child is off, `off`.
 */
export function tileOf(
  day: Day | undefined,
  data: TodayData | undefined,
  planned: { readonly day: PlanDay | undefined; readonly plans: PlansData | undefined },
  ctx: ViewContext,
  off?: DayOff,
): TileView {
  const today = day === ctx.today;
  const now = today ? (data?.presence ?? null) : null;
  const kept = planned.day?.presence ?? null;
  const checkIn = (today ? now?.check_in : kept?.check_in) ?? undefined;
  const checkOut = (today ? now?.check_out : kept?.check_out) ?? undefined;
  const status = now?.status ?? null;
  const phase: TilePhase =
    checkOut !== undefined || status === "checked_out"
      ? "gone"
      : checkIn !== undefined || THERE.has(status)
        ? "here"
        : "coming";
  // A plan says the whole of the day's coming and going; Aula's day says it only without one. A
  // day off keeps the plan of its series, which it does not follow.
  const plan = off === undefined ? (planned.day?.plan ?? null) : null;
  const told =
    off !== undefined
      ? { entry: null, exit: null }
      : (plan ?? { entry: now?.planned_entry ?? null, exit: now?.planned_exit ?? null });
  const entry = told.entry ?? undefined;
  const exit = told.exit ?? undefined;
  const stayed =
    checkIn !== undefined && checkOut !== undefined
      ? Math.max(0, minutes(checkOut) - minutes(checkIn))
      : undefined;
  // The clock marks what is waited for: the child, where its day registers one, then going home.
  const mark: ClockMark | undefined =
    now === null
      ? undefined
      : phase === "coming" && entry !== undefined
        ? { time: entry, kind: ctx.minute >= minutes(entry) ? "late" : "due" }
        : phase === "here" && exit !== undefined
          ? { time: exit, kind: "home" }
          : undefined;
  return {
    phase,
    off,
    plan,
    plans: planned.plans,
    entry,
    exit,
    exitWith: plan === null && off === undefined ? (now?.exit_with ?? undefined) : undefined,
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
  const today = snapshot.today.get(basis.key)?.data;
  const from = basis.focus.day ?? ctx.today;
  const plans = plansFor(snapshot, basis.child)?.data;
  const hoursToday = schoolHours(dayIn(basis, ctx.today)?.lessons ?? []);
  const day = basis.focus.day;
  const tile = tileOf(
    day,
    today,
    { day: plans?.days.find((found) => found.date === day), plans },
    ctx,
    day === undefined ? undefined : basis.off(day),
  );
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
    // A day gone by has what was kept of it, and a day ahead browsed to has nothing yet.
    presence:
      day !== undefined && day < ctx.today
        ? keptPresence(tile)
        : basis.focus.reason === "browsed" || (basis.focus.reason === "tomorrow" && browsed)
          ? undefined
          : presenceOf(today, ctx, basis.focus.todayOver),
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

// The days from Monday this week to the first school day after its Sunday, or the latest day that
// matters where it is later, that hold something: what the data has of them, or what was kept of
// the child's coming and going; and the days that matter, `natural`, in order.
function browseDays(
  bases: readonly ChildBasis[],
  snapshot: StoreSnapshot,
  ctx: ViewContext,
  natural: readonly Day[],
): Day[] {
  const first = startOfWeek(ctx.today);
  const sunday = addDays(first, 6);
  const after = bases
    .flatMap((basis) =>
      basis.days.filter(
        (view) =>
          view.known && view.day > sunday && isSchoolDay(view, basis.rules.timetabled, basis.off),
      ),
    )
    .map((view) => view.day)
    .sort()[0];
  const last = natural.reduce((latest, day) => (day > latest ? day : latest), after ?? sunday);
  const days = new Set<Day>(natural);
  const within = (day: Day): boolean => day >= first && day <= last;
  for (const basis of bases) {
    for (const view of basis.days) if (within(view.day) && hasContent(view)) days.add(view.day);
    for (const day of plansFor(snapshot, basis.child)?.data?.days ?? []) {
      if (within(day.date) && (day.plan !== null || day.presence !== null)) days.add(day.date);
    }
  }
  return [...days].sort();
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
  hours?: HoursOf,
  browsed?: Day,
): OverviewView {
  const found = childBases(snapshot, options, ctx, hold, hours);
  const { missing } = found;
  // A child whose day that matters is not known yet keeps no other from sharing theirs.
  const natural = [...new Set(found.bases.flatMap((basis) => basis.focus.day ?? []))].sort();
  const together = natural.length <= 1;
  // Where the children's days that matter differ, the days are browsed from the earliest.
  const [now] = natural;
  const days = now === undefined ? [] : browseDays(found.bases, snapshot, ctx, natural);
  const shown =
    browsed !== undefined && !(together && browsed === now) && days.includes(browsed)
      ? browsed
      : undefined;
  const bases =
    shown === undefined
      ? found.bases
      : found.bases.map((basis) => ({
          ...basis,
          focus: { ...basis.focus, day: shown, reason: browsedReason(shown, ctx.today) },
        }));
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
    coming: items,
    importantSoon,
    size: 4 + 4 * children.length + Math.min(items.length, 6),
  };
}
