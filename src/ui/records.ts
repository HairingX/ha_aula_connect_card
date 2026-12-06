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
import type { Child, Day, HassConnection, Plan, PlanLock } from "../core/types.ts";
import type { PlanScope, PlanValues } from "../model/presence.ts";

/**
 * Where a child's day stands: its save on its way or read back; not sent, or found not done;
 * refused by Aula, or by Aula Connect for a time outside the institution's hours or a day that
 * cannot be planned; or unknown, as no answer came. A name who collects that could not be added,
 * or not confirmed, holds back the times of every child of the save.
 */
export type RecordStatus =
  | "saving"
  | "checking"
  | "notSent"
  | "refused"
  | "outside"
  | "locked"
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
  /** Whether the connection to Home Assistant was down or lost, rather than Aula not reached. */
  readonly lost: boolean;
  /** Why Aula Connect said the day cannot be planned, for a day `locked`; else undefined. */
  readonly lock: PlanLock | undefined;
}

/** A series delete on its way, or whose result is not known, with the change as it was sent. */
export interface DeleteRecord {
  /** The child, as it is shown. */
  readonly child: Child;
  /** The series' id. */
  readonly planId: number;
  /** The series as it was when its delete was sent. */
  readonly plan: Plan;
  /** The day the series is deleted from. */
  readonly day: Day;
  /** Where it stands: on its way, not confirmed, or read back now. */
  readonly status: "sending" | "unknown" | "checking";
  /** The change as it was sent, once it is not confirmed; undefined while it is on its way. */
  readonly sent: ChangeMessage | undefined;
  /** Whether the connection to Home Assistant was lost before Aula answered. */
  readonly lost: boolean;
  /** Whether reading it back could not tell either. */
  readonly checked: boolean;
  /** Whether the user hid it from the snackbar, which leaves its marks. */
  readonly hidden: boolean;
}

/** A name who collects whose add was sent without a good answer, with the change as it was sent. */
export interface UnsureName {
  /** The entry it was added through. */
  readonly entryId: string;
  /** The children it was added for. */
  readonly childIds: readonly number[];
  /** The name. */
  readonly name: string;
  /** The change, read back by **Tjek igen**. */
  readonly sent: ChangeMessage;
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

/** Returns the key of a child's day. */
export function recordKey(child: Child, day: Day): string {
  return `${String(child.child_id)}|${day}`;
}

function nameKey(entryId: string, childId: number, name: string): string {
  return `${entryId}|${String(childId)}|${name.trim().toLocaleLowerCase()}`;
}

const HIDDEN_STYLE =
  "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;" +
  "clip-path:inset(50%);white-space:nowrap;border:0";

/** Komme/gå's memory of one connection, which every card of it shares. */
export class PlanRecords {
  readonly #records = new Map<string, PlanRecord>();
  readonly #deletes = new Map<string, DeleteRecord>();
  readonly #names = new Set<string>();
  readonly #unsureNames = new Map<string, UnsureName>();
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

  /** Returns the series delete of a child not known to be done, where there is one. */
  deleting(child: Child, planId: number): DeleteRecord | undefined {
    return this.#deletes.get(`${String(child.child_id)}|${String(planId)}`);
  }

  /** Returns every series delete not known to be done, the soonest day first. */
  deletes(): DeleteRecord[] {
    return [...this.#deletes.values()].sort((a, b) => a.day.localeCompare(b.day));
  }

  /** Keeps a series delete not known to be done, or forgets it with `undefined`. */
  setDeleting(child: Child, planId: number, record: DeleteRecord | undefined): void {
    const key = `${String(child.child_id)}|${String(planId)}`;
    if (record) this.#deletes.set(key, record);
    else this.#deletes.delete(key);
    this.#changed();
  }

  /** Remembers that `name` was added as one who may collect the children `childIds` of an entry. */
  addName(entryId: string, childIds: readonly number[], name: string): void {
    for (const childId of childIds) this.#names.add(nameKey(entryId, childId, name));
  }

  /** Tells whether `name` was added for a child of an entry, as far as this connection added it. */
  hasName(entryId: string, childId: number, name: string): boolean {
    return this.#names.has(nameKey(entryId, childId, name));
  }

  /** Forgets that `name` was added for a child of an entry, once its plans list the name. */
  forgetName(entryId: string, childId: number, name: string): void {
    this.#names.delete(nameKey(entryId, childId, name));
  }

  /** Returns the add of `name` for a child of an entry not known to have gone, where there is one. */
  unsureName(entryId: string, childId: number, name: string): UnsureName | undefined {
    const found = this.#unsureNames.get(nameKey(entryId, 0, name));
    return found?.childIds.includes(childId) ? found : undefined;
  }

  /** Keeps an add of a name not known to have gone, until it is read back. */
  setUnsureName(added: UnsureName): void {
    this.#unsureNames.set(nameKey(added.entryId, 0, added.name), added);
    this.#changed();
  }

  /** Forgets an add of a name not known to have gone, once reading it back told. */
  forgetUnsureName(entryId: string, name: string): void {
    if (this.#unsureNames.delete(nameKey(entryId, 0, name))) this.#changed();
  }

  /** Hides records and series deletes from the snackbar, keeping their marks. */
  hide(records: readonly PlanRecord[], deletes: readonly DeleteRecord[] = []): void {
    for (const record of records) this.update(record.child, record.day, { hidden: true });
    for (const each of deletes)
      this.setDeleting(each.child, each.planId, { ...each, hidden: true });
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
