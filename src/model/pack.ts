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
import { builtInKey, type SubjectLabel, type SubjectNamer } from "./subjects.ts";
import { guessIcon, thingKey } from "./things.ts";

/** The things to bring for one of the day's subjects, or for the day itself. */
export interface PackRow {
  /** The subject, as the timetable names it; undefined for the day itself. */
  readonly subject: SubjectLabel | undefined;
  /** The things, in Aula Connect's order. */
  readonly items: readonly PackItem[];
}

/**
 * Returns the key a subject's things are matched by: its built-in subject's, never a name the
 * configuration gives it; empty for the day itself.
 */
export function packKey(subject: SubjectLabel | undefined): string {
  return subject === undefined ? "" : builtInKey(subject.raw);
}

/** Returns a day's things in rows, one for each subject in turn, in the order they come. */
export function packRows(items: readonly PackItem[], namer: SubjectNamer): PackRow[] {
  const rows: { subject: SubjectLabel | undefined; items: PackItem[] }[] = [];
  for (const item of items) {
    const subject = item.subject === null ? undefined : namer(item.subject);
    const last = rows.at(-1);
    if (last !== undefined && packKey(last.subject) === packKey(subject)) last.items.push(item);
    else rows.push({ subject, items: [item] });
  }
  return rows;
}

/** Returns the subjects of a day's lessons, each once, in the timetable's order. */
export function heldSubjects(lessons: readonly Lesson[], namer: SubjectNamer): SubjectLabel[] {
  const subjects = new Map<string, SubjectLabel>();
  for (const lesson of lessons) {
    const subject = namer(lesson.title);
    const key = builtInKey(subject.raw);
    if (!subjects.has(key)) subjects.set(key, subject);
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

/** Returns what is brought now for a subject, or every thing of the day; at a thing, nothing. */
export function presentAt(where: PackWhere, items: readonly PackItem[]): PackContent[] {
  if (where.kind === "thing") return [];
  const subject = where.kind === "subject" ? builtInKey(where.name ?? "") : undefined;
  return items
    .filter(
      (item) =>
        subject === undefined || (item.subject !== null && builtInKey(item.subject) === subject),
    )
    .map((item) => ({ name: item.name, icon: item.icon }));
}

/** How long the changes of a save last: the day shown alone, always, or to a date. */
export type PackUntil = "day" | "always" | "date";

/** What a save keeps: changes of the days from `from` to `to`, both included, or of the standard. */
export type PackPeriod =
  { readonly always: false; readonly from: Day; readonly to: Day } | { readonly always: true };

/**
 * Returns what changes made from `from` are saved as: changes of `from` itself, changes of the
 * family's standard, always, or changes to the date given; undefined while the date is missing or
 * before `from`.
 */
export function packPeriod(until: PackUntil, date: string, from: Day): PackPeriod | undefined {
  if (until === "always") return { always: true };
  if (until === "day") return { always: false, from, to: from };
  return date === "" || date < from ? undefined : { always: false, from, to: date };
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
