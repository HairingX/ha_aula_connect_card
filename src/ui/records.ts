/**
 * What Komme/gå remembers of the times it saved, for every card of one connection: a child's day
 * whose save is on its way, failed or could not be confirmed, with what was written for it, until
 * a save of the day succeeds, reading it back finds it saved, it is discarded or the day passes;
 * the ledger of the changes sent that are not settled, which every change is checked against
 * before it is sent; and the one polite live region the cards speak through. It is kept in memory alone, never in
 * the browser's storage, as it is a child's data, and is gone at a reload.
 *
 * @packageDocumentation
 */

import { checkChange, type ChangeMessage, type CheckResult } from "../core/api.ts";
import type { CallWS, Child, Day, HassConnection, Plan, PlanLock } from "../core/types.ts";
import { seriesCovers, type PlanScope, type PlanValues } from "../model/presence.ts";
import { Ledger, pastBy, type Touch, type Unsettled } from "./ledger.ts";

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
  /** Whether it was not sent as another change it touches was not settled. */
  readonly waits?: boolean;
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
  readonly #listeners = new Set<() => void>();
  /** The changes sent that are not settled, which every change is checked against before it is sent. */
  readonly ledger = new Ledger(() => {
    this.#changed();
  });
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
   * Returns the records of the days from `today` on, the soonest day first, and of a series not
   * confirmed from a day gone by that has days left; the rest go, with the ledger's entries and
   * the series deletes every day of which is gone by.
   */
  all(today: Day): PlanRecord[] {
    this.ledger.forgetPast(today);
    for (const [key, record] of this.#records)
      if (record.day < today && !this.#lives(record)) this.#records.delete(key);
    for (const [key, each] of this.#deletes)
      if (pastBy(seriesOf(each), today)) this.#deletes.delete(key);
    return [...this.#records.values()].sort((a, b) => a.day.localeCompare(b.day));
  }

  // A save of a series not confirmed stays while the ledger keeps it, which is while it has days.
  #lives(record: PlanRecord): boolean {
    return (
      record.sent !== undefined &&
      this.ledger.of(record.sent).some((entry) => entry.touch.kind === "series")
    );
  }

  /** Returns a child's record kept from a day before `today`, where there is one. */
  carried(child: Child, today: Day): PlanRecord | undefined {
    return this.all(today).find(
      (record) => record.child.child_id === child.child_id && record.day < today,
    );
  }

  /**
   * Returns the ledger's entries not confirmed that no record and no series delete holds, one for
   * each change sent.
   */
  loose(today: Day): Unsettled[] {
    const held = new Set(
      [...this.all(today), ...this.deletes()].map((each) => JSON.stringify(each.sent)),
    );
    const found = new Map<string, Unsettled>();
    for (const entry of this.ledger.unsettled()) {
      const message = JSON.stringify(entry.sent);
      if (!held.has(message) && !found.has(message)) found.set(message, entry);
    }
    return [...found.values()];
  }

  /**
   * Reads back the change `sent`, sending nothing, and settles everything that holds it by what
   * it does: found done, a name added is remembered, a name deleted is forgotten, and a day saved
   * or a series saved or deleted is forgotten with the days of it kept; found not done, it may be
   * sent again; else it stays not confirmed.
   */
  async readBack(sent: ChangeMessage, callWS: CallWS): Promise<CheckResult> {
    const message = JSON.stringify(sent);
    const holds = (each: { readonly sent: ChangeMessage | undefined }): boolean =>
      JSON.stringify(each.sent) === message;
    const records = [...this.#records.values()].filter(holds);
    const deletes = [...this.#deletes.values()].filter(holds);
    this.ledger.checking(sent);
    for (const record of records) this.update(record.child, record.day, { status: "checking" });
    for (const each of deletes)
      this.setDeleting(each.child, each.planId, { ...each, status: "checking" });
    const result = await checkChange(callWS, sent);
    if (result === "done") for (const entry of this.ledger.of(sent)) this.#done(entry);
    this.ledger.checked(sent, result);
    for (const record of records) this.#settleRecord(record, result);
    for (const each of deletes)
      this.setDeleting(
        each.child,
        each.planId,
        result === "unknown"
          ? { ...each, status: "unknown", lost: false, checked: true }
          : undefined,
      );
    return result;
  }

  #done(entry: Unsettled): void {
    const { touch, entryId, childId } = entry;
    if (touch.kind === "name") {
      if (entry.action === "pickup/add") this.addName(entryId, [childId], touch.name);
      else this.forgetName(entryId, childId, touch.name);
    } else if (touch.kind === "series")
      this.#forgetCovered(childId, touch.day, (day) =>
        seriesCovers(touch.repeat, touch.to, touch.day, day),
      );
  }

  #settleRecord(record: PlanRecord, result: CheckResult): void {
    const { child, day } = record;
    const checked = result === "done" ? undefined : result;
    if (record.status === "pickupUnknown")
      this.update(child, day, {
        status:
          result === "done" ? "notSent" : result === "not_done" ? "pickupNotSent" : "pickupUnknown",
        checked,
        lost: false,
      });
    else if (result === "done") this.delete(child, day);
    else
      this.update(child, day, {
        status: result === "not_done" ? "notSent" : "unknown",
        checked,
        lost: false,
      });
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
    this.#forgetCovered(child.child_id, from, covers);
  }

  #forgetCovered(childId: number, from: Day, covers: (day: Day) => boolean): void {
    for (const record of [...this.#records.values()])
      if (record.child.child_id === childId && record.day >= from && covers(record.day))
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

  /** Hides records, series deletes and changes not confirmed from the snackbar, keeping their marks. */
  hide(
    records: readonly PlanRecord[],
    deletes: readonly DeleteRecord[] = [],
    loose: readonly Unsettled[] = [],
  ): void {
    for (const record of records) this.update(record.child, record.day, { hidden: true });
    for (const each of deletes)
      this.setDeleting(each.child, each.planId, { ...each, hidden: true });
    for (const entry of loose) this.ledger.hide(entry.sent);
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

// What a series delete touches: its series from the day it is deleted from.
function seriesOf(each: DeleteRecord): Touch {
  const { plan } = each;
  return {
    kind: "series",
    day: each.day,
    planId: each.planId,
    repeat: plan.repeat,
    to: plan.repeat_to,
  };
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
