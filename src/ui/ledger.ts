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
import { ChangeFailed, type ChangeMessage, type CheckResult } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { addDays, daysBetween } from "../core/dates.ts";
import type { Day, Plan, PlanRepeat, PlanRequest } from "../core/types.ts";
import { seriesCovers } from "../model/presence.ts";
import type { Address } from "./address.ts";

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
  /** The change as it is sent: the same change has the same command and the same arguments. */
  readonly message: ChangeMessage;
  /** The day it is for, where its command does not say it, as a sick report is for its own day. */
  readonly on?: Day;
  /** What it changes in Aula. */
  readonly clash: readonly Clash[];
  /** Says it, as a heading would. */
  readonly words: (ctx: ViewContext) => string;
  /** Where its window is opened. */
  readonly opens: Opens;
}

/** Tells whether two messages are the same: the same command, with the same arguments. */
export function sameMessage(a: ChangeMessage | undefined, b: ChangeMessage): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Tells whether two changes are the same change: the same message, for the same day. */
export function sameChange(a: AulaChange, b: AulaChange): boolean {
  return sameMessage(a.message, b.message) && a.on === b.on;
}

function collide(a: Clash, b: Clash): boolean {
  if (a.key !== b.key) return false;
  if (a.part !== undefined && b.part !== undefined && a.part !== b.part) return false;
  if (a.from === undefined || a.to === undefined || b.from === undefined || b.to === undefined)
    return true;
  return a.from <= b.to && b.from <= a.to;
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
 * An entry not confirmed, or read back now, with the change as it was sent, the error it failed
 * with last, and whether the user hid it from the snackbar.
 */
export type Unsettled<C extends Keyed = Change> = C & {
  readonly hidden?: boolean;
  readonly status: "unknown" | "checking";
  readonly sent: ChangeMessage;
  readonly error: ChangeFailed;
};

/** A change entered in a ledger: on its way, or not confirmed, or read back now. */
export type Pending<C extends Keyed = Change> = Sending<C> | Unsettled<C>;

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

/** Returns what a save of a day touches, `plan` being the day's plan before it. */
export function planTouch(request: PlanRequest, plan: Plan | null): DayTouch {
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
export function deleteTouch(plan: Plan & { readonly id: number }, day: Day): Touch {
  return { kind: "series", day, planId: plan.id, repeat: plan.repeat, to: plan.repeat_to };
}

/** Returns the add of `name` as one who collects the child `childId` of an entry. */
export function nameChange(entryId: string, childId: number, name: string): Change {
  return { action: "pickup/add", entryId, childId, touch: { kind: "name", name } };
}

/** The changes of one connection that are not settled, told apart by the rule `clash`. */
export class Ledger<C extends Keyed = Change> {
  readonly #entries = new Map<number, Pending<C>>();
  readonly #changed: () => void;
  readonly #clash: (a: C, b: C) => boolean;
  #next = 0;

  /** Makes a ledger that calls `changed` at every change, two changes touching the same by `clash`. */
  constructor(changed: () => void, clash: (a: C, b: C) => boolean) {
    this.#changed = changed;
    this.#clash = clash;
  }

  #asked: Pending<C> | undefined;

  /** Asks the window `entry` is shown in to be opened next with it filled in. */
  ask(entry: Pending<C>): void {
    this.#asked = entry;
  }

  /** Returns the entry asked to be filled in where `test` takes it, which forgets it. */
  take(test: (entry: Pending<C>) => boolean): Pending<C> | undefined {
    const asked = this.#asked;
    if (asked === undefined || !test(asked)) return undefined;
    this.#asked = undefined;
    return asked;
  }

  /** Returns every entry, the first entered first. */
  entries(): Pending<C>[] {
    return [...this.#entries.values()];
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

  /** Returns the entries not confirmed of the change `sent`. */
  of(sent: ChangeMessage): Unsettled<C>[] {
    const message = JSON.stringify(sent);
    return this.unsettled().filter((entry) => JSON.stringify(entry.sent) === message);
  }

  /** Returns the entries not confirmed, or read back now, the first entered first. */
  unsettled(): Unsettled<C>[] {
    return this.entries().filter((entry): entry is Unsettled<C> => entry.status !== "sending");
  }

  /** Hides the entries of the change `sent` from the snackbar. */
  hide(sent: ChangeMessage): void {
    for (const [id, entry] of this.#sentAs(sent)) this.#entries.set(id, { ...entry, hidden: true });
    this.#changed();
  }

  /** Marks the entries of the change `sent` read back now. */
  checking(sent: ChangeMessage): void {
    for (const [id, entry] of this.#sentAs(sent))
      this.#entries.set(id, { ...entry, status: "checking" });
    this.#changed();
  }

  /**
   * Settles the entries of the change `sent` by what reading it back found: still not confirmed,
   * now that it cannot be told, where it found nothing to tell by.
   */
  checked(sent: ChangeMessage, result: CheckResult): void {
    if (result !== "unknown") {
      this.settled(sent);
      return;
    }
    for (const [id, entry] of this.#sentAs(sent))
      this.#entries.set(id, {
        ...entry,
        status: "unknown",
        error: entry.error.withCode("unknown"),
      });
    this.#changed();
  }

  /** Forgets the entries of the change `sent`, as it is settled: read back, or seen done. */
  settled(sent: ChangeMessage): void {
    const gone = this.#sentAs(sent);
    for (const [id] of gone) this.#entries.delete(id);
    // Plans that come again settle nothing more, and tell of no change.
    if (gone.length > 0) this.#changed();
  }

  /** Forgets the entries `gone` tells of, as nothing can be changed of them now. */
  forget(gone: (entry: Pending<C>) => boolean): void {
    for (const [id, entry] of this.#entries) if (gone(entry)) this.#entries.delete(id);
  }

  // The entries not confirmed of the change `sent`, with their ids.
  #sentAs(sent: ChangeMessage): [number, Unsettled<C>][] {
    const message = JSON.stringify(sent);
    return [...this.#entries].filter(
      (pair): pair is [number, Unsettled<C>] =>
        pair[1].status !== "sending" && JSON.stringify(pair[1].sent) === message,
    );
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
    // Where no answer came, or the connection went after it was sent, it may have been done.
    const unsure =
      error instanceof ChangeFailed && (error.code === "unknown" || error.lost) ? error : undefined;
    ledger.settle(ids, unsure);
    throw error;
  }
}
