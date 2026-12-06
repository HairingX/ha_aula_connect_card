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
import type { StoreSnapshot } from "../core/store.ts";
import { plansFor } from "../model/plans.ts";
import { seriesCovers, type PlanScope, type PlanValues } from "../model/presence.ts";
import {
  firstDay,
  Ledger,
  pastBy,
  type Action,
  type DayTouch,
  type Pending,
  type Touch,
  type Unsettled,
} from "./ledger.ts";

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
  /**
   * What the save that made it touches: its day, or the series from it, which it is kept for as
   * long as a day of it is left; undefined where it was made otherwise, for its day alone.
   */
  readonly touch?: DayTouch;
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

/** Where a change shown stands: on its way, not confirmed, read back now, or not done. */
export type PendingStatus = "busy" | "unknown" | "checking" | "failed";

/** What holds a change shown: a child's record of a day, a series delete, or the ledger alone. */
export type Holder =
  | { readonly kind: "record"; readonly record: PlanRecord }
  | { readonly kind: "delete"; readonly delete: DeleteRecord }
  | { readonly kind: "entry"; readonly entry: Unsettled };

/**
 * A change not settled, or kept as not done, as every page shows it: where it shows, how it
 * stands, and what holds it.
 */
export interface PendingItem {
  /** Tells it from every other. */
  readonly id: string;
  /** What it does. */
  readonly action: Action;
  /** The child. */
  readonly childId: number;
  /** What it touches. */
  readonly touch: Touch;
  /** How it stands. */
  readonly status: PendingStatus;
  /**
   * The day it is shown on: its own, or for a series the first day from today it covers;
   * undefined for a name, shown with those who collect.
   */
  readonly day: Day | undefined;
  /** Whether the user hid it from the snackbar, which leaves it where it is shown. */
  readonly hidden: boolean;
  /** The change as it was sent, read back by **Tjek igen**; undefined where none went yet. */
  readonly sent: ChangeMessage | undefined;
  /** What holds it. */
  readonly holder: Holder;
}

const RECORD_STATUS: Readonly<Record<RecordStatus, PendingStatus>> = {
  saving: "busy",
  checking: "checking",
  unknown: "unknown",
  pickupUnknown: "unknown",
  notSent: "failed",
  refused: "failed",
  outside: "failed",
  locked: "failed",
  pickupNotSent: "failed",
};

const DELETE_STATUS = { sending: "busy", unknown: "unknown", checking: "checking" } as const;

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

function idKey(entryId: string, childId: number, pickupId: number | ""): string {
  return `${entryId}|${String(childId)}|${String(pickupId)}`;
}

const HIDDEN_STYLE =
  "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;" +
  "clip-path:inset(50%);white-space:nowrap;border:0";

/** Komme/gå's memory of one connection, which every card of it shares. */
export class PlanRecords {
  readonly #records = new Map<string, PlanRecord>();
  readonly #deletes = new Map<string, DeleteRecord>();
  readonly #names = new Set<string>();
  readonly #deletedNames = new Set<string>();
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
   * Returns the records of the days from `today` on, the soonest day first. Every day gone by is
   * settled here first, and nowhere else: the ledger's entries, the records and the series
   * deletes every day of which is gone by are forgotten, and a series saved or deleted that has
   * days left is moved to the first day from `today` it covers, as it is, so that nothing is kept
   * on a day gone by. A move never takes the place of a record kept on that day: the series'
   * change not confirmed is then shown by the ledger alone.
   */
  all(today: Day): PlanRecord[] {
    this.ledger.forgetPast(today);
    for (const [key, record] of [...this.#records]) {
      if (record.day >= today) continue;
      this.#records.delete(key);
      const { touch } = record;
      if (touch && !pastBy(touch, today)) {
        const day = firstDay(touch, today);
        const moved = recordKey(record.child, day);
        if (!this.#records.has(moved)) this.#records.set(moved, { ...record, day });
      }
    }
    for (const [key, each] of [...this.#deletes])
      if (pastBy(seriesOf(each), today)) this.#deletes.delete(key);
      else if (each.day < today)
        this.#deletes.set(key, { ...each, day: firstDay(seriesOf(each), today) });
    return [...this.#records.values()].sort((a, b) => a.day.localeCompare(b.day));
  }

  /**
   * Returns every change not settled and every record of a day not done, each once, the soonest
   * day first and the names last: a record of a day, a series delete, or else the ledger's entry
   * not confirmed, one for each change sent. A change on its way is told by the record or the
   * delete that holds it; a name's only by the window that sends it.
   */
  pending(today: Day): PendingItem[] {
    const items: PendingItem[] = [];
    const held = new Set<string>();
    for (const record of this.all(today)) {
      held.add(JSON.stringify(record.sent));
      const [entry] = record.sent ? this.ledger.of(record.sent) : [];
      const touch = entry?.touch ?? { kind: "day", day: record.day, planId: null };
      items.push({
        id: `record|${recordKey(record.child, record.day)}`,
        action: entry?.action ?? "plan/save",
        childId: record.child.child_id,
        touch,
        status: RECORD_STATUS[record.status],
        day: record.day,
        hidden: record.hidden,
        sent: record.sent,
        holder: { kind: "record", record },
      });
    }
    for (const each of this.deletes()) {
      held.add(JSON.stringify(each.sent));
      const touch = seriesOf(each);
      items.push({
        id: `delete|${String(each.child.child_id)}|${String(each.planId)}`,
        action: "plan/delete_repeat",
        childId: each.child.child_id,
        touch,
        status: DELETE_STATUS[each.status],
        day: each.day,
        hidden: each.hidden,
        sent: each.sent,
        holder: { kind: "delete", delete: each },
      });
    }
    const found = new Map<string, PendingItem>();
    for (const entry of this.ledger.unsettled()) {
      const { touch } = entry;
      const key = JSON.stringify(entry.sent);
      if (held.has(key) || found.has(key)) continue;
      found.set(key, {
        id: `change|${key}`,
        action: entry.action,
        childId: entry.childId,
        touch,
        status: entry.status,
        day: touch.kind === "name" ? undefined : firstDay(touch, today),
        hidden: entry.hidden === true,
        sent: entry.sent,
        holder: { kind: "entry", entry },
      });
    }
    // The names, with no day, come last.
    return [...items, ...found.values()].sort((a, b) => (a.day ?? "~").localeCompare(b.day ?? "~"));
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
    // What holds the change is found anew once the answer has come, as a day may pass meanwhile
    // and move a series to another day.
    const records = (): PlanRecord[] => [...this.#records.values()].filter(holds);
    const deletes = (): DeleteRecord[] => [...this.#deletes.values()].filter(holds);
    this.ledger.checking(sent);
    for (const record of records()) this.set({ ...record, status: "checking" });
    for (const each of deletes())
      this.setDeleting(each.child, each.planId, { ...each, status: "checking" });
    const result = await checkChange(callWS, sent);
    if (result === "done") for (const entry of this.ledger.of(sent)) this.#done(entry, sent);
    this.ledger.checked(sent, result);
    // A record holding a name's add, read back now, holds back its times by that name.
    const name = sent.type === "aula_connect/pickup/add";
    for (const record of records()) this.#settleRecord(record, result, name);
    for (const each of deletes())
      this.setDeleting(
        each.child,
        each.planId,
        result === "unknown"
          ? { ...each, status: "unknown", lost: false, checked: true }
          : undefined,
      );
    return result;
  }

  #done(entry: Pending, sent: ChangeMessage): void {
    const { touch, entryId, childId } = entry;
    if (touch.kind === "name") {
      if (entry.action === "pickup/add") this.addName(entryId, [childId], touch.name);
      else this.nameDeleted(entryId, childId, Number(sent.pickup_id));
    } else if (touch.kind === "series")
      this.#forgetCovered(childId, touch.day, (day) =>
        seriesCovers(touch.repeat, touch.to, touch.day, day),
      );
  }

  #settleRecord(record: PlanRecord, result: CheckResult, name: boolean): void {
    const checked = result === "done" ? undefined : result;
    if (name)
      this.set({
        ...record,
        status:
          result === "done" ? "notSent" : result === "not_done" ? "pickupNotSent" : "pickupUnknown",
        checked,
        lost: false,
      });
    else if (result === "done") this.delete(record.child, record.day);
    else
      this.set({
        ...record,
        status: result === "not_done" ? "notSent" : "unknown",
        checked,
        lost: false,
      });
  }

  /** Returns a child's record of a day. */
  get(child: Child, day: Day): PlanRecord | undefined {
    return this.#records.get(recordKey(child, day));
  }

  /**
   * Keeps a child's record of a day, in place of the child's record of the same save that a day
   * passing moved to another day.
   */
  set(record: PlanRecord): void {
    const touch = JSON.stringify(record.touch);
    if (record.touch)
      for (const [key, other] of [...this.#records])
        if (other.child.child_id === record.child.child_id && JSON.stringify(other.touch) === touch)
          this.#records.delete(key);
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

  /** Tells whether `name` was added for a child of an entry, and its plans do not list it yet. */
  hasName(entryId: string, childId: number, name: string): boolean {
    return this.#names.has(nameKey(entryId, childId, name));
  }

  /** Forgets that `name` was added for a child of an entry, once its plans list the name. */
  forgetName(entryId: string, childId: number, name: string): void {
    this.#names.delete(nameKey(entryId, childId, name));
  }

  /** Remembers that the name `pickupId` was deleted as one who may collect a child of an entry. */
  nameDeleted(entryId: string, childId: number, pickupId: number): void {
    this.#deletedNames.add(idKey(entryId, childId, pickupId));
  }

  /** Tells whether the name `pickupId` was deleted for a child of an entry, and is still listed. */
  isDeleted(entryId: string, childId: number, pickupId: number | null): boolean {
    return pickupId !== null && this.#deletedNames.has(idKey(entryId, childId, pickupId));
  }

  /**
   * Brings what is remembered of the names up to the plans the store holds of `children`, hidden
   * ones as well, so that nothing is remembered against what Aula lists.
   */
  plansCame(snapshot: StoreSnapshot, children: readonly Child[]): void {
    for (const child of children) {
      const data = plansFor(snapshot, child)?.data;
      if (data) this.listed(child.entry_id, child.child_id, data.pickup.others);
    }
  }

  /**
   * Brings what is remembered of the names of a child of an entry up to its plans, as they come:
   * a name added is forgotten once they list it, and a name deleted once they no longer list its
   * id, `others` being the names the family added that they list.
   */
  listed(
    entryId: string,
    childId: number,
    others: readonly { readonly id: number; readonly name: string }[],
  ): void {
    for (const other of others) this.forgetName(entryId, childId, other.name);
    const ids = new Set(others.map((other) => idKey(entryId, childId, other.id)));
    const prefix = idKey(entryId, childId, "");
    for (const key of [...this.#deletedNames])
      if (key.startsWith(prefix) && !ids.has(key)) this.#deletedNames.delete(key);
  }

  /** Hides changes from the snackbar, leaving them where they are shown. */
  hide(items: readonly PendingItem[]): void {
    for (const { holder } of items)
      if (holder.kind === "record")
        this.update(holder.record.child, holder.record.day, { hidden: true });
      else if (holder.kind === "delete")
        this.setDeleting(holder.delete.child, holder.delete.planId, {
          ...holder.delete,
          hidden: true,
        });
      else this.ledger.hide(holder.entry.sent);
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
function seriesOf(each: DeleteRecord): DayTouch {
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
