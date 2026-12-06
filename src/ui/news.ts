/**
 * The news feed's template: a line for each post, the unread and the important marked, and a window
 * with the whole post on a tap.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { markPostSeen } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { Child } from "../core/types.ts";
import { formatShortDate, formatTime } from "../core/dates.ts";
import { safeLink } from "../core/rich.ts";
import type { NewsItem, NewsView } from "../model/news.ts";
import { oneLine } from "../model/notes.ts";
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
  type Refresh,
} from "./primitives.ts";
import { postSeenChange } from "./aula-changes.ts";
import type { AulaChange } from "./ledger.ts";
import {
  held,
  heldBy,
  ledgered,
  runEach,
  stepAfterError,
  stepFailure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  type Step,
} from "./outcome.ts";
import { rich } from "./rich.ts";
import { head, modal, section } from "./window.ts";

function marks(item: NewsItem, ctx: ViewContext, until = false, seen = false): TemplateResult[] {
  const last = until ? item.post.important_to : null;
  const important = last
    ? ctx.t("newsImportantUntil", { day: formatShortDate(last, ctx.language) })
    : ctx.t("newsImportant");
  return [
    ...(item.unread && !seen ? [label(ctx.t("newsUnread"), "news-unread")] : []),
    ...(item.important ? [label(html`${icon("mdi:flag")}${important}`, "warning")] : []),
  ];
}

function byLine(
  item: NewsItem,
  view: NewsView,
  ctx: ViewContext,
  state: CardState,
): TemplateResult | typeof nothing {
  const parts = [
    ...(view.several ? [names(item.children, ctx)] : []),
    ...(item.post.author ? [item.post.author] : []),
  ];
  if (parts.length === 0) return nothing;
  return html`<span class="news-by"
    >${
      view.several
        ? minis(
            item.children.map((child) => state.face(child)),
            ctx,
            "news-faces",
          )
        : nothing
    }<span>${aula(parts.join(" · "), ctx)}</span></span
  >`;
}

/** Marking a post seen: the logins it was told through already. */
interface SeenStep extends Step {
  readonly marked: Set<string>;
}

function seenPart(
  item: NewsItem,
  step: SeenStep,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): unknown {
  if (!item.unread && !step.done) return nothing;
  const { t } = ctx;
  // The answer takes the button's place, so that nothing below it moves.
  if (step.done) {
    return html`<div class="window-actions">
        <p class="done-line done-action">
          ${icon("mdi:check-circle-outline")}<span>${t("markedSeen")}</span>
        </p>
      </div>
      ${stepAfterError(step, t("afterPostSeen"), t)}`;
  }
  const logins = item.from.filter((entry) => entry.allowed.includes("news_seen"));
  if (logins.length === 0) return nothing;
  const changeOf = (entry: Child): AulaChange =>
    postSeenChange(entry, item.post.id, item.post.title);
  heldBy(
    state,
    step,
    logins.filter((entry) => !step.marked.has(entry.entry_id)).map(changeOf),
    (entry) => {
      step.marked.add(entry.entryId);
      step.done = logins.every((login) => step.marked.has(login.entry_id));
      changed();
    },
  );
  const go = whileOnline(state, WINDOW_WAIT);
  return html`${stepFailure(state, step, ctx)} ${windowWait(state, t, step)}
    <div class="window-actions">
      <button
        class="filled-button"
        type="button"
        ?disabled=${held(step)}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${go.click(() => {
          runEach(
            state,
            step,
            logins,
            {
              key: (entry) => entry.entry_id,
              send: (entry) =>
                ledgered(state, [changeOf(entry)], () =>
                  markPostSeen(state.callWS, entry.entry_id, item.post.id),
                )(),
              sent: step.marked,
            },
            changed,
          );
        })}
      >
        ${icon("mdi:check")}<span>${step.busy ? t("sending") : t("markSeen")}</span>
      </button>
    </div>`;
}

/**
 * Opens a post's window: its text, what is attached to it and the groups it is shared with, and
 * the button that marks it seen, where a login allows it; nothing marks it seen but that button.
 * `key` is the opening button's `data-detail`, and `changed` is called once it is marked seen.
 */
export function openPost(
  item: NewsItem,
  view: NewsView,
  state: CardState,
  key: string,
  changed: () => void,
): void {
  const step: SeenStep = { busy: false, error: undefined, done: false, marked: new Set() };
  state.openModal(
    key,
    (ctx, close) => {
      const { post } = item;
      const at = formatTime(item.at, ctx.language, ctx.zone, ctx.amPm);
      const meta = [
        ...(view.several ? [names(item.children, ctx)] : []),
        `${agoText(item.day, ctx)} ${at}`,
        ...(post.author ? [aula(post.author, ctx)] : []),
        ...(post.institution ? [aula(post.institution, ctx)] : []),
      ];
      return modal(
        html`${head(aula(post.title, ctx), meta, marks(item, ctx, true, step.done), ctx, close)}
        ${rich(post.html, ctx, "news-text")}
        ${section(
          ctx.t("newsAttachments"),
          [],
          post.attachments.length === 0
            ? nothing
            : html`<ul class="news-files">
                ${post.attachments.map((file) => {
                  const href = safeLink(file.url);
                  return html`<li>
                    ${icon(file.media ? "mdi:image-outline" : "mdi:file-outline")}
                    ${
                      href
                        ? html`<a href=${href} target="_blank" rel="noopener noreferrer"
                            >${aula(file.name, ctx)}</a
                          >`
                        : aula(file.name, ctx)
                    }
                  </li>`;
                })}
              </ul>`,
        )}
        ${post.groups.length > 0 ? section(ctx.t("newsGroups"), [], html`<p>${post.groups.join(", ")}</p>`) : nothing}
        ${seenPart(item, step, state, ctx, changed)}`,
        close,
      );
    },
    { kind: "opslag", ids: [String(item.post.id)] },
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
            <button
              class="news-item ${item.unread ? "is-unread" : ""}"
              type="button"
              aria-haspopup="dialog"
              data-detail=${key}
              @click=${() => {
                openPost(item, view, state, key, changed);
              }}
            >
              <span class="news-when">${agoText(item.day, ctx)}</span>
              <span class="news-main">
                <span class="news-title"
                  >${aula(item.post.title, ctx)}${marks(item, ctx).map((mark) => html` ${mark}`)}</span
                >
                <span class="news-excerpt">${aula(oneLine(item.text), ctx)}</span>
                ${byLine(item, view, ctx, state)}
              </span>
              ${item.post.attachments.length > 0 ? icon("mdi:paperclip", "news-clip") : nothing}
              ${icon("mdi:chevron-right", "chevron-end")}
            </button>
          </li>`;
      })}
    </ul>
  </section>`;
}
