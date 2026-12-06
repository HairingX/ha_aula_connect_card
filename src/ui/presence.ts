/**
 * Komme/gå's Tider: the day that matters, each child's coming and going in a row that opens the
 * sheet, the days coming by week, and the snackbar that says how a save went, on every page that
 * shows Komme/gå's times. What failed or could not be confirmed is marked where its day is shown.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { fetchOpeningHours } from "../core/api.ts";
import {
  checkDelete,
  checkPending,
  checkRecord,
  pendingText,
  unsure,
  unsureDelete,
} from "./plan-check.ts";
import type { ViewContext } from "../core/context.ts";
import { glue } from "../core/text.ts";
import {
  addDays,
  capitalize,
  daysBetween,
  formatDay,
  formatDayRange,
  formatTime,
  formatWeekday,
  isWeekend,
  startOfWeek,
  weekNumber,
} from "../core/dates.ts";
import {
  recordKey,
  recordsFor,
  type DeleteRecord,
  type PlanRecord,
  type PlanRecords,
} from "./records.ts";
import type { StoreSnapshot } from "../core/store.ts";
import {
  childKey,
  type CallWS,
  type Child,
  type Day,
  type DayRange,
  type HassConnection,
  type OpeningHours,
  type Plan,
  type PlansData,
} from "../core/types.ts";
import { parseColor, themeColors, type Rgb } from "../model/colors.ts";
import { inSeries, PLAN_AHEAD_WEEKS } from "../model/plans.ts";
import {
  childEnds,
  effective,
  leavesAt,
  mattersDay,
  nextSchoolDay,
  requestOf,
} from "../model/presence.ts";
import type { CardState } from "./card.ts";
import type { Load, Loads } from "./loads.ts";
import {
  dayLine,
  dayWord,
  fieldClock,
  hoursLine,
  joinSentences,
  leaveText,
  LOCKS,
  possessive,
} from "./plan-lines.ts";
import { faceImage, icon, listOf } from "./primitives.ts";
import {
  openSheet,
  type ContactSource,
  type PlanOn,
  type SheetChild,
  type SheetHost,
} from "./sheet.ts";
import type { SickTarget } from "./sick.ts";

/** How many days one request for an institution's hours covers. */
const HOURS_CHUNK_DAYS = 62;

/** Returns a child's hours for the days around `day`, asked 62 days at a time from `today`. */
export function hoursAround(
  loads: Loads<OpeningHours>,
  callWS: CallWS,
  child: Child,
  day: Day,
  today: Day,
): Load<OpeningHours> {
  const chunk = Math.max(0, Math.floor(daysBetween(today, day) / HOURS_CHUNK_DAYS));
  const start = addDays(today, chunk * HOURS_CHUNK_DAYS);
  return loads.get(`${childKey(child)}|${start}`, start, () =>
    fetchOpeningHours(callWS, child, start, addDays(start, HOURS_CHUNK_DAYS - 1)),
  );
}

/** Returns a child's coming and going of a day, from whichever of its ranges holds it. */
export function planOn(
  snapshot: StoreSnapshot | undefined,
  child: Child,
  day: Day,
): PlanOn | undefined {
  const prefix = `${childKey(child)}#plans`;
  for (const [key, state] of snapshot?.plans ?? []) {
    if (!key.startsWith(prefix) || !state.data) continue;
    const found = state.data.days.find((item) => item.date === day);
    if (found) return { data: state.data, day: found };
  }
  return undefined;
}

/**
 * Returns the weeks beyond this week and next Tider shows the coming and going of: those
 * unfolded from `first`, and those with a record.
 */
export function shownWeeks(
  range: DayRange,
  first: Day,
  count: number,
  records: readonly DayOf[],
): DayRange[] {
  const mondays = new Set<Day>();
  const start = startOfWeek(first);
  for (let n = 0; n < count; n++) mondays.add(addDays(start, 7 * n));
  for (const record of records) mondays.add(startOfWeek(record.day));
  return [...mondays]
    .filter((monday) => monday >= range.end)
    .sort()
    .map((monday) => ({ start: monday, end: addDays(monday, 7) }));
}

/** A child's day. */
export interface DayOf {
  /** The child. */
  readonly child: Child;
  /** The day. */
  readonly day: Day;
}

/** A child's day Komme/gå marks: one not confirmed saved, or the day a series delete is from. */
export interface Mark extends DayOf {
  /** Whether it may have been done, rather than surely not. */
  readonly unsure: boolean;
  /** Whether it is on its way. */
  readonly busy: boolean;
  /** Whether the user hid it from the snackbar. */
  readonly hidden: boolean;
  /** Whether it is a series delete, rather than a day's times. */
  readonly series: boolean;
}

/**
 * Returns the day a series delete is shown on: its own, or today where that is gone by, as no day
 * before today is drawn.
 */
export function shownDay(day: Day, today: Day): Day {
  return day < today ? today : day;
}

/**
 * Returns the days Komme/gå marks from `today` on, the soonest first: its records and its series
 * deletes not known to be done, one from a day gone by on today, of the children `own` where
 * given.
 */
export function marksOf(records: PlanRecords, today: Day, own?: ReadonlySet<number>): Mark[] {
  const marks: Mark[] = [
    ...records.all(today).map((record) => ({
      child: record.child,
      day: shownDay(record.day, today),
      unsure: unsure(record),
      busy: record.status === "saving",
      hidden: record.hidden,
      series: false,
    })),
    ...records.deletes().map((each) => ({
      child: each.child,
      day: shownDay(each.day, today),
      unsure: true,
      busy: each.status === "sending",
      hidden: each.hidden,
      series: true,
    })),
  ];
  return marks
    .filter((mark) => own?.has(mark.child.child_id) ?? true)
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** What a page that shows the snackbar does with it. */
export interface SnackbarActions {
  /** Brings a child's day into sight with the focus; undefined where no page shows it. */
  readonly show: ((at: DayOf) => void) | undefined;
  /** Sends what Aula Connect needs to read a record back. */
  readonly callWS: CallWS;
  /** Whether the connection is up. */
  readonly online: boolean;
  /** Names a child as it is shown. */
  readonly name: (child: Child) => string;
  /**
   * Gives the focus a place where a button of the snackbar that had it is gone, by the day it
   * showed where it showed one.
   */
  readonly settle: (at: DayOf | undefined) => void;
}

/**
 * Renders the snackbar: how far a save is, the days not saved or not confirmed, the series
 * deletes not confirmed and every other change not confirmed, such as a name's, counted, with
 * **Vis** for a day, **Luk**, and **Tjek igen** for one not confirmed; else, for a while, what was
 * saved. Nothing where there is nothing to say.
 */
export function snackbar(
  records: PlanRecords,
  ctx: ViewContext,
  actions: SnackbarActions,
): unknown {
  const { t } = ctx;
  const all = records.all(ctx.today);
  const saving = all.filter((record) => record.status === "saving");
  const shown = all.filter((record) => record.status !== "saving" && !record.hidden);
  const deletes = records.deletes().filter((each) => each.status !== "sending" && !each.hidden);
  const loose = records.loose(ctx.today).filter((entry) => entry.hidden !== true);
  const total = shown.length + deletes.length + loose.length;
  const flash = records.flash(Date.now());
  const named = (record: PlanRecord): string =>
    t("kgNamedDay", { name: actions.name(record.child), day: dayWord(record.day, ctx) });
  const [first] = shown;
  const [deleting] = deletes;
  const [change] = loose;
  let text: string | undefined;
  if (deleting && total === 1) {
    text = t(unsureDelete(deleting), {
      name: possessive(actions.name(deleting.child), ctx),
    });
  } else if (first && total === 1) {
    const record = first;
    text = unsure(record)
      ? t("kgSnackUnknown", {
          name: possessive(actions.name(record.child), ctx),
          day: dayWord(record.day, ctx),
        })
      : t("kgSnackNotSaved", { what: named(record) });
  } else if (change && total === 1) {
    text = pendingText(records, change, ctx, actions.name);
  } else if (shown.length === 2 && total === 2) {
    const failed = shown.filter((record) => !unsure(record));
    const open = shown.filter(unsure);
    text = joinSentences(
      [
        failed.length > 0 ? t("kgSnackNotSaved", { what: listOf(failed.map(named), ctx) }) : "",
        open.length > 0 ? t("kgSnackNotConfirmed", { what: listOf(open.map(named), ctx) }) : "",
      ].filter(Boolean),
    );
  } else if (total >= 2) {
    text = t(shown.some(unsure) || shown.length < total ? "kgSnackManyUnsure" : "kgSnackMany", {
      n: total,
    });
  }
  const progress = saving.find(
    (record) => record.progress !== undefined && record.progress.index > 0,
  );
  const lines = [
    progress?.progress
      ? t("kgStillSaving", {
          name: actions.name(progress.child),
          index: progress.progress.index,
          total: progress.progress.total,
        })
      : undefined,
    text,
    text === undefined && progress === undefined ? flash?.text : undefined,
  ].filter((line): line is string => line !== undefined);
  if (lines.length === 0) return nothing;
  const single = first && total === 1 && unsure(first) ? first : undefined;
  const lone = deleting && total === 1 ? deleting : undefined;
  const other = change && total === 1 ? change : undefined;
  const checking =
    single?.status === "checking" || lone?.status === "checking" || other?.status === "checking";
  const check = single
    ? (): void => {
        void checkRecord(records, single, actions.callWS, ctx, actions.name).then(() => {
          actions.settle(single);
        });
      }
    : lone
      ? (): void => {
          void checkDelete(records, lone, actions.callWS, ctx, actions.name).then(() => {
            actions.settle(lone);
          });
        }
      : other
        ? (): void => {
            void checkPending(records, other, actions.callWS, ctx, actions.name).then(() => {
              actions.settle(undefined);
            });
          }
        : undefined;
  const { show } = actions;
  const at: DayOf | undefined = [first, deleting]
    .map((each) => each && { child: each.child, day: shownDay(each.day, ctx.today) })
    .filter((each): each is DayOf => each !== undefined)
    .sort((a, b) => a.day.localeCompare(b.day))[0];
  return html`<div class="kg-snackbar">
    <p class="kg-snack-text">${lines.join(" ")}</p>
    ${
      check && actions.online && !checking
        ? html`<button class="text-button kg-snack-check" type="button" @click=${check}>
            ${t("kgCheck")}
          </button>`
        : check && !actions.online
          ? html`<p class="kg-snack-note">${t("kgWaitCheck")}</p>`
          : nothing
    }
    ${
      at && show
        ? html`<button
            class="text-button kg-snack-show"
            type="button"
            @click=${() => {
              show(at);
            }}
          >
            ${t("kgShow")}
          </button>`
        : nothing
    }
    ${
      total > 0
        ? html`<button
            class="text-button kg-snack-close"
            type="button"
            @click=${() => {
              records.hide(shown, deletes, loose);
              actions.settle(at);
            }}
          >
            ${t("close")}
          </button>`
        : nothing
    }
  </div>`;
}

/** A child's row of a day, as Tider and the overview show it. */
export interface DayRow {
  /** The child, its entries and its day. */
  readonly item: SheetChild;
  /** Its coming and going that day; undefined until it has come. */
  readonly on: PlanOn | undefined;
  /** Its record of the day. */
  readonly record: PlanRecord | undefined;
  /** The delete of its series on its way or not confirmed that covers the day; else undefined. */
  readonly deleting: DeleteRecord | undefined;
}

/** A child's row of a day whose coming and going has come. */
type LoadedRow = DayRow & { readonly on: PlanOn };

/** Tells whether a row's coming and going has come. */
function loaded(row: DayRow): row is LoadedRow {
  return row.on !== undefined;
}

/** Tells whether a child's day may be planned through the entry it is saved through. */
function plannable(row: DayRow): boolean {
  return (
    row.item.entry.allowed.includes("presence_plans") &&
    row.on !== undefined &&
    row.on.data.custody &&
    row.on.day.locked === null
  );
}

/** Returns the plan a record says was written for a child's day. */
function writtenPlan(record: PlanRecord, on: PlanOn, day: Day): Plan {
  const plan = on.day.plan;
  const request = requestOf(
    effective(record.values, {}, on.data),
    on.data,
    day,
    record.scope,
    plan,
  );
  return {
    id: null,
    type: request.exit_type,
    entry: request.entry,
    exit: request.exit,
    exit_with: request.exit_with,
    self_decider_start: request.self_decider_start,
    self_decider_end: request.self_decider_end,
    comment: request.comment,
    spare_time: request.spare_time,
    repeat: record.scope === "day" ? "never" : request.repeat,
    repeat_from: null,
    repeat_to: request.repeat_to,
    default_entry: false,
    default_exit: false,
    outside_opening_hours: false,
  };
}

/** Returns what a record says was written, in a line. */
function writtenLine(record: PlanRecord, on: PlanOn, day: Day, ctx: ViewContext): string {
  return dayLine(writtenPlan(record, on, day), on.data, day, ctx);
}

/** A row's text: what it shows, the same in words for its button's name, and a note under it. */
interface RowText {
  readonly line: TemplateResult | string;
  readonly label: string;
  readonly note: string | undefined;
}

/** Returns what a record says beside Aula's plan: saving, not saved, or not confirmed. */
function recordLine(
  record: PlanRecord,
  now: string,
  written: string,
  ctx: ViewContext,
): {
  line: TemplateResult;
  label: string;
} {
  const { t } = ctx;
  const head = t("kgInAulaNow", { line: now });
  const tail =
    record.status === "saving"
      ? t("kgSavingLine", { line: written })
      : unsure(record)
        ? t("kgUnsureLine", { line: written })
        : t("kgNotSavedLine", { line: written });
  return {
    line: html`<span class="kg-now">${glue(head)}</span>
      <span class="kg-written">${glue(tail)}</span>`,
    label: joinSentences([head, tail]),
  };
}

function rowText(
  row: LoadedRow,
  day: Day,
  ctx: ViewContext,
  online: boolean,
  name: string,
): RowText {
  const { t } = ctx;
  const { on, record } = row;
  const now = dayLine(on.day.plan, on.data, day, ctx);
  if (on.day.locked !== null) {
    const locked = t(LOCKS[on.day.locked]);
    return { line: locked, label: locked, note: t("kgCannotPlan") };
  }
  const offline = online ? "" : t("kgSuffixOffline");
  if (record) {
    const { line, label } = recordLine(record, now, writtenLine(record, on, day, ctx), ctx);
    if (record.status === "saving")
      return {
        line,
        label: `${label}${t("kgSuffixSaving")}`,
        note: t("kgWaitSaving", { name: possessive(name, ctx) }),
      };
    if (record.status === "checking")
      return {
        line: html`${line}
          <span class="kg-hint">${t("kgCheckingLine", { name: possessive(name, ctx) })}</span>`,
        label: `${label}${t("kgSuffixChecking")}`,
        note: t("kgWaitChecking", { name: possessive(name, ctx) }),
      };
    const hint = online ? ` ${t(unsure(record) ? "kgTapCheck" : "kgTapOpen")}` : "";
    return {
      line: html`${line}${hint ? html` <span class="kg-hint">${hint.trim()}</span>` : nothing}`,
      label: `${label}${hint}${offline}`,
      note: undefined,
    };
  }
  if (row.deleting) {
    const said = t(
      row.deleting.status === "sending" ? "kgDeletingNow" : unsureDelete(row.deleting),
      {
        name: possessive(name, ctx),
      },
    );
    return { line: glue(now), label: joinSentences([now, `${said}${offline}`]), note: said };
  }
  return {
    line: glue(now),
    label: `${now}${offline}`,
    note: on.data.custody ? undefined : t("planNoCustody"),
  };
}

/** What the rows of a day open. */
export interface RowActions {
  /** Komme/gå's memory. */
  readonly records: PlanRecords;
  /** Whether the connection is up. */
  readonly online: boolean;
  /** The children's days saved a moment ago, lit up. */
  readonly flash: ReadonlySet<string>;
  /** Opens the sheet for a child's day; `key` is the row's `data-detail`. */
  readonly open: (day: Day, ids: readonly number[], key: string) => void;
  /** Reads back a day that could not be confirmed. */
  readonly check: (record: PlanRecord) => void;
  /** The card. */
  readonly state: CardState;
}

/** Returns the `data-detail` of a child's row of a day. */
function rowKey(child: Child, day: Day): string {
  return `kg|${String(child.child_id)}|${day}`;
}

/** Renders a child's row of a day: a button where its day may be planned, else a line. */
function dayRow(row: LoadedRow, day: Day, ctx: ViewContext, actions: RowActions): TemplateResult {
  const { child } = row.item.family;
  const face = actions.state.face(child);
  const { line, label, note } = rowText(row, day, ctx, actions.online, face.name);
  const key = rowKey(child, day);
  const { record, deleting } = row;
  const waits =
    record?.status === "saving" ||
    record?.status === "checking" ||
    deleting?.status === "sending" ||
    deleting?.status === "checking";
  const marked =
    (record !== undefined && record.status !== "saving") ||
    (deleting !== undefined && deleting.status !== "sending");
  const lit = actions.flash.has(recordKey(child, day));
  const content = html`${faceImage(face)}
    <span class="kg-row-text">
      <span class="kg-row-name">${face.name}</span>
      <span class="kg-row-line">${line}</span>
      ${note ? html`<span class="kg-row-note">${note}</span>` : nothing}
    </span>
    ${record || deleting ? icon(waits ? "mdi:progress-clock" : "mdi:alert-circle", "kg-row-mark") : nothing}`;
  const cls = `kg-row${marked ? " marked" : ""}${lit ? " lit" : ""}`;
  if (!plannable(row) && !record) return html`<li class=${cls}>${content}</li>`;
  const disabled = !actions.online || waits;
  const checks = record !== undefined && unsure(record);
  return html`<li>
    <button
      class=${cls}
      type="button"
      aria-haspopup=${checks ? nothing : "dialog"}
      aria-disabled=${disabled ? "true" : "false"}
      aria-label=${`${face.name}: ${label}`}
      data-detail=${key}
      data-row=${recordKey(child, day)}
      @click=${() => {
        if (disabled) return;
        if (checks) actions.check(record);
        else actions.open(day, [child.child_id], key);
      }}
    >
      ${content}
    </button>
  </li>`;
}

/**
 * The children a day's **Ret for …** chooses: those the children's bar shows whose day may be
 * planned and is settled.
 */
function editable(rows: readonly DayRow[]): DayRow[] {
  return rows.filter(
    (row) =>
      !row.item.hidden &&
      plannable(row) &&
      !row.deleting &&
      !(row.record && (unsure(row.record) || row.record.status === "saving")),
  );
}

/** Returns the label of a day's **Ret for …**: for all, for some by name, or the day alone. */
function editLabel(
  rows: readonly DayRow[],
  chosen: readonly DayRow[],
  day: Day,
  ctx: ViewContext,
  coming: boolean,
  state: CardState,
): string {
  const { t } = ctx;
  const word = dayWord(day, ctx);
  if (rows.length === 1) return t(coming ? "kgEditTheDay" : "kgEditDay", { day: word });
  if (chosen.length === rows.length) return t(coming ? "kgEditDayAll" : "kgEditAll", { day: word });
  return t(coming ? "kgEditDayFor" : "kgEditFor", {
    names: listOf(
      chosen.map((row) => state.face(row.item.family.child).name),
      ctx,
    ),
    day: word,
  });
}

/** What Tider is given at each render. */
export interface TiderView {
  /** The children the children's bar shows. */
  readonly rows: (day: Day) => DayRow[];
  /** The sheet's host, for the sheet a row opens. */
  readonly host: SheetHost;
  /** The day chosen with the switch; undefined for the day that matters. */
  readonly chosenDay: Day | undefined;
  /** Chooses a day with the switch. */
  readonly choose: (day: Day | undefined) => void;
  /** How many weeks of the days coming are unfolded. */
  readonly weeks: number;
  /** Unfolds the days coming to `weeks` weeks. */
  readonly unfold: (weeks: number) => void;
  /** Whether the times could not be had. */
  readonly failed: boolean;
  /** Asks for the times again. */
  readonly retry: () => void;
  /** When the times shown last came, in milliseconds since the epoch. */
  readonly received: number | undefined;
  /** The hours of each child's institution around a day. */
  readonly hours: (child: Child, day: Day) => Load<OpeningHours>;
  /** The ids of the card's own children, those the children's bar hides included. */
  readonly own: ReadonlySet<number>;
}

function hoursOf(
  view: TiderView,
  rows: readonly DayRow[],
  day: Day,
): { name: string; open: string; close: string }[] {
  return rows.flatMap((row) => {
    const { child } = row.item.family;
    const found = view.hours(child, day).data?.days.find((item) => item.date === day);
    return found && !found.closed && found.open !== null && found.close !== null
      ? [{ name: view.host.state.face(child).name, open: found.open, close: found.close }]
      : [];
  });
}

/** Returns the day that matters for Tider, as the plans and hours of the children shown say. */
function tiderDay(view: TiderView, ctx: ViewContext): Day {
  const rows = view.rows(ctx.today).filter((row) => !row.item.hidden);
  const ends = childEnds(
    rows.map((row) => ({
      leaves: leavesAt(row.on?.day.plan ?? null),
      closes: hoursOf(view, [row], ctx.today)[0]?.close,
    })),
  );
  return mattersDay(ctx.today, ctx.minute, ends);
}

/** Returns the day Tider shows: the day chosen with the switch, else the day that matters. */
export function tiderShownDay(view: TiderView, ctx: ViewContext): Day {
  const matters = tiderDay(view, ctx);
  return isWeekend(ctx.today) ? matters : (view.chosenDay ?? matters);
}

function rowsOf(
  rows: readonly LoadedRow[],
  day: Day,
  ctx: ViewContext,
  actions: RowActions,
): TemplateResult {
  return html`<ul class="kg-rows">
    ${rows.map((row) => dayRow(row, day, ctx, actions))}
  </ul>`;
}

/** Renders Tider. */
export function renderTider(
  view: TiderView,
  ctx: ViewContext,
  actions: RowActions,
): TemplateResult {
  const { t } = ctx;
  const weekend = isWeekend(ctx.today);
  const matters = tiderDay(view, ctx);
  const next = nextSchoolDay(ctx.today);
  const day = tiderShownDay(view, ctx);
  const rows = view.rows(day);
  const ready = rows.filter(loaded);
  const loading = ready.length < rows.length;
  // Only the card's own children's days are counted, and a day being saved is not yet unsaved.
  const all = marksOf(actions.records, ctx.today, view.own);
  const other = day === ctx.today ? next : ctx.today;
  const otherMarks = all.filter((mark) => mark.day === other && !mark.busy);
  const segment = (value: Day, label: string): TemplateResult => {
    const marks = value === day ? [] : otherMarks;
    const name =
      marks.length > 0
        ? `${label} – ${t(marks.some((mark) => mark.unsure) ? "kgSwitchUnsure" : "kgSwitchNotSaved", { n: marks.length })}`
        : label;
    return html`<button
      class="kg-segment"
      type="button"
      aria-pressed=${value === day ? "true" : "false"}
      aria-label=${name}
      @click=${() => {
        view.choose(value === matters ? undefined : value);
      }}
    >
      <span>${label}</span>${marks.length > 0 ? icon("mdi:alert-circle", "kg-row-mark") : nothing}
    </button>`;
  };
  const nextLabel =
    next === addDays(ctx.today, 1)
      ? t("kgTomorrow")
      : capitalize(formatWeekday(next, ctx.language), ctx.language);
  const hours = hoursLine(hoursOf(view, rows, day), ctx);
  const editing = editable(rows);
  const canEdit = rows.some((row) => row.item.entry.allowed.includes("presence_plans"));
  const received = view.received === undefined ? undefined : new Date(view.received);
  return html`<section class="kg-tider" aria-labelledby="kg-day">
    ${
      actions.online
        ? nothing
        : html`<p class="kg-banner">
            ${icon("mdi:lan-disconnect")}<span
              >${
                received
                  ? t("kgOffline", {
                      time: formatTime(received, ctx.language, ctx.zone, false),
                    })
                  : t("kgOfflineNoTimes")
              }</span
            >
          </p>`
    }
    ${
      weekend
        ? html`<p class="kg-weekend">
            ${t("kgWeekend", { day: formatWeekday(day, ctx.language) })}
          </p>`
        : html`<div class="kg-switch">
            ${segment(ctx.today, t("kgTodayWord"))}${segment(next, nextLabel)}
          </div>`
    }
    <h3 class="kg-day" id="kg-day">${capitalize(formatDay(day, ctx.language), ctx.language)}</h3>
    ${
      view.failed && loading
        ? html`<p class="kg-error">${icon("mdi:alert-circle")}<span>${t("kgFailed")}</span></p>
            <button class="text-button kg-retry" type="button" @click=${view.retry}>
              ${t("planTryAgain")}
            </button>`
        : loading
          ? html`<p class="window-note">${t("kgLoading")}</p>`
          : html`${hours ? html`<p class="kg-hours">${hours}</p>` : nothing}${rowsOf(ready, day, ctx, actions)}
            ${editAll(rows, editing, day, ctx, actions, false, canEdit)}`
    }
    ${loading ? nothing : coming(view, day, ctx, actions, all)}
  </section>`;
}

function editAll(
  rows: readonly DayRow[],
  editing: readonly DayRow[],
  day: Day,
  ctx: ViewContext,
  actions: RowActions,
  coming: boolean,
  canEdit: boolean,
): unknown {
  if (!canEdit || editing.length === 0) return nothing;
  const key = `kg-all|${day}`;
  return html`<div class="window-actions kg-edit">
    <button
      class="filled-button kg-edit-all"
      type="button"
      aria-haspopup="dialog"
      aria-disabled=${actions.online ? "false" : "true"}
      aria-describedby=${actions.online ? nothing : `kg-wait-${day}`}
      data-detail=${key}
      @click=${() => {
        if (actions.online)
          actions.open(
            day,
            editing.map((row) => row.item.family.child.child_id),
            key,
          );
      }}
    >
      ${editLabel(
        rows.filter(
          (row) =>
            !row.item.hidden &&
            row.item.entry.allowed.includes("presence_plans") &&
            row.on !== undefined,
        ),
        editing,
        day,
        ctx,
        coming,
        actions.state,
      )}
    </button>
    ${actions.online ? nothing : html`<p class="window-note" id=${`kg-wait-${day}`}>${ctx.t("kgWaitEdit")}</p>`}
  </div>`;
}

// The days coming, by week, from the school day after the day shown; a week with a day not saved
// is shown wherever it is, with what lies between it and the weeks unfolded offered.
function coming(
  view: TiderView,
  day: Day,
  ctx: ViewContext,
  actions: RowActions,
  records: readonly Mark[],
): TemplateResult {
  const { t } = ctx;
  const first = nextSchoolDay(day);
  const later = records.filter((record) => record.day >= first);
  const weekOf = (monday: Day): number => Math.round(daysBetween(startOfWeek(first), monday) / 7);
  const last = Math.min(
    PLAN_AHEAD_WEEKS,
    weekOf(startOfWeek(addDays(ctx.today, PLAN_AHEAD_WEEKS * 7))),
  );
  const unfolded = Math.min(view.weeks, last + 1);
  const marked = new Set(later.map((record) => weekOf(startOfWeek(record.day))));
  const weeks = [...new Set([...Array.from({ length: unfolded }, (_, n) => n), ...marked])].sort(
    (a, b) => a - b,
  );
  const unsaved = later.filter((mark) => !mark.busy);
  const counted = new Set(unsaved.map((mark) => mark.day)).size;
  const sum = [
    t("kgFrom2", { day: formatDay(first, ctx.language) }),
    counted > 0
      ? t(unsaved.some((mark) => mark.unsure) ? "kgDaysUnsure" : "kgDaysNotSaved", { n: counted })
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  let shown = -1;
  const parts: unknown[] = [];
  for (const n of weeks) {
    if (n > shown + 1) {
      const from = shown + 1;
      const numbers = Array.from({ length: n - from }, (_, at) =>
        weekNumber(addDays(startOfWeek(first), 7 * (from + at))),
      );
      parts.push(
        html`<button
          class="text-button kg-more-weeks"
          type="button"
          @click=${() => {
            view.unfold(n);
          }}
        >
          ${t("kgShowWeeks", { weeks: listOf(numbers.map(String), ctx) })}
        </button>`,
      );
    }
    parts.push(week(view, n === 0 ? first : addDays(startOfWeek(first), 7 * n), ctx, actions));
    shown = n;
  }
  const nextWeek = addDays(startOfWeek(first), 7 * (shown + 1));
  parts.push(
    shown + 1 <= last
      ? html`<button
          class="text-button kg-more-weeks"
          type="button"
          @click=${() => {
            view.unfold(shown + 2);
          }}
        >
          ${t("kgShowWeeks", { weeks: String(weekNumber(nextWeek)) })}
        </button>`
      : html`<p class="window-note">${t("kgNoMoreWeeks", { n: weekNumber(nextWeek) })}</p>`,
  );
  return html`<details
    class="kg-coming"
    .open=${actions.state.isOpen("kg-coming", later.length > 0)}
    @toggle=${actions.state.toggled("kg-coming", later.length > 0)}
  >
    <summary>
      <span class="kg-more-text"
        ><span class="kg-more-title">${t("kgComing")}</span
        ><span class="kg-more-sum">${sum}</span></span
      >${icon("mdi:chevron-down", "chevron")}
    </summary>
    ${parts}
  </details>`;
}

function week(view: TiderView, from: Day, ctx: ViewContext, actions: RowActions): TemplateResult {
  const { t } = ctx;
  const monday = startOfWeek(from);
  const days = Array.from({ length: 5 }, (_, n) => addDays(monday, n)).filter((day) => day >= from);
  return html`<section class="kg-week">
    <h4 class="kg-week-head">
      ${t("weekNumber", { n: weekNumber(monday) })}
      <span>${formatDayRange(from, addDays(monday, 4), ctx.language, "long")}</span>
    </h4>
    ${days.map((day) => comingDay(view, day, ctx, actions))}
  </section>`;
}

function comingDay(
  view: TiderView,
  day: Day,
  ctx: ViewContext,
  actions: RowActions,
): TemplateResult {
  const { t } = ctx;
  const rows = view.rows(day);
  const ready = rows.filter(loaded);
  const title = capitalize(formatDay(day, ctx.language), ctx.language);
  if (ready.length < rows.length)
    return html`<div class="kg-coming-day">
      <h5>${title}</h5>
      <p class="window-note">${t("kgLoading")}</p>
    </div>`;
  const [first] = rows;
  if (first && rows.every((row) => row.on?.day.locked === "closed")) {
    const name =
      view
        .hours(first.item.family.child, day)
        .data?.closed_days.find((item) => item.start <= day && day <= item.end)?.name ?? "";
    return html`<div class="kg-coming-day">
      <h5>${title}</h5>
      <p>${name ? t("kgClosedNamed", { name }) : t("planLockClosed")}</p>
      <p class="window-note">${t("kgCannotPlanDay")}</p>
    </div>`;
  }
  const hours = hoursOf(view, rows, day);
  const differ = new Set(hours.map((item) => `${item.open}${item.close}`)).size > 1;
  const editing = editable(rows);
  return html`<div class="kg-coming-day">
    <h5>${title}</h5>
    ${editAll(
      rows,
      editing,
      day,
      ctx,
      actions,
      true,
      rows.some((row) => row.item.entry.allowed.includes("presence_plans")),
    )}
    ${differ ? html`<p class="kg-hours">${hoursLine(hours, ctx)}</p>` : nothing}
    ${rowsOf(ready, day, ctx, actions)}
  </div>`;
}

/**
 * Makes the rows of a day of the children `items`, as the store and the memory hold them: a child
 * the children's bar hides only on a day it has a record of, so that what was not saved is never
 * out of sight.
 */
export function rowsFor(
  items: readonly SheetChild[],
  snapshot: StoreSnapshot | undefined,
  records: PlanRecords,
  today: Day,
): (day: Day) => DayRow[] {
  return (day) =>
    items.flatMap((item) => {
      const { child } = item.family;
      // A series not confirmed from a day gone by is shown on today, as no day before it is.
      const record =
        records.get(child, day) ?? (day === today ? records.carried(child, today) : undefined);
      const on = planOn(snapshot, child, day);
      const plan = on?.day.plan ?? null;
      const deleting = inSeries(plan) ? records.deleting(child, plan.id) : undefined;
      // A child hidden is shown on the day its series delete is from, every day of it locked.
      const shown = deleting && shownDay(deleting.day, today);
      if (item.hidden && !record && shown !== day) return [];
      return [{ item, on, record, deleting }];
    });
}

/** Opens the sheet of a day for the children `ids`, from a row or a button whose key is `key`. */
export function openDay(host: SheetHost, day: Day, ids: readonly number[], key: string): void {
  openSheet(host, day, ids, key);
}

// Home Assistant's own defaults, for a theme that sets none.
const PRIMARY: Rgb = [3, 169, 244];
const ERROR: Rgb = [219, 68, 55];
const SURFACE: Rgb = [255, 255, 255];

// A theme may write a colour any way CSS takes; the browser gives a colour's computed value as
// rgb(), but for one of CSS Color 4, such as oklch(), which keeps its own notation.
function resolved(host: HTMLElement, value: string): Rgb | undefined {
  const probe = document.createElement("span");
  probe.style.color = value;
  if (probe.style.color === "") return undefined;
  (host.shadowRoot ?? host).append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  return parseColor(computed) ?? painted(computed);
}

// A canvas paints any colour the browser knows in sRGB, read back from its one pixel.
function painted(color: string): Rgb | undefined {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return undefined;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

/**
 * Sets Komme/gå's colours on `host` from Home Assistant's theme as it is on it: the text on a
 * filled button, the accent and focus ring, and the error, each readable on the card. Returns
 * the colours set, by their CSS name, so that a card sets them again only when they change.
 */
export function applyTheme(host: HTMLElement, last: string): string {
  const style = getComputedStyle(host);
  const read = (name: string): Rgb | undefined => {
    const value = style.getPropertyValue(name).trim();
    return value === "" ? undefined : (parseColor(value) ?? resolved(host, value));
  };
  const colors = themeColors(
    read("--primary-color") ?? PRIMARY,
    read("--error-color") ?? ERROR,
    read("--ha-card-background") ?? read("--card-background-color") ?? SURFACE,
  );
  const key = JSON.stringify(colors);
  if (key !== last)
    for (const [name, value] of Object.entries(colors)) host.style.setProperty(name, value);
  return key;
}

/** What a card gives the sheet it opens. */
export interface HostParts {
  /** The card. */
  readonly state: CardState;
  /** Komme/gå's memory of the connection. */
  readonly records: PlanRecords;
  /** The store's data as it is now; undefined before it has any. */
  readonly snapshot: () => StoreSnapshot | undefined;
  /** The family's children, in the children's bar's order. */
  readonly children: () => readonly SheetChild[];
  /** The institutions' hours, read by the period asked. */
  readonly hours: Loads<OpeningHours>;
  /** Where the contact lists come from; undefined where the user may read none. */
  readonly contacts: () => ContactSource | undefined;
  /** Who is offered in the sick window, where sickness is reported from the card. */
  readonly sick: () => readonly SickTarget[] | undefined;
  /** The guardian a sick report is undone as. */
  readonly sender: string | undefined;
  /** The card's shadow root, where the sheet is rendered, to find its fields in. */
  readonly root: () => ShadowRoot;
  /** The day that is today, by the card's clock. */
  readonly today: () => Day;
}

/** Makes the host of the sheets a card opens. */
export function sheetHost(parts: HostParts): SheetHost {
  return {
    state: parts.state,
    records: parts.records,
    online: () => parts.snapshot()?.online !== false,
    children: parts.children,
    planOn: (child, day) => planOn(parts.snapshot(), child, day),
    hours: (child, day) => hoursAround(parts.hours, parts.state.callWS, child, day, parts.today()),
    refreshHours: () => {
      parts.hours.refresh();
    },
    contacts: parts.contacts,
    sick: parts.sick,
    sender: parts.sender,
    root: parts.root,
  };
}

/** Keeps a card told of every change of Komme/gå's memory of its connection. */
export class RecordsLink {
  readonly #changed: () => void;
  #records: PlanRecords | undefined;
  #unlisten: (() => void) | undefined;

  /** Calls `changed` at each change of the memory the card last asked for. */
  constructor(changed: () => void) {
    this.#changed = changed;
  }

  /** Returns the memory of `connection`, listening to it from now on. */
  of(connection: HassConnection | undefined): PlanRecords {
    const records = recordsFor(connection);
    if (records !== this.#records) {
      this.#unlisten?.();
      this.#records = records;
      this.#unlisten = records.onChange(this.#changed);
    }
    return records;
  }

  /** The memory last asked for. */
  get records(): PlanRecords | undefined {
    return this.#records;
  }

  /** Stops listening. */
  close(): void {
    this.#unlisten?.();
    this.#unlisten = undefined;
    this.#records = undefined;
  }
}

/** Says how a child goes home by a plan, as the overview's line: "Hentes 15.30 af Mor". */
function goesHome(plan: Plan | null, data: PlansData, ctx: ViewContext): string | undefined {
  if (!plan) return undefined;
  return (
    leaveText(plan, data, ctx) ??
    (plan.entry === null ? undefined : ctx.t("planComes", { time: fieldClock(plan.entry, ctx) }))
  );
}

/**
 * Renders the overview's line of a child's coming and going on the day it shows, with **Ret**,
 * which opens the sheet for that day with the child chosen, where its day may be planned; with
 * what was not saved beside what Aula has, where a save went wrong, and **Tjek igen** in place of
 * **Ret** where it is not confirmed. Nothing for a day with neither.
 */
export function overviewTimes(
  row: DayRow,
  day: Day,
  ctx: ViewContext,
  actions: Pick<RowActions, "online" | "open" | "check" | "state">,
): unknown {
  const { t } = ctx;
  const { on, record } = row;
  if (!on) return nothing;
  const now = goesHome(on.day.plan, on.data, ctx);
  const shown = record
    ? recordLine(
        record,
        now ?? t("planNone"),
        goesHome(writtenPlan(record, on, day), on.data, ctx) ?? t("planNone"),
        ctx,
      )
    : undefined;
  const line = shown?.label ?? now;
  if (line === undefined) return nothing;
  const { child } = row.item.family;
  const name = actions.state.face(child).name;
  const waits = record?.status === "saving" || record?.status === "checking";
  const key = `plan|${String(child.child_id)}|${day}`;
  const checks = record !== undefined && unsure(record) && !waits;
  const can = (plannable(row) || checks) && !waits;
  return html`<p class="ov-plan">
    ${record ? icon("mdi:alert-circle", "kg-row-mark") : icon("mdi:human-male-child")}
    ${shown ? html`<span class="kg-lines">${shown.line}</span>` : html`<span>${now}</span>`}
    ${
      can
        ? html`<button
            class="pack-edit"
            type="button"
            aria-haspopup=${checks ? nothing : "dialog"}
            aria-disabled=${actions.online ? "false" : "true"}
            aria-label=${t(checks ? "kgOverviewCheck" : "kgOverviewEdit", {
              name,
              day: dayWord(day, ctx),
              line,
            })}
            data-detail=${key}
            @click=${() => {
              if (!actions.online) return;
              if (checks) actions.check(record);
              else actions.open(day, [child.child_id], key);
            }}
          >
            ${icon(checks ? "mdi:refresh" : "mdi:pencil-outline")}<span
              >${t(checks ? "kgCheck" : "packEdit")}</span
            >
          </button>`
        : nothing
    }
  </p>`;
}

/**
 * Renders the overview's line of the days not saved in Komme/gå that it does not show, once the
 * snackbar is closed: a tap opens Tider at the first of them.
 */
export function elsewhereLine(
  records: readonly Mark[],
  ctx: ViewContext,
  show: ((at: DayOf) => void) | undefined,
): unknown {
  const [first] = records;
  if (!first || !show) return nothing;
  const n = new Set(records.map((record) => record.day)).size;
  return html`<button
    class="text-button kg-elsewhere"
    type="button"
    @click=${() => {
      show(first);
    }}
  >
    ${icon("mdi:alert-circle")}<span
      >${ctx.t(records.some((mark) => mark.unsure) ? "kgOverviewUnsure" : "kgOverviewNotSaved", {
        n,
        page: ctx.t("navPresence"),
      })}</span
    >
  </button>`;
}
