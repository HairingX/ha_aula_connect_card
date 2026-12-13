import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectGalleryCard } from "../../src/cards/gallery-card.ts";
import { fetchAlbum, albumsOf, markAlbumSeen } from "../../src/core/api.ts";
import { DOUBLE_TAP } from "../../src/ui/zoom.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { galleryView } from "../../src/model/gallery.ts";
import { saveFile } from "../../src/ui/gallery.ts";
import { present, wsError } from "../fake-hass.ts";
import { ALBUM, ALBUMS, SECOND_ENTRY, UNREAD } from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, seeingUnread } from "../fixtures/week.ts";
import { root, settled, tap, texts, windowText } from "./family-helpers.ts";
import { after, checks, NOT_DONE, outcomes, UNKNOWN } from "./outcome-helpers.ts";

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

/** A finger, or the mouse with `pointerType`, on the picture's stage or `selector` in it. */
interface Touch {
  x?: number;
  y?: number;
  id?: number;
  pointerType?: string;
  button?: number;
  selector?: string;
}

/** Sends a pointer's event to the picture's stage, or to `selector` in it. */
function pointer(card: Card, type: string, touch: Touch = {}): void {
  const { x = 200, y = 150, id = 1, pointerType = "touch", button = 0 } = touch;
  present(
    root(card).querySelector<HTMLElement>(`dialog .viewer-stage${touch.selector ?? ""}`),
  ).dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: x,
      clientY: y,
      pointerId: id,
      pointerType,
      button,
    }),
  );
}

/** Taps the picture: a finger down and up again where it came down. */
function touchOnce(card: Card, touch: Touch = {}): void {
  pointer(card, "pointerdown", touch);
  pointer(card, "pointerup", touch);
}

/** Taps the picture twice in a row, as a double tap. */
async function twice(card: Card, touch: Touch = {}): Promise<void> {
  touchOnce(card, touch);
  touchOnce(card, touch);
  await settled(card);
}

/** Taps the picture once, and waits as long as a second tap is waited for. */
async function once(card: Card, touch: Touch = {}): Promise<void> {
  touchOnce(card, touch);
  vi.advanceTimersByTime(DOUBLE_TAP);
  await settled(card);
}

/** Moves a finger from one place to another on the picture, in steps, and lifts it there. */
async function swipeOn(card: Card, x: number, y: number, from: Touch = {}): Promise<void> {
  const start = { x: 200, y: 200, ...from };
  pointer(card, "pointerdown", start);
  for (const part of [0.5, 1])
    pointer(card, "pointermove", { ...start, x: start.x + x * part, y: start.y + y * part });
  pointer(card, "pointerup", { ...start, x: start.x + x, y: start.y + y });
  await settled(card);
}

/** Gives the picture's stage a size, at the top left of the screen. */
function sized(card: Card, width: number, height: number): void {
  present(root(card).querySelector("dialog .viewer-stage")).getBoundingClientRect = () =>
    new DOMRect(0, 0, width, height);
}

/** Gives the picture shown its size, as its file has it. */
function natural(card: Card, width: number, height: number): void {
  const picture = present(root(card).querySelector("dialog img.viewer-media"));
  Object.defineProperty(picture, "naturalWidth", { value: width, configurable: true });
  Object.defineProperty(picture, "naturalHeight", { value: height, configurable: true });
}

/** How the picture shown is moved and scaled, as its style says. */
function shownAs(card: Card): string {
  return present(root(card).querySelector<HTMLElement>("dialog .viewer-media")).style.transform;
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
  vi.unstubAllGlobals();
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

  it("marks each picture shown once it has come or failed, so that its grey box stops shimmering", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    const [first, second] = all(card, ".gallery-cover img");
    expect(present(first).getAttribute("data-loaded")).toBeNull();
    present(first).dispatchEvent(new Event("load"));
    present(second).dispatchEvent(new Event("error"));
    expect(present(first).getAttribute("data-loaded")).toBe("loaded");
    expect(present(second).getAttribute("data-loaded")).toBe("failed");
    await tap(card, ALBUM_ONE);
    await settled(card);
    const [thumb] = all(card, "dialog .gallery-thumb img");
    expect(present(thumb).getAttribute("data-loaded")).toBeNull();
    present(thumb).dispatchEvent(new Event("load"));
    expect(present(thumb).getAttribute("data-loaded")).toBe("loaded");
  });

  it("says while the albums come, why they could not be read, and when there are none", async () => {
    const { card: waiting } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/albums/subscribe": () => undefined }),
    });
    expect(all(waiting, ".status")).toHaveLength(1);
    // Grey album tiles hold the place of those coming, hidden from a screen reader, which is told.
    const tiles = all(
      waiting,
      '.gallery-albums[aria-hidden="true"] .gallery-cover.gallery-skeleton',
    );
    expect(tiles.length).toBeGreaterThan(0);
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

  it("opens at once with what the list tells and plain grey tiles for a screenful of pictures, saying only to a screen reader that they come", async () => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    let answer: (page: unknown) => void = () => undefined;
    const album = (): Promise<unknown> =>
      new Promise((resolve) => {
        answer = resolve;
      });
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/album": album }),
    });
    await tap(card, ALBUM_ONE);
    expect(texts(card, "dialog .detail-title")).toEqual(["Udflugt til skoven"]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["onsdag 28. oktober, Karen Lund"]);
    expect(windowText(card)).toContain("3.B var i skoven og så på svampe.");
    expect(all(card, "dialog .status")).toEqual([]);
    expect(texts(card, 'dialog .sr[role="status"]')).toEqual(["Henter fra Aula…"]);
    // A grey label holds the place of how many pictures it has, so that nothing below it moves.
    expect(all(card, "dialog .detail-labels .gallery-count-slot")).toHaveLength(1);
    const grid = present(root(card).querySelector("dialog .gallery-grid"));
    expect(grid.getAttribute("aria-busy")).toBe("true");
    // Three tiles of at least 96 pixels across a phone, nine rows down it.
    const slots = all(card, "dialog .gallery-slot");
    expect(slots).toHaveLength(27);
    // Which pictures the list's thumbnails are is not known, so no tile shows one.
    expect(slots.flatMap((slot) => [...slot.querySelectorAll("img")])).toEqual([]);
    // The rest fill in as Aula answers, in the same window.
    answer({ ...ALBUM, total: 70 });
    await settled(card);
    expect(root(card).querySelector("dialog .gallery-grid")).toBe(grid);
    expect(grid.getAttribute("aria-busy")).toBe("false");
    expect(all(card, "dialog .gallery-slot")).toEqual([]);
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(5);
    expect(texts(card, "dialog .detail-labels .label")).toEqual(["70 billeder"]);
    expect(texts(card, 'dialog .sr[role="status"]')).toEqual([""]);
    // A later page is a screenful again, or as many as are left.
    await tap(card, "dialog .window-actions .text-button");
    expect(all(card, "dialog .gallery-slot")).toHaveLength(27);
    expect(all(card, "dialog .status")).toEqual([]);
    answer({ ...ALBUM, total: 7, index: 5, media: [] });
    await settled(card);
    await tap(card, "dialog .window-actions .text-button");
    expect(all(card, "dialog .gallery-slot")).toHaveLength(2);
    vi.stubGlobal("innerWidth", 3000);
    vi.stubGlobal("innerHeight", 3000);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="album|703"]');
    // Never more than the page Aula answers with.
    expect(all(card, "dialog .gallery-slot")).toHaveLength(60);
  });

  it("shows an album opened again from its pictures read, asking Aula nothing, for 45 minutes after", async () => {
    const page = (message: Record<string, unknown>): unknown =>
      message.index === 0
        ? { ...ALBUM, total: 7 }
        : {
            ...ALBUM,
            total: 7,
            index: 5,
            media: ALBUM.media.slice(0, 2).map((item) => ({ ...item, id: item.id + 10 })),
          };
    let listed: unknown = ALBUMS;
    const answers = commands({
      "aula_connect/albums/subscribe": () => listed,
      "aula_connect/album": page,
      "aula_connect/album/opened": () => ({ marked: 1 }),
      "aula_connect/media/shown": () => ({ marked: 1 }),
    });
    const first = await mount(GALLERY, "thu-1000", { commands: answers });
    await tap(first.card, ALBUM_ONE);
    await settled(first.card);
    await tap(first.card, "dialog .gallery-thumb");
    await settled(first.card);
    expect(asked(first.hass.callWS.mock.calls, "album/opened")).toHaveLength(1);
    expect(asked(first.hass.callWS.mock.calls, "media/shown")).toHaveLength(1);
    const shown = root(first.card).querySelector("dialog .viewer-media")?.getAttribute("src");
    // Home Assistant makes the card anew; the album now lists one picture fewer unseen.
    first.card.remove();
    listed = {
      albums: [{ ...ALBUMS.albums[0], unread: 1 }, ...ALBUMS.albums.slice(1)],
    };
    // The new card opens the picture its address names.
    const { card, hass } = await mount(GALLERY, "thu-1000", { commands: answers });
    expect(asked(hass.callWS.mock.calls, "album")).toEqual([]);
    expect(asked(hass.callWS.mock.calls, "album/opened")).toEqual([]);
    expect(root(card).querySelector("dialog .viewer-media")?.getAttribute("src")).toBe(shown);
    // A picture told seen is not told again.
    expect(asked(hass.callWS.mock.calls, "media/shown")).toEqual([]);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(5);
    expect(all(card, "dialog .gallery-thumb.is-unread")).toHaveLength(1);
    vi.advanceTimersByTime(30 * 60 * 1000);
    await tap(card, "dialog .window-actions .text-button", "Vis flere (2)");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album").map((message) => message.index)).toEqual([5]);
    // The album is read again 45 minutes after its first page was, the later page with it.
    vi.advanceTimersByTime(15 * 60 * 1000);
    // Left untouched as long, the window may have closed by itself, as on a shared screen.
    root(card).querySelector<HTMLElement>("dialog .detail-close")?.click();
    await settled(card);
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album").map((message) => message.index)).toEqual([5, 0]);
    expect(asked(hass.callWS.mock.calls, "album/opened")).toHaveLength(1);
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(5);
  });

  it("tells Aula an album was opened when the user opens it, not when its card is made anew", async () => {
    let listed: unknown = ALBUMS;
    const answers = commands({
      "aula_connect/albums/subscribe": () => listed,
      "aula_connect/album/opened": () => ({ marked: 1 }),
    });
    const first = await mount(GALLERY, "thu-1000", { commands: answers });
    await tap(first.card, ALBUM_ONE);
    await settled(first.card);
    expect(asked(first.hass.callWS.mock.calls, "album/opened")).toHaveLength(1);
    // Made anew with the window open, the album listed otherwise: it is read again, untold.
    first.card.remove();
    listed = {
      albums: [
        { ...ALBUMS.albums[0], title: "Udflugt til skoven og søen" },
        ...ALBUMS.albums.slice(1),
      ],
    };
    const { card, hass } = await mount(GALLERY, "thu-1000", { commands: answers });
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album")).toHaveLength(1);
    expect(asked(hass.callWS.mock.calls, "album/opened")).toEqual([]);
    await tap(card, "dialog .detail-close");
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album/opened")).toHaveLength(1);
  });

  it("tells Aula an album was opened again after its card left the page with the window open", async () => {
    const answers = commands({ "aula_connect/album/opened": () => ({ marked: 1 }) });
    const page = location.pathname;
    const first = await mount(GALLERY, "thu-1000", { commands: answers });
    await tap(first.card, ALBUM_ONE);
    await settled(first.card);
    expect(asked(first.hass.callWS.mock.calls, "album/opened")).toHaveLength(1);
    // Another panel is chosen, and the card is made anew when the dashboard is come back to.
    history.replaceState(null, "", "/config");
    first.card.remove();
    history.replaceState(null, "", page);
    const { card, hass } = await mount(GALLERY, "thu-1000", { commands: answers });
    expect(all(card, "dialog")).toEqual([]);
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album/opened")).toHaveLength(1);
  });

  it("reads an album again where it is listed otherwise, was marked seen, or its login ended", async () => {
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album/opened": () => ({ marked: 1 }),
        "aula_connect/media/shown": () => ({ marked: 1 }),
      }),
    });
    const reads = (): number => asked(hass.callWS.mock.calls, "album").length;
    const reopen = async (): Promise<void> => {
      await tap(card, "dialog .detail-close");
      await tap(card, ALBUM_ONE);
      await settled(card);
    };
    const list = (album: Record<string, unknown>): void => {
      hass.connection.last("aula_connect/albums/subscribe").callback({
        albums: [{ ...ALBUMS.albums[0], ...album }, ...ALBUMS.albums.slice(1)],
      });
    };
    const told = (): number => asked(hass.callWS.mock.calls, "media/shown").length;
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    await settled(card);
    expect(told()).toBe(1);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    // Listed as before, or already counting the picture told seen, it is not read again.
    await reopen();
    list({ unread: 1 });
    await settled(card);
    await reopen();
    expect(reads()).toBe(1);
    // Pictures added: it is read again, and a picture told seen is not told again.
    list({ unread: 3 });
    await settled(card);
    await reopen();
    expect(reads()).toBe(2);
    await tap(card, "dialog .gallery-thumb");
    await settled(card);
    expect(told()).toBe(1);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    // Pictures seen elsewhere.
    list({ unread: 0 });
    await settled(card);
    await reopen();
    expect(reads()).toBe(3);
    list({ title: "Udflugt til skoven og søen" });
    await settled(card);
    await reopen();
    expect(reads()).toBe(4);
    // Each time the user opened it.
    expect(asked(hass.callWS.mock.calls, "album/opened")).toHaveLength(6);
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    // A picture of the album marked seen is not told seen again.
    await tap(card, '.gallery-thumb[aria-label="Billede 2 af 5"]');
    await settled(card);
    expect(told()).toBe(1);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    await reopen();
    expect(reads()).toBe(5);
    // Another login's end leaves this one's.
    hass.connection.entryChanged("entry-b", "loaded");
    hass.connection.entryChanged("entry-b", "not_loaded");
    await settled(card);
    await reopen();
    expect(reads()).toBe(5);
    hass.connection.entryChanged("entry-a", "not_loaded");
    hass.connection.entryChanged("entry-a", "loaded");
    await settled(card);
    await reopen();
    expect(reads()).toBe(6);
  });

  it("shows its window modal again when the card comes back to the page", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    const shown = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    // Home Assistant takes a dashboard hidden five minutes off the page, and puts it back.
    card.remove();
    document.body.append(card);
    await settled(card);
    expect(shown).toHaveBeenCalledTimes(1);
    expect(all(card, "dialog[open] .gallery-thumb")).toHaveLength(5);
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
    expect(texts(card, "dialog .viewer-caption")).toEqual(["Vis original"]);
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
    const count = (): string[] => texts(card, "dialog .viewer-count");
    await swipeOn(card, -200, 0, { x: 300 });
    expect(count()).toEqual(["Billede 2 af 6"]);
    await swipeOn(card, 200, 0, { x: 100 });
    expect(count()).toEqual(["Billede 1 af 6"]);
    // Two fingers are no swipe, nor is a finger the stage never saw come down, nor a short move.
    pointer(card, "pointerdown", { x: 100 });
    pointer(card, "pointerdown", { x: 140, id: 2 });
    pointer(card, "pointerup", { x: 300, id: 2 });
    pointer(card, "pointerup", { x: 300 });
    pointer(card, "pointermove", { x: 300, id: 7 });
    pointer(card, "pointerup", { x: 300, id: 7 });
    await swipeOn(card, 20, 0, { x: 100 });
    expect(count()).toEqual(["Billede 1 af 6"]);
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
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

  it("zooms a picture from its file on a double tap, and shows it as large as it fits on the next", async () => {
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
    expect(shownAs(card)).toBe("translate(0px, 0px) scale(2.5)");
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toHaveLength(1);
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
    await twice(card);
    expect(media()).toBe("https://media.example/1l.jpg");
    expect(shownAs(card)).toBe("");
    await twice(card);
    present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-step.is-next")).click();
    await settled(card);
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
    expect(shownAs(card)).toBe("");
    expect(media()).toBe("https://media.example/2.jpg");
    expect(texts(card, "dialog .viewer-caption > span")).toEqual(["Kun tekst"]);
    await twice(card);
    expect(media()).toBe("https://media.example/2.jpg");
    present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-step.is-next")).click();
    await settled(card);
    await twice(card);
    expect(media()).toBe("https://media.example/3l.jpg");
  });

  it("zooms in around the place double tapped, as far as the picture's edges, a narrow one kept in the middle", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    sized(card, 400, 300);
    natural(card, 1200, 900);
    await twice(card, { x: 100, y: 150 });
    expect(shownAs(card)).toBe("translate(150px, 0px) scale(2.5)");
    await twice(card, { x: 100, y: 150 });
    expect(shownAs(card)).toBe("");
    await twice(card, { x: 0, y: 0 });
    expect(shownAs(card)).toBe("translate(300px, 225px) scale(2.5)");
    await twice(card);
    natural(card, 600, 1200);
    await twice(card, { x: 300, y: 150 });
    expect(shownAs(card)).toBe("translate(0px, 0px) scale(2.5)");
  });

  it("zooms with two fingers around their middle, held back past its bounds and eased back to them", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    sized(card, 400, 300);
    natural(card, 1200, 900);
    const style = (): CSSStyleDeclaration =>
      present(root(card).querySelector<HTMLElement>("dialog .viewer-media")).style;
    pointer(card, "pointerdown", { x: 150 });
    pointer(card, "pointerdown", { x: 250, id: 2 });
    pointer(card, "pointermove", { x: 50 });
    pointer(card, "pointermove", { x: 350, id: 2 });
    expect(shownAs(card)).toBe("translate(0px, 0px) scale(3)");
    expect(style().transition).toBe("none");
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
    // The finger left on the picture moves it.
    pointer(card, "pointerup", { x: 350, id: 2 });
    pointer(card, "pointermove", { x: 90 });
    expect(shownAs(card)).toBe("translate(40px, 0px) scale(3)");
    pointer(card, "pointerup", { x: 90 });
    await settled(card);
    expect(shownAs(card)).toBe("translate(40px, 0px) scale(3)");
    expect(style().transition).toBe("");
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toHaveLength(1);
    pointer(card, "pointerdown", { x: 150 });
    pointer(card, "pointerdown", { x: 250, id: 2 });
    pointer(card, "pointermove", { x: 650, id: 2 });
    const held = /scale\(([\d.]+)\)$/.exec(shownAs(card));
    expect(Number(held?.[1])).toBeGreaterThan(4);
    expect(Number(held?.[1])).toBeLessThan(15);
    pointer(card, "pointerup", { x: 650, id: 2 });
    pointer(card, "pointerup", { x: 150 });
    await settled(card);
    const most = /^translate\((-?[\d.]+)px, 0px\) scale\(4\)$/.exec(shownAs(card));
    expect(Math.abs(Number(most?.[1]))).toBeLessThanOrEqual(600);
    pointer(card, "pointerdown", { x: 100 });
    pointer(card, "pointerdown", { x: 300, id: 2 });
    pointer(card, "pointermove", { x: 110, id: 2 });
    expect(shownAs(card)).toMatch(/ scale\(0\.5\)$/);
    pointer(card, "pointerup", { x: 110, id: 2 });
    pointer(card, "pointerup", { x: 100 });
    await settled(card);
    expect(shownAs(card)).toBe("");
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
  });

  it("moves a zoomed picture with one finger as far as its edges, and neither steps nor closes then", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    sized(card, 400, 300);
    natural(card, 1200, 900);
    await twice(card);
    expect(shownAs(card)).toBe("translate(0px, 0px) scale(2.5)");
    await swipeOn(card, -100, 50, { y: 150 });
    expect(shownAs(card)).toBe("translate(-100px, 50px) scale(2.5)");
    pointer(card, "pointerdown");
    pointer(card, "pointermove", { x: -200 });
    expect(shownAs(card)).toMatch(/^translate\(-366\.66+\d*px, 50px\) scale\(2\.5\)$/);
    pointer(card, "pointerup", { x: -200 });
    await settled(card);
    expect(shownAs(card)).toBe("translate(-300px, 50px) scale(2.5)");
    await swipeOn(card, 0, 400);
    await swipeOn(card, -300, 0);
    expect(shownAs(card)).toBe("translate(-300px, 225px) scale(2.5)");
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 5"]);
    expect(all(card, "dialog.viewer")).toHaveLength(1);
  });

  it("zooms and moves with the mouse: a double click, a drag, and the wheel with the control key", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    sized(card, 400, 300);
    const mouse = { pointerType: "mouse" };
    await swipeOn(card, -200, 0, mouse);
    pointer(card, "pointerdown", { ...mouse, button: 2 });
    pointer(card, "pointerup", { ...mouse, button: 2 });
    await settled(card);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 5"]);
    expect(shownAs(card)).toBe("");
    await twice(card, { ...mouse, x: 100 });
    expect(shownAs(card)).toBe("translate(150px, 0px) scale(2.5)");
    await swipeOn(card, -100, 0, { ...mouse, y: 150 });
    expect(shownAs(card)).toBe("translate(50px, 0px) scale(2.5)");
    const wheel = (deltaY: number, ctrlKey = true): boolean => {
      const event = new WheelEvent("wheel", { deltaY, bubbles: true, cancelable: true });
      // The test's browser keeps neither the keys nor the place of a wheel's event.
      Object.defineProperties(event, {
        ctrlKey: { value: ctrlKey },
        clientX: { value: 300 },
        clientY: { value: 150 },
      });
      present(root(card).querySelector("dialog .viewer-stage")).dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(wheel(-100, false)).toBe(false);
    expect(shownAs(card)).toBe("translate(50px, 0px) scale(2.5)");
    expect(wheel(-100)).toBe(true);
    expect(shownAs(card)).toMatch(/^translate\(20(\.0+\d*)?px, 0px\) scale\(4\)$/);
    expect(wheel(300)).toBe(true);
    expect(shownAs(card)).toMatch(/ scale\(2\.42\d*\)$/);
    for (let n = 0; n < 3; n++) wheel(1000);
    await settled(card);
    expect(shownAs(card)).toBe("");
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
  });

  it("leaves a touch on a video to its controls, and steps by a swipe beside it, never zooming it", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, 'dialog .gallery-thumb[aria-label^="Video"]');
    expect(texts(card, "dialog .viewer-count")).toEqual(["Video 3 af 5"]);
    sized(card, 400, 300);
    const video = { selector: " video" };
    await twice(card, video);
    vi.advanceTimersByTime(DOUBLE_TAP);
    await settled(card);
    pointer(card, "pointerdown", { ...video, x: 150 });
    pointer(card, "pointerdown", { ...video, x: 250, id: 2 });
    pointer(card, "pointermove", { ...video, x: 350, id: 2 });
    pointer(card, "pointerup", { ...video, x: 350, id: 2 });
    pointer(card, "pointerup", { ...video, x: 150 });
    const wheel = new WheelEvent("wheel", { deltaY: -100, cancelable: true });
    Object.defineProperty(wheel, "ctrlKey", { value: true });
    present(root(card).querySelector("dialog .viewer-stage")).dispatchEvent(wheel);
    await settled(card);
    expect(wheel.defaultPrevented).toBe(false);
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
    // Dragged along its seek bar, it does not step.
    await swipeOn(card, -200, 0, video);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Video 3 af 5"]);
    pointer(card, "pointerdown", { x: 150 });
    pointer(card, "pointerdown", { x: 250, id: 2 });
    pointer(card, "pointermove", { x: 350, id: 2 });
    pointer(card, "pointerup", { x: 350, id: 2 });
    pointer(card, "pointerup", { x: 150 });
    await settled(card);
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
    await swipeOn(card, -200, 0);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 4 af 5"]);
  });

  it("keeps a zoomed picture within its edges when the screen is turned, and lets go when it closes", async () => {
    const watched: (() => void)[] = [];
    let let_go = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(changed: () => void) {
          watched.push(changed);
        }
        observe(): void {
          return undefined;
        }
        disconnect(): void {
          let_go += 1;
        }
      },
    );
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    sized(card, 400, 300);
    natural(card, 1200, 900);
    const turned = (): void => {
      for (const changed of watched) changed();
    };
    turned();
    expect(shownAs(card)).toBe("");
    await twice(card, { x: 0, y: 0 });
    expect(shownAs(card)).toBe("translate(300px, 225px) scale(2.5)");
    sized(card, 300, 300);
    pointer(card, "pointerdown");
    turned();
    expect(shownAs(card)).toBe("translate(300px, 225px) scale(2.5)");
    pointer(card, "pointerup");
    turned();
    await settled(card);
    expect(shownAs(card)).toBe("translate(225px, 131.25px) scale(2.5)");
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    expect(let_go).toBe(1);
    vi.unstubAllGlobals();
  });

  it("takes a picture easing to rest where it is seen when a finger touches it", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    sized(card, 400, 300);
    natural(card, 1200, 900);
    await twice(card);
    const seen = vi
      .spyOn(window, "getComputedStyle")
      .mockReturnValue({ transform: "matrix(2, 0, 0, 2, 40, 10)" } as CSSStyleDeclaration);
    pointer(card, "pointerdown");
    pointer(card, "pointermove", { x: 210 });
    expect(shownAs(card)).toBe("translate(50px, 10px) scale(2)");
    pointer(card, "pointerup", { x: 210 });
    seen.mockRestore();
  });

  it("zooms by Safari's trackpad gesture around the pointer, but not while fingers touch the screen", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    sized(card, 400, 300);
    natural(card, 1200, 900);
    const gesture = (type: string, values: Record<string, number> = {}): boolean => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      for (const [name, value] of Object.entries(values))
        Object.defineProperty(event, name, { value });
      present(root(card).querySelector("dialog .viewer-stage")).dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(gesture("gesturestart")).toBe(true);
    gesture("gesturechange", { scale: 2, clientX: 300, clientY: 150 });
    expect(shownAs(card)).toBe("translate(-100px, 0px) scale(2)");
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toEqual([]);
    gesture("gestureend", { scale: 2 });
    await settled(card);
    expect(shownAs(card)).toBe("translate(0px, 0px) scale(2)");
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toHaveLength(1);
    pointer(card, "pointerdown");
    pointer(card, "pointerdown", { id: 2 });
    expect(gesture("gesturestart")).toBe(false);
    pointer(card, "pointerup", { id: 2 });
    pointer(card, "pointerup");
    await tap(card, 'dialog [aria-label="Næste"]');
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(all(card, "dialog video")).toHaveLength(1);
    expect(gesture("gesturestart")).toBe(false);
  });

  it("says the original is on its way while a picture is zoomed", async () => {
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album": () => ({
          ...ALBUM,
          total: 1,
          media: [{ id: 1, large: "l1.jpg", url: "f1.jpg" }],
        }),
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    expect(all(card, "dialog .viewer-loading")).toEqual([]);
    await twice(card);
    expect(texts(card, "dialog .viewer-loading")).toEqual(["Henter original …"]);
    present(root(card).querySelector("dialog .viewer-media")).dispatchEvent(new Event("load"));
    await settled(card);
    expect(all(card, "dialog .viewer-loading")).toEqual([]);
  });

  it("says by its button, zoomed too, that the original could not be loaded, and tries again on a tap", async () => {
    const images: HTMLImageElement[] = [];
    vi.spyOn(window, "Image").mockImplementation(function (this: HTMLImageElement) {
      images.push(this);
      return this;
    });
    const { card } = await mount(GALLERY, "thu-1000", {
      language: "en",
      commands: commands({
        "aula_connect/album": () => ({
          ...ALBUM,
          total: 1,
          media: [{ id: 1, large: "l1.jpg", url: "f1.jpg" }],
        }),
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const media = (): Element => present(root(card).querySelector("dialog .viewer-media"));
    await twice(card);
    expect(media().getAttribute("src")).toBe("f1.jpg");
    media().dispatchEvent(new Event("error"));
    await settled(card);
    expect(media().getAttribute("src")).toBe("l1.jpg");
    const retry = (): HTMLButtonElement =>
      present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-loading button"));
    expect(retry().textContent.trim()).toBe(
      "Could not load the original\u00a0–\u2060\u00a0try again",
    );
    expect(root(card).querySelector("dialog .viewer-loading")?.getAttribute("role")).toBe("status");
    expect(retry().disabled).toBe(false);
    expect(root(card).querySelector("dialog .viewer-loading")?.getAttribute("role")).toBe("status");
    // The large picture's failing tells nothing of the original.
    media().dispatchEvent(new Event("error"));
    await settled(card);
    expect(retry().textContent.trim()).toBe(
      "Could not load the original\u00a0–\u2060\u00a0try again",
    );
    retry().click();
    await settled(card);
    expect(texts(card, "dialog .viewer-loading")).toEqual(["Loading original …"]);
    expect(media().getAttribute("src")).toBe("f1.jpg");
    const asked = present(images.find((image) => image.src === "f1.jpg"));
    asked.onload?.call(asked, new Event("load"));
    await settled(card);
    expect(all(card, "dialog .viewer-loading")).toEqual([]);
    expect(media().getAttribute("src")).toBe("f1.jpg");
  });

  it("lets go of a swipe the browser takes over, and eases a zoom it takes over back to its bounds", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    sized(card, 400, 300);
    natural(card, 1200, 900);
    pointer(card, "pointerdown", { x: 300 });
    pointer(card, "pointermove", { x: 100 });
    expect(shownAs(card)).toBe("translateX(-200px)");
    pointer(card, "pointercancel", { x: 100 });
    await settled(card);
    expect(shownAs(card)).toBe("");
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 5"]);
    // A pointer the stage loses is let go as one the browser takes over.
    pointer(card, "pointerdown", { x: 300 });
    pointer(card, "pointermove", { x: 100 });
    pointer(card, "lostpointercapture", { x: 100 });
    await settled(card);
    expect(shownAs(card)).toBe("");
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 5"]);
    // A second finger turns a swipe into a pinch.
    pointer(card, "pointerdown", { x: 300 });
    pointer(card, "pointermove", { x: 200 });
    pointer(card, "pointerdown", { x: 300, id: 2 });
    expect(shownAs(card)).toBe("");
    pointer(card, "pointermove", { x: 400, id: 2 });
    pointer(card, "pointercancel", { x: 400, id: 2 });
    pointer(card, "pointercancel", { x: 200 });
    await settled(card);
    expect(shownAs(card)).toBe("translate(0px, 0px) scale(2)");
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 5"]);
    pointer(card, "pointerdown");
    pointer(card, "pointercancel");
    vi.advanceTimersByTime(DOUBLE_TAP);
    await settled(card);
    expect(shownAs(card)).toBe("translate(0px, 0px) scale(2)");
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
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
    // Zoomed, a tap does the same, and two taps far apart are two taps.
    await twice(card);
    await once(card);
    expect(all(card, "dialog.viewer.is-bare")).toHaveLength(1);
    touchOnce(card, { x: 20, y: 20 });
    touchOnce(card, { x: 300, y: 200 });
    await settled(card);
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
    vi.advanceTimersByTime(DOUBLE_TAP);
    await settled(card);
    expect(all(card, "dialog.viewer.is-bare")).toHaveLength(1);
    expect(all(card, "dialog .viewer-stage.is-zoomed")).toHaveLength(1);
    await once(card);
    await tap(card, 'dialog [aria-label="Næste"]');
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(all(card, "dialog video")).toHaveLength(1);
    await once(card, { selector: " video" });
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
    // Beside the video, as where there is no picture, a tap waits for no second.
    touchOnce(card);
    await settled(card);
    expect(all(card, "dialog.viewer.is-bare")).toHaveLength(1);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    await tap(card, "dialog .gallery-thumb");
    expect(all(card, "dialog.viewer.is-bare")).toEqual([]);
  });

  it("shows the information on a swipe up, closes it and then the picture on a swipe down, but not while zoomed", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    await swipeOn(card, 150, 120);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 5"]);
    await swipeOn(card, -150, 120);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 2 af 5"]);
    await swipeOn(card, 10, -30);
    await swipeOn(card, 10, 60);
    expect(all(card, "dialog .viewer-info")).toEqual([]);
    expect(all(card, "dialog.viewer")).toHaveLength(1);
    await swipeOn(card, 10, -200);
    expect(all(card, "dialog.viewer.is-info .viewer-info")).toHaveLength(1);
    await swipeOn(card, 10, 200);
    expect(all(card, "dialog .viewer-info")).toEqual([]);
    expect(all(card, "dialog.viewer")).toHaveLength(1);
    await twice(card);
    await swipeOn(card, 0, 200);
    await swipeOn(card, 0, -200);
    expect(all(card, "dialog.viewer")).toHaveLength(1);
    expect(all(card, "dialog .viewer-info")).toEqual([]);
    await twice(card);
    await swipeOn(card, 40, 200);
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
    const media = (): HTMLElement =>
      present(root(card).querySelector<HTMLElement>("dialog .viewer-media"));
    const at = (type: string, x: number, y: number, id = 1): void => {
      pointer(card, type, { x, y, id });
    };
    at("pointermove", 120, 100);
    expect(media().style.transform).toBe("");
    at("pointerdown", 100, 100);
    at("pointermove", 60, 105);
    expect(media().style.transform).toBe("translateX(-40px)");
    at("pointermove", 100, 300);
    expect(media().style.transform).toBe("translateY(200px) scale(0.8)");
    at("pointermove", 100, 150);
    expect(media().style.transform).toBe("translateY(50px) scale(0.95)");
    at("pointermove", 100, 40);
    expect(media().style.transform).toBe("translateY(-20px) scale(1)");
    at("pointerup", 100, 110);
    expect(media().style.transform).toBe("");
    expect(media().style.transition).toBe("");
    await settled(card);
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(all(card, "dialog .viewer-none")).toHaveLength(1);
    at("pointerdown", 100, 100);
    at("pointerdown", 140, 100, 2);
    at("pointerup", 140, 100, 2);
    at("pointerup", 100, 100);
    at("pointerdown", 100, 100);
    at("pointermove", 60, 100);
    at("pointerup", 160, 100);
    await settled(card);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 2"]);
  });

  it("loads a picture's original on its own button, says while it comes, and shows it once it has", async () => {
    const images: HTMLImageElement[] = [];
    vi.spyOn(window, "Image").mockImplementation(function (this: HTMLImageElement) {
      images.push(this);
      return this;
    });
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album": () => ({
          ...ALBUM,
          total: 5,
          media: [
            { id: 1, large: "l1.jpg", url: "f1.jpg" },
            { id: 2, large: "l2.jpg", url: "f2.jpg" },
            { id: 3, url: "f3.jpg" },
            { id: 4, video: true, large: "l4.jpg", url: "v4.mp4" },
            { id: 5, large: "l5.jpg" },
          ],
        }),
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    const button = (): HTMLButtonElement | null =>
      root(card).querySelector<HTMLButtonElement>("dialog .viewer-original");
    const src = (): string | null | undefined =>
      root(card).querySelector("dialog .viewer-media")?.getAttribute("src");
    expect(src()).toBe("l1.jpg");
    expect(button()?.textContent.trim()).toBe("Vis original");
    expect(button()?.disabled).toBe(false);
    expect(all(card, 'dialog .viewer-bar [aria-label="Hent"]')).toHaveLength(1);
    present(button()).click();
    await settled(card);
    const asked = present(images.find((image) => image.src === "f1.jpg"));
    expect(button()?.textContent.trim()).toBe("Henter original …");
    expect(button()?.disabled).toBe(true);
    expect(src()).toBe("l1.jpg");
    asked.onload?.call(asked, new Event("load"));
    await settled(card);
    expect(src()).toBe("f1.jpg");
    expect(button()?.textContent.trim()).toBe("Original");
    expect(button()?.disabled).toBe(true);
    // An original that cannot be read says so by its button, which asks for it again.
    await tap(card, 'dialog [aria-label="Næste"]');
    present(button()).click();
    await settled(card);
    const failed = present(images.find((image) => image.src === "f2.jpg"));
    failed.onerror?.call(failed, new Event("error"));
    await settled(card);
    expect(src()).toBe("l2.jpg");
    expect(button()?.textContent.trim()).toBe(
      "Kunne ikke hente originalen\u00a0–\u2060\u00a0prøv igen",
    );
    expect(texts(card, 'dialog .sr[role="status"]')).toEqual([
      "Kunne ikke hente originalen – prøv igen",
    ]);
    expect(button()?.disabled).toBe(false);
    expect(texts(card, 'dialog .sr[role="status"]')).toEqual([
      "Kunne ikke hente originalen – prøv igen",
    ]);
    // The large picture's load tells nothing of the original.
    present(root(card).querySelector("dialog .viewer-media")).dispatchEvent(new Event("load"));
    await settled(card);
    expect(button()?.textContent.trim()).toBe(
      "Kunne ikke hente originalen\u00a0–\u2060\u00a0prøv igen",
    );
    // Zoomed, the large picture stands in until the original is asked for again; once it has
    // come, it stays.
    await twice(card);
    expect(src()).toBe("l2.jpg");
    present(root(card).querySelector<HTMLButtonElement>("dialog .viewer-loading button")).click();
    await settled(card);
    expect(src()).toBe("f2.jpg");
    present(root(card).querySelector("dialog .viewer-media")).dispatchEvent(new Event("load"));
    present(root(card).querySelector("dialog .viewer-media")).dispatchEvent(new Event("load"));
    await twice(card);
    expect(src()).toBe("f2.jpg");
    expect(button()?.textContent.trim()).toBe("Original");
    await tap(card, 'dialog [aria-label="Forrige"]');
    expect(src()).toBe("f1.jpg");
    await tap(card, 'dialog [aria-label="Næste"]');
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(src()).toBe("f3.jpg");
    expect(button()?.textContent.trim()).toBe("Original");
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(all(card, "dialog video")).toHaveLength(1);
    expect(button()).toBeNull();
    await tap(card, 'dialog [aria-label="Næste"]');
    expect(src()).toBe("l5.jpg");
    expect(button()).toBeNull();
    expect(all(card, 'dialog .viewer-bar [aria-label="Hent"]')).toEqual([]);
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

  it("opens no file where it cannot be read whose address is not one a link may lead to", async () => {
    const opened = vi.spyOn(window, "open").mockImplementation(() => null);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("not fetched"))),
    );
    await saveFile("javascript:alert(1)", "x.jpg");
    expect(opened).not.toHaveBeenCalled();
    await saveFile("https://media.example/a.jpg", "a.jpg");
    expect(opened).toHaveBeenCalledWith("https://media.example/a.jpg", "_blank", "noopener");
    vi.unstubAllGlobals();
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

  it("says why the pictures could not be read, offering to read them again, and when the album has none", async () => {
    const { card, hass } = await mount(GALLERY, "thu-1000", {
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
    expect(all(card, "dialog .gallery-slot")).toEqual([]);
    // The count's place is kept, so that nothing moves.
    expect(all(card, "dialog .detail-labels .gallery-count-slot")).toHaveLength(1);
    expect(texts(card, "dialog .refresh-button")).toEqual(["Opdater"]);
    await tap(card, "dialog .refresh-button");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album")).toHaveLength(2);
    expect(all(card, "dialog .alert")).toHaveLength(1);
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

  it("shows the album's pictures seen once it is marked seen", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(all(card, ".gallery-thumb.is-unread")).toHaveLength(2);
    await tap(card, "dialog .window-actions .filled-button", "Markér som set");
    await settled(card);
    expect(windowText(card)).toContain("Markeret som set");
    expect(all(card, ".gallery-thumb.is-unread")).toEqual([]);
    expect(all(card, "dialog .gallery-dot")).toEqual([]);
  });

  it("keeps a picture seen whose answer comes after its album was marked seen", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { card } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/media/shown": () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    await settled(card);
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    await tap(card, "dialog .window-actions .filled-button", "Markér som set");
    await settled(card);
    answer({ marked: 1 });
    await settled(card);
    expect(windowText(card)).toContain("Markeret som set");
    expect(all(card, ".gallery-thumb.is-unread")).toEqual([]);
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

describe("marking an album seen where Aula answered with an error", () => {
  it("reads it back, and tells Aula again on a tap where it was not done", async () => {
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/album/seen": outcomes(["unknown", "after"], { marked: 2 }),
        "aula_connect/check": checks(["not_done"]),
      }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som set");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(asked(hass.callWS.mock.calls, "check")).toEqual([
      { type: "aula_connect/check", unsettled_id: "u-own" },
    ]);
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    await tap(card, "dialog .window-actions .filled-button", "Markér som set");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album/seen")).toHaveLength(2);
    expect(windowText(card)).toContain("Markeret som set");
    expect(texts(card, "dialog .after-error")).toEqual([after("billederne er markeret som set")]);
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

  it("keeps the albums in Aula's order, the newest pictures first, whatever day each was made", () => {
    const [first] = ALBUMS.albums as [(typeof ALBUMS.albums)[number]];
    const album = (id: number, time: string | null) => ({ ...first, id, time, unread: 0 });
    const view = galleryView(
      [
        {
          entry: IDA,
          data: [
            album(1, "2026-08-14T08:00:00Z"),
            album(2, "2026-10-28T08:00:00Z"),
            album(3, null),
          ] as never,
          error: undefined,
          loading: false,
        },
        {
          entry: present(SECOND_ENTRY[0]),
          data: [album(2, "2026-10-28T08:00:00Z"), album(4, "2026-10-29T08:00:00Z")] as never,
          error: undefined,
          loading: false,
        },
      ],
      "Europe/Copenhagen",
    );
    expect(view.items.map((item) => item.album.id)).toEqual([1, 2, 3, 4]);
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
    await expect(
      markAlbumSeen(() => Promise.resolve({ marked: 2, after_error: true }), "entry-a", 1),
    ).resolves.toEqual({ marked: 2, afterError: true });
    await expect(markAlbumSeen(() => Promise.resolve(null), "entry-a", 1)).resolves.toEqual({
      marked: 0,
      afterError: false,
    });
  });
});
