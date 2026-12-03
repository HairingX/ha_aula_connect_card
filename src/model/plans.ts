/**
 * Komme/gå: a child's coming and going as Aula Connect sends it, a week at a time, and the plan
 * of a day as the window that changes it holds it, checked as Aula checks it.
 *
 * @packageDocumentation
 */

import { addDays } from "../core/dates.ts";
import { plansKey, type PlansState, type StoreSnapshot } from "../core/store.ts";
import { familyView, type FamilyChild } from "./family.ts";
import {
  childKey,
  type Child,
  type Day,
  type DayRange,
  type PickupParent,
  type Plan,
  type PlanDay,
  type PlanOverlap,
  type PlanRepeat,
  type PlanRequest,
  type PlansData,
  type PlanType,
} from "../core/types.ts";

/** How many weeks ahead of this week a child's coming and going can be planned: a year. */
export const PLAN_AHEAD_WEEKS = 52;

/** The most a plan's comment, or its spare-time activity's, may hold. */
export const PLAN_COMMENT_MAX = 250;

/** The fewest characters a name that may collect a child has. */
export const PICKUP_NAME_MIN = 2;

/** The most characters a name that may collect a child has. */
export const PICKUP_NAME_MAX = 100;

/** The times Aula offers before any is set: when a child comes and goes, and decides itself. */
export const PLAN_DEFAULTS = {
  entry: "08:00",
  exit: "16:00",
  selfStart: "15:00",
  selfEnd: "16:00",
} as const;

/** Returns a child's coming and going as the store holds it: for `days`, else this week and next. */
export function plansFor(
  snapshot: StoreSnapshot,
  child: Child,
  days?: DayRange,
): PlansState | undefined {
  return snapshot.plans.get(plansKey(childKey(child), days));
}

/**
 * Returns the days beyond this week and next a card browsed `offset` weeks from this week shows
 * the coming and going of: its week, or none for those two.
 */
export function planWeek(range: DayRange, offset: number): DayRange | undefined {
  if (offset < 2) return undefined;
  const start = addDays(range.start, 7 * offset);
  return { start, end: addDays(start, 7) };
}

/** Returns the weekdays `data` has of the week from `monday`, in order. */
export function weekDays(data: PlansData, monday: Day): PlanDay[] {
  const end = addDays(monday, 7);
  return data.days
    .filter((day) => day.date >= monday && day.date < end)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Returns a day's plan as `data` has it; undefined for a day it does not have. */
export function dayOf(data: PlansData | undefined, day: Day | undefined): PlanDay | undefined {
  return data?.days.find((item) => item.date === day);
}

/** Tells whether a plan is one of a series, which a day can be changed apart from. */
export function inSeries(plan: Plan | null): plan is Plan & { readonly id: number } {
  return plan !== null && plan.repeat !== "never" && plan.id !== null;
}

/** Tells whether a day may be planned: the guardian has custody and Aula does not lock it. */
export function canPlan(data: PlansData, day: PlanDay): boolean {
  return data.custody && day.locked === null;
}

/** Whether a day of a series is changed alone, or the series from it. */
export type PlanScope = "day" | "series";

/** What the window that plans a day holds; times are "HH:MM", or empty. */
export interface PlanDraft {
  /** How the child goes home; null until chosen. */
  type: PlanType | null;
  /** When it comes. */
  entry: string;
  /** When it goes. */
  exit: string;
  /** Who collects it, of those listed. */
  who: string;
  /** Who collects it, as a name typed; it is saved as one who may collect the child first. */
  typed: string;
  /** The child it goes home with, as Aula lists it: "name (group)". */
  withChild: string;
  /** When a child that decides itself may go, from. */
  selfStart: string;
  /** When a child that decides itself may go, until. */
  selfEnd: string;
  /** What the family writes. */
  comment: string;
  /** Whether it is sent to a spare-time activity. */
  spare: boolean;
  /** When the activity begins. */
  spareStart: string;
  /** When the activity ends. */
  spareEnd: string;
  /** What the family writes of the activity. */
  spareComment: string;
  /** How it repeats. */
  repeat: PlanRepeat;
  /** The last day it repeats; empty for no end. */
  repeatTo: string;
  /** For a day of a series, whether the day alone or the series from it; null until chosen. */
  scope: PlanScope | null | undefined;
}

/** Returns the draft of a day's plan: the plan as it is, else the times Aula offers. */
export function planDraft(day: PlanDay): PlanDraft {
  const { plan } = day;
  const exitWith = (type: PlanType): string => (plan?.type === type ? (plan.exit_with ?? "") : "");
  return {
    type: plan?.type ?? null,
    entry: plan?.entry ?? PLAN_DEFAULTS.entry,
    exit: plan?.exit ?? PLAN_DEFAULTS.exit,
    who: exitWith("picked_up_by"),
    typed: "",
    withChild: exitWith("go_home_with"),
    selfStart: plan?.self_decider_start ?? PLAN_DEFAULTS.selfStart,
    selfEnd: plan?.self_decider_end ?? PLAN_DEFAULTS.selfEnd,
    comment: plan?.comment ?? "",
    spare: (plan?.spare_time ?? null) !== null,
    spareStart: plan?.spare_time?.start ?? "",
    spareEnd: plan?.spare_time?.end ?? "",
    spareComment: plan?.spare_time?.comment ?? "",
    repeat: plan?.repeat ?? "never",
    repeatTo: plan?.repeat_to ?? "",
    scope: inSeries(plan) ? null : undefined,
  };
}

/** Returns how a draft repeats as it is saved: a day of a series changed alone repeats never. */
export function draftRepeat(draft: PlanDraft): PlanRepeat {
  return draft.scope === "day" ? "never" : draft.repeat;
}

/** Returns the last day a draft repeats as it is saved; null for no end. */
export function draftRepeatTo(draft: PlanDraft, day: PlanDay): Day | null {
  // A day of a series changed alone keeps the series' end, as Aula's own page sends it.
  if (draft.scope === "day") return day.plan?.repeat_to ?? null;
  return draft.repeat === "never" || draft.repeatTo === "" ? null : draft.repeatTo;
}

/** Returns who collects the child, or whom it goes home with, as a draft says; null for none. */
export function draftExitWith(draft: PlanDraft): string | null {
  if (draft.type === "picked_up_by") return draft.typed.trim() || draft.who || null;
  if (draft.type === "go_home_with") return draft.withChild || null;
  return null;
}

/** Why a draft cannot be saved. */
export type PlanProblem =
  | "scope"
  | "type"
  | "entry"
  | "exit"
  | "order"
  | "who"
  | "name"
  | "with"
  | "interval"
  | "intervalEntry"
  | "spare"
  | "end";

const LEAVES: readonly (PlanType | null)[] = ["picked_up_by", "send_home", "go_home_with"];

/**
 * Returns why a draft of a day's plan cannot be saved, checked as Aula's page checks it; undefined
 * where it can.
 */
export function planProblem(
  draft: PlanDraft,
  data: PlansData,
  day: PlanDay,
): PlanProblem | undefined {
  const { fields } = data;
  const { type } = draft;
  const name = draft.typed.trim();
  if (draft.scope === null) return "scope";
  if (data.types.length > 0 && type === null) return "type";
  if (fields.entry && draft.entry === "") return "entry";
  if (fields.exit && LEAVES.includes(type) && draft.exit === "") return "exit";
  if (
    fields.entry &&
    fields.exit &&
    type !== "self_decider" &&
    draft.exit !== "" &&
    draft.entry >= draft.exit
  )
    return "order";
  if (type === "picked_up_by" && name === "" && draft.who === "") return "who";
  if (type === "picked_up_by" && name !== "" && name.length < PICKUP_NAME_MIN) return "name";
  if (type === "go_home_with" && draft.withChild === "") return "with";
  if (type === "self_decider") {
    if (draft.selfStart === "" || draft.selfEnd === "" || draft.selfStart >= draft.selfEnd)
      return "interval";
    if (fields.entry && draft.entry >= draft.selfStart) return "intervalEntry";
  }
  if (
    fields.spare_time &&
    draft.spare &&
    (draft.spareStart === "" || draft.spareEnd === "" || draft.spareStart >= draft.spareEnd)
  )
    return "spare";
  const to = draftRepeatTo(draft, day);
  if (draftRepeat(draft) !== "never" && to !== null && to < day.date) return "end";
  return undefined;
}

/**
 * Returns the plan a draft saves for a day: the times the institution lets the family set, and
 * none of those it does not, as Aula's own page sends them.
 */
export function planRequest(draft: PlanDraft, data: PlansData, day: PlanDay): PlanRequest {
  const { fields } = data;
  const { type } = draft;
  const self = type === "self_decider";
  return {
    date: day.date,
    exit_type: type,
    entry: fields.entry ? draft.entry || null : null,
    exit: fields.exit && !self ? draft.exit || null : null,
    exit_with: draftExitWith(draft),
    self_decider_start: self ? draft.selfStart : null,
    self_decider_end: self ? draft.selfEnd : null,
    comment: draft.comment.trim() || null,
    spare_time:
      fields.spare_time && draft.spare
        ? {
            start: draft.spareStart,
            end: draft.spareEnd,
            comment: draft.spareComment.trim() || null,
          }
        : null,
    repeat: draftRepeat(draft),
    repeat_to: draftRepeatTo(draft, day),
  };
}

/** Returns what the overlap of a repeat is asked by; undefined where nothing repeats. */
export function overlapKey(draft: PlanDraft, day: PlanDay): string | undefined {
  const repeat = draftRepeat(draft);
  return repeat === "never" ? undefined : `${repeat}|${draftRepeatTo(draft, day) ?? ""}`;
}

/** Returns the first day a repeat overwrites plans already saved on: never before the day saved. */
export function overwritesFrom(overlap: PlanOverlap, day: Day): Day {
  return overlap.start > day ? overlap.start : day;
}

/** A child of the cards that plan the coming and going, with its plans as the store holds them. */
export interface PlansChild extends FamilyChild {
  /** Its coming and going in the week shown; undefined until subscribed. */
  readonly plans: PlansState | undefined;
}

/** What the cards that plan the coming and going show. */
export interface PlansView {
  /** The children. */
  readonly children: readonly PlansChild[];
  /** The configured child ids no child has. */
  readonly missing: readonly number[];
  /** The card's height in units of 50 pixels, roughly. */
  readonly size: number;
  /** The Monday of the week shown. */
  readonly monday: Day;
  /** How many weeks from this week it is, from 0 to a year ahead. */
  readonly offset: number;
}

/** Returns `offset` weeks from this week within what can be planned: this week to a year ahead. */
export function planOffset(offset: number): number {
  return Math.min(Math.max(offset, 0), PLAN_AHEAD_WEEKS);
}

/** Builds the view of the cards that plan the children's coming and going, `offset` weeks ahead. */
export function plansView(
  snapshot: StoreSnapshot,
  ids: readonly number[],
  offset: number,
): PlansView {
  const shown = planOffset(offset);
  const family = familyView(snapshot, ids);
  const days = planWeek(snapshot.range, shown);
  return {
    children: family.children.map((item) => ({
      ...item,
      plans: plansFor(snapshot, item.child, days),
    })),
    missing: family.missing,
    size: 1 + family.children.length * 3,
    monday: addDays(snapshot.range.start, 7 * shown),
    offset: shown,
  };
}

/** A person who may collect children, with the children they may collect. */
export interface PickupGroup {
  /** Their name. */
  readonly name: string;
  /** What they are to the children, for a parent; null for one the family named. */
  readonly relation: string | null;
  /** Each child they may collect, the entry it is changed through, and Aula's id of the name. */
  readonly items: readonly {
    readonly child: Child;
    readonly entry: Child;
    readonly id: number | null;
  }[];
}

/** A child's pickup people, as read through `entry`. */
export interface ChildPickup {
  /** The child, as it is shown. */
  readonly child: Child;
  /** The entry it is changed through. */
  readonly entry: Child;
  /** Its coming and going, once it has come. */
  readonly data: PlansData | undefined;
}

/**
 * Returns the people who may collect the children, each once with every child they may collect:
 * the parents first, then the names the family has added, in the order Aula sends them.
 */
export function pickupGroups(children: readonly ChildPickup[]): PickupGroup[] {
  const groups = new Map<string, PickupGroup & { items: PickupGroup["items"][number][] }>();
  const add = (
    key: string,
    name: string,
    relation: string | null,
  ): PickupGroup["items"][number][] => {
    const group = groups.get(key) ?? { name, relation, items: [] };
    groups.set(key, group);
    return group.items;
  };
  for (const { child, entry, data } of children)
    for (const parent of data?.pickup.parents ?? [])
      add(`p|${parent.name}|${parent.relation}`, parent.name, parent.relation).push({
        child,
        entry,
        id: null,
      });
  for (const { child, entry, data } of children)
    for (const other of data?.pickup.others ?? [])
      add(`o|${other.name.toLocaleLowerCase()}`, other.name, null).push({
        child,
        entry,
        id: other.id,
      });
  return [...groups.values()];
}

/** Returns how a parent is named among those who may collect a child, as Aula's list holds it. */
export function parentValue(parent: PickupParent): string {
  return parent.relation === "" ? parent.name : `${parent.name} (${parent.relation})`;
}
