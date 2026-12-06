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
import type { PendingStatus } from "./records.ts";
import { settleFocus } from "./presence-dom.ts";
import { icon } from "./primitives.ts";

/** Returns how a card names a child: as its face shows it. */
export function shownName(state: Pick<CardState, "face">): (child: Child) => string {
  return (child) => state.face(child).name;
}

/**
 * Renders **Tjek igen** of a change not confirmed, which calls `check` with the root it is drawn
 * in while `online` and the change is not read back now.
 */
export function heldButton(
  change: { readonly status: PendingStatus },
  ctx: ViewContext,
  online: boolean,
  check: (root: ShadowRoot) => void,
): TemplateResult {
  const ready = online && change.status === "unknown";
  return html`<button
    class="text-button kg-check-held"
    type="button"
    aria-disabled=${ready ? "false" : "true"}
    @click=${(event: Event) => {
      if (ready) check((event.currentTarget as HTMLElement).getRootNode() as ShadowRoot);
    }}
  >
    ${change.status === "checking" ? ctx.t("checking") : ctx.t("kgCheck")}
  </button>`;
}

/** Renders a change not confirmed, said by `text`, with its **Tjek igen**. */
export function heldCheck(
  change: { readonly status: PendingStatus },
  text: string,
  ctx: ViewContext,
  online: boolean,
  check: (root: ShadowRoot) => void,
): TemplateResult {
  return html`<p class="kg-error">${icon("mdi:alert-circle")}<span>${text}</span></p>
    ${heldButton(change, ctx, online, check)}`;
}

/**
 * Gives the focus in `root`, where nothing has it once its window is drawn again, to the window's
 * main button, else its first field, else its title.
 */
export function settleWindow(root: ShadowRoot): void {
  settleFocus(root, [
    "dialog[open] .window-actions .filled-button:not([disabled])",
    "dialog[open] input:not([disabled])",
    "dialog[open] .detail-title",
  ]);
}
