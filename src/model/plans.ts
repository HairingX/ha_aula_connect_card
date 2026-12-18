/**
 * Coming and going: a child's coming and going as Aula Connect sends it, the limits Aula sets on a plan,
 * and the people who may collect the children.
 *
 * @packageDocumentation
 */

import { plansKey, type PlansState, type StoreSnapshot } from "../core/store.ts";
import {
  childKey,
  type Child,
  type DayRange,
  type PickupParent,
  type Plan,
  type PlanDay,
  type PlansData,
  type PlanUsed,
} from "../core/types.ts";

/** How many weeks ahead of this week a child's coming and going can be planned: a year. */
export const PLAN_AHEAD_WEEKS = 52;

/** The most a plan's comment, or its spare-time activity's, may hold. */
export const PLAN_COMMENT_MAX = 250;

/** The fewest characters a name that may collect a child has. */
export const PICKUP_NAME_MIN = 2;

/** The most characters a name that may collect a child has. */
export const PICKUP_NAME_MAX = 100;

/**
 * Returns the values several children's days were planned with, each once, the most used across
 * them all first, then the one used last, then in the order the lists give them.
 */
export function mostUsed(lists: readonly (readonly PlanUsed[])[]): string[] {
  const merged = new Map<string, { count: number; last: string }>();
  for (const each of lists.flat()) {
    const known = merged.get(each.value);
    merged.set(each.value, {
      count: (known?.count ?? 0) + each.count,
      last: known && known.last > each.last_used ? known.last : each.last_used,
    });
  }
  return [...merged]
    .sort(([, a], [, b]) => b.count - a.count || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0))
    .map(([value]) => value);
}

/** Returns a child's coming and going as the store holds it: for `days`, else this week and next. */
export function plansFor(
  snapshot: StoreSnapshot,
  child: Child,
  days?: DayRange,
): PlansState | undefined {
  return snapshot.plans.get(plansKey(childKey(child), days));
}

/**
 * Returns every day of the coming and going of `children` the store holds, whatever its range;
 * none before the store holds anything.
 */
export function plannedDays(
  snapshot: StoreSnapshot | undefined,
  children: readonly Child[],
): PlanDay[] {
  const prefixes = children.map((child) => `${childKey(child)}#plans`);
  return [...(snapshot?.plans ?? [])].flatMap(([key, state]) =>
    prefixes.some((prefix) => key.startsWith(prefix)) ? (state.data?.days ?? []) : [],
  );
}

/** Tells whether a plan is one of a series, which a day can be changed apart from. */
export function inSeries(plan: Plan | null): plan is Plan & { readonly id: number } {
  return plan !== null && plan.repeat !== "never" && plan.id !== null;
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
