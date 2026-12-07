/**
 * The list of the user's changes in Aula outside Komme/gå that Aula Connect lists as not settled:
 * each in its own words, opening its window, with **Tjek igen**, which reads it back, sending
 * nothing, and says what it found; one settled is said, as found, while Aula Connect lists it. A
 * change on its way is left out.
 *
 * @packageDocumentation
 */

import { html, nothing } from "lit/html.js";

import type { Paths } from "../config/family.ts";
import type { ViewContext } from "../core/context.ts";
import type { ListedChange } from "../core/types.ts";
import { formatAddress, WINDOW_PARAM } from "./address.ts";
import { listedOpens } from "./aula-changes.ts";
import type { CardState } from "./card.ts";
import {
  checkListedChange,
  foundText,
  listedWhat,
  partsText,
  waitNote,
  whileOnline,
} from "./outcome.ts";
import { icon } from "./primitives.ts";
import { settled } from "./waiting.ts";

/**
 * Returns the address of the page, and its window, a listed change is shown in; undefined where it
 * has none, or the dashboard has no such page.
 */
export function addressOf(change: ListedChange, paths: Paths): string | undefined {
  const opens = listedOpens(change);
  const path = opens && paths[opens.page];
  if (!opens || path === null || path === undefined) return undefined;
  const { address, query } = opens;
  if (address) return `${path}?${WINDOW_PARAM}=${formatAddress(address)}`;
  return query === undefined ? path : `${path}?${query}`;
}

/**
 * Renders the user's changes in Aula outside Komme/gå that Aula Connect lists as not settled,
 * nothing where there is none: a tap on one opens its window on its page, and **Tjek igen** reads
 * it back; one found done or not done says so while it is listed.
 */
export function aulaPending(state: CardState, ctx: ViewContext, paths: Paths): unknown {
  const { t } = ctx;
  // A change on its way is not yet one that could not be seen to go through.
  const shown = state.waiting.list().flatMap((change) => {
    const what = change.status === "sending" ? "" : listedWhat(state, change, ctx);
    return what === "" ? [] : [{ change, what }];
  });
  if (shown.length === 0) return nothing;
  const go = whileOnline(state);
  return html`<section class="family-card aula-pending" aria-label=${t("kgHeldTitle")}>
    <h2 class="block-head">${icon("mdi:progress-clock")}<span>${t("kgHeldTitle")}</span></h2>
    ${waitNote(state, t)}
    <ul class="family-rows">
      ${shown.map(({ change, what }) => {
        const where = addressOf(change, paths);
        const done = settled(change);
        const checking = state.waiting.checking(change.id);
        const sub = done
          ? foundText(change.status === "done" ? "done" : "not_done", t)
          : checking
            ? t("checking")
            : partsText(change.found, state, ctx) || t("kgHeldNotSeen");
        const text = html`<span class="family-text">
          <span class="family-title">${what}</span>
          <span class="family-sub">${sub}</span>
        </span>`;
        return html`<li class="family-row">
          ${
            where === undefined
              ? text
              : html`<button
                  class="family-open"
                  type="button"
                  @click=${() => {
                    state.navigate(where);
                  }}
                >
                  ${text}
                </button>`
          }${
            done
              ? nothing
              : html`<button
                  class="text-button aula-pending-check"
                  type="button"
                  ?disabled=${checking}
                  aria-disabled=${go.disabled}
                  aria-describedby=${go.describedBy}
                  @click=${go.click(() => {
                    void checkListedChange(state, change, ctx);
                  })}
                >
                  ${checking ? t("checking") : t("checkAgain")}
                </button>`
          }
        </li>`;
      })}
    </ul>
  </section>`;
}
