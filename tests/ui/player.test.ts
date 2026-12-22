import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import { withVideo } from "../../src/ui/player.ts";
import { present } from "../fake-hass.ts";
import { ALBUM, ALBUMS } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { find, root, settled, tap, texts } from "./family-helpers.ts";

const VIDEO = "dialog .viewer-stage video";
const TIMES = "dialog .viewer-controls > span";
const PLAY = 'dialog .viewer-controls [aria-label="Afspil"]';
const PAUSE = 'dialog .viewer-controls [aria-label="Pause"]';

let refused: boolean;
let ready: number;

beforeEach(() => {
  refused = false;
  ready = HTMLMediaElement.HAVE_ENOUGH_DATA;
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/pictures");
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockImplementation(() => ready);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (refused) return Promise.reject(new Error("not allowed"));
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    this.dispatchEvent(new Event("pause"));
  });
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function opened(): Promise<Card> {
  const { card } = await mount("aula-connect-gallery-card", "thu-1000", {
    commands: {
      "aula_connect/album/subscribe": () => ALBUMS,
      "aula_connect/album/get": () => ALBUM,
    },
  });
  await settled(card);
  await tap(card, '[data-detail="album|701"]');
  await settled(card);
  await tap(card, 'dialog .gallery-thumb[aria-label^="Video"]');
  return card;
}

const video = (card: Card): HTMLVideoElement => find(card, VIDEO, undefined, HTMLVideoElement);

async function tells(card: Card, type: string, time = 0, length = NaN): Promise<void> {
  const told = video(card);
  Object.defineProperty(told, "currentTime", { value: time, configurable: true, writable: true });
  Object.defineProperty(told, "duration", { value: length, configurable: true });
  told.dispatchEvent(new Event(type));
  await settled(card);
}

function finger(card: Card, type: string, x: number): void {
  video(card).dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: 100,
      pointerId: 1,
      pointerType: "touch",
    }),
  );
}

async function touched(card: Card): Promise<void> {
  finger(card, "pointerdown", 100);
  finger(card, "pointerup", 100);
  await tap(card, VIDEO);
}

const bare = (card: Card): boolean => all(card, "dialog.viewer.is-bare").length > 0;
const signs = (card: Card): number => all(card, "dialog .viewer-play").length;

describe("a video on the whole screen", () => {
  it("has none of the browser's controls, and is played by a tap, which hides what is over it", async () => {
    const card = await opened();
    expect(video(card).controls).toBe(false);
    expect(signs(card)).toBe(1);
    expect(bare(card)).toBe(false);
    await touched(card);
    expect(signs(card)).toBe(0);
    expect(bare(card)).toBe(true);
    await touched(card);
    expect(bare(card)).toBe(false);
    expect(all(card, PAUSE)).toHaveLength(1);
    await touched(card);
    expect(bare(card)).toBe(true);
    await tells(card, "ended");
    expect(bare(card)).toBe(false);
    expect(signs(card)).toBe(1);
  });

  it("is not played by the click that ends a drag", async () => {
    const card = await opened();
    finger(card, "pointerdown", 100);
    finger(card, "pointermove", 130);
    finger(card, "pointerup", 130);
    await tap(card, VIDEO);
    expect(signs(card)).toBe(1);
  });

  it("is played and paused by its button, what is over it staying", async () => {
    const card = await opened();
    await tap(card, PLAY);
    expect(bare(card)).toBe(false);
    expect(signs(card)).toBe(0);
    await tap(card, PAUSE);
    expect(signs(card)).toBe(1);
    expect(all(card, PLAY)).toHaveLength(1);
  });

  it("tells how far it has come, and is moved in by its slider, whose arrow keys do not step", async () => {
    const card = await opened();
    const slider = find(card, "dialog .viewer-controls input", undefined, HTMLInputElement);
    expect(slider.disabled).toBe(true);
    expect(texts(card, TIMES)).toEqual(["0:00", ""]);
    await tells(card, "durationchange", 0, 125.4);
    await tells(card, "timeupdate", 61.7, 125.4);
    expect(texts(card, TIMES)).toEqual(["1:01", "2:05"]);
    expect(slider.disabled).toBe(false);
    expect(slider.getAttribute("aria-valuetext")).toBe("1:01 / 2:05");
    slider.value = "90";
    slider.dispatchEvent(new Event("input"));
    await settled(card);
    expect(video(card).currentTime).toBe(90);
    expect(texts(card, TIMES)).toEqual(["1:30", "2:05"]);
    slider.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, composed: true }),
    );
    await settled(card);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Video 3 af 5"]);
  });

  it("turns a wheel while it waits for its file, and lets go of it where it may not play", async () => {
    const card = await opened();
    const wheels = (): number => all(card, "dialog .viewer-spinner").length;
    expect(wheels()).toBe(0);
    ready = HTMLMediaElement.HAVE_METADATA;
    refused = true;
    find(card, PLAY).click();
    await card.updateComplete;
    await settled(card);
    expect(wheels()).toBe(0);
    expect(signs(card)).toBe(1);
    await tells(card, "waiting");
    expect(wheels()).toBe(1);
    expect(texts(card, 'dialog.viewer [role="status"]')).toEqual(["Henter videoen …"]);
    await tells(card, "playing");
    expect(wheels()).toBe(0);
    await tells(card, "waiting");
    video(card).dispatchEvent(new Event("error"));
    await settled(card);
    expect(wheels()).toBe(0);
    expect(all(card, "dialog .viewer-controls")).toEqual([]);
  });

  it("keeps its sound off for the next, until the viewer is left", async () => {
    const card = await opened();
    await tap(card, 'dialog [aria-label="Slå lyden fra"]');
    expect(video(card).muted).toBe(true);
    await tap(card, "dialog .viewer-step.is-next");
    await tap(card, "dialog .viewer-step.is-previous");
    expect(video(card).muted).toBe(true);
    await tap(card, 'dialog [aria-label="Slå lyden til"]');
    expect(video(card).muted).toBe(false);
  });

  it("changes nothing of the one shown next as it goes", async () => {
    const card = await opened();
    const gone = video(card);
    await tap(card, PLAY);
    await tap(card, "dialog .viewer-step.is-next");
    await tap(card, "dialog .viewer-step.is-previous");
    await touched(card);
    gone.dispatchEvent(new Event("pause"));
    await settled(card);
    expect(bare(card)).toBe(true);
    expect(present(root(card).querySelector(PAUSE))).toBeTruthy();
  });

  it("is looked for only in the window it is in", () => {
    const act = vi.fn();
    const button = document.createElement("button");
    button.addEventListener("click", (event) => {
      withVideo(event, act);
    });
    button.click();
    const window = document.createElement("dialog");
    window.append(button);
    button.click();
    expect(act).not.toHaveBeenCalled();
  });
});
