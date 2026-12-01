/**
 * The window of an event or a lesson a page's address names by its id alone: it finds the child
 * itself, by the invited Aula lists for an event, or by the weeks shown for a lesson, and lets
 * the user choose where it is several children's.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { eventErrorText, fetchEventById } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { Child, EventById } from "../core/types.ts";
import { eventDetail, type DetailView } from "../model/details.ts";
import type { Address } from "./address.ts";
import type { CardState } from "./card.ts";
import { detailDialog } from "./details.ts";
import { icon, loading, minis } from "./primitives.ts";
import { head, modal } from "./window.ts";

/** A child's lesson or event the window may show. */
export interface Choice {
  /** The child it is for. */
  readonly child: Child;
  /** What the window shows of it, in a time zone. */
  readonly detail: (zone: string) => DetailView;
}

function note(text: string): TemplateResult {
  return html`<p class="window-note">
    ${icon("mdi:account-question-outline")}<span>${text}</span>
  </p>`;
}

// The children to choose among, each with its face and name, on a tap.
function chooser(
  children: readonly Child[],
  ctx: ViewContext,
  state: CardState,
  pick: (child: Child) => void,
  close: () => void,
): TemplateResult {
  return modal(
    html`${head(ctx.t("eventWhose"), [], [], ctx, close)}
      <ul class="news-list">
        ${children.map((child) => {
          const face = state.face(child);
          return html`<li>
            <button
              class="news-item"
              type="button"
              @click=${() => {
                pick(child);
              }}
            >
              ${minis([face], ctx)}
              <span class="news-main"><span class="news-title">${face.name}</span></span>
              ${icon("mdi:chevron-right", "chevron-end")}
            </button>
          </li>`;
        })}
      </ul>`,
    close,
  );
}

/**
 * Opens the window of a lesson or an event found for several children, or one: it shows the one,
 * and lets the user choose among several, saying whom the one chosen is for.
 */
export function openChoices(
  state: CardState,
  key: string,
  address: Address,
  choices: readonly Choice[],
): void {
  const open: { chosen: Choice | undefined } = {
    chosen: choices.length === 1 ? choices[0] : undefined,
  };
  state.openModal(
    key,
    (ctx, close) => {
      const { chosen } = open;
      if (chosen === undefined) {
        return chooser(
          choices.map((choice) => choice.child),
          ctx,
          state,
          (child) => {
            open.chosen = choices.find((choice) => choice.child === child);
            state.requestUpdate();
          },
          close,
        );
      }
      return detailDialog(
        chosen.detail(ctx.zone),
        ctx,
        close,
        choices.length > 1
          ? note(ctx.t("eventFor", { name: state.face(chosen.child).name }))
          : nothing,
      );
    },
    address,
  );
}

/**
 * Opens the window of an event by its id alone, read through the entry `entryId`: for the one of
 * `children` Aula lists among the invited, with the time booked for it; for the one the user
 * chooses where several are; and saying so where none is.
 */
export function openEventById(
  state: CardState,
  entryId: string,
  id: number,
  children: readonly Child[],
  key: string,
  address: Address,
): void {
  const open: { found: EventById | undefined; error: unknown; chosen: Child | undefined } = {
    found: undefined,
    error: undefined,
    chosen: undefined,
  };
  fetchEventById(state.callWS, entryId, id).then(
    (found) => {
      open.found = found;
      state.requestUpdate();
    },
    (error: unknown) => {
      open.error = error;
      state.requestUpdate();
    },
  );
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      const { found } = open;
      if (found === undefined) {
        return modal(
          html`${head(t("aboutEvent"), [], [], ctx, close)}${
            open.error === undefined
              ? loading(t)
              : html`<p class="window-note">${eventErrorText(open.error, t)}</p>`
          }`,
          close,
        );
      }
      const invited = children.filter((child) =>
        found.invited.some((item) => item.id === child.child_id),
      );
      if (invited.length > 1 && open.chosen === undefined) {
        return chooser(
          invited,
          ctx,
          state,
          (child) => {
            open.chosen = child;
            state.requestUpdate();
          },
          close,
        );
      }
      const child = open.chosen ?? invited[0];
      const booked = found.invited.find((item) => item.id === child?.child_id)?.booked ?? null;
      const view = eventDetail(
        found.event,
        { details: { ...found.details, booked }, loading: false, error: undefined },
        ctx.zone,
      );
      return detailDialog(
        view,
        ctx,
        close,
        child === undefined
          ? note(t("eventNoneInvited"))
          : invited.length > 1
            ? note(t("eventFor", { name: state.face(child).name }))
            : nothing,
      );
    },
    address,
  );
}
