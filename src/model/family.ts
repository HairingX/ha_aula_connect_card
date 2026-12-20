/**
 * The children the cards acting for the family show: each child once, with every entry it is in,
 * as each entry is one guardian, and its dates as Aula Connect tells them.
 *
 * @packageDocumentation
 */

import { selectChildren } from "../core/children.ts";
import { selection } from "../core/selection.ts";
import { daysKey, earlierRange, type StoreSnapshot } from "../core/store.ts";
import {
  childKey,
  type Change,
  type Child,
  type ChildDay,
  type Day,
  type Read,
} from "../core/types.ts";
import { childDaysOf, lastAttended, type ChildDays } from "./facts.ts";

/** A child, the entries it is in, and its dates. */
export interface FamilyChild {
  /** The child, as the first entry has it. */
  readonly child: Child;
  /** The child as each entry has it: one per guardian. */
  readonly entries: readonly Child[];
  /** Today's date of it, once it has come. */
  readonly today: ChildDay | undefined;
  /** Its dates, as far as they have come. */
  readonly dates: ChildDays;
  /** Why its dates could not be had. */
  readonly error: unknown;
  /** Whether the dates before today that tell the last date it attended are still on their way. */
  readonly earlierComing: boolean;
  /** Whether the institution is named beside the child: only where the children shown are at more than one. */
  readonly showsInstitution: boolean;
}

/** What a card acting for the family shows. */
export interface FamilyView {
  /** The children. */
  readonly children: readonly FamilyChild[];
  /** The configured child ids no child has. */
  readonly missing: readonly number[];
  /** The card's height in units of 50 pixels, roughly. */
  readonly size: number;
}

/** Returns the entries a child is in: the same child, once for each guardian's entry. */
export function entriesOf(list: readonly Child[], childId: number): Child[] {
  return list.filter((item) => item.child_id === childId);
}

/** Builds the view of a card acting for the family on `today`. */
export function familyView(
  snapshot: StoreSnapshot,
  ids: readonly number[],
  today: Day,
): FamilyView {
  const list = snapshot.children.list ?? [];
  const { shown, missing } = selectChildren(list, ids);
  const several = new Set(shown.map((child) => child.institution_name)).size > 1;
  const children = shown.map((child) => {
    const dates = childDaysOf(snapshot, child);
    return {
      child,
      entries: entriesOf(list, child.child_id),
      today: dates.get(today),
      dates,
      error: snapshot.days.get(daysKey(childKey(child)))?.error,
      earlierComing: earlierComing(snapshot, child, dates, today),
      showsInstitution: several,
    };
  });
  return { children, missing, size: 1 + children.length };
}

/**
 * Tells whether the dates before `today` that tell the last date a child attended are still on
 * their way: its dates held tell none, and those before today have neither come nor been refused.
 */
export function earlierComing(
  snapshot: StoreSnapshot,
  child: Child,
  dates: ChildDays,
  today: Day,
): boolean {
  if (lastAttended(dates, today) !== undefined) return false;
  const earlier = snapshot.days.get(daysKey(childKey(child), earlierRange(today)));
  return earlier?.data === undefined && earlier?.error === undefined;
}

/** Returns the entries of a child that allow a change in Aula. */
export function allowing(family: Pick<FamilyChild, "entries">, change: Change): Child[] {
  return family.entries.filter((entry) => entry.allowed.includes(change));
}

/**
 * Returns the entry to make a change from for a child, among those that allow it where any does,
 * else among those its day is read through: the one of the guardian `sender` names, else the
 * one last acted from, else the first, else the child as it is shown.
 */
export function senderOf(
  family: Pick<FamilyChild, "child" | "entries">,
  sender: string | undefined,
  change: Change,
): Child {
  const { child } = family;
  const allowed = allowing(family, change);
  const entries =
    allowed.length > 0 ? allowed : family.entries.filter((entry) => entry.reads.includes("day"));
  const last = selection().senders.get(child.child_id);
  return (
    entries.find((entry) => sender !== undefined && entry.guardian === sender) ??
    entries.find((entry) => entry.entry_id === last) ??
    entries[0] ??
    child
  );
}

/**
 * Returns the entry the children's `read` comes through: the first of their entries the user may
 * read it through, their own logins coming first; undefined where none may.
 */
export function sourceOf(
  children: readonly Pick<FamilyChild, "entries">[],
  read: Read,
): Child | undefined {
  return children.flatMap((item) => item.entries).find((entry) => entry.reads.includes(read));
}

/** Returns the entry the children's `read` comes through, in a list of one; none where none may. */
export function sourcesOf(children: readonly Pick<FamilyChild, "entries">[], read: Read): Child[] {
  const source = sourceOf(children, read);
  return source ? [source] : [];
}
