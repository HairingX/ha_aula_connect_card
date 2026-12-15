/**
 * The choice of an icon for a thing to bring: a row of the icons likely wanted, and every icon on
 * a tap of the button after them. An icon is never needed: the one chosen is taken away by
 * tapping it again.
 *
 * @packageDocumentation
 */

import { html, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import { PACK_ICON_SET } from "../model/things.ts";
import { icon } from "./primitives.ts";

/** What an icon choice shows and does. */
export interface IconChoice {
  /** The id of its label. */
  readonly id: string;
  /** The icon chosen; null for none. */
  readonly chosen: string | null;
  /** The icons offered before every icon is asked for. */
  readonly offered: readonly string[];
  /** Whether every icon is shown. */
  readonly all: boolean;
  /** Whether a change of it is on its way, so that nothing can be chosen meanwhile. */
  readonly busy: boolean;
  /** Chooses an icon, or none. */
  readonly pick: (chosen: string | null) => void;
  /** Shows every icon, or the few offered again. */
  readonly toggle: () => void;
}

// The word for an icon of the set; an icon from elsewhere, as an automation may give, by its name.
function word(name: string, ctx: ViewContext): string {
  const known = PACK_ICON_SET.find(([set]) => set === name);
  return known === undefined ? name.replace(/^mdi:/, "").replace(/-/g, " ") : ctx.t(known[1]);
}

/** Shows the choice of an icon under its label, the icon chosen pressed. */
export function iconChoice(choice: IconChoice, ctx: ViewContext): TemplateResult {
  const { chosen, offered } = choice;
  // The icon chosen stays in sight when the few are shown again, in place of the last of them.
  const few =
    chosen === null || offered.includes(chosen) ? offered : [...offered.slice(0, -1), chosen];
  const shown = choice.all ? PACK_ICON_SET.map(([set]) => set) : few;
  return html`<div class="field">
    <span class="field-label" id=${choice.id}>${ctx.t("packIcon")}</span>
    <div class="icon-choices" role="group" aria-labelledby=${choice.id}>
      ${shown.map((name) => {
        const label = word(name, ctx);
        return html`<button
          class="icon-choice"
          type="button"
          aria-label=${label}
          title=${label}
          aria-pressed=${name === chosen ? "true" : "false"}
          ?disabled=${choice.busy}
          @click=${() => {
            choice.pick(name === chosen ? null : name);
          }}
        >
          ${icon(name)}
        </button>`;
      })}
      <button
        class="icon-choice icon-more"
        type="button"
        aria-label=${ctx.t(choice.all ? "packIconFewer" : "packIconMore")}
        title=${ctx.t(choice.all ? "packIconFewer" : "packIconMore")}
        aria-expanded=${choice.all ? "true" : "false"}
        ?disabled=${choice.busy}
        @click=${choice.toggle}
      >
        ${icon(choice.all ? "mdi:chevron-up" : "mdi:dots-horizontal")}
      </button>
    </div>
  </div>`;
}
