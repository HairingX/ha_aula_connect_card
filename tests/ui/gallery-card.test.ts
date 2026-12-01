import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectGalleryCard } from "../../src/cards/gallery-card.ts";
import { fetchAlbum, albumsOf, markAlbumSeen } from "../../src/core/api.ts";
import { DOUBLE_TAP } from "../../src/ui/gallery.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { galleryView } from "../../src/model/gallery.ts";
import { present, wsError } from "../fake-hass.ts";
import { ALBUM, ALBUMS, SECOND_ENTRY, UNREAD } from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, seeingUnread } from "../fixtures/week.ts";
import { root, settled, tap, texts, windowText } from "./family-helpers.ts";

const GALLERY = "aula-connect-gallery-card";
const OVERVIEW = "aula-connect-overview-card";
const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);
const ALBUM_ONE = '[data-detail="album|701"]';

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/albums/subscribe": () => ALBUMS,
    "aula_connect/album": () => ALBUM,
    "aula_connect/album/seen": () => ({ marked: 2 }),
    ...overrides,
  };
}

type Card = Parameters<typeof root>[0];

/** Taps the picture twice in a row, as a double tap. */
async function twice(card: Card): Promise<void> {
  const stage = present(root(card).querySelector<HTMLElement>("dialog .viewer-stage"));
  stage.click();
  stage.click();
  await settled(card);
}

/** Taps the picture once, and waits as long as a second tap is waited for. */
async function once(card: Card, selector = "dialog .viewer-stage"): Promise<void> {
  present(root(card).querySelector<HTMLElement>(selector)).click();
  vi.advanceTimersByTime(DOUBLE_TAP);
  await settled(card);
}

function asked(calls: readonly (readonly unknown[])[], kind: string): Record<string, unknown>[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the gallery", () => {
  it("shows the albums as tiles, the newest first, those with new pictures marked", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    expect(card).toBeInstanceOf(AulaConnectGalleryCard);
    expect(texts(card, ".gallery-title")).toEqual([
      "Udflugt til skoven",
      "Motionsdag",
      "Skolefoto",
    ]);
    expect(texts(card, ".gallery-meta")).toEqual(["28. okt.", "16. okt."]);
    expect(texts(card, ".gallery-badge")).toEqual(["2 usete"]);
    expect(all(card, ".gallery-album.is-unread")).toHaveLength(1);
    expect(all(card, ".gallery-cover img")).toHaveLength(2);
    expect(all(card, ".gallery-cover .gallery-none")).toHaveLength(1);
  });

  it("says while the albums come, why they could not be read, and when there are none", async () => {
    const { card: waiting } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/albums/subscribe": () => undefined }),
    });
    expect(all(waiting, ".status")).toHaveLength(1);
    unmountAll();
    const { card: broken } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/albums/subscribe": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      }),
    });
    await settled(broken);
    expect(all(broken, ".alert")).toHaveLength(1);
    unmountAll();
    const { card: none } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/albums/subscribe": () => ({ albums: [] }) }),
    });
    expect(texts(none, ".empty")).toEqual(["Ingen albummer"]);
  });

  it("counts the unseen pictures on the overview's tile from what is unread, reading no albums", async () => {
    const albums = vi.fn(() => ALBUMS);
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(CHILDREN),
      commands: commands({
        "aula_connect/albums/subscribe": albums,
        "aula_connect/unread/subscribe": () => UNREAD,
      }),
    });
    expect(texts(card, ".ov-tile")).toContain("2 Billeder");
    expect(albums).not.toHaveBeenCalled();
  });
});

describe("an album's window", () => {
  it("shows its pictures as tiles, the new marked, and reads more on a tap", async () => {
    const album = vi.fn((message: Record<string, unknown>) =>
      message.index === 0
        ? { ...ALBUM, total: 7 }
        : {
            ...ALBUM,
            total: 7,
            index: 5,
            media: ALBUM.media.slice(0, 2).map((item) => ({ ...item, id: item.id + 10 })),
          },
    );
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": album }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album")).toEqual([
      { type: "aula_connect/album", entry_id: IDA.entry_id, album_id: 701, index: 0 },
    ]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["onsdag 28. oktober, Karen Lund"]);
    expect(texts(card, "dialog .detail-labels .label")).toEqual(["7 billeder"]);
    expect(windowText(card)).toContain("3.B var i skoven og så på svampe.");
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(5);
    expect(all(card, "dialog .gallery-thumb.is-unread")).toHaveLength(2);
    expect(all(card, "dialog .gallery-play")).toHaveLength(1);
    await tap(card, "dialog .window-actions .text-button", "Vis flere (2)");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album").map((message) => message.index)).toEqual([0, 5]);
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(7);
    expect(texts(card, "dialog .window-actions .text-button")).toEqual([]);
  });

  it("shows a picture on the whole screen, with the children tagged, and steps through them", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    expect(all(card, "dialog.viewer")).toHaveLength(1);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 5"]);
    expect(texts(card, "dialog .gallery-tagged > span:not(.ov-minis)")).toEqual(["Ida"]);
    expect(windowText(card)).toContain("Svampe ved søen");
    const step = (which: "previous" | "next"): HTMLButtonElement =>
      present(root(card).querySelector<HTMLButtonElement>(`dialog .viewer-step.is-${which}`));
    expect(step("previous").disabled).toBe(true);
    step("next").click();
    await settled(card);
    step("next").click();
    await settled(card);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Video 3 af 5"]);
    expect(root(card).querySelector("dialog video")?.getAttribute("src")).toBe(
      "https://media.example/video.mp4",
    );
    step("next").click();
    await settled(card);
    expect(texts(card, "dialog .gallery-tagged > span:not(.ov-minis)")).toEqual(["Ida og Oskar"]);
    step("next").click();
    await settled(card);
    expect(step("next").disabled).toBe(true);
    expect(all(card, "dialog .viewer-caption")).toEqual([]);
    step("previous").click();
    await settled(card);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 4 af 5"]);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(5);
  });

  it("steps by a swipe and the arrow keys, closes on Escape, and reads the next page at the end", async () => {
    let answer: (page: unknown) => void = () => undefined;
    const album = vi.fn((message: Record<string, unknown>) =>
      message.index === 0
        ? { ...ALBUM, total: 6 }
        : new Promise((resolve) => {
            answer = resolve;
          }),
    );
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": album }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const viewer = (): HTMLDialogElement => present(root(card).querySelector("dialog.viewer"));
    const touch = (type: string, x: number | undefined, count = 1): void => {
      const event = new Event(type);
      const points = x === undefined ? [] : Array.from({ length: count }, () => ({ clientX: x }));
      Object.defineProperty(event, type === "touchend" ? "changedTouches" : "touches", {
        value: points,
      });
      present(viewer().querySelector(".viewer-stage")).dispatchEvent(event);
    };
    const count = (): string[] => texts(card, "dialog .viewer-count");
    touch("touchstart", 300);
    touch("touchend", 100);
    await settled(card);
    expect(count()).toEqual(["Billede 2 af 6"]);
    touch("touchstart", 100);
    touch("touchend", 300);
    await settled(card);
    expect(count()).toEqual(["Billede 1 af 6"]);
    touch("touchstart", 100, 2);
    touch("touchend", 300);
    touch("touchstart", 100);
    touch("touchend", undefined);
    touch("touchstart", 100);
    touch("touchend", 120);
    await settled(card);
    expect(count()).toEqual(["Billede 1 af 6"]);
    viewer().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    await settled(card);
    viewer().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }));
    viewer().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await settled(card);
    expect(count()).toEqual(["Billede 1 af 6"]);
    for (let n = 0; n < 4; n++) {
      viewer().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
      await settled(card);
    }
    expect(count()).toEqual(["Billede 5 af 6"]);
    const next = present(
      root(card).querySelector<HTMLButtonElement>("dialog .viewer-step.is-next"),
    );
    next.click();
    await settled(card);
    next.click();
    await settled(card);
    expect(album.mock.calls.map(([message]) => message.index)).toEqual([0, 5]);
    expect(count()).toEqual(["Billede 5 af 6"]);
    answer({ ...ALBUM, total: 6, index: 5, media: [{ ...ALBUM.media[1], id: 900 }] });
    await settled(card);
    expect(count()).toEqual(["Billede 6 af 6"]);
    viewer().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
    await settled(card);
    expect(count()).toEqual(["Billede 6 af 6"]);
    viewer().dispatchEvent(new Event("cancel", { cancelable: true }));
    await settled(card);
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(6);
  });

  it("shows a picture at its own size from its file on a double tap, and as large as it fits again", async () => {
    const zoomable = {
      ...ALBUM,
      total: 3,
      media: [
        { id: 1, large: "https://media.example/1l.jpg", url: "https://media.example/1.jpg" },
        { id: 2, url: "https://media.example/2.jpg", description: "Kun tekst" },
        { id: 3, large: "https://media.example/3l.jpg" },
      ],
    };
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": () => zoomable }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const media = (): string | null | undefined =>
      root(card).querySelector("dialog .viewer-media")?.getAttribute("src");
    expect(media()).toBe("https://media.example/1l.jpg");
    await twice(card);
    expect(media()).toBe("https://media.example/1.jpg");
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toHaveLength(1);
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
    await twice(card);
    expect(media()).toBe("https://media.example/1l.jpg");
    await twice(card);
    present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-step.is-next")).click();
    await settled(card);
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
    expect(media()).toBe("https://media.example/2.jpg");
    expect(texts(card, "dialog .viewer-caption")).toEqual(["Kun tekst"]);
    await twice(card);
    expect(media()).toBe("https://media.example/2.jpg");
    present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-step.is-next")).click();
    await settled(card);
    await twice(card);
    expect(media()).toBe("https://media.example/3l.jpg");
  });

  it("shows the place double tapped in the middle once the picture is there at its own size", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const stage = present(root(card).querySelector<HTMLElement>("dialog .viewer-stage"));
    stage.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
    for (const [name, value] of [
      ["scrollWidth", 2000],
      ["scrollHeight", 1500],
      ["clientWidth", 400],
      ["clientHeight", 300],
    ] as const)
      Object.defineProperty(stage, name, { value, configurable: true });
    const doubleTap = async (x: number, y: number): Promise<void> => {
      for (let n = 0; n < 2; n++)
        stage.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x, clientY: y }));
      await settled(card);
    };
    const picture = (): HTMLImageElement =>
      present(root(card).querySelector<HTMLImageElement>("dialog img.viewer-media"));
    await doubleTap(100, 150);
    picture().dispatchEvent(new Event("load"));
    expect(stage.scrollLeft).toBe(0);
    Object.defineProperty(picture(), "naturalWidth", { value: 1200, configurable: true });
    picture().dispatchEvent(new Event("load"));
    expect([stage.scrollLeft, stage.scrollTop]).toEqual([300, 600]);
    stage.scrollLeft = 0;
    picture().dispatchEvent(new Event("load"));
    expect(stage.scrollLeft).toBe(0);
    await doubleTap(100, 150);
    picture().dispatchEvent(new Event("load"));
    expect(stage.scrollLeft).toBe(0);
    Object.defineProperty(picture(), "complete", { value: true, configurable: true });
    await doubleTap(200, 150);
    expect([stage.scrollLeft, stage.scrollTop]).toEqual([800, 600]);
    stage.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
    await doubleTap(200, 150);
    await doubleTap(200, 150);
    stage.scrollLeft = 0;
    picture().dispatchEvent(new Event("load"));
    expect(stage.scrollLeft).toBe(0);
  });

  it("hides what is over the picture on a tap, and shows it again on the next, but not for a video's", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    await once(card);
    expect(all(card, "dialog.viewer.is-bare")).toHaveLength(1);
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
    await once(card);
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
    await tap(card, 'dialog [aria-label="Næste"]');
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(all(card, "dialog video")).toHaveLength(1);
    await once(card, "dialog video");
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
    await once(card);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    await tap(card, "dialog .gallery-thumb");
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
  });

  it("shows the information on a swipe up, closes it and then the picture on a swipe down, but not while at its own size", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const swipe = async (x: number, y: number): Promise<void> => {
      const stage = present(root(card).querySelector("dialog .viewer-stage"));
      const start = new Event("touchstart");
      Object.defineProperty(start, "touches", { value: [{ clientX: 200, clientY: 200 }] });
      const end = new Event("touchend");
      Object.defineProperty(end, "changedTouches", {
        value: [{ clientX: 200 + x, clientY: 200 + y }],
      });
      stage.dispatchEvent(start);
      stage.dispatchEvent(end);
      await settled(card);
    };
    await swipe(150, 120);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 5"]);
    await swipe(-150, 120);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 2 af 5"]);
    await swipe(10, -30);
    await swipe(10, 60);
    expect(all(card, "dialog .viewer-info")).toEqual([]);
    expect(all(card, "dialog.viewer")).toHaveLength(1);
    await swipe(10, -200);
    expect(all(card, "dialog.viewer.is-info .viewer-info")).toHaveLength(1);
    await swipe(10, 200);
    expect(all(card, "dialog .viewer-info")).toEqual([]);
    expect(all(card, "dialog.viewer")).toHaveLength(1);
    await twice(card);
    await swipe(0, 200);
    expect(all(card, "dialog.viewer")).toHaveLength(1);
    await twice(card);
    await swipe(40, 200);
    expect(all(card, "dialog.viewer")).toEqual([]);
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(5);
  });

  it("moves the picture with the finger, and lets it go back when the finger lifts", async () => {
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album": () => ({
          ...ALBUM,
          total: 2,
          media: [ALBUM.media[0], { id: 2, large: null, url: null, thumbnail: null }],
        }),
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const stage = (): Element => present(root(card).querySelector("dialog .viewer-stage"));
    const media = (): HTMLElement =>
      present(root(card).querySelector<HTMLElement>("dialog .viewer-media"));
    const touch = (type: string, x: number, y: number): void => {
      const event = new Event(type);
      Object.defineProperty(event, type === "touchend" ? "changedTouches" : "touches", {
        value: [{ clientX: x, clientY: y }],
      });
      stage().dispatchEvent(event);
    };
    touch("touchmove", 120, 100);
    expect(media().style.transform).toBe("");
    touch("touchstart", 100, 100);
    touch("touchmove", 60, 105);
    expect(media().style.transform).toBe("translateX(-40px)");
    touch("touchmove", 100, 300);
    expect(media().style.transform).toBe("translateY(200px) scale(0.8)");
    touch("touchmove", 100, 150);
    expect(media().style.transform).toBe("translateY(50px) scale(0.95)");
    touch("touchmove", 100, 40);
    expect(media().style.transform).toBe("translateY(-20px) scale(1)");
    const moving = new Event("touchmove");
    Object.defineProperty(moving, "touches", { value: [] });
    stage().dispatchEvent(moving);
    touch("touchend", 100, 110);
    expect(media().style.transform).toBe("");
    expect(media().style.transition).toBe("");
    await settled(card);
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(all(card, "dialog .viewer-none")).toHaveLength(1);
    touch("touchstart", 100, 100);
    touch("touchmove", 60, 100);
    touch("touchend", 160, 100);
    await settled(card);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 2"]);
  });

  it("brings the next picture in from its side, the large one asked for ahead, the tile's standing in", async () => {
    const asked: string[] = [];
    vi.spyOn(window, "Image").mockImplementation(function (this: { src: string }) {
      Object.defineProperty(this, "src", {
        set: (url: string) => {
          asked.push(url);
        },
      });
      return this as unknown as HTMLImageElement;
    });
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album": () => ({
          ...ALBUM,
          total: 3,
          media: [
            { id: 1, large: "l1.jpg", thumbnail: "t1.jpg" },
            { id: 2, large: "l2.jpg", thumbnail: "t2.jpg" },
            { id: 3, thumbnail: "t3.jpg" },
          ],
        }),
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const media = (): HTMLElement =>
      present(root(card).querySelector<HTMLElement>("dialog .viewer-media"));
    expect(asked).toEqual(["l2.jpg"]);
    expect(media().className.trim()).toBe("viewer-media");
    expect(media().getAttribute("style")).toBe('background-image: url("t1.jpg")');
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(media().classList.contains("is-from-next")).toBe(true);
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(media().getAttribute("src")).toBe("t3.jpg");
    expect(media().hasAttribute("style")).toBe(false);
    await tap(card, 'dialog [aria-label="Forrige"]');
    expect(media().classList.contains("is-from-previous")).toBe(true);
    expect(asked).toEqual(["l2.jpg", "l1.jpg"]);
  });

  it("shows what Aula tells of a picture on its own button or the i key, and closes it first on Escape", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const info = 'dialog .viewer-bar [aria-label="Information"]';
    expect(present(root(card).querySelector(info)).getAttribute("aria-pressed")).toBe("false");
    await tap(card, info);
    expect(present(root(card).querySelector(info)).getAttribute("aria-pressed")).toBe("true");
    expect(texts(card, "dialog .viewer-facts dt")).toEqual([
      "Album",
      "Titel",
      "Beskrivelse",
      "Tilføjet",
      "Af",
      "Tagget",
    ]);
    expect(texts(card, "dialog .viewer-facts dd")).toEqual([
      "Udflugt til skoven",
      "Skovtur",
      "Svampe ved søen",
      "28. oktober 2026, 12.00",
      "Karen Lund",
      "Ida",
    ]);
    expect(all(card, "dialog .viewer-caption")).toEqual([]);
    const viewer = (): HTMLDialogElement => present(root(card).querySelector("dialog.viewer"));
    viewer().dispatchEvent(new Event("cancel", { cancelable: true }));
    await settled(card);
    expect(all(card, "dialog .viewer-info")).toEqual([]);
    expect(all(card, "dialog.viewer")).toHaveLength(1);
    await tap(card, 'dialog [aria-label="Næste"]');
    viewer().dispatchEvent(new KeyboardEvent("keydown", { key: "i" }));
    await settled(card);
    expect(texts(card, "dialog .viewer-facts dt")).toEqual(["Album", "Tilføjet"]);
    await tap(card, 'dialog [aria-label="Næste"]');
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(texts(card, "dialog .viewer-facts dd").at(-1)).toBe(
      "Ida Testesen, Oskar Testesen og Bo Sample",
    );
    await tap(card, 'dialog .viewer-info [aria-label="Luk"]');
    expect(all(card, "dialog .viewer-info")).toEqual([]);
    await tap(card, info);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    await tap(card, "dialog .gallery-thumb");
    expect(all(card, "dialog .viewer-info")).toEqual([]);
  });

  it("shows what Aula gives of a picture without its pictures", async () => {
    const bare = {
      ...ALBUM,
      total: 3,
      media: [
        { id: 1, video: true, url: "https://media.example/1.mp4", children: [] },
        { id: 3, thumbnail: "https://media.example/3s.jpg", children: [] },
        {
          id: 4,
          video: true,
          url: "https://media.example/4.mp4",
          thumbnail: "https://media.example/4s.jpg",
        },
      ],
    };
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": () => bare }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(all(card, "dialog .gallery-thumb .gallery-none")).toHaveLength(1);
    const next = async (): Promise<void> => {
      present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-step.is-next")).click();
      await settled(card);
    };
    const media = (attribute: string) =>
      root(card).querySelector("dialog .viewer-media")?.getAttribute(attribute);
    await tap(card, "dialog .gallery-thumb");
    expect(media("poster")).toBeNull();
    await next();
    expect(media("src")).toBe("https://media.example/3s.jpg");
    expect(all(card, 'dialog [aria-label="Hent"]')).toEqual([]);
    await next();
    expect(media("poster")).toBe("https://media.example/4s.jpg");
  });

  it("saves a picture's file, or opens it where Aula's storage does not let it be read", async () => {
    const files = {
      ...ALBUM,
      total: 2,
      media: [
        { id: 1, large: "https://media.example/1l.jpg", url: "https://media.example/a/sø.jpg?x=1" },
        { id: 2, video: true, url: "https://media.example/v?id=2" },
      ],
    };
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve(
          url.includes("?id=2")
            ? { ok: false, status: 403 }
            : { ok: true, blob: () => Promise.resolve(new Blob(["x"])) },
        ),
      ),
    );
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": () => files }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    await tap(card, 'dialog [aria-label="Hent"]');
    await settled(card);
    expect(saved).toEqual(["sø.jpg"]);
    present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-step.is-next")).click();
    await settled(card);
    await tap(card, 'dialog [aria-label="Hent"]');
    await settled(card);
    expect(opened).toHaveBeenCalledWith("https://media.example/v?id=2", "_blank", "noopener");
    expect(saved).toEqual(["sø.jpg"]);
    vi.unstubAllGlobals();
    click.mockRestore();
    opened.mockRestore();
  });

  it("names a file without a name by the picture's id", async () => {
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      saved.push(this.download);
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(["x"])) })),
    );
    const named = {
      ...ALBUM,
      total: 2,
      media: [
        { id: 7, url: "https://media.example/file" },
        { id: 8, video: true, url: "https://media.example/clip" },
      ],
    };
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": () => named }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    await tap(card, 'dialog [aria-label="Hent"]');
    await settled(card);
    present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-step.is-next")).click();
    await settled(card);
    await tap(card, 'dialog [aria-label="Hent"]');
    await settled(card);
    expect(saved).toEqual(["aula-7.jpg", "aula-8.mp4"]);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("goes to full screen and back where the browser lets it", async () => {
    Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
    let full: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", {
      get: () => full,
      configurable: true,
    });
    const exit = vi.fn(() => {
      full = null;
      return Promise.resolve();
    });
    Object.defineProperty(document, "exitFullscreen", { value: exit, configurable: true });
    const enter = vi.fn((): Promise<void> => {
      full = document.body;
      return Promise.resolve();
    });
    Object.defineProperty(HTMLElement.prototype, "requestFullscreen", {
      value: enter,
      configurable: true,
    });
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    await tap(card, 'dialog [aria-label="Fuld skærm"]');
    expect(enter).toHaveBeenCalledTimes(1);
    await tap(card, 'dialog [aria-label="Fuld skærm"]');
    expect(exit).toHaveBeenCalledTimes(1);
    await tap(card, 'dialog [aria-label="Fuld skærm"]');
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    expect(exit).toHaveBeenCalledTimes(2);
    for (const name of ["fullscreenEnabled", "fullscreenElement", "exitFullscreen"])
      Reflect.deleteProperty(document, name);
    Reflect.deleteProperty(HTMLElement.prototype, "requestFullscreen");
  });

  it("says when Aula shows nothing of a picture, and counts one picture alone", async () => {
    const one = { ...ALBUM, total: 1, media: [{ id: 1, video: true, children: [] }] };
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": () => one }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(texts(card, "dialog .detail-labels .label")).toEqual(["1 billede"]);
    await tap(card, "dialog .gallery-thumb");
    expect(windowText(card)).toContain("Aula viser intet billede af det");
    expect(all(card, "dialog .viewer-caption")).toEqual([]);
  });

  it("says why the pictures could not be read, and when the album has none", async () => {
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(texts(card, "dialog .empty")).toEqual([]);
    unmountAll();
    const { card: empty } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": () => ({ album: null, total: 0, media: [] }) }),
    });
    await tap(empty, '[data-detail="album|703"]');
    await settled(empty);
    expect(texts(empty, "dialog .empty")).toEqual(["Albummet har ingen billeder"]);
    expect(all(empty, "dialog .detail-meta")).toEqual([]);
    expect(texts(empty, "dialog .detail-labels .label")).toEqual([]);
    expect(windowText(empty)).not.toContain("Markér som set");
  });
});

describe("marking an album seen", () => {
  it("tells Aula once, on a tap, through the login the pictures come through", async () => {
    const albums = vi.fn(() => ALBUMS);
    const seen = vi.fn(() => ({ marked: 2 }));
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      commands: commands({
        "aula_connect/albums/subscribe": albums,
        "aula_connect/album/seen": seen,
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(seen).not.toHaveBeenCalled();
    await tap(card, "dialog .window-actions .filled-button", "Markér som set");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album/seen")).toEqual([
      { type: "aula_connect/album/seen", entry_id: "entry-a", album_id: 701 },
    ]);
    expect(windowText(card)).toContain("Markeret som set");
    expect(all(card, "dialog .window-actions .filled-button")).toEqual([]);
  });

  it("tells Aula an album was opened, and each unseen picture opened was seen, once", async () => {
    const opened = vi.fn(() => ({ marked: 1 }));
    const shown = vi.fn(() => ({ marked: 1 }));
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album/opened": opened,
        "aula_connect/media/shown": shown,
      }),
    });
    await tap(card, ALBUM_ONE);
    expect(asked(hass.callWS.mock.calls, "album/opened")).toEqual([
      { type: "aula_connect/album/opened", entry_id: "entry-a", album_id: 701 },
    ]);
    expect(all(card, ".gallery-thumb.is-unread")).toHaveLength(2);
    await tap(card, ".gallery-thumb");
    await settled(card);
    await tap(card, '.viewer-button[aria-label="Alle billeder"]');
    await tap(card, ".gallery-thumb");
    await settled(card);
    await tap(card, '.viewer-button[aria-label="Alle billeder"]');
    expect(asked(hass.callWS.mock.calls, "media/shown")).toEqual([
      { type: "aula_connect/media/shown", entry_id: "entry-a", media_id: 801 },
    ]);
    expect(all(card, ".gallery-thumb.is-unread")).toHaveLength(1);
    const read = all(card, ".gallery-thumb")[2] as HTMLButtonElement;
    read.click();
    await settled(card);
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("tells Aula nothing of an album or a picture opened where the login does not allow it", async () => {
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      children: [
        { ...IDA, allowed: [] },
        { ...OSKAR, allowed: [] },
      ],
      commands: commands(),
    });
    await tap(card, ALBUM_ONE);
    await tap(card, ".gallery-thumb");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album/opened")).toEqual([]);
    expect(asked(hass.callWS.mock.calls, "media/shown")).toEqual([]);
  });

  it("says where the options turn it off, and why it failed", async () => {
    const { card: off } = await mount(GALLERY, "thu-1000", {
      children: [
        { ...IDA, allowed: [] },
        { ...OSKAR, allowed: [] },
      ],
      commands: commands(),
    });
    await tap(off, ALBUM_ONE);
    await settled(off);
    expect(all(off, "dialog .off")).toEqual([]);
    expect(all(off, "dialog .window-actions .filled-button")).toEqual([]);
    unmountAll();
    const { card: news } = await mount(GALLERY, "thu-1000", {
      children: [
        { ...IDA, allowed: ["news_seen"] },
        { ...OSKAR, allowed: ["news_seen"] },
      ],
      commands: commands(),
    });
    await tap(news, ALBUM_ONE);
    await settled(news);
    expect(all(news, "dialog .window-actions .filled-button")).toEqual([]);
    unmountAll();
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album/seen": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som set");
    await settled(card);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(all(card, "dialog .window-actions .filled-button")).toHaveLength(1);
  });
});

describe("the gallery as the card reads it", () => {
  it("shows an album two logins share once, with the most new pictures either says", () => {
    const [first] = ALBUMS.albums as [(typeof ALBUMS.albums)[number]];
    const load = (entry: Child, data: unknown) => ({
      entry,
      data: data as never,
      error: undefined,
      loading: false,
    });
    const view = galleryView(
      [
        load(IDA, [
          { ...first, unread: 0 },
          { ...first, id: 9, time: null, unread: 0 },
        ]),
        load(present(SECOND_ENTRY[0]), [{ ...first, unread: 3 }]),
        load(OSKAR, [{ ...first, title: "Fewer", unread: 1 }]),
        { entry: OSKAR, data: undefined, error: new Error("down"), loading: false },
      ],
      "Europe/Copenhagen",
    );
    expect(view.items.map((item) => [item.album.id, item.unread, item.from.length])).toEqual([
      [701, 3, 2],
      [9, 0, 0],
    ]);
    expect(view.items[0]?.entry).toBe(IDA);
    expect(view.items[0]?.album.title).toBe(first.title);
    expect(view.unread).toBe(3);
    expect(view.errors).toHaveLength(1);
  });

  it("takes an album and a picture only with an id, and their fields only with their types", async () => {
    expect(
      albumsOf({
        albums: [{ id: 1, title: 7, thumbnails: ["a.jpg", "", 3], unread: -1 }, { title: "x" }],
      }),
    ).toEqual([
      {
        id: 1,
        title: "",
        description: "",
        time: null,
        creator: null,
        thumbnails: ["a.jpg"],
        unread: 0,
      },
    ]);
    expect(albumsOf(null)).toEqual([]);
    const page = await fetchAlbum(
      () =>
        Promise.resolve({
          album: { title: "No id" },
          total: 2,
          index: 0,
          media: [
            {
              id: 5,
              video: "yes",
              children: [1001, "1002", 1.5],
              unread: 1,
              tagged: ["Bo", "", 3],
            },
            { video: true },
          ],
        }),
      "entry-a",
      1,
    );
    expect(page).toEqual({
      album: null,
      total: 2,
      index: 0,
      media: [
        {
          id: 5,
          video: false,
          title: null,
          description: null,
          time: null,
          thumbnail: null,
          large: null,
          url: null,
          by: null,
          tagged: ["Bo"],
          children: [1001],
          unread: false,
        },
      ],
    });
    await expect(fetchAlbum(() => Promise.resolve(null), "entry-a", 1)).resolves.toEqual({
      album: null,
      total: 0,
      index: 0,
      media: [],
    });
    await expect(markAlbumSeen(() => Promise.resolve({ marked: 2 }), "entry-a", 1)).resolves.toBe(
      2,
    );
    await expect(markAlbumSeen(() => Promise.resolve(null), "entry-a", 1)).resolves.toBe(0);
  });
});
