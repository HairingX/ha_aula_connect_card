/**
 * The news feed's template: a row for each post, the unread and the important marked, and a window
 * with the whole post on a tap, which marks it read once the user closes it.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { markPostSeen } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { formatShortDate, formatTime } from "../core/dates.ts";
import type { TextKey, Translate } from "../core/i18n.ts";
import type { Attachment, Child } from "../core/types.ts";
import type { NewsItem, NewsView } from "../model/news.ts";
import { oneLine } from "../model/notes.ts";
import type { Address } from "./address.ts";
import { Attachments } from "./attachments.ts";
import type { CardState } from "./card.ts";
import {
  apiError,
  agoText,
  aula,
  icon,
  label,
  loading,
  minis,
  names,
  weekBreak,
  refreshButton,
  segments,
  type Refresh,
} from "./primitives.ts";
import { byPerson, itemButton, kindClass, kindTile } from "./kinds.ts";
import { listedNotes } from "./outcome.ts";
import { isRead, markRead, postKey } from "./read-marks.ts";
import { rich } from "./rich.ts";
import { picture } from "./viewer.ts";
import { head, modal, section } from "./window.ts";

function marks(item: NewsItem, ctx: ViewContext, until = false): TemplateResult[] {
  const last = until ? item.post.important_to : null;
  const important = last
    ? ctx.t("newsImportantUntil", { day: formatShortDate(last, ctx.language) })
    : ctx.t("newsImportant");
  return item.important ? [label(html`${icon("mdi:flag")}${important}`, "warning")] : [];
}

function byLine(
  item: NewsItem,
  several: boolean,
  ctx: ViewContext,
  state: CardState,
): TemplateResult | typeof nothing {
  const { author, author_picture } = item.post;
  const parts = [
    ...(several ? [aula(names(item.children, ctx), ctx)] : []),
    ...(author ? [byPerson(author, author_picture, ctx)] : []),
  ];
  if (parts.length === 0) return nothing;
  return html`<span class="news-by"
    >${
      several
        ? minis(
            item.children.map((child) => state.face(child)),
            ctx,
            "news-faces",
          )
        : nothing
    }${segments(parts)}</span
  >`;
}

// The logins the post is unread to and may be marked read through.
function markers(item: NewsItem): readonly Child[] {
  return item.from.filter((entry) => entry.allowed.includes("news_seen"));
}

// A post the user read and left is marked read in Aula through each login it is unread to.
function left(item: NewsItem, state: CardState, words: Translate, changed: () => void): void {
  const logins = markers(item);
  if (!item.unread || logins.length === 0 || isRead(postKey(item.post.id))) return;
  markRead(state.callWS, {
    key: postKey(item.post.id),
    words: { said: words("postRead"), undo: words("undoRead"), failed: words("postReadFailed") },
    sends: logins.map((entry) => (callWS) => markPostSeen(callWS, entry.entry_id, item.post.id)),
    done: changed,
  });
}

// What Aula Connect lists of marking the post read, said in its window until it is settled.
function listed(item: NewsItem, state: CardState, ctx: ViewContext): unknown {
  const changes = markers(item).flatMap((entry) =>
    state.waiting.concerning({
      commands: ["post/mark_seen"],
      entryId: entry.entry_id,
      about: (about) => about.post_id === item.post.id,
    }),
  );
  return listedNotes(state, changes, ctx);
}

/** A post to open that is found while its window is open, as where the posts have not come yet. */
export interface PostSource {
  /** Aula's id of it. */
  readonly id: string;
  /** Its title, as far as it is known; empty where it is not. */
  readonly title: string;
  /** Returns the post, `wait` while it may still come, or the text saying why it cannot be shown. */
  readonly find: () => NewsItem | "wait" | TextKey;
  /** Whether more than one child is shown, so that it says whom it is for. */
  readonly several: boolean;
}

/**
 * Opens a post's window: its text, what is attached to it and the groups it is shared with. It is
 * marked read once the user closes it or goes on from it, where a login allows it, and not where
 * the window closes by itself or the page goes. `key` is the opening button's `data-detail`, and
 * `changed` is called once it is marked read. `file` names what is attached to open over it.
 */
export function openPost(
  source: PostSource,
  state: CardState,
  key: string,
  changed: () => void,
  file?: string,
): void {
  const window: Address = { kind: "post", ids: [source.id] };
  let item: NewsItem | undefined;
  let words: Translate | undefined;
  let wanted = file;
  let files: readonly Attachment[] = [];
  const attached = new Attachments(state, window, "postfile", () => [files]);
  const openFile = (): void => {
    if (wanted === undefined) return;
    if (attached.openNamed(wanted)) state.requestUpdate();
    else state.readdress(window);
    wanted = undefined;
  };
  const shell = `${kindClass("news")} is-item`;
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      words = t;
      const found = source.find();
      if (typeof found === "object") {
        item ??= found;
        files = item.post.attachments;
        // After this render, as it changes the page's address and what is shown.
        if (wanted !== undefined) queueMicrotask(openFile);
      }
      if (!item) {
        return modal(
          html`${head(
            source.title === "" ? t("navNews") : aula(source.title, ctx),
            [],
            [],
            ctx,
            close,
            kindTile("news"),
          )}${
            found === "wait" ? loading(t) : html`<p class="window-note">${t(found as TextKey)}</p>`
          }`,
          close,
          "",
          shell,
        );
      }
      const { post } = item;
      const at = formatTime(item.at, ctx.language, ctx.zone, ctx.amPm);
      const meta = [
        ...(source.several ? [names(item.children, ctx)] : []),
        `${agoText(item.day, ctx)} ${at}`,
        ...(post.author ? [byPerson(post.author, post.author_picture, ctx)] : []),
        ...(post.institution ? [aula(post.institution, ctx)] : []),
      ];
      return html`${modal(
        html`${head(aula(post.title, ctx), meta, marks(item, ctx, true), ctx, close, kindTile("news"))}
        ${rich(post.html, ctx, "news-text")}
        ${section(
          t("newsAttachments"),
          [],
          post.attachments.length === 0 ? nothing : attached.list(post.attachments, ctx),
        )}
        ${post.groups.length > 0 ? section(t("newsGroups"), [], html`<p>${post.groups.join(", ")}</p>`) : nothing}
        ${listed(item, state, ctx)}`,
        close,
        "",
        shell,
      )}${attached.over(ctx)}`;
    },
    file === undefined ? window : attached.address(file),
    (address) => attached.follows(address),
    (byUser) => {
      attached.leave();
      if (byUser && item && words) left(item, state, words, changed);
    },
  );
}

/** Returns where a post already read is found. */
export function postSource(item: NewsItem, several: boolean): PostSource {
  return { id: String(item.post.id), title: item.post.title, find: () => item, several };
}

/** Shows a post's row: its title, first lines and a picture of it, whom it is for and from. */
export function postRow(
  item: NewsItem,
  several: boolean,
  ctx: ViewContext,
  state: CardState,
  key: string,
  open: () => void,
): TemplateResult {
  const { post } = item;
  const preview = post.attachments.find((each) => each.preview !== null)?.preview;
  return itemButton(
    {
      kind: "news",
      lead: kindTile("news"),
      title: html`<span>${aula(post.title, ctx)}</span
        >${marks(item, ctx).map((mark) => html` ${mark}`)}`,
      when: agoText(item.day, ctx),
      excerpt: aula(oneLine(item.text), ctx),
      by: byLine(item, several, ctx, state),
      end: preview
        ? html`<span class="item-picture">${picture(preview)}</span>`
        : post.attachments.length > 0
          ? icon("mdi:paperclip", "news-clip")
          : nothing,
      unread: item.unread ? ctx.t("newsUnread") : undefined,
    },
    key,
    open,
  );
}

/**
 * Renders the news feed: at most `max` posts, the newest first; `changed` is called once a post is
 * marked read.
 */
export function renderNews(
  view: NewsView,
  ctx: ViewContext,
  state: CardState,
  max: number,
  changed: () => void,
  refresh: Refresh,
): TemplateResult {
  const shown = view.items.slice(0, max);
  return html`<section class="news" aria-label=${ctx.t("navNews")}>
    ${refreshButton(refresh, ctx.t)}
    ${view.errors.length > 0 && view.items.length === 0 ? apiError(view.errors[0], ctx.t) : nothing}
    ${view.loading ? loading(ctx.t) : nothing}
    ${
      !view.loading && view.items.length === 0 && view.errors.length === 0
        ? html`<p class="empty">${ctx.t("newsNone")}</p>`
        : nothing
    }
    <ul class="news-list">
      ${shown.map((item, index) => {
        const key = `post|${String(item.post.id)}`;
        return html`${weekBreak(item.day, shown[index - 1]?.day, ctx, true)}
          <li>
            ${postRow(item, view.several, ctx, state, key, () => {
              openPost(postSource(item, view.several), state, key, changed);
            })}
          </li>`;
      })}
    </ul>
  </section>`;
}
