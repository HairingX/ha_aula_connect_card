/**
 * The window a lesson or an event of the whole timetable opens: a modal dialog with everything
 * the card knows of it, closed by its button, by Escape or by a tap outside it. It shows; the
 * parts that act on Aula are given to it. Its time stands first, as a ticket with the day's tile;
 * the rest follows in quiet sections, the guardian's answer and the meeting's times last.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { eventErrorText } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import {
  capitalize,
  formatDay,
  formatDayRange,
  formatShortDate,
  formatWeekdayShortDate,
} from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import type { Day } from "../core/types.ts";
import type { DetailView, EventDetail, LessonDetail, Moment } from "../model/details.ts";
import {
  alert,
  aula,
  icon,
  label,
  listOf,
  loading,
  segments,
  time,
  timeSpan,
} from "./primitives.ts";
import { head, modal, row, section, ticket } from "./window.ts";
import { rich } from "./rich.ts";

const TYPES: Readonly<Record<string, TextKey>> = {
  event: "typeEvent",
  school_home_meeting: "typeSchoolHome",
  parental_meeting: "typeParents",
  lesson: "typeLesson",
  excursion: "typeExcursion",
};

const ABOUT: Readonly<Record<string, TextKey>> = {
  school_home_meeting: "aboutTalk",
  parental_meeting: "aboutMeeting",
};

const ROLES: Readonly<Record<string, TextKey>> = {
  teacher: "roleTeacher",
  "preschool-teacher": "roleEducator",
  pedagogue: "roleEducator",
  leader: "roleLeader",
};

// The answer's word, and its mark: a tick for yes, so that it is seen at a glance.
const ANSWERS: Readonly<Record<string, readonly [TextKey, string]>> = {
  accepted: ["answerAccepted", "mdi:check"],
  declined: ["answerDeclined", "mdi:close-circle-outline"],
  waiting: ["answerWaiting", "mdi:help-circle-outline"],
  tentative: ["answerTentative", "mdi:help-circle-outline"],
};

function dayText(day: Day, ctx: ViewContext): string {
  return capitalize(formatDay(day, ctx.language), ctx.language);
}

// A moment on a day of its own: its date, with its weekday when `long`, then its time.
function moment(item: Moment, ctx: ViewContext, long = false): TemplateResult {
  const date = long
    ? capitalize(formatWeekdayShortDate(item.day, ctx.language), ctx.language)
    : formatShortDate(item.day, ctx.language);
  return html`<span class="tabular detail-moment">${date} ${time(item.at, ctx)}</span>`;
}

function lesson(
  view: LessonDetail,
  ctx: ViewContext,
  close: () => void,
  note: unknown,
): TemplateResult {
  const { status } = view;
  const { t } = ctx;
  const rows = [
    ...(view.room ? [row(t("room"), aula(view.room, ctx))] : []),
    ...(view.teachers.length > 0
      ? [row(t("teachers"), aula(listOf(view.teachers, ctx), ctx))]
      : []),
    ...(status
      ? [
          row(
            t("change"),
            status.kind === "substitute"
              ? label(html`${icon("mdi:account-switch-outline")}${t("substitute")}`, "warning")
              : label(
                  html`${icon("mdi:alert-circle-outline")}${aula(status.text, ctx)}`,
                  "warning",
                ),
          ),
        ]
      : []),
  ];
  return html`${head(
    html`${view.color ? html`<span class="detail-dot" aria-hidden="true"></span>` : nothing}${aula(view.title, ctx)}`,
    [t("typeLesson"), ...(view.raw === undefined ? [] : [aula(view.raw, ctx)])],
    [],
    ctx,
    close,
  )}${note}
  ${ticket(view.day, undefined, timeSpan(view.start, view.end, ctx), [dayText(view.day, ctx)], ctx)}
  ${section(t("aboutLesson"), rows)}`;
}

// The event's own time: its span within a day, from one day's time to another's, or its days.
function ownTime(view: EventDetail, ctx: ViewContext, place: readonly unknown[]): TemplateResult {
  const { t } = ctx;
  if (view.allDay) {
    return view.first === view.last
      ? ticket(view.first, undefined, t("allDay"), [dayText(view.first, ctx), ...place], ctx)
      : ticket(
          view.first,
          undefined,
          formatDayRange(view.first, view.last, ctx.language, "long"),
          [t("allDay"), ...place],
          ctx,
        );
  }
  return view.first === view.last
    ? ticket(
        view.first,
        undefined,
        timeSpan(view.start, view.end, ctx),
        [dayText(view.first, ctx), ...place],
        ctx,
      )
    : ticket(
        view.first,
        undefined,
        html`<span class="tabular">${time(view.start, ctx)} → ${time(view.end, ctx)}</span>`,
        [formatDayRange(view.first, view.last, ctx.language, "long"), ...place],
        ctx,
      );
}

// The whole event beside the time booked in it: its span where it is on the booked day, else its
// days and times.
function whole(view: EventDetail, day: Day, ctx: ViewContext): TemplateResult {
  const span =
    view.allDay || view.first !== view.last
      ? html`${capitalize(formatWeekdayShortDate(view.first, ctx.language), ctx.language)}
        ${view.allDay ? nothing : time(view.start, ctx)} →
        ${capitalize(formatWeekdayShortDate(view.last, ctx.language), ctx.language)}
        ${view.allDay ? nothing : time(view.end, ctx)}`
      : view.first === day
        ? timeSpan(view.start, view.end, ctx)
        : html`${dayText(view.first, ctx)} ${timeSpan(view.start, view.end, ctx)}`;
  return html`<p class="detail-whole">
    <span class="detail-whole-label">${ctx.t("detailWhole")}</span>
    <span class="tabular">${span}</span>
  </p>`;
}

function people(view: EventDetail, ctx: ViewContext): TemplateResult[] {
  const { t } = ctx;
  const { creator, invited } = view;
  const role = creator && ROLES[creator.role];
  return [
    ...(creator
      ? [row(t("createdBy"), segments([aula(creator.name, ctx), ...(role ? [t(role)] : [])]))]
      : []),
    ...(view.coOrganizers.length > 0
      ? [row(t("coOrganizers"), aula(listOf(view.coOrganizers, ctx), ctx))]
      : []),
    ...(view.groups.length > 0 || invited
      ? [
          row(
            t("invited"),
            html`${view.groups.length > 0 ? html`<span class="detail-line">${aula(listOf(view.groups, ctx), ctx)}</span>` : nothing}${
              invited
                ? html`<span class="detail-line detail-quiet"
                    >${t("answeredOf", { n: invited.answered, of: invited.invited })}</span
                  >`
                : nothing
            }`,
          ),
        ]
      : []),
  ];
}

function reply(view: EventDetail, ctx: ViewContext): TemplateResult[] {
  const { t } = ctx;
  const { answer, deadline } = view;
  const known = answer && ANSWERS[answer.value];
  return [
    ...(answer
      ? [
          row(
            t("yourAnswer"),
            html`${label(
              known
                ? html`${icon(known[1])}${t(known[0])}`
                : html`${icon("mdi:reply-outline")}${aula(answer.value, ctx)}`,
              "detail-answer",
            )}${answer.at ? html` <span class="detail-quiet">${moment(answer.at, ctx)}</span>` : nothing}`,
          ),
        ]
      : []),
    ...(deadline
      ? [
          row(
            t("deadline"),
            html`${moment(deadline, ctx, true)}
            ${deadline.passed ? label(t("deadlinePassed"), "warning") : nothing}`,
          ),
        ]
      : []),
    ...(view.attachments > 0
      ? [row(t("attachments"), t("attachmentsInAula", { n: view.attachments }))]
      : []),
  ];
}

/** The parts of an event's window that act on Aula: under the answer, and the meeting's times. */
export interface DetailActs {
  /** What answers the invitation. */
  readonly reply: unknown;
  /** What books, moves or declines the meeting's time. */
  readonly meeting: unknown;
}

const NO_ACTS: DetailActs = { reply: nothing, meeting: nothing };

function event(
  view: EventDetail,
  ctx: ViewContext,
  close: () => void,
  note: unknown,
  acts: DetailActs,
): TemplateResult {
  const { booked } = view;
  const { t } = ctx;
  const type = TYPES[view.type];
  const marks = [
    ...(view.deleted ? [label(html`${icon("mdi:delete-outline")}${t("deleted")}`, "warning")] : []),
    ...(view.private ? [label(html`${icon("mdi:lock-outline")}${t("private")}`)] : []),
  ];
  // The ticket names the place of the time it shows; another place is said below.
  const about = section(
    t(ABOUT[view.type] ?? "aboutEvent"),
    booked && view.location ? [row(t("detailPlace"), aula(view.location, ctx))] : [],
    view.text ? rich(view.html, ctx, "detail-text") : nothing,
  );
  const who = people(view, ctx);
  const answered = reply(view, ctx);
  const side =
    who.length > 0 ||
    answered.length > 0 ||
    acts.reply !== nothing ||
    acts.meeting !== nothing ||
    view.loading ||
    view.error !== undefined;
  return html`${head(
      aula(view.title, ctx),
      [...(type ? [t(type)] : []), ...(view.institution ? [aula(view.institution, ctx)] : [])],
      marks,
      ctx,
      close,
    )}${note}
    <div class="detail-cols">
      <div class="detail-col">
        ${
          booked
            ? html`${ticket(
                booked.day,
                t("bookedTime"),
                timeSpan(booked.start, booked.end, ctx),
                [
                  dayText(booked.day, ctx),
                  ...(booked.location ? [aula(booked.location, ctx)] : []),
                ],
                ctx,
              )}${whole(view, booked.day, ctx)}`
            : ownTime(view, ctx, view.location ? [aula(view.location, ctx)] : [])
        }
        ${about}
      </div>
      ${
        side
          ? html`<div class="detail-col">
              ${section(t("people"), who)}${section(t("reply"), answered, acts.reply)}
              ${section(t("meetingTimes"), [], acts.meeting)} ${view.loading ? loading(t) : nothing}
              ${view.error === undefined ? nothing : alert("warning", eventErrorText(view.error, t))}
            </div>`
          : nothing
      }
    </div>`;
}

/**
 * Shows a lesson's or an event's window, with `note` under its head and an event's `acts`. `close`
 * is called when it is asked to close: by its button, by Escape, or by a tap outside it, on its
 * backdrop.
 */
export function detailDialog(
  view: DetailView,
  ctx: ViewContext,
  close: () => void,
  note: unknown = nothing,
  acts: DetailActs = NO_ACTS,
): TemplateResult {
  return modal(
    view.kind === "lesson" ? lesson(view, ctx, close, note) : event(view, ctx, close, note, acts),
    close,
    view.kind === "lesson" && view.color ? `--subject: ${view.color}` : "",
  );
}
