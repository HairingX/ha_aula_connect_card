/**
 * Reading back a change of Komme/gå's times that went without a good answer, sending nothing, and
 * telling a day not confirmed from one not saved.
 *
 * @packageDocumentation
 */

import {
  ChangeFailed,
  checkChange,
  errorCode,
  type ChangeMessage,
  type CheckResult,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { TextKey } from "../core/i18n.ts";
import { formatWeekdayShortDate } from "../core/dates.ts";
import { PLAN_LOCKS, type CallWS, type Child, type PlanLock } from "../core/types.ts";
import { seriesCovers } from "../model/presence.ts";
import { dayWord, possessive } from "./plan-lines.ts";
import {
  recordKey,
  type DeleteRecord,
  type PlanRecord,
  type PlanRecords,
  type RecordStatus,
  type UnsureName,
} from "./records.ts";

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
}

/** Returns how a change failed with `error`. */
export function failureOf(error: unknown): Failure {
  const message = error instanceof Error ? error.message : String(error);
  if (!(error instanceof ChangeFailed))
    return { code: errorCode(error), message, unsure: undefined, lost: false };
  const unsure = error.code === "unknown" || error.lost;
  return {
    code: error.code,
    message,
    unsure: unsure ? error.sent : undefined,
    lost: error.lost || error.unsent,
  };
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

/** Returns who a record's name who collects is and whom for, the child's `name` where not told. */
export function pickupWords(record: PlanRecord, name: string): { who: string; names: string } {
  return { who: record.pickup ?? "", names: record.pickupFor ?? name };
}

const NAME_FOUND = {
  done: "kgNameAdded",
  not_done: "kgNameNotAdded",
  unknown: "kgNotConfirmed",
} as const;

/**
 * Reads back a record's change, sending nothing: a time saved after all is settled; one not
 * saved can be sent again; a name who collects found added lets the times be sent of every child
 * it was added for. `name` names a child as it is shown.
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
  const pickup = record.status === "pickupUnknown";
  const message = JSON.stringify(sent);
  const round = pickup
    ? records
        .all(ctx.today)
        .filter(
          (each) =>
            each.day === record.day &&
            each.status === "pickupUnknown" &&
            JSON.stringify(each.sent) === message,
        )
    : [record];
  for (const each of round) records.update(each.child, each.day, { status: "checking" });
  const result = await checkChange(callWS, sent);
  const shown = name(record.child);
  const owner = possessive(shown, ctx);
  if (pickup) {
    const added = nameOf(sent);
    if (added) settleName(records, added, result);
    for (const each of round)
      records.update(each.child, each.day, {
        status:
          result === "done" ? "notSent" : result === "not_done" ? "pickupNotSent" : "pickupUnknown",
        checked: result === "done" ? undefined : result,
        lost: false,
      });
    records.say(
      t(result === "done" ? "kgPickupChecked" : NAME_FOUND[result], {
        who: pickupWords(record, shown).who,
      }),
    );
    return result;
  }
  if (result === "done") {
    records.delete(record.child, record.day);
    const { repeat, repeat_to: to } = sent;
    if (
      (repeat === "weekly" || repeat === "every_2_weeks") &&
      (typeof to === "string" || to === null)
    )
      records.deleteCovered(record.child, record.day, (day) =>
        seriesCovers(repeat, to, record.day, day),
      );
    const text = t("kgSavedFor", { names: shown, day: dayWord(record.day, ctx) });
    records.saved(new Set([recordKey(record.child, record.day)]), text);
    records.say(text);
    return result;
  }
  records.update(record.child, record.day, {
    status: result === "not_done" ? "notSent" : "unknown",
    checked: result,
    lost: false,
  });
  records.say(t(result === "not_done" ? "kgCheckedNotDone" : "kgStillUnknown", { name: owner }));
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
  const { child, planId } = pending;
  records.setDeleting(child, planId, { ...pending, status: "checking" });
  const result = await checkChange(callWS, pending.sent);
  if (result === "done") {
    deletedSeries(records, pending, false, ctx, name);
    return result;
  }
  if (result === "not_done") {
    records.setDeleting(child, planId, undefined);
    records.say(ctx.t("kgDeleteNotDone"));
  } else {
    const still = { ...pending, status: "unknown", lost: false, checked: true } as const;
    records.setDeleting(child, planId, still);
    records.say(ctx.t(unsureDelete(still), { name: possessive(name(child), ctx) }));
  }
  return result;
}

// The add of a name, as the change that sent it says, where it says the entry and the name.
function nameOf(sent: ChangeMessage): UnsureName | undefined {
  const { entry_id: entryId, name } = sent;
  return typeof entryId === "string" && typeof name === "string"
    ? { entryId, childIds: numbers(sent.child_ids), name, sent }
    : undefined;
}

// A name found added is known added; found or not, it is no longer unsure.
function settleName(records: PlanRecords, added: UnsureName, result: CheckResult): void {
  if (result === "unknown") return;
  if (result === "done") records.addName(added.entryId, added.childIds, added.name);
  records.forgetUnsureName(added.entryId, added.name);
}

/**
 * Reads back the add of a name who collects not known to have gone, sending nothing, and says
 * what it found: added; not added, so that it may be sent again; or still not known.
 */
export async function checkName(
  records: PlanRecords,
  added: UnsureName,
  callWS: CallWS,
  ctx: ViewContext,
): Promise<CheckResult> {
  const result = await checkChange(callWS, added.sent);
  settleName(records, added, result);
  records.say(ctx.t(NAME_FOUND[result], { who: added.name }));
  return result;
}

function numbers(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((each): each is number => typeof each === "number")
    : [];
}

/** Returns what is said of a series delete not confirmed: lost, still unknown once read back, or unknown. */
export function unsureDelete(record: Pick<DeleteRecord, "lost" | "checked">): TextKey {
  if (record.lost) return "kgDeleteLost";
  return record.checked ? "kgDeleteStillUnknown" : "kgDeleteUnknown";
}

const UNSURE = new Set(["unknown", "checking", "pickupUnknown"]);

/** Tells whether a record is not confirmed rather than not saved. */
export function unsure(record: PlanRecord): boolean {
  return UNSURE.has(record.status);
}
