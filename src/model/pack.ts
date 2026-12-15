/**
 * Remember: what a child brings on a day, as Aula Connect works it out from the family's standard and
 * its changes, and the change the cards ask for. The card works out nothing of what is brought.
 *
 * @packageDocumentation
 */

import type {
  Day,
  Lesson,
  PackChange,
  PackChangeItem,
  PackContent,
  PackItem,
  PackWhere,
} from "../core/types.ts";
import { isCancelled } from "./lessons.ts";
import type { SubjectLabel, SubjectNamer } from "./subjects.ts";
import { guessIcon, thingKey } from "./things.ts";

/** The things to bring for one of the day's subjects, or for the day itself. */
export interface PackRow {
  /** The subject, as the timetable names it; undefined for the day itself. */
  readonly subject: SubjectLabel | undefined;
  /** The things, in Aula Connect's order. */
  readonly items: readonly PackItem[];
}

/** Returns a day's things in rows, one for each subject in turn, in the order they come. */
export function packRows(items: readonly PackItem[], namer: SubjectNamer): PackRow[] {
  const rows: { subject: SubjectLabel | undefined; items: PackItem[] }[] = [];
  for (const item of items) {
    const subject = item.subject === null ? undefined : namer(item.subject);
    const last = rows.at(-1);
    if (last !== undefined && last.subject?.key === subject?.key) last.items.push(item);
    else rows.push({ subject, items: [item] });
  }
  return rows;
}

/** Returns the subjects of a day's lessons that are held, each once, in the timetable's order. */
export function heldSubjects(lessons: readonly Lesson[], namer: SubjectNamer): SubjectLabel[] {
  const subjects = new Map<string, SubjectLabel>();
  for (const lesson of lessons) {
    if (isCancelled(lesson)) continue;
    const subject = namer(lesson.title);
    if (!subjects.has(subject.key)) subjects.set(subject.key, subject);
  }
  return [...subjects.values()];
}

/** Returns the last day a change applies to the child; null while it applies until further notice. */
export function changeEnd(change: PackChange): Day | null {
  return change.ends ?? change.to;
}

/** Tells whether a change applies to the child on a day from `first` to `last`, both included. */
export function covers(change: PackChange, first: Day, last: Day): boolean {
  const end = changeEnd(change);
  return change.from <= last && (end === null || first <= end);
}

/** Returns the key of the thing a change brings, empty for a removal, which brings none. */
export function broughtKey(change: PackChange): string {
  return change.kind === "remove" ? "" : thingKey(change.thing ?? "");
}

/**
 * Returns the changes that touched a thing: those that brought it in a subject or for the day, and
 * those that changed what it holds.
 */
export function touching(changes: readonly PackChange[], name: string): PackChange[] {
  const key = thingKey(name);
  return changes.filter((change) =>
    change.where.kind === "thing"
      ? thingKey(change.where.name ?? "") === key
      : broughtKey(change) === key,
  );
}

/**
 * Returns what is brought at a place now: what a thing holds, what a subject brings, or every
 * thing of the day.
 */
export function presentAt(
  where: PackWhere,
  items: readonly PackItem[],
  namer: SubjectNamer,
): PackContent[] {
  if (where.kind === "thing") {
    const key = thingKey(where.name ?? "");
    return [...(items.find((item) => thingKey(item.name) === key)?.contents ?? [])];
  }
  const subject = where.kind === "subject" ? namer(where.name ?? "").key : undefined;
  return items
    .filter(
      (item) =>
        subject === undefined || (item.subject !== null && namer(item.subject).key === subject),
    )
    .map((item) => ({ name: item.name, icon: item.icon }));
}

/** How long the changes of a save last: the day shown alone, until further notice, or to a date. */
export type PackUntil = "day" | "open" | "date";

/**
 * Returns the last day changes made from `from` last: `from` itself, null until further notice, or
 * the date given; undefined while the date is missing or before `from`.
 */
export function packTo(until: PackUntil, date: string, from: Day): Day | null | undefined {
  if (until === "day") return from;
  if (until === "open") return null;
  return date === "" || date < from ? undefined : date;
}

/**
 * Returns the icon a thing is brought with: the one `chosen`, else the one it was brought with
 * before (`used`), else one guessed by its name; none for a thing of the standard (`things`), which
 * has its own.
 */
export function thingIcon(
  name: string,
  chosen: string | null | undefined,
  things: readonly PackContent[],
  used: readonly PackContent[],
): string | null {
  const key = thingKey(name);
  if (key === "" || things.some((thing) => thingKey(thing.name) === key)) return null;
  if (chosen !== undefined) return chosen;
  const before = used.find((thing) => thingKey(thing.name) === key);
  return before === undefined ? guessIcon(key) : before.icon;
}

/** Tells whether two places of the standard are the same. */
export function samePlace(a: PackWhere, b: PackWhere): boolean {
  return a.kind === b.kind && (a.name ?? "") === (b.name ?? "");
}

/** Returns the name of the thing a change brings, empty for a removal, which brings none. */
export function editBrings(edit: PackChangeItem): string {
  return edit.thing ?? "";
}

/** Returns the name of the thing a change takes away, empty for an addition, which takes none. */
export function editTakes(edit: PackChangeItem): string {
  return edit.replaces ?? "";
}

/** Returns the key of the thing a change is about: the thing it adds, else the thing it takes away. */
export function editKey(edit: PackChangeItem): string {
  return thingKey(edit.kind === "add" ? editBrings(edit) : editTakes(edit));
}

/** Returns the change among `edits` that takes away, or swaps, the thing `name` at a place. */
export function editOf(
  edits: readonly PackChangeItem[],
  where: PackWhere,
  name: string,
): PackChangeItem | undefined {
  const key = thingKey(name);
  return edits.find(
    (edit) => edit.kind !== "add" && samePlace(edit.where, where) && editKey(edit) === key,
  );
}

/** Returns the things `edits` add at a place, in the order they were added. */
export function addedAt(edits: readonly PackChangeItem[], where: PackWhere): PackChangeItem[] {
  return edits.filter((edit) => edit.kind === "add" && samePlace(edit.where, where));
}

/** Returns `edits` with the thing `name` at a place taken out. */
export function takeOut(
  edits: readonly PackChangeItem[],
  where: PackWhere,
  name: string,
): PackChangeItem[] {
  return [...edits, { kind: "remove", where, thing: null, replaces: name, icon: null }];
}

/** Returns `edits` without what they do to the thing `name` at a place: taken out, swapped or added. */
export function undoEdit(
  edits: readonly PackChangeItem[],
  where: PackWhere,
  name: string,
): PackChangeItem[] {
  const key = thingKey(name);
  return edits.filter((edit) => !samePlace(edit.where, where) || editKey(edit) !== key);
}

/** Returns `edits` with the thing `name` taken out at a place swapped for `thing`. */
export function swapFor(
  edits: readonly PackChangeItem[],
  where: PackWhere,
  name: string,
  thing: PackContent,
): PackChangeItem[] {
  const swapped = editOf(edits, where, name);
  return edits.map((edit) =>
    edit === swapped ? { ...edit, kind: "replace", thing: thing.name, icon: thing.icon } : edit,
  );
}

/** Returns `edits` with `things` added at a place, those added there already left out. */
export function addThings(
  edits: readonly PackChangeItem[],
  where: PackWhere,
  things: readonly PackContent[],
): PackChangeItem[] {
  const there = new Set(addedAt(edits, where).map(editKey));
  const added: PackChangeItem[] = [];
  for (const thing of things) {
    const key = thingKey(thing.name);
    if (key === "" || there.has(key)) continue;
    there.add(key);
    added.push({ kind: "add", where, thing: thing.name, replaces: null, icon: thing.icon });
  }
  return [...edits, ...added];
}

/**
 * Tells whether the thing a change takes away is not brought at its place on a day whose things
 * are `items`: nothing to take away there.
 */
export function missingFrom(
  edit: PackChangeItem,
  items: readonly PackItem[],
  namer: SubjectNamer,
): boolean {
  if (edit.kind === "add") return false;
  const key = editKey(edit);
  return !presentAt(edit.where, items, namer).some((item) => thingKey(item.name) === key);
}
