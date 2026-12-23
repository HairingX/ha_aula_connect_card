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
import type { NotificationKinds } from "../core/limits.ts";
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
  clearedKinds,
  type Area,
} from "../model/notifications.ts";
import type { CardState } from "./card.ts";
import { itemContent, kindClass, kindOf, kindTile, writer } from "./kinds.ts";
import type { Load } from "./loads.ts";
import {
  agoText,
  apiError,
  aula,
  icon,
  listOf,
  loading,
  refreshButton,
  type Refresh,
} from "./primitives.ts";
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
  /** What clearing each kind's notifications does, as Aula Connect tells it. */
  readonly kinds: NotificationKinds;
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
  const clearable = counts.some(({ area }) => input.kinds[area.kind].clearable);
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
              ${kindTile(kindOf(area.kind), ICONS[area.kind])}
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

/** Returns what an item is: its title as Aula tells it, or what its kind's items are called. */
export function titleOf(item: NotificationItem, area: Area, ctx: ViewContext): string {
  return (
    item.title ??
    item.event?.event.title ??
    item.request?.title ??
    item.thread?.subject ??
    ctx.t(area.item)
  );
}

/** Returns when Aula last told of an item, or how many of an album's pictures are unseen. */
export function subOf(item: NotificationItem, area: Area, ctx: ViewContext): string {
  if (area.kind === "pictures") {
    return ctx.t("attnPictures", { n: item.unseen });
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
  const look = kindOf(area.kind);
  const content = itemContent({
    kind: look,
    lead:
      area.kind === "messages" && item.thread
        ? writer(item.thread.from)
        : kindTile(look, ICONS[area.kind]),
    title: aula(titleOf(item, area, ctx), ctx),
    by: sub ? html`<span class="news-by">${sub}</span>` : nothing,
    end: path === undefined ? nothing : icon("mdi:chevron-right", "chevron-end"),
  });
  const cls = `news-item notif-item is-unread ${kindClass(look)}`;
  return html`<li>
    ${
      path === undefined
        ? html`<div class="${cls} is-plain">${content}</div>`
        : html`<button
            class=${cls}
            type="button"
            @click=${() => {
              state.navigate(path);
            }}
          >
            ${content}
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
    <h3 class="block-head notif-head">
      ${kindTile(kindOf(area.kind), ICONS[area.kind])}<span>${t(area.name)}</span>
    </h3>
    ${items?.error !== undefined && !items.data ? apiError(items.error, t) : nothing}
    ${items?.loading !== false && !items?.data ? loading(t) : nothing}
    ${items?.data && listed.length === 0 ? html`<p class="empty">${t("notificationsNone")}</p>` : nothing}
    <ul class="news-list">
      ${listed.map((item) => itemRow(item, area, input, state, ctx))}
    </ul>
    ${
      input.clears && input.kinds[area.kind].clearable
        ? html`<div class="notif-clear">
            <button
              class="text-button"
              type="button"
              data-detail=${`clear|${area.kind}`}
              @click=${() => {
                input.clear(area.kind);
              }}
            >
              ${t("clearArea", { area: t(area.name) })}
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
  readonly kinds: readonly UnreadKind[];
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

// The kinds clearing names: of those it clears, the one chosen and every other with something
// unread.
function namedKinds(
  kinds: NotificationKinds,
  kind: UnreadKind | undefined,
  unread: Unread,
  messages: number,
): UnreadKind[] {
  return clearedKinds(kinds, kind).filter(
    (each) => each === kind || (each === "messages" ? messages : unread.counts[each]) > 0,
  );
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
  kinds: NotificationKinds,
  kind: UnreadKind | undefined,
  unread: () => Unread | undefined,
  messages: number | undefined,
  changed: () => void,
): void {
  const open: ClearWindow = {
    step: { busy: false, error: undefined, done: false },
    sent: undefined,
    messages: clearedKinds(kinds, kind).includes("messages") ? messages : 0,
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
          ? {
              kinds: namedKinds(kinds, kind, now, known),
              count: clearedCount(now, kinds, kind, known),
            }
          : undefined;
    const names = listOf(
      (shown?.kinds ?? []).map((each) => t(areaOf(each).name)),
      ctx,
    );
    const listed = state.waiting.concerning({
      commands: ["notification/clear"],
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
              ${icon("mdi:alert-outline")}<span>${t("clearAfter")}</span>
            </p>`
      }
      ${
        shown === undefined
          ? open.messagesError === undefined
            ? loading(t)
            : apiError(open.messagesError, t)
          : cleared
            ? nothing
            : html`<ul class="notif-facts">
                ${
                  shown.kinds.length > 0
                    ? html`<li>${t("clearWhat", { areas: names })}</li>
                        <li>${t("clearKeeps")}</li>`
                    : nothing
                }
                ${shown.kinds.includes("messages") ? html`<li>${t("clearThreads")}</li>` : nothing}
              </ul>`
      }
      ${stepFailure(state, step, ctx)}
      ${cleared ? nothing : html`${listedNotes(state, listed, ctx, step)}${windowWait(state, t, step)}`}
      ${
        cleared
          ? html`<p class="done-line done-action">
                ${icon("mdi:check-circle-outline")}<span>${t("clearDone", { areas: names })}</span>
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
                          ? t("clearAll")
                          : t("clearArea", { area: names })
                    }</span
                  >
                </button>
              </div>`
      }`,
      close,
    );
  });
}
