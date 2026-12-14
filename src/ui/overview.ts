/**
 * The overview's three looks: a row per child, a column per child, and a board of large tiles for
 * the children themselves. Each shows the day that matters now, the child's presence today, what
 * to bring, and the important notes; under them the pages, and what is coming the next week.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import {
  capitalize,
  daysBetween,
  formatDay,
  formatShortDate,
  formatTime,
  formatWeekday,
  formatWeekdayShort,
} from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import type { Look } from "../core/selection.ts";
import type { Child, Day, OpeningHours, PackItem, PlanType, Vacation } from "../core/types.ts";
import {
  ABSENCE_ICON,
  GALLERY_ICON,
  CONTACTS_ICON,
  MESSAGES_ICON,
  NEWS_ICON,
  NOTIFICATIONS_ICON,
  type Paths,
} from "../config/family.ts";
import type { BoardSettings, LookSettings } from "../config/looks.ts";
import type { RequestGroup, VacationGroup } from "../model/absence.ts";
import { eventKey, isHolidayEvent } from "../model/days.ts";
import type { LessonRow, TimetableRow } from "../model/blocks.ts";
import { oneLine } from "../model/notes.ts";
import { allowing } from "../model/family.ts";
import { dayHours, type ClosedFor } from "../model/hours.ts";
import { dayBar, type DayBar } from "../model/daybar.ts";
import type {
  ComingItem,
  ImportantDue,
  OverviewChild,
  OverviewView,
  PresenceView,
  TileView,
} from "../model/overview.ts";
import { subjectKey, type SubjectLabel } from "../model/subjects.ts";
import { packIcon } from "../model/things.ts";
import { planNotes, renderDayBar, subjectColor, subjectLabel, type BarAxis } from "./blocks.ts";
import { renderAttention, renderAttentionStrip, type AttentionView } from "./attention.ts";
import type { CardState } from "./card.ts";
import { schoolClock } from "./clock.ts";
import { openHours } from "./hours.ts";
import {
  aula,
  childState,
  clockText,
  eventIcon,
  faceImage,
  factStack,
  icon,
  minis,
  names,
  segments,
  timeSpan,
  timeText,
  weekBreak,
  weekdayWord,
} from "./primitives.ts";
import { openSick, sickLabel, type SickOptions } from "./sick.ts";
import { dayWord, leaveText, whoText } from "./plan-lines.ts";
import type { DayTimes } from "./presence.ts";
import { minutesOf, nextSchoolDay } from "../model/presence.ts";
import { requestRow } from "./vacation-requests.ts";
import { whileOnline, windowWait, WINDOW_WAIT } from "./outcome.ts";
import { head, modal, row, section, ticket } from "./window.ts";
import { rich } from "./rich.ts";
import { canChange, packEdit, type PackScope } from "./pack.ts";
import { packThing } from "./things.ts";

/** What the overview knows of Fravær, besides each child's day. */
export interface AbsenceView {
  /** The requests awaiting an answer, once for every child they are asked of. */
  readonly requests: readonly RequestGroup[];
  /** Whether a child has requests awaiting an answer that could not be read. */
  readonly requestsFailed: boolean;
  /** The vacation each child is on today, by child id; none for a child on none. */
  readonly ongoing: ReadonlyMap<number, Vacation>;
  /** The vacations starting within the overview's week, once for every child they are for. */
  readonly coming: readonly VacationGroup[];
  /** Whether a child's vacations could not be read, and none had been. */
  readonly vacationsFailed: boolean;
  /** Called once a request is answered, so that the requests are read again. */
  readonly answered: () => void;
}

/** A child as the overview shows it, with what it is shown with. */
export interface ShownChild {
  /** The child. */
  readonly item: OverviewChild;
  /** How the overview is shown. */
  readonly options: OverviewOptions;
}

/** What a child's window links to, each asked as the card has it at the time. */
export interface ChildLinks {
  /**
   * The child as the overview shows it now, with what it is shown with; undefined where it is no
   * longer shown.
   */
  readonly current: (id: number) => ShownChild | undefined;
  /** A child's coming and going on a day, as Tider says it; undefined until it has come. */
  readonly times: (child: Child, day: Day) => DayTimes | undefined;
  /** Opens Tider's sheet of a child's day; `key` is the opening button's `data-detail`. */
  readonly plan: (child: Child, day: Day, key: string) => void;
  /** Opens the window that registers a vacation for the child; undefined where none may. */
  readonly vacation: (child: Child) => ((key: string) => void) | undefined;
}

/** The request rows the overview shows before it sends to Fravær for the rest. */
export const BAND_ROWS = 2;

/** How the overview is shown. */
export interface OverviewOptions {
  /** The look. */
  readonly look: Look;
  /** The views its tiles go to. */
  readonly paths: Paths;
  /** How a child is reported sick and written about. */
  readonly sick: SickOptions;
  /** What it knows of Fravær. */
  readonly absence: AbsenceView;
  /** How many posts are unread. */
  readonly news: number;
  /** How many pictures are unseen. */
  readonly gallery: number;
  /** How many items are unread in every area of Aula. */
  readonly notifications: number;
  /** How many threads are unread; undefined where no login lets the user read the messages. */
  readonly messages: number | undefined;
  /** What waits for the family, and who of the guardians has read it. */
  readonly attention: AttentionView;
  /** Whether a login allows the contact lists. */
  readonly contacts: boolean;
  /** Shows another day, or the day that matters again for none. */
  readonly browse: (day: Day | undefined) => void;
  /** What each child's institution tells of its hours, by child id; none for a child not told. */
  readonly hours: ReadonlyMap<number, OpeningHours>;
  /** The periods the institutions are closed within the week, once with the children each concerns. */
  readonly closed: readonly ClosedFor[];
  /** Whether a child's institution's hours could not be read, and none had been. */
  readonly hoursFailed: boolean;
  /**
   * Renders what was not saved of the coming and going of a child's day that matters, beside what
   * Aula has; `show` opens the child's window.
   */
  readonly plan: (child: Child, show: (key: string) => void) => unknown;
  /** What a child's window links to, as the card has it at the time asked. */
  readonly links: ChildLinks;
  /** The line of the days not saved in Komme/gå the overview does not show. */
  readonly elsewhere: unknown;
  /** How each look shows what is important, and the board the school hours. */
  readonly looks: {
    readonly rows: LookSettings;
    readonly columns: LookSettings;
    readonly board: BoardSettings;
  };
}

/** A subject's icon on the board, by its key; a book for a subject not in it. */
export const SUBJECT_ICONS: Readonly<Record<string, string>> = {
  dansk: "mdi:book-open-variant",
  matematik: "mdi:calculator-variant-outline",
  engelsk: "mdi:alphabetical-variant",
  tysk: "mdi:translate",
  fransk: "mdi:translate",
  spansk: "mdi:translate",
  idræt: "mdi:run",
  svømning: "mdi:swim",
  naturteknologi: "mdi:leaf",
  historie: "mdi:castle",
  kristendomskundskab: "mdi:church-outline",
  samfundsfag: "mdi:bank-outline",
  geografi: "mdi:earth",
  biologi: "mdi:sprout-outline",
  fysikkemi: "mdi:flask-outline",
  musik: "mdi:music",
  billedkunst: "mdi:palette-outline",
  madkundskab: "mdi:silverware-fork-knife",
  håndværkogdesign: "mdi:hammer-screwdriver",
  klassenstid: "mdi:account-group-outline",
  understøttendeundervisning: "mdi:school-outline",
  valgfag: "mdi:star-outline",
  lektiecafé: "mdi:coffee-outline",
  teknologiforståelse: "mdi:laptop",
};

/** Returns a subject's icon on the board. */
export function subjectIcon(subject: SubjectLabel): string {
  return SUBJECT_ICONS[subjectKey(subject.name)] ?? "mdi:book-outline";
}

/**
 * Returns when a day is, from today: "i går", "i dag", "i morgen", a weekday within a week either
 * way, or a date further on.
 */
export function whenText(day: Day, ctx: ViewContext): string {
  const ahead = daysBetween(ctx.today, day);
  if (ahead === -1) return ctx.t("whenYesterday");
  if (ahead === 0) return ctx.t("whenToday");
  if (ahead === 1) return ctx.t("whenTomorrow");
  return Math.abs(ahead) < 7
    ? formatWeekday(day, ctx.language)
    : formatShortDate(day, ctx.language);
}

/** Returns a day's heading among the important: "I morgen · 30. okt.", or its weekday. */
function dueDay(day: Day, ctx: ViewContext): string {
  const word =
    daysBetween(ctx.today, day) < 7 ? whenText(day, ctx) : formatWeekday(day, ctx.language);
  return `${capitalize(word, ctx.language)} · ${formatShortDate(day, ctx.language)}`;
}

// The flag is the day's only for what is important on the day shown: a later day's is grey.
function later(day: Day, item: OverviewChild): boolean {
  return item.focus.day !== undefined && day > item.focus.day;
}

/**
 * Shows the week plan's other notes of the day shown as a line saying how many there are, which
 * a tap unfolds where it is, each note whole; nothing without any.
 */
function notesBlock(item: OverviewChild, ctx: ViewContext, state: CardState): unknown {
  const notes = item.content?.plan ?? [];
  const day = item.focus.day;
  if (notes.length === 0 || day === undefined) return nothing;
  const key = `notes|${String(item.child.child_id)}|${day}`;
  const open = state.isOpen(key, false);
  return html`<div class="ov-notes">
    <button
      class="ov-notes-head"
      type="button"
      aria-expanded=${open ? "true" : "false"}
      @click=${() => {
        state.toggle(key, false);
      }}
    >
      ${icon("mdi:note-text-outline", "ov-notes-mark")}<span class="ov-notes-sum"
        >${ctx.t("notesFor", { n: notes.length, when: whenText(day, ctx) })}</span
      >${icon(open ? "mdi:chevron-up" : "mdi:chevron-down", "ov-notes-go")}
    </button>
    ${open ? planNotes(notes, key, ctx, state, true) : nothing}
  </div>`;
}

/** Returns the notes grouped by their day, in order. */
function byDay(important: readonly ImportantDue[]): { day: Day; notes: ImportantDue[] }[] {
  const days: { day: Day; notes: ImportantDue[] }[] = [];
  for (const due of important) {
    const last = days.at(-1);
    if (last?.day === due.day) last.notes.push(due);
    else days.push({ day: due.day, notes: [due] });
  }
  return days;
}

/** Returns the axis every child's bar shares: from the earliest start to the latest end. */
export function sharedAxis(bars: readonly (DayBar | undefined)[]): BarAxis | undefined {
  const known = bars.filter((bar): bar is DayBar => bar?.from !== undefined);
  if (known.length === 0) return undefined;
  return {
    start: Math.min(...known.map((bar) => bar.start)),
    end: Math.max(...known.map((bar) => bar.end)),
  };
}

/** Returns the bar of a child's day shown, where it has a timetable. */
export function barOf(item: OverviewChild, ctx: ViewContext): DayBar | undefined {
  const { content } = item;
  if (!content || content.timetable.length === 0) return undefined;
  const allDay = content.facts.flatMap((fact) =>
    fact.kind === "event" && !isHolidayEvent(fact.event) ? [fact.event] : [],
  );
  return dayBar(
    content.timetable,
    content.timed,
    allDay,
    ctx.zone,
    item.focus.reason === "today" ? ctx.now : undefined,
  );
}

// Shown beside another day than today, the presence says it is today's.
function presenceText(
  presence: PresenceView,
  item: OverviewChild,
  ctx: ViewContext,
  own = false,
): string {
  const text = ctx.t(presence.key, { time: presence.time ? clockText(presence.time, ctx) : "" });
  // A day ahead says that its presence is today's; a day gone by has its own.
  const ahead = item.focus.day !== undefined && item.focus.day > ctx.today;
  return own || !ahead ? text : ctx.t("presenceToday", { state: text });
}

/** Returns the vacation a child is on today, unless it is reported sick. */
export function vacationOf(item: OverviewChild, options: OverviewOptions): Vacation | undefined {
  return item.presence?.key === "presenceSick"
    ? undefined
    : options.absence.ongoing.get(item.child.child_id);
}

function presencePill(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
): unknown {
  const { presence } = item;
  const vacation = vacationOf(item, options);
  const key = `presence|${String(item.child.child_id)}`;
  const name = state.face(item.child).name;
  if (vacation) {
    const text = vacationText(vacation, ctx);
    return html`<button
      class="presence away"
      type="button"
      aria-haspopup="dialog"
      aria-label=${ctx.t("pillOpenChild", { state: text, name })}
      data-detail=${key}
      @click=${() => {
        openChild(item, state, options, key, ctx.today);
      }}
    >
      ${icon("mdi:beach")}<span>${text}</span>
    </button>`;
  }
  if (!presence) return nothing;
  const text = presenceText(presence, item, ctx);
  const marks = {
    sick: "mdi:thermometer",
    ask: "mdi:thermometer-alert",
    late: "mdi:alert-circle-outline",
    here: "mdi:check",
    home: "mdi:home-outline",
    away: "mdi:map-marker-outline",
  } as const;
  return html`<button
    class="presence ${presence.kind}"
    type="button"
    aria-haspopup="dialog"
    aria-label=${ctx.t("pillOpenChild", { state: text, name })}
    data-detail=${key}
    @click=${() => {
      openChild(item, state, options, key, ctx.today);
    }}
  >
    ${icon(marks[presence.kind])}<span>${text}</span>
  </button>`;
}

// A thing that holds something for the child, says something or was changed opens its window.
function packChips(
  item: OverviewChild,
  ctx: ViewContext,
  icons: boolean,
  state: CardState,
  children: readonly Child[],
): unknown {
  const { content, child } = item;
  if (content === undefined) return nothing;
  const scope = { child, content, children, state };
  const key = `thing|${String(child.child_id)}|${content.view.day}`;
  // A day with nothing to bring is said only where something can be added to it.
  if (content.pack.length === 0)
    return canChange(child)
      ? html`<p class="ov-pack-none">
          <span class="pack-label">${ctx.t("remember")}</span>
          <span class="pack-none">${ctx.t("packNone")}</span>
          ${packEdit(scope, undefined, `${key}|change`, ctx, "pack-edit pack-add", true)}
        </p>`
      : nothing;
  return html`<p class="ov-pack">
    <span class="pack-label">${ctx.t("remember")}</span>
    ${content.pack.flatMap((packed) =>
      packed.items.map(
        (thing) =>
          html`${packThing(
            thing,
            html`${icons ? icon(packIcon(thing.name, thing.icon)) : nothing}${aula(thing.name, ctx)}`,
            "label pack-item",
            packed.subject ? subjectColor(packed.subject) : "",
            scope,
            `${key}|${thing.name}`,
            ctx,
          )} `,
      ),
    )}
    ${packEdit(scope, undefined, `${key}|change`, ctx)}
  </p>`;
}

// A note is a card in its subject's colour, its subject named first.
function dueItem(due: ImportantDue, ctx: ViewContext): TemplateResult {
  return html`<li class="due" style=${due.note.subject ? subjectColor(due.note.subject) : ""}>
    <span class="note-head"
      >${due.note.subject ? subjectLabel(due.note.subject, ctx) : nothing}
      ${due.note.title ? html`<span class="note-title">${aula(due.note.title, ctx)}</span>` : nothing}</span
    >
    ${due.note.text ? rich(due.note.note.content, ctx, "note-text") : nothing}
  </li>`;
}

/**
 * Shows what is important coming up: how much for the first day, and as a list, the next
 * `look.max` notes by their day, the first day on the flag's line; the whole opens all of them.
 * Nothing where nothing is.
 */
function importantBlock(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  look: LookSettings,
): unknown {
  const [first] = item.important;
  if (!first) return nothing;
  const key = `important|${String(item.child.child_id)}`;
  const list = look.important === "list";
  const hidden = item.important.length - look.max;
  const count = item.important.filter((due) => due.day === first.day).length;
  return html`<button
    class="ov-important ${list ? "is-list" : "is-button"} ${later(first.day, item) ? "is-later" : ""}"
    type="button"
    aria-haspopup="dialog"
    data-detail=${key}
    @click=${() => {
      openImportant(item, ctx, state, options, key);
    }}
  >
    <span class="ov-important-head">
      <span class="ov-important-mark">${icon("mdi:flag")}</span
      ><span class="ov-important-sum"
        >${ctx.t("importantFor", { n: count, when: whenText(first.day, ctx) })}</span
      >${icon("mdi:chevron-right", "ov-important-go")}
    </span>
    ${
      list
        ? html`<span class="ov-important-lines">
              ${byDay(item.important.slice(0, look.max)).map(
                (group, index) =>
                  html`<span class="ov-due-day ${index === 0 ? "is-first" : ""}"
                    ><span class="ov-due-head">${dueDay(group.day, ctx)}</span>${group.notes.map(
                      (due) =>
                        html`<span
                          class="ov-important-line"
                          style=${due.note.subject ? subjectColor(due.note.subject) : ""}
                          >${due.note.subject ? subjectLabel(due.note.subject, ctx) : nothing}<span
                            class="ov-important-text"
                            >${
                              due.note.title
                                ? html`<span class="ov-important-title"
                                      >${aula(due.note.title, ctx)}</span
                                    >${due.note.text ? " " : ""}`
                                : nothing
                            }${aula(oneLine(due.note.text), ctx)}</span
                          ></span
                        >`,
                    )}</span
                  >`,
              )}
            </span>
            ${hidden > 0 ? html`<span class="ov-more">${ctx.t("moreCount", { n: hidden })}</span>` : nothing}`
        : nothing
    }
  </button>`;
}

// The school hours open the institution's hours, where they are told, for the day shown.
function hoursOf(
  item: OverviewChild,
  span: { readonly start: string; readonly end: string },
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  shown: (span: unknown) => unknown,
): unknown {
  const text = timeSpan(span.start, span.end, ctx);
  const data = options.hours.get(item.child.child_id);
  if (!data) return shown(text);
  const key = `school|${String(item.child.child_id)}`;
  return html`<button
    class="ov-school"
    type="button"
    aria-haspopup="dialog"
    aria-label=${ctx.t("hoursOpenLabel", {
      hours: `${timeText(span.start, ctx)}–${timeText(span.end, ctx)}`,
    })}
    data-detail=${key}
    @click=${() => {
      openHours(state, item.child, data, key, item.focus.day);
    }}
  >
    ${shown(text)}
  </button>`;
}

// The child's face and name open its window.
function who(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
): TemplateResult {
  const face = state.face(item.child);
  const key = `child|${String(item.child.child_id)}`;
  return html`<button
    class="ov-who"
    type="button"
    aria-haspopup="dialog"
    aria-label=${ctx.t("presenceTitle", {
      name: face.name,
      day: whenText(item.focus.day ?? ctx.today, ctx),
    })}
    data-detail=${key}
    @click=${() => {
      openChild(item, state, options, key);
    }}
  >
    ${faceImage(face)}<span class="ov-name">${face.name}</span>
  </button>`;
}

// A child reported sick opens its window, where the report is acted on.
function sickMark(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
): unknown {
  if (item.today?.sick.today !== true || gone(item, ctx)) return nothing;
  const key = `sick|${String(item.child.child_id)}`;
  return html`<button
    class="ov-sick"
    type="button"
    aria-haspopup="dialog"
    aria-label=${ctx.t("pillOpenChild", {
      state: ctx.t("sickToday"),
      name: state.face(item.child).name,
    })}
    data-detail=${key}
    @click=${() => {
      openChild(item, state, options, key);
    }}
  >
    ${sickLabel(item, ctx)}
  </button>`;
}

// A day gone by, browsed to.
function gone(item: OverviewChild, ctx: ViewContext): boolean {
  return item.focus.day !== undefined && item.focus.day < ctx.today;
}

/** Shows why a child's day cannot be shown yet, or that it has no school days ahead. */
export function waiting(item: OverviewChild, ctx: ViewContext): unknown {
  if (item.state.kind !== "ready") return childState(item.state, ctx.t);
  return item.focus.day === undefined
    ? html`<p class="empty">${ctx.t("noSchoolDays")}</p>`
    : childState(item.state, ctx.t);
}

// The first letter made small, so that a sentence reads on after another: "hentes 15.30 af Mor".
function lowerFirst(text: string, ctx: ViewContext): string {
  return text.charAt(0).toLocaleLowerCase(ctx.lang) + text.slice(1);
}

/** The large line of a child's tile: what it is waiting for, or how long the child was there. */
interface BigLine {
  /** The word before it. */
  readonly label: string;
  /** The time, or the time span, or how long. */
  readonly value: string;
}

const GOES: Readonly<Record<PlanType, TextKey>> = {
  picked_up_by: "tileCollected",
  send_home: "tileSentHome",
  go_home_with: "tileGoesHome",
  self_decider: "tileSelf",
};

function stayedText(minutes: number, ctx: ViewContext): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours === 0
    ? ctx.t("tileMinutes", { m: rest })
    : ctx.t("tileHours", { h: hours, m: rest });
}

// The name of who collects the child, where the large line may say it: "Mor henter 15.30".
function collector(tile: TileView): string | undefined {
  const { plan, plans } = tile;
  if (plan?.exit_with && plans)
    return plan.type === "picked_up_by" ? whoText(plan.exit_with, plans) : undefined;
  return plan?.type ? undefined : tile.exitWith;
}

function bigLine(tile: TileView, ctx: ViewContext, named = false): BigLine | undefined {
  const { t } = ctx;
  const { plan } = tile;
  if (tile.phase === "gone") {
    return tile.stayed === undefined
      ? undefined
      : { label: t("tileStayed"), value: stayedText(tile.stayed, ctx) };
  }
  if (tile.phase === "here") {
    if (plan?.type === "self_decider" && plan.self_decider_start && plan.self_decider_end) {
      return {
        label: t("tileSelf"),
        value: `${clockText(plan.self_decider_start, ctx)}–${clockText(plan.self_decider_end, ctx)}`,
      };
    }
    if (tile.exit === undefined) return undefined;
    const name = named ? collector(tile) : undefined;
    if (name !== undefined)
      return { label: t("tileCollectedBy", { name }), value: clockText(tile.exit, ctx) };
    const key = plan?.type ? GOES[plan.type] : tile.exitWith ? "tileCollected" : "tileLeaves";
    return { label: t(key), value: clockText(tile.exit, ctx) };
  }
  return tile.entry === undefined
    ? undefined
    : { label: t("tileComes"), value: clockText(tile.entry, ctx) };
}

/** A part of a tile's small line, and how it is marked. */
interface SmallPart {
  readonly text: string;
  readonly mark?: "early" | "closed" | "day";
}

// Who collects the child, or whom it goes home with, as the line after "Hentes 15.30" says it.
function whoPart(tile: TileView, ctx: ViewContext): string | undefined {
  const { plan, plans } = tile;
  if (plan?.exit_with && plans) {
    const name = whoText(plan.exit_with, plans);
    if (plan.type === "picked_up_by") return ctx.t("tileBy", { name });
    if (plan.type === "go_home_with") return ctx.t("tileWith", { name });
    return undefined;
  }
  return tile.exitWith ? ctx.t("tileBy", { name: tile.exitWith }) : undefined;
}

// How the child goes home, as a part of the line under "Kommer 07.30".
function leavePart(tile: TileView, ctx: ViewContext): string | undefined {
  const { plan, plans } = tile;
  const text =
    plan && plans
      ? leaveText(plan, plans, ctx)
      : tile.exit === undefined
        ? undefined
        : tile.exitWith
          ? ctx.t("planPickedUpAt", { time: clockText(tile.exit, ctx), name: tile.exitWith })
          : ctx.t("planLeaves", { time: clockText(tile.exit, ctx) });
  return text === undefined ? undefined : lowerFirst(text, ctx);
}

// When the child came and went, or how it goes home where the large line does not say it.
function goingParts(
  tile: TileView,
  big: BigLine | undefined,
  ctx: ViewContext,
  named: boolean,
): (string | undefined)[] {
  const { t } = ctx;
  switch (tile.phase) {
    case "gone":
      return tile.checkIn && tile.checkOut && tile.stayed !== undefined
        ? [
            t("tileArrived", { time: clockText(tile.checkIn, ctx) }),
            t("tileWent", { time: clockText(tile.checkOut, ctx) }),
          ]
        : [];
    case "here":
      if (big && named && collector(tile) !== undefined) return [];
      return [big ? whoPart(tile, ctx) : leavePart(tile, ctx)];
    case "coming":
      return [leavePart(tile, ctx)];
  }
}

function smallParts(
  item: OverviewChild,
  big: BigLine | undefined,
  ctx: ViewContext,
  options: OverviewOptions,
  {
    shared,
    resting,
    named,
  }: { readonly shared: boolean; readonly resting: boolean; readonly named: boolean },
): SmallPart[] {
  const { t } = ctx;
  const parts: (SmallPart | undefined)[] = [];
  const day = item.focus.day;
  if (!shared && day !== undefined)
    parts.push({ text: capitalize(formatDay(day, ctx.language), ctx.language), mark: "day" });
  const text = (value: string | undefined): SmallPart | undefined =>
    value === undefined ? undefined : { text: value };
  if (!resting) parts.push(...goingParts(item.tile, big, ctx, named).map(text));
  // The school hours are the large line where nothing else is.
  const span = item.content?.hours;
  if (big !== undefined && span)
    parts.push(
      text(t("tileSchool", { span: `${timeText(span.start, ctx)}–${timeText(span.end, ctx)}` })),
    );
  else if (!span && item.content)
    parts.push(text(t(item.content.view.lessons.length > 0 ? "allCancelled" : "noTimetable")));
  const data = options.hours.get(item.child.child_id);
  const told = data && day ? dayHours(data, day) : undefined;
  if (told?.closed)
    parts.push({ text: [t("hoursClosed"), told.name].filter(Boolean).join(" · "), mark: "closed" });
  else if (told?.close)
    parts.push({
      text: lowerFirst(t("openUntil", { time: clockText(told.close, ctx) }), ctx),
      ...(told.early ? { mark: "early" as const } : {}),
    });
  return parts.filter((part): part is SmallPart => part !== undefined);
}

// What the focus day waits for at a time, where the child is waited for.
function waitedFor(
  item: OverviewChild,
  ctx: ViewContext,
  named: boolean,
): { readonly day: Day; readonly big: BigLine } | undefined {
  const day = item.focus.day;
  if (day === undefined) return undefined;
  const big = bigLine(item.tile, ctx, named);
  return big && { day, big };
}

// The large line opens the day's times where they may be changed, else the child's window.
function bigButton(
  item: OverviewChild,
  { day, big }: { readonly day: Day; readonly big: BigLine },
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
): TemplateResult {
  const name = state.face(item.child).name;
  const opens = options.links.times(item.child, day)?.opens === true && state.online();
  const key = `big|${String(item.child.child_id)}`;
  const line = `${big.label} ${big.value}`;
  return html`<button
    class="ov-big"
    type="button"
    aria-haspopup="dialog"
    aria-label=${ctx.t(opens ? "tileOpenSheet" : "pillOpenChild", { state: line, name })}
    data-detail=${key}
    @click=${() => {
      if (opens) options.links.plan(item.child, day, key);
      else openChild(item, state, options, key);
    }}
  >
    <span class="ov-big-label">${big.label}</span>
    <span class="ov-big-value">${big.value}</span>
  </button>`;
}

// What the large line leaves out, in a line that ends in an ellipsis; a tap shows it whole.
function smallLine(
  item: OverviewChild,
  parts: readonly SmallPart[],
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
): unknown {
  if (parts.length === 0) return nothing;
  const whole = parts.map((part) => part.text).join(" · ");
  const key = `small|${String(item.child.child_id)}`;
  return html`<button
    class="ov-small"
    type="button"
    title=${whole}
    aria-haspopup="dialog"
    aria-label=${ctx.t("pillOpenChild", { state: whole, name: state.face(item.child).name })}
    data-detail=${key}
    @click=${() => {
      openChild(item, state, options, key);
    }}
  >
    ${parts.map(
      (part, index) =>
        html`${index > 0 ? " · " : ""}<span class=${part.mark ? `is-${part.mark}` : ""}
            >${aula(part.text, ctx)}</span
          >`,
    )}
  </button>`;
}

// A clock of the school hours stands beside the child where it has school and is not away from
// it, with the time waited for marked on its rim; a tap shows it large, and any tap closes it.
function boardClock(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
): unknown {
  const span = item.content?.hours;
  const { presence } = item;
  const away =
    options.absence.ongoing.has(item.child.child_id) ||
    presence?.kind === "sick" ||
    presence?.kind === "ask";
  if (!span || away) return nothing;
  const { mark } = item.tile;
  const label = (now: ViewContext): string =>
    now.t("clockLabel", {
      span: `${timeText(span.start, now)}–${timeText(span.end, now)}`,
      now: formatTime(now.now, now.language, now.zone, now.amPm),
    });
  const key = `clock|${String(item.child.child_id)}`;
  const name = state.face(item.child).name;
  return html`<button
    class="ov-clock"
    type="button"
    aria-haspopup="dialog"
    aria-label=${label(ctx)}
    data-detail=${key}
    @click=${() => {
      state.openModal(key, (now, close) =>
        modal(
          html`<h2 id="detail-title" class="sr">${name}</h2>
            <button class="clock-zoom" type="button" aria-label=${label(now)} @click=${close}>
              ${schoolClock(span.start, span.end, now, mark)}
              <span class="clock-zoom-hours">${timeSpan(span.start, span.end, now)}</span>
            </button>`,
          close,
        ),
      );
    }}
  >
    ${schoolClock(span.start, span.end, ctx, mark)}
  </button>`;
}

/** How a child's head is shown. */
export interface HeadOptions {
  /** Whether the school hours' clock stands beside it. */
  readonly clock: boolean;
  /** Whether every child is shown for the same day, which the heading names. */
  readonly shared: boolean;
  /** Whether the large line names who collects the child: "Mor henter 15.30". */
  readonly named?: boolean;
  /** Whether the line of the rest is left out. */
  readonly plain?: boolean;
  /** Whether the large line stands at the end of the name's row rather than under it. */
  readonly side?: boolean;
  /** Whether a child on a vacation shows neither its school hours nor the line of the rest. */
  readonly rest?: boolean;
}

/**
 * A child's head, the same in every look: its face and name with its presence under the name, the
 * large line of what the day waits for or the school hours, the clock beside them on the board,
 * and under them a line of the rest.
 */
export function childHead(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  { clock, shared, named = false, plain = false, side = false, rest = false }: HeadOptions,
): TemplateResult {
  // A child sick or on a vacation is not waited for: its day says the school hours alone.
  const resting =
    options.absence.ongoing.has(item.child.child_id) ||
    item.presence?.kind === "sick" ||
    item.presence?.kind === "ask";
  const waited = resting ? undefined : waitedFor(item, ctx, named);
  const span = item.content?.hours;
  const vacation = vacationOf(item, options) !== undefined;
  // Plain, a vacation is said by the look itself; at rest, its school hours are none of the child's.
  const away = plain && vacation;
  const hours = span && !((plain || rest) && vacation);
  const marks = html`${sickMark(item, ctx, state, options)}${away ? nothing : presencePill(item, ctx, state, options)}`;
  return html`<div class="ov-head ${side ? "is-side" : ""}">
    <div class="ov-head-main">
      <div class="ov-head-who">
        ${who(item, ctx, state, options)}
        <div class="ov-head-state">${marks}</div>
      </div>
      ${
        waited
          ? bigButton(item, waited, ctx, state, options)
          : hours
            ? html`<div class="ov-big">
                ${hoursOf(item, span, ctx, state, options, (text) => html`<span class="ov-big-value">${text}</span>`)}
              </div>`
            : nothing
      }
    </div>
    ${clock ? boardClock(item, ctx, state, options) : nothing}
    ${plain || (rest && vacation) ? nothing : smallLine(item, smallParts(item, waited?.big, ctx, options, { shared, resting, named }), ctx, state, options)}
  </div>`;
}

/** Returns the lessons held, a subject once, in the order of the timetable. */
export function firstLessons(timetable: readonly TimetableRow[]): LessonRow[] {
  const seen = new Set<string>();
  return timetable.filter((row): row is LessonRow => {
    if (row.kind !== "lesson" || row.cancelled || seen.has(row.subject.key)) return false;
    seen.add(row.subject.key);
    return true;
  });
}

// A thing to bring wears its subject's colour and icon, as a child who cannot read sees by them
// what it is for; one that holds something for the child, says something or was changed opens
// its window. A thing for the whole day has the day's bag in place of a subject.
function packTile(
  thing: PackItem,
  subject: SubjectLabel | undefined,
  scope: PackScope,
  ctx: ViewContext,
): TemplateResult {
  const { child, content } = scope;
  return html`<li>
    ${packThing(
      thing,
      html`<span class="board-thing-for"
          >${icon(subject ? subjectIcon(subject) : "mdi:calendar-today")}</span
        >
        ${icon(packIcon(thing.name, thing.icon))}<span>${aula(thing.name, ctx)}</span>
        ${subject ? html`<span class="sr">${ctx.t("packFor", { subject: subject.name })}</span>` : nothing}`,
      "board-thing",
      subject ? subjectColor(subject) : "",
      scope,
      `thing|${String(child.child_id)}|${content.view.day}|board|${thing.name}`,
      ctx,
      true,
    )}
  </li>`;
}

// The button that changes what is brought stands at the heading's end, out of the tiles' way.
function boardPack(
  things: readonly { thing: PackItem; subject: SubjectLabel | undefined }[],
  scope: PackScope,
  ctx: ViewContext,
): TemplateResult {
  const key = `thing|${String(scope.child.child_id)}|${scope.content.view.day}|board`;
  return html`<span class="board-head board-pack-head"
      ><span>${ctx.t("boardPack")}</span>${packEdit(scope, undefined, `${key}|change`, ctx)}</span
    >
    <ul class="board-tiles">
      ${things.map(({ thing, subject }) => packTile(thing, subject, scope, ctx))}
    </ul>`;
}

/** Shows a subject of the day as a tile in its colour and icon, which opens its first lesson. */
export function subjectTile(
  item: OverviewChild,
  lesson: LessonRow,
  ctx: ViewContext,
  state: CardState,
): TemplateResult {
  const { subject } = lesson;
  const key = `tile|${String(item.child.child_id)}|${subject.key}`;
  return html`<li>
    <button
      class="board-subject"
      style=${subjectColor(subject)}
      type="button"
      aria-haspopup="dialog"
      data-detail=${key}
      @click=${() => {
        state.showDetail({ kind: "lesson", row: lesson }, key);
      }}
    >
      ${icon(subjectIcon(subject))}<span>${aula(subject.name, ctx)}</span>
    </button>
  </li>`;
}

function rows(
  view: OverviewView,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  axis: BarAxis | undefined,
  bars: readonly (DayBar | undefined)[],
): TemplateResult {
  return html`<div class="ov-rows">
    ${view.children.map(
      (item, index) =>
        html`<section class="ov-row">
          ${childHead(item, ctx, state, options, { clock: false, shared: view.sameDay !== undefined })}
          ${waiting(item, ctx)}
          ${bars[index] ? html`<div class="ov-bar">${renderDayBar(bars[index], ctx, axis, { state, child: item.child, key: `bar|${String(item.child.child_id)}` })}</div>` : nothing}
          ${packChips(
            item,
            ctx,
            true,
            state,
            view.children.map((shown) => shown.child),
          )}
          ${options.plan(item.child, (key) => {
            openChild(item, state, options, key);
          })}
          ${item.content ? factStack(item.content.facts, ctx, { state, child: item.child }) : nothing}
          ${item.state.kind === "ready" ? importantBlock(item, ctx, state, options, options.looks.rows) : nothing}
          ${item.state.kind === "ready" ? notesBlock(item, ctx, state) : nothing}
        </section>`,
    )}
  </div>`;
}

function columns(
  view: OverviewView,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  axis: BarAxis | undefined,
  bars: readonly (DayBar | undefined)[],
): TemplateResult {
  return html`<div class="ov-cols n-${String(Math.min(view.children.length, 3))}">
    ${view.children.map(
      (item, index) =>
        html`<section class="ov-col">
          ${childHead(item, ctx, state, options, { clock: false, shared: view.sameDay !== undefined })}
          ${waiting(item, ctx)}
          ${bars[index] ? html`<div class="ov-bar">${renderDayBar(bars[index], ctx, axis, { state, child: item.child, key: `bar|${String(item.child.child_id)}` })}</div>` : nothing}
          ${packChips(
            item,
            ctx,
            false,
            state,
            view.children.map((shown) => shown.child),
          )}
          ${options.plan(item.child, (key) => {
            openChild(item, state, options, key);
          })}
          ${item.content ? factStack(item.content.facts, ctx, { state, child: item.child }) : nothing}
          ${item.state.kind === "ready" ? importantBlock(item, ctx, state, options, options.looks.columns) : nothing}
          ${item.state.kind === "ready" ? notesBlock(item, ctx, state) : nothing}
        </section>`,
    )}
  </div>`;
}

function panel(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  children: readonly Child[],
): TemplateResult {
  const { content } = item;
  const lessons = firstLessons(content?.timetable ?? []);
  const things = (content?.pack ?? []).flatMap((packed) =>
    packed.items.map((thing) => ({ thing, subject: packed.subject })),
  );
  const today = item.focus.day === ctx.today;
  return html`<section class="ov-panel">
    ${childHead(item, ctx, state, options, { clock: options.looks.board.clock === "analog", shared: true })}
    ${
      content
        ? html`<span class="board-head"
            >${today ? ctx.t("boardToday") : ctx.t("boardTomorrow", { day: capitalize(formatWeekday(content.view.day, ctx.language), ctx.language) })}</span
          >`
        : nothing
    }
    ${waiting(item, ctx)}
    ${
      content
        ? html`<ul class="board-tiles">
              ${lessons.map((lesson) => subjectTile(item, lesson, ctx, state))}
            </ul>
            ${
              // A day with nothing to bring says nothing of it: no heading over nothing.
              things.length === 0
                ? nothing
                : boardPack(things, { child: item.child, content, children, state }, ctx)
            }`
        : nothing
    }
    ${importantBlock(item, ctx, state, options, options.looks.board)}
    ${notesBlock(item, ctx, state)}
  </section>`;
}

function nav(
  view: OverviewView,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
): unknown {
  const tiles: readonly [string | null, string, string, number][] = [
    [options.paths.important, "mdi:flag-outline", ctx.t("navImportant"), view.importantSoon],
    [options.paths.week, "mdi:calendar-week", ctx.t("navWeek"), 0],
    [options.paths.absence, ABSENCE_ICON, ctx.t("navPresence"), options.absence.requests.length],
    [options.paths.news, NEWS_ICON, ctx.t("navNews"), options.news],
    [options.paths.gallery, GALLERY_ICON, ctx.t("navGallery"), options.gallery],
    [
      options.messages === undefined ? null : options.paths.messages,
      MESSAGES_ICON,
      ctx.t("navMessages"),
      options.messages ?? 0,
    ],
    [options.contacts ? options.paths.contacts : null, CONTACTS_ICON, ctx.t("navContacts"), 0],
    [
      options.paths.notifications,
      NOTIFICATIONS_ICON,
      ctx.t("navNotifications"),
      options.notifications,
    ],
  ];
  const shown = tiles.flatMap(([path, ...rest]) =>
    path === null ? [] : [[path, ...rest] as const],
  );
  if (shown.length === 0) return nothing;
  return html`<nav class="ov-nav n-${String(shown.length)}" aria-label=${ctx.t("pages")}>
    ${shown.map(
      ([path, mark, text, unread]) =>
        html`<button
          class="ov-tile"
          type="button"
          data-path=${path}
          @click=${() => {
            state.navigate(path);
          }}
        >
          <span class="ov-tile-icon"
            >${icon(mark)}${unread > 0 ? html`<span class="ov-badge">${unread}</span>` : nothing}</span
          >
          <span>${text}</span>
        </button>`,
    )}
  </nav>`;
}

function comingDay(day: Day, ctx: ViewContext): TemplateResult {
  const ahead = daysBetween(ctx.today, day);
  const name =
    ahead === 0
      ? ctx.t("today")
      : ahead === 1
        ? ctx.t("tomorrow")
        : capitalize(formatWeekdayShort(day, ctx.language), ctx.language);
  return html`<span class="ov-coming-day"
    >${name} <span>${formatShortDate(day, ctx.language)}</span></span
  >`;
}

function facesOf(children: readonly Child[], state: CardState, ctx: ViewContext): TemplateResult {
  return minis(
    children.map((child) => state.face(child)),
    ctx,
  );
}

function comingRow(item: ComingItem, ctx: ViewContext, state: CardState): TemplateResult {
  if (item.kind === "birthday") {
    return html`<li class="ov-coming-row">
      ${comingDay(item.day, ctx)} ${icon("mdi:cake-variant-outline")}<span class="ov-coming-text"
        >${ctx.t("birthdayOf", { n: 1, names: item.name })}</span
      >${facesOf(item.children, state, ctx)}
    </li>`;
  }
  const { event } = item;
  const key = `coming|${eventKey(event)}`;
  const [child] = item.children as [Child];
  return html`<li class="ov-coming-row">
    <button
      class="opens"
      type="button"
      aria-haspopup="dialog"
      data-detail=${key}
      @click=${() => {
        state.showDetail({ kind: "event", event, child }, key);
      }}
    >
      ${comingDay(item.day, ctx)} ${icon(eventIcon(event.type))}<span class="ov-coming-text"
        >${aula(event.title, ctx)}</span
      >${facesOf(item.children, state, ctx)}
    </button>
  </li>`;
}

function vacationRow(group: VacationGroup, ctx: ViewContext, state: CardState): TemplateResult {
  const until = `${weekdayWord(group.end, ctx)} ${formatShortDate(group.end, ctx.language)}`;
  return html`<li class="ov-coming-row">
    ${comingDay(group.start, ctx)} ${icon("mdi:beach")}<span class="ov-coming-text"
      >${group.start === group.end ? ctx.t("vacationDay") : ctx.t("vacationUntilDay", { day: until })}</span
    >${facesOf(
      group.items.map((item) => item.child),
      state,
      ctx,
    )}
  </li>`;
}

// A closed period opens the institution's hours, which list the days it is closed.
function closedRow(item: ClosedFor, ctx: ViewContext, state: CardState): TemplateResult {
  const { period } = item;
  const until = `${weekdayWord(period.end, ctx)} ${formatShortDate(period.end, ctx.language)}`;
  const text = [
    period.start === period.end ? ctx.t("hoursClosed") : ctx.t("closedUntilDay", { day: until }),
    period.name,
  ]
    .filter(Boolean)
    .join(" · ");
  const content = html`${comingDay(period.start, ctx)} ${icon("mdi:door-closed")}<span
      class="ov-coming-text"
      >${aula(text, ctx)}</span
    >${facesOf(item.children, state, ctx)}`;
  const { child, data } = item.hours;
  const key = `closed|${String(child.child_id)}|${period.start}`;
  return html`<li class="ov-coming-row">
    <button
      class="opens"
      type="button"
      aria-haspopup="dialog"
      data-detail=${key}
      @click=${() => {
        openHours(state, child, data, key, period.start);
      }}
    >
      ${content}
    </button>
  </li>`;
}

function comingList(
  view: OverviewView,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
): TemplateResult {
  const rows = [
    ...view.coming.map((item) => ({ day: item.day, row: comingRow(item, ctx, state) })),
    ...options.absence.coming.map((group) => ({
      day: group.start,
      row: vacationRow(group, ctx, state),
    })),
    ...options.closed.map((item) => ({
      day: item.period.start,
      row: closedRow(item, ctx, state),
    })),
  ].sort((a, b) => a.day.localeCompare(b.day));
  return html`<section class="ov-coming">
    <h3 class="block-head">
      ${icon("mdi:calendar-star-outline")}<span>${ctx.t("coming")}</span>
      <span class="quiet">${ctx.t("comingRange")}</span>
    </h3>
    ${
      options.absence.vacationsFailed || options.hoursFailed
        ? html`<p class="ov-band-note">
            ${icon("mdi:alert-circle-outline")}<span>${ctx.t("comingFailed")}</span>
          </p>`
        : nothing
    }
    ${
      rows.length === 0
        ? options.absence.vacationsFailed || options.hoursFailed
          ? nothing
          : html`<p class="empty">${ctx.t("comingNone")}</p>`
        : html`<ul class="ov-coming-list">
            ${rows.map(
              (item, index) =>
                html`${weekBreak(item.day, rows[index - 1]?.day, ctx, true)}${item.row}`,
            )}
          </ul>`
    }
  </section>`;
}

/**
 * Shows the vacation requests awaiting an answer, once for every child they are asked of, the
 * first few and a way to Fravær for the rest; nothing where none awaits one.
 */
function requestBand(ctx: ViewContext, state: CardState, options: OverviewOptions): unknown {
  const { requests, requestsFailed, answered } = options.absence;
  const { t } = ctx;
  if (requests.length === 0)
    return requestsFailed
      ? html`<p class="ov-band-note">
          ${icon("mdi:alert-circle-outline")}<span>${t("requestsFailed")}</span>
        </p>`
      : nothing;
  const rest = requests.length - BAND_ROWS;
  const path = options.paths.absence;
  return html`<section class="ov-band" aria-label=${t("vacationRequests")}>
    <ul class="family-rows">
      ${requests.slice(0, BAND_ROWS).map((group) => requestRow(group, ctx, state, answered))}
    </ul>
    ${
      rest > 0 && path !== null
        ? html`<button
            class="text-button ov-band-more"
            type="button"
            @click=${() => {
              state.navigate(path);
            }}
          >
            ${t("moreCount", { n: rest })}${icon("mdi:chevron-right")}
          </button>`
        : nothing
    }
  </section>`;
}

// Yesterday, today and tomorrow are named; another day by its weekday.
function dayName(day: Day, ctx: ViewContext): string | undefined {
  const ahead = daysBetween(ctx.today, day);
  if (ahead === 0) return ctx.t("today");
  if (ahead === 1) return ctx.t("tomorrow");
  return ahead === -1 ? ctx.t("yesterday") : undefined;
}

// A day named has its date beside; another day is its weekday and date.
function sharedTitle(day: Day, ctx: ViewContext): unknown {
  const date = formatDay(day, ctx.language);
  const word = dayName(day, ctx);
  if (word === undefined)
    return html`<span class="ov-day-word">${capitalize(date, ctx.language)}</span>`;
  return html`<span class="ov-day-word">${word}</span> <span class="quiet">${date}</span>`;
}

// The day shown, with ‹ › to the days beside it that hold something, and the way back to the
// day that matters once another is shown.
function dayHeading(view: OverviewView, ctx: ViewContext, options: OverviewOptions): unknown {
  if (view.browse === undefined) return nothing;
  const { days, now, browsed } = view.browse;
  const shown = browsed ?? now;
  const at = days.indexOf(shown);
  const previous = days[at - 1];
  const next = days[at + 1];
  const go = (day: Day | undefined): void => {
    options.browse(day === now ? undefined : day);
  };
  const step = (day: Day | undefined, which: "previous" | "next"): unknown =>
    html`<button
      class="ov-step"
      type="button"
      data-detail="day-${which}"
      ?disabled=${day === undefined}
      aria-label=${
        day === undefined
          ? ctx.t(which === "previous" ? "dayPreviousNone" : "dayNextNone")
          : ctx.t(which === "previous" ? "dayPrevious" : "dayNext", {
              day: formatDay(day, ctx.language),
            })
      }
      @click=${() => {
        go(day);
      }}
    >
      ${icon(which === "previous" ? "mdi:chevron-left" : "mdi:chevron-right")}
    </button>`;
  const back =
    browsed === undefined
      ? nothing
      : html`<button
          class="ov-back"
          type="button"
          data-detail="day-back"
          @click=${() => {
            go(undefined);
          }}
        >
          ${dayName(now, ctx) ?? capitalize(formatWeekday(now, ctx.language), ctx.language)}
        </button>`;
  return html`<div class="ov-title-row">
    <h2 class="ov-title ${browsed === undefined ? "" : "is-browsed"}">
      ${sharedTitle(shown, ctx)}
    </h2>
    ${days.length > 1 ? html`<span class="ov-days">${back}${step(previous, "previous")}${step(next, "next")}</span>` : nothing}
  </div>`;
}

/** Renders the children of the overview in a look of its own. */
export type ChildrenLook = (
  view: OverviewView,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  axis: BarAxis | undefined,
  bars: readonly (DayBar | undefined)[],
) => unknown;

/**
 * Renders the overview; `look`, where given, renders the children in place of the look's own. On
 * the board it leaves out what is the family's: what needs it, the pages and what is coming.
 */
export function renderOverview(
  view: OverviewView,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  look?: ChildrenLook,
): TemplateResult {
  const bars = view.children.map((item) => barOf(item, ctx));
  const axis = sharedAxis(bars);
  const label = ctx.t("regionOverview", {
    names: names(
      view.children.map((item) => item.child),
      ctx,
    ),
  });
  // The children's own board shows them their day alone.
  if (look !== undefined && options.look === "board")
    return html`<section class="overview look-board is-new" aria-label=${label}>
      <div class="ov-main">
        ${dayHeading(view, ctx, options)} ${look(view, ctx, state, options, axis, bars)}
      </div>
    </section>`;
  // The children's day, and what needs the family, are the overview's own; the pages and what
  // is coming lead elsewhere, beside it where the card is wide.
  return html`<section
    class="overview look-${options.look} ${look === undefined ? "" : "is-new"}"
    aria-label=${label}
  >
    <div class="ov-main">
      ${renderAttentionStrip(options.attention, ctx, state)} ${dayHeading(view, ctx, options)}
      ${
        look !== undefined
          ? look(view, ctx, state, options, axis, bars)
          : options.look === "rows"
            ? rows(view, ctx, state, options, axis, bars)
            : options.look === "columns"
              ? columns(view, ctx, state, options, axis, bars)
              : html`<div class="ov-board n-${String(Math.min(view.children.length, 3))}">
                  ${view.children.map((item) =>
                    panel(
                      item,
                      ctx,
                      state,
                      options,
                      view.children.map((shown) => shown.child),
                    ),
                  )}
                </div>`
      }
      ${options.elsewhere} ${requestBand(ctx, state, options)}
    </div>
    <div class="ov-aside">
      ${renderAttention(options.attention, ctx, state)} ${nav(view, ctx, state, options)}
      ${comingList(view, ctx, state, options)}
    </div>
  </section>`;
}

/** Opens the window of a child's important notes, from the overview's day on. */
export function openImportant(
  item: OverviewChild,
  _ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  key: string,
): void {
  const important = options.paths.important;
  state.openModal(
    key,
    (ctx, close) => {
      const face = state.face(item.child);
      const days = byDay(item.upcoming);
      // The first day the overview counts is the flag's, and the window opens at it.
      const flagged = item.important[0]?.day;
      return modal(
        html`${head(ctx.t("importantTitle", { name: face.name }), [ctx.t("importantFrom", { day: whenText(ctx.today, ctx) })], [], ctx, close, faceImage(face, "window-face"))}
        ${days.map(
          (group, index) =>
            html`${weekBreak(group.day, days[index - 1]?.day, ctx)}
              <section
                class="due-day ${group.day === flagged ? "is-first" : ""} ${group.day === flagged && later(group.day, item) ? "is-later" : ""}"
                ?data-opens-at=${group.day === flagged}
              >
                ${
                  group.day === flagged
                    ? html`<span class="ov-important-mark due-node">${icon("mdi:flag")}</span>`
                    : html`<span class="due-dot"></span>`
                }
                <h3 class="due-head">${dueDay(group.day, ctx)}</h3>
                <ul class="note-due">
                  ${group.notes.map((due) => dueItem(due, ctx))}
                </ul>
              </section>`,
        )}
        ${
          important === null
            ? nothing
            : html`<div class="window-actions">
                <button
                  class="filled-button"
                  type="button"
                  @click=${() => {
                    close();
                    state.navigate(important);
                  }}
                >
                  ${ctx.t("importantAll")}
                </button>
              </div>`
        }`,
        close,
      );
    },
    { kind: "vigtigt", ids: [String(item.child.child_id)] },
  );
}

/** Says a vacation a child is on today: until when it lasts. */
export function vacationText(vacation: Vacation, ctx: ViewContext): string {
  return vacation.end === ctx.today
    ? ctx.t("vacationToday")
    : ctx.t("vacationUntil", {
        day: `${weekdayWord(vacation.end, ctx)} ${formatShortDate(vacation.end, ctx.language)}`,
      });
}

/**
 * Opens a child's window: its presence today, its times of the day that matters, and the windows
 * of what can be done about the child, each opened over it with **Tilbage**. Opening it, or a
 * window from it, sends nothing.
 */
export function openChild(
  item: OverviewChild,
  state: CardState,
  options: OverviewOptions,
  key: string,
  day: Day | undefined = item.focus.day,
): void {
  const id = item.child.child_id;
  state.openModal(
    key,
    (ctx, close) => {
      const shown = options.links.current(id) ?? { item, options };
      return childWindow(shown.item, day, state, shown.options, ctx, close);
    },
    { kind: "fremmoede", ids: [String(id)] },
  );
}

function childWindow(
  item: OverviewChild,
  day: Day | undefined,
  state: CardState,
  options: OverviewOptions,
  ctx: ViewContext,
  close: () => void,
): TemplateResult {
  const { t } = ctx;
  const { child } = item;
  const id = String(child.child_id);
  const face = state.face(child);
  const { links } = options;
  const shown = item.presence;
  const today = item.today;
  const presence = today?.presence ?? null;
  const vacation =
    shown?.key === "presenceSick" ? undefined : options.absence.ongoing.get(child.child_id);
  const clock = (value: string | null): string => (value ? clockText(value, ctx) : "");
  const family = {
    child,
    entries: item.entries,
    today,
    error: undefined,
    showsInstitution: item.showsInstitution,
  };
  // Today's coming and going is told only where the day shown is today.
  const isToday = day === undefined || day === ctx.today;
  const times = day === undefined ? undefined : links.times(child, day);
  const came = presence?.check_in ?? null;
  const went = presence?.check_out ?? null;
  const stayed =
    came && went
      ? [row(t("tileStayed"), stayedText(Math.max(0, minutesOf(went) - minutesOf(came)), ctx))]
      : [];
  const actual =
    came || went
      ? [
          row(
            t("presenceActual"),
            segments([
              ...(came ? [t("presenceCame", { time: clock(came) })] : []),
              ...(went ? [t("presenceLeft", { time: clock(went) })] : []),
            ]),
          ),
          ...stayed,
        ]
      : [];
  // Where Tider's words tell the plan, and the presence now when the child came or went, the rows
  // tell only what they leave out: when a child gone home came, and how long it was there.
  const gone =
    came && went
      ? [row(t("presenceActual"), t("presenceCame", { time: clock(came) })), ...stayed]
      : [];
  const rows = !isToday
    ? []
    : times !== undefined
      ? gone
      : [
          ...(presence?.planned_in || presence?.planned_out
            ? [
                row(
                  t("presencePlanned"),
                  [clock(presence.planned_in), clock(presence.planned_out)]
                    .filter(Boolean)
                    .join("–"),
                ),
              ]
            : []),
          ...actual,
          ...(presence?.exit_with ? [row(t("presenceCollects"), presence.exit_with)] : []),
          ...(item.hoursToday
            ? [
                row(
                  t("presenceSchoolHours"),
                  timeSpan(item.hoursToday.start, item.hoursToday.end, ctx),
                ),
              ]
            : []),
        ];
  // As on the overview, a vacation stands in place of the presence, unless the child is sick.
  const now = vacation
    ? vacationText(vacation, ctx)
    : shown
      ? presenceText(shown, item, ctx, true)
      : undefined;
  const go = whileOnline(state, WINDOW_WAIT);
  // Each window the child's opens stands over it, and comes back to it by Tilbage.
  const over = (open: () => void): (() => void) =>
    go.click(() => {
      state.stack(open);
    });
  const coming = nextSchoolDay(ctx.today);
  const sick = (): void => {
    openSick(
      state,
      [
        {
          family,
          ...options.sick,
          times: () =>
            links.times(child, coming)?.opens === true
              ? (key) => {
                  state.stack(() => {
                    links.plan(child, coming, key);
                  });
                }
              : undefined,
        },
      ],
      `child-sick|${id}`,
    );
  };
  const away = links.vacation(child);
  const hours = options.hours.get(child.child_id);
  const link = (
    key: string,
    text: string,
    open: () => void,
    mark: string,
    cls = "text-button",
  ): TemplateResult =>
    html`<button
      class=${cls}
      type="button"
      aria-haspopup="dialog"
      aria-disabled=${go.disabled}
      aria-describedby=${go.describedBy}
      data-detail=${key}
      @click=${over(open)}
    >
      ${icon(mark)}<span>${text}</span>
    </button>`;
  const sickButton = today?.sick.today
    ? allowing(family, "messages").length === 0
      ? nothing
      : link(`child-sick|${id}`, t("writeMessage"), sick, "mdi:message-outline", "filled-button")
    : !isToday || allowing(family, "sick_reports").length === 0
      ? nothing
      : today?.sick.route === "none"
        ? html`<p class="window-note">
            ${icon("mdi:thermometer")}<span>${t("sickRouteNone", { name: face.name })}</span>
          </p>`
        : link(`child-sick|${id}`, t("reportSickTitle"), sick, "mdi:thermometer", "filled-button");
  return modal(
    html`${head(t("presenceTitle", { name: face.name, day: whenText(day ?? ctx.today, ctx) }), [t("presenceMeta", { day: formatDay(day ?? ctx.today, ctx.language) })], [], ctx, close, faceImage(face, "window-face"))}
      ${now === undefined ? nothing : ticket(ctx.today, t("presenceNow"), now, [], ctx)}
      ${section(t("presenceTimes"), rows)}
      ${
        shown
          ? html`<p class="window-note">
              ${icon("mdi:information-outline")}<span>${t("presenceNote")}</span>
            </p>`
          : isToday && today && presence === null && !vacation
            ? html`<p class="window-note">
                ${icon("mdi:information-outline")}<span>${t("addressNoPresence")}</span>
              </p>`
            : nothing
      }
      <div class="child-day">
        ${
          day !== undefined && times
            ? section(
                t("childTimesOn", { day: dayWord(day, ctx) }),
                [],
                html`<div class="child-times-row">
                    <p class="child-times">
                      ${icon("mdi:human-male-child")}<span>${times.line ?? t("planNone")}</span>
                    </p>
                    ${
                      times.opens
                        ? link(
                            `child-plan|${id}|${day}`,
                            t("kgEditTitle"),
                            () => {
                              links.plan(child, day, `child-plan|${id}|${day}`);
                            },
                            "mdi:pencil-outline",
                            "text-button child-edit",
                          )
                        : nothing
                    }
                  </div>
                  ${times.why === undefined ? nothing : html`<p class="window-note">${times.why}</p>`}`,
              )
            : nothing
        }
        ${
          hours
            ? link(
                `child-hours|${id}`,
                t("hoursTitle"),
                () => {
                  openHours(state, child, hours, `child-hours|${id}`, day);
                },
                "mdi:clock-outline",
                "text-button child-hours",
              )
            : nothing
        }
      </div>
      ${windowWait(state, t)}
      <div class="window-actions child-links">
        ${
          away
            ? link(
                `child-vacation|${id}`,
                t("addVacation"),
                () => {
                  away(`child-vacation|${id}`);
                },
                "mdi:island",
              )
            : nothing
        }
        ${sickButton}
      </div>`,
    close,
  );
}
