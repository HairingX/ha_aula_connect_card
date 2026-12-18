import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import { lostCommand, present, wsError, type FakeHass } from "../fake-hass.ts";
import { ALBUM, ALBUMS, POSTS } from "../fixtures/family.ts";
import type { Card } from "../fixtures/mount.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { listed } from "../fixtures/listed.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import { checks, outcomes, sentOf, UNKNOWN } from "./outcome-helpers.ts";

const NEWS = "aula-connect-news-card";
const GALLERY = "aula-connect-gallery-card";
const BUTTON = "dialog .window-actions .filled-button";
const POST = '[data-detail="post|9001"]';
const ALBUM_ONE = '[data-detail="album|701"]';

const BAD = /\bundefined\b|\bnull\b|\bNaN\b|\[object|\bkg[A-Z]\w+|\b[a-z]+_[a-z_]+\b|\{[a-z_]+\}/;

type Answer = (message: Record<string, unknown>) => unknown;
interface Held {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

function holding(list: Held[]): () => Promise<unknown> {
  return () =>
    new Promise((resolve, reject) => {
      list.push({ resolve, reject });
    });
}

async function flush(card: Card): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
  }
}

function clean(views: readonly string[]): void {
  expect(views.length).toBeGreaterThan(1);
  expect(flashes(views).filter((view) => view !== views[views.length - 1])).toEqual([]);
  expect(blanks(views)).toEqual([]);
  expect(views.filter((view) => BAD.test(view))).toEqual([]);
}

function busy(card: Card, flow: Flow): boolean {
  const button = find(card, flow.button);
  return button.disabled || button.getAttribute("aria-disabled") === "true";
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval"] });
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

interface Flow {
  readonly name: string;
  readonly tag: string;
  readonly open: string;
  readonly command: string;
  readonly label: { da: string; en: string };
  /** The button that sends the change. */
  readonly button: string;
  readonly done: { da: string; en: string };
  readonly commands: Record<string, Answer>;
  readonly answer: Record<string, unknown>;
}

const FLOWS: readonly Flow[] = [
  {
    name: "a post marked read",
    tag: NEWS,
    open: POST,
    command: "post/mark_seen",
    label: { da: "Markér som læst", en: "Mark as read" },
    button: BUTTON,
    done: { da: "Markeret som læst", en: "Marked as read" },
    commands: { "aula_connect/post/subscribe": () => POSTS },
    answer: { notifications_deleted: 1 },
  },
  {
    name: "an album marked seen",
    tag: GALLERY,
    open: ALBUM_ONE,
    command: "album/mark_seen",
    label: { da: "Markér som set", en: "Mark as seen" },
    button: "dialog .gallery-seen .text-button",
    done: { da: "Markeret som set", en: "Marked as seen" },
    commands: {
      "aula_connect/album/subscribe": () => ALBUMS,
      "aula_connect/album/get": () => ALBUM,
      "aula_connect/album/mark_opened": () => ({ notifications_deleted: 0 }),
    },
    answer: { notifications_deleted: 2 },
  },
];

async function start(
  flow: Flow,
  answer: Answer,
  extra: Record<string, Answer> = {},
  language = "da",
): Promise<{ card: Card; hass: FakeHass }> {
  const { card, hass } = await mount(flow.tag, "thu-1000", {
    language,
    commands: { ...flow.commands, [`aula_connect/${flow.command}`]: answer, ...extra },
  });
  await tap(card, flow.open);
  await flush(card);
  return { card, hass };
}

describe.each(FLOWS)("$name, while it runs and for every answer", (flow) => {
  it("answered at once: one send, the button named, then done", async () => {
    const { card, hass } = await start(flow, () => flow.answer);
    expect(find(card, flow.button).textContent).toContain(flow.label.da);
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    const views = frames.stop();
    clean(views);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    expect(windowText(card)).toContain(flow.done.da);
    expect(all(card, flow.button)).toEqual([]);
  });

  it("answered slowly: the button waits, a second tap sends nothing, then done", async () => {
    const list: Held[] = [];
    const { card, hass } = await start(flow, holding(list));
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.da);
    expect(busy(card, flow)).toBe(true);
    expect(windowText(card)).toContain("Sender");
    find(card, flow.button).click();
    await flush(card);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    present(list[0]).resolve(flow.answer);
    await flush(card);
    const views = frames.stop();
    clean(views);
    expect(windowText(card)).toContain(flow.done.da);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
  });

  it.each([
    "home_assistant_error",
    "not_allowed",
    "not_found",
    "invalid_format",
    "service_validation_error",
  ])("refused with %s: says so, sends once, and offers it again", async (code) => {
    const { card, hass } = await start(flow, () => {
      throw wsError(code, "Refused");
    });
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    const views = frames.stop();
    clean(views);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(windowText(card)).not.toContain(flow.done.da);
    expect(busy(card, flow)).toBe(false);
    expect(find(card, flow.button).textContent).toContain(flow.label.da);
  });

  it("done though Aula answered with an error: says both", async () => {
    const { card, hass } = await start(flow, outcomes(["after"], flow.answer));
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    clean(frames.stop());
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    expect(windowText(card)).toContain(flow.done.da);
    expect(texts(card, "dialog .after-error")).toHaveLength(1);
  });

  it("found not done: says so and offers it again, which then goes", async () => {
    const { card, hass } = await start(flow, outcomes(["not_done", "ok"], flow.answer));
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    clean(frames.stop());
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(busy(card, flow)).toBe(false);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    expect(sentOf(hass, flow.command)).toHaveLength(2);
    expect(windowText(card)).toContain(flow.done.da);
  });

  it("unknown, then Tjek igen finds it done: never offered again meanwhile", async () => {
    const { card, hass } = await start(flow, outcomes(["unknown"]), {
      "aula_connect/unsettled/check": checks(["done"]),
    });
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(busy(card, flow)).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await flush(card);
    clean(frames.stop());
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    expect(sentOf(hass, "unsettled/check")).toHaveLength(1);
    expect(windowText(card)).toContain(flow.done.da);
  });

  it("unknown, then Tjek igen finds it not done: offered again", async () => {
    const { card, hass } = await start(flow, outcomes(["unknown"]), {
      "aula_connect/unsettled/check": checks(["not_done"]),
    });
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await flush(card);
    clean(frames.stop());
    expect(busy(card, flow)).toBe(false);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    expect(windowText(card)).not.toContain(flow.done.da);
  });

  it("its answer lost: says so, and once connected asks what became of the tap", async () => {
    const { card, hass } = await start(flow, () => {
      throw lostCommand();
    });
    const frames = recordFrames(card);
    hass.connection.emit("disconnected");
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    hass.connection.emit("ready");
    await flush(card);
    clean(frames.stop());
    expect(sentOf(hass, flow.command).length).toBeLessThanOrEqual(1);
    expect(windowText(card)).not.toContain(flow.done.da);
  });

  it("answer lost with the connection up: asks the tap once connected again", async () => {
    const { card, hass } = await start(flow, () => {
      throw lostCommand();
    });
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    expect(windowText(card)).toContain("Forbindelsen til Home Assistant blev afbrudt");
    hass.connection.emit("disconnected");
    hass.connection.emit("ready");
    await flush(card);
    clean(frames.stop());
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    expect(busy(card, flow)).toBe(true);
    find(card, flow.button).click();
    await flush(card);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
  });

  it("refused as the same change is unsettled: held as that change, never offered again", async () => {
    const { card, hass } = await start(flow, outcomes(["unsettled"]), {
      "aula_connect/unsettled/check": checks(["unknown"]),
    });
    hass.connection.unsettled.push(
      listed({
        id: "u-own",
        command: flow.command,
        about:
          flow.command === "post/mark_seen"
            ? { from: null, to: null, post_id: 9001 }
            : { from: null, to: null, album_id: 701 },
      }),
    );
    hass.connection.listUnsettled();
    await flush(card);
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    clean(frames.stop());
    expect(windowText(card)).toContain("Den samme ændring er sendt før");
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    expect(all(card, "dialog .alert.error")).toEqual([]);
    expect(busy(card, flow)).toBe(true);
    find(card, flow.button).click();
    await flush(card);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
  });

  it("not noted by Aula Connect: nothing sent, offered again", async () => {
    const { card } = await start(flow, outcomes(["not_written", "ok"], flow.answer));
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(busy(card, flow)).toBe(false);
    await tap(card, flow.button, flow.label.da);
    await flush(card);
    expect(windowText(card)).toContain(flow.done.da);
  });

  it("closed while it sends and opened again: one send, no stray words", async () => {
    const list: Held[] = [];
    const { card, hass } = await start(flow, holding(list));
    await tap(card, flow.button, flow.label.da);
    await tap(card, 'dialog [aria-label="Luk"]');
    await flush(card);
    expect(windowText(card)).toBe("");
    present(list[0]).resolve(flow.answer);
    await flush(card);
    const frames = recordFrames(card);
    await tap(card, flow.open);
    await flush(card);
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(views.filter((view) => BAD.test(view))).toEqual([]);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
  });

  it("in English: no Danish while it sends and after", async () => {
    const list: Held[] = [];
    const { card } = await start(flow, holding(list), {}, "en");
    expect(find(card, flow.button).textContent).toContain(flow.label.en);
    const frames = recordFrames(card);
    await tap(card, flow.button, flow.label.en);
    present(list[0]).resolve(flow.answer);
    await flush(card);
    const views = frames.stop();
    clean(views);
    expect(views.filter((view) => /\b(Sender|Markeret|Markér)\b/.test(view))).toEqual([]);
    expect(windowText(card)).toContain(flow.done.en);
  });
});

describe("an album's window while its pages come", () => {
  it("opens with tiles standing in, never blank, and shows the pictures once read", async () => {
    const list: Held[] = [];
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: {
        "aula_connect/album/subscribe": () => ALBUMS,
        "aula_connect/album/get": holding(list),
      },
    });
    const frames = recordFrames(card);
    await tap(card, ALBUM_ONE);
    await flush(card);
    expect(windowText(card)).toContain("Udflugt til skoven");
    present(list[0]).resolve({ ...ALBUM, media_count: 7, more: true });
    await flush(card);
    clean(frames.stop());
    expect(all(card, ".gallery-thumb")).toHaveLength(5);
    expect(sentOf(hass, "album/get")).toEqual([
      { type: "aula_connect/album/get", entry_id: "entry-a", album_id: 701, page: 0 },
    ]);
  });

  it("says why a page could not be read, and reads it again on a tap without a flash", async () => {
    let fail = true;
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: {
        "aula_connect/album/subscribe": () => ALBUMS,
        "aula_connect/album/get": () => {
          if (fail) throw wsError("home_assistant_error", "Aula could not be reached");
          return ALBUM;
        },
      },
    });
    await tap(card, ALBUM_ONE);
    await flush(card);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    fail = false;
    const frames = recordFrames(card);
    await tap(card, "dialog .refresh-button");
    await flush(card);
    clean(frames.stop());
    expect(all(card, "dialog .alert")).toEqual([]);
    expect(all(card, ".gallery-thumb")).toHaveLength(5);
    expect(sentOf(hass, "album/get")).toHaveLength(2);
  });
});

describe("pictures opened and an album opened, as Aula marks them", () => {
  it.each([
    ["answered", (): unknown => ({ notifications_deleted: 1 })],
    [
      "refused",
      (): unknown => {
        throw wsError("home_assistant_error", "Refused");
      },
    ],
    [
      "lost",
      (): unknown => {
        throw lostCommand();
      },
    ],
    [
      "not loaded",
      (): unknown => {
        throw wsError("not_found", "Not loaded");
      },
    ],
  ] as const)("an album opened %s is told once, and its window stands", async (_, answer) => {
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: {
        "aula_connect/album/subscribe": () => ALBUMS,
        "aula_connect/album/get": () => ALBUM,
        "aula_connect/album/mark_opened": answer,
      },
    });
    const frames = recordFrames(card);
    await tap(card, ALBUM_ONE);
    await flush(card);
    clean(frames.stop());
    expect(sentOf(hass, "album/mark_opened")).toHaveLength(1);
    expect(all(card, "dialog .alert")).toEqual([]);
    expect(all(card, ".gallery-thumb")).toHaveLength(5);
    await tap(card, 'dialog [aria-label="Luk"]');
  });

  it("a picture shown is told once; refused, it stays new and nothing says so", async () => {
    const shown = vi.fn(() => {
      throw wsError("home_assistant_error", "Refused");
    });
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: {
        "aula_connect/album/subscribe": () => ALBUMS,
        "aula_connect/album/get": () => ALBUM,
        "aula_connect/media/mark_seen": shown,
      },
    });
    await tap(card, ALBUM_ONE);
    await flush(card);
    await tap(card, ".gallery-thumb");
    await flush(card);
    await tap(card, '.viewer-button[aria-label="Alle billeder"]');
    await flush(card);
    expect(sentOf(hass, "media/mark_seen")).toHaveLength(1);
    expect(all(card, ".gallery-thumb.is-unread")).toHaveLength(2);
    expect(all(card, "dialog .alert")).toEqual([]);
  });

  it("a picture shown answered slowly is told once, opened twice meanwhile", async () => {
    const list: Held[] = [];
    const { card, hass } = await mount(GALLERY, "thu-1000", {
      commands: {
        "aula_connect/album/subscribe": () => ALBUMS,
        "aula_connect/album/get": () => ALBUM,
        "aula_connect/media/mark_seen": holding(list),
      },
    });
    await tap(card, ALBUM_ONE);
    await flush(card);
    await tap(card, ".gallery-thumb");
    await tap(card, '.viewer-button[aria-label="Alle billeder"]');
    await tap(card, ".gallery-thumb");
    await tap(card, '.viewer-button[aria-label="Alle billeder"]');
    expect(sentOf(hass, "media/mark_seen")).toHaveLength(1);
    present(list[0]).resolve({ notifications_deleted: 1 });
    await flush(card);
    expect(all(card, ".gallery-thumb.is-unread")).toHaveLength(1);
  });
});

describe("Opdater on Nyheder and Billeder", () => {
  it.each([
    { tag: NEWS, kind: "post", feed: { "aula_connect/post/subscribe": () => POSTS } },
    {
      tag: GALLERY,
      kind: "album",
      feed: { "aula_connect/album/subscribe": () => ALBUMS },
    },
  ])(
    "$kind: one read per tap while it runs, and a refusal said without losing the list",
    async ({ tag, kind, feed }) => {
      const list: Held[] = [];
      const { card, hass } = await mount(tag, "thu-1000", {
        commands: { ...feed, "aula_connect/refresh": holding(list) },
      });
      const read = (each: Card): string => texts(each, ".body").join(" ");
      const before = all(card, ".news-item, .gallery-tile, [data-detail]").length;
      const frames = recordFrames(card, read);
      await tap(card, ".refresh-button", "Opdater");
      expect(texts(card, ".refresh-button")).toEqual(["Opdaterer…"]);
      find(card, ".refresh-button").click();
      await flush(card);
      expect(sentOf(hass, "refresh")).toEqual([
        { type: "aula_connect/refresh", entry_id: "entry-a", kind },
      ]);
      present(list[0]).reject(wsError("home_assistant_error", "Aula could not be reached"));
      await flush(card);
      const views = frames.stop();
      expect(views.length).toBeGreaterThan(1);
      expect(blanks(views)).toEqual([]);
      expect(views.filter((view) => BAD.test(view))).toEqual([]);
      expect(texts(card, ".refresh-button")).toEqual(["Opdater"]);
      expect(all(card, ".news-item, .gallery-tile, [data-detail]").length).toBe(before);
    },
  );
});
