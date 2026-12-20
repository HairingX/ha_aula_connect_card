/**
 * Coming and going's Times: the day that matters, each child's coming and going in a row that opens the
 * sheet, the days coming by week, and the snackbar that says how a save went, on every page that
 * shows Coming and going's times. What failed or could not be confirmed is marked where its day is shown.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { fetchOpeningHours } from "../core/api.ts";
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
  dayWait,
  recordId,
  recordKey,
  recordsFor,
  unconfirmed,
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
  type ListedAbout,
  type ListedChange,
  type ChildDay,
  type OpeningHours,
  type Plan,
  type PlansData,
} from "../core/types.ts";
import { parseColor, themeColors, type Rgb } from "../model/colors.ts";
import { childDaysOf, dayGoesOn, offOn, type DayOff } from "../model/facts.ts";
import { PLAN_AHEAD_WEEKS } from "../model/plans.ts";
import { effective, planOf, requestOf } from "../model/presence.ts";
import type { CardState } from "./card.ts";
import type { Load, Loads } from "./loads.ts";
import { dayLine, hoursLine, joinSentences, leaveText, LOCKS, possessive } from "./plan-lines.ts";
import { listedText } from "./outcome.ts";
import { clockText, dayTitle, faceImage, icon, listOf, whenText } from "./primitives.ts";
import {
  openSheet,
  type ContactSource,
  type PlanOn,
  type SheetChild,
  type SheetHost,
} from "./sheet.ts";
import type { SickTarget } from "./sick.ts";
import { covers, settled } from "./waiting.ts";

/** How many days one request for an institution's hours covers: as many as Aula Connect answers. */
export const HOURS_CHUNK_DAYS = 62;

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
 * Returns the weeks beyond this week and next Times shows the coming and going of: those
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
  /** The child's id. */
  readonly childId: number;
  /** The day. */
  readonly day: Day;
}

/** A child's day Coming and going marks: where a save not done, or a change Aula Connect lists, is shown. */
export interface Mark extends DayOf {
  /** What tells it from every other mark. */
  readonly id: string;
  /** Whether it is a change Aula Connect lists, which may have gone through. */
  readonly unsure: boolean;
  /** Whether it is on its way. */
  readonly busy: boolean;
  /** Whether the user hid it from the snackbar. */
  readonly hidden: boolean;
  /** Whether a record of the day's times is it, rather than a change Aula Connect lists. */
  readonly record: boolean;
}

/** The commands of Coming and going's times, as Aula Connect lists them. */
const PLAN_COMMANDS: ReadonlySet<string> = new Set(["plan/save", "plan/repeat/delete"]);

// How many days on from a listed change's first day, or today, its first school day is looked
// for: a series repeats at least every second week.
const PLACE_DAYS = 15;

/**
 * Returns the day a listed change of a child's times is shown on: the first school day of it from
 * `today`, by the days it covers; undefined where none is left, or it has no days.
 */
export function placedDay(about: ListedAbout, today: Day): Day | undefined {
  if (about.from === null) return undefined;
  const start = about.from > today ? about.from : today;
  return Array.from({ length: PLACE_DAYS }, (_, n) => addDays(start, n)).find(
    (day) => !isWeekend(day) && covers(about, day),
  );
}

/**
 * Returns the changes of the children's times Aula Connect lists, each on the day it is shown on
 * for each child of it, from `today` on.
 */
export function placedPlans(
  list: readonly ListedChange[],
  today: Day,
): { readonly change: ListedChange; readonly childId: number; readonly day: Day }[] {
  return list.flatMap((change) => {
    const day = PLAN_COMMANDS.has(change.command) ? placedDay(change.about, today) : undefined;
    return day === undefined ? [] : change.children.map((childId) => ({ change, childId, day }));
  });
}

// The changes of the children's times Aula Connect lists that cover `day`, from `today` on, for
// each child of them.
function listedOn(
  list: readonly ListedChange[],
  day: Day,
  today: Day,
): { readonly change: ListedChange; readonly childId: number }[] {
  return list.flatMap((change) =>
    PLAN_COMMANDS.has(change.command) &&
    change.about.from !== null &&
    day >= today &&
    covers(change.about, day)
      ? change.children.map((childId) => ({ change, childId }))
      : [],
  );
}

/**
 * Returns the days Coming and going marks from `today` on, the soonest first: the records of the days not
 * saved, and of `listed` the changes of the times not settled, of the children `own` where given.
 */
export function marksOf(
  records: PlanRecords,
  today: Day,
  own?: ReadonlySet<number>,
  listed: readonly ListedChange[] = [],
): Mark[] {
  const kept: Mark[] = records.all(today).map((record) => ({
    childId: record.child.child_id,
    day: record.day,
    id: recordId(record),
    unsure: unconfirmed(record),
    busy: record.status === "saving",
    hidden: record.hidden,
    record: true,
  }));
  // A child's day is one change, as its row is: a record of it before a change listed on it.
  const dayOf = (childId: number, day: Day): string => `${String(childId)}|${day}`;
  const recorded = new Set(kept.map((mark) => dayOf(mark.childId, mark.day)));
  const placed: Mark[] = placedPlans(listed, today)
    .filter(({ change }) => !settled(change))
    .filter(({ childId, day }) => !recorded.has(dayOf(childId, day)))
    .map(({ change, childId, day }) => ({
      childId,
      day,
      id: `listed|${change.id}|${String(childId)}`,
      unsure: true,
      busy: change.status === "sending",
      hidden: false,
      record: false,
    }));
  return [...kept, ...placed]
    .filter((mark) => own?.has(mark.childId) ?? true)
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** What a page that shows the snackbar does with it. */
export interface SnackbarActions {
  /** Brings a child's day into sight with the focus; undefined where no page shows it. */
  readonly show: ((at: DayOf) => void) | undefined;
  /** Names a child as it is shown. */
  readonly name: (child: Child) => string;
  /** Gives the focus a place where a button of the snackbar that had it is gone, by its day. */
  readonly settle: (at: DayOf) => void;
}

/**
 * Renders the snackbar from the days not saved: how far a save is; one or two days, by name; or
 * how many there are, with **Vis**. **Luk** hides the snackbar alone. Else, for a while, what was
 * saved. Nothing where there is nothing to say.
 */
export function snackbar(
  records: PlanRecords,
  ctx: ViewContext,
  actions: SnackbarActions,
): unknown {
  const { t } = ctx;
  const all = records.all(ctx.today);
  const open = all.filter((record) => record.status !== "saving" && !record.hidden);
  const flash = records.flash(Date.now());
  const named = (record: PlanRecord): string =>
    t("kgNamedDay", { name: actions.name(record.child), day: whenText(record.day, ctx) });
  // Records are said by name where each is a day of its own: a day may hold its own and a series'.
  const days = new Set(open.map((record) => recordKey(record.child, record.day))).size;
  // Saves not known to have gone through are said not confirmed, where every one is such.
  const unsure = open.every(unconfirmed);
  const text =
    open.length === 0
      ? undefined
      : open.length === days && days <= 2
        ? t(unsure ? "kgSnackUnsure" : "kgSnackNotSaved", { what: listOf(open.map(named), ctx) })
        : t(unsure ? "kgSnackManyUnsure" : "kgSnackMany", { n: open.length });
  const saving = all.find(
    (record) => record.status === "saving" && (record.progress?.index ?? 0) > 0,
  );
  const lines = [
    saving?.progress
      ? t("kgStillSaving", {
          name: actions.name(saving.child),
          index: saving.progress.index,
          total: saving.progress.total,
        })
      : undefined,
    text,
    text === undefined && saving === undefined ? flash?.text : undefined,
  ].filter((line): line is string => line !== undefined);
  if (lines.length === 0) return nothing;
  const [first] = open;
  const at = first && { childId: first.child.child_id, day: first.day };
  const { show } = actions;
  return html`<div class="kg-snackbar">
    <p class="kg-snack-text">${lines.join(" ")}</p>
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
      at
        ? html`<button
            class="text-button kg-snack-close"
            type="button"
            @click=${() => {
              records.hide(open);
              actions.settle(at);
            }}
          >
            ${t("close")}
          </button>`
        : nothing
    }
  </div>`;
}

/** A child's row of a day, as Times and the overview show it. */
export interface DayRow {
  /** The child, its entries and its day. */
  readonly item: SheetChild;
  /** Its coming and going that day; undefined until it has come. */
  readonly on: PlanOn | undefined;
  /** Its date as Aula Connect tells it, where it is held. */
  readonly fact: ChildDay | undefined;
  /** Why it is off that day, by its date where it is held, else by its coming and going. */
  readonly off: DayOff | undefined;
  /** The record of its times that day, where they were not saved. */
  readonly record: PlanRecord | undefined;
  /**
   * The change of its times Aula Connect lists on the day, where it has no record: one not settled
   * first, with its **Check again**.
   */
  readonly listed: ListedChange | undefined;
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
    row.on.day.locked === null &&
    row.off === undefined
  );
}

/** Returns the plan a record says was written for a child's day. */
function writtenPlan(record: PlanRecord, on: PlanOn, day: Day): Plan {
  return planOf(
    requestOf(effective(record.values, {}, on.data), on.data, day, record.scope, on.day.plan),
  );
}

/** Returns what a record says was written, in a line. */
function writtenLine(record: PlanRecord, on: PlanOn, day: Day, ctx: ViewContext): string {
  return dayLine(writtenPlan(record, on, day), on.data, ctx);
}

// What a record's line says of what was written, by where its save stands.
const RECORD_LINES = {
  saving: "kgSavingLine",
  unsure: "kgUnsureLine",
  notSent: "kgNotSavedLine",
} as const;

/** A row's text: what it shows, the same in words for its button's name, and a note under it. */
interface RowText {
  readonly line: TemplateResult | string;
  readonly label: string;
  readonly note: string | undefined;
}

/** Returns what a record says beside Aula's plan: saving, not confirmed, or not saved. */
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
  const tail = t(
    RECORD_LINES[
      record.status === "saving" ? "saving" : unconfirmed(record) ? "unsure" : "notSent"
    ],
    {
      line: written,
    },
  );
  return {
    line: html`<span class="kg-now">${glue(head)}</span>
      <span class="kg-written">${glue(tail)}</span>`,
    label: joinSentences([head, tail]),
  };
}

/** Tells whether a listed change waits for its **Check again**: neither being sent nor settled. */
function checks(change: ListedChange | undefined): change is ListedChange {
  return change !== undefined && change.status !== "sending" && !settled(change);
}

function rowText(row: LoadedRow, day: Day, ctx: ViewContext, actions: RowActions): RowText {
  const { t } = ctx;
  const { on, record, listed } = row;
  const { state, online } = actions;
  const name = state.face(row.item.family.child).name;
  const now = dayLine(on.day.plan, on.data, ctx);
  const offline = online ? "" : t("kgSuffixOffline");
  const said = listed && listedText(state, listed, ctx);
  const hint = !checks(listed)
    ? ""
    : state.waiting.checking(listed.id)
      ? t("kgSuffixChecking")
      : online
        ? ` ${t("kgTapCheck")}`
        : "";
  const lock = row.off ?? on.day.locked;
  if (lock !== null) {
    const locked = t(LOCKS[lock]);
    // What was not saved, or a change listed, stays in sight on a day that cannot be planned.
    const note = record
      ? t(unconfirmed(record) ? "kgSnackUnsure" : "kgSnackNotSaved", {
          what: t("kgNamedDay", { name, day: whenText(day, ctx) }),
        })
      : said;
    if (note === undefined) return { line: locked, label: locked, note: t("kgCannotPlan") };
    return { line: locked, label: joinSentences([locked, `${note}${hint}${offline}`]), note };
  }
  if (record) {
    const { line, label } = recordLine(record, now, writtenLine(record, on, day, ctx), ctx);
    if (record.status === "saving")
      return {
        line,
        label: `${label}${t("kgSuffixSaving")}`,
        note: t("kgWaitSaving", { name: possessive(name, ctx) }),
      };
    const tap = online ? ` ${t("kgTapOpen")}` : "";
    return {
      line: html`${line}${tap ? html` <span class="kg-hint">${tap.trim()}</span>` : nothing}`,
      label: `${label}${tap}${offline}`,
      note: undefined,
    };
  }
  // A day that can be planned opens on a tap, its sheet saying the listed change.
  if (said !== undefined) {
    const tap = online ? ` ${t("kgTapOpen")}` : "";
    return { line: glue(now), label: joinSentences([now, `${said}${tap}${offline}`]), note: said };
  }
  return {
    line: glue(now),
    label: `${now}${offline}`,
    note: on.data.custody ? undefined : t("planNoCustody"),
  };
}

// The icon of a row's change: on its way, found done, or else to be seen to.
function markOf(waits: boolean, listed: ListedChange | undefined): string {
  if (waits) return "mdi:progress-clock";
  return listed?.status === "done" ? "mdi:check-circle" : "mdi:alert-circle";
}

/** What the rows of a day open. */
export interface RowActions {
  /** Coming and going's memory. */
  readonly records: PlanRecords;
  /** Whether the connection is up. */
  readonly online: boolean;
  /** The children's days saved a moment ago, lit up. */
  readonly flash: ReadonlySet<string>;
  /** Opens the sheet for a child's day; `key` is the row's `data-detail`. */
  readonly open: (day: Day, ids: readonly number[], key: string) => void;
  /** Reads back a change Aula Connect lists, by its id alone. */
  readonly check: (change: ListedChange) => void;
  /** The card. */
  readonly state: CardState;
}

/** Returns the `data-detail` of a child's row of a day. */
function rowKey(child: Child, day: Day): string {
  return `kg|${String(child.child_id)}|${day}`;
}

/**
 * Renders a child's row of a day: a button where its day may be planned or something is shown on
 * it, which reads a listed change back where its day cannot be opened; else a line.
 */
function dayRow(row: LoadedRow, day: Day, ctx: ViewContext, actions: RowActions): TemplateResult {
  const { child } = row.item.family;
  const face = actions.state.face(child);
  const { line, label, note } = rowText(row, day, ctx, actions);
  const key = rowKey(child, day);
  const { record, listed } = row;
  const waits =
    record?.status === "saving" ||
    listed?.status === "sending" ||
    (listed !== undefined && actions.state.waiting.checking(listed.id));
  const marked =
    (record !== undefined && record.status !== "saving") ||
    (listed !== undefined && listed.status !== "sending");
  const lit = actions.flash.has(recordKey(child, day));
  const content = html`${faceImage(face)}
    <span class="kg-row-text">
      <span class="kg-row-name">${face.name}</span>
      <span class="kg-row-line">${line}</span>
      ${note ? html`<span class="kg-row-note">${note}</span>` : nothing}
    </span>
    ${record || listed ? icon(markOf(waits, listed), "kg-row-mark") : nothing}`;
  const cls = `kg-row${marked ? " marked" : ""}${lit ? " lit" : ""}`;
  // A listed change is read back on its row where its day cannot be opened; the sheet says it else.
  const checked = !plannable(row) && checks(listed) ? listed : undefined;
  if (!plannable(row) && !record && !checked) return html`<li class=${cls}>${content}</li>`;
  const disabled = !actions.online || waits;
  return html`<li>
    <button
      class=${cls}
      type="button"
      aria-haspopup=${checked ? nothing : "dialog"}
      aria-disabled=${disabled ? "true" : "false"}
      aria-label=${`${face.name}: ${label}`}
      data-detail=${key}
      data-row=${recordKey(child, day)}
      @click=${() => {
        if (disabled) return;
        if (checked) actions.check(checked);
        else actions.open(day, [child.child_id], key);
      }}
    >
      ${content}
    </button>
  </li>`;
}

/**
 * The children a day's **Change for …** chooses: those the children's bar shows whose day may be
 * planned and does not wait for its own save.
 */
function editable(rows: readonly DayRow[]): DayRow[] {
  return rows.filter(
    (row) => !row.item.hidden && plannable(row) && dayWait(row.record) === undefined,
  );
}

/** Returns the label of a day's **Change for …**: for all, for some by name, or the day alone. */
function editLabel(
  rows: readonly DayRow[],
  chosen: readonly DayRow[],
  day: Day,
  ctx: ViewContext,
  coming: boolean,
  state: CardState,
): string {
  const { t } = ctx;
  const word = whenText(day, ctx);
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

/** What Times is given at each render. */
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
    const hours = found?.institution.open === true ? found.institution.hours : null;
    return hours?.open != null && hours.close != null
      ? [{ name: view.host.state.face(child).name, open: hours.open, close: hours.close }]
      : [];
  });
}

// How far ahead the next day shown is looked for, in days, where no child's date tells it.
const LOOK_AHEAD = 60;

/**
 * Returns the day after `day` that Times shows next: the first a child shown attends, as their
 * dates tell; where no date of it is held, the first weekday not every child shown is off.
 */
export function nextShownDay(rows: (day: Day) => readonly DayRow[], day: Day): Day {
  let next = addDays(day, 1);
  for (let step = 0; step < LOOK_AHEAD; step += 1, next = addDays(next, 1)) {
    const shown = rows(next).filter((row) => !row.item.hidden);
    const told = shown.filter((row) => row.fact !== undefined);
    if (
      told.length > 0 ? told.some((row) => row.fact?.attends === true) : !offOrWeekend(shown, next)
    )
      return next;
  }
  return next;
}

function offOrWeekend(shown: readonly DayRow[], day: Day): boolean {
  return isWeekend(day) || (shown.length > 0 && shown.every((row) => row.off !== undefined));
}

/** Returns the day that matters for Times: today while a child shown goes on with it, else the next. */
function tiderDay(view: TiderView, ctx: ViewContext): Day {
  const rows = view.rows(ctx.today).filter((row) => !row.item.hidden);
  const goesOn = rows.some((row) =>
    dayGoesOn(row.fact, ctx.minute, ctx.dayZone, row.item.family.error === undefined),
  );
  return goesOn ? ctx.today : nextShownDay(view.rows, ctx.today);
}

/** Returns the day Times shows: the day chosen with the switch, else the day that matters. */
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

/** Renders Times. */
export function renderTider(
  view: TiderView,
  ctx: ViewContext,
  actions: RowActions,
): TemplateResult {
  const { t } = ctx;
  const weekend = isWeekend(ctx.today);
  const matters = tiderDay(view, ctx);
  const next = nextShownDay(view.rows, ctx.today);
  const day = tiderShownDay(view, ctx);
  const rows = view.rows(day);
  const ready = rows.filter(loaded);
  const loading = ready.length < rows.length;
  // Only the card's own children's days are counted, and a day being saved is not yet unsaved.
  const all = marksOf(actions.records, ctx.today, view.own, actions.state.waiting.list());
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
  const nextLabel = dayTitle(next, ctx);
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
                      time: formatTime(received, ctx.language, ctx.zone, ctx.amPm),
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
  const first = nextShownDay(view.rows, day);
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
  // A closed day is said once, but where a change keeps a row in sight.
  if (first && rows.every((row) => row.off === "closed" && !row.record && !row.listed)) {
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
 * Makes the rows of a day of the children `items`, as the store, Coming and going's records and the changes
 * Aula Connect lists, `listed`, hold them: each change on every day it covers, so that a row is
 * marked only where the change touches its day; a child the children's bar hides only on a day with
 * a change, so that what was not saved is never out of sight. A child is off on a day as its date
 * tells, else as its coming and going does.
 */
export function rowsFor(
  items: readonly SheetChild[],
  snapshot: StoreSnapshot | undefined,
  records: PlanRecords,
  today: Day,
  listed: readonly ListedChange[],
): (day: Day) => DayRow[] {
  return (day) => {
    const kept = records.all(today).filter((record) => record.day === day);
    const placed = listedOn(listed, day, today);
    return items.flatMap((item) => {
      const { child } = item.family;
      // A row is one change: what it says, and what a tap on it does, are that change's.
      const record = kept.find((each) => each.child.child_id === child.child_id);
      // Of the changes listed on its day, a row shows first one not settled, with its Check again.
      const [change] = placed
        .filter((each) => each.childId === child.child_id)
        .map((each) => each.change)
        .sort((a, b) => Number(settled(a)) - Number(settled(b)));
      const shown = record ? undefined : change;
      if (!record && !shown && item.hidden) return [];
      const on = planOn(snapshot, child, day);
      const fact = snapshot && childDaysOf(snapshot, child).get(day);
      return [{ item, on, fact, off: offOn(fact, on?.day.locked), record, listed: shown }];
    });
  };
}

/**
 * Returns what opens a child's times of `day` over the window open now, given the opening
 * button's `data-detail`; undefined where they may not be changed now.
 */
export function timesOver(
  state: CardState,
  times: DayTimes | undefined,
  open: (key: string) => void,
): ((key: string) => void) | undefined {
  return times?.opens === true
    ? (key) => {
        state.stack(() => {
          open(key);
        });
      }
    : undefined;
}

/** Returns a child's coming and going on a day, as Times says it; undefined until it has come. */
export function childTimes(
  rows: (day: Day) => readonly DayRow[],
  child: Child,
  day: Day,
  ctx: ViewContext,
): DayTimes | undefined {
  const row = rows(day).find((each) => each.item.family.child.child_id === child.child_id);
  return row && dayTimes(row, ctx);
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
 * Sets Coming and going's colours on `host` from Home Assistant's theme as it is on it: the text on a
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
  /** Coming and going's memory of the connection. */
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

/** Keeps a card told of every change of Coming and going's memory of its connection. */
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
    (plan.entry === null ? undefined : ctx.t("planComes", { time: clockText(plan.entry, ctx) }))
  );
}

/** A child's coming and going on a day, as a window says it. */
export interface DayTimes {
  /**
   * How the child comes and goes, as the overview's line says it, or that it is off; undefined
   * without a plan.
   */
  readonly line: string | undefined;
  /**
   * Why the day cannot be planned, in Times's words; undefined where it can, and where only the
   * user's rights keep it from being planned, which is not said.
   */
  readonly why: string | undefined;
  /** Whether Times's sheet opens for it: it may be planned, and no change of it is on its way. */
  readonly opens: boolean;
}

/**
 * Returns a child's coming and going on its row's day, as a window says it; undefined until it
 * has come.
 */
export function dayTimes(row: DayRow, ctx: ViewContext): DayTimes | undefined {
  const { on, record, off } = row;
  if (!on) return undefined;
  const { t } = ctx;
  const { locked } = on.day;
  // A day off keeps the plan of its series, which it does not follow.
  return {
    line: off === undefined ? goesHome(on.day.plan, on.data, ctx) : t(LOCKS[off]),
    why:
      off !== undefined
        ? t("kgCannotPlan")
        : locked !== null
          ? joinSentences([t(LOCKS[locked]), t("kgCannotPlan")])
          : on.data.custody
            ? undefined
            : t("planNoCustody"),
    opens: plannable(row) && record?.status !== "saving",
  };
}

/**
 * Renders the overview's line of a child's coming and going on the day it shows, itself a button:
 * it opens the sheet for that day with the child chosen, where its day may be planned and the
 * connection is up, else `show`, the child's window, which says why. Beside it **Edit**, which opens
 * the sheet too; and what was not saved beside what Aula has, where a save went wrong. Nothing for
 * a day with neither.
 */
export function overviewTimes(
  row: DayRow,
  day: Day,
  ctx: ViewContext,
  actions: Pick<RowActions, "online" | "open" | "state">,
  show: (key: string) => void,
): unknown {
  const { t } = ctx;
  const { on, record } = row;
  if (!on) return nothing;
  // A day off keeps the plan of its series, which it does not follow.
  const now = row.off === undefined ? goesHome(on.day.plan, on.data, ctx) : t(LOCKS[row.off]);
  const { child } = row.item.family;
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
  const name = actions.state.face(child).name;
  const key = `plan|${String(child.child_id)}|${day}`;
  const can = plannable(row) && record?.status !== "saving";
  const opens = can && actions.online;
  const lineKey = `times|${String(child.child_id)}|${day}`;
  return html`<p class="ov-plan">
    <button
      class="ov-plan-open"
      type="button"
      aria-haspopup="dialog"
      aria-label=${t(opens ? "timesOpenSheet" : "timesOpenChild", {
        name,
        day: whenText(day, ctx),
        line,
      })}
      data-detail=${lineKey}
      @click=${() => {
        if (opens) actions.open(day, [child.child_id], lineKey);
        else show(lineKey);
      }}
    >
      ${record ? icon("mdi:alert-circle", "kg-row-mark") : icon("mdi:human-male-child")}
      ${shown ? html`<span class="kg-lines">${shown.line}</span>` : html`<span>${now}</span>`}
    </button>
    ${
      can
        ? html`<button
            class="pack-edit"
            type="button"
            aria-haspopup="dialog"
            aria-disabled=${actions.online ? "false" : "true"}
            aria-label=${t("kgOverviewEdit", { name, day: whenText(day, ctx), line })}
            data-detail=${key}
            @click=${() => {
              if (actions.online) actions.open(day, [child.child_id], key);
            }}
          >
            ${icon("mdi:pencil-outline")}<span>${t("packEdit")}</span>
          </button>`
        : nothing
    }
  </p>`;
}

/**
 * Renders the overview's line of the days not saved in Coming and going that it does not show, once the
 * snackbar is closed: a tap opens Times at the first of them.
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
      >${ctx.t("kgOverviewNotSaved", { n, page: ctx.t("navPresence") })}</span
    >
  </button>`;
}
