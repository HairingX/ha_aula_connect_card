/**
 * What waits for the family, "Waiting for you": the vacation requests awaiting an answer, the
 * invitations awaiting an answer and the meetings with a time to book, the unread threads, and
 * the unread posts and the albums with pictures unseen. Beside the overview on a wide card, and
 * as a row of counts on a narrow one.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import { formatShortDate } from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import type { NotificationItem, UnreadKind } from "../core/types.ts";
import { ABSENCE_ICON, GALLERY_ICON, MESSAGES_ICON, NEWS_ICON } from "../config/family.ts";
import type { RequestGroup } from "../model/absence.ts";
import { dayAt } from "../model/details.ts";
import type { WaitingEvent } from "../model/invitation.ts";
import type { MessagesView } from "../model/messages.ts";
import { areaOf } from "../model/notifications.ts";
import type { CardState } from "./card.ts";
import { openThread } from "./messages.ts";
import { subOf, titleOf } from "./notifications.ts";
import { agoText, aula, icon, listOf, loading } from "./primitives.ts";
import { openRequestGroup, requestLine, requestTitle } from "./vacation-requests.ts";
import { head, modal } from "./window.ts";

/** What the overview knows of what waits for the family. */
export interface AttentionView {
  /** The vacation requests awaiting an answer. */
  readonly requests: readonly RequestGroup[];
  /** The invitations awaiting an answer and the meetings with a time to book. */
  readonly invitations: readonly WaitingRow[];
  /** The threads; undefined where no login allows reading them. */
  readonly messages: MessagesView | undefined;
  /** The ids of the threads unread. */
  readonly unreadThreads: ReadonlySet<number>;
  /** How many messages are unread. */
  readonly unreadMessages: number;
  /** The posts unread. */
  readonly news: UnreadList;
  /** The albums with pictures unseen. */
  readonly gallery: UnreadList;
  /** The pages each kind goes on to, null for none. */
  readonly paths: Readonly<Record<AttentionKind, string | null>>;
  /** Whether something that could wait is on its way for the first time. */
  readonly coming: boolean;
  /** Called once a request is answered, so that the requests are read again. */
  readonly changed: (kind: "requests") => void;
}

/** An invitation or a meeting that waits, and what opens its window. */
export interface WaitingRow {
  /** The invitation or the meeting. */
  readonly item: WaitingEvent;
  /** Opens its window; `key` is the opening button's `data-detail`. */
  readonly open: (key: string) => void;
}

/** What is unread of a kind whose items open on their own page. */
export interface UnreadList {
  /** How many are unread. */
  readonly count: number;
  /** Those with a window, each with the path that opens it; none until they have come. */
  readonly items: readonly { readonly item: NotificationItem; readonly path: string }[];
  /** Whether they are on their way for the first time. */
  readonly coming: boolean;
}

/** A kind of what waits. */
export type AttentionKind = "requests" | "invitations" | "messages" | "news" | "gallery";

/** The rows a kind shows before it sends to its page for the rest. */
export const ATTENTION_ROWS = 3;

interface Row {
  readonly key: string;
  readonly title: string;
  readonly sub: string;
  /** Whether it opens on another page. */
  readonly away?: boolean;
  readonly open: (key: string) => void;
}

interface Group {
  readonly kind: AttentionKind;
  readonly icon: string;
  readonly title: TextKey;
  /** The short word that names the kind on its count. */
  readonly word: TextKey;
  /** How many wait. */
  readonly count: number;
  /** What says how many wait, where none of them is listed. */
  readonly counted: TextKey;
  /** The rows of those that are listed; none where only the count is known. */
  readonly rows: readonly Row[];
  /** Whether the rows are on their way for the first time. */
  readonly coming?: boolean;
}

// An invitation says when it is to be answered by; a meeting, for whom a time is to be booked.
function invitationLine(item: WaitingEvent, ctx: ViewContext, state: CardState): string {
  const { t } = ctx;
  const by =
    item.deadline === null
      ? []
      : [`${t("answerByTitle")} ${formatShortDate(dayAt(item.deadline, ctx.zone), ctx.language)}`];
  if (item.kind === "answer") return by[0] ?? t("attnWaiting");
  const names = listOf(
    item.children.map((child) => state.face(child).name),
    ctx,
  );
  return [t("attnBook", { names }), ...by].join(" · ");
}

// A post or an album opens on its own page, whose window leads back here once it closes.
function unreadRows(
  { items }: UnreadList,
  kind: UnreadKind,
  ctx: ViewContext,
  state: CardState,
): Row[] {
  const area = areaOf(kind);
  return items.map(({ item, path }) => ({
    key: `unread|${path}`,
    title: titleOf(item, area, ctx),
    sub: subOf(item, area, ctx),
    away: true,
    open: () => {
      state.navigate(path);
    },
  }));
}

function groups(view: AttentionView, ctx: ViewContext, state: CardState): Group[] {
  const { messages } = view;
  const threads = messages
    ? messages.items.filter((item) => view.unreadThreads.has(item.thread.id))
    : [];
  const all: Group[] = [
    {
      kind: "requests",
      icon: ABSENCE_ICON,
      title: "vacationRequests",
      word: "attnRequestsWord",
      count: view.requests.length,
      counted: "attnRequests",
      rows: view.requests.map((group) => ({
        key: `request|${group.key}`,
        title: requestTitle(group, ctx),
        sub: requestLine(group, ctx),
        open: (key) => {
          openRequestGroup(state, group, key, () => {
            view.changed("requests");
          });
        },
      })),
    },
    {
      kind: "invitations",
      icon: "mdi:calendar-question",
      title: "attnInvitations",
      word: "attnInvitations",
      count: view.invitations.length,
      counted: "attnInvitationsCount",
      rows: view.invitations.map(({ item, open }) => ({
        key: `invite|${String(item.id)}`,
        title: item.event.event.title,
        sub: invitationLine(item, ctx, state),
        open,
      })),
    },
    {
      kind: "messages",
      icon: MESSAGES_ICON,
      title: "attnMessages",
      word: "navMessages",
      counted: "attnThreads",
      count: messages ? view.unreadMessages : 0,
      rows: messages
        ? threads.map((item) => ({
            key: `thread|${String(item.thread.id)}`,
            title: item.thread.subject,
            sub: [item.thread.from, agoText(item.day, ctx)].filter(Boolean).join(" · "),
            open: (key) => {
              openThread(item, messages, state, key, () => undefined);
            },
          }))
        : [],
    },
    {
      kind: "news",
      icon: NEWS_ICON,
      title: "attnNews",
      word: "navNews",
      count: view.news.count,
      counted: "attnPosts",
      rows: unreadRows(view.news, "posts", ctx, state),
      coming: view.news.coming,
    },
    {
      kind: "gallery",
      icon: GALLERY_ICON,
      title: "attnGallery",
      word: "navGallery",
      count: view.gallery.count,
      counted: "attnAlbums",
      rows: unreadRows(view.gallery, "pictures", ctx, state),
      coming: view.gallery.coming,
    },
  ];
  return all.filter((group) => group.count > 0);
}

// Rows on their way keep their place, so that nothing under them moves once they are there.
function comingRows(count: number): unknown {
  return Array.from(
    { length: Math.min(count, ATTENTION_ROWS) },
    () =>
      html`<li aria-hidden="true">
        <span class="attn-row"
          ><span class="attn-text"
            ><span class="attn-title">&nbsp;</span><span class="attn-sub">&nbsp;</span></span
          ></span
        >
      </li>`,
  );
}

// A kind only counted says how many, and goes to its page on a tap.
function counted(group: Group, view: AttentionView, ctx: ViewContext, state: CardState): unknown {
  const text = ctx.t(group.counted, { n: group.count });
  const path = view.paths[group.kind];
  return html`<li>
    ${
      path === null
        ? html`<span class="attn-row"
            ><span class="attn-text"><span class="attn-title">${text}</span></span></span
          >`
        : html`<button
            class="attn-row"
            type="button"
            @click=${() => {
              state.navigate(path);
            }}
          >
            <span class="attn-text"><span class="attn-title">${text}</span></span>
            ${icon("mdi:chevron-right", "chevron-end")}
          </button>`
    }
  </li>`;
}

// A request or an invitation awaits an answer, which is what must not be forgotten.
function rowOf(row: Row, ctx: ViewContext, opener?: string): TemplateResult {
  return html`<li>
    <button
      class="attn-row ${/^(request|invite)\|/.test(row.key) ? "is-none" : ""}"
      type="button"
      aria-haspopup=${row.away ? nothing : "dialog"}
      data-detail=${opener ?? row.key}
      @click=${() => {
        row.open(opener ?? row.key);
      }}
    >
      <span class="attn-text">
        <span class="attn-title">${aula(row.title, ctx)}</span>
        <span class="attn-sub">${aula(row.sub, ctx)}</span>
      </span>
      ${icon("mdi:chevron-right", "chevron-end")}
    </button>
  </li>`;
}

function more(
  group: Group,
  rest: number,
  view: AttentionView,
  ctx: ViewContext,
  state: CardState,
): unknown {
  const path = view.paths[group.kind];
  if (rest <= 0 || path === null) return nothing;
  return html`<button
    class="text-button attn-more"
    type="button"
    @click=${() => {
      state.navigate(path);
    }}
  >
    ${ctx.t("moreCount", { n: rest })}${icon("mdi:chevron-right")}
  </button>`;
}

/** Renders what waits, kind by kind, the first few of each; that nothing does where nothing does. */
export function renderAttention(
  view: AttentionView,
  ctx: ViewContext,
  state: CardState,
): TemplateResult {
  const shown = groups(view, ctx, state);
  const total = shown.reduce((sum, group) => sum + group.count, 0);
  const none = view.coming ? loading(ctx.t) : html`<p class="empty">${ctx.t("attnNone")}</p>`;
  return html`<section class="attn" aria-label=${ctx.t("attnTitle")}>
    <h3 class="block-head attn-head">
      ${icon(total > 0 ? "mdi:bell-alert-outline" : "mdi:bell-check-outline")}<span>${ctx.t("attnTitle")}</span>${total > 0 ? html`<span class="attn-count">${total}</span>` : nothing}
    </h3>
    ${
      total === 0
        ? none
        : shown.map(
            (group) =>
              html`<section class="attn-group" aria-label=${ctx.t(group.title)}>
                <h4 class="attn-group-head">
                  ${icon(group.icon)}<span>${ctx.t(group.title)}</span
                  ><span class="attn-count">${group.count}</span>
                </h4>
                <ul class="attn-list">
                  ${
                    group.coming
                      ? comingRows(group.count)
                      : group.rows.length === 0
                        ? counted(group, view, ctx, state)
                        : group.rows.slice(0, ATTENTION_ROWS).map((row) => rowOf(row, ctx))
                  }
                </ul>
                ${
                  group.rows.length === 0 && !group.coming
                    ? nothing
                    : more(
                        group,
                        group.count -
                          Math.min(group.coming ? group.count : group.rows.length, ATTENTION_ROWS),
                        view,
                        ctx,
                        state,
                      )
                }
              </section>`,
          )
    }
  </section>`;
}

/**
 * Renders what waits as a row of counts, one for each kind named by a word, that opens its list, or
 * the only one waiting; nothing where nothing waits.
 */
export function renderAttentionStrip(
  view: AttentionView,
  ctx: ViewContext,
  state: CardState,
): unknown {
  const shown = groups(view, ctx, state);
  if (shown.length === 0) return nothing;
  return html`<nav class="attn-strip" aria-label=${ctx.t("attnTitle")}>
    ${shown.map((group) => {
      const key = `attn|${group.kind}`;
      const title = ctx.t(group.title);
      const word = ctx.t(group.word);
      const only = group.count === 1 ? group.rows[0] : undefined;
      // The label starts with the word shown, so that it is said once, and the count says what of.
      return html`<button
        class="attn-chip"
        type="button"
        aria-haspopup=${group.rows.length === 0 || (only?.away ?? false) ? nothing : "dialog"}
        aria-label=${`${word}: ${ctx.t(group.counted, { n: group.count })}`}
        data-detail=${key}
        @click=${() => {
          const path = view.paths[group.kind];
          if (group.rows.length === 0) {
            if (path !== null) state.navigate(path);
            return;
          }
          if (only) {
            only.open(key);
            return;
          }
          state.openModal(key, (inner, close) =>
            modal(
              html`${head(title, [], [], inner, close)}
                <ul class="attn-list">
                  ${group.rows.map((row) => rowOf(row, inner, key))}
                </ul>
                ${more(group, group.count - group.rows.length, view, inner, state)}`,
              close,
            ),
          );
        }}
      >
        ${icon(group.icon)}<span class="attn-chip-word">${word}</span
        ><span class="attn-chip-count">${group.count}</span>
      </button>`;
    })}
  </nav>`;
}
