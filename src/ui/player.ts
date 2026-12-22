/**
 * A video on the whole screen with controls of the cards' own: a browser's own take every touch
 * on the video, so that no finger could swipe past it.
 *
 * @packageDocumentation
 */

import { live } from "lit/directives/live.js";
import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { CardState } from "./card.ts";
import { icon } from "./primitives.ts";

/** How far a video has come. */
export interface Film {
  /** Where it is, in seconds. */
  time: number;
  /** How long it is, in seconds; 0 until it is known. */
  length: number;
  /** Whether it waits for more of its file. */
  waiting: boolean;
  /** Whether its sound is off. */
  muted: boolean;
}

/** What a video and its controls share with the viewer around them. */
export interface Screen {
  /** Whether it plays. */
  playing: boolean;
  /** Whether what is over it is hidden. */
  bare: boolean;
  /** How far it has come. */
  film: Film;
}

/** Returns a video not yet played. */
export function newFilm(muted = false): Film {
  return { time: 0, length: 0, waiting: false, muted };
}

function clock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60))}:${String(whole % 60).padStart(2, "0")}`;
}

/** Does something with the video in the window an event came from, where it shows one. */
export function withVideo(event: Event, act: (video: HTMLVideoElement) => void): void {
  const video = (event.currentTarget as Element).closest("dialog")?.querySelector("video");
  if (video) act(video);
}

/**
 * Plays a video, turning a wheel until enough of it has come. It must be called as the
 * user's own click is told, as a browser plays no sound otherwise.
 */
export function play(video: HTMLVideoElement, screen: Screen, state: CardState): void {
  const { film } = screen;
  film.waiting = video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
  state.requestUpdate();
  video.play().catch(() => {
    film.waiting = false;
    state.requestUpdate();
  });
}

/** Shows a video, with a sign in its middle that a tap plays it; `failed` is told where it cannot be. */
export function videoOf(
  file: string,
  poster: string | null,
  entering: string,
  screen: Screen,
  failed: () => void,
  state: CardState,
): TemplateResult {
  const { film } = screen;
  const told = (event: Event): void => {
    const video = event.currentTarget as HTMLVideoElement;
    // One stepped away from pauses as it goes, when another is already shown.
    if (!video.isConnected) return;
    film.time = video.currentTime;
    film.length = Number.isFinite(video.duration) ? video.duration : 0;
    film.waiting = event.type === "waiting";
    if (event.type === "play") screen.playing = true;
    if (event.type === "pause" || event.type === "ended") {
      screen.playing = false;
      screen.bare = false;
    }
    state.requestUpdate();
  };
  return html`<div class="viewer-media ${entering}">
    <video
      src=${file}
      poster=${poster ?? nothing}
      playsinline
      preload="metadata"
      .muted=${film.muted}
      @play=${told}
      @playing=${told}
      @pause=${told}
      @ended=${told}
      @waiting=${told}
      @timeupdate=${told}
      @durationchange=${told}
      @error=${failed}
    ></video>
    ${
      screen.playing || film.waiting
        ? nothing
        : html`<span class="viewer-play" aria-hidden="true">${icon("mdi:play")}</span>`
    }
  </div>`;
}

/** Shows a video's controls: to play and pause it, to move in it, and to turn its sound off. */
export function controlsOf(screen: Screen, state: CardState, ctx: ViewContext): TemplateResult {
  const { t } = ctx;
  const { film, playing } = screen;
  return html`<div class="viewer-controls">
    <button
      class="viewer-button"
      type="button"
      aria-label=${t(playing ? "playerPause" : "playerPlay")}
      @click=${(event: Event) => {
        withVideo(event, (video) => {
          if (playing) video.pause();
          else play(video, screen, state);
        });
      }}
    >
      ${icon(playing ? "mdi:pause" : "mdi:play")}
    </button>
    <span>${clock(film.time)}</span>
    <input
      type="range"
      min="0"
      max=${film.length}
      step="any"
      aria-label=${t("playerPosition")}
      aria-valuetext=${`${clock(film.time)} / ${clock(film.length)}`}
      ?disabled=${film.length === 0}
      .value=${live(String(film.time))}
      @input=${(event: Event) => {
        film.time = Number((event.currentTarget as HTMLInputElement).value);
        withVideo(event, (video) => {
          video.currentTime = film.time;
        });
        state.requestUpdate();
      }}
    />
    <span>${film.length > 0 ? clock(film.length) : ""}</span>
    <button
      class="viewer-button"
      type="button"
      aria-label=${t(film.muted ? "playerUnmute" : "playerMute")}
      @click=${() => {
        film.muted = !film.muted;
        state.requestUpdate();
      }}
    >
      ${icon(film.muted ? "mdi:volume-off" : "mdi:volume-high")}
    </button>
  </div>`;
}
