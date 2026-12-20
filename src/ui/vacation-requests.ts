/**
 * The vacation requests: a row for each request, once for every child it is asked of, and the
 * window that answers it day by day for all of them at once, a day split where the children's
 * differ. Nothing is sent without a tap, and each child's answer is sent once.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { actionErrorText, answerVacationRequest, errorText, refusedAt } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { TextKey } from "../core/i18n.ts";
import {
  capitalize,
  formatDayRange,
  formatShortDate,
  formatWeekdayShortDate,
} from "../core/dates.ts";
import { rememberSender } from "../core/selection.ts";
import type { Day, RequestDayLock, VacationDay } from "../core/types.ts";
import type { RequestFor, RequestGroup } from "../model/absence.ts";
import { answerableDays } from "../model/vacation.ts";
import type { CardState } from "./card.ts";
import {
  sendStep,
  doneAfterError,
  held,
  follow,
  listedNotes,
  stepFailure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  unsure,
  closeText,
  type Step,
} from "./outcome.ts";
import {
  alert,
  aula,
  clockText,
  faceImage,
  icon,
  label,
  listOf,
  minis,
  readClock,
} from "./primitives.ts";
import { head, modal } from "./window.ts";

/** A child's own answer for a day. */
interface OwnAnswer {
  /** The child's request. */
  readonly item: RequestFor;
  /** Its answer for the day. */
  readonly day: VacationDay;
}

/** A day's answer: for every child at once, or one for each child where they differ. */
interface DayAnswer {
  /** The day. */
  readonly date: Day;
  /** The answer every child is given, while the day is not split. */
  readonly shared: VacationDay;
  /** Each child's own answer, once the day is split. */
  split: OwnAnswer[] | undefined;
}

/** What answering a request has come to. */
interface Answer {
  readonly days: DayAnswer[];
  comment: string;
  busy: boolean;
  /** The children whose answers are being sent, or were last sent. */
  sending: readonly RequestFor[];
  /** Each child's answer: sent, failed, or not yet. */
  readonly steps: Map<RequestFor, Step>;
}

/** Returns a request's title, or its days where it has none. */
export function requestTitle(group: RequestGroup, ctx: ViewContext): string {
  return (
    group.title ||
    ctx.t("holidayOf", { days: formatDayRange(group.start, group.end, ctx.language, "short") })
  );
}

/** Returns a request's line under its title: its days, and the day to answer it by while it awaits an answer. */
export function requestLine(group: RequestGroup, ctx: ViewContext): string {
  const days = formatDayRange(group.start, group.end, ctx.language, "short");
  return group.missing && group.deadline !== null
    ? `${days} · ${ctx.t("answerByTitle")} ${formatShortDate(group.deadline, ctx.language)}`
    : days;
}

const same = (a: VacationDay, b: VacationDay): boolean =>
  a.is_coming === b.is_coming && a.entry === b.entry && a.exit === b.exit;

// A child whose request lacks one of the days starts it unanswered.
function answerOf(items: readonly RequestFor[]): Answer {
  const [first] = items as readonly [RequestFor, ...RequestFor[]];
  const days = first.request.days.map((day): DayAnswer => {
    const blank = { ...day, is_coming: null, entry: null, exit: null };
    const own = items.map((item) => ({
      item,
      day: { ...(item.request.days.find((found) => found.date === day.date) ?? blank) },
    }));
    const differ = own.some((answer) => !same(answer.day, day));
    return { date: day.date, shared: { ...day }, split: differ ? own : undefined };
  });
  return {
    days,
    comment: "",
    busy: false,
    sending: [],
    steps: new Map(),
  };
}

function stepOf(answer: Answer, item: RequestFor): Step {
  const kept = answer.steps.get(item);
  if (kept) return kept;
  const step: Step = { busy: false, error: undefined, done: false };
  answer.steps.set(item, step);
  return step;
}

function daysFor(answer: Answer, item: RequestFor): VacationDay[] {
  return answer.days.flatMap((day) =>
    (day.split
      ? day.split.filter((own) => own.item === item).map((own) => own.day)
      : [day.shared]
    ).map((own) => ({ ...own, date: day.date })),
  );
}

/**
 * Opens the window that answers a request for every child it is asked of whose entry allows it;
 * `key` is the opening button's `data-detail`, and `answered` is called once an answer is sent.
 */
export function openRequestGroup(
  state: CardState,
  group: RequestGroup,
  key: string,
  answered: () => void,
): void {
  const items = group.items.filter((item) => item.entry.allowed.includes("vacation_requests"));
  const answer = answerOf(items.length > 0 ? items : group.items);
  const remember = (item: RequestFor): void => {
    rememberSender(item.entry.child_id, item.entry.entry_id);
  };
  const send = (): void => {
    answer.busy = true;
    answer.sending = items.filter((item) => !stepOf(answer, item).done);
    state.requestUpdate();
    void (async () => {
      // One answer for each child, in turn, each sent once; one not done stops the rest.
      for (const item of answer.sending) {
        const step = stepOf(answer, item);
        const sent = await sendStep(
          state,
          step,
          (callWS) =>
            answerVacationRequest(
              callWS,
              item.entry,
              item.request.id,
              answerableDays(daysFor(answer, item), item.request),
              answer.comment,
            ),
          () => {
            remember(item);
          },
          {
            found: () => {
              remember(item);
              answered();
              return true;
            },
          },
        );
        if (!sent) break;
      }
      answer.busy = false;
      if (items.some((item) => stepOf(answer, item).done)) answered();
      state.requestUpdate();
    })();
  };
  state.openModal(
    key,
    (ctx, close) => {
      for (const item of items) follow(state, stepOf(answer, item));
      return modal(requestWindow(answer, group, items, ctx, close, state, send), close);
    },
    { kind: "request", ids: [String(group.items[0]?.request.id)] },
  );
}

// The times typed in a day's fields while what is typed is not yet written as a time.
const WRITTEN = new WeakMap<VacationDay, Partial<Record<"entry" | "exit", string | undefined>>>();

// Tells whether a time typed for a day the child comes cannot be read as one.
function unreadable(answer: Answer, ctx: ViewContext): boolean {
  return answer.days
    .flatMap((day) => (day.split ? day.split.map((own) => own.day) : [day.shared]))
    .some(
      (day) =>
        day.is_coming === true &&
        Object.values(WRITTEN.get(day) ?? {}).some(
          (typed) => typed !== undefined && readClock(typed, ctx) === undefined,
        ),
    );
}

function dayChoices(
  day: VacationDay,
  name: string,
  times: boolean,
  locked: boolean,
  ctx: ViewContext,
  state: CardState,
): TemplateResult {
  const { t } = ctx;
  const choose = (coming: boolean) => (): void => {
    day.is_coming = coming;
    state.requestUpdate();
  };
  const timeInput = (which: "entry" | "exit", text: string): TemplateResult => {
    const written = WRITTEN.get(day)?.[which];
    return html`<label class="answer-time"
      ><span>${text}</span
      ><input
        class="text-input"
        type="text"
        inputmode=${ctx.amPm ? "text" : "decimal"}
        autocomplete="off"
        spellcheck="false"
        aria-invalid=${
          written !== undefined && readClock(written, ctx) === undefined ? "true" : "false"
        }
        .value=${written ?? clockText(day[which] ?? "", ctx)}
        ?disabled=${locked}
        @input=${(event: Event) => {
          const typed = (event.target as HTMLInputElement).value;
          WRITTEN.set(day, { ...WRITTEN.get(day), [which]: typed });
          const time = readClock(typed, ctx);
          day[which] = time === undefined || time === "" ? null : time;
          state.requestUpdate();
        }}
        @blur=${() => {
          // What is typed is written as Home Assistant writes a time once it is left, and kept as
          // typed where it cannot be read.
          const typed = WRITTEN.get(day)?.[which];
          if (typed !== undefined && readClock(typed, ctx) !== undefined)
            WRITTEN.set(day, { ...WRITTEN.get(day), [which]: undefined });
          state.requestUpdate();
        }}
    /></label>`;
  };
  return html`<span class="choices" role="group" aria-label=${name}>
      <button
        class="choice"
        type="button"
        aria-pressed=${day.is_coming === true ? "true" : "false"}
        ?disabled=${locked}
        @click=${choose(true)}
      >
        ${t("dayComing")}
      </button>
      <button
        class="choice"
        type="button"
        aria-pressed=${day.is_coming === false ? "true" : "false"}
        ?disabled=${locked}
        @click=${choose(false)}
      >
        ${t("dayNotComing")}
      </button>
    </span>
    ${
      day.is_coming === true && times
        ? html`<span class="answer-times"
            >${timeInput("entry", t("dayArrives"))}${timeInput("exit", t("dayLeaves"))}</span
          >`
        : nothing
    }`;
}

// Why a day of a request cannot be answered, as Aula Connect tells it.
const LOCK_WORDS: Readonly<Record<RequestDayLock, TextKey>> = {
  today_or_past: "requestDayPast",
  closed: "requestDayClosed",
  deadline: "requestDeadlinePassed",
  unknown: "requestDayUnknown",
};

// `items` are the children the row answers for; `named` names them where the day is one answer.
function dayRow(
  day: DayAnswer,
  items: readonly RequestFor[],
  named: boolean,
  times: boolean,
  locked: boolean,
  lock: RequestDayLock | null,
  refused: unknown,
  ctx: ViewContext,
  state: CardState,
): TemplateResult {
  const { t } = ctx;
  const date = capitalize(formatWeekdayShortDate(day.date, ctx.language), ctx.language);
  const toggle = (): void => {
    if (day.split === undefined) {
      day.split = items.map((item) => ({ item, day: { ...day.shared } }));
    } else {
      Object.assign(day.shared, ...day.split.slice(0, 1).map((own) => own.day), {
        date: day.date,
      });
      day.split = undefined;
    }
    state.requestUpdate();
  };
  const split = day.split;
  const together = split === undefined && named;
  const shut = locked || lock !== null;
  const toggled = items.length > 1 && !shut;
  return html`<li class="answer-day">
    <span class="answer-date">${date}</span>
    ${
      split === undefined
        ? dayChoices(day.shared, date, times, shut, ctx, state)
        : html`<ul class="answer-split">
            ${split
              .filter((own) => items.includes(own.item))
              .map((own) => {
                const face = state.face(own.item.child);
                return html`<li class="answer-child">
                  <span class="answer-who"
                    >${faceImage(face, "mini")}<span>${face.name}</span></span
                  >
                  ${dayChoices(own.day, `${date}: ${face.name}`, times, shut, ctx, state)}
                </li>`;
              })}
          </ul>`
    }
    ${
      together || toggled
        ? html`<span class="answer-for">
            ${
              together
                ? html`<span class="ov-minis answer-faces" aria-hidden="true"
                      >${items.map((item) => faceImage(state.face(item.child), "mini"))}</span
                    ><span
                      >${t("answerFor", {
                        names: listOf(
                          items.map((item) => state.face(item.child).name),
                          ctx,
                        ),
                      })}</span
                    >`
                : nothing
            }
            ${
              toggled
                ? html`<button
                    class="text-button answer-split-toggle"
                    type="button"
                    @click=${toggle}
                  >
                    ${split === undefined ? t("answerSplit") : t("answerJoin")}
                  </button>`
                : nothing
            }
          </span>`
        : nothing
    }
    ${lock === null || locked ? nothing : html`<p class="field-help">${t(LOCK_WORDS[lock])}</p>`}
    ${
      refused === undefined
        ? nothing
        : html`<p class="field-error" role="alert">${errorText(refused, t)}</p>`
    }
  </li>`;
}

function requestWindow(
  answer: Answer,
  group: RequestGroup,
  items: readonly RequestFor[],
  ctx: ViewContext,
  close: () => void,
  state: CardState,
  send: () => void,
): TemplateResult {
  const go = whileOnline(state, WINDOW_WAIT);
  const { t } = ctx;
  const faces = group.items.map((item) => state.face(item.child));
  const range = formatDayRange(group.start, group.end, ctx.language, "long");
  const missing = group.items.some(
    (item) => item.request.missing_answer && answer.steps.get(item)?.done !== true,
  );
  const top = head(
    requestTitle(group, ctx),
    [
      listOf(
        faces.map((face) => face.name),
        ctx,
      ),
      range,
    ],
    [missing ? label(t("missingAnswer"), "warning") : label(t("answered"))],
    ctx,
    close,
    minis(faces, ctx, "window-faces"),
  );
  const [first] = group.items as readonly [RequestFor, ...RequestFor[]];
  const note = first.request.note
    ? html`<p class="window-note">
        ${icon("mdi:information-outline")}<span>${aula(first.request.note, ctx)}</span>
      </p>`
    : nothing;
  if (items.length === 0) return html`${top}${note}`;
  const nameOf = (item: RequestFor): string => state.face(item.child).name;
  const sentTo = items.filter((item) => stepOf(answer, item).done);
  const sentLine =
    sentTo.length > 0
      ? html`<p class="done-line">
            ${icon("mdi:check-circle-outline")}<span
              >${t("answerSentFor", { names: listOf(sentTo.map(nameOf), ctx) })}</span
            >
          </p>
          ${
            sentTo.some((item) => stepOf(answer, item).afterError === true)
              ? doneAfterError(t("afterRequestAnswered"), t)
              : nothing
          }`
      : nothing;
  if (sentTo.length === items.length) {
    return html`${top} ${sentLine}
      <div class="window-actions">
        <button class="filled-button" type="button" @click=${close}>${t("close2")}</button>
      </div>`;
  }
  const passed = first.request.deadline_passed;
  const locked = !first.request.can_answer || answer.busy;
  const times = first.request.times_required;
  const waiting = items.filter((item) => !stepOf(answer, item).done);
  // While sending, every child's answers stay as they were sent, the sent ones too.
  const rows = answer.busy ? answer.sending : waiting;
  // A time that cannot be read is not sent; anything else is sent as it is, for Aula Connect to judge.
  const problem = times && unreadable(answer, ctx) ? "kgTimeFormat" : undefined;
  // An answer holds one day at least, as Aula Connect takes no empty one.
  const some = waiting.every((item) =>
    answerableDays(daysFor(answer, item), item.request).some((day) => day.is_coming !== null),
  );
  const ready =
    problem === undefined && some && !waiting.some((item) => held(stepOf(answer, item)));
  // A refusal of one day is shown at that day.
  const refusedOn = (date: string): unknown =>
    waiting
      .map((item) => stepOf(answer, item).error)
      .find((error) => refusedAt(error, "date") === date);
  return html`${top} ${note}
    ${
      passed
        ? alert("warning", t("requestDeadlinePassed"))
        : group.deadline === null
          ? nothing
          : html`<p class="info-line">
              ${icon("mdi:calendar-clock")}<span
                >${t("answerByTitle")} ${formatShortDate(group.deadline, ctx.language)}</span
              >
            </p>`
    }
    <div class="field">
      <span class="field-label">${t("answerEveryDay")}</span>
      ${
        waiting.length > 1 && !locked
          ? html`<p class="field-help">
              ${t("answerHowTo", { names: listOf(waiting.map(nameOf), ctx) })}
            </p>`
          : nothing
      }
      <ul class="answer-days">
        ${answer.days.map((day) =>
          dayRow(
            day,
            rows,
            items.length > 1,
            times,
            locked,
            first.request.days.find((told) => told.date === day.date)?.locked ?? null,
            refusedOn(day.date),
            ctx,
            state,
          ),
        )}
      </ul>
    </div>
    <div class="field">
      <label class="field-label" for="answer-comment">${t("commentLabel")}</label>
      <textarea
        id="answer-comment"
        class="text-input"
        rows="2"
        maxlength=${ctx.limits.vacation_request_comment}
        .value=${answer.comment}
        ?disabled=${locked}
        @input=${(event: Event) => {
          answer.comment = (event.target as HTMLTextAreaElement).value;
          state.requestUpdate();
        }}
      ></textarea>
    </div>
    ${sentLine}
    ${waiting.map((item) => {
      const step = stepOf(answer, item);
      return stepFailure(
        state,
        step,
        ctx,
        t("answerFailedFor", { name: nameOf(item), error: actionErrorText(step.error, t) }),
      );
    })}
    ${listedNotes(
      state,
      items.flatMap((item) =>
        state.waiting.concerning({
          commands: ["vacation_request/answer"],
          children: [item.child.child_id],
          about: (about) => about.request_id === item.request.id,
        }),
      ),
      ctx,
      ...items.map((item) => stepOf(answer, item)),
    )}
    ${
      problem === undefined || locked
        ? nothing
        : html`<p class="window-note" role="alert">
            ${icon("mdi:information-outline")}<span
              >${t(problem, { example: clockText("14:30", ctx) })}</span
            >
          </p>`
    }
    ${
      ready && !passed
        ? html`<p class="info-line">
            ${icon("mdi:send-outline")}<span
              >${t("answerGoesTo", { names: listOf(waiting.map(nameOf), ctx) })}</span
            >
          </p>`
        : nothing
    }
    ${windowWait(
      state,
      t,
      waiting.map((item) => stepOf(answer, item)).find((step) => unsure(step.error)),
    )}
    <div class="window-actions">
      <button class="text-button" type="button" @click=${close}>
        ${closeText(
          t,
          items.map((item) => stepOf(answer, item)),
          answer.busy,
        )}
      </button>
      <button
        class="filled-button"
        type="button"
        ?disabled=${locked || !ready}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${go.click(() => {
          send();
        })}
      >
        ${answer.busy ? t("sending") : t("sendAnswer")}
      </button>
    </div>`;
}

/**
 * Shows a request's row, once for every child it is asked of; a tap opens its window. `mark` is
 * what a request awaiting an answer is labelled, "Mangler svar" unless given.
 */
export function requestRow(
  group: RequestGroup,
  ctx: ViewContext,
  state: CardState,
  answered: () => void,
  mark = ctx.t("missingAnswer"),
): TemplateResult {
  const { t } = ctx;
  const key = `request|${group.key}`;
  const faces = group.items.map((item) => state.face(item.child));
  return html`<li>
    <button
      class="family-row"
      type="button"
      aria-haspopup="dialog"
      data-detail=${key}
      @click=${() => {
        openRequestGroup(state, group, key, answered);
      }}
    >
      ${minis(faces, ctx, "family-faces")}
      <span class="family-text">
        <span class="family-title">${requestTitle(group, ctx)}</span>
        <span class="family-sub">${requestLine(group, ctx)}</span>
      </span>
      ${
        group.missing
          ? html`${label(mark, "warning")}${icon("mdi:chevron-right", "chevron-end")}`
          : html`<ha-icon
              class="chevron-end answered-mark"
              icon="mdi:check-circle"
              role="img"
              aria-label=${t("answered")}
            ></ha-icon>`
      }
    </button>
  </li>`;
}
