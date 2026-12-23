/**
 * What waits for the family, "Waiting for you": the vacation requests awaiting an answer, the
 * invitations awaiting an answer and the meetings with a time to book, the unread threads, and
 * the unread posts and the albums with pictures unseen. Beside the overview on a wide card, and
 * as a row of counts on a narrow one, each opening its list in a window over the overview, from
 * which each opens in the same window.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { ABSENCE_ICON, GALLERY_ICON, MESSAGES_ICON, NEWS_ICON } from "../config/family.ts";
import type { ViewContext } from "../core/context.ts";
import { formatShortDate } from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import type { NotificationItem } from "../core/types.ts";
import type { RequestGroup } from "../model/absence.ts";
import { dayAt } from "../model/details.ts";
import type { GalleryItem } from "../model/gallery.ts";
import type { WaitingEvent } from "../model/invitation.ts";
import type { MessagesView } from "../model/messages.ts";
import type { NewsItem } from "../model/news.ts";
import { areaOf } from "../model/notifications.ts";
import type { CardState } from "./card.ts";
import { albumTile } from "./gallery.ts";
import { itemButton, kindClass, kindTile, type Kind } from "./kinds.ts";
import { openThread, threadRow } from "./messages.ts";
import { postRow } from "./news.ts";
import { subOf, titleOf } from "./notifications.ts";
import { aula, icon, listOf, loading } from "./primitives.ts";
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
  readonly news: UnreadList<NewsItem>;
  /** The albums with pictures unseen. */
  readonly gallery: UnreadList<GalleryItem>;
  /** The pages each kind goes on to, null for none. */
  readonly paths: Readonly<Record<AttentionKind, string | null>>;
  /** Whether something that could wait is on its way for the first time. */
  readonly coming: boolean;
  /** Whether more than one child is shown, so that what waits says whom it is for. */
  readonly several: boolean;
  /** Called once a request is answered, so that the requests are read again. */
  readonly changed: (kind: "requests") => void;
  /** Returns what waits as it is now, for a window that stays open while it changes. */
  readonly now: () => AttentionView;
}

/** An invitation or a meeting that waits, and what opens its window. */
export interface WaitingRow {
  /** The invitation or the meeting. */
  readonly item: WaitingEvent;
  /** Opens its window; `key` is the opening button's `data-detail`. */
  readonly open: (key: string) => void;
}

/** Something unread, as Aula's notification tells of it. */
export interface UnreadRow<T> {
  /** Aula's id of the post or the album. */
  readonly id: string;
  /** What Aula's notification tells of it. */
  readonly item: NotificationItem;
  /**
   * Returns the post or the album itself, which is read from the first call; undefined while it
   * comes, and where it is not among the newest.
   */
  readonly whole: () => T | undefined;
  /** Opens its window; `key` is the opening button's `data-detail`. */
  readonly open: (key: string) => void;
}

/** What is unread of the posts or the albums. */
export interface UnreadList<T> {
  /** How many are unread. */
  readonly count: number;
  /** Those with a window; none until they have come. */
  readonly items: readonly UnreadRow<T>[];
  /** Whether they are on their way for the first time. */
  readonly coming: boolean;
}

/** The kinds of what waits. */
export const ATTENTION_KINDS = ["requests", "invitations", "messages", "news", "gallery"] as const;

/** A kind of what waits. */
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

/** The rows a kind shows beside the overview before it opens its list for the rest. */
export const ATTENTION_ROWS = 3;

interface Row {
  readonly key: string;
  readonly open: (key: string) => void;
  /** Shows it; whole in its list, and as short as Aula's notification tells it beside the overview. */
  readonly show: (key: string, open: () => void, whole: boolean) => TemplateResult;
}

interface Group {
  readonly kind: AttentionKind;
  readonly look: Kind;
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

// What awaits an answer says until when, in the calendar's colour.
function answerRow(
  key: string,
  name: string,
  title: string,
  sub: string,
  ctx: ViewContext,
  open: (key: string) => void,
): Row {
  return {
    key,
    open,
    show: (opener, tap) =>
      itemButton(
        {
          kind: "calendar",
          lead: kindTile("calendar", name),
          title: aula(title, ctx),
          by: html`<span class="news-by">${aula(sub, ctx)}</span>`,
          end: icon("mdi:chevron-right", "chevron-end"),
        },
        opener,
        tap,
      ),
  };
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

function postRows(view: AttentionView, ctx: ViewContext, state: CardState): Row[] {
  const area = areaOf("posts");
  return view.news.items.map(({ id, item, whole, open }) => ({
    key: `post|${id}`,
    open,
    show: (key, tap, full) => {
      const post = full ? whole() : undefined;
      if (post) return postRow(post, view.several, ctx, state, key, tap);
      return itemButton(
        {
          kind: "news",
          lead: kindTile("news"),
          title: aula(titleOf(item, area, ctx), ctx),
          by: html`<span class="news-by">${subOf(item, area, ctx)}</span>`,
          unread: ctx.t("newsUnread"),
        },
        key,
        tap,
      );
    },
  }));
}

function albumRows(view: AttentionView, ctx: ViewContext): Row[] {
  const area = areaOf("pictures");
  return view.gallery.items.map(({ id, item, whole, open }) => ({
    key: `album|${id}`,
    open,
    show: (key, tap, full) => {
      const title = titleOf(item, area, ctx);
      if (full) return albumTile(whole() ?? { title, unread: item.unseen }, ctx, key, tap);
      return itemButton(
        {
          kind: "gallery",
          lead: kindTile("gallery"),
          title: aula(title, ctx),
          by: html`<span class="news-by">${subOf(item, area, ctx)}</span>`,
          unread: ctx.t("attnGallery"),
        },
        key,
        tap,
      );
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
      look: "calendar",
      icon: ABSENCE_ICON,
      title: "vacationRequests",
      word: "attnRequestsWord",
      count: view.requests.length,
      counted: "attnRequests",
      rows: view.requests.map((group) =>
        answerRow(
          `request|${group.key}`,
          ABSENCE_ICON,
          requestTitle(group, ctx),
          requestLine(group, ctx),
          ctx,
          (key) => {
            openRequestGroup(state, group, key, () => {
              view.changed("requests");
            });
          },
        ),
      ),
    },
    {
      kind: "invitations",
      look: "calendar",
      icon: "mdi:calendar-question",
      title: "attnInvitations",
      word: "attnInvitations",
      count: view.invitations.length,
      counted: "attnInvitationsCount",
      rows: view.invitations.map(({ item, open }) =>
        answerRow(
          `invite|${String(item.id)}`,
          "mdi:calendar-question",
          item.event.event.title,
          invitationLine(item, ctx, state),
          ctx,
          open,
        ),
      ),
    },
    {
      kind: "messages",
      look: "messages",
      icon: MESSAGES_ICON,
      title: "attnMessages",
      word: "navMessages",
      counted: "attnThreads",
      count: messages ? view.unreadMessages : 0,
      rows: messages
        ? threads.map((item) => ({
            key: `thread|${String(item.thread.id)}`,
            open: (key) => {
              openThread(item, messages, state, key, () => undefined);
            },
            show: (key, tap) => threadRow(item, messages.several, ctx, state, key, tap),
          }))
        : [],
    },
    {
      kind: "news",
      look: "news",
      icon: NEWS_ICON,
      title: "attnNews",
      word: "navNews",
      count: view.news.count,
      counted: "attnPosts",
      rows: postRows(view, ctx, state),
      coming: view.news.coming,
    },
    {
      kind: "gallery",
      look: "gallery",
      icon: GALLERY_ICON,
      title: "attnGallery",
      word: "navGallery",
      count: view.gallery.count,
      counted: "attnAlbums",
      rows: albumRows(view, ctx),
      coming: view.gallery.coming,
    },
  ];
  return all.filter((group) => group.count > 0);
}

// Rows on their way keep their place, so that nothing under them moves once they are there.
function comingRows(count: number, look: Kind): unknown {
  return Array.from(
    { length: Math.min(count, ATTENTION_ROWS) },
    () =>
      html`<li aria-hidden="true">
        <span class="news-item"
          >${kindTile(look)}<span class="news-main"
            ><span class="news-title">&nbsp;</span><span class="news-by">&nbsp;</span></span
          ></span
        >
      </li>`,
  );
}

// A kind only counted says how many, and goes to its page on a tap.
function counted(group: Group, view: AttentionView, ctx: ViewContext, state: CardState): unknown {
  const text = html`${kindTile(group.look, group.icon)}<span class="news-main"
      ><span class="news-title">${ctx.t(group.counted, { n: group.count })}</span></span
    >`;
  const path = view.paths[group.kind];
  return html`<li>
    ${
      path === null
        ? html`<span class="news-item is-plain">${text}</span>`
        : html`<button
            class="news-item"
            type="button"
            @click=${() => {
              state.navigate(path);
            }}
          >
            ${text}${icon("mdi:chevron-right", "chevron-end")}
          </button>`
    }
  </li>`;
}

function rest(n: number, ctx: ViewContext, open: () => void, key?: string): TemplateResult {
  return html`<button
    class="text-button attn-more"
    type="button"
    data-detail=${key ?? nothing}
    @click=${open}
  >
    ${ctx.t("moreCount", { n })}${icon("mdi:chevron-right")}
  </button>`;
}

// What a kind's list shows: every row, and the way to its page for those that have no window.
function list(
  kind: AttentionKind,
  view: AttentionView,
  ctx: ViewContext,
  state: CardState,
): unknown {
  const group = groups(view, ctx, state).find((each) => each.kind === kind);
  if (!group) return html`<p class="empty">${ctx.t("attnNone")}</p>`;
  const path = view.paths[kind];
  const left = group.count - group.rows.length;
  if (group.coming)
    return html`<ul class="news-list">
      ${comingRows(group.count, group.look)}
    </ul>`;
  return html`<ul class=${kind === "gallery" ? "gallery-albums" : "news-list"}>
      ${
        group.rows.length === 0
          ? counted(group, view, ctx, state)
          : group.rows.map((row) => {
              // Named apart from the row beside the overview, which has the focus of its own window.
              const key = `list|${row.key}`;
              return html`<li>
                ${row.show(
                  key,
                  () => {
                    state.stack(() => {
                      row.open(key);
                    });
                  },
                  true,
                )}
              </li>`;
            })
      }
    </ul>
    ${
      group.rows.length > 0 && left > 0 && path !== null
        ? rest(left, ctx, () => {
            state.navigate(path);
          })
        : nothing
    }`;
}

const LOOKS: Readonly<Record<AttentionKind, readonly [Kind, string, TextKey]>> = {
  requests: ["calendar", ABSENCE_ICON, "vacationRequests"],
  invitations: ["calendar", "mdi:calendar-question", "attnInvitations"],
  messages: ["messages", MESSAGES_ICON, "attnMessages"],
  news: ["news", NEWS_ICON, "attnNews"],
  gallery: ["gallery", GALLERY_ICON, "attnGallery"],
};

/**
 * Opens the list of a kind of what waits, as `now` says it is at each render; what is tapped in it
 * opens in its place, with a way back to it. `key` is the opening button's `data-detail`.
 */
export function openWaiting(
  kind: AttentionKind,
  now: () => AttentionView,
  state: CardState,
  key: string,
): void {
  const [look, name, title] = LOOKS[kind];
  state.openModal(
    key,
    (ctx, close) =>
      modal(
        html`${head(ctx.t(title), [], [], ctx, close, kindTile(look, name))}
        ${list(kind, now(), ctx, state)}`,
        close,
        "",
        `${kindClass(look)} is-list`,
      ),
    { kind: "waiting", ids: [kind] },
  );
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
              html`<section
                class="attn-group ${kindClass(group.look)}"
                aria-label=${ctx.t(group.title)}
              >
                <h4 class="attn-group-head">
                  ${icon(group.icon)}<span>${ctx.t(group.title)}</span
                  ><span class="attn-count">${group.count}</span>
                </h4>
                <ul class="news-list">
                  ${
                    group.coming
                      ? comingRows(group.count, group.look)
                      : group.rows.length === 0
                        ? counted(group, view, ctx, state)
                        : group.rows.slice(0, ATTENTION_ROWS).map(
                            (row) =>
                              html`<li>
                                ${row.show(
                                  row.key,
                                  () => {
                                    row.open(row.key);
                                  },
                                  false,
                                )}
                              </li>`,
                          )
                  }
                </ul>
                ${
                  (group.rows.length > 0 || group.coming) && group.count > ATTENTION_ROWS
                    ? rest(
                        group.count -
                          (group.coming
                            ? ATTENTION_ROWS
                            : Math.min(group.rows.length, ATTENTION_ROWS)),
                        ctx,
                        () => {
                          openWaiting(group.kind, view.now, state, `more|${group.kind}`);
                        },
                        `more|${group.kind}`,
                      )
                    : nothing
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
      const word = ctx.t(group.word);
      const only = group.count === 1 ? group.rows[0] : undefined;
      // Rows on their way are waited for in the list, not by going to their page.
      const listed = group.rows.length > 0 || group.coming === true;
      // The label starts with the word shown, so that it is said once, and the count says what of.
      return html`<button
        class="attn-chip ${kindClass(group.look)}"
        type="button"
        aria-haspopup=${listed ? "dialog" : nothing}
        aria-label=${`${word}: ${ctx.t(group.counted, { n: group.count })}`}
        data-detail=${key}
        @click=${() => {
          const path = view.paths[group.kind];
          if (only) only.open(key);
          else if (listed) openWaiting(group.kind, view.now, state, key);
          else if (path !== null) state.navigate(path);
        }}
      >
        ${icon(group.icon)}<span class="attn-chip-word">${word}</span
        ><span class="attn-chip-count">${group.count}</span>
      </button>`;
    })}
  </nav>`;
}
