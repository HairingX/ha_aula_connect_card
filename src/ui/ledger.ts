/**
 * The ledgers of the changes sent to Aula that are not settled: each is entered before it is sent,
 * one entry for each child, and stays while it is on its way, while it cannot be seen whether it
 * was done, and while that is read back. A ledger's rule tells whether a new change touches what
 * an entry touches - {@link conflicts} for Komme/gå's, {@link sameInAula} for every other change
 * in Aula; it is asked right before every send and by every window that offers one, so that
 * nothing is sent twice, nor beside a change not settled. A change in Aula is told from another
 * by what it sends, and clashes with another by what it changes there.
 *
 * @packageDocumentation
 */

import type { Paths } from "../config/family.ts";
import {
  mayHaveGone,
  type ChangeFailed,
  type ChangeMessage,
  type Checked,
  type CheckResult,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { addDays, daysBetween } from "../core/dates.ts";
import type { Day, Plan, PlanRepeat, PlanRequest, UnsettledChange } from "../core/types.ts";
import { seriesCovers } from "../model/presence.ts";
import type { Address } from "./address.ts";
import { sameKey } from "./same.ts";

/**
 * What a change touches of a child: one day, of the series `planId` where it is one of its days;
 * a series from `day` on, the series `planId` where it changes or deletes one; or a name who
 * collects.
 */
export type Touch =
  | { readonly kind: "day"; readonly day: Day; readonly planId: number | null }
  | {
      readonly kind: "series";
      readonly day: Day;
      readonly planId: number | null;
      readonly repeat: PlanRepeat;
      readonly to: Day | null;
    }
  | { readonly kind: "name"; readonly name: string };

/** What a change does, by its command. */
export type Action = "plan/save" | "plan/delete_repeat" | "pickup/add" | "pickup/delete";

/** What every change a ledger holds names: what it does, the entry it goes through, and the child. */
export interface Keyed {
  /** What it does, by its command. */
  readonly action: string;
  /** The entry it is sent through. */
  readonly entryId: string;
  /** The child; 0 for a change of the entry's guardian rather than of one child. */
  readonly childId: number;
  /** What it does in Aula, which tells it from another change; else told by what it sends. */
  readonly same?: string;
  /** The day it is for, where its command does not say it, as a sick report is for its own day. */
  readonly on?: Day;
  /** Aula Connect's id of it, where Aula Connect lists it as not settled. */
  readonly unsettledId?: string;
  /** The entry Aula Connect lists it through, where it does: the one it is read back through. */
  readonly listedThrough?: string;
  /** The children Aula Connect lists it for, with their names, where it lists it. */
  readonly listedFor?: readonly ListedChild[];
  /** The children it is a change of, where it is one of several children's at once. */
  readonly children?: readonly number[];
}

/** A child a listed change is for, with its name as it is shown. */
export interface ListedChild {
  /** The child's id. */
  readonly id: number;
  /** Its name; empty where the user is listed no such child. */
  readonly name: string;
}

/** A change of one child in Komme/gå, as its ledger tells it from another. */
export interface Change extends Keyed {
  /** What it does. */
  readonly action: Action;
  /** What it touches. */
  readonly touch: Touch;
}

/** What a change in Aula outside Komme/gå does, by its command. */
export type AulaAction =
  | "sick/report"
  | "sick/undo"
  | "message/reply"
  | "vacation/add"
  | "vacation/delete"
  | "vacation_request/answer"
  | "event/answer"
  | "meeting/book"
  | "meeting/move"
  | "meeting/decline"
  | "thread/reply"
  | "thread/read"
  | "thread/unread"
  | "post/seen"
  | "album/seen"
  | "notifications/clear";

/**
 * What a change in Aula changes, which another change clashes with: `key` names the thing, `part`
 * a part of it (none for the whole), and `from` and `to` the days of it, both included (none for
 * a thing with no days).
 */
export interface Clash {
  /** The thing changed. */
  readonly key: string;
  /** The part of it changed; the whole where undefined. */
  readonly part?: string;
  /** The first day of it changed. */
  readonly from?: Day;
  /** The last day of it changed. */
  readonly to?: Day;
}

/** What a page shows a change in Aula in: its window, where one has an address, on a page. */
export interface Opens {
  /** The page. */
  readonly page: keyof Paths;
  /** The window's address on it, where it has one. */
  readonly address?: Address;
  /** The rest of the page's address, such as the area of Aula it shows. */
  readonly query?: string;
}

/**
 * A change in Aula outside Komme/gå: the change as it is sent, which is what it is, what it
 * changes in Aula, which a different change clashes with, how it is said, and where it is shown.
 */
export interface AulaChange extends Keyed {
  /** What it does. */
  readonly action: AulaAction;
  /** The change as it is sent. */
  readonly message: ChangeMessage;
  /** What it does in Aula: the same change, whoever sends it, and however. */
  readonly same: string;
  /** What it changes in Aula. */
  readonly clash: readonly Clash[];
  /** Says it, as a heading would; a message's text only where `quote`, as it is by default. */
  readonly words: (ctx: ViewContext, quote?: boolean) => string;
  /** Where its window is opened. */
  readonly opens: Opens;
}

/** Tells whether two messages are the same: the same command, with the same arguments. */
export function sameMessage(a: ChangeMessage | undefined, b: ChangeMessage): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Tells whether two changes are the same change: they do the same in Aula. */
export function sameChange(a: AulaChange, b: AulaChange): boolean {
  return a.same === b.same;
}

/**
 * Returns what an entry does in Aula: what its change says of itself, else what was sent of it;
 * undefined for a change on its way that says nothing of itself.
 */
export function identity(
  entry: Keyed & { readonly sent: ChangeMessage | undefined },
): string | undefined {
  return entry.same ?? (entry.sent === undefined ? undefined : sameKey(entry.sent, entry.on));
}

function collide(a: Clash, b: Clash): boolean {
  if (a.key !== b.key) return false;
  if (a.part !== undefined && b.part !== undefined && a.part !== b.part) return false;
  if (a.from === undefined || a.to === undefined || b.from === undefined || b.to === undefined)
    return true;
  return a.from <= b.to && b.from <= a.to;
}

// The change `a` with what `b` does not tell: a field `b` lists as null, as Aula Connect lists a
// comment or a text it may not tell the login listing it.
function untold(a: ChangeMessage, b: ChangeMessage): ChangeMessage {
  return Object.fromEntries(
    Object.entries(a).map(([name, value]) => [name, b[name] === null ? null : value]),
  ) as ChangeMessage;
}

/**
 * Tells whether the changes `a` and `b` are the same change sent, `on` the day it is for where its
 * command does not say it: what one does not tell is not compared.
 */
export function sameSent(a: ChangeMessage, b: ChangeMessage, on?: Day): boolean {
  return sameKey(untold(a, b), on) === sameKey(untold(b, a), on);
}

/**
 * Tells whether two changes in Aula may not both be sent while one may have gone: the same
 * change, or two that change the same in Aula - the same thing, or a part of it, on days that
 * overlap.
 */
export function sameInAula(a: AulaChange, b: AulaChange): boolean {
  return sameChange(a, b) || a.clash.some((x) => b.clash.some((y) => collide(x, y)));
}

/** An entry on its way. */
export type Sending<C extends Keyed = Change> = C & {
  readonly hidden?: boolean;
  readonly status: "sending";
  readonly sent: undefined;
};

/**
 * What reading back a listed change through one login found of that login's children, `names`,
 * while Aula Connect still lists the change: a login with only some of its children reads back
 * only theirs, so only the list tells when the change is settled.
 */
export interface Partly {
  /** What was found. */
  readonly result: "done" | "not_done";
  /** The names of the children it was found for; none for a change of the login's own. */
  readonly names: readonly string[];
}

/**
 * An entry not confirmed, or read back now, with the change as it was sent, the error it failed
 * with last, whether the user hid it from the snackbar, and for one listed, what reading it back
 * from here found while it is listed still.
 */
export type Unsettled<C extends Keyed = Change> = C & {
  readonly hidden?: boolean;
  readonly status: "unknown" | "checking";
  readonly sent: ChangeMessage;
  readonly error: ChangeFailed;
  readonly partly?: readonly Partly[];
};

/** A change entered in a ledger: on its way, or not confirmed, or read back now. */
export type Pending<C extends Keyed = Change> = Sending<C> | Unsettled<C>;

/** An entry made of what Aula Connect lists, with the children it is listed for. */
export type Listed<C extends Keyed = Change> = Pending<C> & {
  readonly listedFor: readonly ListedChild[];
};

/** The error a change is refused with, unsent, as `by` touches what it touches. */
export class Blocked extends Error {
  /** The change not settled that holds it back. */
  readonly by: Pending<Keyed>;

  /** Makes the error. */
  constructor(by: Pending<Keyed>) {
    super("Held back by a change not settled");
    this.by = by;
  }
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

/** What a change touches of a child's days: a day, or a series. */
export type DayTouch = Exclude<Touch, { kind: "name" }>;

function covers(series: Extract<Touch, { kind: "series" }>, day: Day): boolean {
  return day >= series.day && seriesCovers(series.repeat, series.to, series.day, day);
}

/**
 * Tells whether two changes of the same child touch the same: a name and the same name through
 * the same entry; the same day; a series and a day it covers or another day of it; two series
 * that cover a day alike.
 */
export function conflicts(a: Change, b: Change): boolean {
  if (a.childId !== b.childId) return false;
  const [x, y] = [a.touch, b.touch];
  if (x.kind === "name" || y.kind === "name")
    return (
      x.kind === "name" && y.kind === "name" && a.entryId === b.entryId && sameName(x.name, y.name)
    );
  if (x.kind === "day" && y.kind === "day") return x.day === y.day;
  if (x.planId !== null && x.planId === y.planId) return true;
  if (x.kind === "series" && y.kind === "series") return shareDay(x, y);
  return reaches(x, y) || reaches(y, x);
}

// Every day of a series falls on its first day's weekday, a week or two apart: two series share a
// day where they share the later first day or the week after it.
function shareDay(
  a: Extract<Touch, { kind: "series" }>,
  b: Extract<Touch, { kind: "series" }>,
): boolean {
  const first = a.day > b.day ? a.day : b.day;
  return [first, addDays(first, 7)].some((day) => covers(a, day) && covers(b, day));
}

// Whether `a`, where it is a series, covers the first day of `b`.
function reaches(a: DayTouch, b: DayTouch): boolean {
  return a.kind === "series" && covers(a, b.day);
}

/**
 * Returns the first day from `today` on that a change of a child's days touches: its own day, or
 * the next day of its series, by the same steps as the series. Where every day of it is gone by,
 * a day before `today`.
 */
export function firstDay(touch: DayTouch, today: Day): Day {
  if (touch.day >= today || touch.kind === "day" || touch.repeat === "never") return touch.day;
  const step = touch.repeat === "weekly" ? 7 : 14;
  const next = addDays(touch.day, Math.ceil(daysBetween(touch.day, today) / step) * step);
  return touch.to !== null && next > touch.to ? touch.day : next;
}

/**
 * Tells whether every day a change touches is gone by `today`: a day before it, or a series with
 * no day from it on. A name is never gone by.
 */
export function pastBy(touch: Touch, today: Day): boolean {
  return touch.kind !== "name" && firstDay(touch, today) < today;
}

/** What a save of a day says of how it repeats: its day, the first of a series. */
export type Saved = Pick<PlanRequest, "date" | "repeat" | "repeat_to">;

/** A series as a delete of it names it: Aula's id of it, and how it repeats. */
export type SeriesOf = Pick<Plan, "repeat" | "repeat_to"> & { readonly id: number };

/** Returns what a save of a day touches, `plan` being the day's plan before it. */
export function planTouch(request: Saved, plan: Plan | null): DayTouch {
  const planId = plan?.id ?? null;
  return request.repeat === "never"
    ? { kind: "day", day: request.date, planId }
    : {
        kind: "series",
        day: request.date,
        planId,
        repeat: request.repeat,
        to: request.repeat_to,
      };
}

/** Returns what a delete of the series `plan` from `day` on touches. */
export function deleteTouch(plan: SeriesOf, day: Day): Touch {
  return { kind: "series", day, planId: plan.id, repeat: plan.repeat, to: plan.repeat_to };
}

/** Returns the save of a day of the child `childId` of an entry, `plan` the day's plan before it. */
export function saveChange(
  entryId: string,
  childId: number,
  request: Saved,
  plan: Plan | null,
): Change {
  return { action: "plan/save", entryId, childId, touch: planTouch(request, plan) };
}

/** Returns the delete of the series `plan` of the child `childId` of an entry, from `day` on. */
export function deleteChange(entryId: string, childId: number, plan: SeriesOf, day: Day): Change {
  return { action: "plan/delete_repeat", entryId, childId, touch: deleteTouch(plan, day) };
}

/** Returns the add of `name` as one who collects the child `childId` of an entry. */
export function nameChange(entryId: string, childId: number, name: string): Change {
  return { action: "pickup/add", entryId, childId, touch: { kind: "name", name } };
}

/** Returns the delete of `name` as one who collects the child `childId` of an entry. */
export function nameDeleteChange(entryId: string, childId: number, name: string): Change {
  return { action: "pickup/delete", entryId, childId, touch: { kind: "name", name } };
}

/** How long what reading a change back found is said where the change was listed, in milliseconds. */
export const FOUND_MS = 10_000;

/**
 * How Aula Connect lists a change not settled: its id, and the entries it is read back through -
 * the one that lists every child of it, which settles it, else every one listing it, each for its
 * own children.
 */
export interface Listing {
  /** Aula Connect's id of it. */
  readonly id: string;
  /** The entries it is read back through. */
  readonly through: readonly string[];
}

/**
 * A change read back, as it was held when its **Tjek igen** was tapped: the change sent, the
 * entries that held it, and how Aula Connect listed it then.
 */
export interface Checking<C extends Keyed = Change> {
  /** The change as it was sent. */
  readonly sent: ChangeMessage;
  /** The entries that held it. */
  readonly held: readonly Unsettled<C>[];
  /** How Aula Connect listed it, where it did. */
  readonly listing: Listing | undefined;
  /** The children each entry it is read back through lists of it; none where it names none. */
  readonly covers: ReadonlyMap<string, readonly number[]>;
}

// One listed change, merged from what every login lists of it: its children, the fields one tells
// that another does not, the entry it is held through, and the entries it is read back through,
// each with the children it lists of it.
interface Merged {
  readonly change: UnsettledChange;
  readonly through: string;
  readonly reads: ReadonlyMap<string, readonly number[]>;
}

// What reading back a listed change through one entry found, of the children it listed then.
interface Read {
  readonly result: Partly["result"];
  readonly children: readonly number[];
}

function named(args: Readonly<Record<string, unknown>>): number[] {
  const ids = [
    ...(Array.isArray(args.child_ids) ? (args.child_ids as unknown[]) : []),
    args.child_id,
  ];
  return ids.filter((id): id is number => typeof id === "number");
}

type Projection = readonly [string, UnsettledChange];

// Merges what every login lists of one change, `first` and the rest of `each`, by the entry it is
// listed through.
function merge(first: Projection, each: readonly Projection[]): Merged {
  const children = new Map(each.map(([entryId, listed]) => [entryId, named(listed.arguments)]));
  const all = [...new Set([...children.values()].flat())];
  const whole = each.find(([entryId]) => all.every((id) => children.get(entryId)?.includes(id)));
  const [through, base] = whole ?? first;
  const told = Object.fromEntries(
    each.flatMap(([, listed]) =>
      Object.entries(listed.arguments).filter(([, value]) => value !== null),
    ),
  );
  const args = { ...base.arguments };
  for (const name of Object.keys(args))
    if (args[name] === null && name in told) args[name] = told[name];
  if (Array.isArray(args.child_ids)) args.child_ids = all;
  return {
    change: { ...base, arguments: args },
    through,
    reads: whole ? new Map([[through, all]]) : children,
  };
}

/** What reading back a change not settled found, said for a while where it was listed. */
export interface Found<C extends Keyed = Change> {
  /** The change as it was held. */
  readonly entry: Unsettled<C>;
  /** What was found. */
  readonly result: CheckResult;
  /** Until when it is said, in milliseconds since the epoch. */
  readonly until: number;
}

/**
 * How a ledger holds what Aula Connect lists as not settled: the entries a listing makes, one for
 * each child, each made as the cards make the same change; and whether nothing can be changed of
 * an entry any more, as every day of it is gone by.
 */
export interface ListedRules<C extends Keyed> {
  /** Makes the entries of what is listed. */
  readonly entries: (listed: readonly UnsettledChange[]) => Listed<C>[];
  /** Tells whether every day an entry is for is gone by now. */
  readonly gone: (entry: Pending<C>) => boolean;
}

const NO_RULES: ListedRules<never> = { entries: () => [], gone: () => false };

/**
 * The changes of one connection that are not settled, told apart by the rule `clash`: those sent
 * from here, and those Aula Connect lists as not settled, whoever sent them and from where. A
 * change both are told of is held once, as it was sent from here. What is listed is taken as each
 * listing comes, and what this tab knows newer than it - that it reads one back now, hid one, or
 * found one settled - stands until the listing no longer has it. Reading a ledger changes nothing
 * of it: an entry whose every day is gone by is left out, and one sent from here is forgotten
 * only as the day passes.
 */
export class Ledger<C extends Keyed = Change> {
  readonly #entries = new Map<number, Pending<C>>();
  readonly #listings = new Map<string, readonly UnsettledChange[]>();
  readonly #hiddenListed = new Set<string>();
  readonly #checkingListed = new Set<string>();
  // What reading back a listed change through each entry found, while Aula Connect lists it.
  readonly #partlyListed = new Map<string, Map<string, Read>>();
  // Aula Connect settles a listing for good once it is read back; until its list tells so, the
  // listing is not held again.
  readonly #settledListed = new Set<string>();
  readonly #changed: () => void;
  readonly #clash: (a: C, b: C) => boolean;
  readonly #rules: ListedRules<C>;
  #found: Found<C>[] = [];
  #next = 0;

  /**
   * Makes a ledger that calls `changed` at every change, two changes touching the same by `clash`,
   * holding what Aula Connect lists by `rules`; without them, it holds only what is sent from here.
   */
  constructor(changed: () => void, clash: (a: C, b: C) => boolean, rules?: ListedRules<C>) {
    this.#changed = changed;
    this.#clash = clash;
    this.#rules = rules ?? NO_RULES;
  }

  #asked: { readonly entry: Pending<C>; readonly still: () => boolean } | undefined;

  /**
   * Asks the window `entry` is shown in to be opened next with it filled in, while `still` tells
   * that the page is where it was asked to be.
   */
  ask(entry: Pending<C>, still: () => boolean = () => true): void {
    this.#asked = { entry, still };
  }

  /**
   * Returns the entry asked to be filled in where `test` takes it, which forgets it. One settled
   * since, or asked for a page left since, is forgotten, and fills in nothing.
   */
  take(test: (entry: Pending<C>) => boolean): Pending<C> | undefined {
    const asked = this.#asked;
    if (asked === undefined) return undefined;
    const key = identity(asked.entry);
    if (!asked.still() || !this.entries().some((entry) => identity(entry) === key)) {
      this.#asked = undefined;
      return undefined;
    }
    if (!test(asked.entry)) return undefined;
    this.#asked = undefined;
    return asked.entry;
  }

  /**
   * Takes what Aula Connect lists as not settled through the entry `entryId`, in place of what it
   * listed before; nothing with `listed` undefined, as where it lists nothing. What reading back a
   * change it lists no more found is said for a while from then on.
   */
  listing(entryId: string, listed: readonly UnsettledChange[] | undefined): void {
    const before = JSON.stringify(this.#listings.get(entryId) ?? []);
    const read = this.#partlyListed.size > 0 ? this.#listed() : [];
    if (listed === undefined || listed.length === 0) this.#listings.delete(entryId);
    else this.#listings.set(entryId, listed);
    // What this tab knows of a listing lasts as long as some entry lists it.
    const ids = new Set([...this.#listings.values()].flat().map((each) => each.id));
    for (const entry of read)
      if (entry.status !== "sending" && entry.partly && !ids.has(String(entry.unsettledId)))
        this.#say(
          entry,
          entry.partly.some((part) => part.result === "not_done") ? "not_done" : "done",
        );
    for (const known of [
      this.#hiddenListed,
      this.#checkingListed,
      this.#settledListed,
      this.#partlyListed,
    ])
      for (const id of [...known.keys()]) if (!ids.has(id)) known.delete(id);
    if (JSON.stringify(listed ?? []) !== before) this.#changed();
  }

  // Every change listed, once, merged from what each entry lists of it, the first listed first.
  #merged(): Merged[] {
    const byId = new Map<string, [Projection, ...Projection[]]>();
    for (const [entryId, listed] of this.#listings)
      for (const each of listed) {
        if (this.#settledListed.has(each.id)) continue;
        const known = byId.get(each.id);
        if (known) known.push([entryId, each]);
        else byId.set(each.id, [[entryId, each]]);
      }
    return [...byId.values()].map((each) => merge(each[0], each));
  }

  // The entries listed, with what this tab knows newer than the listing: one it saw settled is
  // left out, one it reads back now is so until the answer comes, and one it read back says what
  // each entry it was read through found of its own children until the listing drops it.
  #listed(): Pending<C>[] {
    return this.#merged().flatMap((merged) =>
      this.#rules.entries([merged.change]).map((entry): Pending<C> => {
        const id = merged.change.id;
        const held = {
          ...entry,
          listedThrough: merged.through,
          ...(this.#hiddenListed.has(id) ? { hidden: true } : {}),
        };
        if (held.status !== "unknown") return held;
        if (this.#checkingListed.has(id)) return { ...held, status: "checking" };
        const found = this.#partlyListed.get(id);
        const partly = found && this.#parts(held, found);
        return partly && partly.length > 0 ? { ...held, partly } : held;
      }),
    );
  }

  // What each read back `found` found of the children of `entry` it read.
  #parts(entry: Listed<C>, found: ReadonlyMap<string, Read>): Partly[] {
    const listed = entry.listedFor;
    const mine = entry.childId !== 0 ? [entry.childId] : listed.map((child) => child.id);
    return [...found.values()].flatMap(({ result, children }) => {
      const read = children.length === 0 ? mine : mine.filter((id) => children.includes(id));
      if (mine.length > 0 && read.length === 0) return [];
      const names = listed
        .filter((child) => read.includes(child.id) && child.name !== "")
        .map((child) => child.name);
      return [{ result, names }];
    });
  }

  // Every entry, those Aula Connect lists through several entries as often as they are listed,
  // and those whose every day is gone by.
  #all(): Pending<C>[] {
    return [...this.#entries.values(), ...this.#listed()];
  }

  /**
   * Returns every entry, each change once, the first entered first and those listed after; none
   * whose every day is gone by.
   */
  entries(): Pending<C>[] {
    // A change of several children is one entry for each child.
    const of = (entry: Pending<C>, key: string | undefined): string =>
      `${String(entry.childId)}|${String(key)}`;
    const local = [...this.#entries.values()];
    const seen = new Set(local.map((entry) => of(entry, identity(entry))));
    // What a listing does not tell, such as a text, does not tell a change sent from here apart.
    const sentHere = (entry: Pending<C>): boolean =>
      entry.sent !== undefined &&
      local.some(
        (own) =>
          own.childId === entry.childId &&
          own.sent !== undefined &&
          sameSent(own.sent, entry.sent, entry.on),
      );
    const listed: Pending<C>[] = [];
    for (const entry of this.#listed()) {
      const keys = [of(entry, identity(entry)), of(entry, entry.unsettledId)];
      if (keys.some((key) => seen.has(key)) || sentHere(entry)) continue;
      for (const key of keys) seen.add(key);
      listed.push(entry);
    }
    return [...local, ...listed].filter((entry) => !this.#rules.gone(entry));
  }

  /** Returns the entry not settled that `change` touches what it touches, where there is one. */
  blocking(change: C): Pending<C> | undefined {
    return this.entries().find((entry) => this.#clash(entry, change));
  }

  /**
   * Enters `changes` on their way, and returns their ids.
   *
   * @throws Blocked where one of them touches what an entry not settled touches; none is entered.
   */
  begin(changes: readonly C[]): number[] {
    for (const change of changes) {
      const by = this.blocking(change);
      if (by) throw new Blocked(by);
    }
    const ids = changes.map((change) => {
      this.#next += 1;
      this.#entries.set(this.#next, { ...change, status: "sending", sent: undefined });
      return this.#next;
    });
    this.#changed();
    return ids;
  }

  /**
   * Settles entries: gone with `undefined`, or not confirmed with the error that says it may have
   * gone, which holds the change as it was sent.
   */
  settle(ids: readonly number[], unsure: ChangeFailed | undefined): void {
    for (const id of ids) {
      const entry = this.#entries.get(id);
      if (!entry) continue;
      if (unsure)
        this.#entries.set(id, {
          ...entry,
          status: "unknown",
          sent: unsure.sent,
          error: unsure,
          hidden: false,
        });
      else this.#entries.delete(id);
    }
    this.#changed();
  }

  // Tells, of the change `sent`, which entries hold it: those sent as it, and every entry that
  // does the same in Aula as one of them.
  #holds(sent: ChangeMessage): (entry: Pending<C>) => entry is Unsettled<C> {
    const message = JSON.stringify(sent);
    const literal = (entry: Pending<C>): boolean =>
      entry.status !== "sending" && JSON.stringify(entry.sent) === message;
    const keys = new Set(
      this.#all()
        .filter(literal)
        .map((entry) => identity(entry)),
    );
    return (entry): entry is Unsettled<C> =>
      entry.status !== "sending" &&
      (literal(entry) || keys.has(identity(entry)) || sameSent(entry.sent, sent, entry.on));
  }

  /** Returns the entries not confirmed of the change `sent`. */
  of(sent: ChangeMessage): Unsettled<C>[] {
    return this.unsettled().filter(this.#holds(sent));
  }

  /**
   * Returns Aula Connect's id of the change `sent`, and the entry it lists it through, where it
   * lists the change as not settled.
   */
  listedId(sent: ChangeMessage): Listing | undefined {
    const merged = this.#mergedOf(sent);
    return merged && { id: merged.change.id, through: [...merged.reads.keys()] };
  }

  // The listed change that holds the change `sent`, where one does.
  #mergedOf(sent: ChangeMessage): Merged | undefined {
    const holds = this.#holds(sent);
    return this.#merged().find((each) => this.#rules.entries([each.change]).some(holds));
  }

  /** Returns the entries not confirmed, or read back now, the first entered first. */
  unsettled(): Unsettled<C>[] {
    return this.entries().filter((entry): entry is Unsettled<C> => entry.status !== "sending");
  }

  // Gives every entry sent from here of the change `sent` what `change` makes of it, and every
  // listing of it what `listed` does with its id; tells whether there was any.
  #each(
    sent: ChangeMessage,
    change: (entry: Unsettled<C>) => Pending<C> | undefined,
    listed: (id: string) => void,
  ): boolean {
    const holds = this.#holds(sent);
    let any = false;
    for (const [id, entry] of [...this.#entries])
      if (holds(entry)) {
        any = true;
        const next = change(entry);
        if (next) this.#entries.set(id, next);
        else this.#entries.delete(id);
      }
    for (const entry of this.#listed())
      if (holds(entry)) {
        any = true;
        listed(String(entry.unsettledId));
      }
    return any;
  }

  /** Hides the entries of the change `sent` from the snackbar. */
  hide(sent: ChangeMessage): void {
    this.#each(
      sent,
      (entry) => ({ ...entry, hidden: true }),
      (id) => this.#hiddenListed.add(id),
    );
    this.#changed();
  }

  /**
   * Marks the entries of the change `sent` read back now, until it is answered, and returns what
   * is read back: the change as it is held now.
   */
  checking(sent: ChangeMessage): Checking<C> {
    const held = this.unsettled().filter(this.#holds(sent));
    const merged = this.#mergedOf(sent);
    const listing = this.listedId(sent);
    this.#each(
      sent,
      (entry) => ({ ...entry, status: "checking" }),
      (id) => this.#checkingListed.add(id),
    );
    this.#changed();
    return { sent, held, listing, covers: merged?.reads ?? new Map() };
  }

  /**
   * Settles the entries of the change `check` read back by what reading it back `found`: still not
   * confirmed where it found nothing to tell by. Found done or not done, those sent from here are
   * forgotten; one listed is held until Aula Connect lists it no more, saying meanwhile what each
   * entry it was read through found of its own children, and once it goes, for a while; one the
   * list dropped while it was read back is said for a while now.
   */
  checked(check: Checking<C>, found: Checked): void {
    const { sent, listing } = check;
    if (listing) {
      const known = this.#partlyListed.get(listing.id) ?? new Map<string, Read>();
      const reads = new Map(found.reads.map((read) => [read.through, read.result]));
      for (const [through, children] of check.covers) {
        const result = reads.get(through);
        if (result === "done" || result === "not_done") known.set(through, { result, children });
      }
      const listed = [...this.#listings.values()].some((each) =>
        each.some((change) => change.id === listing.id),
      );
      if (known.size > 0 && listed) this.#partlyListed.set(listing.id, known);
      this.#checkingListed.delete(listing.id);
    }
    const unknown = found.result === "unknown";
    this.#each(
      sent,
      (entry) =>
        unknown
          ? { ...entry, status: "unknown", error: entry.error.withCode("unknown") }
          : undefined,
      (id) => this.#checkingListed.delete(id),
    );
    const [first] = check.held;
    const listedNow =
      listing !== undefined && this.#listed().some((entry) => entry.unsettledId === listing.id);
    if (!unknown && listing !== undefined && !listedNow && first !== undefined)
      this.#say(first, found.result);
    else this.#changed();
  }

  /** Forgets the entries of the change `sent`, as it is settled: read back, or seen done. */
  settled(sent: ChangeMessage): void {
    const settle = (id: string): void => {
      this.#checkingListed.delete(id);
      this.#settledListed.add(id);
    };
    // Plans that come again settle nothing more, and tell of no change.
    if (this.#each(sent, () => undefined, settle)) this.#changed();
  }

  /**
   * Forgets the entries sent from here whose every day is gone by, as nothing can be changed of
   * them now; what Aula Connect lists stays until it lists it no more, left out meanwhile.
   */
  passDay(): void {
    let any = false;
    for (const [id, entry] of [...this.#entries])
      if (this.#rules.gone(entry)) {
        any = true;
        this.#entries.delete(id);
      }
    if (any) this.#changed();
  }

  /** Says, for a while, what reading back the change `entry` holds found. */
  found(entry: Unsettled<C>, result: CheckResult): void {
    this.#say(entry, result);
  }

  #say(entry: Unsettled<C>, result: CheckResult): void {
    const key = identity(entry);
    const now = Date.now();
    this.#found = [
      ...this.#found.filter((each) => identity(each.entry) !== key && each.until > now),
      { entry, result, until: now + FOUND_MS },
    ];
    setTimeout(this.#changed, FOUND_MS);
    this.#changed();
  }

  /** Returns what reading back changes found that is still said, the first found first. */
  said(): Found<C>[] {
    const now = Date.now();
    return this.#found.filter((each) => each.until > now);
  }
}

/**
 * Sends a change once through the ledger: enters `changes`, runs `send`, and settles them by how
 * it went: gone where it was done or surely not, kept not confirmed where it may have gone.
 *
 * @throws Blocked, unsent, where one of `changes` touches what an entry not settled touches; else
 * what `send` throws.
 */
export async function sendOnce<T, C extends Keyed>(
  ledger: Ledger<C>,
  changes: readonly C[],
  send: () => Promise<T>,
): Promise<T> {
  const ids = ledger.begin(changes);
  try {
    const answer = await send();
    ledger.settle(ids, undefined);
    return answer;
  } catch (error: unknown) {
    // Refused as the same change is not settled, it is held as that change is.
    ledger.settle(ids, mayHaveGone(error) ? error : undefined);
    throw error;
  }
}
