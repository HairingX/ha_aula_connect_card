/**
 * The vacation requests the cards show, and the days of one an answer is sent for, as Aula Connect
 * tells them.
 *
 * @packageDocumentation
 */

import type { VacationDay, VacationRequest } from "../core/types.ts";

/**
 * Returns the requests to show, those awaiting an answer first, each group by its first day: those
 * the guardian may answer now, and those still awaiting an answer while a day of theirs is ahead.
 */
export function openRequests(requests: readonly VacationRequest[]): VacationRequest[] {
  return requests
    .filter(
      (request) =>
        request.can_answer ||
        (request.missing_answer && request.days.some((day) => day.locked !== "today_or_past")),
    )
    .sort(
      (a, b) =>
        Number(b.missing_answer) - Number(a.missing_answer) || a.start.localeCompare(b.start),
    );
}

/** Returns the days of `days` the request lets be answered, as Aula Connect tells them. */
export function answerableDays(
  days: readonly VacationDay[],
  request: VacationRequest,
): VacationDay[] {
  return days.filter((day) => request.days.find((told) => told.date === day.date)?.locked == null);
}
