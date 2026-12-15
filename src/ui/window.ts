/**
 * The parts every window of the cards is made of: a modal dialog, centred on a wide screen and a
 * sheet from the bottom on a narrow one, closed by its button, by Escape or by a tap outside it;
 * its head, its ticket for a time, and its sections of quiet rows.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { Day } from "../core/types.ts";
import { icon, segments, tile } from "./primitives.ts";

// The windows a press began within. A press that began within and ends outside, as a drag
// selecting text does, gives a click on the dialog itself, which is no tap outside it.
const pressedWithin = new WeakSet<EventTarget>();

/**
 * Gives the focus to `button`, a window's button that has just come on the page, as the one that
 * changed the window went with its view. The same function is bound on every render, so that it is
 * called only when the button is new.
 */
export function focusDone(button: Element | undefined): void {
  if (!(button instanceof HTMLElement)) return;
  setTimeout(() => {
    button.focus();
  }, 0);
}

/**
 * Shows a window; `close` is called when it is asked to close, by Escape or a tap outside it that
 * also began there.
 */
export function modal(content: unknown, close: () => void, style = ""): TemplateResult {
  return html`<dialog
    class="detail"
    aria-labelledby="detail-title"
    style=${style}
    @close=${close}
    @pointerdown=${(press: Event) => {
      const dialog = press.currentTarget as HTMLDialogElement;
      if (press.target === dialog) pressedWithin.delete(dialog);
      else pressedWithin.add(dialog);
    }}
    @click=${(tap: Event) => {
      const within = pressedWithin.delete(tap.currentTarget as HTMLDialogElement);
      if (tap.target === tap.currentTarget && !within) close();
    }}
  >
    <div class="detail-body">${content}</div>
  </dialog>`;
}

/** Shows a line of a section: what it is, beside what it says. */
export function row(title: string, value: unknown): TemplateResult {
  return html`<div class="detail-row">
    <dt>${title}</dt>
    <dd>${value}</dd>
  </div>`;
}

/** Shows a section under its quiet heading; nothing when it has nothing. */
export function section(
  title: string,
  rows: readonly TemplateResult[],
  after: unknown = nothing,
): unknown {
  return rows.length === 0 && after === nothing
    ? nothing
    : html`<section class="detail-section">
        <h3 class="detail-heading">${title}</h3>
        ${rows.length > 0 ? html`<dl class="detail-list">${rows}</dl>` : nothing}${after}
      </section>`;
}

/**
 * Shows **Tilbage** where the window was opened from another window, which goes back to that one;
 * nothing for a window opened from the card.
 */
export function backButton(ctx: ViewContext): unknown {
  const { stacked } = ctx;
  return stacked
    ? html`<button class="detail-back text-button" type="button" @click=${stacked.back}>
        ${icon("mdi:arrow-left")}<span>${ctx.t("kgBack")}</span>
      </button>`
    : nothing;
}

/**
 * Shows a window's head: **Tilbage** where it was opened from another window, its title over a
 * line of what it is, the button that closes it - and every window under it - and the marks under
 * it; `face` stands before the title, as a child's.
 */
export function head(
  title: unknown,
  meta: readonly unknown[],
  marks: readonly TemplateResult[],
  ctx: ViewContext,
  close: () => void,
  face: unknown = nothing,
): TemplateResult {
  return html`<header class="detail-head">
      ${backButton(ctx)}${face}
      <div class="detail-titles">
        <h2 id="detail-title" class="detail-title" tabindex="-1">${title}</h2>
        ${meta.length > 0 ? segments(meta, "detail-meta") : nothing}
      </div>
      <button
        class="detail-close"
        type="button"
        aria-label=${ctx.t("close")}
        @click=${ctx.stacked?.closeAll ?? close}
      >
        ${icon("mdi:close")}
      </button>
    </header>
    ${marks.length > 0 ? html`<p class="detail-labels">${marks}</p>` : nothing}`;
}

/**
 * Shows the ticket: the day's tile beside the time, large, and under it the day and the place. `what`
 * names the time where it is not the event's own, as a booked one.
 */
export function ticket(
  day: Day,
  what: string | undefined,
  when: unknown,
  under: readonly unknown[],
  ctx: ViewContext,
): TemplateResult {
  return html`<div class="detail-ticket">
    ${tile(day, ctx)}
    <div class="detail-stub">
      ${what === undefined ? nothing : html`<span class="detail-what">${what}</span>`}
      <span class="detail-when">${when}</span>
      ${segments(under, "detail-under")}
    </div>
  </div>`;
}
