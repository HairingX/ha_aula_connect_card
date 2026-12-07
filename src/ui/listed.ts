/**
 * The changes of Komme/gå Aula Connect lists as not settled, as its ledger holds them: each made
 * the change the cards would make of the same command and arguments, so that a window offering it
 * holds it, and a listed change sent from here is held once; what the cards have read tells the
 * rest, as the series a save is of.
 *
 * @packageDocumentation
 */

import { ChangeFailed, type ChangeMessage } from "../core/api.ts";
import type { Child, Day, PlanDay, PlanRepeat, UnsettledChange } from "../core/types.ts";
import { inSeries } from "../model/plans.ts";
import {
  deleteChange,
  nameChange,
  nameDeleteChange,
  saveChange,
  type Change,
  type Keyed,
  type Listed,
  type ListedChild,
} from "./ledger.ts";
import type { PickupName } from "./records.ts";
import { sameKey } from "./same.ts";

/** What the cards know of whom a listed change is for. */
export interface ListedAbout {
  /** The children listed to the user, by every entry. */
  readonly children: readonly Child[];
  /** Names a child as it is shown. */
  readonly name: (child: Child) => string;
  /** Home Assistant's time zone, whose days Aula Connect counts, as of a sick report. */
  readonly zone: string;
  /** The names who collect a child of an entry, as the card knows them. */
  readonly names: (entryId: string, childId: number) => readonly PickupName[];
  /** The days of a child's coming and going that were read, through any entry. */
  readonly days: (childId: number) => readonly PlanDay[];
}

function num(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function dayOrNull(value: unknown): Day | null {
  return typeof value === "string" ? value : null;
}

/** Returns the message a listed change was sent as. */
export function listedMessage(listed: UnsettledChange): ChangeMessage {
  return { ...listed.arguments, type: `aula_connect/${listed.change}` };
}

// The children a listed change is for, with their names.
function namesFor(listed: UnsettledChange, about: ListedAbout): ListedChild[] {
  return listed.children.map((id) => {
    const child = about.children.find((each) => each.child_id === id);
    return { id, name: child ? about.name(child) : "" };
  });
}

// The entry a child's day is read through, which holds what is listed of the child; `listed`
// for a child the user is listed no entry of.
function readingOf(about: ListedAbout, childId: number, listed: unknown): string {
  return about.children.find((child) => child.child_id === childId)?.entry_id ?? str(listed);
}

// A listed change as it is held: through the entry its first child's day is read through, where
// it is a child's.
function heldOf(listed: UnsettledChange, about: ListedAbout): UnsettledChange {
  const [first] = listed.children;
  const args = listed.arguments;
  return first === undefined
    ? listed
    : { ...listed, arguments: { ...args, entry_id: readingOf(about, first, args.entry_id) } };
}

// The entry a ledger holds of a listed change: on its way, or not confirmed, or read back now.
function pendingOf<C extends Keyed>(
  listed: UnsettledChange,
  change: C,
  sent: ChangeMessage,
  about: ListedAbout,
): Listed<C> {
  const keyed = {
    ...change,
    unsettledId: listed.id,
    listedFor: namesFor(listed, about),
    untold: listed.untold,
  };
  return listed.status === "sending"
    ? { ...keyed, status: "sending", sent: undefined }
    : {
        ...keyed,
        status: listed.status,
        sent,
        error: new ChangeFailed({ code: "unknown", message: "" }, sent, false),
      };
}

const REPEATS: readonly PlanRepeat[] = ["never", "weekly", "every_2_weeks"];

// A listed change of Komme/gå, for each child it is for, made as the cards make it, with what they
// read of the child's plans.
function planChanges(listed: UnsettledChange, about: ListedAbout): Change[] {
  const args = listed.arguments;
  const entryId = str(args.entry_id);
  const childId = num(args.child_id);
  const days = about.days(childId);
  switch (listed.change) {
    case "plan/save": {
      const date = str(args.date);
      const repeat = REPEATS.find((known) => known === args.repeat) ?? "never";
      const plan = days.find((day) => day.date === date)?.plan ?? null;
      return [
        saveChange(entryId, childId, { date, repeat, repeat_to: dayOrNull(args.repeat_to) }, plan),
      ];
    }
    case "plan/delete_repeat": {
      const id = num(args.plan_id);
      // A series not read is taken to cover every week from the day on.
      const series = days
        .map((day) => day.plan)
        .find((plan) => inSeries(plan) && plan.id === id) ?? {
        id,
        repeat: "weekly",
        repeat_to: null,
      };
      return [deleteChange(entryId, childId, { ...series, id }, str(args.date))];
    }
    case "pickup/add":
      return listed.children.map((id) =>
        nameChange(readingOf(about, id, entryId), id, str(args.name)),
      );
    case "pickup/delete":
      // The name is told by the children's lists of who collects, where it is in one.
      return listed.children.flatMap((id) => {
        const through = readingOf(about, id, entryId);
        const name = about.names(through, id).find((each) => each.id === num(args.pickup_id))?.name;
        return name === undefined ? [] : [nameDeleteChange(through, id, name)];
      });
    default:
      return [];
  }
}

/** Returns the changes of Komme/gå among `listed`, as its ledger holds them, one for each child. */
export function listedPlans(listed: readonly UnsettledChange[], about: ListedAbout): Listed[] {
  return listed.flatMap((listing) => {
    const each = heldOf(listing, about);
    const sent = listedMessage(each);
    return planChanges(each, about).map((change) =>
      pendingOf(each, { ...change, same: sameKey(sent) }, sent, about),
    );
  });
}
