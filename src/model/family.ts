/**
 * The children the cards acting for the family show: each child once, with every entry it is in,
 * as each entry is one guardian, and its day as it is now.
 *
 * @packageDocumentation
 */

import { selectChildren } from "../core/children.ts";
import { selection, viewing } from "../core/selection.ts";
import type { StoreSnapshot } from "../core/store.ts";
import { childKey, type Change, type Child, type TodayData } from "../core/types.ts";

/** A child, the entries it is in, and its day as it is now. */
export interface FamilyChild {
  /** The child, as the first entry has it. */
  readonly child: Child;
  /** The child as each entry has it: one per guardian. */
  readonly entries: readonly Child[];
  /** Its day as it is now, once it has come. */
  readonly today: TodayData | undefined;
  /** Why its day could not be had. */
  readonly error: unknown;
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

/** Builds the view of a card acting for the family. */
export function familyView(snapshot: StoreSnapshot, ids: readonly number[]): FamilyView {
  const list = snapshot.children.list ?? [];
  const { shown, missing } = selectChildren(list, ids);
  const several = new Set(shown.map((child) => child.institution_name)).size > 1;
  const children = shown.map((child) => {
    const today = snapshot.today.get(childKey(child));
    return {
      child,
      entries: entriesOf(list, child.child_id),
      today: today?.data,
      error: today?.error,
      showsInstitution: several,
    };
  });
  return { children, missing, size: 1 + children.length };
}

/** Returns the entries of a child that allow a change in Aula. */
export function allowing(family: Pick<FamilyChild, "entries">, change: Change): Child[] {
  return family.entries.filter((entry) => entry.allowed.includes(change));
}

/**
 * Returns the entry to make a change from for a child, among those that allow it where any does:
 * the one of the guardian the cards show for, else the one of the guardian `sender` names, else
 * the one last acted from, else the first, else the child as it is shown.
 */
export function senderOf(
  family: Pick<FamilyChild, "child" | "entries">,
  sender: string | undefined,
  change: Change,
): Child {
  const { child } = family;
  const allowed = allowing(family, change);
  const entries = allowed.length > 0 ? allowed : family.entries;
  const last = selection().senders.get(child.child_id);
  const viewer = viewing();
  return (
    entries.find((entry) => entry.entry_id === viewer) ??
    entries.find((entry) => sender !== undefined && entry.guardian === sender) ??
    entries.find((entry) => entry.entry_id === last) ??
    entries[0] ??
    child
  );
}

/** Returns every guardian the children are read through, each once, as the first of its children. */
export function guardiansOf(children: readonly Pick<FamilyChild, "entries">[]): Child[] {
  const found = new Map<string, Child>();
  for (const entry of children.flatMap((item) => item.entries)) {
    if (!found.has(entry.entry_id)) found.set(entry.entry_id, entry);
  }
  return [...found.values()];
}

/**
 * Returns the logins the children are read through, each once, as the first of its children: the
 * one of the guardian the cards show for where it is among them, else every one.
 */
export function loginsOf(children: readonly Pick<FamilyChild, "entries">[]): Child[] {
  const every = guardiansOf(children);
  const viewer = viewing();
  const viewed = every.find((entry) => entry.entry_id === viewer);
  return viewed ? [viewed] : every;
}

/** Returns the guardians among `from`, each once, in their order. */
export function eachOnce(from: readonly (readonly Child[])[]): Child[] {
  const found = new Map<string, Child>();
  for (const entry of from.flat()) if (!found.has(entry.entry_id)) found.set(entry.entry_id, entry);
  return [...found.values()];
}

/** Who of the guardians something was read through has read it, and who has not. */
export interface ReadStatus {
  /** The guardians who have read it, each once. */
  readonly read: readonly Child[];
  /** The guardians who have not, each once. */
  readonly unread: readonly Child[];
}

/** Returns who of the guardians of `logins` has read something that is unread for `from`. */
export function readStatus(logins: readonly Child[], from: readonly Child[]): ReadStatus {
  const unread = eachOnce([from]);
  const ids = new Set(unread.map((entry) => entry.entry_id));
  return { read: eachOnce([logins]).filter((entry) => !ids.has(entry.entry_id)), unread };
}
