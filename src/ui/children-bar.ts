/**
 * The children's bar: each child's face, which hides the child on every Aula card of the page or
 * shows it again, the guardian the cards show for where there are more than one, and the switch
 * between the overview's looks.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { selectChildren } from "../core/children.ts";
import type { ViewContext } from "../core/context.ts";
import type { TextKey } from "../core/i18n.ts";
import {
  LOOKS,
  selection,
  setLook,
  setViewer,
  toggleChild,
  viewing,
  type Look,
} from "../core/selection.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { Child } from "../core/types.ts";
import type { CardState } from "./card.ts";
import { faceImage, icon } from "./primitives.ts";

/** The look's name and icon. */
export const LOOK_NAMES: Readonly<Record<Look, readonly [TextKey, string]>> = {
  rows: ["lookRows", "mdi:view-agenda-outline"],
  columns: ["lookColumns", "mdi:view-column-outline"],
  board: ["lookBoard", "mdi:view-grid-outline"],
};

/** What the children's bar shows. */
export interface ChildrenBarView {
  /** The children, in their order. */
  readonly children: readonly Child[];
  /** The configured ids no child has. */
  readonly missing: readonly number[];
  /** The guardians the children are read through, each once, as one of their entries. */
  readonly guardians: readonly Child[];
  /** The card's height in units of 50 pixels, roughly. */
  readonly size: number;
}

/** Builds the children's bar: every child of those configured, hidden or not. */
export function childrenBarView(snapshot: StoreSnapshot, ids: readonly number[]): ChildrenBarView {
  const list = snapshot.children.list ?? [];
  const { shown, missing } = selectChildren(list, ids);
  const guardians = new Map<string, Child>();
  for (const entry of list)
    if (!guardians.has(entry.entry_id)) guardians.set(entry.entry_id, entry);
  return { children: shown, missing, guardians: [...guardians.values()], size: 2 };
}

// Every guardian together, or one: what their logins read, and the guardian sent as.
function guardianSwitch(
  guardians: readonly Child[],
  ctx: ViewContext,
  state: CardState,
): TemplateResult {
  const viewer = viewing();
  const shown = guardians.some((entry) => entry.entry_id === viewer) ? viewer : undefined;
  return html`<div class="guardians" role="group" aria-label=${ctx.t("viewerGroup")}>
    <button
      class="look guardian"
      type="button"
      aria-pressed=${shown === undefined ? "true" : "false"}
      @click=${() => {
        setViewer("");
      }}
    >
      ${icon("mdi:account-multiple-outline")}<span class="look-name">${ctx.t("viewerAll")}</span>
    </button>
    ${guardians.map((entry) => {
      const face = state.guardianFace(entry);
      return html`<button
        class="look guardian"
        type="button"
        aria-pressed=${entry.entry_id === shown ? "true" : "false"}
        @click=${() => {
          setViewer(entry.entry_id);
        }}
      >
        ${faceImage(face, "mini")}<span class="look-name">${face.name}</span>
      </button>`;
    })}
  </div>`;
}

/** Renders the children's bar; `looks` adds the switch between the overview's looks. */
export function renderChildrenBar(
  view: ChildrenBarView,
  ctx: ViewContext,
  state: CardState,
  looks: boolean,
): TemplateResult {
  const { t } = ctx;
  const { hidden, look } = selection();
  const all = view.children.map((child) => child.child_id);
  return html`<section class="kids-bar" aria-label=${t("childrenBar")}>
    <div class="kid-faces">
      ${view.children.map((child) => {
        const shown = !hidden.includes(child.child_id);
        const face = state.face(child);
        return html`<button
          class="kid-face"
          type="button"
          aria-pressed=${shown ? "true" : "false"}
          @click=${() => {
            toggleChild(child.child_id, all);
          }}
        >
          <span class="kid-pic"
            >${faceImage(face)}${shown ? html`<span class="kid-tick">${icon("mdi:check")}</span>` : nothing}</span
          >
          <span class="kid-label">${face.name}</span>
        </button>`;
      })}
    </div>
    ${view.guardians.length > 1 ? guardianSwitch(view.guardians, ctx, state) : nothing}
    ${
      looks
        ? html`<div class="looks" role="group" aria-label=${t("look")}>
            ${LOOKS.map((item) => {
              const [name, mark] = LOOK_NAMES[item];
              return html`<button
                class="look"
                type="button"
                aria-pressed=${item === look ? "true" : "false"}
                @click=${() => {
                  setLook(item);
                }}
              >
                ${icon(mark)}<span class="look-name">${t(name)}</span>
              </button>`;
            })}
          </div>`
        : nothing
    }
  </section>`;
}
