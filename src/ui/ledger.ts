/**
 * Komme/gå's ledger of the changes it sent that are not settled: each is entered before it is
 * sent, one entry for each child, and stays while it is on its way, while it cannot be seen
 * whether it was done, and while that is read back. One rule, {@link conflicts}, tells whether a
 * new change touches what an entry touches; it is asked right before every send and by every
 * window that offers one, so that nothing is sent twice, nor beside a change not settled.
 *
 * @packageDocumentation
 */

import { ChangeFailed, type ChangeMessage, type CheckResult } from "../core/api.ts";
import { addDays, daysBetween } from "../core/dates.ts";
import type { Day, Plan, PlanRepeat, PlanRequest } from "../core/types.ts";
import { seriesCovers } from "../model/presence.ts";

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

/** A change of one child, as the ledger tells it from another. */
export interface Change {
  /** What it does. */
  readonly action: Action;
  /** The entry it is sent through. */
  readonly entryId: string;
  /** The child. */
  readonly childId: number;
  /** What it touches. */
  readonly touch: Touch;
}

/**
 * A change entered in the ledger: on its way; or not confirmed, or read back now, with the change
 * as it was sent and whether the user hid it from the snackbar.
 */
export type Pending = Change & { readonly hidden?: boolean } & (
    | { readonly status: "sending"; readonly sent: undefined }
    | { readonly status: "unknown" | "checking"; readonly sent: ChangeMessage }
  );

/** An entry not confirmed, or read back now. */
export type Unsettled = Exclude<Pending, { status: "sending" }>;

/** The error a change is refused with, unsent, as `by` touches what it touches. */
export class Blocked extends Error {
  /** The change not settled that holds it back. */
  readonly by: Pending;

  /** Makes the error. */
  constructor(by: Pending) {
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

/** The changes of one connection that are not settled. */
export class Ledger {
  readonly #entries = new Map<number, Pending>();
  readonly #changed: () => void;
  #next = 0;

  /** Makes a ledger that calls `changed` at every change. */
  constructor(changed: () => void) {
    this.#changed = changed;
  }

  /** Returns every entry, the first entered first. */
  entries(): Pending[] {
    return [...this.#entries.values()];
  }

  /** Returns the entry not settled that `change` touches what it touches, where there is one. */
  blocking(change: Change): Pending | undefined {
    return this.entries().find((entry) => conflicts(entry, change));
  }

  /**
   * Enters `changes` on their way, and returns their ids.
   *
   * @throws Blocked where one of them touches what an entry not settled touches; none is entered.
   */
  begin(changes: readonly Change[]): number[] {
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

  /** Settles entries: gone with `undefined`, or not confirmed with the change as it was sent. */
  settle(ids: readonly number[], unsure: ChangeMessage | undefined): void {
    for (const id of ids) {
      const entry = this.#entries.get(id);
      if (!entry) continue;
      if (unsure)
        this.#entries.set(id, { ...entry, status: "unknown", sent: unsure, hidden: false });
      else this.#entries.delete(id);
    }
    this.#changed();
  }

  /** Returns the entries not confirmed of the change `sent`. */
  of(sent: ChangeMessage): Unsettled[] {
    const message = JSON.stringify(sent);
    return this.unsettled().filter((entry) => JSON.stringify(entry.sent) === message);
  }

  /** Returns the entries not confirmed, or read back now, the first entered first. */
  unsettled(): Unsettled[] {
    return this.entries().filter((entry): entry is Unsettled => entry.status !== "sending");
  }

  /** Hides the entries of the change `sent` from the snackbar. */
  hide(sent: ChangeMessage): void {
    const message = JSON.stringify(sent);
    for (const [id, entry] of this.#entries)
      if (entry.status !== "sending" && JSON.stringify(entry.sent) === message)
        this.#entries.set(id, { ...entry, hidden: true });
    this.#changed();
  }

  /** Marks the entries of the change `sent` read back now. */
  checking(sent: ChangeMessage): void {
    this.#mark(sent, "checking");
  }

  /** Settles the entries of the change `sent` by what reading it back found. */
  checked(sent: ChangeMessage, result: CheckResult): void {
    if (result === "unknown") this.#mark(sent, "unknown");
    else this.settled(sent);
  }

  /**
   * Forgets the entries of the change `sent`, those `of` takes where given, as what they held is
   * settled: read back, or seen done another way.
   */
  settled(sent: ChangeMessage, of: (entry: Pending) => boolean = () => true): void {
    const message = JSON.stringify(sent);
    const gone = [...this.#entries].filter(
      ([, entry]) => JSON.stringify(entry.sent) === message && of(entry),
    );
    for (const [id] of gone) this.#entries.delete(id);
    // Plans that come again settle nothing more, and must not be told of a change.
    if (gone.length > 0) this.#changed();
  }

  /** Forgets the entries every day of which is gone by `today`: nothing can be changed of it now. */
  forgetPast(today: Day): void {
    for (const [id, entry] of this.#entries)
      if (pastBy(entry.touch, today)) this.#entries.delete(id);
  }

  #mark(sent: ChangeMessage, status: "unknown" | "checking"): void {
    const message = JSON.stringify(sent);
    for (const [id, entry] of this.#entries)
      if (JSON.stringify(entry.sent) === message) this.#entries.set(id, { ...entry, status, sent });
    this.#changed();
  }
}

/**
 * Sends a change once through the ledger: enters `changes`, runs `send`, and settles them by how
 * it went: gone where it was done or surely not, kept not confirmed where it may have gone.
 *
 * @throws Blocked, unsent, where one of `changes` touches what an entry not settled touches; else
 * what `send` throws.
 */
export async function sendOnce<T>(
  ledger: Ledger,
  changes: readonly Change[],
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
      error instanceof ChangeFailed && (error.code === "unknown" || error.lost)
        ? error.sent
        : undefined;
    ledger.settle(ids, unsure);
    throw error;
  }
}
