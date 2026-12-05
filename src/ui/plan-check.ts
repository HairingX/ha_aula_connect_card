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
import { PLAN_LOCKS, type CallWS, type PlanLock } from "../core/types.ts";
import { seriesCovers } from "../model/presence.ts";
import { dayWord, possessive } from "./plan-lines.ts";
import { recordKey, type PlanRecord, type PlanRecords, type RecordStatus } from "./records.ts";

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

/**
 * Reads back a record's change, sending nothing: a time saved after all is settled; one not
 * saved can be sent again; a name who collects found added lets the times be sent.
 */
export async function checkRecord(
  records: PlanRecords,
  record: PlanRecord,
  callWS: CallWS,
  ctx: ViewContext,
): Promise<CheckResult | undefined> {
  const { sent } = record;
  if (!sent) return undefined;
  const { t } = ctx;
  const pickup = record.status === "pickupUnknown";
  const round = pickup
    ? records
        .all(ctx.today)
        .filter((each) => each.day === record.day && each.status === "pickupUnknown")
    : [record];
  for (const each of round) records.update(each.child, each.day, { status: "checking" });
  const result = await checkChange(callWS, sent);
  const owner = possessive(record.child.first_name, ctx);
  if (pickup) {
    if (result === "done" && typeof sent.entry_id === "string" && typeof sent.name === "string")
      records.addName(sent.entry_id, numbers(sent.child_ids), sent.name);
    for (const each of round)
      records.update(each.child, each.day, {
        status:
          result === "done" ? "notSent" : result === "not_done" ? "pickupNotSent" : "pickupUnknown",
        checked: result === "done" ? undefined : result,
        lost: false,
      });
    records.say(
      t(result === "done" ? "kgPickupChecked" : "kgNotConfirmed", {
        who: pickupWords(record, record.child.first_name).who,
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
    const text = t("kgSavedFor", { names: record.child.first_name, day: dayWord(record.day, ctx) });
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

function numbers(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((each): each is number => typeof each === "number")
    : [];
}

const UNSURE = new Set(["unknown", "checking", "pickupUnknown"]);

/** Tells whether a record is not confirmed rather than not saved. */
export function unsure(record: PlanRecord): boolean {
  return UNSURE.has(record.status);
}
