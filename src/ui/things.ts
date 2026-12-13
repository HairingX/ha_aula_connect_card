/**
 * A thing to bring, marked where a change made it what it is: a tap on one that holds something,
 * says something or was changed opens its window, which lists what it holds for the child, each
 * with its icon, what it says, and the changes that touched it.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { PackItem } from "../core/types.ts";
import { touching } from "../model/pack.ts";
import { packIcon } from "../model/things.ts";
import type { ModalRender } from "./card.ts";
import { changeList, packEdit, type PackScope } from "./pack.ts";
import { aula, icon } from "./primitives.ts";
import { head, modal, section } from "./window.ts";

function thingWindow(item: PackItem, scope: PackScope, key: string, tiles: boolean): ModalRender {
  const { child, content, state } = scope;
  return (ctx, close) => {
    const { t } = ctx;
    const things = item.contents.map((thing) =>
      tiles
        ? html`<li>
            <span class="board-thing"
              >${icon(packIcon(thing.name, thing.icon))}<span>${aula(thing.name, ctx)}</span></span
            >
          </li>`
        : html`<li>
            ${icon(packIcon(thing.name, thing.icon))}<span>${aula(thing.name, ctx)}</span>
          </li>`,
    );
    const changes = changeList(
      touching(content.changes, item.name),
      child,
      content.namer,
      ctx,
      state,
      "thing",
    );
    const edit = packEdit(
      scope,
      { kind: "thing", name: item.name },
      `${key}|change`,
      ctx,
      "text-button pack-edit",
    );
    return modal(
      html`${head(
        aula(item.name, ctx),
        [t("thingFor", { name: state.face(child).name })],
        [],
        ctx,
        close,
        html`<span class="thing-icon">${icon(packIcon(item.name, item.icon))}</span>`,
      )}
      ${
        things.length > 0
          ? section(
              t("thingContents"),
              [],
              tiles
                ? html`<ul class="board-tiles">
                    ${things}
                  </ul>`
                : html`<ul class="thing-contents">
                    ${things}
                  </ul>`,
            )
          : nothing
      }
      ${item.text === null ? nothing : html`<p class="thing-text">${item.text}</p>`}
      ${section(t("packChanges"), [], changes)}
      ${edit === nothing ? nothing : html`<div class="window-actions">${edit}</div>`}`,
      close,
    );
  };
}

/**
 * Tells a screen reader that a change made a thing what it is; nothing on one as the standard has
 * it. Such a thing opens its window, which shows the change, so no mark is drawn beside its arrow.
 */
export function changedMark(item: PackItem, ctx: ViewContext): unknown {
  return item.changed ? html`<span class="sr"> (${ctx.t("packChanged")})</span>` : nothing;
}

/** Tells whether a thing to bring has a window: it holds something, says something or was changed. */
export function opensThing(item: PackItem, scope: PackScope): boolean {
  return (
    item.contents.length > 0 ||
    item.text !== null ||
    touching(scope.content.changes, item.name).length > 0
  );
}

/**
 * Shows a thing to bring, `content`, with the class `cls` and the style `style`, told to a screen
 * reader where a change made it what it is: as the button that opens its window where it holds something, says
 * something or was touched by a change, else as it is. `key` is its `data-detail`; with `tiles`,
 * the window shows what it holds as the board's tiles. An open window of it shows it as it is now.
 */
export function packThing(
  item: PackItem,
  content: unknown,
  cls: string,
  style: string,
  scope: PackScope,
  key: string,
  ctx: ViewContext,
  tiles = false,
): TemplateResult {
  const opens = opensThing(item, scope);
  const shown = html`${content}${changedMark(item, ctx)}`;
  if (!opens) return html`<span class=${cls} style=${style || nothing}>${shown}</span>`;
  const render = thingWindow(item, scope, key, tiles);
  scope.state.renew(key, render);
  return html`<button
    class="${cls} opens-thing"
    style=${style || nothing}
    type="button"
    aria-haspopup="dialog"
    data-detail=${key}
    @click=${(tap: Event) => {
      tap.stopPropagation();
      scope.state.openModal(key, render);
    }}
  >
    ${shown}${icon("mdi:chevron-right", "thing-more")}
  </button>`;
}
