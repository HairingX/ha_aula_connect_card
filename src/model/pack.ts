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
  PackChangeKind,
  PackChangeRequest,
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

/** How long a change lasts: the day shown alone, until further notice, or to a date. */
export type PackUntil = "day" | "open" | "date";

/** What the window that makes a change has been told. */
export interface PackDraft {
  /** Where it changes. */
  where: PackWhere;
  /** What it does. */
  kind: PackChangeKind;
  /** The thing it takes away, as chosen. */
  replaces: string;
  /** The thing it brings, as chosen or typed. */
  thing: string;
  /** How long it lasts. */
  until: PackUntil;
  /** The last day it lasts, where it lasts to a date; empty until one is given. */
  date: string;
  /** The icon chosen for the thing it brings, null where taken away; left out until one is chosen. */
  icon?: string | null | undefined;
}

/**
 * Returns the icon a draft brings its thing with: the one chosen, else the one the thing was
 * brought with before (`used`), else one guessed by its name; none for a thing of the
 * standard (`things`), which has its own, or for a removal.
 */
export function chosenIcon(
  draft: PackDraft,
  things: readonly PackContent[],
  used: readonly PackContent[],
): string | null {
  const key = thingKey(draft.thing);
  if (draft.kind === "remove" || key === "" || things.some((thing) => thingKey(thing.name) === key))
    return null;
  if (draft.icon !== undefined) return draft.icon;
  const before = used.find((thing) => thingKey(thing.name) === key);
  return before === undefined ? guessIcon(key) : before.icon;
}

/**
 * Returns the change a draft asks for from the day `from`; undefined while it lacks a thing,
 * puts a thing in its own place, or ends before it starts.
 */
export function packRequest(
  draft: PackDraft,
  from: Day,
  icon: string | null = null,
): PackChangeRequest | undefined {
  const thing = draft.thing.trim();
  const replaces = draft.replaces.trim();
  const to = draft.until === "day" ? from : draft.until === "open" ? null : draft.date;
  if (to !== null && (to === "" || to < from)) return undefined;
  if (draft.kind !== "remove" && thing === "") return undefined;
  if (draft.kind !== "add" && replaces === "") return undefined;
  if (draft.kind === "replace" && thingKey(thing) === thingKey(replaces)) return undefined;
  return {
    from,
    to,
    kind: draft.kind,
    where: draft.where,
    thing: draft.kind === "remove" ? null : thing,
    replaces: draft.kind === "add" ? null : replaces,
    icon: draft.kind === "remove" ? null : icon,
  };
}
