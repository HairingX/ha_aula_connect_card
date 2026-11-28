/**
 * The gallery's template: the albums as tiles, an album's pictures and videos in its window, one
 * of them large, and marking the album's new pictures seen on its own button.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { actionErrorText, fetchAlbum, markAlbumSeen } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import {
  dayOf,
  formatDate,
  formatDay,
  formatShortDate,
  formatTime,
  instant,
} from "../core/dates.ts";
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
  /** Whether the one shown large is shown at its own size. */
  zoomed: boolean;
  /** Whether the next one is shown once the page on its way has come. */
  advance: boolean;
  /** Whether what is over the picture is hidden, for the picture alone. */
  bare: boolean;
  /** Whether the picture's information is shown. */
  info: boolean;
  /** A first tap waiting for a second; undefined when none waits. */
  tapped: ReturnType<typeof setTimeout> | undefined;
}

/** How long a first tap waits for a second, in milliseconds. */
export const DOUBLE_TAP = 250;

/** How far a finger moves for a swipe, in pixels. */
const SWIPE = 50;

function readPage(item: GalleryItem, open: AlbumWindow, state: CardState): void {
  open.busy = true;
  open.error = undefined;
  state.requestUpdate();
  fetchAlbum(state.callWS, item.entry.entry_id, item.album.id, open.media.length).then(
    (page) => {
      const before = open.media.length;
      open.media = [...open.media, ...page.media];
      open.total = page.total;
      open.busy = false;
      if (open.advance && open.media.length > before) open.shown = before;
      open.advance = false;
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

// The file's name is the last part of its address, where it has one.
function fileName(url: string, media: Media): string {
  const path = new URL(url, "https://aula.invalid/").pathname;
  const last = decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
  return /\.[a-z0-9]{2,5}$/i.test(last)
    ? last
    : `aula-${String(media.id)}${media.video ? ".mp4" : ".jpg"}`;
}

/**
 * Saves a picture's or a video's file. Aula's storage may not let a page read it, as browsers keep
 * a page from reading another's files; then the file opens on its own, to be saved from there.
 */
export async function saveFile(url: string, name: string): Promise<void> {
  try {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(String(answer.status));
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await answer.blob());
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
  } catch {
    window.open(url, "_blank", "noopener");
  }
}

// The whole screen for one picture, as photo viewers have it: a tap shows or hides what is over
// it, a double tap shows it from its file at its own size to be moved about, a swipe to the side
// steps through the album and a swipe down closes it; its information on a tap of its own.
function viewer(
  media: Media,
  index: number,
  open: AlbumWindow,
  item: GalleryItem,
  children: readonly Child[],
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const tagged = children.filter((child) => media.children.includes(child.child_id));
  const more = open.media.length < open.total;
  const hasNext = index < open.media.length - 1 || more;
  // Past the last one read, the next page is read, once, and its first shown once it has come.
  const go = (to: number): void => {
    open.zoomed = false;
    if (to < open.media.length) open.shown = to;
    else if (!open.busy) {
      open.advance = true;
      readPage(item, open, state);
    }
    state.requestUpdate();
  };
  const back = (): void => {
    open.shown = undefined;
    open.zoomed = false;
    open.info = false;
    open.bare = false;
    if (document.fullscreenElement) void document.exitFullscreen();
    state.requestUpdate();
  };
  // A first tap waits for a second, as a double tap is not two taps.
  const tap = (): void => {
    if (open.tapped !== undefined) {
      clearTimeout(open.tapped);
      open.tapped = undefined;
      open.zoomed = !open.zoomed;
      state.requestUpdate();
      return;
    }
    open.tapped = setTimeout(() => {
      open.tapped = undefined;
      open.bare = !open.bare;
      state.requestUpdate();
    }, DOUBLE_TAP);
  };
  let start: { x: number; y: number } | undefined;
  const file = media.url;
  const picture = open.zoomed ? (file ?? media.large) : (media.large ?? file);
  const shown = picture ?? media.thumbnail;
  const what = t(media.video ? "galleryVideo" : "galleryPicture", {
    n: index + 1,
    total: open.total,
  });
  const at = media.time ? instant(media.time) : undefined;
  // What Aula wrote is marked as Danish; the time and the children's names are the card's own.
  const facts: [string, unknown][] = [
    [t("galleryInfoAlbum"), aula(item.album.title, ctx)],
    [t("galleryInfoTitle"), media.title && aula(media.title, ctx)],
    [t("galleryInfoDescription"), media.description && aula(media.description, ctx)],
    [
      t("galleryInfoAdded"),
      at &&
        `${formatDate(dayOf(at, ctx.zone), ctx.language)}, ${formatTime(at, ctx.language, ctx.zone, ctx.amPm)}`,
    ],
    [t("galleryInfoBy"), media.by && aula(media.by, ctx)],
    [t("galleryInfoTagged"), tagged.length > 0 && names(tagged, ctx)],
  ];
  return html`<dialog
    class="viewer ${open.bare ? "is-bare" : ""}"
    aria-label=${what}
    @cancel=${(event: Event) => {
      event.preventDefault();
      if (open.info) {
        open.info = false;
        state.requestUpdate();
      } else back();
    }}
    @keydown=${(event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && index > 0) go(index - 1);
      if (event.key === "ArrowRight" && hasNext) go(index + 1);
      if (event.key === "i") {
        open.info = !open.info;
        state.requestUpdate();
      }
    }}
  >
    <div
      class="viewer-stage ${open.zoomed ? "is-zoomed" : ""}"
      @click=${(event: Event) => {
        if (!(event.target instanceof HTMLVideoElement)) tap();
      }}
      @touchstart=${(event: TouchEvent) => {
        const touch = event.touches.length === 1 ? event.touches[0] : undefined;
        start = touch ? { x: touch.clientX, y: touch.clientY } : undefined;
      }}
      @touchend=${(event: TouchEvent) => {
        const end = event.changedTouches[0];
        if (open.zoomed || start === undefined || end === undefined) return;
        const across = end.clientX - start.x;
        const down = end.clientY - start.y;
        if (down > SWIPE * 2 && down > Math.abs(across)) back();
        else if (across > SWIPE && index > 0) go(index - 1);
        else if (across < -SWIPE && hasNext) go(index + 1);
      }}
    >
      ${
        media.video && media.url
          ? html`<video
              class="viewer-media"
              src=${media.url}
              poster=${media.large ?? media.thumbnail ?? nothing}
              controls
              playsinline
              preload="metadata"
            ></video>`
          : shown
            ? html`<img class="viewer-media" src=${shown} alt=${media.description ?? ""} />`
            : html`<p class="viewer-none">${t("galleryNoPicture")}</p>`
      }
    </div>
    <div class="viewer-bar">
      <span class="viewer-count">${what}</span>
      <button
        class="viewer-button ${open.info ? "is-on" : ""}"
        type="button"
        aria-label=${t("galleryInfo")}
        aria-pressed=${open.info ? "true" : "false"}
        @click=${() => {
          open.info = !open.info;
          state.requestUpdate();
        }}
      >
        ${icon("mdi:information-outline")}
      </button>
      ${
        file
          ? html`<button
              class="viewer-button"
              type="button"
              aria-label=${t("galleryDownload")}
              @click=${() => {
                void saveFile(file, fileName(file, media));
              }}
            >
              ${icon("mdi:download")}
            </button>`
          : nothing
      }
      ${
        document.fullscreenEnabled
          ? html`<button
              class="viewer-button"
              type="button"
              aria-label=${t("galleryFullscreen")}
              @click=${(event: Event) => {
                const dialog = (event.currentTarget as HTMLElement).closest("dialog");
                if (document.fullscreenElement) void document.exitFullscreen();
                else void dialog?.requestFullscreen();
              }}
            >
              ${icon("mdi:fullscreen")}
            </button>`
          : nothing
      }
      <button class="viewer-button" type="button" aria-label=${t("galleryBack")} @click=${back}>
        ${icon("mdi:close")}
      </button>
    </div>
    <button
      class="viewer-button viewer-step is-previous"
      type="button"
      aria-label=${t("galleryPrevious")}
      ?disabled=${index === 0}
      @click=${() => {
        go(index - 1);
      }}
    >
      ${icon("mdi:chevron-left")}
    </button>
    <button
      class="viewer-button viewer-step is-next"
      type="button"
      aria-label=${t("galleryNext")}
      ?disabled=${!hasNext}
      @click=${() => {
        go(index + 1);
      }}
    >
      ${icon("mdi:chevron-right")}
    </button>
    ${
      open.info
        ? html`<section class="viewer-info" aria-label=${t("galleryInfo")}>
            <dl class="viewer-facts">
              ${facts
                .filter(([, value]) => Boolean(value))
                .map(
                  ([term, value]) =>
                    html`<dt>${term}</dt>
                      <dd>${value}</dd>`,
                )}
            </dl>
          </section>`
        : tagged.length > 0 || media.description
          ? html`<p class="viewer-caption">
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
            </p>`
          : nothing
    }
  </dialog>`;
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
    zoomed: false,
    advance: false,
    bare: false,
    info: false,
    tapped: undefined,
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
      return viewer(shown, open.shown, open, item, children, state, ctx);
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
