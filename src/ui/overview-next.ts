/**
 * The new overview, still in trial. In rows and columns each child's day shows what to bring,
 * ticked as it is packed, and the next school days' homework, ticked as it is done, with their
 * notes. On the board it is the children's own view: their day, what to pack and their homework.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { tickPacked, tickTask } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import {
  capitalize,
  daysBetween,
  formatShortDate,
  formatWeekday,
  formatWeekdayShortDate,
} from "../core/dates.ts";
import type { Child, PackItem } from "../core/types.ts";
import type { DayContent } from "../model/blocks.ts";
import type { DayBar } from "../model/daybar.ts";
import type { NoteView } from "../model/notes.ts";
import { oneLine } from "../model/notes.ts";
import type { OverviewChild, OverviewView } from "../model/overview.ts";
import type { SubjectLabel } from "../model/subjects.ts";
import { packIcon, thingKey } from "../model/things.ts";
import { planNotes, renderDayBar, subjectColor, type BarAxis } from "./blocks.ts";
import type { CardState } from "./card.ts";
import {
  childHead,
  firstLessons,
  openChild,
  subjectIcon,
  subjectTile,
  vacationOf,
  vacationText,
  waiting,
  whenText,
  type OverviewOptions,
} from "./overview.ts";
import { canChange, packEdit, type PackScope } from "./pack.ts";
import { aula, factStack, icon } from "./primitives.ts";
import { rich } from "./rich.ts";
import { opensThing, packThing } from "./things.ts";
import { isTicked, tickErrors, tickMark, tickTap, type Tick } from "./ticks.ts";

/** The lines a note of the plan is folded after in the new overview's columns and board. */
export const NOTE_FOLD = 2;

/** The lines a note of the plan is folded after in the new overview's rows. */
export const NOTE_FOLD_ROWS = 1;

function packTick(item: OverviewChild, day: string, thing: PackItem, state: CardState): Tick {
  const { child } = item;
  return {
    key: `pack|${child.entry_id}|${String(child.child_id)}|${day}|${thingKey(thing.name)}`,
    done: thing.packed,
    send: (done) => tickPacked(state.callWS, child.entry_id, child.child_id, day, thing.name, done),
  };
}

function taskTick(item: OverviewChild, day: string, task: NoteView, state: CardState): Tick {
  const { child } = item;
  const { note } = task;
  return {
    key: `task|${child.entry_id}|${String(child.child_id)}|${day}|${String(note.id)}`,
    done: note.done,
    send: (done) => tickTask(state.callWS, child.entry_id, child.child_id, note.id, day, done),
  };
}

// A thing with a window opens it by a button of its own beside its tick.
function thingMore(
  thing: PackItem,
  scope: PackScope,
  key: string,
  cls: string,
  ctx: ViewContext,
  tiles: boolean,
): unknown {
  return opensThing(thing, scope)
    ? packThing(
        thing,
        html`<span class="sr">${ctx.t("thingOpen", { name: thing.name })}</span>`,
        cls,
        "",
        scope,
        key,
        ctx,
        tiles,
      )
    : nothing;
}

function chip(
  thing: PackItem,
  subject: SubjectLabel | undefined,
  tick: Tick,
  scope: PackScope,
  ctx: ViewContext,
): TemplateResult {
  const { state, child, content } = scope;
  const ticked = isTicked(state, tick);
  const key = `thing|${String(child.child_id)}|${content.view.day}|${thing.name}`;
  return html`<li
    class="nx-chip ${ticked ? "is-packed" : ""} ${thing.contents.length > 0 ? "is-bag" : ""}"
    style=${subject ? subjectColor(subject) : ""}
  >
    <button
      class="nx-chip-tick"
      type="button"
      aria-pressed=${ticked ? "true" : "false"}
      data-tick=${tick.key}
      @click=${tickTap(state, tick, ctx)}
    >
      ${tickMark(ticked)}${icon(packIcon(thing.name, thing.icon), "nx-chip-icon")}<span
        class="nx-chip-text"
        ><span class="nx-chip-name">${aula(thing.name, ctx)}</span>${
          thing.contents.length > 0
            ? html`<span class="nx-chip-holds"
                >${aula(thing.contents.map((held) => held.name).join(" · "), ctx)}</span
              >`
            : nothing
        }</span
      >
    </button>
    ${thingMore(thing, scope, key, "nx-chip-more", ctx, false)}
  </li>`;
}

/** What a child brings on the day shown, a row for each subject, each thing ticked as it is packed. */
function packBlock(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  children: readonly Child[],
): unknown {
  const { content, child } = item;
  if (content === undefined) return nothing;
  const scope = { child, content, children, state };
  const day = content.view.day;
  // A day with nothing to bring is said only where something can be added to it.
  if (content.pack.length === 0)
    return canChange(child)
      ? html`<section class="nx-pack-none" aria-label=${ctx.t("packTitle")}>
          <div class="nx-pack-head">
            <span class="nx-label">${ctx.t("packTitle")}</span>
            <span class="nx-count">${ctx.t("packNone")}</span>
            ${packEdit(scope, undefined, `thing|${String(child.child_id)}|${day}|change`, ctx, "nx-action pack-add", true)}
          </div>
        </section>`
      : nothing;
  const rows = content.pack.map((row) => ({
    subject: row.subject,
    things: row.items.map((thing) => ({ thing, tick: packTick(item, day, thing, state) })),
  }));
  const ticks = rows.flatMap((row) => row.things.map(({ tick }) => tick));
  const packed = ticks.filter((tick) => isTicked(state, tick)).length;
  return html`<section class="nx-pack" aria-label=${ctx.t("packTitle")}>
    <div class="nx-pack-head">
      <span class="nx-label">${ctx.t("packTitle")}</span>
      <span class="nx-count">${ctx.t("packedCount", { n: packed, total: ticks.length })}</span>
      ${packEdit(scope, undefined, `thing|${String(child.child_id)}|${day}|change`, ctx, "nx-action")}
    </div>
    ${rows.map(
      (row) =>
        html`<div class="nx-pack-row" style=${row.subject ? subjectColor(row.subject) : ""}>
          <span class="nx-pack-for"
            >${row.subject ? aula(row.subject.name, ctx) : ctx.t("packDay")}</span
          >
          <ul class="nx-chips">
            ${row.things.map(({ thing, tick }) => chip(thing, row.subject, tick, scope, ctx))}
          </ul>
        </div>`,
    )}
    ${tickErrors(
      state,
      ticks.map((tick) => tick.key),
    )}
  </section>`;
}

// A day among the next ones: "I dag" and "I morgen" with their weekday and date, another day by
// its weekday, and the date beside.
function dayHead(content: DayContent, ctx: ViewContext): TemplateResult {
  const { day } = content.view;
  const ahead = daysBetween(ctx.today, day);
  const word = capitalize(
    Math.abs(ahead) < 7 ? whenText(day, ctx) : formatWeekday(day, ctx.language),
    ctx.language,
  );
  const date =
    ahead >= -1 && ahead <= 1
      ? formatWeekdayShortDate(day, ctx.language)
      : formatShortDate(day, ctx.language);
  return html`<span class="nx-day-word">${word}</span> <span class="nx-day-date">${date}</span>`;
}

function taskCard(
  task: NoteView,
  tick: Tick,
  ctx: ViewContext,
  state: CardState,
  board: boolean,
): TemplateResult {
  const what = task.subject?.name ?? task.title ?? oneLine(task.text);
  return html`<li class="nx-task" style=${task.subject ? subjectColor(task.subject) : ""}>
    ${
      board
        ? html`<span class="nx-task-icon"
            >${icon(task.subject ? subjectIcon(task.subject) : "mdi:book-outline")}</span
          >`
        : nothing
    }
    <div class="nx-task-text">
      ${task.subject ? html`<span class="nx-task-subject">${aula(task.subject.name, ctx)}</span>` : nothing}
      ${task.title ? html`<span class="nx-task-title">${aula(task.title, ctx)}</span>` : nothing}
      ${task.text ? rich(task.note.content, ctx, "nx-task-body") : nothing}
    </div>
    <button
      class="nx-task-tick"
      type="button"
      aria-pressed="false"
      aria-label=${ctx.t("taskDoneLabel", { what })}
      data-tick=${tick.key}
      @click=${tickTap(state, tick, ctx)}
    >
      ${tickMark(false)}
    </button>
  </li>`;
}

// Homework done is one line saying what it was, which a tap takes back.
function doneLine(task: NoteView, tick: Tick, ctx: ViewContext, state: CardState): TemplateResult {
  const rest = [task.title, oneLine(task.text)].filter((part) => part !== undefined && part !== "");
  const subject = task.subject?.name;
  return html`<li class="nx-done-line">
    <button
      class="nx-done-tick"
      type="button"
      aria-pressed="true"
      data-tick=${tick.key}
      @click=${tickTap(state, tick, ctx)}
    >
      ${tickMark(true)}<span class="nx-done-text"
        >${subject ? html`<strong>${aula(subject, ctx)}</strong>` : nothing}${subject && rest.length > 0 ? " · " : ""}${
          subject || rest.length > 0 ? aula(rest.join(" · "), ctx) : ctx.t("homework")
        }</span
      >
    </button>
  </li>`;
}

/** How the next days are laid out: each in full, or in rows only the first, the rest a line each. */
type DaysLook = "rows" | "columns" | "board";

/**
 * The next days the week plan has notes for: each day's homework as cards, ticked as it is done,
 * the day that matters flagged while homework is left for it, and the rest of the plan folded after a few lines. In
 * rows only the first day is open; every later one is a line that tells what it holds, which a
 * tap opens.
 */
function daysBlock(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  look: DaysLook,
): unknown {
  if (item.state.kind !== "ready" || item.next.length === 0) return nothing;
  const board = look === "board";
  const fold = look === "rows";
  const id = String(item.child.child_id);
  const days = item.next.map((content) => ({
    content,
    tasks: content.important.map(
      (task) => [task, taskTick(item, content.view.day, task, state)] as const,
    ),
  }));
  const flagged = days.find(
    ({ content, tasks }) =>
      content.view.day === item.focus.day && tasks.some(([, tick]) => !isTicked(state, tick)),
  )?.content.view.day;
  const week = options.paths.week;
  return html`<section class="nx-days">
    <h3 class="nx-days-head">
      <span class=${board ? "board-head" : "nx-label"}
        >${ctx.t(board ? "boardHomework" : "nextSchoolDays")}</span
      >
      ${
        board || week === null
          ? nothing
          : html`<button
              class="nx-action nx-week"
              type="button"
              @click=${() => {
                state.navigate(week);
              }}
            >
              ${ctx.t("navWeek")}${icon("mdi:chevron-right")}
            </button>`
      }
    </h3>
    ${days.map(({ content, tasks }, index) => {
      const { day } = content.view;
      const flag = day === flagged;
      const key = `nx|day|${id}|${day}`;
      const first = index === 0;
      const open = !fold || state.isOpen(key, first);
      const notes = content.plan.length;
      const head = html`${dayHead(content, ctx)}
      ${
        open || notes === 0
          ? nothing
          : html`<span class="nx-day-notes"
              >${icon("mdi:note-text-outline")}<span
                >${ctx.t("notesCount", { n: notes })}</span
              ></span
            >`
      }
      ${
        tasks.length > 0
          ? html`<span class="nx-day-count"
              >${flag ? icon("mdi:flag") : nothing}<span
                >${ctx.t("homeworkCount", { n: tasks.length })}</span
              ></span
            >`
          : nothing
      }
      ${fold ? html`<span class="nx-day-chev">${icon(open ? "mdi:chevron-up" : "mdi:chevron-down")}</span>` : nothing}`;
      return html`<div class="nx-day ${flag ? "is-flagged" : ""} ${open ? "is-open" : ""}">
        ${
          fold
            ? html`<button
                class="nx-day-head"
                type="button"
                aria-expanded=${open ? "true" : "false"}
                @click=${() => {
                  state.toggle(key, first);
                }}
              >
                ${head}
              </button>`
            : html`<p class="nx-day-head">${head}</p>`
        }
        ${
          open && tasks.length > 0
            ? html`<ul class="nx-tasks">
                ${tasks.map(([task, tick]) =>
                  isTicked(state, tick)
                    ? doneLine(task, tick, ctx, state)
                    : taskCard(task, tick, ctx, state, board),
                )}
              </ul>`
            : nothing
        }
        ${tickErrors(
          state,
          tasks.map(([, tick]) => tick.key),
        )}
        ${
          open && notes > 0
            ? planNotes(
                content.plan,
                `nx|${id}|${day}`,
                ctx,
                state,
                false,
                fold ? NOTE_FOLD_ROWS : NOTE_FOLD,
              )
            : nothing
        }
      </div>`;
    })}
  </section>`;
}

function childSection(
  item: OverviewChild,
  index: number,
  view: OverviewView,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  axis: BarAxis | undefined,
  bars: readonly (DayBar | undefined)[],
): TemplateResult {
  const bar = bars[index];
  // A child on a vacation has neither the day's lessons nor anything to bring.
  const off = vacationOf(item, options) !== undefined;
  const children = view.children.map((shown) => shown.child);
  return html`<section class="${options.look === "rows" ? "ov-row" : "ov-col"} nx-child">
    ${childHead(item, ctx, state, options, { clock: false, shared: view.sameDay !== undefined, named: true, side: true, rest: true })}
    ${waiting(item, ctx)}
    ${bar && !off ? html`<div class="ov-bar">${renderDayBar(bar, ctx, axis, { state, child: item.child, key: `bar|${String(item.child.child_id)}` })}</div>` : nothing}
    ${options.plan(item.child, (key) => {
      openChild(item, state, options, key);
    })}
    ${item.content ? factStack(item.content.facts, ctx, { state, child: item.child }) : nothing}
    ${off ? nothing : packBlock(item, ctx, state, children)}
    ${daysBlock(item, ctx, state, options, options.look === "rows" ? "rows" : "columns")}
  </section>`;
}

// A thing on the board is a large tile in its subject's colour, ticked by a tap anywhere on it.
function tile(
  thing: PackItem,
  subject: SubjectLabel | undefined,
  tick: Tick,
  scope: PackScope,
  ctx: ViewContext,
): TemplateResult {
  const { state, child, content } = scope;
  const ticked = isTicked(state, tick);
  const bag = thing.contents.length > 0;
  const key = `thing|${String(child.child_id)}|${content.view.day}|board|${thing.name}`;
  return html`<li
    class="nx-tile ${ticked ? "is-packed" : ""} ${bag ? "is-bag" : ""}"
    style=${subject ? subjectColor(subject) : ""}
  >
    <button
      class="nx-tile-tick"
      type="button"
      aria-pressed=${ticked ? "true" : "false"}
      data-tick=${tick.key}
      @click=${tickTap(state, tick, ctx)}
    >
      <span class="board-thing-for"
        >${icon(subject ? subjectIcon(subject) : "mdi:calendar-today")}</span
      >${tickMark(ticked)}
      <span class="nx-tile-main"
        >${icon(packIcon(thing.name, thing.icon))}<span class="nx-tile-name"
          >${aula(thing.name, ctx)}</span
        ></span
      >
      ${
        bag
          ? html`<span class="nx-tile-holds">
              ${thing.contents.map(
                (held) =>
                  html`<span class="nx-tile-held"
                    >${icon(packIcon(held.name, held.icon))}<span
                      >${aula(held.name, ctx)}</span
                    ></span
                  >`,
              )}
            </span>`
          : nothing
      }
      ${subject ? html`<span class="sr">${ctx.t("packFor", { subject: subject.name })}</span>` : nothing}
    </button>
    ${thingMore(thing, scope, key, "nx-tile-more", ctx, true)}
  </li>`;
}

/**
 * What a child packs, as large tiles each ticked by a tap; once all is packed, one line says so,
 * which a tap opens again.
 */
function boardPack(
  item: OverviewChild,
  content: DayContent,
  ctx: ViewContext,
  state: CardState,
  children: readonly Child[],
): unknown {
  if (content.pack.length === 0) return nothing;
  const { child } = item;
  const scope = { child, content, children, state };
  const day = content.view.day;
  const things = content.pack.flatMap((row) =>
    row.items.map((thing) => ({
      thing,
      subject: row.subject,
      tick: packTick(item, day, thing, state),
    })),
  );
  const packed = things.filter(({ tick }) => isTicked(state, tick)).length;
  const key = `nx-packed|${String(child.child_id)}|${day}`;
  const all = packed === things.length;
  const open = !all || state.isOpen(key, false);
  return html`<section class="nx-board-pack" aria-label=${ctx.t("boardPack")}>
    <div class="nx-pack-head">
      <span class="board-head">${ctx.t("boardPack")}</span>
      <span class="nx-count">${ctx.t("packedCount", { n: packed, total: things.length })}</span>
      ${packEdit(scope, undefined, `thing|${String(child.child_id)}|${day}|board|change`, ctx, "nx-action")}
    </div>
    ${
      all
        ? html`<button
            class="nx-all-packed"
            type="button"
            aria-expanded=${open ? "true" : "false"}
            @click=${() => {
              state.toggle(key, false);
            }}
          >
            ${tickMark(true)}<span>${ctx.t("allPacked")}</span>${icon(open ? "mdi:chevron-up" : "mdi:chevron-down")}
          </button>`
        : nothing
    }
    ${
      open
        ? html`<ul class="nx-tiles">
            ${things.map(({ thing, subject, tick }) => tile(thing, subject, tick, scope, ctx))}
          </ul>`
        : nothing
    }
    ${tickErrors(
      state,
      things.map(({ tick }) => tick.key),
    )}
  </section>`;
}

function panel(
  item: OverviewChild,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  children: readonly Child[],
): TemplateResult {
  const { content } = item;
  const vacation = vacationOf(item, options);
  const today = item.focus.day === ctx.today;
  return html`<section class="ov-panel nx-panel">
    ${childHead(item, ctx, state, options, {
      clock: options.looks.board.clock === "analog",
      shared: true,
      named: true,
      plain: true,
      side: options.looks.board.clock !== "analog",
    })}
    ${
      vacation
        ? html`<p class="nx-away">
            ${icon("mdi:beach")}<span
              ><span class="nx-away-title">${ctx.t("boardAway")}</span>
              <span class="nx-away-until">${vacationText(vacation, ctx)}</span></span
            >
          </p>`
        : html`${waiting(item, ctx)}${
            content && content.timetable.length > 0
              ? html`<span class="board-head"
                    >${today ? ctx.t("boardToday") : ctx.t("boardTomorrow", { day: capitalize(whenText(content.view.day, ctx), ctx.language) })}</span
                  >
                  <ul class="board-tiles">
                    ${firstLessons(content.timetable).map((lesson) => subjectTile(item, lesson, ctx, state))}
                  </ul>`
              : nothing
          }${content ? boardPack(item, content, ctx, state, children) : nothing}`
    }
    ${daysBlock(item, ctx, state, options, "board")}
  </section>`;
}

/** Renders the children in the new overview's look: rows, columns, or the children's board. */
export function renderNewLook(
  view: OverviewView,
  ctx: ViewContext,
  state: CardState,
  options: OverviewOptions,
  axis: BarAxis | undefined,
  bars: readonly (DayBar | undefined)[],
): TemplateResult {
  const count = String(Math.min(view.children.length, 3));
  if (options.look === "board") {
    const children = view.children.map((shown) => shown.child);
    return html`<div class="ov-board nx-board n-${count}">
      ${view.children.map((item) => panel(item, ctx, state, options, children))}
    </div>`;
  }
  return html`<div class=${options.look === "rows" ? "ov-rows" : `ov-cols n-${count}`}>
    ${view.children.map((item, index) =>
      childSection(item, index, view, ctx, state, options, axis, bars),
    )}
  </div>`;
}
