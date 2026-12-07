/**
 * Reading back a change of Komme/gå's times that went without a good answer, sending nothing, and
 * telling a day not confirmed from one not saved.
 *
 * @packageDocumentation
 */

import {
  ChangeFailed,
  errorCode,
  mayHaveGone,
  refusalOf,
  refusalText,
  type ChangeMessage,
  type CheckResult,
  type Refusal,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { TextKey } from "../core/i18n.ts";
import { formatWeekdayShortDate } from "../core/dates.ts";
import { PLAN_LOCKS, type CallWS, type Child, type PlanLock } from "../core/types.ts";
import type { Action, Partly, Unsettled } from "./ledger.ts";
import { seriesCovers } from "../model/presence.ts";
import { foundText as foundWords } from "./outcome.ts";
import { dayWord, joinSentences, possessive } from "./plan-lines.ts";
import { listOf } from "./primitives.ts";
import {
  addUnsure,
  recordKey,
  type DeleteRecord,
  type FailReason,
  type NameAdd,
  type PlanRecord,
  type PendingItem,
  type PlanRecords,
  type RecordStatus,
} from "./records.ts";

/**
 * Says what reading back a change Aula Connect still lists found of the children of the login it
 * was read through; of a change of the login's own, as any change found.
 */
export function partlyText(partly: readonly Partly[], ctx: ViewContext): string {
  const { t } = ctx;
  return joinSentences(
    partly.map(({ result, names }) =>
      names.length === 0
        ? foundWords(result, t)
        : t(result === "done" ? "kgFoundDoneFor" : "kgFoundNotDoneFor", {
            names: listOf(names, ctx),
          }),
    ),
  );
}

/** How a change of Komme/gå's failed. */
export interface Failure {
  /** The error's code; undefined for one without. */
  readonly code: string | undefined;
  /** The error's message, as Aula Connect wrote it. */
  readonly message: string;
  /** The change as it was sent, where no answer came and it may have been done; else undefined. */
  readonly unsure: ChangeMessage | undefined;
  /** Whether the connection to Home Assistant was down before it was sent, or lost after. */
  readonly lost: boolean;
  /** How Aula Connect refused it before sending anything to Aula, where it did. */
  readonly refusal: Refusal | undefined;
}

/** Returns how a change failed with `error`. */
export function failureOf(error: unknown): Failure {
  const message = error instanceof Error ? error.message : String(error);
  const refusal = refusalOf(error);
  if (!(error instanceof ChangeFailed))
    return { code: errorCode(error), message, unsure: undefined, lost: false, refusal };
  const unsure = mayHaveGone(error);
  return {
    code: error.code,
    message,
    unsure: unsure ? error.sent : undefined,
    lost: error.lost || error.unsent,
    refusal,
  };
}

/** Returns why a change of Komme/gå was not done, or is held, by how it failed, where it says. */
export function reasonOf(failure: Failure): FailReason | undefined {
  return failure.refusal ?? (failure.code === "not_done" ? "notDone" : undefined);
}

// Aula Connect tells a day it keeps from being planned, and a time outside the institution's
// hours, only by the message of its `invalid_format`.
const LOCKED = /cannot be planned \((past|weekend|vacation|closed|too_far)\)/;
const OUTSIDE = "outside the institution's hours";

/** Returns why Aula Connect said a day cannot be planned, where it said so. */
export function lockOf(failure: Failure): PlanLock | undefined {
  if (failure.code !== "invalid_format") return undefined;
  const found = LOCKED.exec(failure.message)?.[1];
  return PLAN_LOCKS.find((lock) => lock === found);
}

/**
 * Returns where a child's day stands after its save failed: not confirmed; not sent, or found not
 * done, which is offered again; outside the institution's hours; a day that cannot be planned; or
 * refused.
 */
export function failedStatus(failure: Failure): RecordStatus {
  if (failure.unsure) return "unknown";
  if (failure.lost || failure.code === "home_assistant_error" || failure.code === "not_done")
    return "notSent";
  if (lockOf(failure)) return "locked";
  return failure.code === "invalid_format" && failure.message.includes(OUTSIDE)
    ? "outside"
    : "refused";
}

/**
 * Says a name's add, the same wherever it is shown, each child named by `name`: one that may have
 * been done for every child it was sent for; one not done, or done and deleted since, for the
 * children whose times it holds back now.
 */
export function nameAddText(
  add: NameAdd,
  name: (child: Child) => string,
  ctx: ViewContext,
): string {
  const unsure = addUnsure(add);
  const words = {
    who: add.name,
    names: listOf((unsure ? add.children : add.held).map(name), ctx),
  };
  if (add.refusal !== undefined) return refusalText(add.refusal, ctx.t);
  if (unsure) return ctx.t(add.lost ? "kgPickupLost" : "kgPickupUnknown", words);
  return ctx.t(
    add.status === "done"
      ? "kgPickupGone"
      : add.waits
        ? "kgPickupWaits"
        : add.lost
          ? "kgPickupOffline"
          : add.notDone
            ? "kgPickupNotDone"
            : "kgPickupNotSent",
    words,
  );
}

/**
 * Says why a record's times were not saved, `name` the child as it is shown: by why it was not
 * done, or as another change not settled, the connection down, or Aula not reached.
 */
export function notSentText(record: PlanRecord, name: string, ctx: ViewContext): string {
  const { t } = ctx;
  const owner = possessive(name, ctx);
  if (record.reason === "notWritten") return refusalText("notWritten", t);
  if (record.reason === "notDone") return t("kgCheckedNotDone", { name: owner });
  if (record.reason === "nameAdded")
    return t("kgNameAddedNotSent", { name, owner, who: record.values.who.trim() });
  if (record.reason === "stopped") return t("kgTimesNotSent", { name, owner });
  if (record.reason === "moved")
    return t("kgMovedNotSent", {
      name,
      owner,
      day: formatWeekdayShortDate(record.day, ctx.language),
    });
  return t(record.waits ? "kgWaitsFor" : record.lost ? "kgNotSentOffline" : "kgNotSentFor", {
    name,
    owner,
  });
}

const NAME_FOUND = {
  done: "kgNameAdded",
  not_done: "kgNameNotAdded",
  unknown: "kgNotConfirmed",
} as const;

/**
 * Reads back a record's change, sending nothing, and says what it found: a time saved after all
 * is settled and lit up; one not saved can be sent again; a name who collects found added lets the
 * times be sent of every child it was added for. `name` names a child as it is shown.
 */
export async function checkRecord(
  records: PlanRecords,
  record: PlanRecord,
  callWS: CallWS,
  ctx: ViewContext,
  name: (child: Child) => string,
): Promise<CheckResult | undefined> {
  const { sent } = record;
  if (!sent) return undefined;
  const { t } = ctx;
  const result = await records.readBack(sent, callWS);
  const shown = name(record.child);
  if (result === "done") {
    const text = t("kgSavedFor", { names: shown, day: dayWord(record.day, ctx) });
    records.saved(new Set([recordKey(record.child, record.day)]), text);
    records.say(text);
    return result;
  }
  records.say(
    t(result === "not_done" ? "kgCheckedNotDone" : "kgStillUnknown", {
      name: possessive(shown, ctx),
    }),
  );
  return result;
}

/**
 * Settles a series deleted from its day: forgets the delete and the days of the series Komme/gå
 * kept from then on, lights the day up, and says it, saying too where Aula answered with an error
 * though it was deleted. `name` names a child as it is shown.
 */
export function deletedSeries(
  records: PlanRecords,
  deleted: Pick<DeleteRecord, "child" | "planId" | "plan" | "day">,
  afterError: boolean,
  ctx: ViewContext,
  name: (child: Child) => string,
): void {
  const { t } = ctx;
  const { child, plan, day } = deleted;
  records.setDeleting(child, deleted.planId, undefined);
  records.deleteCovered(child, day, (other) =>
    seriesCovers(plan.repeat, plan.repeat_to, day, other),
  );
  const text = [
    t("kgDeleted", {
      name: possessive(name(child), ctx),
      day: formatWeekdayShortDate(day, ctx.language),
    }),
    afterError ? t("doneAfterError", { what: t("afterRepeatDeleted") }) : "",
  ]
    .filter(Boolean)
    .join(" ");
  records.saved(new Set([recordKey(child, day)]), text);
  records.say(text);
}

/**
 * Reads back a series delete not confirmed, sending nothing: found done, it is settled; found not
 * done, it is forgotten, to be sent again; else it stays not confirmed. `name` names a child as it
 * is shown.
 */
export async function checkDelete(
  records: PlanRecords,
  pending: DeleteRecord,
  callWS: CallWS,
  ctx: ViewContext,
  name: (child: Child) => string,
): Promise<CheckResult | undefined> {
  if (pending.status !== "unknown" || !pending.sent) return undefined;
  const result = await records.readBack(pending.sent, callWS);
  if (result === "done") deletedSeries(records, pending, false, ctx, name);
  else
    records.say(
      result === "not_done"
        ? ctx.t("kgDeleteNotDone")
        : ctx.t("kgDeleteStillUnknown", { name: possessive(name(pending.child), ctx) }),
    );
  return result;
}

/**
 * Returns what is said of a change shown, by what it does and what it touches: a day not saved or
 * not confirmed by the child and the day, a series by the first day it covers from today, a series
 * delete by the child, a name by the name. `name` names a child as it is shown.
 */
export function itemText(
  item: PendingItem,
  ctx: ViewContext,
  name: (child: Child) => string,
): string {
  const { t } = ctx;
  const { holder, touch } = item;
  if (holder.kind === "delete")
    return t(unsureDelete(holder.delete), { name: possessive(name(holder.delete.child), ctx) });
  if (holder.kind === "entry") {
    if (item.found) return foundText(holder.entry, item.found, ctx);
    const said =
      touch.kind === "name"
        ? t(item.action === "pickup/add" ? "kgNameAddUnknown" : "kgNameDeleteUnknown", {
            who: touch.name,
          })
        : t("kgChangeUnknown");
    const { partly } = holder.entry;
    return partly ? joinSentences([partlyText(partly, ctx), said]) : said;
  }
  if (holder.kind === "add") return nameAddText(holder.add, name, ctx);
  const { record } = holder;
  const shown = name(record.child);
  if (!unsure(record))
    return t("kgSnackNotSaved", {
      what: t("kgNamedDay", { name: shown, day: dayWord(record.day, ctx) }),
    });
  return touch.kind === "series"
    ? t("kgSeriesUnknown", {
        name: possessive(shown, ctx),
        day: formatWeekdayShortDate(record.day, ctx.language),
      })
    : t("kgSnackUnknown", { name: possessive(shown, ctx), day: dayWord(record.day, ctx) });
}

/** Returns what is said of a change not confirmed, as its item in the list says it. */
export function pendingText(
  records: PlanRecords,
  entry: Unsettled,
  ctx: ViewContext,
  name: (child: Child) => string,
): string {
  const message = JSON.stringify(entry.sent);
  // One change held by several children's records is said once.
  const texts = records
    .pending(ctx.today)
    .filter((item) => JSON.stringify(item.sent) === message)
    .map((item) => itemText(item, ctx, name));
  return [...new Set(texts)].join(" ");
}

const FOUND: Readonly<Record<Action, Readonly<Record<CheckResult, TextKey>>>> = {
  "pickup/add": NAME_FOUND,
  "pickup/delete": {
    done: "kgNameDeleted",
    not_done: "kgNameNotDeleted",
    unknown: "kgNameStillDeleteUnknown",
  },
  "plan/save": {
    done: "kgChangeDone",
    not_done: "kgChangeNotDone",
    unknown: "kgChangeStillUnknown",
  },
  "plan/delete_repeat": {
    done: "kgChangeDone",
    not_done: "kgChangeNotDone",
    unknown: "kgChangeStillUnknown",
  },
};

/** Returns what is said of what reading back a change found, in the change's own words. */
export function foundText(entry: Unsettled, result: CheckResult, ctx: ViewContext): string {
  const { touch } = entry;
  return ctx.t(FOUND[entry.action][result], { who: touch.kind === "name" ? touch.name : "" });
}

/**
 * Reads back a change of the list not confirmed, sending nothing, and says what it found in its
 * own words: a day's or a series delete's as the record or the delete that holds it says it, any
 * other's by what it does. Reads nothing where it is read back now, or settled. `name` names a
 * child as it is shown.
 */
export async function checkItem(
  records: PlanRecords,
  item: PendingItem,
  callWS: CallWS,
  ctx: ViewContext,
  name: (child: Child) => string,
): Promise<CheckResult | undefined> {
  const { holder } = item;
  if (holder.kind === "record") return checkRecord(records, holder.record, callWS, ctx, name);
  if (holder.kind === "add") return checkAdd(records, holder.add, callWS, ctx);
  if (holder.kind === "delete") return checkDelete(records, holder.delete, callWS, ctx, name);
  return readChange(records, holder.entry, callWS, ctx);
}

/**
 * Reads back a name's add not confirmed, sending nothing, and says what it found: found added, the
 * times it held back may be sent. Reads nothing where it is read back now, or settled.
 */
export async function checkAdd(
  records: PlanRecords,
  add: NameAdd,
  callWS: CallWS,
  ctx: ViewContext,
): Promise<CheckResult | undefined> {
  if (add.status !== "unknown") return undefined;
  const result = await records.readBack(add.sent, callWS);
  // Save sends times only where the add held some back as it was read back.
  const done = add.held.length > 0 ? "kgPickupChecked" : "kgNameAdded";
  records.say(ctx.t(result === "done" ? done : NAME_FOUND[result], { who: add.name }));
  return result;
}

// Reads back a change by what it does alone, and says what it found.
async function readChange(
  records: PlanRecords,
  entry: Unsettled,
  callWS: CallWS,
  ctx: ViewContext,
): Promise<CheckResult> {
  const result = await records.readBack(entry.sent, callWS);
  records.say(foundText(entry, result, ctx));
  return result;
}

/**
 * Reads back a change not confirmed, sending nothing, wherever it was made: a name's by the name,
 * any other's as its item in the list where one holds it, else by what it does. Nothing where it
 * is read back now, or settled. `name` names a child as it is shown.
 */
export async function checkPending(
  records: PlanRecords,
  entry: Unsettled,
  callWS: CallWS,
  ctx: ViewContext,
  name: (child: Child) => string,
): Promise<CheckResult | undefined> {
  // A second tap before the first is drawn finds it read back already.
  if (!records.ledger.of(entry.sent).some((each) => each.status === "unknown")) return undefined;
  const message = JSON.stringify(entry.sent);
  const item = records
    .pending(ctx.today)
    .find((each) => each.status === "unknown" && JSON.stringify(each.sent) === message);
  return entry.touch.kind === "name" || !item
    ? readChange(records, entry, callWS, ctx)
    : checkItem(records, item, callWS, ctx, name);
}

/** Returns what is said of a series delete not confirmed: lost, still unknown once read back, or unknown. */
export function unsureDelete(record: Pick<DeleteRecord, "lost" | "checked" | "refusal">): TextKey {
  if (record.lost) return "kgDeleteLost";
  if (record.refusal === "unsettled" && !record.checked) return "changeUnsettled";
  return record.checked ? "kgDeleteStillUnknown" : "kgDeleteUnknown";
}

const UNSURE = new Set(["unknown", "checking"]);

/** Tells whether a record is not confirmed rather than not saved. */
export function unsure(record: PlanRecord): boolean {
  return UNSURE.has(record.status);
}
