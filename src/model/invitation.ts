/**
 * Answering an invitation and booking a meeting's time, as plain data: what an answer drafted
 * sends and what keeps it from being sent, a meeting's free times and the child's own, and the
 * invitations and meetings the overview says wait for the family.
 *
 * @packageDocumentation
 */

import type {
  Child,
  Day,
  EventAnswer,
  EventAnswerRequest,
  EventById,
  EventDetails,
  Meeting,
  MeetingTime,
  NotificationItem,
} from "../core/types.ts";

/** The most adults, and the most children, one answer can say come, as Aula's page allows. */
export const PARTICIPANTS_MAX = 20;

/** Whether an answer is for this occurrence alone or for the whole series. */
export type AnswerScope = "once" | "series";

/** An answer being written: nothing is chosen for the user. */
export interface AnswerDraft {
  /** The answer chosen; null until one is. */
  answer: EventAnswer | null;
  /** The adults who come, where Aula asks. */
  adults: number;
  /** The children who come, where Aula asks. */
  children: number;
  /** What the answer is for, where Aula lets the guardian answer for the series; null until chosen. */
  scope: AnswerScope | null;
}

/** What keeps an answer from being sent. */
export type AnswerProblem = "answer" | "scope" | "none" | "room";

/** Returns a new answer: none chosen, with the numbers the guardian gave before, or none. */
export function answerDraft(details: EventDetails): AnswerDraft {
  return {
    answer: null,
    adults: details.participants?.adult_count ?? 0,
    children: details.participants?.child_count ?? 0,
    scope: null,
  };
}

/** Tells whether the answer asks how many come: Aula asks, and the guardian comes. */
export function asksNumbers(details: EventDetails, draft: AnswerDraft): boolean {
  return details.participants !== null && draft.answer === "accepted";
}

/** Tells whether the guardian chooses between this occurrence and the whole series. */
export function asksScope(details: EventDetails): boolean {
  return details.series?.can_answer_series === true;
}

/**
 * Returns how many may come with the guardian's answer: the places left and those the guardian
 * holds already; undefined without a limit.
 */
export function roomFor(details: EventDetails): number | undefined {
  const { participants } = details;
  if (participants?.free == null) return undefined;
  return participants.free + (participants.adult_count ?? 0) + (participants.child_count ?? 0);
}

/** Returns what keeps an answer from being sent; undefined where it can be. */
export function answerProblem(
  details: EventDetails,
  draft: AnswerDraft,
): AnswerProblem | undefined {
  if (draft.answer === null) return "answer";
  if (asksScope(details) && draft.scope === null) return "scope";
  if (!asksNumbers(details, draft)) return undefined;
  const total = draft.adults + draft.children;
  if (total === 0) return "none";
  const room = roomFor(details);
  return room !== undefined && total > room ? "room" : undefined;
}

/**
 * Returns what an answer sends: the occurrence where it is for this time alone, or where Aula
 * lets the guardian answer for no more than it; the numbers only where Aula asks for them.
 */
export function answerRequest(details: EventDetails, draft: AnswerDraft): EventAnswerRequest {
  const { series } = details;
  const numbers = asksNumbers(details, draft);
  return {
    answer: draft.answer ?? "declined",
    occurrence:
      series === null || (series.can_answer_series && draft.scope === "series")
        ? null
        : series.occurrence,
    adult_count: numbers ? draft.adults : null,
    child_count: numbers ? draft.children : null,
  };
}

/** Returns the time of a meeting booked for the child asked for; undefined without one. */
export function ownTime(meeting: Meeting): MeetingTime | undefined {
  return meeting.times.find((time) => time.own);
}

/** Returns the times of a meeting the child may have: free, not blocked and not its own. */
export function freeTimes(meeting: Meeting): MeetingTime[] {
  return meeting.times.filter((time) => time.free > 0 && !time.blocked && !time.own);
}

/** Returns a key that tells a meeting's times apart. */
export function timeKey(time: Pick<MeetingTime, "slot_id" | "index">): string {
  return `${String(time.slot_id)}|${String(time.index)}`;
}

/** What waits for the family in Aula's calendar. */
export interface WaitingEvent {
  /** Aula's id of the event. */
  readonly id: number;
  /** The day of the time of a repeating event the notification names; null for one that does not repeat. */
  readonly occurrence: Day | null;
  /** The event, as Aula Connect read it for the notification. */
  readonly event: EventById;
  /** An invitation awaiting the guardian's answer, or a meeting with a time to book. */
  readonly kind: "answer" | "book";
  /** The children shown a meeting has no time for; none for an invitation. */
  readonly children: readonly Child[];
  /** When the answer is due, ISO 8601; null where Aula sets no deadline. */
  readonly deadline: string | null;
}

// An invitation awaits an answer where Aula has none from the guardian and still takes one.
function awaitsAnswer(details: EventDetails): boolean {
  return (
    details.can_answer &&
    (details.answer === "waiting" || (details.answer === null && details.response_required))
  );
}

/**
 * Returns the invitations awaiting the guardian's answer and the meetings with a time to book for
 * a child shown, among the calendar's unread items, each event once, the first due first.
 */
export function waitingEvents(
  items: readonly NotificationItem[],
  children: readonly Child[],
): WaitingEvent[] {
  const found = new Map<number, WaitingEvent>();
  for (const item of items) {
    const { event } = item;
    const id = Number(event?.event.id);
    if (event === null || found.has(id)) continue;
    const { details } = event;
    const unbooked = children.filter((child) =>
      event.invited.some(
        (invited) => invited.child_id === child.child_id && invited.booked === null,
      ),
    );
    const book = details.meeting !== null && !details.deadline_passed && unbooked.length > 0;
    if (!book && !awaitsAnswer(details)) continue;
    found.set(id, {
      id,
      occurrence: item.occurrence,
      event,
      kind: book ? "book" : "answer",
      children: book ? unbooked : [],
      deadline: details.deadline,
    });
  }
  // One without a deadline comes after those with one.
  const due = (item: WaitingEvent): number =>
    item.deadline === null ? Number.MAX_SAFE_INTEGER : Date.parse(item.deadline);
  return [...found.values()].sort((a, b) => due(a) - due(b));
}
