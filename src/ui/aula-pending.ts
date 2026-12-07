/**
 * The list of the changes sent to Aula outside Komme/gå that it cannot be seen whether were done:
 * each in its own words, opening its window filled with it, with **Tjek igen**, which reads it back,
 * settles it, sending nothing, and says what it found. Only the changes the user may make now are
 * listed, and a message's text only to a user who may read the messages.
 *
 * @packageDocumentation
 */

import { html, nothing } from "lit/html.js";

import type { Paths } from "../config/family.ts";
import type { ViewContext } from "../core/context.ts";
import type { Change as Right, Child } from "../core/types.ts";
import { formatAddress, WINDOW_PARAM } from "./address.ts";
import type { CardState } from "./card.ts";
import type { AulaAction, AulaChange, Pending } from "./ledger.ts";
import { checkEntry, foundText, partlyText, waitNote, whileOnline } from "./outcome.ts";
import { icon } from "./primitives.ts";

/** The right each change in Aula outside Komme/gå takes. */
export const RIGHT: Readonly<Record<AulaAction, Right>> = {
  "sick/report": "sick_reports",
  "sick/undo": "sick_reports",
  "message/reply": "messages",
  "vacation/add": "vacations",
  "vacation/delete": "vacations",
  "vacation_request/answer": "vacation_requests",
  "event/answer": "event_answers",
  "meeting/book": "event_answers",
  "meeting/move": "event_answers",
  "meeting/decline": "event_answers",
  "thread/reply": "messages",
  "thread/read": "read_messages",
  "thread/unread": "read_messages",
  "post/seen": "news_seen",
  "album/seen": "gallery_seen",
  "notifications/clear": "clear_notifications",
};

// The page, and its window, a change is shown in; undefined where the dashboard has no such page.
function addressOf(entry: Pending<AulaChange>, paths: Paths): string | undefined {
  const path = paths[entry.opens.page];
  if (path === null) return undefined;
  const { address, query } = entry.opens;
  if (address) return `${path}?${WINDOW_PARAM}=${formatAddress(address)}`;
  return query === undefined ? path : `${path}?${query}`;
}

// The entries a change is made through, as the user is listed them: its own login's, and for a
// change of the child's in Aula, every login of the children it is for.
function through(entry: AulaChange, children: readonly Child[]): Child[] {
  const ids = Array.isArray(entry.message.child_ids)
    ? (entry.message.child_ids as unknown[])
    : [entry.childId];
  return children.filter(
    (child) => child.entry_id === entry.entryId || ids.includes(child.child_id),
  );
}

/**
 * Renders the changes in Aula not settled that `children`'s logins let the user make, nothing
 * where there is none, and for a while what reading one back found: a tap on one opens its window
 * on its page, filled with it, and **Tjek igen** reads it back.
 */
export function aulaPending(
  state: CardState,
  ctx: ViewContext,
  paths: Paths,
  children: readonly Child[],
): unknown {
  const { t } = ctx;
  const mayMake = (entry: AulaChange): boolean =>
    through(entry, children).some((child) => child.allowed.includes(RIGHT[entry.action]));
  const quote = (entry: AulaChange): boolean =>
    through(entry, children).some((child) => child.reads.includes("messages"));
  const entries = state.changes.unsettled().filter(mayMake);
  const said = state.changes.said().filter((found) => mayMake(found.entry));
  // What was found done or not done is said in place of the change it settled.
  const settled = said.filter(
    (found) =>
      found.result !== "unknown" && !entries.some((entry) => entry.same === found.entry.same),
  );
  if (entries.length === 0 && settled.length === 0) return nothing;
  const go = whileOnline(state);
  const row = (entry: Pending<AulaChange>, sub: string, actions: unknown): unknown => {
    const where = addressOf(entry, paths);
    const text = html`<span class="family-text">
      <span class="family-title">${entry.words(ctx, quote(entry))}</span>
      <span class="family-sub">${sub}</span>
    </span>`;
    const { address } = entry.opens;
    return html`<li class="family-row">
      ${
        where === undefined || entry.status === "sending"
          ? text
          : html`<button
              class="family-open"
              type="button"
              @click=${() => {
                // Its window takes it only on the page it was asked for, while it is not settled.
                if (address)
                  state.changes.ask(
                    entry,
                    () =>
                      new URLSearchParams(location.search).get(WINDOW_PARAM) ===
                      formatAddress(address),
                  );
                state.navigate(where);
              }}
            >
              ${text}
            </button>`
      }${actions}
    </li>`;
  };
  return html`<section class="family-card aula-pending" aria-label=${t("kgHeldTitle")}>
    <h2 class="block-head">${icon("mdi:progress-clock")}<span>${t("kgHeldTitle")}</span></h2>
    ${waitNote(state, t)}
    <ul class="family-rows">
      ${settled.map((found) => row(found.entry, foundText(found.result, t), nothing))}
      ${entries.map((entry) => {
        const checking = entry.status === "checking";
        const found = said.find((each) => each.entry.same === entry.same);
        const sub = checking
          ? t("checking")
          : entry.partly
            ? partlyText(entry.partly, ctx)
            : found
              ? foundText(found.result, t)
              : t("kgHeldNotSeen");
        return row(
          entry,
          sub,
          html`<button
            class="text-button aula-pending-check"
            type="button"
            ?disabled=${checking}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              void checkEntry(state, entry, ctx, quote(entry));
            })}
          >
            ${checking ? t("checking") : t("checkAgain")}
          </button>`,
        );
      })}
    </ul>
  </section>`;
}
