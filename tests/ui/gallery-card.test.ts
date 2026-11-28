import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectGalleryCard } from "../../src/cards/gallery-card.ts";
import { fetchAlbum, fetchAlbums, markAlbumSeen } from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { galleryView } from "../../src/model/gallery.ts";
import { present, wsError } from "../fake-hass.ts";
import { ALBUM, ALBUMS, SECOND_ENTRY } from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, windowText } from "./family-helpers.ts";

const GALLERY = "aula-connect-gallery-card";
const OVERVIEW = "aula-connect-overview-card";
const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);
const ALBUM_ONE = '[data-detail="album|701"]';

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/albums": () => ALBUMS,
    "aula_connect/album": () => ALBUM,
    "aula_connect/album/seen": () => ({ marked: 2 }),
    ...overrides,
  };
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
    expect(texts(card, ".gallery-badge")).toEqual(["2 nye"]);
    expect(all(card, ".gallery-album.is-new")).toHaveLength(1);
    expect(all(card, ".gallery-cover img")).toHaveLength(2);
    expect(all(card, ".gallery-cover .gallery-none")).toHaveLength(1);
  });

  it("says while the albums come, why they could not be read, and when there are none", async () => {
    const { card: waiting } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/albums": () => new Promise(() => undefined) }),
    });
    expect(all(waiting, ".status")).toHaveLength(1);
    unmountAll();
    const { card: broken } = await mount(GALLERY, "thu-1000", {
      commands: commands({
        "aula_connect/albums": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      }),
    });
    await settled(broken);
    expect(all(broken, ".alert")).toHaveLength(1);
    unmountAll();
    const { card: none } = await mount(GALLERY, "thu-1000", {
      commands: commands({ "aula_connect/albums": () => ({ albums: [] }) }),
    });
    expect(texts(none, ".empty")).toEqual(["Ingen albummer"]);
  });

  it("counts the new pictures on the overview's tile", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", { commands: commands() });
    expect(texts(card, ".ov-tile").at(-1)).toBe("2 Billeder");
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
    expect(all(card, "dialog .gallery-thumb.is-new")).toHaveLength(2);
    expect(all(card, "dialog .gallery-play")).toHaveLength(1);
    await tap(card, "dialog .window-actions .text-button", "Vis flere (2)");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album").map((message) => message.index)).toEqual([0, 5]);
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(7);
    expect(texts(card, "dialog .window-actions .text-button")).toEqual([]);
  });

  it("shows a picture large, with the children tagged, and steps through them", async () => {
    const { card } = await mount(GALLERY, "thu-1000", { commands: commands() });
    await tap(card, ALBUM_ONE);
    await settled(card);
    await tap(card, "dialog .gallery-thumb");
    expect(windowText(card)).toContain("Billede 1 af 5");
    expect(all(card, "dialog img.gallery-large")).toHaveLength(1);
    expect(texts(card, "dialog .gallery-tagged > span:not(.ov-minis)")).toEqual(["Ida"]);
    expect(windowText(card)).toContain("Svampe ved søen");
    const previous = (): HTMLButtonElement => find(card, "dialog .gallery-steps .icon-button");
    const next = (): HTMLButtonElement =>
      present(all(card, "dialog .gallery-steps .icon-button")[1] as HTMLButtonElement | undefined);
    expect(previous().disabled).toBe(true);
    next().click();
    await settled(card);
    next().click();
    await settled(card);
    expect(windowText(card)).toContain("Video 3 af 5");
    const video = present(root(card).querySelector("dialog video"));
    expect(video.getAttribute("src")).toBe("https://media.example/video.mp4");
    next().click();
    await settled(card);
    expect(texts(card, "dialog .gallery-tagged > span:not(.ov-minis)")).toEqual(["Ida og Oskar"]);
    next().click();
    await settled(card);
    expect(next().disabled).toBe(true);
    expect(all(card, "dialog .gallery-caption")).toEqual([]);
    previous().click();
    await settled(card);
    expect(windowText(card)).toContain("Billede 4 af 5");
    await tap(card, "dialog .gallery-steps .text-button", "Alle billeder");
    expect(all(card, "dialog .gallery-thumb")).toHaveLength(5);
  });

  it("shows what Aula gives of a picture without its pictures", async () => {
    const bare = {
      ...ALBUM,
      total: 4,
      media: [
        { id: 1, video: true, url: "https://media.example/1.mp4", children: [] },
        { id: 2, url: "https://media.example/2.jpg", description: "Kun tekst", children: [] },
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
    expect(all(card, "dialog .gallery-thumb .gallery-none")).toHaveLength(2);
    const next = async (): Promise<void> => {
      present(
        all(card, "dialog .gallery-steps .icon-button")[1] as HTMLButtonElement | undefined,
      ).click();
      await settled(card);
    };
    const large = (attribute: string) =>
      root(card).querySelector("dialog .gallery-large")?.getAttribute(attribute);
    await tap(card, "dialog .gallery-thumb");
    expect(large("poster")).toBeNull();
    await next();
    expect(large("src")).toBe("https://media.example/2.jpg");
    expect(texts(card, "dialog .gallery-caption")).toEqual(["Kun tekst"]);
    await next();
    expect(large("src")).toBe("https://media.example/3s.jpg");
    await next();
    expect(large("poster")).toBe("https://media.example/4s.jpg");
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
  it("tells Aula once, on a tap, through each login its pictures are new to, and reads the albums again", async () => {
    const albums = vi.fn(() => ALBUMS);
    const seen = vi.fn(() => ({ marked: 2 }));
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      commands: commands({ "aula_connect/albums": albums, "aula_connect/album/seen": seen }),
    });
    await tap(card, ALBUM_ONE);
    await settled(card);
    expect(seen).not.toHaveBeenCalled();
    await tap(card, "dialog .window-actions .filled-button", "Markér som set");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "album/seen")).toEqual([
      { type: "aula_connect/album/seen", entry_id: "entry-a", album_id: 701 },
      { type: "aula_connect/album/seen", entry_id: "entry-b", album_id: 701 },
    ]);
    expect(windowText(card)).toContain("Markeret som set");
    expect(all(card, "dialog .window-actions .filled-button")).toEqual([]);
    expect(albums.mock.calls.length).toBeGreaterThan(2);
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
    expect(all(off, "dialog .off")).toHaveLength(1);
    expect(all(off, "dialog .window-actions .filled-button")).toEqual([]);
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
          { ...first, new: 0 },
          { ...first, id: 9, time: null, new: 0 },
        ]),
        load(present(SECOND_ENTRY[0]), [{ ...first, new: 3 }]),
        { entry: OSKAR, data: undefined, error: new Error("down"), loading: false },
      ],
      "Europe/Copenhagen",
    );
    expect(view.items.map((item) => [item.album.id, item.fresh, item.from.length])).toEqual([
      [701, 3, 1],
      [9, 0, 0],
    ]);
    expect(view.items[0]?.entry).toBe(IDA);
    expect(view.fresh).toBe(3);
    expect(view.errors).toHaveLength(1);
  });

  it("takes an album and a picture only with an id, and their fields only with their types", async () => {
    await expect(
      fetchAlbums(
        () =>
          Promise.resolve({
            albums: [{ id: 1, title: 7, thumbnails: ["a.jpg", "", 3], new: -1 }, { title: "x" }],
          }),
        "entry-a",
      ),
    ).resolves.toEqual([
      {
        id: 1,
        title: "",
        description: "",
        time: null,
        creator: null,
        thumbnails: ["a.jpg"],
        new: 0,
      },
    ]);
    await expect(fetchAlbums(() => Promise.resolve(null), "entry-a")).resolves.toEqual([]);
    const page = await fetchAlbum(
      () =>
        Promise.resolve({
          album: { title: "No id" },
          total: 2,
          index: 0,
          media: [{ id: 5, video: "yes", children: [1001, "1002", 1.5], new: 1 }, { video: true }],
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
          children: [1001],
          new: false,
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
