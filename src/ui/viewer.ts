/**
 * The viewer: one picture, video or document on the whole screen, as photo viewers have it, with
 * the way back, what it is, and its file to save over it.
 *
 * @packageDocumentation
 */

import { keyed } from "lit/directives/keyed.js";
import { ref } from "lit/directives/ref.js";
import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { CardState } from "./card.ts";
import { controlsOf, newFilm, play, videoOf, withVideo, type Film } from "./player.ts";
import { icon } from "./primitives.ts";
import { transformOf, Zoom, type Hooks } from "./zoom.ts";

/** A picture or a video to look at, every address of it Home Assistant's own. */
export interface Exhibit {
  /** What tells it from the others it is looked at among. */
  readonly id: string;
  /** Whether it is a video. */
  readonly video: boolean;
  /** What it shows, for one who does not see it; empty where nothing says. */
  readonly alt: string;
  /** A picture of it at the size of a tile, which stands in while a larger one comes. */
  readonly thumbnail: string | null;
  /** A picture of it at the size of a screen; for a video, a still. */
  readonly large: string | null;
  /** Its file: the picture in full, or the video. */
  readonly file: string | null;
  /** The name its file is saved under, where the file's own answer gives none. */
  readonly name: string;
}

/** How what is on the whole screen is looked at, kept across renders. */
export interface Look {
  /** How the picture is zoomed, and the fingers on it. */
  readonly zoom: Zoom;
  /** Whether what is over the picture is hidden, for the picture alone. */
  bare: boolean;
  /** Whether the picture's information is shown. */
  info: boolean;
  /** Whether a video or a sound plays. */
  playing: boolean;
  /** How far the video shown has come. */
  film: Film;
  /** The side the one shown came in from, as a class; empty for none. */
  entering: "" | "is-from-next" | "is-from-previous";
  /** The large pictures already asked for ahead of being shown. */
  readonly preloaded: Set<string>;
  /** The files that have come, and stay in place of their large picture, or could not be shown, by id. */
  originals: Map<string, "shown" | "failed">;
  /** The addresses of the pictures shown that have come, or could not be read. */
  readonly loaded: Set<string>;
}

/** A line of a picture's information: what it is, and what it says; a line saying nothing is left out. */
export type Fact = readonly [term: string, value: unknown];

/** What is around the one looked at. */
export interface Around {
  /** Which one it is, among how many. */
  readonly what: string;
  /** The large pictures of those beside it, read ahead of being shown. */
  readonly near: readonly (string | null | undefined)[];
  /** Goes to the one before; undefined for the first. */
  readonly previous: (() => void) | undefined;
  /** Goes to the next; undefined for the last. */
  readonly next: (() => void) | undefined;
  /** Goes back to where it was opened from. */
  readonly back: () => void;
  /** Where that is. */
  readonly backLabel: string;
  /** Its information; none for one nothing is told of. */
  readonly facts: readonly Fact[];
  /** What stands under it; undefined for nothing. */
  readonly caption: unknown;
}

/** How far a finger moves for a swipe, in pixels. */
const SWIPE = 50;

/** Returns how one is looked at as it is opened. */
export function newLook(): Look {
  return {
    zoom: new Zoom(),
    bare: false,
    info: false,
    playing: false,
    film: newFilm(),
    entering: "",
    preloaded: new Set(),
    originals: new Map(),
    loaded: new Set(),
  };
}

/** Sets a look back as the viewer is left, keeping what was read; it leaves the full screen too. */
export function leaveLook(look: Look): void {
  look.zoom.reset();
  look.info = false;
  look.bare = false;
  look.playing = false;
  look.film = newFilm();
  look.entering = "";
  if (document.fullscreenElement) void document.exitFullscreen();
}

// Marks a picture once it came or failed, so that the grey box under it stops shimmering.
function settle(event: Event): void {
  (event.currentTarget as HTMLElement).dataset.loaded = event.type === "load" ? "loaded" : "failed";
}

/** Shows a picture of a tile, read only once it comes near the screen. */
export function picture(src: string): TemplateResult {
  return html`<img src=${src} alt="" loading="lazy" @load=${settle} @error=${settle} />`;
}

/** Shows the button that saves a file, at Home Assistant's own address, on the device. */
export function saveButton(
  file: string,
  name: string,
  ctx: ViewContext,
  look = "viewer-button",
): TemplateResult {
  return html`<a
    class=${look}
    href=${file}
    download=${name}
    aria-label=${`${ctx.t("galleryDownload")}: ${name}`}
    title=${ctx.t("galleryDownload")}
    >${icon("mdi:download")}</a
  >`;
}

/** Shows the bar over what is on the whole screen: the way back, what it is, and `buttons`. */
export function viewerBar(
  what: unknown,
  back: () => void,
  backLabel: string,
  buttons: unknown,
): TemplateResult {
  return html`<div class="viewer-bar">
    <button class="viewer-button" type="button" aria-label=${backLabel} @click=${back}>
      ${icon("mdi:arrow-left")}
    </button>
    <span class="viewer-count">${what}</span>
    ${buttons}
  </div>`;
}

function step(
  look: Look,
  go: (() => void) | undefined,
  from: "is-from-next" | "is-from-previous",
  state: CardState,
): void {
  if (!go) return;
  look.zoom.reset();
  // What a video hid as it played is shown again for the one stepped to.
  if (look.playing) look.bare = false;
  look.playing = false;
  look.film = newFilm(look.film.muted);
  look.entering = from;
  go();
  state.requestUpdate();
}

/**
 * Shows a picture or a video on the whole screen: a tap shows or hides what is over it, two
 * fingers or a double tap zoom it, a swipe to the side steps to the one beside it, following the
 * finger, a swipe up shows its information and a swipe down closes that, or the picture. A tap
 * plays a video, and shows or hides what is over it while it plays; the window stays open
 * meanwhile.
 */
export function viewer(
  item: Exhibit,
  look: Look,
  around: Around,
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const { zoom } = look;
  const { file } = item;
  const { what, back } = around;
  const facts = around.facts.filter(([, value]) => Boolean(value));
  const previous = (): void => {
    step(look, around.previous, "is-from-previous", state);
  };
  const next = (): void => {
    step(look, around.next, "is-from-next", state);
  };
  const showInfo = (shown: boolean): void => {
    look.info = shown && facts.length > 0;
    state.requestUpdate();
  };
  const failed = look.originals.get(item.id) === "failed";
  const film = item.video && file !== null && !failed;
  const hooks: Hooks = {
    tap: () => {
      // The click that follows plays it.
      if (film && !look.playing) return;
      look.bare = !look.bare;
      state.requestUpdate();
    },
    swipe: (across, down) => {
      if (Math.abs(down) > Math.abs(across)) {
        if (down > SWIPE * 2) {
          if (look.info) showInfo(false);
          else back();
        } else if (down < -SWIPE) showInfo(true);
      } else if (across > SWIPE) previous();
      else if (across < -SWIPE) next();
    },
    settled: () => {
      state.requestUpdate();
    },
  };
  zoom.hooks = hooks;
  if (look.playing) state.keep();
  // Zoomed, the picture's file shows more of it than the large picture made for the screen; once it
  // has come, it stays, and where it could not be read, a smaller one stands in.
  const original =
    !failed &&
    (item.large === null || item.large === file || look.originals.get(item.id) === "shown");
  const shown = failed
    ? (item.large ?? item.thumbnail)
    : original || zoom.zoomed
      ? (file ?? item.large ?? item.thumbnail)
      : item.large;
  // The tile's picture stands in while the large one comes.
  const standIn =
    item.thumbnail && shown !== item.thumbnail
      ? `background-image: url(${JSON.stringify(item.thumbnail)})`
      : "";
  const moved = transformOf(zoom.view);
  const style = [standIn, moved && `transform: ${moved}`].filter(Boolean).join("; ") || nothing;
  for (const url of around.near) {
    if (url && !look.preloaded.has(url)) {
      look.preloaded.add(url);
      new Image().src = url;
    }
  }
  // A wheel turns over the tile's picture standing in until the one shown has come.
  const coming = item.video ? look.film.waiting : shown !== null && !look.loaded.has(shown);
  const came = (src: string, how: "shown" | "failed"): void => {
    look.loaded.add(src);
    if (src === file && look.originals.get(item.id) !== "shown") look.originals.set(item.id, how);
    state.requestUpdate();
  };
  let stage: TemplateResult;
  if (film) {
    stage = videoOf(
      file,
      item.large ?? item.thumbnail,
      look.entering,
      look,
      () => {
        look.film.waiting = false;
        came(file, "failed");
      },
      state,
    );
  } else if (shown !== null && !(item.video && failed)) {
    stage = html`<img
      class="viewer-media ${look.entering}"
      src=${shown}
      alt=${item.alt}
      draggable="false"
      style=${style}
      @load=${() => {
        came(shown, "shown");
      }}
      @error=${() => {
        came(shown, "failed");
      }}
    />`;
  } else {
    stage = html`<p class="viewer-none">${t(file ? "viewerCannotShow" : "galleryNoPicture")}</p>`;
  }
  return html`<dialog
    class="viewer ${look.bare ? "is-bare" : ""} ${look.info ? "is-info" : ""}"
    aria-label=${what}
    @cancel=${(event: Event) => {
      event.preventDefault();
      if (look.info) showInfo(false);
      else back();
    }}
    @keydown=${(event: KeyboardEvent) => {
      // The arrow keys move in a video from its slider.
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === "ArrowLeft") previous();
      if (event.key === "ArrowRight") next();
      if (event.key === "i") showInfo(!look.info);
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
      @click=${(event: MouseEvent) => {
        if (!film || look.playing || zoom.dragged) return;
        withVideo(event, (video) => {
          look.bare = true;
          play(video, look, state);
        });
      }}
      ${ref(zoom.watch)}
      @wheel=${(event: WheelEvent) => {
        zoom.wheel(event, hooks);
      }}
    >
      ${keyed(item.id, stage)}
    </div>
    ${viewerBar(
      what,
      back,
      around.backLabel,
      html`${
        facts.length > 0
          ? html`<button
              class="viewer-button ${look.info ? "is-on" : ""}"
              type="button"
              aria-label=${t("galleryInfo")}
              aria-pressed=${look.info ? "true" : "false"}
              @click=${() => {
                showInfo(!look.info);
              }}
            >
              ${icon("mdi:information-outline")}
            </button>`
          : nothing
      }
      ${file ? saveButton(file, item.name, ctx) : nothing}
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
      }`,
    )}
    <button
      class="viewer-button viewer-step is-previous"
      type="button"
      aria-label=${t("galleryPrevious")}
      ?disabled=${around.previous === undefined}
      @click=${previous}
    >
      ${icon("mdi:chevron-left")}
    </button>
    <button
      class="viewer-button viewer-step is-next"
      type="button"
      aria-label=${t("galleryNext")}
      ?disabled=${around.next === undefined}
      @click=${next}
    >
      ${icon("mdi:chevron-right")}
    </button>
    ${
      look.info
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
              ${facts.map(
                ([term, value]) =>
                  html`<dt>${term}</dt>
                    <dd>${value}</dd>`,
              )}
            </dl>
          </section>`
        : around.caption === undefined && !film
          ? nothing
          : html`<div class="viewer-caption">
              ${film ? controlsOf(look, state, ctx) : nothing} ${around.caption}
            </div>`
    }
    ${coming ? html`<span class="viewer-spinner" aria-hidden="true"></span>` : nothing}
    <span class="sr" role="status"
      >${coming ? t(item.video ? "playerLoading" : "galleryPictureLoading") : ""}</span
    >
  </dialog>`;
}
