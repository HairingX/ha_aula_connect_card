/**
 * The Important page's template: a pager for the weeks, then the important notes for each day, the
 * children's faces naming whose it is.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import { addDays, daysBetween, formatDayRange, formatShortDate } from "../core/dates.ts";
import type { ImportantItem, ImportantPageView } from "../model/important-page.ts";
import { subjectLabel } from "./blocks.ts";
import type { CardState } from "./card.ts";
import { apiError, aula, dayTitle, faceImage, icon, loading, names } from "./primitives.ts";
import { homeworkDoneLine, homeworkTick, homeworkTickButton } from "./homework.ts";
import { rich } from "./rich.ts";
import { isTicked, tickErrors } from "./ticks.ts";

/** What the Important page's template asks the element besides what is open: the week shown. */
export interface ImportantBrowser extends CardState {
  /** Shows the week before (-1) or after (1), or with 0 this week. */
  browse(step: -1 | 0 | 1): void;
}

// Each note is ticked done by its button, and once done is one line saying what it was.
function item(
  entry: ImportantItem,
  ctx: ViewContext,
  state: CardState,
  wait: string,
): TemplateResult {
  const face = state.face(entry.child);
  const { note } = entry;
  const tick = homeworkTick(entry.child, entry.day, note, state, wait);
  if (isTicked(state, tick))
    return homeworkDoneLine(note, tick, ctx, state, faceImage(face, "mini"));
  return html`<li class="note-entry">
    ${faceImage(face, "mini")}
    <span class="note-entry-text">
      <span class="note-head"
        ><span class="note-who">${face.name}</span>
        ${note.subject ? subjectLabel(note.subject, ctx) : nothing}
        ${note.title ? html`<span class="note-title">${aula(note.title, ctx)}</span>` : nothing}</span
      >
      ${note.text ? rich(note.note.content, ctx, "note-text") : nothing}
    </span>
    ${homeworkTickButton(note, tick, ctx, state)}
  </li>`;
}

// A list of notes, and what a tick of them was not kept with; its ticks wait by the note `list`
// names.
function items(
  entries: readonly ImportantItem[],
  ctx: ViewContext,
  state: CardState,
  list: string,
): TemplateResult {
  const wait = `wait|important|${list}`;
  return html`<ul class="note-list">
      ${entries.map((entry) => item(entry, ctx, state, wait))}
    </ul>
    ${tickErrors(
      state,
      entries.map((entry) => homeworkTick(entry.child, entry.day, entry.note, state, wait)),
      ctx,
    )}`;
}

function dayHead(day: string, ctx: ViewContext): TemplateResult {
  const ahead = daysBetween(ctx.today, day);
  const title = dayTitle(day, ctx);
  const line =
    ahead > 1
      ? `${formatShortDate(day, ctx.language)} · ${ctx.t("inDays", { n: ahead })}`
      : formatShortDate(day, ctx.language);
  return html`<h3 class="note-day-head">${title} <span class="quiet">${line}</span></h3>`;
}

function relation(offset: number, ctx: ViewContext): string {
  if (offset === 0) return ctx.t("thisWeek");
  if (offset === 1) return ctx.t("nextWeek");
  if (offset === -1) return ctx.t("lastWeek");
  return offset > 0 ? ctx.t("weeksAhead", { n: offset }) : ctx.t("weeksAgo", { n: -offset });
}

/** Renders the Important page. */
export function renderWeekplanPage(
  view: ImportantPageView,
  ctx: ViewContext,
  browser: ImportantBrowser,
): TemplateResult {
  const { t } = ctx;
  const children = [
    ...new Set([
      ...view.days.flatMap((day) => day.items.map((entry) => entry.child)),
      ...view.none,
    ]),
  ];
  const key = `earlier|${view.week}`;
  const open = browser.isOpen(key, false);
  return html`<section
    class="note-page"
    aria-label=${t("regionImportantPage", { names: names(children, ctx) })}
  >
    <nav class="note-pager" aria-label=${t("weekNav")}>
      <button
        class="nav-step"
        type="button"
        aria-label=${t("previousWeek")}
        @click=${() => {
          browser.browse(-1);
        }}
      >
        ${icon("mdi:chevron-left")}
      </button>
      <span class="note-week" aria-live="polite"
        ><b>${t("weekNumber", { n: view.number })}</b>
        <span class="quiet"
          >${formatDayRange(view.week, addDays(view.week, 6), ctx.language, "short")} ·
          ${relation(view.offset, ctx)}</span
        ></span
      >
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
        aria-label=${t("nextWeek")}
        @click=${() => {
          browser.browse(1);
        }}
      >
        ${icon("mdi:chevron-right")}
      </button>
    </nav>
    ${view.error !== undefined ? apiError(view.error, t) : view.loading ? loading(t) : nothing}
    ${
      view.earlier.length > 0
        ? html`<details class="fold" ?open=${open} @toggle=${browser.toggled(key, false)}>
            <summary>
              ${t("earlierInWeek", { n: view.earlier.length })}
              ${icon("mdi:chevron-down", "chevron")}
            </summary>
            ${open ? items(view.earlier, ctx, browser, "earlier") : nothing}
          </details>`
        : nothing
    }
    ${view.days.map(
      (day) =>
        html`<section class="note-day">
          ${dayHead(day.day, ctx)} ${items(day.items, ctx, browser, day.day)}
        </section>`,
    )}
    ${
      view.loading || view.error !== undefined
        ? nothing
        : view.none.map(
            (child) =>
              html`<p class="note-none">
                ${faceImage(browser.face(child), "mini")}<span
                  >${t(
                    view.offset === 0 && view.earlier.some((entry) => entry.child === child)
                      ? "noMoreImportantWeek"
                      : "noImportantWeek",
                    {
                      name: browser.face(child).name,
                      n: view.number,
                    },
                  )}</span
                >
              </p>`,
          )
    }
  </section>`;
}
