/**
 * The small pieces every card's templates are made of.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { errorText } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import {
  capitalize,
  dayPeriods,
  formatDayMonth,
  formatDayNumber,
  formatDaysAhead,
  formatShortDate,
  formatTime,
  formatTimeParts,
  formatWeekday,
  formatWeekdayShort,
  formatWeekdayShortDate,
  daysBetween,
  instant,
  startOfWeek,
  weekNumber,
} from "../core/dates.ts";
import type { TextKey, Translate } from "../core/i18n.ts";
import { glue } from "../core/text.ts";
import type { Child, Day } from "../core/types.ts";
import type { Fact, LessonStatus, TimedEvent } from "../model/blocks.ts";
import type { ChildState } from "../model/child.ts";
import type { DetailTarget } from "../model/details.ts";
import { eventKey } from "../model/days.ts";
import { parseClock } from "../model/presence.ts";
import type { CardState, Face } from "./card.ts";

/** Shows an mdi icon, hidden from screen readers. */
export function icon(name: string, cls = ""): TemplateResult {
  return html`<ha-icon class=${cls} icon=${name} aria-hidden="true"></ha-icon>`;
}

/** Shows a message in the look of Home Assistant's alerts; an error or warning is announced. */
export function alert(kind: "error" | "warning" | "info", message: string): TemplateResult {
  const name = kind === "info" ? "mdi:information-outline" : "mdi:alert-circle-outline";
  return html`<div class="alert ${kind}" role=${kind === "info" ? "status" : "alert"}>
    ${icon(name)}<span>${message}</span>
  </div>`;
}

/**
 * Shows, in one line, what Aula Connect's options do not let the user do, as the text `off`
 * says.
 */
export function turnedOff(off: TextKey, t: Translate): TemplateResult {
  return html`<p class="window-note off">
    ${icon("mdi:toggle-switch-off-outline")}<span>${t(off)}</span>
  </p>`;
}

/** Shows an error from the API. */
export function apiError(error: unknown, t: Translate): TemplateResult {
  return alert("error", errorText(error, t));
}

/** Shows a line saying what a window has done so far, as it offers the rest again. */
export function doneSoFar(text: string): TemplateResult {
  return html`<p class="info-line">${icon("mdi:check")}<span>${text}</span></p>`;
}

/** Shows errors from the API, each text once, as errors that come the same way say the same. */
export function apiErrors(errors: readonly unknown[], t: Translate): TemplateResult[] {
  const texts = new Map(errors.map((error) => [errorText(error, t), error] as const));
  return [...texts.values()].map((error) => apiError(error, t));
}

/** Shows what keeps a child's data from being shown, or comes with it; nothing when all is well. */
export function childState(state: ChildState, t: Translate): TemplateResult | typeof nothing {
  if (state.kind === "loading") return loading(t);
  return state.error === undefined ? nothing : apiError(state.error, t);
}

/** Shows that data is on its way. */
export function loading(t: Translate): TemplateResult {
  return html`<p class="status" role="status" aria-busy="true">
    <span class="pulse" aria-hidden="true"></span>${t("loading")}
  </p>`;
}

/** What reads what a card shows again on a tap, and whether it is doing so. */
export interface Refresh {
  /** Whether it is being read again. */
  readonly busy: boolean;
  /** Reads it again now. */
  readonly run: () => void;
}

/** Shows, at the end of a line of its own, the button that reads what is shown again now. */
export function refreshButton(refresh: Refresh, t: Translate): TemplateResult {
  return html`<div class="refresh-line">
    <button
      class="text-button refresh-button"
      type="button"
      ?disabled=${refresh.busy}
      @click=${() => {
        refresh.run();
      }}
    >
      ${icon("mdi:refresh", refresh.busy ? "is-turning" : "")}<span
        >${t(refresh.busy ? "refreshingNow" : "refresh")}</span
      >
    </button>
  </div>`;
}

/** Shows, quietly, that data is being renewed. */
export function refreshing(t: Translate): TemplateResult {
  return html`<p class="status" role="status">${t("updating")}</p>`;
}

/**
 * Shows Aula's own text, marked as Danish when the cards are in English, for screen readers; its
 * dashes and dots never begin or end a line.
 */
export function aula(text: string, ctx: ViewContext): TemplateResult | string {
  const shown = glue(text);
  return ctx.lang === "da" ? shown : html`<span lang="da">${shown}</span>`;
}

/** Shows a time of day, with AM and PM set smaller, so a 12-hour time stays narrow. */
export function time(text: string, ctx: ViewContext, cls = ""): TemplateResult | typeof nothing {
  const at = instant(text);
  if (!at) return nothing;
  return html`<time class=${cls} datetime=${text}
    >${formatTimeParts(at, ctx.language, ctx.zone, ctx.amPm).map((part) =>
      part.type === "dayPeriod" ? html`<span class="period">${part.value}</span>` : part.value,
    )}</time
  >`;
}

/**
 * Shows a time span, such as "08.00–12.55" or "8:00 AM – 12:55 PM", kept on one line. Where a
 * wall screen's column is too narrow, a 12-hour span may break before its dash, never after it.
 */
export function timeSpan(start: string, end: string, ctx: ViewContext): TemplateResult {
  // Thin spaces set the dash off from AM and PM, which would otherwise run into it; a word
  // joiner keeps the dash with the time after it.
  return html`<span class="tabular span"
    >${time(start, ctx)}${ctx.amPm ? "\u2009–\u2060\u202f" : "–\u2060"}${time(end, ctx)}</span
  >`;
}

/** Returns a time of day as text. */
export function timeText(text: string, ctx: ViewContext): string {
  const at = instant(text);
  return at ? formatTime(at, ctx.language, ctx.zone, ctx.amPm) : "";
}

/** Shows a label: Home Assistant's dense, non-interactive `ha-label`. */
export function label(content: unknown, cls = ""): TemplateResult {
  return html`<span class="label ${cls}">${content}</span>`;
}

/** Shows the "Nu" label of the lesson going on, with its dot in the theme's colour. */
export function nowLabel(t: Translate): TemplateResult {
  return label(html`<span class="dot" aria-hidden="true"></span>${t("now")}`, "now");
}

/** Shows a child's initial in a circle. */
function avatar(child: Child): TemplateResult {
  return html`<span class="avatar" aria-hidden="true"
    >${child.first_name.charAt(0).toUpperCase()}</span
  >`;
}

/** Shows a child's face: its picture, else its initial in a circle. */
export function faceImage(face: Face, cls = ""): TemplateResult {
  return face.picture
    ? html`<img class="face ${cls}" src=${face.picture} alt="" />`
    : html`<span class="face initial ${cls}" aria-hidden="true"
        >${face.name.charAt(0).toUpperCase()}</span
      >`;
}

/** Marks a picture once it came or failed, so that what stands under it meanwhile gives way or stays. */
export function settle(event: Event): void {
  (event.currentTarget as HTMLElement).dataset.loaded = event.type === "load" ? "loaded" : "failed";
}

/** Returns the name a guardian's entry is shown by: the guardian's, else the entry's id. */
export function guardianName(entry: Child): string {
  return entry.guardian || entry.entry_id;
}

/**
 * Returns when a day is, from today, in a sentence: "yesterday", "today", "tomorrow", a weekday
 * within a week either way, a date further back, or a weekday and date further ahead.
 */
export function whenText(day: Day, ctx: ViewContext): string {
  const ahead = daysBetween(ctx.today, day);
  if (ahead === -1) return ctx.t("whenYesterday");
  if (ahead === 0) return ctx.t("whenToday");
  if (ahead === 1) return ctx.t("whenTomorrow");
  if (Math.abs(ahead) < 7) return formatWeekday(day, ctx.language);
  return ahead < 0 ? formatShortDate(day, ctx.language) : formatWeekdayShortDate(day, ctx.language);
}

/** Returns when something was written, from today, as {@link whenText} says it, capitalised. */
export function agoText(day: Day, ctx: ViewContext): string {
  return capitalize(whenText(day, ctx), ctx.language);
}

/**
 * Shows the faces of the children something concerns, side by side and overlapping, with their
 * names for a screen reader.
 */
export function minis(faces: readonly Face[], ctx: ViewContext, cls = ""): TemplateResult {
  return html`<span class="ov-minis ${cls}"
    >${faces.map((face) => faceImage(face, "mini"))}<span class="sr"
      >${listOf(
        faces.map((face) => face.name),
        ctx,
      )}</span
    ></span
  >`;
}

/** A lesson's status in a word, and its mark. */
export const LESSON_STATUSES: Readonly<Record<LessonStatus["kind"], readonly [TextKey, string]>> = {
  substitute: ["substitute", "mdi:account-switch-outline"],
  unknown: ["lessonStatusUnknown", "mdi:help-circle-outline"],
};

/** The icon of an event, by Aula's type. */
export function eventIcon(type: string): string {
  switch (type) {
    case "event":
      return "mdi:calendar-star-outline";
    case "excursion":
      return "mdi:bus";
    case "school_home_meeting":
    case "parental_meeting":
    case "performance_meeting":
      return "mdi:account-group-outline";
    case "holiday":
    case "presence_holiday":
      return "mdi:beach";
    case "vacation_registration":
      return "mdi:calendar-check-outline";
    default:
      return "mdi:calendar-blank-outline";
  }
}

/**
 * Shows a fact of a day's header in words, with its icon: a whole-day event, with its place,
 * or a birthday, spoken in full. Text, not a chip. `after`
 * follows in the same run of text, such as the days the fact is on.
 */
export function fact(item: Fact, ctx: ViewContext, after: unknown = nothing): TemplateResult {
  if (item.kind === "event") {
    const { event } = item;
    const title = aula(event.title, ctx);
    // The place's dot is cut where it would begin a line, so no line ends with one.
    return html`<span class="fact"
      >${icon(eventIcon(event.type))}${
        event.location
          ? segments([title, html`${aula(event.location, ctx)}${after}`])
          : html`<span>${title}${after}</span>`
      }</span
    >`;
  }
  const name = item.birthday.name;
  return html`<span class="fact"
    >${icon("mdi:cake-variant-outline")}<span
      ><span aria-hidden="true">${aula(name, ctx)}</span
      ><span class="sr">${birthdays([name], ctx)}</span>${after}</span
    ></span
  >`;
}

/** Returns a day's birthdays as one sentence: "Alma, Bo and Carl have a birthday". */
export function birthdays(people: readonly string[], ctx: ViewContext): string {
  return ctx.t("birthdayOf", { n: people.length, names: listOf(people, ctx) });
}

/** Shows a count of a kind of fact in a summary, as "2 begivenheder", with the kind's icon. */
export function counted(name: string, text: string): TemplateResult {
  return html`<span class="fact">${icon(name)}<span>${text}</span></span>`;
}

/**
 * Shows what opens a lesson's or an event's window: a button over its whole row, so that a tap
 * anywhere on the row opens it, and never folds what it is in.
 */
export function opensWindow(
  content: unknown,
  key: string,
  target: DetailTarget,
  state: CardState,
  cls = "",
): TemplateResult {
  return html`<button
    class="opens ${cls}"
    type="button"
    aria-haspopup="dialog"
    data-detail=${key}
    @click=${(tap: Event) => {
      tap.stopPropagation();
      state.showDetail(target, key);
    }}
  >
    ${content}
  </button>`;
}

/** Where a stack of facts opens an event's window: on the card, for the child. */
export interface FactOpener {
  /** The card. */
  readonly state: CardState;
  /** The child whose day it is. */
  readonly child: Child;
}

/**
 * Shows a day's whole-day events a line each, each a button that opens its window, and its
 * birthdays as one line.
 */
export function factStack(items: readonly Fact[], ctx: ViewContext, opens: FactOpener): unknown {
  const events = items.filter((item) => item.kind === "event");
  const people = items.flatMap((item) => (item.kind === "birthday" ? [item.birthday.name] : []));
  return items.length === 0
    ? nothing
    : html`<ul class="facts">
        ${events.map((item) => {
          const { event } = item;
          const key = `fact|${String(opens.child.child_id)}|${eventKey(event)}`;
          return html`<li>
            ${opensWindow(fact(item, ctx), key, { kind: "event", event, child: opens.child }, opens.state, "fact-open")}
          </li>`;
        })}
        ${
          people.length > 0
            ? html`<li>${counted("mdi:cake-variant-outline", birthdays(people, ctx))}</li>`
            : nothing
        }
      </ul>`;
}

/** The lines a text folded after a number of lines may show beyond them rather than be folded. */
export const FOLD_SLACK = 2;

/**
 * Shows the button that unfolds or folds what is kept by `key`: its words and a chevron, or with
 * `unfold` an unfold mark alone, its words left to a screen reader.
 */
export function more(
  key: string,
  open: boolean,
  fallback: boolean,
  text: string,
  state: CardState,
  ctx: ViewContext,
  unfold = false,
): TemplateResult {
  return html`<button
    class="more"
    type="button"
    aria-expanded=${open ? "true" : "false"}
    @click=${() => {
      state.toggle(key, fallback);
    }}
  >
    <span class=${unfold ? "sr" : "more-text"}>${open ? ctx.t("showLess") : text}</span>${
      unfold
        ? icon(open ? "mdi:unfold-less-horizontal" : "mdi:unfold-more-horizontal")
        : icon("mdi:chevron-down", "chevron")
    }
  </button>`;
}

/**
 * Shows parts of a line with a dot between them. Each dot belongs to the part after it, and one
 * that would begin a line is cut off, so that no line ends or begins with a dot.
 */
export function segments(parts: readonly unknown[], cls = ""): TemplateResult {
  return html`<span class="segs ${cls}"
    ><span class="segs-in"
      >${parts.map(
        (part, index) =>
          html`<span class="seg"
            >${index > 0 ? html`<span class="sr">, </span>` : nothing}${part}</span
          >`,
      )}</span
    ></span
  >`;
}

/**
 * Returns a day's title: "I går", "I dag" and "I morgen" named, another day its weekday, short with
 * `short`.
 */
export function dayTitle(day: Day, ctx: ViewContext, short = false): string {
  return (
    namedDay(day, ctx) ??
    capitalize(
      short ? formatWeekdayShort(day, ctx.language) : formatWeekday(day, ctx.language),
      ctx.language,
    )
  );
}

/** Returns the name of yesterday, today or tomorrow, as a title; undefined for another day. */
export function namedDay(day: Day, ctx: ViewContext): string | undefined {
  const ahead = daysBetween(ctx.today, day);
  if (ahead === -1) return ctx.t("yesterday");
  if (ahead === 0) return ctx.t("today");
  return ahead === 1 ? ctx.t("tomorrow") : undefined;
}

/**
 * Returns a day's date line, in parts: "29. oktober" for today and tomorrow, else "2. november"
 * and its distance, "om 3 dage". A relative word never stands without its date.
 */
export function dateLine(day: Day, ctx: ViewContext): string[] {
  const ahead = daysBetween(ctx.today, day);
  if (ahead <= 1) return [formatDayMonth(day, ctx.language)];
  return [formatDayMonth(day, ctx.language), formatDaysAhead(ahead, ctx.language)];
}

/** Shows the date tile: the weekday over the day of the month. */
export function tile(day: Day, ctx: ViewContext): TemplateResult {
  return html`<span class="tile" aria-hidden="true">
    <span class="weekday">${formatWeekdayShort(day, ctx.language)}</span>
    <span class="number">${formatDayNumber(day, ctx.language)}</span>
  </span>`;
}

/** Shows a day's heading: its title, then its date line, read as one ("I morgen, 30. oktober"). */
export function heading(day: Day, ctx: ViewContext): TemplateResult {
  return html`<span class="heading">
    <span class="title">${dayTitle(day, ctx)}<span class="sr">,</span></span>
    ${segments(dateLine(day, ctx), "date-line")}
  </span>`;
}

/** Shows a day's school hours with a clock. */
export function hours(span: { start: string; end: string }, ctx: ViewContext): TemplateResult {
  return html`<span class="hours"
    >${icon("mdi:clock-outline")}${timeSpan(span.start, span.end, ctx)}</span
  >`;
}

/** Shows a heading of a level from 3 to 5; lit cannot bind a tag's name. */
export function headingOf(level: number, content: unknown, cls = ""): TemplateResult {
  switch (level) {
    case 3:
      return html`<h3 class=${cls}>${content}</h3>`;
    case 4:
      return html`<h4 class=${cls}>${content}</h4>`;
    default:
      return html`<h5 class=${cls}>${content}</h5>`;
  }
}

/**
 * Shows when an event is on a day: its span within the day, or only its start with `startOnly`;
 * "8:00 AM →" on the first of several days, "→ 2:00 PM" on the last, and "All day" between.
 */
export function eventWhen(item: TimedEvent, ctx: ViewContext, startOnly = false): unknown {
  const { event } = item;
  switch (item.span) {
    case "within":
      return startOnly ? time(event.start, ctx) : timeSpan(event.start, event.end, ctx);
    case "from":
      return html`<span class="tabular">${time(event.start, ctx)} →</span>`;
    case "until":
      return html`<span class="tabular">→ ${time(event.end, ctx)}</span>`;
    default:
      return ctx.t("allDay");
  }
}

/** Shows the who line: a child's initial and name, and what the card is about. */
export function who(child: Child, meta: readonly string[]): TemplateResult {
  return html`<span class="who"
    >${avatar(child)}${segments([
      html`<span class="who-name">${child.first_name}</span>`,
      ...meta.map((part) => html`<span class="who-meta">${part}</span>`),
    ])}</span
  >`;
}

const lists = new Map<string, Intl.ListFormat>();

/** Returns words joined as a sentence: "Ida, Bo og Oskar", "Ida, Bo, and Oskar". */
export function listOf(words: readonly string[], ctx: ViewContext): string {
  let list = lists.get(ctx.lang);
  if (!list) {
    list = new Intl.ListFormat(ctx.lang, { type: "conjunction" });
    lists.set(ctx.lang, list);
  }
  return list.format(words);
}

/** Returns children's names joined as a sentence: "Ida og Oskar", "Ida and Oskar". */
export function names(children: readonly Child[], ctx: ViewContext): string {
  return listOf(
    children.map((child) => child.first_name),
    ctx,
  );
}

/** Returns a weekday's abbreviation as a word in a sentence: "lør." in Danish, "Sat" in English. */
export function weekdayWord(day: Day, ctx: ViewContext): string {
  const short = formatWeekdayShort(day, ctx.language);
  return ctx.lang === "da" ? `${short.toLocaleLowerCase(ctx.language)}.` : short;
}

/**
 * Shows where a list of days goes into another week: a thin line with the new week's number, in
 * a list item where `item` is set. Nothing where `day` is in the week of `previous`, or there is
 * no `previous`.
 */
export function weekBreak(
  day: Day,
  previous: Day | undefined,
  ctx: ViewContext,
  item = false,
): TemplateResult | typeof nothing {
  if (previous === undefined || startOfWeek(previous) === startOfWeek(day)) return nothing;
  const text = ctx.t("weekNumber", { n: weekNumber(day) });
  return item
    ? html`<li class="week-break" role="separator"><span>${text}</span></li>`
    : html`<div class="week-break" role="separator"><span>${text}</span></div>`;
}

/**
 * Returns a time of day written "HH:MM" as Home Assistant's profile writes times, such as "07.05"
 * or "7:05 AM"; the empty time is the empty text.
 */
export function clockText(clock: string, ctx: ViewContext): string {
  if (clock === "") return "";
  const at = new Date(Date.UTC(2000, 0, 1, Number(clock.slice(0, 2)), Number(clock.slice(3, 5))));
  return formatTime(at, ctx.language, "UTC", ctx.amPm);
}

/** Returns two times of day "HH:MM" as a span, "08.00–12.55" or "8:00 AM – 12:55 PM". */
export function clockSpan(from: string, to: string, ctx: ViewContext): string {
  // Thin spaces set the dash off from AM and PM, and a word joiner keeps it with the time after.
  return `${clockText(from, ctx)}${ctx.amPm ? "\u2009–\u2060\u202f" : "–"}${clockText(to, ctx)}`;
}

/**
 * Returns a time of day the user wrote, in 24 hours, or in 12 with AM or PM as Home Assistant's
 * language writes them or in Latin letters, as "HH:MM"; the empty text is the empty time, and a
 * text that cannot be read undefined.
 */
export function readClock(text: string, ctx: ViewContext): string | undefined {
  return parseClock(text, dayPeriods(ctx.language));
}
