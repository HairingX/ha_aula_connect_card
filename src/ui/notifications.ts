/**
 * The overview of what is unread: Aula's areas, each with how many of its items are unread; an
 * area's items, each opening its window on its own page; and clearing Aula's notifications of an
 * area's part of Aula, or of every part, in a window that says what it does.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { clearNotifications, fetchNotificationItems } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { dayOf, formatTime, instant } from "../core/dates.ts";
import type {
  Child,
  Cleared,
  NotificationItem,
  NotificationItems,
  Unread,
  UnreadKind,
} from "../core/types.ts";
import { ABSENCE_ICON, GALLERY_ICON, MESSAGES_ICON, NEWS_ICON } from "../config/family.ts";
import {
  areaCounts,
  areaOf,
  clearedCount,
  clearsMessages,
  PARTS,
  type Area,
  type AulaPart,
} from "../model/notifications.ts";
import type { CardState } from "./card.ts";
import type { Load } from "./loads.ts";
import {
  agoText,
  apiError,
  aula,
  icon,
  label,
  listOf,
  loading,
  refreshButton,
  type Refresh,
} from "./primitives.ts";
import { concerning } from "./waiting.ts";
import {
  held,
  follow,
  listedNotes,
  run,
  stepAfterError,
  stepFailure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  type Step,
} from "./outcome.ts";
import { head, modal } from "./window.ts";

const ICONS: Readonly<Record<UnreadKind, string>> = {
  calendar: "mdi:calendar-outline",
  schedule: "mdi:timetable",
  presence: ABSENCE_ICON,
  messages: MESSAGES_ICON,
  posts: NEWS_ICON,
  pictures: GALLERY_ICON,
  documents: "mdi:file-document-outline",
  administration: "mdi:office-building-outline",
  file_scanning: "mdi:file-search-outline",
};

/** What the overview of what is unread shows, and what changes it. */
export interface NotificationsInput {
  /** What is unread, as the login's subscription sends it. */
  readonly unread: Load<Unread>;
  /** The area shown; undefined for every area. */
  readonly area: Area | undefined;
  /** The area's items, as far as they have come. */
  readonly items: Load<NotificationItems> | undefined;
  /** Where an item's window is, relative to the dashboard; undefined where it has none. */
  readonly pathOf: (item: NotificationItem, kind: UnreadKind) => string | undefined;
  /** Whether the login lets the user clear Aula's notifications. */
  readonly clears: boolean;
  /** Shows an area, or with undefined every area. */
  readonly choose: (area: Area | undefined) => void;
  /** Opens the window that clears an area's part of Aula, or with undefined every part. */
  readonly clear: (kind: UnreadKind | undefined) => void;
  /** Reads what is unread again on a tap. */
  readonly refresh: Refresh;
}

function areas(input: NotificationsInput, unread: Unread, ctx: ViewContext): TemplateResult {
  const { t } = ctx;
  const counts = areaCounts(unread);
  if (counts.length === 0) return html`<p class="empty">${t("notificationsNone")}</p>`;
  const clearable = counts.some(({ area }) => area.part !== undefined);
  return html`<ul class="news-list">
      ${counts.map(
        ({ area, count }) =>
          html`<li>
            <button
              class="news-item notif-area"
              type="button"
              @click=${() => {
                input.choose(area);
              }}
            >
              ${icon(ICONS[area.kind], "notif-icon")}
              <span class="news-main"><span class="news-title">${t(area.name)}</span></span>
              <span class="attn-count">${count}</span>
              ${icon("mdi:chevron-right", "chevron-end")}
            </button>
          </li>`,
      )}
    </ul>
    ${
      input.clears && clearable
        ? html`<div class="notif-clear">
            <button
              class="text-button"
              type="button"
              data-detail="clear|all"
              @click=${() => {
                input.clear(undefined);
              }}
            >
              ${t("clearAll")}
            </button>
          </div>`
        : nothing
    }`;
}

// What an item is: its title as Aula tells it, or what its kind's items are called.
function titleOf(item: NotificationItem, area: Area, ctx: ViewContext): string {
  return (
    item.title ??
    item.event?.event.title ??
    item.request?.title ??
    item.thread?.subject ??
    ctx.t(area.item)
  );
}

// When Aula last told of it, or how many of an album's pictures are unseen.
function subOf(item: NotificationItem, area: Area, ctx: ViewContext): string {
  if (area.kind === "pictures") {
    return ctx.t("attnPictures", { n: Math.max(item.unseen, item.media_ids.length, 1) });
  }
  const at = item.time === null ? undefined : instant(item.time);
  return at
    ? `${agoText(dayOf(at, ctx.zone), ctx)} ${formatTime(at, ctx.language, ctx.zone, ctx.amPm)}`
    : "";
}

function itemRow(
  item: NotificationItem,
  area: Area,
  input: NotificationsInput,
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const path = input.pathOf(item, area.kind);
  const sub = subOf(item, area, ctx);
  const content = html`<span class="news-main">
    <span class="news-title">${aula(titleOf(item, area, ctx), ctx)}</span>
    ${sub ? html`<span class="news-by">${sub}</span>` : nothing}
  </span>`;
  return html`<li>
    ${
      path === undefined
        ? html`<div class="news-item notif-item is-plain">${content}</div>`
        : html`<button
            class="news-item notif-item"
            type="button"
            @click=${() => {
              state.navigate(path);
            }}
          >
            ${content}${icon("mdi:chevron-right", "chevron-end")}
          </button>`
    }
  </li>`;
}

function areaItems(
  area: Area,
  input: NotificationsInput,
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const { items } = input;
  const listed = items?.data?.items ?? [];
  return html`<div class="notif-back">
      <button
        class="text-button"
        type="button"
        @click=${() => {
          input.choose(undefined);
        }}
      >
        ${icon("mdi:chevron-left")}<span>${t("notificationsAll")}</span>
      </button>
    </div>
    <h3 class="block-head notif-head">${icon(ICONS[area.kind])}<span>${t(area.name)}</span></h3>
    ${items?.error !== undefined && !items.data ? apiError(items.error, t) : nothing}
    ${items?.loading !== false && !items?.data ? loading(t) : nothing}
    ${items?.data && listed.length === 0 ? html`<p class="empty">${t("notificationsNone")}</p>` : nothing}
    <ul class="news-list">
      ${listed.map((item) => itemRow(item, area, input, state, ctx))}
    </ul>
    ${
      input.clears && area.part !== undefined
        ? html`<div class="notif-clear">
            <button
              class="text-button"
              type="button"
              data-detail=${`clear|${area.kind}`}
              @click=${() => {
                input.clear(area.kind);
              }}
            >
              ${t("clearArea", { area: t(PARTS[area.part]) })}
            </button>
          </div>`
        : nothing
    }`;
}

/**
 * Renders the overview of what is unread: every area with something unread and how many, or one
 * area's items; clearing stands quietly at the foot, where the login allows it.
 */
export function renderNotifications(
  input: NotificationsInput,
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const { unread, area } = input;
  return html`<section class="notif" aria-label=${t("navNotifications")}>
    ${refreshButton(input.refresh, t)}
    ${unread.error !== undefined && !unread.data ? apiError(unread.error, t) : nothing}
    ${unread.loading && !unread.data ? loading(t) : nothing}
    ${
      unread.data
        ? area === undefined
          ? areas(input, unread.data, ctx)
          : areaItems(area, input, state, ctx)
        : nothing
    }
  </section>`;
}

/** What a clearing clears: the parts of Aula, and how many unread notifications. */
interface Clearing {
  readonly parts: readonly AulaPart[];
  readonly count: number;
}

/** What the clearing window holds while it is open. */
interface ClearWindow {
  /** Clearing, once. */
  readonly step: Step;
  /** What the clearing was sent for; undefined until it is. */
  sent: Clearing | undefined;
  /** How many notifications of messages are unread, once known; undefined until then. */
  messages: number | undefined;
  /** Why that could not be had, where it could not: clearing is not offered without it. */
  messagesError: unknown;
  /** What clearing did. */
  cleared: Cleared | undefined;
}

// The parts of Aula clearing touches: the kind's, or every part with something unread.
function partsOf(kind: UnreadKind | undefined, unread: Unread, messages: number): AulaPart[] {
  if (kind !== undefined) {
    return [areaOf(kind).part].filter((part): part is AulaPart => part !== undefined);
  }
  const parts = new Set<AulaPart>();
  for (const [each, items] of Object.entries(unread) as [UnreadKind, readonly unknown[]][]) {
    const { part } = areaOf(each);
    const some = each === "messages" ? messages > 0 : items.length > 0;
    if (part !== undefined && some) parts.add(part);
  }
  return [...parts];
}

/**
 * Opens the window that clears Aula's notifications of a kind's part of Aula, or of every part
 * with `kind` undefined, through a login: it says what clearing does, how many, and that what was
 * unread cannot be seen afterwards, and its one button, named by what it does, sends it once.
 * `messages` is how many notifications of messages are unread, where known; `changed` is called
 * once they are cleared.
 */
export function openClear(
  state: CardState,
  entry: Child,
  kind: UnreadKind | undefined,
  unread: () => Unread | undefined,
  messages: number | undefined,
  changed: () => void,
): void {
  const open: ClearWindow = {
    step: { busy: false, error: undefined, done: false },
    sent: undefined,
    messages: clearsMessages(kind) ? messages : 0,
    messagesError: undefined,
    cleared: undefined,
  };
  if (open.messages === undefined) {
    fetchNotificationItems(state.callWS, entry.entry_id, "messages").then(
      (answer) => {
        open.messages = answer.notifications;
        state.requestUpdate();
      },
      (error: unknown) => {
        open.messagesError = error;
        state.requestUpdate();
      },
    );
  }
  state.openModal(`clear|${kind ?? "all"}`, (ctx, close) => {
    const { t } = ctx;
    const now = unread();
    const known = open.messages;
    follow(state, open.step);
    const { step, cleared } = open;
    // Once sent, the window speaks of what it sent, not of what is unread since.
    const shown: Clearing | undefined =
      held(step) || cleared
        ? open.sent
        : now && known !== undefined
          ? { parts: partsOf(kind, now, known), count: clearedCount(now, kind, known) }
          : undefined;
    const names = listOf(
      (shown?.parts ?? []).map((part) => t(PARTS[part])),
      ctx,
    );
    const listed = concerning(state.waiting.list(), {
      commands: ["notifications/clear"],
      entryId: entry.entry_id,
      about: (about) => kind === undefined || !about.kind || about.kind === kind,
    });
    const go = whileOnline(state, WINDOW_WAIT);
    return modal(
      html`${head(t("clearTitle"), [], [], ctx, close)}
      ${
        cleared
          ? nothing
          : html`<p class="window-note notif-warning">
              ${icon("mdi:alert-outline")}<span>${t("clearWarning")}</span>
            </p>`
      }
      ${
        shown === undefined
          ? open.messagesError === undefined
            ? loading(t)
            : apiError(open.messagesError, t)
          : html`<ul class="notif-facts">
              ${
                shown.parts.length > 0
                  ? html`<li>${t("clearAreas", { areas: names })}</li>`
                  : nothing
              }
              ${
                cleared
                  ? nothing
                  : html`<li>${label(t("clearCount", { n: shown.count }))}</li>
                      <li>${t("clearAfter")}</li>
                      ${
                        shown.parts.includes("messages")
                          ? html`<li>${t("clearThreads")}</li>`
                          : nothing
                      }`
              }
            </ul>`
      }
      ${stepFailure(state, step, ctx)}
      ${cleared ? nothing : html`${listedNotes(state, listed, ctx, step)}${windowWait(state, t, step)}`}
      ${
        cleared
          ? html`<p class="done-line done-action">
                ${icon("mdi:check-circle-outline")}<span
                  >${t("clearDone", { n: cleared.cleared })}</span
                >
              </p>
              ${stepAfterError(step, t("afterCleared"), t)}
              ${
                cleared.threads_unread
                  ? html`<p class="window-note">
                      ${t("clearThreadsLeft", { n: cleared.threads_unread })}
                    </p>`
                  : nothing
              }`
          : shown === undefined
            ? nothing
            : html`<div class="window-actions">
                <button
                  class="filled-button"
                  type="button"
                  ?disabled=${held(step) || shown.count === 0}
                  aria-disabled=${go.disabled}
                  aria-describedby=${go.describedBy}
                  @click=${go.click(() => {
                    open.sent = shown;
                    run(
                      state,
                      step,
                      async (callWS) => {
                        open.cleared = await clearNotifications(callWS, entry.entry_id, kind);
                        return open.cleared;
                      },
                      changed,
                      {
                        // Found cleared after all, what was unread when asked went.
                        found: () => {
                          open.cleared = { cleared: shown.count, threads_unread: null };
                          changed();
                          return true;
                        },
                      },
                    );
                  })}
                >
                  ${icon("mdi:notification-clear-all")}<span
                    >${
                      step.busy
                        ? t("sending")
                        : kind === undefined
                          ? t("clearSendAll", { n: shown.count })
                          : t("clearSendArea", { n: shown.count, area: names })
                    }</span
                  >
                </button>
              </div>`
      }`,
      close,
    );
  });
}
