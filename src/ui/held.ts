/**
 * A change not confirmed that holds back what a window offers, said with **Tjek igen**, which
 * reads it back and sends nothing.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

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
 * in while `online` and the change is not read back now; while offline, it is described by the
 * note `note` that it waits for the connection.
 */
export function heldButton(
  change: { readonly status: PendingStatus },
  ctx: ViewContext,
  online: boolean,
  check: (root: ShadowRoot) => void,
  note: string,
): TemplateResult {
  const ready = online && change.status === "unknown";
  return html`<button
    class="text-button kg-check-held"
    type="button"
    aria-disabled=${ready ? "false" : "true"}
    aria-describedby=${online ? nothing : note}
    @click=${(event: Event) => {
      if (ready) check((event.currentTarget as HTMLElement).getRootNode() as ShadowRoot);
    }}
  >
    ${change.status === "checking" ? ctx.t("checking") : ctx.t("kgCheck")}
  </button>`;
}

const notes = new WeakMap<object, string>();
let noted = 0;

// A change has one note id for as long as it is kept, so that two changes held in one place each
// name their own.
function noteOf(change: object): string {
  const id = notes.get(change) ?? `wait-check-${String(++noted)}`;
  notes.set(change, id);
  return id;
}

/**
 * Renders a change not confirmed, said by `text`, with its **Tjek igen**. While offline, the button
 * is described by the note `note`, or by a note of its own that it can be checked once the
 * connection is back.
 */
export function heldCheck(
  change: { readonly status: PendingStatus },
  text: string,
  ctx: ViewContext,
  online: boolean,
  check: (root: ShadowRoot) => void,
  note?: string,
): TemplateResult {
  const own = note === undefined && !online ? noteOf(change) : undefined;
  return html`<p class="kg-error">${icon("mdi:alert-circle")}<span>${text}</span></p>
    ${own === undefined ? nothing : html`<p class="window-note" id=${own}>${ctx.t("kgWaitCheck")}</p>`}
    ${heldButton(change, ctx, online, check, own ?? note ?? "")}`;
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
