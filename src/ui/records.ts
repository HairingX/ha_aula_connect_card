/**
 * What Coming and going remembers of the times it saved, for every card of one connection: a child's day
 * whose save is on its way, may have gone through, or was surely not done, with what was written
 * for it, until a save of the day succeeds, it is discarded or the day passes; and the one polite
 * live region the cards speak through. A save that may have gone through is kept with how it is
 * followed, by its tap's key and the change Aula Connect lists, until it is settled. It is kept in
 * memory alone, never in the browser's storage, as it is a child's data, and is gone at a reload.
 *
 * @packageDocumentation
 */

import { addDays, daysBetween } from "../core/dates.ts";
import type {
  Child,
  Day,
  HassConnection,
  PlanLock,
  PlanRepeat,
  PlanRequest,
} from "../core/types.ts";
import type { PlanScope, PlanValues } from "../model/presence.ts";
import type { Step } from "./outcome.ts";

/**
 * Where a child's day stands: its save on its way; not known to have gone through, as its answer
 * was lost, Aula Connect could not tell, or another change holds it; not known and no longer to be
 * told, as its tap is older than Aula Connect keeps what became of one, offered again; not sent, or
 * found not done; refused by Aula, or by Aula Connect for a time outside the institution's hours or
 * a day that cannot be planned.
 */
export type RecordStatus =
  "saving" | "unsure" | "forgotten" | "notSent" | "refused" | "outside" | "locked";

/** A save of a child's day that may have gone through, followed until it is settled. */
export interface FollowedSave {
  /** Its step, which holds its tap's key and the listed change that holds it. */
  readonly step: Step;
  /** The save as it was sent. */
  readonly request: PlanRequest;
}

/**
 * Why a change was not done where Aula was reached: Aula answered, or was found, not to have done
 * it; another change of the child's days was not settled, so it was not sent; it moved from a day
 * gone by, where what was said of that day no longer holds; or its times were not sent, as the
 * save stopped at a name a child needed, or another change held them until it was settled. Or Aula
 * Connect refused it before sending it, as it could not write it down, or never had it, its answer
 * lost on the way, so nothing was sent.
 */
export type FailReason = "notDone" | "waits" | "moved" | "stopped" | "notWritten" | "notReady";

/** What a save of a child's day touches: the day, or the series from it. */
export type DayTouch =
  | { readonly kind: "day"; readonly day: Day }
  | {
      readonly kind: "series";
      readonly day: Day;
      readonly repeat: PlanRepeat;
      readonly to: Day | null;
    };

/** A child's day Coming and going has not saved, and what was written for it. */
export interface PlanRecord {
  /** The child, as it is shown. */
  readonly child: Child;
  /** The entry it is saved through. */
  readonly entry: Child;
  /** The day. */
  readonly day: Day;
  /** What was written for the child. */
  readonly values: PlanValues;
  /** For a day of a series, whether it was changed alone or the series from it. */
  readonly scope: PlanScope | undefined;
  /** Where it stands. */
  readonly status: RecordStatus;
  /** Why it was not done, where it was not; undefined where Aula was not reached. */
  readonly reason?: FailReason | undefined;
  /** How far the save is, while it is on its way: this child's place among those saved. */
  readonly progress: { readonly index: number; readonly total: number } | undefined;
  /** Whether the user hid it from the snackbar, which leaves its marks. */
  readonly hidden: boolean;
  /** Whether the connection to Home Assistant was down or lost, rather than Aula not reached. */
  readonly lost: boolean;
  /** Why Aula Connect said the day cannot be planned, for a day `locked`; else undefined. */
  readonly lock: PlanLock | undefined;
  /**
   * What a save of what is written for it touches: its day, or the series from it, which it is
   * kept for, apart from the day's own record, as long as a day of it is left; undefined where it
   * was made otherwise, for its day alone.
   */
  readonly touch?: DayTouch;
  /** How its save is followed, for a day `unsure`; else undefined. */
  readonly followed?: FollowedSave | undefined;
  /** The error its save surely failed with, where it failed with one; else undefined. */
  readonly error?: unknown;
}

/** A day the rows light up briefly for, and the snackbar's line saying it was saved. */
export interface Flash {
  /** The keys of the children's days saved. */
  readonly keys: ReadonlySet<string>;
  /** The line. */
  readonly text: string;
  /** When it goes, in milliseconds since the epoch. */
  readonly until: number;
}

/** How long a saved day lights up and the snackbar says it. */
export const FLASH_MS = 6_000;

/** How long typing must pause before the live region says how a search went. */
export const STATUS_PAUSE_MS = 500;

/**
 * How long after a result the live region says it: a region just made, or moved as a sheet
 * closes, is in its place by then, which a screen reader needs to hear it change.
 */
export const SAY_MS = 50;

/** How long a search must take before the live region says that it is searching. */
export const SEARCHING_MS = 1_000;

/**
 * Returns the first day from `today` on that a save touches: its own day, or for a series the
 * first day from `today` it repeats on; its first day where none is left.
 */
export function firstDay(touch: DayTouch, today: Day): Day {
  if (touch.day >= today || touch.kind === "day" || touch.repeat === "never") return touch.day;
  const step = touch.repeat === "weekly" ? 7 : 14;
  const next = addDays(touch.day, Math.ceil(daysBetween(touch.day, today) / step) * step);
  return touch.to !== null && next > touch.to ? touch.day : next;
}

/** Tells whether every day a save touches is gone by `today`. */
export function pastBy(touch: DayTouch, today: Day): boolean {
  return firstDay(touch, today) < today;
}

/** Tells whether it is not known whether a record's save went through. */
export function unconfirmed(record: Pick<PlanRecord, "status">): boolean {
  return record.status === "unsure" || record.status === "forgotten";
}

/**
 * Tells why a child's day waits before it is changed again: its save is on its way (`saving`), or
 * may have gone through (`unsure`); undefined where it does not.
 */
export function dayWait(
  record: Pick<PlanRecord, "status"> | undefined,
): "saving" | "unsure" | undefined {
  return record?.status === "saving" || record?.status === "unsure" ? record.status : undefined;
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

/** Returns the key of a child's day. */
export function recordKey(child: Child, day: Day): string {
  return `${String(child.child_id)}|${day}`;
}

/** Tells whether `names` has `name`, whatever its case and spacing around it. */
export function hasName(names: readonly { readonly name: string }[], name: string): boolean {
  return names.some((item) => sameName(item.name, name));
}

/**
 * Returns what tells a record from every other: a series' is the series it saves, which a day
 * passing does not change, kept apart from the record of the day it is shown on.
 */
export function recordId(record: PlanRecord): string {
  const { touch } = record;
  return touch?.kind === "series"
    ? `${recordKey(record.child, touch.day)}|${touch.repeat}|${String(touch.to)}`
    : recordKey(record.child, record.day);
}

function isSeries(record: PlanRecord): boolean {
  return record.touch?.kind === "series";
}

// What was said of the day a record was on is not said of the day it moves to: a lock, or the
// institution's hours or Aula refusing that day, leaves it not sent.
const OF_THE_DAY: ReadonlySet<RecordStatus> = new Set(["locked", "outside", "refused"]);

function moved(record: PlanRecord, touch: DayTouch, today: Day): PlanRecord {
  const day = firstDay(touch, today);
  return OF_THE_DAY.has(record.status)
    ? { ...record, day, status: "notSent", reason: "moved", lock: undefined }
    : { ...record, day };
}

const HIDDEN_STYLE =
  "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;" +
  "clip-path:inset(50%);white-space:nowrap;border:0";

/** Coming and going's memory of one connection, which every card of it shares. */
export class PlanRecords {
  readonly #records = new Map<string, PlanRecord>();
  readonly #listeners = new Set<() => void>();
  #flash: Flash | undefined;
  #region: HTMLElement | undefined;
  #status: ReturnType<typeof setTimeout> | undefined;
  /** A child's day a card is to bring into sight and focus, as **Vis** on another page asks. */
  focus: { readonly childId: number; readonly day: Day } | undefined;

  /** Calls `listener` at every change until the returned function is called. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) listener();
  }

  /**
   * Settles every day gone by `today`, as the day passes: a record every day of which is gone by
   * is forgotten, and a series saved that has days left is moved to the first day from today it
   * covers, so that nothing is kept on a day gone by.
   */
  passDay(today: Day): void {
    let changed = false;
    for (const [key, record] of [...this.#records]) {
      if (record.day >= today) continue;
      changed = true;
      const { touch } = record;
      if (touch && !pastBy(touch, today)) this.#records.set(key, moved(record, touch, today));
      else this.#records.delete(key);
    }
    if (changed) this.#changed();
  }

  /**
   * Returns the records of the days from `today` on, the soonest day first: a series saved that
   * has days left shows on the first day from `today` it covers, and a record every day of which
   * is gone by is left out, until the day passes. A series' record is kept apart from the day's
   * own, which comes first: a move takes the place of none, and leaves behind what was said of
   * the day it was on.
   */
  all(today: Day): PlanRecord[] {
    return [...this.#records.values()]
      .flatMap((record) => {
        if (record.day >= today) return [record];
        const { touch } = record;
        return touch && !pastBy(touch, today) ? [moved(record, touch, today)] : [];
      })
      .sort((a, b) => a.day.localeCompare(b.day) || Number(isSeries(a)) - Number(isSeries(b)));
  }

  /** Returns a child's record of a day: the day's own, else a series' shown on it. */
  get(child: Child, day: Day): PlanRecord | undefined {
    const shown = [...this.#records.values()].filter(
      (record) => record.child.child_id === child.child_id && record.day === day,
    );
    return shown.find((record) => !isSeries(record)) ?? shown[0];
  }

  /**
   * Keeps a child's record: of its day, or of the series it saves, in place of the record of the
   * same series wherever a day passing moved it.
   */
  set(record: PlanRecord): void {
    this.#records.set(recordId(record), record);
    this.#changed();
  }

  /** Changes a child's record of a day, where it has one, kept anew by what it then touches. */
  update(child: Child, day: Day, change: Partial<PlanRecord>): void {
    const record = this.get(child, day);
    if (!record) return;
    this.#records.delete(recordId(record));
    this.set({ ...record, ...change });
  }

  /** Forgets a child's record of a day. */
  delete(child: Child, day: Day): void {
    const record = this.get(child, day);
    if (record) this.forget(record);
  }

  /** Forgets a record: of its day, or of the series it saves, wherever it was moved. */
  forget(record: PlanRecord): void {
    this.#records.delete(recordId(record));
    this.#changed();
  }

  /** Forgets a child's records of `from` and the days after it that `covers` tells it covers. */
  deleteCovered(child: Child, from: Day, covers: (day: Day) => boolean): void {
    for (const [key, record] of [...this.#records])
      if (record.child.child_id === child.child_id && record.day >= from && covers(record.day))
        this.#records.delete(key);
    this.#changed();
  }

  /** Hides records from the snackbar, leaving them where they are shown. */
  hide(records: readonly PlanRecord[]): void {
    for (const record of records) this.#records.set(recordId(record), { ...record, hidden: true });
    this.#changed();
  }

  /** The days lit up and the snackbar's line saying they were saved, until it goes. */
  flash(now: number): Flash | undefined {
    return this.#flash && now < this.#flash.until ? this.#flash : undefined;
  }

  /** Lights up the children's days saved, and says it in the snackbar. */
  saved(keys: ReadonlySet<string>, text: string): void {
    this.#flash = { keys, text, until: Date.now() + FLASH_MS };
    this.#changed();
    setTimeout(() => {
      this.#changed();
    }, FLASH_MS);
  }

  /**
   * The live region, made at first use: visually hidden, polite for everything. It is back on the
   * page wherever it was taken off it with a window.
   */
  get region(): HTMLElement {
    if (!this.#region) {
      const region = document.createElement("div");
      region.setAttribute("aria-live", "polite");
      region.className = "aula-live";
      region.setAttribute("style", HIDDEN_STYLE);
      this.#region = region;
    }
    if (!this.#region.isConnected) document.body.append(this.#region);
    return this.#region;
  }

  /**
   * Puts the live region in `place`, an open dialog, as a modal dialog hides the page behind it
   * from a screen reader; with none, back on the page from wherever in `root` it was.
   */
  place(place: Element | undefined, root?: Node): void {
    const { region } = this;
    if (place) {
      if (region.parentElement !== place) place.append(region);
    } else if (root === undefined || region.getRootNode() === root) document.body.append(region);
  }

  /** Takes the live region out of the windows of `root` before one of them leaves the page. */
  leave(root: Node): void {
    if (this.#region?.getRootNode() === root) document.body.append(this.#region);
  }

  /** Says a result in a moment, in place of a status not yet said. */
  say(text: string): void {
    this.status(text, SAY_MS);
  }

  /** Says a status once nothing newer has come for `delay` milliseconds. */
  status(text: string, delay = STATUS_PAUSE_MS): void {
    clearTimeout(this.#status);
    this.#status = setTimeout(() => {
      this.#status = undefined;
      this.region.textContent = text;
    }, delay);
  }
}

const memory = new WeakMap<HassConnection, PlanRecords>();
// A card Home Assistant has given no connection yet keeps what it is told apart from every other.
const unconnected = new PlanRecords();

/** Returns Coming and going's memory of a connection, made at first use. */
export function recordsFor(connection: HassConnection | undefined): PlanRecords {
  if (!connection) return unconnected;
  let records = memory.get(connection);
  if (!records) {
    records = new PlanRecords();
    memory.set(connection, records);
  }
  return records;
}
