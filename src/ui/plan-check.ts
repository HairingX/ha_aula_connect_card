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
import type { CallWS } from "../core/types.ts";
import { dayWord, possessive } from "./plan-lines.ts";
import { recordKey, type PlanRecord, type PlanRecords, type RecordStatus } from "./records.ts";

/** How a change of Komme/gå's failed. */
export interface Failure {
  /** The error's code; undefined for one without. */
  readonly code: string | undefined;
  /** The change as it was sent, where Aula did not answer and it may have been done; else undefined. */
  readonly unsure: ChangeMessage | undefined;
}

/** Returns how a change failed with `error`. */
export function failureOf(error: unknown): Failure {
  if (!(error instanceof ChangeFailed)) return { code: errorCode(error), unsure: undefined };
  const unsure = error.code === "unknown" || error.lost;
  return { code: error.code, unsure: unsure ? error.sent : undefined };
}

/**
 * Returns where a child's day stands after its save failed: not confirmed, not sent as Aula could
 * not be reached, outside the institution's hours, or refused.
 */
export function failedStatus(failure: Failure): RecordStatus {
  if (failure.unsure) return "unknown";
  if (failure.code === "home_assistant_error") return "notSent";
  return failure.code === "invalid_format" ? "outside" : "refused";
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
    for (const each of round)
      records.update(each.child, each.day, {
        status:
          result === "done" ? "notSent" : result === "not_done" ? "pickupNotSent" : "pickupUnknown",
        checked: result === "done" ? undefined : result,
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
    const text = t("kgSavedFor", { names: record.child.first_name, day: dayWord(record.day, ctx) });
    records.saved(new Set([recordKey(record.child, record.day)]), text);
    records.say(text);
    return result;
  }
  records.update(record.child, record.day, {
    status: result === "not_done" ? "notSent" : "unknown",
    checked: result,
  });
  records.say(t(result === "not_done" ? "kgCheckedNotDone" : "kgStillUnknown", { name: owner }));
  return result;
}

const UNSURE = new Set(["unknown", "checking", "pickupUnknown"]);

/** Tells whether a record is not confirmed rather than not saved. */
export function unsure(record: PlanRecord): boolean {
  return UNSURE.has(record.status);
}
