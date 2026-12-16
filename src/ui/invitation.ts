/**
 * The parts of an event's window that act in Aula: answering an invitation, and booking, moving
 * or declining a meeting's time for a child. Each is chosen in the window and sent once by the one
 * button that names it; declining a meeting is a step of its own, with Aula's warning.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import {
  answerEvent,
  changeMeeting,
  errorCode,
  eventChangeErrorText,
  type MeetingChange,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { capitalize, formatDay } from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import type {
  Child,
  EventAnswer,
  EventDetails,
  EventParticipants,
  ListedChange,
  Meeting,
  MeetingTime,
} from "../core/types.ts";
import { dayAt } from "../model/details.ts";
import {
  answerDraft,
  answerProblem,
  answerRequest,
  asksNumbers,
  asksScope,
  freeTimes,
  ownTime,
  PARTICIPANTS_MAX,
  roomFor,
  timeKey,
  type AnswerDraft,
} from "../model/invitation.ts";
import type { CardState } from "./card.ts";
import { choice, field } from "./pack.ts";
import { concerning } from "./waiting.ts";
import {
  held,
  follow,
  listedNotes,
  run,
  stepAfterError,
  stepFailure,
  leave,
  unsure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  closeText,
  type Step,
} from "./outcome.ts";
import { alert, aula, icon, listOf, timeSpan, timeText } from "./primitives.ts";

const ANSWERS: Readonly<Record<EventAnswer, readonly [TextKey, string]>> = {
  accepted: ["answerAccepted", "mdi:check"],
  declined: ["answerDeclined", "mdi:close-circle-outline"],
};

const DONE: Readonly<Record<MeetingChange, TextKey>> = {
  book: "meetingBooked",
  move: "meetingMoved",
  decline: "meetingDeclined",
};

const AFTER: Readonly<Record<MeetingChange, TextKey>> = {
  book: "afterMeetingBooked",
  move: "afterMeetingMoved",
  decline: "afterMeetingDeclined",
};

/** What an event's window acts on: the event as read, the entry it was read through, and the child. */
export interface EventActTarget {
  /** The entry the event was read through, which every change is made through. */
  readonly entry: Pick<Child, "entry_id" | "allowed" | "guardian">;
  /** The child the meeting's times were read for; undefined where none was. */
  readonly child: Child | undefined;
  /** Aula's id of the event. */
  readonly id: number;
  /** What Aula tells of the event. */
  readonly details: EventDetails;
}

interface AnswerStep extends Step {
  /** The answer being written; undefined until the form is shown. */
  draft: AnswerDraft | undefined;
  /** Whether the guardian asked to change an answer given before. */
  open: boolean;
  /** Whether the guardian closed the form while its answer cannot be seen to have gone. */
  closed?: boolean;
  /** The answer sent last. */
  given?: EventAnswer | null;
}

interface MeetingStep extends Step {
  /** The key of the time chosen. */
  chosen: string | undefined;
  /** Whether the guardian asked to move the child's time. */
  moving: boolean;
  /** Whether the step that declines the meeting is shown. */
  declining: boolean;
  /** What was done last. */
  did: MeetingChange | undefined;
  /** Whether the time chosen was taken meanwhile. */
  taken: boolean;
  /**
   * Whether the child's time was changed since the event was read last, so that what it tells of
   * the time is from before the change.
   */
  changed: boolean;
}

/** What an event's window holds of the changes being made in it, while it is open. */
export interface EventActing {
  /** The answer to the invitation. */
  readonly answer: AnswerStep;
  /** The meeting's time. */
  readonly meeting: MeetingStep;
}

/** Returns what an event's window holds before anything is chosen in it. */
export function eventActing(): EventActing {
  return {
    answer: { draft: undefined, open: false, busy: false, error: undefined, done: false },
    meeting: {
      chosen: undefined,
      moving: false,
      declining: false,
      did: undefined,
      taken: false,
      changed: false,
      busy: false,
      error: undefined,
      done: false,
    },
  };
}

/** Takes in that the event was read anew, after any change made in its window. */
export function eventRead(acting: EventActing): void {
  acting.meeting.changed = false;
}

/**
 * Returns `details` as an event's window shows them: without the child's time where it was
 * changed in the window since they were read, as they tell of it from before the change.
 */
export function shownDetails(
  acting: EventActing,
  details: EventDetails | undefined,
): EventDetails | undefined {
  return details && acting.meeting.changed ? { ...details, booked: null } : details;
}

/** The parts of an event's window that act, each nothing where it has nothing to offer. */
export interface EventActs {
  /** The answer to the invitation, under the guardian's answer. */
  readonly reply: unknown;
  /** The meeting's times. */
  readonly meeting: unknown;
}

// The listed changes of the guardian's answer to the event, through the login it is read through.
function listedAnswers(state: CardState, target: EventActTarget): readonly ListedChange[] {
  return concerning(state.waiting.list(), {
    commands: ["event/answer"],
    entryId: target.entry.entry_id,
    about: (about) => about.event_id === target.id,
  });
}

function doneLine(text: string): TemplateResult {
  return html`<p class="done-line" role="status">
    ${icon("mdi:check-circle-outline")}<span>${text}</span>
  </p>`;
}

/**
 * Returns the parts of an event's window that act, where the entry allows answering invitations
 * and booking meetings: `changed` is called once a change is done, or a time was taken
 * meanwhile, so that the event is read again.
 */
export function eventActions(
  target: EventActTarget,
  acting: EventActing,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): EventActs {
  if (!target.entry.allowed.includes("event_answers")) return { reply: nothing, meeting: nothing };
  return {
    reply: answerPart(target, acting.answer, state, ctx, changed),
    meeting: meetingPart(target, acting.meeting, state, ctx, changed),
  };
}

// How many come, said as "2 adults and 1 child", without a number that is none.
function numbersText(draft: AnswerDraft, ctx: ViewContext): string {
  return listOf(
    [
      ...(draft.adults > 0 ? [ctx.t("adultsCount", { n: draft.adults })] : []),
      ...(draft.children > 0 ? [ctx.t("childrenCount", { n: draft.children })] : []),
    ],
    ctx,
  );
}

function sendText(details: EventDetails, draft: AnswerDraft, ctx: ViewContext): string {
  const { t } = ctx;
  if (draft.answer === null || answerProblem(details, draft) !== undefined) return t("answerSend");
  const scope = asksScope(details)
    ? [t(draft.scope === "series" ? "answerSeriesShort" : "answerOnceShort")]
    : [];
  const numbers = asksNumbers(details, draft) ? [numbersText(draft, ctx)] : [];
  return t("answerSendWhat", {
    what: [t(ANSWERS[draft.answer][0]), ...numbers, ...scope].join(", "),
  });
}

function counter(
  name: string,
  value: number,
  busy: boolean,
  set: (value: number) => void,
  ctx: ViewContext,
): TemplateResult {
  const what = name.toLocaleLowerCase(ctx.lang);
  return html`<div class="counter">
    <span class="counter-name">${name}</span>
    <button
      class="icon-button"
      type="button"
      aria-label=${ctx.t("answerLess", { what })}
      ?disabled=${busy || value <= 0}
      @click=${() => {
        set(value - 1);
      }}
    >
      ${icon("mdi:minus")}
    </button>
    <output class="counter-value tabular">${value}</output>
    <button
      class="icon-button"
      type="button"
      aria-label=${ctx.t("answerMore", { what })}
      ?disabled=${busy || value >= PARTICIPANTS_MAX}
      @click=${() => {
        set(value + 1);
      }}
    >
      ${icon("mdi:plus")}
    </button>
  </div>`;
}

function numbersField(
  participants: EventParticipants,
  draft: AnswerDraft,
  busy: boolean,
  ctx: ViewContext,
  update: () => void,
): TemplateResult {
  const { t } = ctx;
  const left =
    participants.max !== null && participants.free !== null
      ? html`<p class="field-help">
          ${t("placesLeft", { n: participants.free, max: participants.max })}
        </p>`
      : nothing;
  return html`<div class="field">
    <span class="field-label">${t("answerParticipants")}</span>
    <div class="counters">
      ${counter(
        t("answerAdults"),
        draft.adults,
        busy,
        (value) => {
          draft.adults = value;
          update();
        },
        ctx,
      )}
      ${counter(
        t("answerChildren"),
        draft.children,
        busy,
        (value) => {
          draft.children = value;
          update();
        },
        ctx,
      )}
    </div>
    ${left}
  </div>`;
}

function problemLine(details: EventDetails, draft: AnswerDraft, ctx: ViewContext): unknown {
  const problem = answerProblem(details, draft);
  if (problem !== "none" && problem !== "room") return nothing;
  return html`<p class="window-note" role="alert">
    ${icon("mdi:information-outline")}<span
      >${
        problem === "none"
          ? ctx.t("answerProblemNone")
          : ctx.t("answerProblemRoom", { n: String(roomFor(details)) })
      }</span
    >
  </p>`;
}

function answerPart(
  target: EventActTarget,
  step: AnswerStep,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): unknown {
  const { details } = target;
  if (!details.can_answer) return nothing;
  const { t } = ctx;
  const update = (): void => {
    state.requestUpdate();
  };
  // An answer not settled holds the form open, to say so and read it back, till it is closed.
  follow(state, step);
  const listed = listedAnswers(state, target);
  step.closed = step.closed === true && unsure(step.error);
  if (!step.done && !step.closed && (step.held !== undefined || listed.length > 0))
    step.open = true;
  const answered = details.answer === "accepted" || details.answer === "declined";
  if (!step.open && (answered || step.done || step.closed)) {
    return html`<div class="event-act">
      ${step.done ? doneLine(t("answerSent")) : stepFailure(state, step, ctx, eventChangeErrorText(step.error, t))}
      ${
        !step.given
          ? nothing
          : stepAfterError(step, t("afterEventAnswered", { answer: t(ANSWERS[step.given][0]) }), t)
      }
      <div class="window-actions">
        <button
          class="filled-button tonal"
          type="button"
          @click=${() => {
            Object.assign(step, { open: true, done: false, draft: undefined, closed: false });
            leave(step);
            update();
          }}
        >
          ${icon("mdi:pencil-outline")}<span>${t("answerChange")}</span>
        </button>
      </div>
    </div>`;
  }
  const draft = (step.draft ??= answerDraft(details));
  const { busy } = step;
  const participants = asksNumbers(details, draft) ? details.participants : null;
  const send = (): void => {
    const request = answerRequest(details, draft);
    run(
      state,
      step,
      (callWS) => answerEvent(callWS, target.entry.entry_id, target.id, request),
      () => {
        step.open = false;
        step.given = draft.answer;
        step.draft = undefined;
        changed();
      },
    );
  };
  const go = whileOnline(state, WINDOW_WAIT);
  return html`<div class="event-act">
    ${field(
      "answer-choice",
      t(answered ? "answerNew" : "yourAnswer"),
      details.answer_options.map((answer) =>
        choice(
          draft.answer === answer,
          busy,
          html`${icon(ANSWERS[answer][1])}<span>${t(ANSWERS[answer][0])}</span>`,
          () => {
            draft.answer = answer;
            update();
          },
        ),
      ),
    )}
    ${participants ? numbersField(participants, draft, busy, ctx, update) : nothing}
    ${
      asksScope(details)
        ? field("answer-scope", t("answerScope"), [
            choice(draft.scope === "once", busy, t("answerOnce"), () => {
              draft.scope = "once";
              update();
            }),
            choice(draft.scope === "series", busy, t("answerSeries"), () => {
              draft.scope = "series";
              update();
            }),
          ])
        : nothing
    }
    ${problemLine(details, draft, ctx)}
    ${stepFailure(state, step, ctx, eventChangeErrorText(step.error, t))}
    ${listedNotes(state, listed, ctx, step)} ${windowWait(state, t, step)}
    <div class="window-actions">
      ${
        step.open
          ? html`<button
              class="text-button"
              type="button"
              ?disabled=${busy}
              @click=${() => {
                Object.assign(step, { open: false, draft: undefined, closed: true });
                leave(step);
                update();
              }}
            >
              ${closeText(t, [step])}
            </button>`
          : nothing
      }
      <button
        class="filled-button"
        type="button"
        ?disabled=${held(step) || answerProblem(details, draft) !== undefined}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${go.click(send)}
      >
        ${busy ? t("sending") : sendText(details, draft, ctx)}
      </button>
    </div>
  </div>`;
}

// The times on more than one day stand under their days.
function timesField(
  free: readonly MeetingTime[],
  step: MeetingStep,
  details: EventDetails,
  name: string,
  ctx: ViewContext,
  update: () => void,
): TemplateResult {
  const days = new Map<string, MeetingTime[]>();
  for (const time of free) {
    const day = dayAt(time.start, ctx.zone);
    days.set(day, [...(days.get(day) ?? []), time]);
  }
  return html`<div class="field">
    <span class="field-label" id="meeting-times">${ctx.t("meetingChoose", { name })}</span>
    ${[...days].map(
      ([day, times]) =>
        html`${
            days.size > 1
              ? html`<span class="field-help"
                  >${capitalize(formatDay(day, ctx.language), ctx.language)}</span
                >`
              : nothing
          }
          <div class="choices" role="group" aria-labelledby="meeting-times">
            ${times.map((time) =>
              choice(
                step.chosen === timeKey(time),
                step.busy,
                html`${timeSpan(time.start, time.end, ctx)}${
                  time.location && time.location !== details.location
                    ? html`<span class="choice-place">${aula(time.location, ctx)}</span>`
                    : nothing
                }`,
                () => {
                  step.chosen = timeKey(time);
                  update();
                },
              ),
            )}
          </div>`,
    )}
  </div>`;
}

// The listed changes of the child's time in the meeting, through any login.
function listedTimes(
  state: CardState,
  target: EventActTarget & { readonly child: Child },
): readonly ListedChange[] {
  return concerning(state.waiting.list(), {
    commands: ["meeting/book", "meeting/move", "meeting/decline"],
    children: [target.child.child_id],
    about: (about) => about.event_id === target.id,
  });
}

function declineStep(
  target: EventActTarget & { readonly child: Child },
  own: MeetingTime,
  step: MeetingStep,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): TemplateResult {
  const { t } = ctx;
  const { child } = target;
  const go = whileOnline(state, WINDOW_WAIT);
  return html`<div class="event-act">
    ${alert("warning", t("meetingDeclineSays"))}
    ${stepFailure(state, step, ctx, eventChangeErrorText(step.error, t))}
    ${listedNotes(state, listedTimes(state, target), ctx, step)} ${windowWait(state, t, step)}
    <div class="window-actions">
      <button
        class="text-button"
        type="button"
        ?disabled=${step.busy}
        @click=${() => {
          step.declining = false;
          leave(step);
          state.requestUpdate();
        }}
      >
        ${t("meetingBack")}
      </button>
      <button
        class="filled-button danger"
        type="button"
        ?disabled=${held(step)}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${go.click(() => {
          run(
            state,
            step,
            (callWS) =>
              changeMeeting(
                callWS,
                "decline",
                { entry_id: target.entry.entry_id, child_id: child.child_id },
                target.id,
                own,
              ),
            () => {
              Object.assign(step, { did: "decline", declining: false, changed: true });
              changed();
            },
          );
        })}
      >
        ${step.busy ? t("sending") : t("meetingDeclineFor", { name: state.face(child).name })}
      </button>
    </div>
  </div>`;
}

function meetingPart(
  target: EventActTarget,
  step: MeetingStep,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): unknown {
  const { details, child } = target;
  const { meeting } = details;
  const did =
    step.done && step.did !== undefined
      ? html`${doneLine(ctx.t(DONE[step.did]))}${stepAfterError(step, ctx.t(AFTER[step.did]), ctx.t)}`
      : nothing;
  // A meeting declined can have no other time, and until the event is read again after a change,
  // what it tells of the child's time is from before it: what was done is all there is to say.
  if (step.done && (step.did === "decline" || step.changed)) return did;
  if (meeting === null || !meeting.can_book || child === undefined) return nothing;
  return meetingTimes({ ...target, child }, meeting, step, state, ctx, changed, did);
}

function meetingTimes(
  target: EventActTarget & { readonly child: Child },
  meeting: Meeting,
  step: MeetingStep,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
  did: unknown,
): TemplateResult {
  const { t } = ctx;
  const { child, details } = target;
  const update = (): void => {
    state.requestUpdate();
  };
  const own = ownTime(meeting);
  const free = freeTimes(meeting);
  const chosen = free.find((time) => timeKey(time) === step.chosen);
  const change: MeetingChange = own ? "move" : "book";
  follow(state, step);
  const listed = listedTimes(state, target);
  if (own && step.declining) return declineStep(target, own, step, state, ctx, changed);
  if (own && !step.moving) {
    return html`<div class="event-act">
      ${did} ${stepFailure(state, step, ctx)} ${listedNotes(state, listed, ctx, step)}
      <div class="window-actions">
        <button
          class="text-button danger"
          type="button"
          @click=${() => {
            Object.assign(step, { declining: true, done: false, did: undefined });
            leave(step);
            update();
          }}
        >
          ${t("meetingDecline")}
        </button>
        <button
          class="filled-button tonal"
          type="button"
          @click=${() => {
            Object.assign(step, {
              moving: true,
              done: false,
              did: undefined,
              chosen: undefined,
              taken: false,
            });
            leave(step);
            update();
          }}
        >
          ${icon("mdi:swap-horizontal")}<span>${t("meetingChange")}</span>
        </button>
      </div>
    </div>`;
  }
  const name = state.face(child).name;
  const send = (time: MeetingTime): void => {
    step.taken = false;
    run(
      state,
      step,
      (callWS) =>
        changeMeeting(
          callWS,
          change,
          { entry_id: target.entry.entry_id, child_id: child.child_id },
          target.id,
          time,
        ),
      () => {
        Object.assign(step, { did: change, moving: false, chosen: undefined, changed: true });
        changed();
      },
      {
        failed: (error) => {
          if (errorCode(error) !== "slot_taken") return;
          Object.assign(step, { taken: true, chosen: undefined });
          changed();
        },
      },
    );
  };
  const failed = step.error !== undefined && !step.taken;
  const go = whileOnline(state, WINDOW_WAIT);
  return html`<div class="event-act">
    ${did} ${step.taken ? alert("warning", t("meetingTaken")) : nothing}
    ${
      free.length === 0
        ? html`<p class="window-note">
            ${icon("mdi:calendar-remove-outline")}<span>${t("meetingNoTimes")}</span>
          </p>`
        : timesField(free, step, details, name, ctx, update)
    }
    ${failed ? stepFailure(state, step, ctx, eventChangeErrorText(step.error, t)) : nothing}
    ${listedNotes(state, listed, ctx, step)} ${windowWait(state, t, step)}
    <div class="window-actions">
      ${
        step.moving
          ? html`<button
              class="text-button"
              type="button"
              ?disabled=${step.busy}
              @click=${() => {
                Object.assign(step, { moving: false, chosen: undefined });
                leave(step);
                update();
              }}
            >
              ${closeText(t, [step])}
            </button>`
          : nothing
      }
      <button
        class="filled-button"
        type="button"
        ?disabled=${held(step) || chosen === undefined}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${
          chosen === undefined
            ? nothing
            : go.click(() => {
                send(chosen);
              })
        }
      >
        ${
          step.busy
            ? t("sending")
            : chosen === undefined
              ? t(own ? "meetingChange" : "meetingBookAny")
              : own
                ? t("meetingMove", { time: timeText(chosen.start, ctx) })
                : t("meetingBook", { time: timeText(chosen.start, ctx), name })
        }
      </button>
    </div>
  </div>`;
}
