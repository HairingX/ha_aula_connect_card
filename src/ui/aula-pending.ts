/**
 * The list of the changes sent to Aula outside Komme/gå that it cannot be seen whether were done:
 * each in its own words, opening its window filled with it, with **Tjek igen**, which reads it back
 * and settles it, sending nothing.
 *
 * @packageDocumentation
 */

import { html, nothing } from "lit/html.js";

import type { Paths } from "../config/family.ts";
import type { ViewContext } from "../core/context.ts";
import { formatAddress, WINDOW_PARAM } from "./address.ts";
import type { CardState } from "./card.ts";
import type { AulaChange, Unsettled } from "./ledger.ts";
import { checkEntry, whileOnline } from "./outcome.ts";
import { icon } from "./primitives.ts";

// The page, and its window, a change is shown in; undefined where the dashboard has no such page.
function addressOf(entry: Unsettled<AulaChange>, paths: Paths): string | undefined {
  const path = paths[entry.opens.page];
  if (path === null) return undefined;
  const { address, query } = entry.opens;
  if (address) return `${path}?${WINDOW_PARAM}=${formatAddress(address)}`;
  return query === undefined ? path : `${path}?${query}`;
}

/**
 * Renders the changes in Aula not settled, nothing where there is none: a tap on one opens its
 * window on its page, filled with it, and **Tjek igen** reads it back.
 */
export function aulaPending(state: CardState, ctx: ViewContext, paths: Paths): unknown {
  const { t } = ctx;
  const entries = state.changes.unsettled();
  if (entries.length === 0) return nothing;
  const go = whileOnline(state);
  return html`<section class="family-card aula-pending" aria-label=${t("kgHeldTitle")}>
    <h2 class="block-head">${icon("mdi:progress-clock")}<span>${t("kgHeldTitle")}</span></h2>
    <ul class="family-rows">
      ${entries.map((entry) => {
        const checking = entry.status === "checking";
        const where = addressOf(entry, paths);
        const text = html`<span class="family-text">
          <span class="family-title">${entry.words(ctx)}</span>
          <span class="family-sub">${checking ? t("checking") : t("kgHeldNotSeen")}</span>
        </span>`;
        return html`<li class="family-row">
          ${
            where === undefined
              ? text
              : html`<button
                  class="family-open"
                  type="button"
                  @click=${() => {
                    state.changes.ask(entry);
                    state.navigate(where);
                  }}
                >
                  ${text}
                </button>`
          }
          <button
            class="text-button aula-pending-check"
            type="button"
            ?disabled=${checking}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              void checkEntry(state, entry);
            })}
          >
            ${checking ? t("checking") : t("checkAgain")}
          </button>
        </li>`;
      })}
    </ul>
  </section>`;
}
