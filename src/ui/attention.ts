/**
 * What waits for the family, "Mangler jer": the vacation requests awaiting an answer, the unread
 * threads, the new posts and the albums with new pictures, each with who of the guardians has
 * read it. Beside the overview on a wide card, and as a row of counts on a narrow one.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { TextKey } from "../core/i18n.ts";
import type { Child } from "../core/types.ts";
import { ABSENCE_ICON, GALLERY_ICON, MESSAGES_ICON, NEWS_ICON } from "../config/family.ts";
import type { RequestGroup } from "../model/absence.ts";
import { readStatus, type ReadStatus } from "../model/family.ts";
import type { GalleryView } from "../model/gallery.ts";
import type { MessagesView } from "../model/messages.ts";
import type { NewsView } from "../model/news.ts";
import type { CardState } from "./card.ts";
import { openAlbum } from "./gallery.ts";
import { openThread } from "./messages.ts";
import { openPost } from "./news.ts";
import { agoText, aula, icon, readLine, whose } from "./primitives.ts";
import { openRequestGroup, requestLine, requestTitle } from "./vacation-requests.ts";
import { head, modal } from "./window.ts";

/** What the overview knows of what waits for the family. */
export interface AttentionView {
  /** The vacation requests awaiting an answer. */
  readonly requests: readonly RequestGroup[];
  /** The threads; undefined where no login allows reading them. */
  readonly messages: MessagesView | undefined;
  /** The news feed; undefined where it is not shown. */
  readonly news: NewsView | undefined;
  /** The gallery; undefined where it is not shown. */
  readonly gallery: GalleryView | undefined;
  /** The children shown, whom an album's pictures may tag. */
  readonly children: readonly Child[];
  /** The pages each kind goes on to, null for none. */
  readonly paths: Readonly<Record<AttentionKind, string | null>>;
  /** Called once something is answered, read or seen, so that it is read again. */
  readonly changed: (kind: AttentionKind) => void;
}

/** A kind of what waits. */
export type AttentionKind = "requests" | "messages" | "news" | "gallery";

/** The rows a kind shows before it sends to its page for the rest. */
export const ATTENTION_ROWS = 3;

interface Row {
  readonly key: string;
  readonly title: string;
  readonly sub: string;
  readonly status: ReadStatus | undefined;
  readonly place: number;
  readonly open: (key: string) => void;
}

interface Group {
  readonly kind: AttentionKind;
  readonly icon: string;
  readonly title: TextKey;
  readonly rows: readonly Row[];
}

// Something none of the guardians has read comes before what one of them has.
function ordered(rows: readonly Row[]): Row[] {
  const none = (row: Row): number => (row.status?.read.length === 0 ? 0 : 1);
  return [...rows].sort((a, b) => none(a) - none(b) || a.place - b.place);
}

function groups(view: AttentionView, ctx: ViewContext, state: CardState): Group[] {
  const { messages, news, gallery } = view;
  const all: Group[] = [
    {
      kind: "requests",
      icon: ABSENCE_ICON,
      title: "vacationRequests",
      rows: view.requests.map((group) => ({
        key: `request|${group.key}`,
        title: requestTitle(group, ctx),
        sub: requestLine(group, ctx),
        status: undefined,
        place: 0,
        open: (key) => {
          openRequestGroup(state, group, key, () => {
            view.changed("requests");
          });
        },
      })),
    },
    {
      kind: "messages",
      icon: MESSAGES_ICON,
      title: "attnMessages",
      rows: messages
        ? ordered(
            messages.items
              .filter((item) => item.unread)
              .map((item, index) => ({
                key: `thread|${String(item.thread.id)}`,
                title: item.thread.subject,
                sub: [item.thread.from, agoText(item.day, ctx)].filter(Boolean).join(" · "),
                status: messages.guardians ? readStatus(item.logins, item.from) : undefined,
                place: index,
                open: (key) => {
                  openThread(item, messages, state, key, () => {
                    view.changed("messages");
                  });
                },
              })),
          )
        : [],
    },
    {
      kind: "news",
      icon: NEWS_ICON,
      title: "attnNews",
      rows: news
        ? ordered(
            news.items
              .filter((item) => item.fresh)
              .map((item, index) => ({
                key: `post|${String(item.post.id)}`,
                title: item.post.title,
                sub: [item.post.author, agoText(item.day, ctx)].filter(Boolean).join(" · "),
                status: news.guardians ? readStatus(item.logins, item.from) : undefined,
                place: index,
                open: (key) => {
                  openPost(item, news, state, key, () => {
                    view.changed("news");
                  });
                },
              })),
          )
        : [],
    },
    {
      kind: "gallery",
      icon: GALLERY_ICON,
      title: "attnGallery",
      rows: gallery
        ? ordered(
            gallery.items
              .filter((item) => item.fresh > 0)
              .map((item, index) => ({
                key: `album|${String(item.album.id)}`,
                title: item.album.title,
                sub: ctx.t("attnPictures", { n: item.fresh }),
                status: gallery.guardians ? readStatus(item.logins, item.from) : undefined,
                place: index,
                open: (key) => {
                  openAlbum(item, view.children, state, key, () => {
                    view.changed("gallery");
                  });
                },
              })),
          )
        : [],
    },
  ];
  return all.filter((group) => group.rows.length > 0);
}

function rowOf(row: Row, ctx: ViewContext, state: CardState, opener?: string): TemplateResult {
  const line = row.status ? readLine(row.status, state, ctx) : "";
  // A request awaits everyone's answer, as what none has read does.
  const none = row.status ? row.status.read.length === 0 : row.key.startsWith("request|");
  return html`<li>
    <button
      class="attn-row ${none ? "is-none" : row.status ? "is-some" : ""}"
      type="button"
      aria-haspopup="dialog"
      data-detail=${opener ?? row.key}
      @click=${() => {
        row.open(opener ?? row.key);
      }}
    >
      <span class="attn-text">
        <span class="attn-title">${aula(row.title, ctx)}</span>
        <span class="attn-sub">${aula(row.sub, ctx)}</span>
        ${line ? html`<span class="attn-status">${line}</span>` : nothing}
      </span>
      ${row.status ? whose(row.status.unread, state, ctx) : nothing}
      ${icon("mdi:chevron-right", "chevron-end")}
    </button>
  </li>`;
}

function more(group: Group, view: AttentionView, ctx: ViewContext, state: CardState): unknown {
  const rest = group.rows.length - ATTENTION_ROWS;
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
  const total = shown.reduce((sum, group) => sum + group.rows.length, 0);
  return html`<section class="attn" aria-label=${ctx.t("attnTitle")}>
    <h3 class="block-head attn-head">
      ${icon(total > 0 ? "mdi:bell-alert-outline" : "mdi:bell-check-outline")}<span>${ctx.t("attnTitle")}</span>${total > 0 ? html`<span class="attn-count">${total}</span>` : nothing}
    </h3>
    ${
      total === 0
        ? html`<p class="empty">${ctx.t("attnNone")}</p>`
        : shown.map(
            (group) =>
              html`<section class="attn-group" aria-label=${ctx.t(group.title)}>
                <h4 class="attn-group-head">
                  ${icon(group.icon)}<span>${ctx.t(group.title)}</span
                  ><span class="attn-count">${group.rows.length}</span>
                </h4>
                <ul class="attn-list">
                  ${group.rows.slice(0, ATTENTION_ROWS).map((row) => rowOf(row, ctx, state))}
                </ul>
                ${more(group, view, ctx, state)}
              </section>`,
          )
    }
  </section>`;
}

/**
 * Renders what waits as a row of counts, one for each kind, that opens its list; nothing where
 * nothing waits.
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
      return html`<button
        class="attn-chip"
        type="button"
        aria-haspopup="dialog"
        aria-label=${`${title}: ${String(group.rows.length)}`}
        title=${title}
        data-detail=${key}
        @click=${() => {
          state.openModal(key, (inner, close) =>
            modal(
              html`${head(title, [], [], inner, close)}
                <ul class="attn-list">
                  ${group.rows.map((row) => rowOf(row, inner, state, key))}
                </ul>`,
              close,
            ),
          );
        }}
      >
        ${icon(group.icon)}<span class="attn-chip-count">${group.rows.length}</span>
      </button>`;
    })}
  </nav>`;
}
