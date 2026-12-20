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
  PackThing,
  PackWhere,
} from "../core/types.ts";
import type { SubjectLabel, SubjectNamer } from "./subjects.ts";
import { guessIcon, typedKey } from "./things.ts";

/** The things to bring for one of the day's subjects, or for the day itself. */
export interface PackRow {
  /** The subject, as the timetable names it; undefined for the day itself. */
  readonly subject: SubjectLabel | undefined;
  /** The things, in Aula Connect's order. */
  readonly items: readonly PackItem[];
}

/** Returns the key Aula Connect gives a subject's things; empty for the day itself. */
export function packKey(subject: SubjectLabel | undefined): string {
  return subject === undefined ? "" : subject.key;
}

/** Returns a day's things in rows, one for each subject in turn, in the order they come. */
export function packRows(items: readonly PackItem[], namer: SubjectNamer): PackRow[] {
  const rows: { subject: SubjectLabel | undefined; items: PackItem[] }[] = [];
  for (const item of items) {
    const subject = item.subject === null ? undefined : namer(item.subject, item.subject_key);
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
    const subject = namer(lesson.title, lesson.subject_key, lesson.support);
    if (!subjects.has(subject.key)) subjects.set(subject.key, subject);
  }
  return [...subjects.values()];
}

/**
 * Tells whether a change applies to the child on a day from `first` to `last`, both included, by
 * its first day and the last Aula Connect tells it applies.
 */
export function covers(change: PackChange, first: Day, last: Day): boolean {
  return change.from <= last && (change.until === null || first <= change.until);
}

/** Returns the changes Aula Connect tells touched a thing of the day: brought it, or changed what it holds. */
export function touching(changes: readonly PackChange[], item: PackItem): PackChange[] {
  return changes.filter((change) => item.change_ids.includes(change.id));
}

/**
 * Returns what is brought now for the subject of `subjectKey`, or every thing of the day where it
 * is undefined.
 */
export function presentAt(items: readonly PackItem[], subjectKey?: string): PackItem[] {
  return items.filter((item) => subjectKey === undefined || item.subject_key === subjectKey);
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
 * Returns the icon a thing is brought with: none where Aula Connect tells a change bringing it
 * carries none, as a thing of the standard has its own; else the one `chosen`, else the one it was
 * brought with before (`used`), else one guessed by its name.
 */
export function thingIcon(
  name: string,
  chosen: string | null | undefined,
  things: readonly PackThing[],
  used: readonly PackThing[],
): string | null {
  const key = typedKey(name);
  const known = [...things, ...used].find((thing) => thing.key === key);
  if (key === "" || known?.icon_settable === false) return null;
  if (chosen !== undefined) return chosen;
  return known === undefined ? guessIcon(key) : known.icon;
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

/**
 * Returns the key of the thing a change made in the window is about: the thing it adds, else the
 * thing it takes away.
 */
export function editKey(edit: PackChangeItem): string {
  return typedKey(edit.kind === "add" ? editBrings(edit) : editTakes(edit));
}

/** Returns the change among `edits` that takes away, or swaps, the thing `name` at a place. */
export function editOf(
  edits: readonly PackChangeItem[],
  where: PackWhere,
  name: string,
): PackChangeItem | undefined {
  const key = typedKey(name);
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
  const key = typedKey(name);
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
    const key = typedKey(thing.name);
    if (key === "" || there.has(key)) continue;
    there.add(key);
    added.push({ kind: "add", where, thing: thing.name, replaces: null, icon: thing.icon });
  }
  return [...edits, ...added];
}
