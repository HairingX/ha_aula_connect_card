/**
 * How a change of Coming and going's times failed, told apart: one that may have gone through, which Aula
 * Connect lists, from one surely not done, which is offered again, and why.
 *
 * @packageDocumentation
 */

import {
  ChangeFailed,
  errorCode,
  errorKey,
  FORGOTTEN,
  keyedText,
  mayHaveGone,
  NOT_READY,
  notWritten,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { Translate } from "../core/i18n.ts";
import { formatWeekdayShortDate } from "../core/dates.ts";
import {
  PLAN_LOCKS,
  type Child,
  type Day,
  type Plan,
  type KnownPlanLock,
  type PlanRequest,
} from "../core/types.ts";
import { seriesCovers } from "../model/presence.ts";
import { rememberSender } from "../core/selection.ts";
import type { CardState } from "./card.ts";
import { follow, held } from "./outcome.ts";
import { joinSentences, possessive } from "./plan-lines.ts";
import { whenText } from "./primitives.ts";
import {
  recordKey,
  type FailReason,
  type PlanRecord,
  type PlanRecords,
  type RecordStatus,
} from "./records.ts";

/** How a change of Coming and going's failed. */
export interface Failure {
  /** The error's code; undefined for one without. */
  readonly code: string | undefined;
  /** The key of Aula Connect's words for the error; undefined for none. */
  readonly key: string | undefined;
  /** Whether no answer told whether it was done, so that it may have been. */
  readonly unsure: boolean;
  /** Whether the connection to Home Assistant was down before it was sent, or lost after. */
  readonly lost: boolean;
  /** Whether Aula Connect could not write it down, so that nothing was sent. */
  readonly notWritten: boolean;
}

/** Returns how a change failed with `error`. */
export function failureOf(error: unknown): Failure {
  const failed = error instanceof ChangeFailed;
  return {
    code: errorCode(error),
    key: errorKey(error),
    unsure: mayHaveGone(error),
    lost: failed && (error.lost || error.unsent),
    notWritten: notWritten(error),
  };
}

/** Returns why a change of Coming and going was not done, by how it failed, where it says. */
export function reasonOf(failure: Failure): FailReason | undefined {
  if (failure.notWritten) return "notWritten";
  if (failure.code === NOT_READY) return "notReady";
  if (failure.code === "unsettled") return "waits";
  return failure.code === "not_done" ? "notDone" : undefined;
}

/** Returns why Aula Connect said a day cannot be planned, where it said so. */
export function lockOf(failure: Failure): KnownPlanLock | undefined {
  if (failure.code !== "service_validation_error") return undefined;
  return PLAN_LOCKS.find((lock) => failure.key === `plan_day_${lock}`);
}

/**
 * Returns where a child's day stands after its save failed: too old for Aula Connect to tell
 * whether it went through; not sent, found not done, or held back by another change, which is
 * offered again; outside the institution's hours; a day that cannot be planned; or refused.
 */
export function failedStatus(failure: Failure): RecordStatus {
  if (failure.code === FORGOTTEN) return "forgotten";
  if (
    failure.lost ||
    failure.notWritten ||
    failure.code === NOT_READY ||
    failure.code === "home_assistant_error" ||
    failure.code === "not_sent" ||
    failure.code === "not_done" ||
    failure.code === "unsettled"
  )
    return "notSent";
  if (lockOf(failure)) return "locked";
  return failure.key === "plan_outside_hours" ? "outside" : "refused";
}

/**
 * Says why a record's times were not saved, `name` the child as it is shown: by why it was not
 * done, or as the connection down, or Aula not reached.
 */
export function notSentText(record: PlanRecord, name: string, ctx: ViewContext): string {
  const { t } = ctx;
  const owner = possessive(name, ctx);
  if (record.reason === "notWritten") return t("changeNotWritten");
  if (record.reason === "notReady") return t("changeNotReady");
  if (record.reason === "notDone") return t("kgCheckedNotDone", { name: owner });
  if (record.reason === "stopped" && !record.lost) return t("kgTimesNotSent", { name, owner });
  if (record.reason === "moved")
    return t("kgMovedNotSent", {
      name,
      owner,
      day: formatWeekdayShortDate(record.day, ctx.language),
    });
  const keyed = record.reason === undefined && !record.lost ? keyedFor(record, name, t) : undefined;
  if (keyed !== undefined) return keyed;
  return t(
    record.reason === "waits" ? "kgWaitsFor" : record.lost ? "kgNotSentOffline" : "kgNotSentFor",
    { name, owner },
  );
}

/**
 * Says why a child's day was not saved in the cards' words for its error's key, `name` the child
 * as it is shown; undefined where they have none for it.
 */
export function keyedFor(record: PlanRecord, name: string, t: Translate): string | undefined {
  const keyed = keyedText(record.error, t);
  return keyed === undefined ? undefined : joinSentences([t("kgNotSavedShort", { name }), keyed]);
}

/**
 * Settles a series deleted from its day: forgets the days of the series Coming and going kept from then
 * on, lights the day up, and says it, saying too where Aula answered with an error though it was
 * deleted. `name` names the child as it is shown.
 */
export function deletedSeries(
  records: PlanRecords,
  deleted: { readonly child: Child; readonly plan: Plan; readonly day: Day },
  afterError: boolean,
  ctx: ViewContext,
  name: string,
): void {
  const { t } = ctx;
  const { child, plan, day } = deleted;
  records.deleteCovered(child, day, (other) =>
    seriesCovers(plan.repeat, plan.repeat_to, day, other),
  );
  const text = [
    t("kgDeleted", {
      name: possessive(name, ctx),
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
 * Returns a child's day as it is kept after its save surely failed with `error`: where it stands,
 * and why, as the failure says; with no failure, it was held by another change, now settled, and
 * its times were not sent.
 */
export function failedRecord(record: PlanRecord, error: unknown): PlanRecord {
  const kept = { ...record, followed: undefined, progress: undefined };
  if (error === undefined)
    return {
      ...kept,
      status: "notSent",
      reason: "stopped",
      lost: false,
      lock: undefined,
      error: undefined,
    };
  const failure = failureOf(error);
  return {
    ...kept,
    error,
    status: failedStatus(failure),
    reason: reasonOf(failure),
    lost: failure.lost,
    lock: lockOf(failure),
  };
}

/**
 * Settles a child's day saved: forgets what was kept of it, and of the series' days it covers,
 * lights it up and says it, saying too where Aula answered with an error though it was saved.
 * `name` names the child as it is shown.
 */
export function savedDay(
  records: PlanRecords,
  record: PlanRecord,
  request: PlanRequest,
  afterError: boolean,
  ctx: ViewContext,
  name: string,
): void {
  const { t } = ctx;
  const { child } = record;
  rememberSender(child.child_id, record.entry.entry_id);
  records.forget(record);
  if (request.repeat !== "never")
    records.deleteCovered(child, request.date, (other) =>
      seriesCovers(request.repeat, request.repeat_to, request.date, other),
    );
  const text = joinSentences([
    t("kgSavedFor", { names: name, day: whenText(record.day, ctx) }),
    afterError ? t("doneAfterError", { what: t("afterPlanSaved") }) : "",
  ]);
  records.saved(new Set([recordKey(child, record.day)]), text);
  records.say(text);
}

/**
 * Follows every save Coming and going keeps that may have gone through, by what Aula Connect lists and
 * answers of its tap, wherever it is shown: found done, its day is saved; found not done, never
 * had by Aula Connect, or let go by another change, its day is kept as not saved, with what was
 * written, and offered again; too old for Aula Connect to tell, it is kept as not confirmed, and
 * offered again. `refreshHours` reads the institutions' hours again where a save is
 * found refused by them.
 */
export function followSaves(
  state: CardState,
  records: PlanRecords,
  ctx: ViewContext,
  refreshHours: () => void,
): void {
  for (const record of records.all(ctx.today)) {
    const { followed } = record;
    if (followed === undefined) continue;
    const { step } = followed;
    follow(state, step);
    if (held(step)) continue;
    if (step.done) {
      const name = state.face(record.child).name;
      savedDay(records, record, followed.request, step.afterError === true, ctx, name);
      continue;
    }
    const failed = failedRecord(record, step.error);
    if (failed.status === "outside" || failed.lock === "closed") refreshHours();
    records.set(failed);
  }
}
