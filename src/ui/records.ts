/**
 * What Komme/gå remembers of the times it saved, for every card of one connection: a child's day
 * whose save is on its way, failed or could not be confirmed, with what was written for it, until
 * a save of the day succeeds, reading it back finds it saved, it is discarded or the day passes;
 * and the one polite live region the cards speak through. It is kept in memory alone, never in
 * the browser's storage, as it is a child's data, and is gone at a reload.
 *
 * @packageDocumentation
 */

import type { ChangeMessage, CheckResult } from "../core/api.ts";
import type { Child, Day, HassConnection } from "../core/types.ts";
import type { PlanScope, PlanValues } from "../model/presence.ts";

/**
 * Where a child's day stands: its save on its way or read back; not sent, as Aula could not be
 * reached; refused by Aula, or by Aula Connect for a time outside the institution's hours; or
 * unknown, as Aula did not answer. A name who collects that could not be added, or not
 * confirmed, holds back the times of every child of the save.
 */
export type RecordStatus =
  | "saving"
  | "checking"
  | "notSent"
  | "refused"
  | "outside"
  | "unknown"
  | "pickupNotSent"
  | "pickupUnknown";

/** A child's day Komme/gå has not confirmed saved, and what was written for it. */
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
  /** The change as it was sent, read back by **Tjek igen**; undefined where none went. */
  readonly sent: ChangeMessage | undefined;
  /** The name who collects that was to be added first; undefined where none was. */
  readonly pickup: string | undefined;
  /** Whose name could not be added, by the first name; undefined where all was. */
  readonly pickupFor: string | undefined;
  /** How far the save is, while it is on its way: this child's place among those saved. */
  readonly progress: { readonly index: number; readonly total: number } | undefined;
  /** Whether the user hid it from the snackbar, which leaves its marks. */
  readonly hidden: boolean;
  /** What reading it back last found; undefined before it was read back. */
  readonly checked: CheckResult | undefined;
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

/** How long a search must take before the live region says that it is searching. */
export const SEARCHING_MS = 1_000;

/** Returns the key of a child's day. */
export function recordKey(child: Child, day: Day): string {
  return `${String(child.child_id)}|${day}`;
}

const HIDDEN_STYLE =
  "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;" +
  "clip-path:inset(50%);white-space:nowrap;border:0";

/** Komme/gå's memory of one connection, which every card of it shares. */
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

  /** Returns the records of the days from `today` on, the soonest day first; past ones go. */
  all(today: Day): PlanRecord[] {
    for (const [key, record] of this.#records) if (record.day < today) this.#records.delete(key);
    return [...this.#records.values()].sort((a, b) => a.day.localeCompare(b.day));
  }

  /** Returns a child's record of a day. */
  get(child: Child, day: Day): PlanRecord | undefined {
    return this.#records.get(recordKey(child, day));
  }

  /** Keeps a child's record of a day, shown again in the snackbar where it was hidden. */
  set(record: PlanRecord): void {
    this.#records.set(recordKey(record.child, record.day), record);
    this.#changed();
  }

  /** Changes a child's record of a day, where it has one. */
  update(child: Child, day: Day, change: Partial<PlanRecord>): void {
    const record = this.get(child, day);
    if (record) this.set({ ...record, ...change });
  }

  /** Forgets a child's record of a day. */
  delete(child: Child, day: Day): void {
    if (this.#records.delete(recordKey(child, day))) this.#changed();
  }

  /** Forgets a child's records of `from` and the days after it that `covers` tells it covers. */
  deleteCovered(child: Child, from: Day, covers: (day: Day) => boolean): void {
    for (const record of [...this.#records.values()])
      if (record.child.child_id === child.child_id && record.day >= from && covers(record.day))
        this.#records.delete(recordKey(record.child, record.day));
    this.#changed();
  }

  /** Hides records from the snackbar, keeping their marks. */
  hide(records: readonly PlanRecord[]): void {
    for (const record of records) this.update(record.child, record.day, { hidden: true });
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

  /** The live region, made at first use: visually hidden, polite for everything. */
  get region(): HTMLElement {
    if (!this.#region) {
      const region = document.createElement("div");
      region.setAttribute("aria-live", "polite");
      region.className = "aula-live";
      region.setAttribute("style", HIDDEN_STYLE);
      document.body.append(region);
      this.#region = region;
    }
    return this.#region;
  }

  /**
   * Puts the live region in `place`, an open sheet, as a modal dialog hides the page behind it
   * from a screen reader; with none, back on the page from wherever in `root` it was.
   */
  place(place: Element | undefined, root?: Node): void {
    const region = this.#region;
    if (!region) return;
    if (place) {
      if (region.parentElement !== place) place.append(region);
    } else if (root === undefined || region.getRootNode() === root) document.body.append(region);
  }

  /** Says a result at once, in place of a status not yet said. */
  say(text: string): void {
    clearTimeout(this.#status);
    this.#status = undefined;
    this.region.textContent = text;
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

/** Returns Komme/gå's memory of a connection, made at first use. */
export function recordsFor(connection: HassConnection | undefined): PlanRecords {
  if (!connection) return unconnected;
  let records = memory.get(connection);
  if (!records) {
    records = new PlanRecords();
    memory.set(connection, records);
  }
  return records;
}
