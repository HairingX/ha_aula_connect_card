/**
 * The window of an event or a lesson named by its id alone, as a page's address or the overview
 * names it: it finds the child itself, by the invited Aula lists for an event, or by the weeks
 * shown for a lesson, and lets the user choose where it is several children's.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { eventErrorText, fetchEventById } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { CalendarEvent, Child, Day, EventById } from "../core/types.ts";
import { eventDetail, type DetailView } from "../model/details.ts";
import type { Address } from "./address.ts";
import type { CardState } from "./card.ts";
import { detailDialog } from "./details.ts";
import { eventActing, eventActions, eventRead, shownDetails } from "./invitation.ts";
import { icon, loading, minis } from "./primitives.ts";
import { head, modal } from "./window.ts";

/** How an event's window is opened. */
export interface EventWindowOptions {
  /** The address the page names the window by. */
  readonly address?: Address | undefined;
  /** Called once a change made in the window is done. */
  readonly changed?: () => void;
  /** The occurrence of a repeating event, where it is known. */
  readonly occurrence?: Day | null | undefined;
  /** The child whose page it is opened from, for whom it acts; none where it is named by its id. */
  readonly child?: Child;
  /** The event as the page shows it, shown while it is read. */
  readonly known?: CalendarEvent;
}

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
 * Opens the window of an event by its id, read through `entry`: for `child` where it is opened from
 * that child's page, else for the one of `children` Aula lists among the invited, or the one the
 * user chooses where several are, saying whom it is for where Aula lists several; for a meeting,
 * saying so where Aula lists none. A meeting's times are read for the child, where the entry allows
 * booking them, and a repeating event for `occurrence` where it is known, then for the occurrence
 * first read; `changed` is called once a change made in the window is done.
 */
export function openEvent(
  state: CardState,
  entry: Child,
  id: number,
  children: readonly Child[],
  key: string,
  { address, changed, occurrence, child: from, known }: EventWindowOptions = {},
): void {
  const open: {
    found: EventById | undefined;
    error: unknown;
    chosen: Child | undefined;
    reading: boolean;
    asked: number | undefined;
    readFor: number | undefined;
  } = {
    found: undefined,
    error: undefined,
    chosen: from,
    reading: false,
    asked: undefined,
    readFor: undefined,
  };
  const acting = eventActing();
  const read = (childId?: number): void => {
    Object.assign(open, { reading: true, asked: childId });
    const asked = open.found?.details.series?.occurrence ?? occurrence;
    fetchEventById(state.callWS, entry.entry_id, id, childId, asked, known).then(
      (found) => {
        Object.assign(open, { found, error: undefined, reading: false, readFor: childId });
        eventRead(acting);
        state.requestUpdate();
      },
      (error: unknown) => {
        Object.assign(open, { error, reading: false });
        state.requestUpdate();
      },
    );
  };
  read(from?.child_id);
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      const { found } = open;
      if (found === undefined && known !== undefined) {
        return detailDialog(
          eventDetail(
            known,
            { details: undefined, loading: open.reading, error: open.error },
            ctx.zone,
          ),
          ctx,
          close,
          nothing,
        );
      }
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
        found.invited.some((item) => item.child_id === child.child_id),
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
      if (
        child !== undefined &&
        found.details.meeting !== null &&
        entry.allowed.includes("event_answers") &&
        open.asked !== child.child_id &&
        !open.reading
      ) {
        read(child.child_id);
      }
      // The time booked is the one Aula tells where read for the child, else the one it lists.
      const booked =
        open.readFor !== undefined && open.readFor === child?.child_id
          ? found.details.booked
          : (found.invited.find((item) => item.child_id === child?.child_id)?.booked ?? null);
      const view = eventDetail(
        found.event,
        {
          details: shownDetails(acting, { ...found.details, booked }),
          loading: open.reading,
          error: open.error,
        },
        ctx.zone,
      );
      // A meeting's times are booked for a child, while an invitation is the guardian's to answer.
      const unlisted = found.details.meeting === null ? nothing : note(t("eventNoneInvited"));
      return detailDialog(
        view,
        ctx,
        close,
        child === undefined
          ? unlisted
          : invited.length > 1
            ? note(t("eventFor", { name: state.face(child).name }))
            : nothing,
        eventActions(
          {
            entry,
            child: open.readFor === child?.child_id ? child : undefined,
            id,
            details: found.details,
          },
          acting,
          state,
          ctx,
          () => {
            read(open.asked);
            changed?.();
          },
        ),
      );
    },
    address,
  );
}
