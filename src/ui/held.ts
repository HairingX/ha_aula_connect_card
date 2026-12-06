/**
 * A change not confirmed that holds back what a window offers, said with **Tjek igen**, which
 * reads it back and sends nothing.
 *
 * @packageDocumentation
 */

import { html, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { Child } from "../core/types.ts";
import type { CardState } from "./card.ts";
import type { Unsettled } from "./ledger.ts";
import { icon } from "./primitives.ts";

/** Returns how a card names a child: as its face shows it. */
export function shownName(state: Pick<CardState, "face">): (child: Child) => string {
  return (child) => state.face(child).name;
}

/**
 * Renders **Tjek igen** of a change not confirmed, which calls `check` while `online` and the
 * change is not read back now.
 */
export function heldButton(
  entry: Unsettled,
  ctx: ViewContext,
  online: boolean,
  check: () => void,
): TemplateResult {
  const ready = online && entry.status === "unknown";
  return html`<button
    class="text-button kg-check-held"
    type="button"
    aria-disabled=${ready ? "false" : "true"}
    @click=${() => {
      if (ready) check();
    }}
  >
    ${entry.status === "checking" ? ctx.t("checking") : ctx.t("kgCheck")}
  </button>`;
}

/** Renders a change not confirmed, said by `text`, with its **Tjek igen**. */
export function heldCheck(
  entry: Unsettled,
  text: string,
  ctx: ViewContext,
  online: boolean,
  check: () => void,
): TemplateResult {
  return html`<p class="kg-error">${icon("mdi:alert-circle")}<span>${text}</span></p>
    ${heldButton(entry, ctx, online, check)}`;
}
