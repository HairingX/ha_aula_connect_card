/**
 * The gallery's template: the albums as tiles, an album's pictures and videos in its window, one
 * of them large, and marking the album's new pictures seen on its own button.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { actionErrorText, fetchAlbum, markAlbumSeen } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { formatDay, formatShortDate } from "../core/dates.ts";
import type { Child, Media } from "../core/types.ts";
import type { GalleryItem, GalleryView } from "../model/gallery.ts";
import type { CardState } from "./card.ts";
import {
  alert,
  apiError,
  aula,
  icon,
  label,
  loading,
  minis,
  names,
  turnedOff,
} from "./primitives.ts";
import { run, type Step } from "./vacation.ts";
import { head, modal } from "./window.ts";

/** What an album's window holds while it is open. */
interface AlbumWindow {
  /** The pictures and videos read so far, the newest first. */
  media: Media[];
  /** How many it has in all. */
  total: number;
  /** Whether a page is on its way. */
  busy: boolean;
  /** Why the last page could not be read. */
  error: unknown;
  /** The one shown large, by its place among `media`; undefined for all of them. */
  shown: number | undefined;
  /** Marking the album's new pictures seen. */
  seen: Step;
}

function readPage(item: GalleryItem, open: AlbumWindow, state: CardState): void {
  open.busy = true;
  open.error = undefined;
  state.requestUpdate();
  fetchAlbum(state.callWS, item.entry.entry_id, item.album.id, open.media.length).then(
    (page) => {
      open.media = [...open.media, ...page.media];
      open.total = page.total;
      open.busy = false;
      state.requestUpdate();
    },
    (error: unknown) => {
      open.error = error;
      open.busy = false;
      state.requestUpdate();
    },
  );
}

function seenPart(
  item: GalleryItem,
  open: AlbumWindow,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): unknown {
  const step = open.seen;
  if (item.fresh === 0 && !step.done) return nothing;
  const { t } = ctx;
  // The answer takes the button's place, so that nothing below it moves.
  if (step.done) {
    return html`<div class="window-actions">
      <p class="done-line done-action">
        ${icon("mdi:check-circle-outline")}<span>${t("galleryMarkedSeen")}</span>
      </p>
    </div>`;
  }
  const logins = item.from.filter((entry) => entry.allowed.includes("mark_seen"));
  if (logins.length === 0) return turnedOff("mark_seen", t);
  return html`${step.error === undefined ? nothing : alert("error", actionErrorText(step.error, t))}
    <div class="window-actions">
      <button
        class="filled-button"
        type="button"
        ?disabled=${step.busy}
        @click=${() => {
          run(
            state,
            step,
            async () => {
              for (const entry of logins)
                await markAlbumSeen(state.callWS, entry.entry_id, item.album.id);
            },
            changed,
          );
        }}
      >
        ${icon("mdi:check")}<span>${step.busy ? t("sending") : t("galleryMarkSeen")}</span>
      </button>
    </div>`;
}

function thumb(
  media: Media,
  index: number,
  open: AlbumWindow,
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const what = ctx.t(media.video ? "galleryVideo" : "galleryPicture", {
    n: index + 1,
    total: open.total,
  });
  return html`<li>
    <button
      class="gallery-thumb ${media.new ? "is-new" : ""}"
      type="button"
      aria-label=${what}
      @click=${() => {
        open.shown = index;
        state.requestUpdate();
      }}
    >
      ${
        media.thumbnail
          ? html`<img src=${media.thumbnail} alt="" loading="lazy" />`
          : icon(media.video ? "mdi:video-outline" : "mdi:image-outline", "gallery-none")
      }
      ${media.video ? icon("mdi:play-circle", "gallery-play") : nothing}
      ${media.new ? html`<span class="gallery-dot" aria-hidden="true"></span>` : nothing}
    </button>
  </li>`;
}

function large(
  media: Media,
  index: number,
  open: AlbumWindow,
  children: readonly Child[],
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const tagged = children.filter((child) => media.children.includes(child.child_id));
  const step = (to: number) => () => {
    open.shown = to;
    state.requestUpdate();
  };
  const last = open.media.length - 1;
  const picture = media.large ?? media.url ?? media.thumbnail;
  return html`<figure class="gallery-shown">
      ${
        media.video && media.url
          ? html`<video
              class="gallery-large"
              src=${media.url}
              poster=${media.large ?? media.thumbnail ?? nothing}
              controls
              playsinline
              preload="metadata"
            ></video>`
          : picture
            ? html`<img class="gallery-large" src=${picture} alt=${media.description ?? ""} />`
            : html`<p class="empty">${t("galleryNoPicture")}</p>`
      }
      ${
        tagged.length > 0 || media.description
          ? html`<figcaption class="gallery-caption">
              ${
                tagged.length > 0
                  ? html`<span class="gallery-tagged"
                      >${minis(
                        tagged.map((child) => state.face(child)),
                        ctx,
                      )}<span>${names(tagged, ctx)}</span></span
                    >`
                  : nothing
              }
              ${media.description ? html`<span>${aula(media.description, ctx)}</span>` : nothing}
            </figcaption>`
          : nothing
      }
    </figure>
    <div class="gallery-steps">
      <button
        class="icon-button"
        type="button"
        aria-label=${t("galleryPrevious")}
        ?disabled=${index === 0}
        @click=${step(index - 1)}
      >
        ${icon("mdi:chevron-left")}
      </button>
      <button class="text-button" type="button" @click=${step(-1)}>${t("galleryBack")}</button>
      <button
        class="icon-button"
        type="button"
        aria-label=${t("galleryNext")}
        ?disabled=${index === last}
        @click=${step(index + 1)}
      >
        ${icon("mdi:chevron-right")}
      </button>
    </div>`;
}

/**
 * Opens an album's window: its pictures and videos as tiles, read a page at a time, one of them
 * large on a tap, and the button that marks its new pictures seen. `key` is the opening button's
 * `data-detail`; `changed` is called once they are marked.
 */
export function openAlbum(
  item: GalleryItem,
  children: readonly Child[],
  state: CardState,
  key: string,
  changed: () => void,
): void {
  const open: AlbumWindow = {
    media: [],
    total: 0,
    busy: false,
    error: undefined,
    shown: undefined,
    seen: { busy: false, error: undefined, done: false },
  };
  readPage(item, open, state);
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const { album } = item;
    const shown = open.shown === undefined ? undefined : open.media[open.shown];
    const meta = [
      ...(item.day ? [formatDay(item.day, ctx.language)] : []),
      ...(album.creator ? [aula(album.creator, ctx)] : []),
    ];
    const count =
      open.total > 0
        ? [label(t(open.total === 1 ? "galleryOne" : "galleryCount", { n: open.total }))]
        : [];
    if (shown && open.shown !== undefined) {
      const what = t(shown.video ? "galleryVideo" : "galleryPicture", {
        n: open.shown + 1,
        total: open.total,
      });
      return modal(
        html`${head(aula(album.title, ctx), [what], [], ctx, close)}
        ${large(shown, open.shown, open, children, state, ctx)}`,
        close,
      );
    }
    return modal(
      html`${head(aula(album.title, ctx), meta, count, ctx, close)}
      ${album.description ? html`<p class="news-text">${aula(album.description, ctx)}</p>` : nothing}
      ${
        open.media.length > 0
          ? html`<ul class="gallery-grid">
              ${open.media.map((media, index) => thumb(media, index, open, state, ctx))}
            </ul>`
          : nothing
      }
      ${open.error === undefined ? nothing : apiError(open.error, t)}
      ${open.busy ? loading(t) : nothing}
      ${
        !open.busy && open.error === undefined && open.media.length === 0
          ? html`<p class="empty">${t("galleryEmpty")}</p>`
          : nothing
      }
      ${
        !open.busy && open.media.length > 0 && open.media.length < open.total
          ? html`<div class="window-actions">
              <button
                class="text-button"
                type="button"
                @click=${() => {
                  readPage(item, open, state);
                }}
              >
                ${t("galleryMore", { n: open.total - open.media.length })}
              </button>
            </div>`
          : nothing
      }
      ${seenPart(item, open, state, ctx, changed)}`,
      close,
    );
  });
}

/** Renders the gallery: the albums as tiles, the newest first, those with new pictures marked. */
export function renderGallery(
  view: GalleryView,
  children: readonly Child[],
  ctx: ViewContext,
  state: CardState,
  changed: () => void,
): TemplateResult {
  const { t } = ctx;
  return html`<section class="gallery" aria-label=${t("navGallery")}>
    ${view.errors.length > 0 && view.items.length === 0 ? apiError(view.errors[0], t) : nothing}
    ${view.loading ? loading(t) : nothing}
    ${
      !view.loading && view.items.length === 0 && view.errors.length === 0
        ? html`<p class="empty">${t("galleryNone")}</p>`
        : nothing
    }
    <ul class="gallery-albums">
      ${view.items.map((item) => {
        const key = `album|${String(item.album.id)}`;
        const [cover] = item.album.thumbnails;
        return html`<li>
          <button
            class="gallery-album ${item.fresh > 0 ? "is-new" : ""}"
            type="button"
            aria-haspopup="dialog"
            data-detail=${key}
            @click=${() => {
              openAlbum(item, children, state, key, changed);
            }}
          >
            <span class="gallery-cover"
              >${
                cover
                  ? html`<img src=${cover} alt="" loading="lazy" />`
                  : icon("mdi:image-multiple-outline", "gallery-none")
              }${
                item.fresh > 0
                  ? label(t("galleryNew", { n: item.fresh }), "warning gallery-badge")
                  : nothing
              }</span
            >
            <span class="gallery-title">${aula(item.album.title, ctx)}</span>
            ${
              item.day
                ? html`<span class="gallery-meta">${formatShortDate(item.day, ctx.language)}</span>`
                : nothing
            }
          </button>
        </li>`;
      })}
    </ul>
  </section>`;
}
