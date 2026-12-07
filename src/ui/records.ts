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

import { checkChange, type ChangeMessage, type CheckResult, type Refusal } from "../core/api.ts";
import { dayOf } from "../core/dates.ts";
import type {
  CallWS,
  Child,
  Day,
  HassConnection,
  Plan,
  PlanLock,
  UnsettledChange,
  Vacation,
} from "../core/types.ts";
import type { StoreSnapshot } from "../core/store.ts";
import { plansFor } from "../model/plans.ts";
import { seriesCovers, type PlanScope, type PlanValues } from "../model/presence.ts";
import {
  conflicts,
  firstDay,
  Ledger,
  pastBy,
  sameInAula,
  type Action,
  type AulaChange,
  type DayTouch,
  type Pending,
  type Touch,
  type Unsettled,
} from "./ledger.ts";
import { listedAula, listedPlans, type ListedAbout } from "./listed.ts";

/** What a card knows of whom a listed change is for, besides what Komme/gå's memory knows. */
export type CardAbout = Omit<ListedAbout, "names" | "vacations">;

/**
 * Where a child's day stands: its save on its way or read back; not sent, or found not done;
 * refused by Aula, or by Aula Connect for a time outside the institution's hours or a day that
 * cannot be planned; or unknown, as no answer came.
 */
export type RecordStatus =
  "saving" | "checking" | "notSent" | "refused" | "outside" | "locked" | "unknown";

/** What became of a name's add once it is settled: done, or not done or never sent. */
export type AddOutcome = "done" | "notSent";

/**
 * One add of a name who collects, sent once for the children whose times needed it, as it is
 * kept from before it is sent: a change of its own, which the times it holds back only point to.
 * Whether it is on its way or not confirmed is the ledger's to tell, and never kept here.
 */
export interface KeptAdd {
  /** Tells it from every other add. */
  readonly id: number;
  /** The entry it is sent through. */
  readonly entryId: string;
  /** The name. */
  readonly name: string;
  /** The children it was sent for, in the children's bar's order. */
  readonly children: readonly [Child, ...Child[]];
  /** The change it sends, as it is sent. */
  readonly sent: ChangeMessage;
  /** What became of it once settled; undefined while the ledger tells where it stands. */
  readonly outcome: AddOutcome | undefined;
  /** Whether Aula answered, or was found, not to have done it. */
  readonly notDone: boolean;
  /** Whether the connection to Home Assistant was down or lost, rather than Aula not reached. */
  readonly lost: boolean;
  /** Whether it was not sent as another change of the name was not settled. */
  readonly waits: boolean;
  /**
   * How Aula Connect refused it before sending it, where it did and it stands so: as the same
   * change, not settled, or as it could not write it down.
   */
  readonly refusal?: Refusal | undefined;
}

/** Where a name's add stands: on its way, not confirmed, read back now, or settled. */
export type AddStatus = "sending" | "unknown" | "checking" | AddOutcome;

/** A name's add before it is kept, with no id yet. */
export type NewAdd = Omit<KeptAdd, "id">;

/** A name's add as it stands when it is read. */
export type NameAdd = Omit<KeptAdd, "sent"> &
  (
    | {
        /** Not confirmed, or read back now, as the ledger tells. */
        readonly status: "unknown" | "checking";
        /** The change as it was sent, to read back. */
        readonly sent: ChangeMessage;
      }
    | {
        /** On its way, or settled. */
        readonly status: "sending" | AddOutcome;
        /** Nothing to read back. */
        readonly sent: undefined;
      }
  ) & {
    /** Whether the user hid it from the snackbar. */
    readonly hidden: boolean;
    /** The children whose times it holds back now, in the order of `children`. */
    readonly held: readonly Child[];
  };

/**
 * Why a change was not done where Aula was reached: Aula answered, or was found, not to have done
 * it; the name who collects was added since, so the times are not sent yet; it moved from a day
 * gone by, where what was said of that day no longer holds; or the save stopped before its times
 * were sent, at a name another child needed. Or Aula Connect refused it before sending it: as the
 * same change, sent before, is not settled, which holds it as that change; or as it could not
 * write it down, so nothing was sent.
 */
export type FailReason = "notDone" | "nameAdded" | "moved" | "stopped" | Refusal;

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
  /**
   * The change as it was sent, while it is not confirmed, read back by **Tjek igen**; undefined
   * where none went, or once it is settled.
   */
  readonly sent: ChangeMessage | undefined;
  /** Why it was not done, where it was not; undefined where Aula was not reached. */
  readonly reason?: FailReason | undefined;
  /** The id of the name's add its times waited for; undefined where they waited for none. */
  readonly add?: number | undefined;
  /**
   * The name's add that holds its times back now: while they still name it and the add is not
   * confirmed, or the child lacks the name, whether the add was never done or the name was lost
   * since. Worked out at each read, never kept.
   */
  readonly heldBy?: NameAdd | undefined;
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
   * What a save of what is written for it touches: its day, or the series from it, which it is
   * kept for, apart from the day's own record, as long as a day of it is left; undefined where it
   * was made otherwise, for its day alone.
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
  /** How Aula Connect refused it before sending it, where it did and it stands so. */
  readonly refusal?: Refusal | undefined;
}

/** Where a change shown stands: on its way, not confirmed, read back now, or not done. */
export type PendingStatus = "busy" | "unknown" | "checking" | "failed";

/**
 * What holds a change shown: a child's record of a day, a name's add, shown on the record of the
 * times it holds back where it holds any, a series delete, or the ledger alone.
 */
export type Holder =
  | { readonly kind: "record"; readonly record: PlanRecord }
  | { readonly kind: "add"; readonly add: NameAdd; readonly record: PlanRecord | undefined }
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
  /** What reading it back found, said for a while once Aula Connect lists it no more. */
  readonly found?: CheckResult;
}

const RECORD_STATUS: Readonly<Record<RecordStatus, PendingStatus>> = {
  saving: "busy",
  checking: "checking",
  unknown: "unknown",
  notSent: "failed",
  refused: "failed",
  outside: "failed",
  locked: "failed",
};

const ADD_STATUS: Readonly<Record<AddStatus, PendingStatus>> = {
  sending: "busy",
  notSent: "failed",
  unknown: "unknown",
  checking: "checking",
  done: "failed",
};

/** Tells whether a name's add may have been done, and is read back rather than sent again. */
export function addUnsure(add: Pick<NameAdd, "status">): boolean {
  return add.status === "unknown" || add.status === "checking";
}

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

/**
 * Returns the change an item is: a name's add, the same for every record of the times it holds
 * back, whatever day each is on; else the item itself.
 */
export function changeKey(item: PendingItem): string {
  return item.holder.kind === "add" ? `add|${String(item.holder.add.id)}` : item.id;
}

/** Returns the record of a child's times an item is shown on, where it is shown on one. */
export function shownRecord(item: PendingItem): PlanRecord | undefined {
  const { holder } = item;
  return holder.kind === "record" || holder.kind === "add" ? holder.record : undefined;
}

// Whether what is written for a child still has `name` collect it.
function namesIt(values: PlanValues, name: string): boolean {
  return values.type === "picked_up_by" && sameName(values.who, name);
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
}

/** Returns the key of a child's day. */
export function recordKey(child: Child, day: Day): string {
  return `${String(child.child_id)}|${day}`;
}

/** A name who may collect a child, as far as the card knows Aula has it. */
export interface PickupName {
  /** Aula's id of it, or null for one added that the plans do not list yet. */
  readonly id: number | null;
  /** The name. */
  readonly name: string;
}

/** Tells whether `names` has `name`, whatever its case. */
export function hasName(names: readonly PickupName[], name: string): boolean {
  return names.some((item) => sameName(item.name, name));
}

/**
 * Returns Aula's ids of every name among `names` that is `name`, null for one Aula has given none
 * the card knows yet; none where it is not one of them.
 */
export function nameIds(names: readonly PickupName[], name: string): (number | null)[] {
  return names.filter((item) => sameName(item.name, name)).map((item) => item.id);
}

interface Listed {
  readonly id: number;
  readonly name: string;
}

function childKey(entryId: string, childId: number): string {
  return `${entryId}|${String(childId)}`;
}

function nameKey(entryId: string, childId: number, name: string): string {
  return `${childKey(entryId, childId)}|${name.trim().toLocaleLowerCase()}`;
}

// A series' record is kept by the series it saves, which a day passing does not change, apart from
// the record of the day it is shown on.
function storeKey(record: PlanRecord): string {
  const { touch } = record;
  return touch?.kind === "series"
    ? `${recordKey(record.child, touch.day)}|${String(touch.planId)}|${touch.repeat}|${String(touch.to)}`
    : recordKey(record.child, record.day);
}

// A record is kept as it was made, pointing to the add its times waited for: whether the add
// holds them back, or the child has the name, is worked out at each read.
function stored(record: PlanRecord): PlanRecord {
  return {
    ...record,
    heldBy: undefined,
    reason: record.reason === "nameAdded" ? "stopped" : record.reason,
  };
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
    ? { ...record, day, status: "notSent", reason: "moved", lock: undefined, checked: undefined }
    : { ...record, day };
}

function idKey(entryId: string, childId: number, pickupId: number): string {
  return `${childKey(entryId, childId)}|${String(pickupId)}`;
}

const HIDDEN_STYLE =
  "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;" +
  "clip-path:inset(50%);white-space:nowrap;border:0";

/** Komme/gå's memory of one connection, which every card of it shares. */
export class PlanRecords {
  readonly #records = new Map<string, PlanRecord>();
  readonly #deletes = new Map<string, DeleteRecord>();
  readonly #listed = new Map<string, readonly Listed[]>();
  readonly #added = new Map<string, PickupName>();
  readonly #deletedNames = new Set<string>();
  readonly #listeners = new Set<() => void>();
  readonly #adds = new Map<number, KeptAdd>();
  readonly #hiddenAdds = new Set<number>();
  #lastAdd = 0;
  // The changes read back now, each true once something else settled it meanwhile.
  readonly #reading = new Map<string, boolean>();
  readonly #vacations = new Map<number, readonly Vacation[]>();
  #about: (() => CardAbout) | undefined;
  /** The changes sent that are not settled, which every change is checked against before it is sent. */
  readonly ledger = new Ledger(
    () => {
      this.#settleShown();
      this.#changed();
    },
    conflicts,
    {
      entries: (listed) => this.#made(listed, listedPlans),
      gone: (entry) => pastBy(entry.touch, this.#today()),
    },
  );
  /**
   * The changes in Aula outside Komme/gå sent that are not settled: a window holds what it offers
   * by them, opened anew or not. A sick report is for its own day, and nothing is changed of it
   * once the day is gone.
   */
  readonly aula = new Ledger<AulaChange>(
    () => {
      this.#changed();
    },
    sameInAula,
    {
      entries: (listed) => this.#made(listed, listedAula),
      gone: (entry) => entry.on !== undefined && entry.on < this.#today(),
    },
  );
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
   * Takes what a card knows of whom a listed change is for, as `about` tells it when it is asked,
   * with the time zone of Home Assistant, whose days Aula Connect counts.
   */
  useAbout(about: () => CardAbout): void {
    this.#about = about;
  }

  // What the cards know of whom a listed change is for, where a card has told it.
  #listedAbout(): ListedAbout | undefined {
    const card = this.#about?.();
    return (
      card && {
        ...card,
        names: (entryId, childId) => this.names(entryId, childId),
        vacations: (childId) => this.#vacations.get(childId),
      }
    );
  }

  #made<C>(
    listed: readonly UnsettledChange[],
    make: (listed: readonly UnsettledChange[], about: ListedAbout) => C[],
  ): C[] {
    const about = this.#listedAbout();
    return about ? make(listed, about) : [];
  }

  // The day it is now in Home Assistant's time zone, as Aula Connect counts the days.
  #today(): Day {
    return dayOf(
      new Date(),
      this.#about?.().zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  }

  /**
   * Takes what Aula Connect lists as not settled through the entry `entryId`, as it comes; nothing
   * with `listed` undefined, as where it lists nothing.
   */
  listing(entryId: string, listed: readonly UnsettledChange[] | undefined): void {
    this.ledger.listing(entryId, listed);
    this.aula.listing(entryId, listed);
  }

  /** Takes a child's vacations as they were read, which a listed delete of one is told by. */
  vacationsRead(childId: number, vacations: readonly Vacation[]): void {
    if (JSON.stringify(this.#vacations.get(childId)) === JSON.stringify(vacations)) return;
    this.#vacations.set(childId, vacations);
    this.#changed();
  }

  /**
   * Settles every day gone by, as the day passes: the ledgers' entries and the records and series
   * deletes every day of which is gone by are forgotten, and a series saved or deleted that has
   * days left is moved to the first day from today it covers, so that nothing is kept on a day
   * gone by. What Aula Connect lists stays until it lists it no more.
   */
  passDay(): void {
    const today = this.#today();
    let changed = false;
    for (const [key, record] of [...this.#records]) {
      if (record.day >= today) continue;
      changed = true;
      const { touch } = record;
      if (touch && !pastBy(touch, today)) this.#records.set(key, moved(record, touch, today));
      else this.#records.delete(key);
    }
    for (const [key, each] of [...this.#deletes]) {
      if (each.day >= today) continue;
      changed = true;
      if (pastBy(seriesOf(each), today)) this.#deletes.delete(key);
      else this.#deletes.set(key, { ...each, day: firstDay(seriesOf(each), today) });
    }
    // An add is kept until it is settled, and then while times point to it.
    const pointed = new Set([...this.#records.values()].map((record) => record.add));
    for (const [id, add] of [...this.#adds])
      if (add.outcome !== undefined && !pointed.has(id)) this.#adds.delete(id);
    this.ledger.passDay();
    this.aula.passDay();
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
      .map((record) => this.#current(record))
      .sort((a, b) => a.day.localeCompare(b.day) || Number(isSeries(a)) - Number(isSeries(b)));
  }

  /**
   * Returns every change not settled and every record of a day not done, the soonest day first
   * and the names last: a record of a day; a name's add, on each record of the times it holds
   * back, or alone where it holds none and may have been done; a series delete; or else the
   * ledger's entry not confirmed, one for each change sent. A change on its way is told by the
   * record or the delete that holds it; a name's only by the window that sends it.
   */
  pending(today: Day): PendingItem[] {
    const items: PendingItem[] = [];
    const held = new Set<string>();
    const shown = new Set<number>();
    for (const record of this.all(today)) {
      const add = record.heldBy;
      if (add) {
        shown.add(add.id);
        items.push(addItem(add, record));
        continue;
      }
      // A change settled holds nothing: the same change sent again is told by itself.
      if (RECORD_STATUS[record.status] !== "failed") held.add(JSON.stringify(record.sent));
      const [entry] = record.sent ? this.ledger.of(record.sent) : [];
      const touch = entry?.touch ?? { kind: "day", day: record.day, planId: null };
      items.push({
        id: `record|${storeKey(record)}`,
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
    for (const add of this.#adds.values()) {
      const view = this.#withHeld(add);
      if (!addUnsure(view)) continue;
      held.add(JSON.stringify(add.sent));
      if (!shown.has(add.id)) items.push(addItem(view, undefined));
    }
    for (const each of this.#deletesOn(today)) {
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
    // The changes the ledger alone holds, and for a while what reading one back found once it was
    // listed no more.
    const found = new Map<string, PendingItem>();
    const ledger = [
      ...this.ledger.unsettled().map((entry) => ({ entry, result: undefined })),
      ...this.ledger.said(),
    ];
    for (const { entry, result } of ledger) {
      const key = JSON.stringify(entry.sent);
      if (held.has(key) || found.has(key)) continue;
      const item = itemOf(entry, today);
      found.set(
        key,
        result === undefined
          ? item
          : { ...item, id: `found|${key}`, status: "failed", found: result },
      );
    }
    // The names, with no day, come last.
    return [...items, ...found.values()].sort((a, b) => (a.day ?? "~").localeCompare(b.day ?? "~"));
  }

  /**
   * Reads back the change `sent`, sending nothing, and settles everything that holds it by what
   * it does: found done, a name added is remembered, a name deleted is forgotten, and a day saved
   * or a series saved or deleted is forgotten with the days of it kept; found not done, it may be
   * sent again; else it stays not confirmed. Where the plans settled it as done while it was read
   * back, it is done, whatever the answer.
   */
  async readBack(sent: ChangeMessage, callWS: CallWS): Promise<CheckResult> {
    const message = JSON.stringify(sent);
    const holds = (each: { readonly sent: ChangeMessage | undefined }): boolean =>
      JSON.stringify(each.sent) === message;
    // What holds the change is found anew once the answer has come, as a day may pass meanwhile
    // and move a series to another day.
    const records = (): PlanRecord[] => [...this.#records.values()].filter(holds);
    const deletes = (): DeleteRecord[] => [...this.#deletes.values()].filter(holds);
    const adds = (): KeptAdd[] =>
      [...this.#adds.values()].filter((add) => holds(add) && add.outcome === undefined);
    this.#reading.set(message, false);
    const check = this.ledger.checking(sent);
    for (const record of records()) this.set({ ...record, status: "checking" });
    for (const each of deletes())
      this.setDeleting(each.child, each.planId, { ...each, status: "checking" });
    const found = await checkChange(callWS, sent, check.listing);
    const { result } = found;
    const meanwhile = this.#reading.get(message);
    this.#reading.delete(message);
    // Settled meanwhile, as the plans showed it done: the late answer changes and says nothing.
    if (meanwhile === true) return "done";
    // What was read back is remembered from the change as it was held when it was asked, as Aula
    // Connect's list may drop it before the answer comes.
    if (result === "done") this.#found(sent, check.held);
    this.ledger.checked(check, found);
    // Found done, an add is settled with its entries; not done, it is settled here; and not
    // confirmed, the ledger tells it so, now with no lost connection to say.
    for (const add of adds())
      this.#adds.set(
        add.id,
        result === "unknown"
          ? { ...add, lost: false, refusal: undefined }
          : { ...add, outcome: "notSent", notDone: true, lost: false, refusal: undefined },
      );
    this.#changed();
    for (const record of records()) this.#settleRecord(record, result);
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

  // Settles the change `sent` as done, whole, sending nothing: what it did is remembered for every
  // child of the entries `held`, and an add of it kept is done. Seen done in the plans, its
  // entries are forgotten; read back, the ledger is left as it is.
  #found(sent: ChangeMessage, held?: readonly Pending[]): void {
    const message = JSON.stringify(sent);
    if (this.#reading.has(message)) this.#reading.set(message, true);
    for (const entry of held ?? this.ledger.of(sent)) this.#done(entry, sent);
    for (const add of this.#adds.values())
      if (JSON.stringify(add.sent) === message && add.outcome === undefined)
        this.#adds.set(add.id, { ...add, outcome: "done", lost: false });
    if (!held) this.ledger.settled(sent);
  }

  #done(entry: Pending, sent: ChangeMessage): void {
    const { touch, entryId, childId } = entry;
    if (touch.kind === "name") {
      if (entry.action === "pickup/add") this.addName(entryId, [childId], touch.name);
      else this.nameDeleted(entryId, childId, Number(sent.pickup_id), touch.name);
    } else if (touch.kind === "series")
      this.#forgetCovered(childId, touch.day, (day) =>
        seriesCovers(touch.repeat, touch.to, touch.day, day),
      );
  }

  #settleRecord(record: PlanRecord, result: CheckResult): void {
    if (result === "done") {
      this.forget(record);
      return;
    }
    const settled = { checked: result, lost: false } as const;
    if (result === "unknown") this.set({ ...record, ...settled, status: "unknown" });
    else this.set({ ...record, ...settled, status: "notSent", reason: "notDone", sent: undefined });
  }

  /** Returns a child's record of a day: the day's own, else a series' shown on it. */
  get(child: Child, day: Day): PlanRecord | undefined {
    const shown = [...this.#records.values()].filter(
      (record) => record.child.child_id === child.child_id && record.day === day,
    );
    const found = shown.find((record) => !isSeries(record)) ?? shown[0];
    return found && this.#current(found);
  }

  /**
   * Keeps a child's record: of its day, or of the series it saves, in place of the record of the
   * same series wherever a day passing moved it.
   */
  set(record: PlanRecord): void {
    this.#records.set(storeKey(record), stored(record));
    this.#changed();
  }

  /** Changes a child's record of a day, where it has one, kept anew by what it then touches. */
  update(child: Child, day: Day, change: Partial<PlanRecord>): void {
    const record = this.get(child, day);
    if (!record) return;
    this.#records.delete(storeKey(record));
    this.set({ ...record, ...change });
  }

  /** Forgets a child's record of a day. */
  delete(child: Child, day: Day): void {
    const record = this.get(child, day);
    if (record) this.forget(record);
  }

  /** Forgets a record: of its day, or of the series it saves, wherever it was moved. */
  forget(record: PlanRecord): void {
    this.#records.delete(storeKey(record));
    this.#changed();
  }

  /** Forgets a child's records of `from` and the days after it that `covers` tells it covers. */
  deleteCovered(child: Child, from: Day, covers: (day: Day) => boolean): void {
    this.#forgetCovered(child.child_id, from, covers);
  }

  #forgetCovered(childId: number, from: Day, covers: (day: Day) => boolean): void {
    for (const [key, record] of [...this.#records])
      if (record.child.child_id === childId && record.day >= from && covers(record.day))
        this.#records.delete(key);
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

  // The series deletes with a day from `today` on, each shown on the first of them.
  #deletesOn(today: Day): DeleteRecord[] {
    return this.deletes().flatMap((each) => {
      if (each.day >= today) return [each];
      return pastBy(seriesOf(each), today)
        ? []
        : [{ ...each, day: firstDay(seriesOf(each), today) }];
    });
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
    for (const childId of childIds)
      this.#added.set(nameKey(entryId, childId, name), { id: null, name: name.trim() });
  }

  // Times that waited for a name are held back by its add while they still name it and the add is
  // not confirmed, or the child lacks the name, however that came: never added, or deleted since;
  // once the child has it, however it came, they are only not sent. It is worked out at each read
  // and never kept.
  #current(record: PlanRecord): PlanRecord {
    const add = record.add === undefined ? undefined : this.#adds.get(record.add);
    if (!add || !namesIt(record.values, add.name)) return record;
    if (this.#holds(record, add)) return { ...record, heldBy: this.#withHeld(add) };
    return { ...record, reason: "nameAdded" };
  }

  #holds(record: PlanRecord, add: KeptAdd): boolean {
    return (
      record.add === add.id &&
      namesIt(record.values, add.name) &&
      // An add not confirmed is settled only whole, so what the plans show of one child does not
      // tell it apart.
      (addUnsure({ status: this.#statusOf(add) }) ||
        !hasName(this.names(add.entryId, record.child.child_id), add.name))
    );
  }

  // The children of an add whose times, on whatever day, it holds back now.
  #withHeld(add: KeptAdd): NameAdd {
    const records = [...this.#records.values()];
    const held = add.children.filter((child) =>
      records.some(
        (record) => record.child.child_id === child.child_id && this.#holds(record, add),
      ),
    );
    const status = this.#statusOf(add);
    const where =
      status === "unknown" || status === "checking"
        ? ({ status, sent: add.sent } as const)
        : ({ status, sent: undefined } as const);
    return { ...add, ...where, held, hidden: this.#hiddenAdds.has(add.id) };
  }

  #statusOf(add: KeptAdd): AddStatus {
    if (add.outcome) return add.outcome;
    const [entry] = this.ledger.of(add.sent);
    return entry ? entry.status : "sending";
  }

  /**
   * Keeps a new add of a name, for `children` in the children's bar's order, before it is sent, and
   * returns its id, for the times that wait for it to point to. It is kept until it is settled, and
   * then while times point to it.
   */
  newAdd(add: NewAdd): number {
    this.#lastAdd += 1;
    this.#adds.set(this.#lastAdd, { ...add, id: this.#lastAdd });
    return this.#lastAdd;
  }

  /** Settles an add by how its sending went; one not confirmed is left for the ledger to tell. */
  settleAdd(
    id: number,
    change: Partial<Pick<KeptAdd, "outcome" | "notDone" | "lost" | "waits" | "refusal">>,
  ): void {
    const add = this.#adds.get(id);
    if (add) this.#adds.set(id, { ...add, ...change });
    this.#changed();
  }

  /**
   * Tells where an add stands, or undefined where it is no longer kept: settled, with no time
   * pointing to it.
   */
  addStatus(id: number): AddStatus | undefined {
    const add = this.#adds.get(id);
    return add && this.#statusOf(add);
  }

  /**
   * Remembers that `name`, Aula's `pickupId`, was deleted as one who may collect a child of an
   * entry, which takes back an add of it sent before.
   */
  nameDeleted(entryId: string, childId: number, pickupId: number, name: string): void {
    this.#deletedNames.add(idKey(entryId, childId, pickupId));
    this.#added.delete(nameKey(entryId, childId, name));
  }

  /**
   * Returns the names the family added who may collect a child of an entry, as far as the card
   * knows Aula has them: those its plans list but for the ones deleted since, and those added
   * since that the plans do not list yet.
   */
  names(entryId: string, childId: number): readonly PickupName[] {
    const kept = (this.#listed.get(childKey(entryId, childId)) ?? []).filter(
      (item) => !this.#deletedNames.has(idKey(entryId, childId, item.id)),
    );
    const prefix = `${childKey(entryId, childId)}|`;
    const added = [...this.#added]
      .filter(([key, item]) => key.startsWith(prefix) && !hasName(kept, item.name))
      .map(([, item]) => item);
    return [...kept, ...added];
  }

  /**
   * Brings what is remembered of the names up to the plans the store holds of every child listed,
   * hidden ones as well, so that nothing is remembered against what Aula lists.
   */
  plansCame(snapshot: StoreSnapshot): void {
    for (const child of snapshot.children.list ?? []) {
      const data = plansFor(snapshot, child)?.data;
      if (data) this.listed(child.entry_id, child.child_id, data.pickup.others);
    }
  }

  /**
   * Takes the names the plans of a child of an entry list, `others`, as they come: a name deleted
   * is forgotten once they no longer list its id, and a name added once they list it under an id
   * not deleted.
   */
  listed(entryId: string, childId: number, others: readonly Listed[]): void {
    this.#listed.set(childKey(entryId, childId), others);
    const ids = new Set(others.map((other) => idKey(entryId, childId, other.id)));
    const prefix = `${childKey(entryId, childId)}|`;
    for (const key of [...this.#deletedNames])
      if (key.startsWith(prefix) && !ids.has(key)) this.#deletedNames.delete(key);
    const kept = others.filter(
      (other) => !this.#deletedNames.has(idKey(entryId, childId, other.id)),
    );
    for (const [key, item] of [...this.#added])
      if (key.startsWith(prefix) && hasName(kept, item.name)) this.#added.delete(key);
    this.#settleShown();
  }

  // What the plans show settles a change of a name not confirmed only whole, however it was sent,
  // as the plans or the ledger change: an add once every child it was sent for has the name, a
  // delete once the plans of every child it was sent for are known and no plans of the entry list
  // its id. Shown for some children alone, it stays not confirmed for all of them.
  #settleShown(): void {
    const changes = new Map<string, { name: string; entries: Unsettled[] }>();
    for (const entry of this.ledger.unsettled()) {
      const { touch } = entry;
      if (touch.kind !== "name") continue;
      const key = JSON.stringify(entry.sent);
      const found = changes.get(key);
      if (found) found.entries.push(entry);
      else changes.set(key, { name: touch.name, entries: [entry] });
    }
    const ids = (entryId: string): Set<number> =>
      new Set(
        [...this.#listed]
          .filter(([key]) => key.startsWith(`${entryId}|`))
          .flatMap(([, others]) => others.map((other) => other.id)),
      );
    // Each child's part is told by the plans of the entry its day is read through.
    for (const { name, entries } of changes.values()) {
      const [{ sent, action }] = entries as [Unsettled, ...Unsettled[]];
      if (
        action === "pickup/add"
          ? entries.every((entry) => hasName(this.names(entry.entryId, entry.childId), name))
          : entries.every(
              (entry) =>
                this.#listed.has(childKey(entry.entryId, entry.childId)) &&
                !ids(entry.entryId).has(Number(sent.pickup_id)),
            )
      )
        this.#found(sent);
    }
  }

  /** Hides changes from the snackbar, leaving them where they are shown. */
  hide(items: readonly PendingItem[]): void {
    for (const { holder } of items)
      if (holder.kind === "record") this.set({ ...holder.record, hidden: true });
      else if (holder.kind === "add") {
        this.#hiddenAdds.add(holder.add.id);
        this.#changed();
      } else if (holder.kind === "delete")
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

// The item of a change the ledger alone holds.
function itemOf(entry: Unsettled, today: Day): PendingItem {
  const { touch } = entry;
  return {
    id: `change|${JSON.stringify(entry.sent)}`,
    action: entry.action,
    childId: entry.childId,
    touch,
    status: entry.status,
    day: touch.kind === "name" ? undefined : firstDay(touch, today),
    hidden: entry.hidden === true,
    sent: entry.sent,
    holder: { kind: "entry", entry },
  };
}

// A name's add as an item, shown on `record`, the times it holds back, where it holds any.
function addItem(add: NameAdd, record: PlanRecord | undefined): PendingItem {
  return {
    id: `add|${String(add.id)}|${record ? storeKey(record) : ""}`,
    action: "pickup/add",
    childId: (record?.child ?? add.children[0]).child_id,
    touch: { kind: "name", name: add.name },
    status: ADD_STATUS[add.status],
    day: record?.day,
    hidden: add.hidden,
    sent: add.sent,
    holder: { kind: "add", add, record },
  };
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
