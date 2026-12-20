/**
 * The week card's template: each child's weeks as one-line day rows with a day column, the days
 * that are over folded, the focus day open, weekends and holidays one row each. A closed row
 * renders its content only once it is opened.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import {
  addDays,
  capitalize,
  daysBetween,
  formatDay,
  formatDayNumber,
  formatDayRange,
  formatDaysAhead,
  formatWeekdayShort,
  formatWeekdayShortDate,
} from "../core/dates.ts";
import { glue } from "../core/text.ts";
import { childKey, type Child, type Day, type OpeningHours } from "../core/types.ts";
import type { BlockId } from "../model/blocks.ts";
import { eventKey } from "../model/days.ts";
import type { ChildDays } from "../model/facts.ts";
import { hoursView } from "../model/hours.ts";
import type { Focus } from "../model/focus.ts";
import type {
  DayRowView,
  WeekCardView,
  WeekChildView,
  WeekRow,
  WeekSection,
} from "../model/week-view.ts";
import { BLOCK_ICONS, renderBlock } from "./blocks.ts";
import type { CardState } from "./card.ts";
import { renderHours } from "./hours.ts";
import { changeList } from "./pack.ts";

/** What the week card's template asks the element besides what is open: the week shown. */
export interface WeekBrowser extends CardState {
  /** Shows the week before (-1) or after (1), or with 0 the weeks the card shows by itself. */
  browse(step: -1 | 0 | 1): void;
}
import {
  alert,
  apiError,
  aula,
  childState,
  counted,
  dayTitle,
  eventIcon,
  eventWhen,
  fact,
  factStack,
  heading,
  hours,
  icon,
  label,
  loading,
  names,
  opensWindow,
  segments,
  timeText,
  weekdayWord,
  who,
} from "./primitives.ts";

function dayColumn(day: string, ctx: ViewContext): TemplateResult {
  return html`<span class="daycol" aria-hidden="true">
    <span class="weekday">${formatWeekdayShort(day, ctx.language)}</span>
    <span class="number">${formatDayNumber(day, ctx.language)}</span>
  </span>`;
}

/**
 * A day opened: its whole-day events and birthdays, a line each, then its blocks. A week plan
 * with nothing for the day is not said: the row shows what there is.
 */
function blocks(
  row: DayRowView,
  child: Child,
  ctx: ViewContext,
  state: CardState,
  children: readonly Child[],
): unknown {
  const { content } = row;
  // A week plan not yet in Aula is said first, where its important notes would be, whatever the order.
  const plan = {
    ...row.plan,
    blocks: row.plan.blocks
      .filter((block) => block.empty !== "noImportant")
      .sort((a, b) => Number(b.empty === "planMissing") - Number(a.empty === "planMissing")),
    noImportant: row.plan.noImportant === "noImportant" ? undefined : row.plan.noImportant,
  };
  const header = row.facts.filter((fact) => fact.kind === "birthday" || fact.holiday);
  const shown = factStack(header, ctx, { state, child });
  if (plan.nothing) {
    return header.length > 0 ? shown : html`<p class="empty">${ctx.t("nothingThisDay")}</p>`;
  }
  return html`${shown}
    <div class="blocks">
      ${plan.blocks.map((block) =>
        renderBlock(
          block.id,
          { content, plan, empty: block.empty, owner: child, key: childKey(child) },
          ctx,
          { day: row.day, level: 5, state, children },
        ),
      )}
    </div>`;
}

// A closed row names an event or a birthday when it is the only one of its kind, else counts
// them, as "2 begivenheder": the row is one line to glance at, and opens for the rest.
function line2(
  row: DayRowView,
  ctx: ViewContext,
  mark: unknown = nothing,
): TemplateResult | typeof nothing {
  const timed = row.plan.timed;
  const events = row.facts.filter((item) => item.kind === "event");
  const born = row.facts.filter((item) => item.kind === "birthday");
  const count = events.length + timed.length;
  const items = [
    ...(mark === nothing ? [] : [mark]),
    ...(count > 1
      ? [counted("mdi:calendar-outline", ctx.t("eventCount", { n: count }))]
      : [
          ...events.map((item) => fact(item, ctx)),
          ...timed.map(
            (item) =>
              html`<span class="fact"
                >${icon(eventIcon(item.event.type))}<span
                  >${aula(item.event.title, ctx)} ${eventWhen(item, ctx, true)}</span
                ></span
              >`,
          ),
        ]),
    ...(born.length > 1
      ? [counted("mdi:cake-variant-outline", ctx.t("birthdayCount", { n: born.length }))]
      : born.map((item) => fact(item, ctx))),
  ];
  return items.length > 0 ? html`<span class="line-2">${items}</span>` : nothing;
}

function summary(
  row: DayRowView,
  ctx: ViewContext,
  relation: unknown,
  extra: readonly unknown[],
  mark: unknown,
): TemplateResult {
  const { content } = row;
  // A closed row sums up only the blocks shown; today's row says only when school ends, as the
  // rest of today is what it is there for.
  const shown = (id: BlockId): boolean =>
    row.plan.blocks.some((block) => block.id === id && block.empty === undefined);
  const facts: unknown[] = [...extra];
  if (extra.length === 0) {
    const span = shown("timetable") ? content.hours : undefined;
    if (span) facts.push(hours(span, ctx));
    if (row.plan.important.length > 0)
      facts.push(
        html`<span class="count" aria-label=${ctx.t("blockTask")}
          >${icon(BLOCK_ICONS.task)}${row.plan.important.length}</span
        >`,
      );
    // Where the flags are counted, a week plan not yet in Aula is a question, not none.
    else if (row.plan.noImportant === "planMissing")
      facts.push(
        html`<span
          class="count missing"
          aria-label=${ctx.t("weekPlanNotYet", { n: String(content.planMissing) })}
          >${icon(BLOCK_ICONS.task)}?</span
        >`,
      );
    if (facts.length === 0 && content.view.lessons.length === 0)
      facts.push(ctx.t("noTimetableInAula"));
  }
  return html`<span class="row-text">
    <span class="line-1">${segments(facts)}${relation}</span>
    ${line2(row, ctx, mark)}
  </span>`;
}

// A day the institution is closed is said on the day's row, as plainly as a holiday, and a day of
// a kind the cards do not know as unknown.
function dayMark(day: Day, dates: ChildDays, ctx: ViewContext): unknown {
  const told = dates.get(day);
  if (told?.kind === "unknown")
    return label(html`${icon("mdi:help-circle-outline")}${ctx.t("dayUnknown")}`, "unknown");
  const found = told?.institution;
  if (found?.open !== false) return nothing;
  const name = found.closure?.name;
  return label(
    html`${icon("mdi:door-closed")}${aula(name ? ctx.t("closedNamed", { name }) : ctx.t("hoursClosed"), ctx)}`,
    "warning",
  );
}

function relationLabel(row: DayRowView, ctx: ViewContext): unknown {
  return row.relation === undefined
    ? nothing
    : label(ctx.t(row.relation === "today" ? "today" : "tomorrow"), "relation");
}

function closedRow(
  row: DayRowView,
  child: Child,
  ctx: ViewContext,
  state: CardState,
  children: readonly Child[],
  cls: string,
  dates: ChildDays,
  extra: readonly unknown[] = [],
): TemplateResult {
  const key = `${childKey(child)}|day|${row.day}`;
  const open = state.isOpen(key, false);
  return html`<details
    class="day-row ${cls} ${row.past ? "past" : ""}"
    ?open=${open}
    @toggle=${state.toggled(key, false)}
  >
    <summary>
      ${dayColumn(row.day, ctx)}
      <h4 class="sr">${heading(row.day, ctx)}</h4>
      ${summary(row, ctx, relationLabel(row, ctx), extra, dayMark(row.day, dates, ctx))}
      ${icon("mdi:chevron-down", "chevron")}
    </summary>
    ${open ? html`<div class="day-body">${blocks(row, child, ctx, state, children)}</div>` : nothing}
  </details>`;
}

function openHeading(row: DayRowView, focus: Focus, ctx: ViewContext): TemplateResult {
  // The day column and the week's header give the date; the title's line says only how far
  // ahead, where its title does not.
  const ahead = daysBetween(ctx.today, row.day);
  return html`<span class="heading">
    <span class="open-title"
      >${dayTitle(row.day, ctx)}<span class="sr">, ${formatDay(row.day, ctx.language)}</span></span
    >
    ${
      focus.reason === "next_school_day" && ahead > 1
        ? html`<span class="date-line">${formatDaysAhead(ahead, ctx.language)}</span>`
        : nothing
    }
  </span>`;
}

function weekendRow(
  item: Extract<WeekRow, { kind: "weekend" }>,
  child: Child,
  ctx: ViewContext,
  state: CardState,
  children: readonly Child[],
): TemplateResult {
  const first = item.days[0].day;
  const key = `${childKey(child)}|weekend|${first}`;
  const open = state.isOpen(key, false);
  // One item per event, with the days it is on, or its time when it is on today: in the run of
  // its title's text, so that both share a line and its baseline.
  type Shown = (after: unknown) => TemplateResult;
  const entries = new Map<string, { show: Shown; days: Day[]; when: unknown }>();
  for (const row of item.days) {
    const add = (id: string, show: Shown, when: unknown = nothing): void => {
      const entry = entries.get(id) ?? { show, days: [], when };
      entry.days.push(row.day);
      entries.set(id, entry);
    };
    const facts = (): void => {
      for (const entry of row.facts) {
        add(
          entry.kind === "event" ? `e${eventKey(entry.event)}` : `b${entry.birthday.name}`,
          (after) => fact(entry, ctx, after),
        );
      }
    };
    const today = row.day === ctx.today;
    // What is on now or later today comes first, as it is what the row is read for today.
    if (!today) facts();
    for (const timed of row.content.timed) {
      add(
        `e${eventKey(timed.event)}`,
        (after) =>
          html`<span class="fact"
            >${icon(eventIcon(timed.event.type))}<span
              >${aula(timed.event.title, ctx)}${after}</span
            ></span
          >`,
        today ? eventWhen(timed, ctx) : nothing,
      );
    }
    if (today) facts();
  }
  const items = [...entries.values()].map(({ show, days, when }) => {
    // A weekend's two days at most: "Sat–Sun".
    const where =
      when === nothing ? glue(days.map((day) => weekdayWord(day, ctx)).join("–")) : when;
    return html`<span class="weekend-item"
      >${show(html`<span class="quiet">${when === nothing ? "," : ""} ${where}</span>`)}</span
    >`;
  });
  return html`<details
    class="day-row weekend-row ${item.today ? "today-row" : ""}"
    ?open=${open}
    @toggle=${state.toggled(key, false)}
  >
    <summary>
      ${dayColumn(first, ctx)}
      <span class="row-text">
        <span class="line-1"
          ><h4 class="weekend-name">${ctx.t("weekend")}</h4>
          ${item.today ? label(ctx.t("today"), "relation") : nothing}</span
        >
        <span class="line-2">${items}</span>
      </span>
      ${icon("mdi:chevron-down", "chevron")}
    </summary>
    ${
      open
        ? html`<div class="day-body">
            ${item.days.map(
              (row) =>
                html`<div class="weekend-day">
                  <h5 class="weekend-title">
                    ${capitalize(formatWeekdayShortDate(row.day, ctx.language), ctx.language)}
                  </h5>
                  ${blocks(row, child, ctx, state, children)}
                </div>`,
            )}
          </div>`
        : nothing
    }
  </details>`;
}

function weekRow(
  item: WeekRow,
  child: Child,
  ctx: ViewContext,
  state: CardState,
  children: readonly Child[],
  dates: ChildDays,
): TemplateResult {
  const { t } = ctx;
  switch (item.kind) {
    case "earlier": {
      const key = `${childKey(child)}|earlier|${item.days[0].day}`;
      const open = state.isOpen(key, false);
      const n = item.days.length;
      return html`<details class="fold" ?open=${open} @toggle=${state.toggled(key, false)}>
        <summary>
          ${
            item.span === "weekdays"
              ? t("weekdaysFolded", { n })
              : item.span === "toSaturday"
                ? t("toSaturdayFolded", { n })
                : item.span === "week"
                  ? t("weekFolded", { n })
                  : t("earlierDays", { n })
          }
          ${icon("mdi:chevron-down", "chevron")}
        </summary>
        ${
          open
            ? html`<ol class="rows">
                ${item.days.map((row) => html`<li>${closedRow(row, child, ctx, state, children, "", dates)}</li>`)}
              </ol>`
            : nothing
        }
      </details>`;
    }
    case "today":
      return closedRow(
        item.row,
        child,
        ctx,
        state,
        children,
        "today-row",
        dates,
        item.ends === undefined ? [] : [t("endsAt", { time: timeText(item.ends, ctx) })],
      );
    case "focus": {
      const { row } = item;
      const key = `${childKey(child)}|day|${row.day}`;
      const open = state.isOpen(key, true);
      const span = row.content.hours;
      return html`<details
        class="day-row focus-day ${row.relation === "today" && item.focus.reason === "today" ? "today" : ""}"
        ?open=${open}
        @toggle=${state.toggled(key, true)}
      >
        <summary>
          ${dayColumn(row.day, ctx)}
          <span class="hero-text">
            <h4>${openHeading(row, item.focus, ctx)}</h4>
            ${span ? hours(span, ctx) : nothing} ${dayMark(row.day, dates, ctx)}
            ${open ? nothing : line2(row, ctx)}
          </span>
          ${icon("mdi:chevron-down", "chevron")}
        </summary>
        ${open ? html`<div class="day-body">${blocks(row, child, ctx, state, children)}</div>` : nothing}
      </details>`;
    }
    case "day":
      return closedRow(item.row, child, ctx, state, children, "", dates);
    case "weekend":
      return weekendRow(item, child, ctx, state, children);
    case "holiday":
      return html`<div class="holiday-row ${item.today ? "today-row" : ""}">
        <span class="daycol" aria-hidden="true">${icon(eventIcon(item.event.type))}</span>
        <span class="row-text">
          <span class="line-1"
            ><h4 class="holiday-name">
              ${opensWindow(
                aula(item.event.title, ctx),
                `holiday|${String(child.child_id)}|${eventKey(item.event)}`,
                { kind: "event", event: item.event, child },
                state,
              )}
            </h4>
            ${item.today ? label(ctx.t("today"), "relation") : nothing}</span
          >
          <span class="line-2"
            >${item.whole ? t("wholeWeek") : formatDayRange(item.first, item.last, ctx.language, "short")}</span
          >
        </span>
      </div>`;
  }
}

function week(
  section: WeekSection,
  child: Child,
  ctx: ViewContext,
  state: CardState,
  children: readonly Child[],
  dates: ChildDays,
  steps: unknown = nothing,
): TemplateResult {
  const { t } = ctx;
  return html`<section class="week-section">
    <div class="week-top">
      <h3 class="week-head">
        <span>${t("weekNumber", { n: section.number })} · ${relation(section.relation, ctx)}</span>
        <span class="week-dates"
          >${formatDayRange(section.start, addDays(section.start, 6), ctx.language, "short")}</span
        >
      </h3>
      ${steps}
    </div>
    ${
      section.notYet === undefined
        ? nothing
        : html`<p class="not-yet">${t("weekPlanNotYet", { n: section.notYet })}</p>`
    }
    ${
      section.error !== undefined
        ? apiError(section.error, t)
        : section.loading
          ? loading(t)
          : html`${section.unread ? alert("error", t("weekTimetableUnread")) : nothing}
              <ol class="rows">
                ${section.rows.map((item) => html`<li>${weekRow(item, child, ctx, state, children, dates)}</li>`)}
              </ol>
              ${weekChanges(section, child, ctx, state)}`
    }
  </section>`;
}

// The week's changes to what the child brings, each once, under its days; nothing without any.
function weekChanges(
  section: WeekSection,
  child: Child,
  ctx: ViewContext,
  state: CardState,
): unknown {
  const list = changeList(
    section.changes,
    child,
    section.namer,
    ctx,
    state,
    `week-${section.start}`,
  );
  return list === nothing
    ? nothing
    : html`<div class="week-changes">
        <h4 class="week-changes-head">${icon("mdi:pencil-outline")}${ctx.t("packWeekChanges")}</h4>
        ${list}
      </div>`;
}

function childWeeks(
  child: WeekChildView,
  view: WeekCardView,
  ctx: ViewContext,
  state: WeekBrowser,
  dates: ChildDays,
): TemplateResult {
  const { t } = ctx;
  const school = view.differentSchools ? [child.child.institution_name] : [];
  return html`<div class="child">
    ${view.children.length > 1 ? html`<h2>${who(child.child, school)}</h2>` : nothing}
    ${childState(child.state, t)}
    ${
      child.state.kind === "ready"
        ? html`<div class="weeks">
            ${child.weeks.map((section, index) =>
              week(
                section,
                child.child,
                ctx,
                state,
                view.children.map((item) => item.child),
                dates,
                // One child's steps share the first week's line; several children's have their own.
                index === 0 && view.children.length === 1 ? nav(view, ctx, state) : nothing,
              ),
            )}
          </div> `
        : nothing
    }
  </div>`;
}

function relation(weeks: number, ctx: ViewContext): string {
  const { t } = ctx;
  if (weeks === 0) return t("thisWeek");
  if (weeks === 1) return t("nextWeek");
  if (weeks === -1) return t("lastWeek");
  return weeks > 0 ? t("weeksAhead", { n: weeks }) : t("weeksAgo", { n: -weeks });
}

// The steps keep their place, so that a finger can tap on; "I dag" comes only while away.
function nav(view: WeekCardView, ctx: ViewContext, browser: WeekBrowser): TemplateResult {
  const { t } = ctx;
  const [from, to] = view.numbers;
  return html`<nav class="week-nav" aria-label=${t("weekNav")}>
    ${
      view.offset === 0
        ? nothing
        : html`<button
            class="nav-today"
            type="button"
            @click=${() => {
              browser.browse(0);
            }}
          >
            <span>${t("today")}</span>
          </button>`
    }
    <button
      class="nav-step"
      type="button"
      data-step="-1"
      aria-label=${t("previousWeek")}
      @click=${() => {
        browser.browse(-1);
      }}
    >
      ${icon("mdi:chevron-left")}
    </button>
    <button
      class="nav-step"
      type="button"
      data-step="1"
      aria-label=${t("nextWeek")}
      @click=${() => {
        browser.browse(1);
      }}
    >
      ${icon("mdi:chevron-right")}
    </button>
    <span class="sr" aria-live="polite"
      >${view.offset === 0 ? "" : t("weeksShown", { from, to })}</span
    >
  </nav>`;
}

// The institutions' hours and closed days, each once, as the children may share one.
function institutions(
  view: WeekCardView,
  hours: ReadonlyMap<number, OpeningHours>,
  ctx: ViewContext,
  state: CardState,
): unknown {
  const told = hoursView(
    view.children.flatMap(({ child }) => {
      const data = hours.get(child.child_id);
      return data ? [{ child, data }] : [];
    }),
    ctx.today,
  );
  return told.places.length > 0
    ? html`<div class="hours-section">${renderHours(told, ctx, state)}</div>`
    : nothing;
}

/**
 * Renders the week card: each child's weeks, the days its institution is closed marked, and after
 * them the institutions' hours and closed days, each once, where `hours` has them by child id.
 */
export function renderWeek(
  view: WeekCardView,
  ctx: ViewContext,
  state: WeekBrowser,
  hours: ReadonlyMap<number, OpeningHours> = new Map(),
): TemplateResult {
  const label = ctx.t("regionWeek", {
    names: names(
      view.children.map((child) => child.child),
      ctx,
    ),
  });
  return html`<section class="week stack" aria-label=${label}>
    ${view.children.length > 1 ? nav(view, ctx, state) : nothing}
    <div class="kids">
      <div class="children ${view.children.length > 1 ? "several" : "one"}">
        ${view.children.map((child) => childWeeks(child, view, ctx, state, child.dates))}
      </div>
    </div>
    ${institutions(view, hours, ctx, state)}
  </section>`;
}
