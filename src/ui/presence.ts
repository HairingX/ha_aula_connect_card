/**
 * Komme/gå's Tider: the day that matters, each child's coming and going in a row that opens the
 * sheet, the days coming by week, and the snackbar that says how a save went, on every page that
 * shows Komme/gå's times. What failed or could not be confirmed is marked where its day is shown.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { fetchOpeningHours } from "../core/api.ts";
import { checkItem, itemText, nameAddText, unsure } from "./plan-check.ts";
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
  addUnsure,
  changeKey,
  recordKey,
  recordsFor,
  shownRecord,
  type PendingItem,
  type PendingStatus,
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
import { PLAN_AHEAD_WEEKS } from "../model/plans.ts";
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
  /** The child's id. */
  readonly childId: number;
  /** The day. */
  readonly day: Day;
}

/** A child's day Komme/gå marks: where a change not settled, or not done, is shown. */
export interface Mark extends DayOf {
  /** The change's id in the list of changes. */
  readonly id: string;
  /** Whether it may have been done, rather than surely not. */
  readonly unsure: boolean;
  /** Whether it is on its way. */
  readonly busy: boolean;
  /** Whether the user hid it from the snackbar. */
  readonly hidden: boolean;
  /** Whether a record of the day's times holds it, rather than a series delete or another change. */
  readonly record: boolean;
}

/** Returns the day of a change shown on a day, where it has one. */
export function dayOf(item: PendingItem): DayOf[] {
  return item.day === undefined ? [] : [{ childId: item.childId, day: item.day }];
}

/**
 * Returns the days Komme/gå marks from `today` on, the soonest first: those of its list of the
 * changes not settled or not done, of the children `own` where given.
 */
export function marksOf(records: PlanRecords, today: Day, own?: ReadonlySet<number>): Mark[] {
  return records
    .pending(today)
    .filter((item) => own?.has(item.childId) ?? true)
    .flatMap((item) =>
      dayOf(item).map((at) => ({
        ...at,
        id: item.id,
        unsure: item.status === "unknown" || item.status === "checking",
        busy: item.status === "busy",
        hidden: item.hidden,
        record: shownRecord(item) !== undefined,
      })),
    );
}

/** Returns the record of a change that is one child's own times, where it is one. */
function ownTimes(item: PendingItem): PlanRecord[] {
  return item.holder.kind === "record" ? [item.holder.record] : [];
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
 * Returns the changes of `items` each once: a name's add, shown on each record of the times it
 * holds back, is said and counted once.
 */
function oneEach(items: readonly PendingItem[]): PendingItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = changeKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Renders the snackbar from the list of the changes not settled or not done: how far a save is;
 * one change, in its own words; two days, by name; or the first change that may have been done
 * with how many more there are, so that a count always comes with its **Tjek igen**, or with
 * **Vis** where none may have been done. **Luk** hides the snackbar alone. Else, for a while, what
 * was saved. Nothing where there is nothing to say.
 */
export function snackbar(
  records: PlanRecords,
  ctx: ViewContext,
  actions: SnackbarActions,
): unknown {
  const { t } = ctx;
  const items = records.pending(ctx.today);
  const open = items.filter((item) => item.status !== "busy" && !item.hidden);
  const changes = oneEach(open);
  const unknown = changes.filter((item) => item.status !== "failed");
  const flash = records.flash(Date.now());
  // A child's day is said by its name only for a change that is that child's own times.
  const shown = changes.flatMap(ownTimes);
  const ownOnly = shown.length === changes.length;
  const named = (record: PlanRecord): string =>
    t("kgNamedDay", { name: actions.name(record.child), day: dayWord(record.day, ctx) });
  const [lead = changes[0]] = unknown;
  let text: string | undefined;
  if (changes.length === 1 && lead) text = itemText(lead, ctx, actions.name);
  // Two days are said by name, where they are two: a day may hold its own record and a series'.
  else if (
    ownOnly &&
    changes.length === 2 &&
    unknown.length < 2 &&
    new Set(shown.map((record) => recordKey(record.child, record.day))).size === 2
  ) {
    const failed = shown.filter((record) => !unsure(record));
    const unsureOnes = shown.filter(unsure);
    text = joinSentences(
      [
        t("kgSnackNotSaved", { what: listOf(failed.map(named), ctx) }),
        unsureOnes.length > 0
          ? t("kgSnackNotConfirmed", { what: listOf(unsureOnes.map(named), ctx) })
          : "",
      ].filter(Boolean),
    );
  }
  // Two changes, one of them a name's, are each said in their own words, the one not confirmed
  // first; two that say the same words say them once.
  else if (!ownOnly && changes.length === 2 && unknown.length < 2 && lead)
    text = joinSentences([
      ...new Set([lead, ...changes].map((item) => itemText(item, ctx, actions.name))),
    ]);
  else if (changes.length >= 2 && lead)
    text =
      unknown.length === 0 && ownOnly
        ? t("kgSnackMany", { n: changes.length })
        : joinSentences([
            itemText(lead, ctx, actions.name),
            t("kgSnackMore", { n: changes.length - 1 }),
          ]);
  const saving = items
    .flatMap(ownTimes)
    .find((record) => record.status === "saving" && (record.progress?.index ?? 0) > 0);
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
  const checks = lead !== undefined && lead.status !== "failed";
  const at = [lead, ...open].flatMap((item) => (item ? dayOf(item) : []))[0];
  const { show } = actions;
  return html`<div class="kg-snackbar">
    <p class="kg-snack-text">${lines.join(" ")}</p>
    ${
      checks && actions.online && lead.status === "unknown"
        ? html`<button
            class="text-button kg-snack-check"
            type="button"
            @click=${() => {
              void checkItem(records, lead, actions.callWS, ctx, actions.name).then(() => {
                actions.settle(dayOf(lead)[0]);
              });
            }}
          >
            ${t("kgCheck")}
          </button>`
        : checks && !actions.online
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
      open.length > 0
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

/** A child's row of a day, as Tider and the overview show it. */
export interface DayRow {
  /** The child, its entries and its day. */
  readonly item: SheetChild;
  /** Its coming and going that day; undefined until it has come. */
  readonly on: PlanOn | undefined;
  /** The record of its times that `pending` is, where it is one. */
  readonly record: PlanRecord | undefined;
  /**
   * `pending` where it is not a record of the day's times: a series delete, or a change whose
   * record is gone; else undefined.
   */
  readonly change: PendingItem | undefined;
  /**
   * The one change the row shows, says and reads back, of those shown on the day: one that may
   * have been done first.
   */
  readonly pending: PendingItem | undefined;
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
  names: (child: Child) => string,
): RowText {
  const { t } = ctx;
  const { on, record } = row;
  const name = names(row.item.family.child);
  const now = dayLine(on.day.plan, on.data, day, ctx);
  const offline = online ? "" : t("kgSuffixOffline");
  if (on.day.locked !== null) {
    const locked = t(LOCKS[on.day.locked]);
    if (!row.pending) return { line: locked, label: locked, note: t("kgCannotPlan") };
    // A change not settled stays in sight on a day it cannot be planned, and is read back there.
    const said = pendingSaid(row.pending, ctx, names, name);
    const hint =
      row.pending.status === "checking"
        ? t("kgSuffixChecking")
        : online && row.pending.status === "unknown"
          ? ` ${t("kgTapCheck")}`
          : "";
    return { line: locked, label: joinSentences([locked, `${said}${hint}${offline}`]), note: said };
  }
  if (record) {
    const { line, label } = recordLine(record, now, writtenLine(record, on, day, ctx), ctx);
    // Times held back by a name's add were surely not sent: the row says the add, and reads it back.
    const add = record.heldBy;
    if (add) {
      const said = nameAddText(add, names, ctx);
      if (add.status === "checking")
        return {
          line: html`${line} <span class="kg-hint">${t("kgCheckingNames")}</span>`,
          label: joinSentences([label, `${said}${t("kgSuffixChecking")}`]),
          note: said,
        };
      const hint = online ? ` ${t(addUnsure(add) ? "kgTapCheck" : "kgTapOpen")}` : "";
      return {
        line: html`${line}${hint ? html` <span class="kg-hint">${hint.trim()}</span>` : nothing}`,
        label: joinSentences([label, `${said}${hint}${offline}`]),
        note: said,
      };
    }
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
  if (row.change) {
    const said = pendingSaid(row.change, ctx, names, name);
    return { line: glue(now), label: joinSentences([now, `${said}${offline}`]), note: said };
  }
  return {
    line: glue(now),
    label: `${now}${offline}`,
    note: on.data.custody ? undefined : t("planNoCustody"),
  };
}

/**
 * Says a change shown on a row: being deleted now, by `name`, the row's child, else as the list of
 * changes says it, `names` naming each child it holds.
 */
function pendingSaid(
  item: PendingItem,
  ctx: ViewContext,
  names: (child: Child) => string,
  name: string,
): string {
  return item.status === "busy"
    ? ctx.t("kgDeletingNow", { name: possessive(name, ctx) })
    : itemText(item, ctx, names);
}

/** Tells whether a change may have been done, and is read back rather than made again. */
function checksOf(item: PendingItem): boolean {
  return item.status === "unknown" || item.status === "checking";
}

// The icon of a row's change: waiting, found done a moment ago, or else to be seen to.
function markOf(waits: boolean, change: PendingItem | undefined): string {
  if (waits) return "mdi:progress-clock";
  return change?.found === "done" ? "mdi:check-circle" : "mdi:alert-circle";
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
  /** Reads back a change that could not be confirmed. */
  readonly check: (item: PendingItem) => void;
  /** The card. */
  readonly state: CardState;
}

/** Returns the `data-detail` of a child's row of a day. */
function rowKey(child: Child, day: Day): string {
  return `kg|${String(child.child_id)}|${day}`;
}

/**
 * Renders a child's row of a day: a button where its day may be planned or a change is shown on
 * it, which reads a change not confirmed back where its day cannot be opened; else a line.
 */
function dayRow(row: LoadedRow, day: Day, ctx: ViewContext, actions: RowActions): TemplateResult {
  const { child } = row.item.family;
  const face = actions.state.face(child);
  const { line, label, note } = rowText(
    row,
    day,
    ctx,
    actions.online,
    (each) => actions.state.face(each).name,
  );
  const key = rowKey(child, day);
  const { record, change, pending } = row;
  const waits = pending?.status === "busy" || pending?.status === "checking";
  const marked =
    (record !== undefined && record.status !== "saving") ||
    (change !== undefined && change.status !== "busy");
  const lit = actions.flash.has(recordKey(child, day));
  const content = html`${faceImage(face)}
    <span class="kg-row-text">
      <span class="kg-row-name">${face.name}</span>
      <span class="kg-row-line">${line}</span>
      ${note ? html`<span class="kg-row-note">${note}</span>` : nothing}
    </span>
    ${record || change ? icon(markOf(waits, change), "kg-row-mark") : nothing}`;
  const cls = `kg-row${marked ? " marked" : ""}${lit ? " lit" : ""}`;
  if (!plannable(row) && !pending) return html`<li class=${cls}>${content}</li>`;
  const disabled = !actions.online || waits;
  // A record is read back on its row; another change where its day cannot be opened.
  const checked =
    pending !== undefined && (record !== undefined || !plannable(row)) ? pending : undefined;
  const checks = checked !== undefined && checksOf(checked);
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
        if (checks) actions.check(checked);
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
      (!row.change || row.change.found !== undefined) &&
      (row.pending === undefined || row.pending.status === "failed"),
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
  // A closed day is said once, but where a change not settled keeps a row in sight.
  if (first && rows.every((row) => row.on?.day.locked === "closed" && !row.pending)) {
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

const ROW_ORDER: Readonly<Record<PendingStatus, number>> = {
  checking: 0,
  unknown: 0,
  busy: 1,
  failed: 2,
};

/**
 * Makes the rows of a day of the children `items`, as the store and the list of the changes not
 * settled or not done hold them: each change on the day it is shown on, so that a row is marked
 * only where the change touches its day; a child the children's bar hides only on a day with a
 * change, so that what was not saved is never out of sight.
 */
export function rowsFor(
  items: readonly SheetChild[],
  snapshot: StoreSnapshot | undefined,
  records: PlanRecords,
  today: Day,
): (day: Day) => DayRow[] {
  return (day) => {
    const shown = records.pending(today).filter((each) => each.day === day);
    return items.flatMap((item) => {
      const { child } = item.family;
      // Of a day's changes, the row shows first one that may have been done, with its Tjek igen.
      const own = shown
        .filter((each) => each.childId === child.child_id)
        .sort((a, b) => ROW_ORDER[a.status] - ROW_ORDER[b.status]);
      // A row is one change: what it says, and what a tap on it does, are that change's.
      const [pending] = own;
      if (!pending && item.hidden) return [];
      const record = pending && shownRecord(pending);
      const change = record ? undefined : pending;
      return [{ item, on: planOn(snapshot, child, day), record, change, pending }];
    });
  };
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

/** A child's coming and going on a day, as a window says it. */
export interface DayTimes {
  /** How the child comes and goes, as the overview's line says it; undefined without a plan. */
  readonly line: string | undefined;
  /**
   * Why the day cannot be planned, in Tider's words; undefined where it can, and where only the
   * user's rights keep it from being planned, which is not said.
   */
  readonly why: string | undefined;
  /** Whether Tider's sheet opens for it: it may be planned, and no change of it is on its way. */
  readonly opens: boolean;
}

/**
 * Returns a child's coming and going on its row's day, as a window says it; undefined until it
 * has come.
 */
export function dayTimes(row: DayRow, ctx: ViewContext): DayTimes | undefined {
  const { on, record } = row;
  if (!on) return undefined;
  const { t } = ctx;
  const item = record ? row.pending : undefined;
  const { locked } = on.day;
  return {
    line: goesHome(on.day.plan, on.data, ctx),
    why:
      locked !== null
        ? joinSentences([t(LOCKS[locked]), t("kgCannotPlan")])
        : on.data.custody
          ? undefined
          : t("planNoCustody"),
    opens: plannable(row) && record?.status !== "saving" && !(item !== undefined && checksOf(item)),
  };
}

/**
 * Renders the overview's line of a child's coming and going on the day it shows, itself a button:
 * it opens the sheet for that day with the child chosen, where its day may be planned and the
 * connection is up, else `show`, the child's window, which says why. Beside it **Ret**, which opens
 * the sheet too; what was not saved beside what Aula has, where a save went wrong, and **Tjek
 * igen** in place of **Ret** where it is not confirmed. Nothing for a day with neither.
 */
export function overviewTimes(
  row: DayRow,
  day: Day,
  ctx: ViewContext,
  actions: Pick<RowActions, "online" | "open" | "check" | "state">,
  show: (key: string) => void,
): unknown {
  const { t } = ctx;
  const { on, record } = row;
  if (!on) return nothing;
  const now = goesHome(on.day.plan, on.data, ctx);
  const { child } = row.item.family;
  const names = (each: Child): string => actions.state.face(each).name;
  const written = record
    ? recordLine(
        record,
        now ?? t("planNone"),
        goesHome(writtenPlan(record, on, day), on.data, ctx) ?? t("planNone"),
        ctx,
      )
    : undefined;
  // Times held back by a name's add say the add beside them.
  const said = record?.heldBy && nameAddText(record.heldBy, names, ctx);
  const shown =
    written && said
      ? {
          line: html`${written.line} <span class="kg-written">${said}</span>`,
          label: joinSentences([written.label, said]),
        }
      : written;
  const line = shown?.label ?? now;
  if (line === undefined) return nothing;
  const name = names(child);
  const key = `plan|${String(child.child_id)}|${day}`;
  const item = record ? row.pending : undefined;
  const checks = item !== undefined && checksOf(item);
  // A day read back keeps its button, unavailable meanwhile, so that the focus stays on it.
  const can = checks || (plannable(row) && record?.status !== "saving");
  const disabled = !actions.online || item?.status === "checking";
  const opens = can && !checks && actions.online;
  const lineKey = `times|${String(child.child_id)}|${day}`;
  return html`<p class="ov-plan">
    <button
      class="ov-plan-open"
      type="button"
      aria-haspopup="dialog"
      aria-label=${t(opens ? "timesOpenSheet" : "timesOpenChild", {
        name,
        day: dayWord(day, ctx),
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
            aria-haspopup=${checks ? nothing : "dialog"}
            aria-disabled=${disabled ? "true" : "false"}
            aria-label=${t(checks ? "kgOverviewCheck" : "kgOverviewEdit", {
              name,
              day: dayWord(day, ctx),
              line,
            })}
            data-detail=${key}
            @click=${() => {
              if (disabled) return;
              if (checks) actions.check(item);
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
