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

/**
 * Opens the window of a thing for a child; `key` is the `data-detail` of what opened it. With
 * `tiles`, what it holds is shown as the board's tiles, a line each without.
 */
export function openThing(
  state: CardState,
  child: Child,
  detail: ThingDetail,
  book: ThingBook,
  key: string,
  tiles = false,
): void {
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const list = tiles
      ? html`<ul class="board-tiles">
          ${detail.contents.map(
            (name) =>
              html`<li>
                <span class="board-thing"
                  >${icon(packIcon(name, book.icons))}<span>${aula(name, ctx)}</span></span
                >
              </li>`,
          )}
        </ul>`
      : html`<ul class="thing-contents">
          ${detail.contents.map(
            (name) =>
              html`<li>${icon(packIcon(name, book.icons))}<span>${aula(name, ctx)}</span></li>`,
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
 * With `tiles`, the window shows what it holds as the board's tiles.
 */
export function packThing(
  name: string,
  content: unknown,
  cls: string,
  style: string,
  parts: {
    readonly child: Child;
    readonly book: ThingBook;
    readonly state: CardState;
    readonly tiles?: boolean;
  },
  key: string,
): TemplateResult {
  const { child, book, state, tiles = false } = parts;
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
      openThing(state, child, detail, book, key, tiles);
    }}
  >
    ${content}${icon("mdi:chevron-right", "thing-more")}
  </button>`;
}
