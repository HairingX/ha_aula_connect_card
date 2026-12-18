/**
 * The gallery's template: the albums as tiles, an album's pictures and videos in its window, one
 * of them large, and marking the album's unseen pictures seen on its own button.
 *
 * @packageDocumentation
 */

import { keyed } from "lit/directives/keyed.js";
import { ref } from "lit/directives/ref.js";
import { html, nothing, type TemplateResult } from "lit/html.js";

import {
  errorCode,
  fetchAlbum,
  markAlbumOpened,
  markAlbumSeen,
  markMediaShown,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { onEntryForgotten } from "../core/feeds.ts";
import {
  dayOf,
  formatDate,
  formatDay,
  formatShortDate,
  formatTime,
  instant,
} from "../core/dates.ts";
import { safeLink } from "../core/rich.ts";
import type { Album, Child, Media } from "../core/types.ts";
import type { GalleryItem, GalleryView } from "../model/gallery.ts";
import type { Address } from "./address.ts";
import type { CardState } from "./card.ts";
import {
  apiError,
  aula,
  icon,
  label,
  loading,
  minis,
  names,
  listOf,
  refreshButton,
  type Refresh,
} from "./primitives.ts";
import { concerning } from "./waiting.ts";
import {
  held,
  follow,
  listedNotes,
  runEach,
  stepAfterError,
  stepFailure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  type Step,
} from "./outcome.ts";
import { head, modal } from "./window.ts";
import { transformOf, Zoom, type Hooks } from "./zoom.ts";

/** What an album's window holds while it is open. */
interface AlbumWindow {
  /** The album, as the list gives it or, opened by its id, as its first page tells it. */
  item: GalleryItem;
  /** Whether the album is known: it is listed, or its first page has told it. */
  found: boolean;
  /** Whether Aula has no album by the id it was opened by. */
  gone: boolean;
  /** The pictures and videos told seen, by their id. */
  told: Set<number>;
  /** The pictures and videos read so far, the newest first. */
  media: Media[];
  /** How many it has in all. */
  total: number;
  /** How many of its pages were read. */
  pages: number;
  /** Whether a page is on its way. */
  busy: boolean;
  /** Why the last page could not be read. */
  error: unknown;
  /** The one shown large, by its place among `media`; undefined for all of them. */
  shown: number | undefined;
  /** The one last shown large, to be brought into sight among the tiles once it is left. */
  left: number | undefined;
  /** Watches the foot of the tiles, to read the next page as it nears the screen. */
  foot: (element?: Element) => void;
  /** What watches the foot of the tiles, the last one rendered. */
  observer: IntersectionObserver | undefined;
  /** Marking the album's unseen pictures seen. */
  seen: Step;
  /** The logins that told Aula the album's pictures were seen. */
  readonly marked: Set<string>;
  /** The picture to show large once it is read, by its id; undefined for none. */
  wanted: number | undefined;
  /** How the one shown large is zoomed, and the fingers on it. */
  zoom: Zoom;
  /** Whether the next one is shown once the page on its way has come. */
  advance: boolean;
  /** Whether what is over the picture is hidden, for the picture alone. */
  bare: boolean;
  /** Whether the picture's information is shown. */
  info: boolean;
  /** The side the one shown came in from, as a class; empty for none. */
  entering: "" | "is-from-next" | "is-from-previous";
  /** The large pictures already asked for ahead of being shown. */
  preloaded: Set<string>;
  /** The pictures whose file has come, and stays in place of their large one, or could not be read, by their id. */
  originals: Map<number, "shown" | "failed">;
  /** The addresses of the pictures shown that have come, or could not be read. */
  loaded: Set<string>;
}

/** How far a finger moves for a swipe, in pixels. */
const SWIPE = 50;

/**
 * How long an album's pictures read are kept in memory, in milliseconds, from when its first page
 * was read: a video's link is Aula's, read then, which expires within the hour.
 */
export const ALBUM_KEPT_MS = 45 * 60 * 1000;

/** An album's window whose pictures were read, kept to be opened again. */
interface Read {
  /** When its first page was read. */
  readonly at: number;
  /** The window last opened with them. */
  open: AlbumWindow;
  /** The album as it was listed or read, but for its pictures unseen. */
  readonly album: string;
  /** How many of its pictures were unseen when they were read. */
  readonly listed: number;
  /** How many of its pictures are unseen, counted down as they are told seen here. */
  unread: number;
}

// The albums' windows whose pictures were read, by login and album: opened again while Aula's
// links still hold, and while the album is listed as it was, a window shows them at once, by the
// same addresses, as when Home Assistant makes the dashboard's cards anew after a lost connection.
// Memory only, as the pictures show other families' children too.
const read = new Map<string, Read>();

// The albums whose window is open on the page, by login and album, Aula told they were opened:
// a card made anew with the window open does not tell it again.
const showing = new Map<string, AlbumWindow>();

// The pictures told seen, by login and album, kept apart from the pictures read so that each is
// told once, as long as the page lasts.
const toldOf = new Map<string, Set<number>>();

function readKey(item: GalleryItem): string {
  return `${item.entry.entry_id}|${String(item.album.id)}`;
}

function listedAs(album: Album): string {
  return JSON.stringify({ ...album, unread: 0 });
}

// Forgets what Aula's links no longer hold.
function readNow(now: number): typeof read {
  for (const [key, kept] of read) if (now - kept.at >= ALBUM_KEPT_MS) read.delete(key);
  return read;
}

onEntryForgotten((entryId) => {
  for (const key of [...read.keys()]) if (key.startsWith(`${entryId}|`)) read.delete(key);
});

/** Forgets the albums' pictures read and told seen, as a page loaded anew does. */
export function forgetAlbums(): void {
  read.clear();
  toldOf.clear();
  showing.clear();
}

function readPage(item: GalleryItem, open: AlbumWindow, state: CardState): void {
  open.busy = true;
  open.error = undefined;
  state.requestUpdate();
  fetchAlbum(state.callWS, item.entry.entry_id, item.album.id, open.pages).then(
    (page) => {
      if (!open.found) {
        if (page.album === null) {
          open.gone = true;
          open.busy = false;
          state.requestUpdate();
          return;
        }
        const { unread } = page.album;
        open.item = { ...item, album: page.album, unread, from: unread > 0 ? [item.entry] : [] };
        open.found = true;
      }
      const before = open.media.length;
      open.media = [...open.media, ...page.media];
      open.pages += 1;
      // The last page, or a later one with nothing, as of an album changed meanwhile, ends it at
      // what was read, so that its foot does not ask Aula again and again.
      open.total =
        !page.more || (before > 0 && page.media.length === 0) ? open.media.length : page.total;
      open.busy = false;
      const now = Date.now();
      const kept = readNow(now).get(readKey(item));
      if (kept && before > 0) kept.open = open;
      else
        read.set(readKey(item), {
          at: now,
          open,
          album: listedAs(open.item.album),
          listed: open.item.unread,
          unread: open.item.unread,
        });
      if (open.advance && open.media.length > before) show(open, before, item, state);
      open.advance = false;
      if (open.wanted !== undefined) {
        const at = open.media.findIndex((media) => media.id === open.wanted);
        if (at < 0 && page.media.length > 0 && open.media.length < open.total) {
          readPage(item, open, state);
          return;
        }
        open.wanted = undefined;
        show(open, at < 0 ? undefined : at, item, state);
      }
      state.requestUpdate();
    },
    (error: unknown) => {
      open.gone = !open.found && errorCode(error) === "not_found";
      open.error = error;
      open.busy = false;
      state.requestUpdate();
    },
  );
}

// The logins that may tell Aula the album's pictures were seen: the one it is read through, and
// each whose guardian has not seen them.
function seeing(item: GalleryItem): Child[] {
  return [item.entry, ...item.from].filter(
    (entry, index, all) =>
      entry.allowed.includes("gallery_seen") &&
      all.findIndex((other) => other.entry_id === entry.entry_id) === index,
  );
}

// A picture shown large is told seen once, as Aula marks a picture shown; one already seen is not.
function told(open: AlbumWindow, index: number, state: CardState): void {
  const media = open.media[index];
  if (!media?.unread || open.told.has(media.id)) return;
  open.told.add(media.id);
  const logins = seeing(open.item);
  if (logins.length === 0) return;
  void Promise.allSettled(
    logins.map((entry) => markMediaShown(state.callWS, entry.entry_id, media.id)),
  ).then((answers) => {
    if (answers.some((answer) => answer.status === "fulfilled")) {
      open.media = open.media.map((each) =>
        each.id === media.id ? { ...each, unread: false } : each,
      );
      const kept = read.get(readKey(open.item));
      if (kept) kept.unread = Math.max(0, kept.unread - 1);
      state.requestUpdate();
    }
  });
}

// The address of the album's window, or of a picture in it.
function addressOf(item: GalleryItem, media: Media | undefined): Address {
  const album = String(item.album.id);
  return media
    ? { kind: "picture", ids: [album, String(media.id)] }
    : { kind: "album", ids: [album] };
}

// Shows one picture large, or with undefined all of them, and names it in the page's address: a
// picture opened by a tap on a step of its own, so that the back button closes it first.
function show(
  open: AlbumWindow,
  index: number | undefined,
  item: GalleryItem,
  state: CardState,
  step = false,
): void {
  open.shown = index;
  const media = index === undefined ? undefined : open.media[index];
  if (index !== undefined) told(open, index, state);
  state.readdress(addressOf(item, media), step);
}

function seenPart(
  item: GalleryItem,
  open: AlbumWindow,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): unknown {
  const step = open.seen;
  if (item.unread === 0 && !step.done) return nothing;
  const { t } = ctx;
  // The answer takes the button's place, so that the pictures under it do not move.
  if (step.done) {
    return html`<div class="gallery-seen">
        <p class="done-line">
          ${icon("mdi:check-circle-outline")}<span>${t("galleryMarkedSeen")}</span>
        </p>
      </div>
      ${stepAfterError(step, t("afterAlbumSeen"), t)}`;
  }
  const logins = item.from.filter((entry) => entry.allowed.includes("gallery_seen"));
  if (logins.length === 0) return nothing;
  // Its pictures read say they are unseen: they are read again when it is opened.
  const seen = (): void => {
    read.delete(readKey(item));
    open.media = open.media.map((media) => ({ ...media, unread: false }));
    changed();
  };
  follow(state, step);
  const listed = logins.flatMap((entry) =>
    concerning(state.waiting.list(), {
      commands: ["album/mark_seen"],
      entryId: entry.entry_id,
      about: (about) => about.album_id === item.album.id,
    }),
  );
  const go = whileOnline(state, WINDOW_WAIT);
  // Over the pictures, by how many of them are unseen, as the window is there for the pictures.
  return html`<div class="gallery-seen">
      <span class="gallery-seen-count"
        ><span class="gallery-dot" aria-hidden="true"></span>${t("galleryUnread", {
          n: item.unread,
        })}</span
      >
      <button
        class="text-button"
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
              send: (entry, callWS) => markAlbumSeen(callWS, entry.entry_id, item.album.id),
              sent: open.marked,
            },
            seen,
          );
        })}
      >
        ${icon("mdi:eye-check-outline")}<span
          >${step.busy ? t("sending") : t("galleryMarkSeen")}</span
        >
      </button>
    </div>
    ${stepFailure(state, step, ctx)} ${listedNotes(state, listed, ctx, step)}
    ${windowWait(state, t, step)}`;
}

function thumb(
  media: Media,
  index: number,
  open: AlbumWindow,
  item: GalleryItem,
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const what = ctx.t(media.video ? "galleryVideo" : "galleryPicture", {
    n: index + 1,
    total: open.total,
  });
  return html`<li>
    <button
      class="gallery-thumb ${media.unread ? "is-unread" : ""}"
      type="button"
      aria-label=${what}
      ${open.left === index ? ref(cameBack(open)) : nothing}
      @click=${() => {
        show(open, index, item, state, true);
        state.requestUpdate();
      }}
    >
      ${
        media.thumbnail
          ? picture(media.thumbnail)
          : icon(media.video ? "mdi:video-outline" : "mdi:image-outline", "gallery-none")
      }
      ${media.video ? icon("mdi:play-circle", "gallery-play") : nothing}
      ${media.unread ? html`<span class="gallery-dot" aria-hidden="true"></span>` : nothing}
    </button>
  </li>`;
}

// The tile of the picture last shown large has the focus, and is in sight, once the picture is left:
// after the render, as the picture's own window still stands over it while it renders.
function cameBack(open: AlbumWindow): (element: Element | undefined) => void {
  return (element) => {
    if (!(element instanceof HTMLElement)) return;
    open.left = undefined;
    queueMicrotask(() => {
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: "nearest" });
    });
  };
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
 * a page from reading another's files; then the file opens on its own, to be saved from there,
 * where its address is one of the web, an email address or a phone number.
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
    const safe = safeLink(url);
    if (safe !== undefined) window.open(safe, "_blank", "noopener");
  }
}

// The whole screen for one picture, as photo viewers have it: a tap shows or hides what is over
// it, two fingers or a double tap zoom it, a swipe to the side steps through the album, following
// the finger, a swipe up shows its information and a swipe down closes that, or the picture.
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
    open.zoom.reset();
    open.entering = to < index ? "is-from-previous" : "is-from-next";
    if (to < open.media.length) show(open, to, item, state);
    else if (!open.busy) {
      open.advance = true;
      readPage(item, open, state);
    }
    state.requestUpdate();
  };
  const back = (): void => {
    leave(open);
    state.stepBack(addressOf(item, undefined));
    state.requestUpdate();
  };
  const showInfo = (shown: boolean): void => {
    open.info = shown;
    state.requestUpdate();
  };
  const hooks: Hooks = {
    tap: () => {
      open.bare = !open.bare;
      state.requestUpdate();
    },
    swipe: (across, down) => {
      if (Math.abs(down) > Math.abs(across)) {
        if (down > SWIPE * 2) {
          if (open.info) showInfo(false);
          else back();
        } else if (down < -SWIPE) showInfo(true);
      } else if (across > SWIPE && index > 0) go(index - 1);
      else if (across < -SWIPE && hasNext) go(index + 1);
    },
    settled: () => {
      state.requestUpdate();
    },
  };
  const { zoom } = open;
  zoom.hooks = hooks;
  const file = media.url;
  // Zoomed, the picture's file shows more of it than the large picture made for the screen; once it
  // has come, it stays, and where it could not be read, the large one stands in.
  const original =
    !file || media.video
      ? undefined
      : media.large === null || media.large === file
        ? "shown"
        : (open.originals.get(media.id) ?? "none");
  const picture =
    (zoom.zoomed && original !== "failed") || original === "shown"
      ? (file ?? media.large)
      : (media.large ?? file);
  const shown = picture ?? media.thumbnail;
  // The tile's picture stands in while the large one comes.
  const standIn =
    media.thumbnail && shown !== media.thumbnail
      ? `background-image: url(${JSON.stringify(media.thumbnail)})`
      : "";
  const moved = transformOf(zoom.view);
  const style = [standIn, moved && `transform: ${moved}`].filter(Boolean).join("; ") || nothing;
  for (const near of [open.media[index + 1], open.media[index - 1]]) {
    const url = near?.large;
    if (url && !open.preloaded.has(url)) {
      open.preloaded.add(url);
      new Image().src = url;
    }
  }
  const what = t(media.video ? "galleryVideo" : "galleryPicture", {
    n: index + 1,
    total: open.total,
  });
  // A wheel turns over the tile's picture standing in until the one shown has come.
  const coming = !media.video && typeof shown === "string" && !open.loaded.has(shown);
  const settle = (src: string, how: "shown" | "failed"): void => {
    open.loaded.add(src);
    if (src === file && open.originals.get(media.id) !== "shown") open.originals.set(media.id, how);
    state.requestUpdate();
  };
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
    [
      t("galleryInfoTagged"),
      media.tagged.length > 0
        ? aula(listOf(media.tagged, ctx), ctx)
        : tagged.length > 0 && names(tagged, ctx),
    ],
  ];
  return html`<dialog
    class="viewer ${open.bare ? "is-bare" : ""} ${open.info ? "is-info" : ""}"
    aria-label=${what}
    @cancel=${(event: Event) => {
      event.preventDefault();
      if (open.info) showInfo(false);
      else back();
    }}
    @keydown=${(event: KeyboardEvent) => {
      if (event.key === "ArrowLeft" && index > 0) go(index - 1);
      if (event.key === "ArrowRight" && hasNext) go(index + 1);
      if (event.key === "i") showInfo(!open.info);
    }}
  >
    <div
      class="viewer-stage ${zoom.zoomed ? "is-zoomed" : ""}"
      @pointerdown=${(event: PointerEvent) => {
        zoom.down(event, hooks);
      }}
      @pointermove=${(event: PointerEvent) => {
        zoom.move(event);
      }}
      @pointerup=${(event: PointerEvent) => {
        zoom.up(event, hooks);
      }}
      @pointercancel=${(event: PointerEvent) => {
        zoom.up(event, hooks, true);
      }}
      @lostpointercapture=${(event: PointerEvent) => {
        zoom.up(event, hooks, true);
      }}
      @gesturestart=${(event: Event) => {
        zoom.gesture(event, hooks);
      }}
      @gesturechange=${(event: Event) => {
        zoom.gesture(event, hooks);
      }}
      @gestureend=${(event: Event) => {
        zoom.gesture(event, hooks);
      }}
      ${ref(zoom.watch)}
      @wheel=${(event: WheelEvent) => {
        zoom.wheel(event, hooks);
      }}
    >
      ${keyed(
        media.id,
        media.video && media.url
          ? html`<video
              class="viewer-media ${open.entering}"
              src=${media.url}
              poster=${media.large ?? media.thumbnail ?? nothing}
              controls
              playsinline
              preload="metadata"
            ></video>`
          : shown
            ? html`<img
                class="viewer-media ${open.entering}"
                src=${shown}
                alt=${media.description ?? ""}
                draggable="false"
                style=${style}
                @load=${() => {
                  settle(shown, "shown");
                }}
                @error=${() => {
                  settle(shown, "failed");
                }}
              />`
            : html`<p class="viewer-none">${t("galleryNoPicture")}</p>`,
      )}
    </div>
    <div class="viewer-bar">
      <button class="viewer-button" type="button" aria-label=${t("galleryBack")} @click=${back}>
        ${icon("mdi:arrow-left")}
      </button>
      <span class="viewer-count">${what}</span>
      <button
        class="viewer-button ${open.info ? "is-on" : ""}"
        type="button"
        aria-label=${t("galleryInfo")}
        aria-pressed=${open.info ? "true" : "false"}
        @click=${() => {
          showInfo(!open.info);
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
        ? html`<section class="viewer-info" aria-labelledby="viewer-info-title">
            <header class="viewer-info-head">
              <h2 id="viewer-info-title">${t("galleryInfo")}</h2>
              <button
                class="viewer-button"
                type="button"
                aria-label=${t("close")}
                @click=${() => {
                  showInfo(false);
                }}
              >
                ${icon("mdi:close")}
              </button>
            </header>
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
    ${coming ? html`<span class="viewer-spinner" aria-hidden="true"></span>` : nothing}
    <span class="sr" role="status">${coming ? t("galleryPictureLoading") : ""}</span>
  </dialog>`;
}

// Goes back from the picture shown large to the album's pictures.
function leave(open: AlbumWindow): void {
  // Left twice, by the button and by the step back it takes, it keeps the one shown.
  open.left = open.shown ?? open.left;
  open.shown = undefined;
  open.zoom.reset();
  open.info = false;
  open.bare = false;
  open.entering = "";
  if (document.fullscreenElement) void document.exitFullscreen();
}

// About a screen ahead, so that the next page has come before the pictures run out.
const AHEAD = "0px 0px 100% 0px";

// Each render of the foot is a new element, watched anew, so that a page too short to fill the
// screen is followed by the next at once.
function watchFoot(open: AlbumWindow, state: CardState, element: Element | undefined): void {
  open.observer?.disconnect();
  if (!element) return;
  // Once the foot is in its window, which scrolls by itself, so that the margin reaches ahead in
  // it: the page's edges would not.
  queueMicrotask(() => {
    open.observer = new IntersectionObserver(
      (entries) => {
        // What the browser tells may come after the page did, or after the last.
        const more = !open.busy && open.error === undefined && open.media.length < open.total;
        if (more && entries.some((entry) => entry.isIntersecting)) readPage(open.item, open, state);
      },
      { root: element.closest("dialog"), rootMargin: AHEAD },
    );
    open.observer.observe(element);
  });
}

/** The most pictures a page of an album holds, as Aula Connect answers. */
const PAGE = 12;

// The album's pictures as tiles. While a page comes, grey tiles stand where it will be, so that the
// window has its size before the pictures do, and a screen reader is told; where the pictures
// could not be read, the window says why and offers to read them again.
function pictures(
  item: GalleryItem,
  open: AlbumWindow,
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const read = open.media.length;
  const coming = !open.busy ? 0 : read === 0 ? PAGE : Math.min(open.total - read, PAGE);
  return html`<ul class="gallery-grid" aria-busy=${open.busy ? "true" : "false"}>
      ${open.media.map((media, index) => thumb(media, index, open, item, state, ctx))}
      ${Array.from(
        { length: coming },
        () => html`<li class="gallery-slot" aria-hidden="true"></li>`,
      )}
    </ul>
    <p class="sr" role="status">${open.busy ? t("loading") : ""}</p>
    ${
      open.error === undefined
        ? nothing
        : html`${apiError(open.error, t)}${refreshButton(
            {
              busy: false,
              run: () => {
                readPage(item, open, state);
              },
            },
            t,
          )}`
    }`;
}

/**
 * Opens an album's window: its pictures and videos as tiles, read a page at a time, one of them
 * large on a tap, and the button that marks its unseen pictures seen; where the login allows it,
 * Aula is told the album was opened, and each unseen picture opened was seen. `key` is the
 * opening button's `data-detail`; `changed` is called once they are marked. An album not `found`
 * in the list is told by its first page, and the window says so where Aula has none by its id.
 */
export function openAlbum(
  item: GalleryItem,
  children: readonly Child[],
  state: CardState,
  key: string,
  changed: () => void,
  picture?: number,
  found = true,
): void {
  const open: AlbumWindow = {
    item,
    found,
    gone: false,
    told: new Set(),
    media: [],
    total: 0,
    pages: 0,
    busy: false,
    error: undefined,
    shown: undefined,
    left: undefined,
    foot: (element) => {
      watchFoot(open, state, element);
    },
    observer: undefined,
    seen: { busy: false, error: undefined, done: false },
    marked: new Set(),
    zoom: new Zoom(),
    advance: false,
    bare: false,
    info: false,
    entering: "",
    preloaded: new Set(),
    originals: new Map(),
    loaded: new Set(),
    wanted: picture,
  };
  const albumKey = readKey(item);
  open.told = toldOf.get(albumKey) ?? open.told;
  toldOf.set(albumKey, open.told);
  const known = readNow(Date.now()).get(albumKey);
  // Listed otherwise than when its pictures were read, as with pictures added or seen elsewhere,
  // the album is read again; a list that does not yet count the pictures told seen here is not
  // otherwise.
  const kept =
    known &&
    (!found ||
      (known.album === listedAs(item.album) &&
        item.unread >= known.unread &&
        item.unread <= known.listed))
      ? known
      : undefined;
  if (kept) {
    const was = kept.open;
    open.media = was.media;
    open.total = was.total;
    open.pages = was.pages;
    open.originals = was.originals;
    if (!found) open.item = was.item;
    open.found = true;
    kept.open = open;
  } else {
    read.delete(albumKey);
    readPage(item, open, state);
  }
  // Opening an album deletes its own notifications, as Aula does: when the user opens it.
  if (!showing.has(albumKey)) {
    for (const entry of seeing(item)) {
      markAlbumOpened(state.callWS, entry.entry_id, item.album.id).catch(() => undefined);
    }
  }
  showing.set(albumKey, open);
  const album = String(item.album.id);
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      if (open.gone) {
        return modal(
          html`${head(t("addressTitle"), [], [], ctx, close)}
            <p class="window-note">${t("addressGone")}</p>`,
          close,
        );
      }
      if (!open.found) {
        return modal(
          html`${head(t("navGallery"), [], [], ctx, close)}${pictures(open.item, open, state, ctx)}`,
          close,
        );
      }
      const { item } = open;
      const { album } = item;
      const shown = open.shown === undefined ? undefined : open.media[open.shown];
      const at = album.time ? instant(album.time) : undefined;
      const day = item.day ?? (at ? dayOf(at, ctx.zone) : null);
      const meta = [
        ...(day ? [formatDay(day, ctx.language)] : []),
        ...(album.creator ? [aula(album.creator, ctx)] : []),
      ];
      // Until the first page tells how many pictures it has, or where it could not be read, a grey
      // label holds the count's place.
      const count =
        open.total > 0
          ? [label(t(open.total === 1 ? "galleryOne" : "galleryCount", { n: open.total }))]
          : open.busy || open.error !== undefined
            ? [label(nothing, "gallery-count-slot")]
            : [];
      // The picture stands over the album's window rather than in its place, so that the album
      // keeps where it was scrolled to.
      const over =
        shown && open.shown !== undefined
          ? viewer(shown, open.shown, open, item, children, state, ctx)
          : nothing;
      return html`${modal(
        html`${head(aula(album.title, ctx), meta, count, ctx, close)}
        ${album.description ? html`<p class="news-text">${aula(album.description, ctx)}</p>` : nothing}
        ${seenPart(item, open, state, ctx, changed)} ${pictures(item, open, state, ctx)}
        ${
          !open.busy && open.error === undefined && open.media.length === 0
            ? html`<p class="empty">${t("galleryEmpty")}</p>`
            : nothing
        }
        ${
          !open.busy &&
          open.error === undefined &&
          open.media.length > 0 &&
          open.media.length < open.total
            ? html`<div class="gallery-foot" aria-hidden="true" ${ref(open.foot)}></div>`
            : nothing
        }`,
        close,
      )}${over}`;
    },
    picture === undefined
      ? { kind: "album", ids: [album] }
      : { kind: "picture", ids: [album, String(picture)] },
    // The back and forward buttons go between the album's pictures and one of them.
    (address) => {
      if (address?.ids[0] !== album) return false;
      if (address.kind === "album") {
        leave(open);
        return true;
      }
      const at = open.media.findIndex((media) => String(media.id) === address.ids[1]);
      if (address.kind !== "picture" || at < 0) return false;
      open.shown = at;
      told(open, at, state);
      return true;
    },
    () => {
      open.observer?.disconnect();
      if (showing.get(albumKey) === open) showing.delete(albumKey);
    },
  );
  if (kept && picture !== undefined) {
    const at = open.media.findIndex((media) => media.id === picture);
    if (at < 0 && open.media.length < open.total) {
      readPage(open.item, open, state);
      return;
    }
    open.wanted = undefined;
    show(open, at < 0 ? undefined : at, open.item, state);
  }
}

/**
 * Opens the window of an album by its id alone, read through a login, as for one no longer among
 * the newest; it says so where Aula has none.
 */
export function openAlbumById(
  entry: Child,
  albumId: number,
  children: readonly Child[],
  state: CardState,
  key: string,
  changed: () => void,
  picture?: number,
): void {
  const album = {
    id: albumId,
    title: "",
    description: "",
    time: null,
    creator: null,
    thumbnails: [],
    unread: 0,
  };
  const item: GalleryItem = { album, day: null, unread: 0, entry, from: [] };
  openAlbum(item, children, state, key, changed, picture, false);
}

// The grey album tiles that hold the place of the albums while they come.
const SKELETONS = 6;

// Marks a picture once it came or failed, so that the grey box under it stops shimmering.
function settle(event: Event): void {
  (event.currentTarget as HTMLElement).dataset.loaded = event.type === "load" ? "loaded" : "failed";
}

// A picture of a tile, read only once it comes near the screen.
function picture(src: string): TemplateResult {
  return html`<img src=${src} alt="" loading="lazy" @load=${settle} @error=${settle} />`;
}

/** Renders the gallery: the albums as tiles, the newest first, those with unseen pictures marked. */
export function renderGallery(
  view: GalleryView,
  children: readonly Child[],
  ctx: ViewContext,
  state: CardState,
  changed: () => void,
  refresh: Refresh,
): TemplateResult {
  const { t } = ctx;
  return html`<section class="gallery" aria-label=${t("navGallery")}>
    ${refreshButton(refresh, t)}
    ${view.errors.length > 0 && view.items.length === 0 ? apiError(view.errors[0], t) : nothing}
    ${view.loading ? loading(t) : nothing}
    ${
      view.loading && view.items.length === 0
        ? html`<ul class="gallery-albums" aria-hidden="true">
            ${Array.from(
              { length: SKELETONS },
              () =>
                html`<li class="gallery-album">
                  <span class="gallery-cover gallery-skeleton"></span
                  ><span class="gallery-skeleton gallery-skeleton-line"></span>
                </li>`,
            )}
          </ul>`
        : nothing
    }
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
            class="gallery-album ${item.unread > 0 ? "is-unread" : ""}"
            type="button"
            aria-haspopup="dialog"
            data-detail=${key}
            @click=${() => {
              openAlbum(item, children, state, key, changed);
            }}
          >
            <span class="gallery-cover"
              >${cover ? picture(cover) : icon("mdi:image-multiple-outline", "gallery-none")}${
                item.unread > 0
                  ? label(t("galleryUnread", { n: item.unread }), "warning gallery-badge")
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
