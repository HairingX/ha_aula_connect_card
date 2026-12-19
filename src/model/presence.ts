/**
 * Coming and going's times as the sheet that changes them holds them: a day's values for several children
 * at once, each child's own where they differ, what is sent for each child and whether anything
 * changed against Aula's plan, checked as Aula checks it; times and days written as people write
 * them; and the day that matters on Times.
 *
 * @packageDocumentation
 */

import { addDays, isWeekend, type DayPeriods } from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import type { Day, Plan, PlanRepeat, PlanRequest, PlansData, PlanType } from "../core/types.ts";
import { PICKUP_NAME_MAX, PICKUP_NAME_MIN, PLAN_AHEAD_WEEKS, PLAN_COMMENT_MAX } from "./plans.ts";

/** A day of a series changed alone, or the series from it. */
export type PlanScope = "day" | "series";

/** A child's plan of a day as the sheet holds it; times are "HH:MM", or empty for none. */
export interface PlanValues {
  /** How the child goes home; null for not told. */
  readonly type: PlanType | null;
  /** When it comes. */
  readonly entry: string;
  /** When it is collected, sent home or goes. */
  readonly exit: string;
  /** When a child that decides itself may go, from. */
  readonly selfStart: string;
  /** When a child that decides itself may go, until. */
  readonly selfEnd: string;
  /** Who collects it, as Aula's list of names writes them. */
  readonly who: string;
  /** The child it goes home with, as Aula lists it: "name (group)". */
  readonly with: string;
  /** What the family writes. */
  readonly comment: string;
  /** Whether it is sent to a spare-time activity. */
  readonly spare: boolean;
  /** When the activity begins. */
  readonly spareStart: string;
  /** When the activity ends. */
  readonly spareEnd: string;
  /** What the family writes of the activity. */
  readonly spareComment: string;
  /** How it repeats. */
  readonly repeat: PlanRepeat;
  /** The last day it repeats; empty for no end. */
  readonly repeatTo: string;
}

/** A field of the sheet that holds one value for every child chosen. */
export type SharedField = Exclude<keyof PlanValues, "with">;

/** A field of the sheet written as a time of day. */
export type TimeField = "entry" | "exit" | "selfStart" | "selfEnd" | "spareStart" | "spareEnd";

/** The values the sheet changed, for every child chosen that has the field. */
export type Touched = { readonly [K in SharedField]?: PlanValues[K] | undefined };

/**
 * Returns a time of day as people write it, "1430", "14", "14:30", "14.30" or "14,30", or in 12
 * hours with AM or PM after it, "2:30 PM", "2.30pm", "2 p.m.", or the words `periods` gives, as
 * "HH:MM"; an empty text is the empty time, and anything else undefined. A time without AM or PM
 * is of 24 hours.
 */
export function parseClock(text: string, periods: DayPeriods = LATIN): string | undefined {
  const written = text.trim();
  if (written === "") return "";
  const [clock, half] = splitPeriod(written, periods);
  const parts = /^(\d{1,2})(?:[.:,]?(\d{2}))?$/.exec(clock);
  if (!parts) return undefined;
  let hours = Number(parts[1]);
  const minutes = Number(parts[2] ?? "0");
  if (half !== undefined) {
    if (hours < 1 || hours > 12) return undefined;
    hours = (hours % 12) + (half === "pm" ? 12 : 0);
  }
  if (hours > 23 || minutes > 59) return undefined;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

const LATIN: DayPeriods = { am: "AM", pm: "PM" };

// The clock of a time and whether AM or PM is written with it; a text with neither is the clock
// alone.
function splitPeriod(text: string, periods: DayPeriods): [string, "am" | "pm" | undefined] {
  const latin = /\s*[ap]\.?\s*(?:m\.?)?$/i.exec(text);
  if (latin) return [text.slice(0, latin.index), /^\s*a/i.test(latin[0]) ? "am" : "pm"];
  const lower = text.toLowerCase();
  for (const half of ["am", "pm"] as const) {
    const word = periods[half].toLowerCase();
    if (lower.startsWith(word)) return [text.slice(word.length).trim(), half];
    if (lower.endsWith(word)) return [text.slice(0, -word.length).trim(), half];
  }
  return [text, undefined];
}

/**
 * Returns a day as people write it, "18.12", "18/12", "18.12.2026" or "2026-12-18"; a day
 * without its year is the first such day from `from` on. An empty text is the empty day, and
 * anything else, or a day the calendar lacks, undefined.
 */
export function parseDay(text: string, from: Day): Day | undefined {
  const written = text.trim();
  if (written === "") return "";
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(written);
  const local = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?\.?$/.exec(written);
  let year: number;
  let month: number;
  let date: number;
  if (iso) [year, month, date] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (local) {
    [date, month] = [Number(local[1]), Number(local[2])];
    const short = local[3];
    year = short === undefined ? Number(from.slice(0, 4)) : Number(short.padStart(4, "20"));
  } else return undefined;
  const day = (y: number): Day =>
    `${String(y)}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
  // The year is chosen before the day is checked, so that a leap day finds the next leap year.
  if (!iso && local?.[3] === undefined) {
    while (day(year) < from || !exists(year, month, date)) {
      year++;
      if (year > Number(from.slice(0, 4)) + 4) return undefined;
    }
  }
  return exists(year, month, date) ? day(year) : undefined;
}

function exists(year: number, month: number, date: number): boolean {
  const at = new Date(Date.UTC(year, month - 1, date));
  return at.getUTCMonth() === month - 1 && at.getUTCDate() === date;
}

/** Returns a plan of a day as the sheet holds it; a day without one has no values. */
export function valuesOf(plan: Plan | null): PlanValues {
  const exitWith = (type: PlanType): string =>
    plan?.exit_type === type ? (plan.exit_with ?? "") : "";
  return {
    type: plan?.exit_type ?? null,
    entry: plan?.entry ?? "",
    exit: plan?.exit ?? "",
    selfStart: plan?.self_decider_start ?? "",
    selfEnd: plan?.self_decider_end ?? "",
    who: exitWith("picked_up_by"),
    with: exitWith("go_home_with"),
    comment: plan?.comment ?? "",
    spare: (plan?.spare_time ?? null) !== null,
    spareStart: plan?.spare_time?.start ?? "",
    spareEnd: plan?.spare_time?.end ?? "",
    spareComment: plan?.spare_time?.comment ?? "",
    repeat: plan?.repeat ?? "never",
    repeatTo: plan?.repeat_to ?? "",
  };
}

const ENTRY_FIELDS: readonly SharedField[] = ["entry"];
const EXIT_FIELDS: readonly SharedField[] = ["exit"];
const SPARE_FIELDS: readonly SharedField[] = ["spare", "spareStart", "spareEnd", "spareComment"];

/** Returns the value every one of `values` is, or `none` where they differ or there are none. */
export function common<T>(values: readonly T[], none: T): T {
  const [first] = values;
  return first !== undefined && values.every((value) => value === first) ? first : none;
}

/** Tells whether a child's institution lets the family set a field of the sheet. */
export function hasField(data: PlansData, field: SharedField): boolean {
  if (ENTRY_FIELDS.includes(field)) return data.fields.entry;
  if (EXIT_FIELDS.includes(field)) return data.fields.exit;
  if (SPARE_FIELDS.includes(field)) return data.fields.spare_time;
  return true;
}

/**
 * Returns a child's values as the sheet changed them: its own, with each value the sheet changed
 * where its institution has the field and, for how it goes home, offers the way.
 */
export function effective(
  own: PlanValues,
  touched: Touched,
  data: PlansData,
  withChild?: string,
): PlanValues {
  const values: Record<string, unknown> = { ...own };
  for (const [field, value] of Object.entries(touched) as [SharedField, unknown][]) {
    if (value === undefined || !hasField(data, field)) continue;
    if (field === "type" && !data.types.includes(value as PlanType)) continue;
    values[field] = value;
  }
  if (withChild !== undefined) values.with = withChild;
  return values as unknown as PlanValues;
}

/** Returns who collects the child or whom it goes home with, as the values say; null for none. */
export function exitWith(values: PlanValues): string | null {
  if (values.type === "picked_up_by") return values.who.trim() || null;
  if (values.type === "go_home_with") return values.with || null;
  return null;
}

/**
 * Returns the plan the values save for a day: the times the institution lets the family set, and
 * none of those it does not, as Aula's own page sends them. A day of a series changed alone
 * repeats never and keeps the series' end, as Aula's page sends it.
 */
export function requestOf(
  values: PlanValues,
  data: PlansData,
  day: Day,
  scope: PlanScope | undefined,
  plan: Plan | null,
): PlanRequest {
  const { fields } = data;
  const self = values.type === "self_decider";
  const alone = scope === "day";
  const repeat = alone ? "never" : values.repeat;
  return {
    date: day,
    exit_type: values.type,
    entry: fields.entry ? values.entry || null : null,
    exit: fields.exit && !self ? values.exit || null : null,
    exit_with: exitWith(values),
    self_decider_start: self ? values.selfStart || null : null,
    self_decider_end: self ? values.selfEnd || null : null,
    comment: values.comment.trim() || null,
    spare_time:
      fields.spare_time && values.spare
        ? {
            start: values.spareStart,
            end: values.spareEnd,
            comment: values.spareComment.trim() || null,
          }
        : null,
    repeat,
    repeat_to: alone
      ? (plan?.repeat_to ?? null)
      : repeat === "never"
        ? null
        : values.repeatTo || null,
  };
}

/** Returns the plan a request saves, as Aula Connect sends a plan; what Aula adds is unset. */
export function planOf(request: PlanRequest): Plan {
  return {
    id: null,
    exit_type: request.exit_type,
    entry: request.entry,
    exit: request.exit,
    exit_with: request.exit_with,
    self_decider_start: request.self_decider_start,
    self_decider_end: request.self_decider_end,
    comment: request.comment,
    spare_time: request.spare_time,
    repeat: request.repeat,
    repeat_from: null,
    repeat_to: request.repeat_to,
    entry_is_default: false,
    exit_is_default: false,
    outside_opening_hours: false,
  };
}

/** Tells whether two plans of a day send the same. */
export function sameRequest(a: PlanRequest, b: PlanRequest): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Returns the next weekday after `day` that is no day off, by `off`. */
export function nextSchoolDay(day: Day, off: (day: Day) => boolean = () => false): Day {
  let next = addDays(day, 1);
  while (isWeekend(next) || off(next)) next = addDays(next, 1);
  return next;
}

/** The minutes of a time "HH:MM" since midnight. */
export function minutesOf(clock: string): number {
  return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
}

/**
 * Returns the day that matters for Times: today until the last of the children shown has left,
 * each at the time its plan says it goes or else when its institution closes, then the next school
 * day, passing over the days off, by `off`. A weekend is the next school day's.
 *
 * @param ends - when each child shown leaves today, "HH:MM", as `childEnds` gives them
 */
export function mattersDay(
  today: Day,
  minute: number,
  ends: readonly string[],
  off?: (day: Day) => boolean,
): Day {
  if (isWeekend(today)) return nextSchoolDay(today, off);
  const last = Math.max(...ends.map(minutesOf));
  return ends.length > 0 && minute >= last ? nextSchoolDay(today, off) : today;
}

/**
 * Returns when each child leaves a day: its plan's time where it has one, else when its
 * institution closes; a child with neither is left out.
 */
export function childEnds(
  children: readonly { readonly leaves: string | undefined; readonly closes: string | undefined }[],
): string[] {
  return children.flatMap(({ leaves, closes }) => {
    const end = leaves ?? closes;
    return end === undefined ? [] : [end];
  });
}

/** Tells whether a series from `from`, repeating as told until `to`, covers `day`. */
export function seriesCovers(repeat: PlanRepeat, to: Day | null, from: Day, day: Day): boolean {
  if (repeat === "never" || (to !== null && day > to)) return day === from;
  const weeks = Math.round((Date.parse(day) - Date.parse(from)) / 86_400_000) / 7;
  return Number.isInteger(weeks) && weeks >= 0 && (repeat === "weekly" || weeks % 2 === 0);
}

/** Returns when a child planned on a day leaves, "HH:MM"; undefined for no time told. */
export function leavesAt(plan: Plan | null): string | undefined {
  return plan?.exit ?? plan?.self_decider_end ?? undefined;
}

/** The last day a repeat may end on: 52 weeks from today, as far as Aula plans. */
export function lastPlanDay(today: Day): Day {
  return addDays(today, PLAN_AHEAD_WEEKS * 7);
}

/** Why a child's values cannot be saved, at the sheet's field that says it. */
export interface Problem {
  /** The field, by its id in the sheet. */
  readonly field: string;
  /** What is said. */
  readonly key: TextKey;
  /** Its values: the child's `name` and what else it names. */
  readonly values: Readonly<Record<string, string | number>>;
}

/** What a child's values are checked against besides its plans. */
export interface CheckOf {
  /** The child's name, as shown. */
  readonly name: string;
  /** The child's id, for its own fields. */
  readonly id: number;
  /** The day. */
  readonly day: Day;
  /** Today. */
  readonly today: Day;
  /** The institution's hours that day; undefined where not told. */
  readonly hours: { readonly open: string; readonly close: string } | undefined;
  /** Whether a day of a series is changed alone. */
  readonly scope: PlanScope | undefined;
  /** Whether `who` is a name the family adds, which must have 2 to 100 characters. */
  readonly newName: boolean;
}

const EXIT_MISSING: Readonly<Record<PlanType, TextKey>> = {
  picked_up_by: "kgNeedPickedUp",
  self_decider: "kgNeedGoes",
  send_home: "kgNeedSentHome",
  go_home_with: "kgNeedGoes",
};

/** The label of the time a child leaves at, as the way home names it. */
export const EXIT_LABELS: Readonly<Record<PlanType, TextKey>> = {
  picked_up_by: "kgExitPickedUp",
  self_decider: "kgExitGoes",
  send_home: "kgExitSentHome",
  go_home_with: "kgExitGoes",
};

/**
 * Returns why a child's values cannot be saved, checked as Aula's page checks them and against
 * its institution's hours, in the order of the sheet's fields; none where they can.
 */
export function problemsOf(values: PlanValues, data: PlansData, check: CheckOf): Problem[] {
  const found: Problem[] = [];
  const say = (field: string, key: TextKey, more: Record<string, string | number> = {}): void => {
    found.push({ field, key, values: { name: check.name, ...more } });
  };
  const { fields } = data;
  const { type } = values;
  const self = type === "self_decider";
  if (data.types.length > 0 && type === null) say("type", "kgNeedType");
  const exits = fields.exit && type !== null && !self;
  if (exits && values.exit === "") say("exit", EXIT_MISSING[type]);
  if (type === "picked_up_by" && values.who.trim() === "") say("who", "kgNeedWho");
  const name = values.who.trim().length;
  if (
    type === "picked_up_by" &&
    check.newName &&
    name > 0 &&
    (name < PICKUP_NAME_MIN || name > PICKUP_NAME_MAX)
  )
    say("who", "kgNameLength");
  if (type === "go_home_with" && values.with === "") say(`with-${String(check.id)}`, "kgNeedWith");
  if (self) {
    if (values.selfStart === "") say("selfStart", "kgNeedSelfStart");
    if (values.selfEnd === "") say("selfEnd", "kgNeedSelfEnd");
    else if (values.selfStart !== "" && values.selfStart >= values.selfEnd)
      say("selfEnd", "kgSelfOrder");
  }
  if (fields.entry && values.entry === "") say("entry", "kgNeedEntry");
  else if (fields.entry && exits && values.exit !== "" && values.entry >= values.exit)
    say("entry", "kgEntryOrder", { exit: type });
  else if (fields.entry && self && values.selfStart !== "" && values.entry >= values.selfStart)
    say("selfStart", "kgSelfAfterEntry");
  const { hours } = check;
  if (hours) {
    const times: [string, string][] = [
      ["entry", fields.entry ? values.entry : ""],
      ["exit", exits ? values.exit : ""],
      ["selfStart", self ? values.selfStart : ""],
      ["selfEnd", self ? values.selfEnd : ""],
    ];
    const outside = times.find(
      ([, time]) => time !== "" && (time < hours.open || time > hours.close),
    );
    if (outside) say(outside[0], "kgOutsideHours", { open: hours.open, close: hours.close });
  }
  if (values.comment.length > PLAN_COMMENT_MAX)
    say("comment", "kgTooLong", { n: values.comment.length - PLAN_COMMENT_MAX });
  if (fields.spare_time && values.spare) {
    if (values.spareStart === "" || values.spareEnd === "") say("spareStart", "kgNeedSpare");
    else if (values.spareStart >= values.spareEnd) say("spareEnd", "kgSpareOrder");
    if (values.spareComment.length > PLAN_COMMENT_MAX)
      say("spareComment", "kgTooLong", { n: values.spareComment.length - PLAN_COMMENT_MAX });
  }
  if (check.scope !== "day" && values.repeat !== "never" && values.repeatTo !== "") {
    if (values.repeatTo < check.day) say("repeatTo", "kgEndBefore", { day: check.day });
    else if (values.repeatTo > lastPlanDay(check.today))
      say("repeatTo", "kgEndFar", { day: lastPlanDay(check.today) });
  }
  return found;
}
