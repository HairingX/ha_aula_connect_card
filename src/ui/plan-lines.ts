/**
 * How Komme/gå says a child's coming and going in a line: how it goes home and when, how it
 * repeats, a day as a word in a sentence, whose it is, and the institutions' hours.
 *
 * @packageDocumentation
 */

import type { ViewContext } from "../core/context.ts";
import {
  daysBetween,
  formatShortDate,
  formatWeekday,
  formatWeekdayShortDate,
  weekNumber,
} from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import type { Day, Plan, PlanLock, PlansData, PlanType } from "../core/types.ts";
import { parentValue } from "../model/plans.ts";

/** Why a day cannot be planned, as a word. */
export const LOCKS: Readonly<Record<PlanLock, TextKey>> = {
  past: "planLockPast",
  weekend: "planLockWeekend",
  vacation: "planLockVacation",
  closed: "planLockClosed",
  too_far: "planLockTooFar",
};

/** Each way home, as Aula names it. */
export const TYPES: Readonly<Record<PlanType, TextKey>> = {
  picked_up_by: "planTypePickedUpBy",
  self_decider: "planTypeSelfDecider",
  send_home: "planTypeSendHome",
  go_home_with: "planTypeGoHomeWith",
};

/** Returns who collects a child as the family says it: a parent by what they are, "Mor". */
export function whoText(exitWith: string, data: PlansData): string {
  const parent = data.pickup.parents.find((found) => parentValue(found) === exitWith);
  return parent ? parent.relation || parent.name : exitWith;
}

function span(from: string, to: string, ctx: ViewContext): { from: string; to: string } {
  return { from: fieldClock(from, ctx), to: fieldClock(to, ctx) };
}

/** Returns how the child goes home by a plan, as "Hentes 15.30 af Mor"; undefined for nothing told. */
export function leaveText(plan: Plan, data: PlansData, ctx: ViewContext): string | undefined {
  const { t } = ctx;
  const at = plan.exit === null ? "" : fieldClock(plan.exit, ctx);
  const name = plan.exit_with === null ? "" : whoText(plan.exit_with, data);
  switch (plan.type) {
    case "picked_up_by":
      if (name === "") return at === "" ? t("planTypePickedUpBy") : t("planLeaves", { time: at });
      return at === "" ? t("planPickedUp", { name }) : t("planPickedUpAt", { time: at, name });
    case "self_decider":
      return plan.self_decider_start === null || plan.self_decider_end === null
        ? t("planTypeSelfDecider")
        : t("planSelfLine", span(plan.self_decider_start, plan.self_decider_end, ctx));
    case "send_home":
      return at === "" ? t("planTypeSendHome") : t("planSentHome", { time: at });
    case "go_home_with":
      return name === "" ? t("planTypeGoHomeWith") : t("planGoesWith", { name, time: at }).trim();
    default:
      return at === "" ? undefined : t("planLeaves", { time: at });
  }
}

/** Returns how a plan repeats, as "hver uge til 18. dec."; undefined for one day alone. */
export function repeatText(plan: Plan, day: Day, ctx: ViewContext): string | undefined {
  const { t } = ctx;
  if (plan.repeat === "never") return undefined;
  const how =
    plan.repeat === "weekly"
      ? t("planEveryWeek")
      : weekNumber(day) % 2 === 0
        ? t("planEvenWeeks")
        : t("planOddWeeks");
  return plan.repeat_to === null
    ? how
    : `${how} ${t("planRepeatUntil", { day: formatShortDate(plan.repeat_to, ctx.language) })}`;
}

/** Returns how a series repeats on its weekday, as "hver fredag til 18. dec.". */
export function seriesText(plan: Plan, day: Day, ctx: ViewContext): string {
  const { t } = ctx;
  const weekday = formatWeekday(day, ctx.language);
  const how = t(plan.repeat === "weekly" ? "kgEvery" : "kgEveryOther", { day: weekday });
  return plan.repeat_to === null
    ? how
    : `${how} ${t("planRepeatUntil", { day: formatShortDate(plan.repeat_to, ctx.language) })}`;
}

/** Returns a day's plan in a line, as "Kommer 08.00 · Hentes 15.30 af Mor · hver uge". */
export function planLine(plan: Plan, data: PlansData, day: Day, ctx: ViewContext): string {
  const { t } = ctx;
  return [
    plan.entry === null ? undefined : t("planComes", { time: fieldClock(plan.entry, ctx) }),
    leaveText(plan, data, ctx),
    plan.spare_time && t("planSpareLine", span(plan.spare_time.start, plan.spare_time.end, ctx)),
    repeatText(plan, day, ctx),
    plan.outside_opening_hours ? t("planOutside") : undefined,
  ]
    .filter((part): part is string => part !== undefined && part !== null)
    .join(" · ");
}

/** Returns a day's plan in a line, or that it has none: "Ingen tider". */
export function dayLine(plan: Plan | null, data: PlansData, day: Day, ctx: ViewContext): string {
  const line = plan ? planLine(plan, data, day, ctx) : "";
  return line === "" ? ctx.t("planNone") : line;
}

/**
 * Returns a day as a word in a sentence: "i dag", its weekday within three days, else its
 * weekday and date, "tirsdag 3. nov.".
 */
export function dayWord(day: Day, ctx: ViewContext): string {
  if (day === ctx.today) return ctx.t("kgToday");
  const ahead = daysBetween(ctx.today, day);
  return ahead > 0 && ahead <= 3
    ? formatWeekday(day, ctx.language)
    : formatWeekdayShortDate(day, ctx.language);
}

/**
 * Joins sentences with a full stop between them, but none after one that already ends in an
 * abbreviation's.
 */
export function joinSentences(parts: readonly string[]): string {
  return parts.reduce(
    (text, part) => `${text}${text === "" ? "" : text.endsWith(".") ? " " : ". "}${part}`,
    "",
  );
}

/** Returns a name as its owner's: "Oskars", "Oskar's". */
export function possessive(name: string, ctx: ViewContext): string {
  if (ctx.lang === "en") return `${name}'s`;
  return /[sxz]$/i.test(name) ? `${name}'` : `${name}s`;
}

/**
 * Returns a time "HH:MM" as a field of the sheet writes it: "14.30", or "14:30" in English. Komme/gå
 * writes every time of day so, as its fields take 24 hours alone.
 */
export function fieldClock(clock: string, ctx: ViewContext): string {
  return ctx.lang === "da" ? clock.replace(":", ".") : clock;
}

/** One child's hours of a day, as said in a line. */
export interface ChildHours {
  /** The child's name. */
  readonly name: string;
  /** When its institution opens and closes, "HH:MM". */
  readonly open: string;
  /** When it closes. */
  readonly close: string;
}

/**
 * Returns the children's hours of a day in a line: "Åbent 06.30–17.00" where they are alike,
 * else each child's, "Åbent: Ida 06.30–17.00 · Oskar 06.30–16.00"; undefined for none told.
 */
export function hoursLine(hours: readonly ChildHours[], ctx: ViewContext): string | undefined {
  const [first] = hours;
  if (!first) return undefined;
  const text = (item: ChildHours): string =>
    `${fieldClock(item.open, ctx)}–${fieldClock(item.close, ctx)}`;
  if (hours.every((item) => text(item) === text(first)))
    return ctx.t("kgOpen", { hours: text(first) });
  return ctx.t("kgOpenEach", {
    hours: hours.map((item) => `${item.name} ${text(item)}`).join(" · "),
  });
}
