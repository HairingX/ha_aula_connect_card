/**
 * The gallery's template: the albums as tiles, an album's pictures and videos in its window, one
 * of them large, and marking the album's unseen pictures seen on its own button.
 *
 * @packageDocumentation
 */

import { ref } from "lit/directives/ref.js";
import { html, nothing, type TemplateResult } from "lit/html.js";

import { fetchAlbum, gone, markAlbumOpened, markAlbumSeen, markMediaShown } from "../core/api.ts";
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
import { byPerson, kindClass, kindTile } from "./kinds.ts";
import {
  leaveLook,
  newLook,
  picture,
  viewer,
  type Exhibit,
  type Fact,
  type Look,
} from "./viewer.ts";
import { head, modal } from "./window.ts";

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
  /** How the one shown large is looked at. */
  look: Look;
  /** Whether the next one is shown once the page on its way has come. */
  advance: boolean;
}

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
      open.gone = !open.found && gone(error);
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
    state.waiting.concerning({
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

// The album's picture or video on the whole screen, stepping through the album as it is read.
function large(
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
  // Past the last one read, the next page is read, once, and its first shown once it has come.
  const go = (to: number): void => {
    if (to < open.media.length) show(open, to, item, state);
    else if (!open.busy) {
      open.advance = true;
      readPage(item, open, state);
    }
  };
  const at = media.time ? instant(media.time) : undefined;
  // What Aula wrote is marked as Danish; the time and the children's names are the card's own.
  const facts: Fact[] = [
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
  const caption =
    tagged.length > 0 || media.description
      ? html`${
          tagged.length > 0
            ? html`<span class="gallery-tagged"
                >${minis(
                  tagged.map((child) => state.face(child)),
                  ctx,
                )}<span>${names(tagged, ctx)}</span></span
              >`
            : nothing
        }
        ${media.description ? html`<span>${aula(media.description, ctx)}</span>` : nothing}`
      : undefined;
  return viewer(
    exhibit(media),
    open.look,
    {
      what: t(media.video ? "galleryVideo" : "galleryPicture", { n: index + 1, total: open.total }),
      near: [open.media[index + 1]?.large, open.media[index - 1]?.large],
      previous:
        index > 0
          ? () => {
              go(index - 1);
            }
          : undefined,
      next:
        index < open.media.length - 1 || more
          ? () => {
              go(index + 1);
            }
          : undefined,
      back: () => {
        leave(open);
        state.stepBack(addressOf(item, undefined));
        state.requestUpdate();
      },
      backLabel: t("galleryBack"),
      facts,
      caption,
    },
    state,
    ctx,
  );
}

function exhibit(media: Media): Exhibit {
  return {
    id: String(media.id),
    video: media.video,
    alt: media.description ?? "",
    thumbnail: media.thumbnail,
    large: media.large,
    file: media.file,
    name: `aula-${String(media.id)}${media.video ? ".mp4" : ".jpg"}`,
  };
}

// Goes back from the picture shown large to the album's pictures.
function leave(open: AlbumWindow): void {
  // Left twice, by the button and by the step back it takes, it keeps the one shown.
  open.left = open.shown ?? open.left;
  open.shown = undefined;
  leaveLook(open.look);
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
    look: newLook(),
    advance: false,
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
    open.look.originals = was.look.originals;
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
  const shell = `${kindClass("gallery")} is-item`;
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      if (open.gone) {
        return modal(
          html`${head(t("addressTitle"), [], [], ctx, close, kindTile("gallery"))}
            <p class="window-note">${t("addressGone")}</p>`,
          close,
          "",
          shell,
        );
      }
      if (!open.found) {
        return modal(
          html`${head(
            open.item.album.title === "" ? t("navGallery") : aula(open.item.album.title, ctx),
            [],
            [],
            ctx,
            close,
            kindTile("gallery"),
          )}${pictures(open.item, open, state, ctx)}`,
          close,
          "",
          shell,
        );
      }
      const { item } = open;
      const { album } = item;
      const shown = open.shown === undefined ? undefined : open.media[open.shown];
      const at = album.time ? instant(album.time) : undefined;
      const day = item.day ?? (at ? dayOf(at, ctx.zone) : null);
      const meta = [
        ...(day ? [formatDay(day, ctx.language)] : []),
        ...(album.creator ? [byPerson(album.creator, album.creator_picture, ctx)] : []),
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
          ? large(shown, open.shown, open, item, children, state, ctx)
          : nothing;
      return html`${modal(
        html`${head(aula(album.title, ctx), meta, count, ctx, close, kindTile("gallery"))}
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
        "",
        shell,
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
 * the newest; it says so where Aula has none. `title` is its title, where it is known.
 */
export function openAlbumById(
  entry: Child,
  albumId: number,
  children: readonly Child[],
  state: CardState,
  key: string,
  changed: () => void,
  picture?: number,
  title = "",
): void {
  const album = {
    id: albumId,
    title,
    description: "",
    time: null,
    creator: null,
    creator_picture: null,
    thumbnails: [],
    unread: 0,
  };
  const item: GalleryItem = { album, day: null, unread: 0, entry, from: [] };
  openAlbum(item, children, state, key, changed, picture, false);
}

/**
 * Shows an album as a tile: its newest pictures, its title and day, and how many are unseen; of
 * one not read yet, what is known of it.
 */
export function albumTile(
  item: GalleryItem | { readonly title: string; readonly unread: number },
  ctx: ViewContext,
  key: string,
  open: () => void,
): TemplateResult {
  const whole = "album" in item ? item : undefined;
  const { thumbnails, title, creator, creator_picture } =
    "album" in item
      ? item.album
      : { thumbnails: [], title: item.title, creator: null, creator_picture: null };
  const about = [
    ...(creator ? [byPerson(creator, creator_picture, ctx)] : []),
    ...(whole?.day ? [formatShortDate(whole.day, ctx.language)] : []),
  ];
  // Three pictures tell more of an album than one; two would leave a hole.
  const covers = thumbnails.slice(0, thumbnails.length >= 3 ? 3 : 1);
  return html`<button
    class="gallery-album ${kindClass("gallery")} ${item.unread > 0 ? "is-unread" : ""}"
    type="button"
    aria-haspopup="dialog"
    data-detail=${key}
    @click=${open}
  >
    <span class="gallery-covers ${covers.length === 3 ? "is-several" : ""}"
      >${
        covers.length === 0
          ? html`<span class="gallery-cover"
              >${icon("mdi:image-multiple-outline", "gallery-none")}</span
            >`
          : covers.map((cover) => html`<span class="gallery-cover">${picture(cover)}</span>`)
      }</span
    >
    <span class="gallery-about">
      <span class="news-main"
        ><span class="gallery-title">${aula(title, ctx)}</span>${
          about.length > 0
            ? html`<span class="gallery-meta"
                >${about.map((part) => html`<span>${part}</span>`)}</span
              >`
            : nothing
        }</span
      >${
        item.unread > 0
          ? label(ctx.t("galleryUnread", { n: item.unread }), "gallery-badge")
          : nothing
      }
    </span>
  </button>`;
}

// The grey album tiles that hold the place of the albums while they come.
const SKELETONS = 6;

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
        return html`<li>
          ${albumTile(item, ctx, key, () => {
            openAlbum(item, children, state, key, changed);
          })}
        </li>`;
      })}
    </ul>
  </section>`;
}
