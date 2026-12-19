/**
 * What the vacation cards decide before anything is sent: which requests still want an answer,
 * whether an answer is whole, and whether a vacation's days can be registered.
 *
 * @packageDocumentation
 */

import { addDays, isDay } from "../core/dates.ts";
import type { Day, VacationDay, VacationRequest } from "../core/types.ts";

/** How far ahead a vacation can be registered, in days from today. */
export const VACATION_AHEAD_DAYS = 365;

/** The longest comment a vacation can have. */
export const COMMENT_MAX = 250;

/** The longest comment an answer to a vacation request can have. */
export const REQUEST_COMMENT_MAX = 1000;

/** Tells whether the last day to answer a request has passed. */
export function deadlinePassed(request: VacationRequest, today: Day): boolean {
  return request.deadline !== null && request.deadline < today;
}

/**
 * Returns the requests that can still be answered, those awaiting an answer first, each group by
 * its first day: a request whose holiday is over, or whose deadline has passed with an answer
 * given, is left out.
 */
export function openRequests(requests: readonly VacationRequest[], today: Day): VacationRequest[] {
  return requests
    .filter(
      (request) =>
        request.end >= today && (request.missing_answer || !deadlinePassed(request, today)),
    )
    .sort(
      (a, b) =>
        Number(b.missing_answer) - Number(a.missing_answer) || a.start.localeCompare(b.start),
    );
}

function minutes(clock: string | null): number | undefined {
  const match = clock === null ? null : /^(\d{2}):(\d{2})$/.exec(clock);
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

/** Returns the days of a request that can be answered: today and later, as Aula takes no other. */
export function answerableDays(days: readonly VacationDay[], today: Day): VacationDay[] {
  return days.filter((day) => day.date >= today);
}

/**
 * Why an answer is not whole: a day from today not said to come or not, a day the child comes
 * without both times where times are asked for, or one whose time it goes is not after the time it
 * comes.
 */
export type AnswerProblem = "unanswered" | "times" | "order";

/** Returns why the answer for the days from today is not whole, in the order of its kinds; none where it is. */
export function answerProblem(
  days: readonly VacationDay[],
  timesRequired: boolean,
  today: Day,
): AnswerProblem | undefined {
  const open = answerableDays(days, today);
  if (open.some((day) => day.is_coming === null)) return "unanswered";
  if (!timesRequired) return undefined;
  let problem: AnswerProblem | undefined;
  for (const day of open.filter((found) => found.is_coming === true)) {
    const entry = minutes(day.entry);
    const exit = minutes(day.exit);
    if (entry === undefined || exit === undefined) return "times";
    if (entry >= exit) problem = "order";
  }
  return problem;
}

/**
 * Tells whether an answer is whole: every day from today said to come or not, and where times
 * are asked for, a day the child comes has a time it comes before the time it goes.
 */
export function answerReady(
  days: readonly VacationDay[],
  timesRequired: boolean,
  today: Day,
): boolean {
  return (
    answerableDays(days, today).length > 0 &&
    answerProblem(days, timesRequired, today) === undefined
  );
}

/** Why a vacation's days cannot be registered: a first day before today, a last day before it, or one too far ahead. */
export type VacationDaysProblem = "past" | "order" | "ahead";

/**
 * Returns why a vacation from `start` to `end` cannot be registered, where both are days; none
 * where it can, or a day is not chosen yet.
 */
export function vacationProblem(
  start: string,
  end: string,
  today: Day,
): VacationDaysProblem | undefined {
  if (!isDay(start) || !isDay(end)) return undefined;
  if (start < today) return "past";
  if (end < start) return "order";
  return end > addDays(today, VACATION_AHEAD_DAYS) ? "ahead" : undefined;
}

/** Tells whether a vacation from `start` to `end` can be registered: from today, within a year. */
export function vacationValid(start: string, end: string, today: Day): boolean {
  return isDay(start) && isDay(end) && vacationProblem(start, end, today) === undefined;
}
