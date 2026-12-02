/**
 * A thing to bring that holds something or says something: a tap on it opens its window, which
 * lists what it holds for the child, each with its icon, and what it says.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { Child } from "../core/types.ts";
import { packIcon, thingDetail, type ThingBook, type ThingDetail } from "../model/things.ts";
import type { CardState } from "./card.ts";
import { aula, icon } from "./primitives.ts";
import { head, modal, section } from "./window.ts";

/** Opens the window of a thing for a child; `key` is the `data-detail` of what opened it. */
export function openThing(
  state: CardState,
  child: Child,
  detail: ThingDetail,
  book: ThingBook,
  key: string,
): void {
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const list = html`<ul class="thing-contents">
      ${detail.contents.map(
        (name) => html`<li>${icon(packIcon(name, book.icons))}<span>${aula(name, ctx)}</span></li>`,
      )}
    </ul>`;
    return modal(
      html`${head(
        aula(detail.name, ctx),
        [t("thingFor", { name: state.face(child).name })],
        [],
        ctx,
        close,
        html`<span class="thing-icon">${icon(packIcon(detail.name, book.icons))}</span>`,
      )}
      ${detail.contents.length > 0 ? section(t("thingContents"), [], list) : nothing}
      ${detail.text === undefined ? nothing : html`<p class="thing-text">${detail.text}</p>`}`,
      close,
    );
  });
}

/**
 * Shows a thing to bring, `content`, with the class `cls` and the style `style`: as the button
 * that opens its window where it holds something for `child` or says something, else as it is.
 */
export function packThing(
  name: string,
  content: unknown,
  cls: string,
  style: string,
  parts: { readonly child: Child; readonly book: ThingBook; readonly state: CardState },
  key: string,
): TemplateResult {
  const { child, book, state } = parts;
  const detail = thingDetail(book, name, child.child_id);
  if (detail === undefined)
    return html`<span class=${cls} style=${style || nothing}>${content}</span>`;
  return html`<button
    class="${cls} opens-thing"
    style=${style || nothing}
    type="button"
    aria-haspopup="dialog"
    data-detail=${key}
    @click=${(tap: Event) => {
      tap.stopPropagation();
      openThing(state, child, detail, book, key);
    }}
  >
    ${content}${icon("mdi:chevron-right", "thing-more")}
  </button>`;
}
