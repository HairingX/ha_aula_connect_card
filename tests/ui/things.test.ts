import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setLook } from "../../src/core/selection.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { root, tap, texts, windowText } from "./family-helpers.ts";

const OVERVIEW = "aula-connect-overview-card";
const WEEK = "aula-connect-week-card";

// The README's example: Ida is 1001, Oskar 1002; neither is 1003 or 1004.
const THINGS = [
  { name: "Håndklæde", icon: "mdi:shower-head" },
  { name: "Voks" },
  { name: "Hårelastik" },
  { name: "Madpakke", text: "Uden nødder." },
  { name: "Kuffert", contents: [{ thing: "Idrætstaske" }] },
  {
    name: "Idrætstaske",
    icon: "mdi:bag-personal",
    text: "Pakkes aftenen før.",
    contents: [
      { thing: "Idrætstaske" },
      { thing: "Håndklæde" },
      { thing: "Voks", for: "except", children: [1003] },
      { thing: "Hårelastik", for: "only", children: [1002] },
      { thing: "Lup", for: "only", children: [1001] },
    ],
  },
];
const CONFIG = {
  things: THINGS,
  pack_icons: { voks: "mdi:candle", håndklæde: "mdi:shower" },
  packing: [{ subject: "Idræt", items: ["idrætstaske", "Badetøj"] }],
};

function icons(selector: string, card: Parameters<typeof all>[0]): (string | null)[] {
  return all(card, selector).map((icon) => icon.getAttribute("icon"));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/aula");
});

afterEach(async () => {
  unmountAll();
  forget();
  window.localStorage.clear();
  reloadSelection();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await new Promise((resolve) => setImmediate(resolve));
});

describe("a thing that holds something", () => {
  it("opens its window from the overview's row: what it holds for the child, with icons, then its text", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", { config: CONFIG });
    expect(texts(card, ".ov-pack button.pack-item")).toEqual(["idrætstaske"]);
    expect(texts(card, ".ov-pack span.pack-item")).toEqual(["Badetøj"]);
    expect(icons(".ov-pack button.pack-item ha-icon", card)).toEqual([
      "mdi:bag-personal",
      "mdi:chevron-right",
    ]);
    await tap(card, ".ov-pack button.pack-item");
    const dialog = root(card).querySelector("dialog");
    expect(texts(card, "dialog .detail-title")).toEqual(["Idrætstaske"]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["Til Ida"]);
    expect(icons("dialog .thing-icon ha-icon", card)).toEqual(["mdi:bag-personal"]);
    expect(texts(card, "dialog .detail-heading")).toEqual(["Indeholder"]);
    expect(texts(card, "dialog .thing-contents li")).toEqual(["Håndklæde", "Voks", "Lup"]);
    expect(icons("dialog .thing-contents ha-icon", card)).toEqual([
      "mdi:shower-head",
      "mdi:candle",
      "mdi:bag-personal-outline",
    ]);
    expect(texts(card, "dialog .thing-text")).toEqual(["Pakkes aftenen før."]);
    expect(dialog?.querySelector("input, [type=checkbox]")).toBeNull();
    await tap(card, "dialog .detail-close");
    expect(windowText(card)).toBe("");
  });

  it("is a tile on the board that opens the same window", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", { config: CONFIG });
    expect(texts(card, "button.board-thing")).toEqual(["idrætstaske til Idræt"]);
    expect(texts(card, "span.board-thing")).toEqual(["Badetøj til Idræt"]);
    await tap(card, "button.board-thing");
    expect(texts(card, "dialog .detail-title")).toEqual(["Idrætstaske"]);
    expect(texts(card, "dialog .thing-text")).toEqual(["Pakkes aftenen før."]);
  });

  it("shows what it holds as the board's tiles when opened from the board", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", { config: CONFIG });
    await tap(card, "button.board-thing");
    expect(all(card, "dialog .thing-contents")).toEqual([]);
    expect(texts(card, "dialog .board-tiles .board-thing")).toEqual(["Håndklæde", "Voks", "Lup"]);
    expect(icons("dialog .board-tiles .board-thing ha-icon", card)).toEqual([
      "mdi:shower-head",
      "mdi:candle",
      "mdi:bag-personal-outline",
    ]);
    expect(all(card, "dialog .board-tiles button")).toEqual([]);
  });

  it("opens its window from Husk in the week, for the day's child", async () => {
    const { card } = await mount(WEEK, "thu-1010", { config: { ...CONFIG, children: [1001] } });
    expect(texts(card, '[data-block="task"] button.pack-item')).toEqual(["idrætstaske"]);
    await tap(card, '[data-block="task"] button.pack-item');
    expect(texts(card, "dialog .detail-meta")).toEqual(["Til Ida"]);
    expect(texts(card, "dialog .thing-contents li")).toEqual(["Håndklæde", "Voks", "Lup"]);
  });

  it("lists a thing that holds things by its name and icon only", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: { ...CONFIG, packing: [{ subject: "Idræt", items: ["Kuffert"] }] },
    });
    await tap(card, ".ov-pack button.pack-item");
    expect(texts(card, "dialog .thing-contents li")).toEqual(["Idrætstaske"]);
    expect(icons("dialog .thing-contents ha-icon", card)).toEqual(["mdi:bag-personal"]);
  });

  it("with only a text opens a window of the text", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: { ...CONFIG, packing: [{ subject: "Idræt", items: ["Madpakke"] }] },
    });
    await tap(card, ".ov-pack button.pack-item");
    expect(all(card, "dialog .thing-contents")).toEqual([]);
    expect(texts(card, "dialog .thing-text")).toEqual(["Uden nødder."]);
  });
});

describe("a thing to bring", () => {
  it("without contents or a text is as it was: no button, its icon as set", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: { ...CONFIG, packing: [{ subject: "Idræt", items: ["Voks", "Håndklæde"] }] },
    });
    expect(all(card, ".ov-pack button")).toEqual([]);
    expect(icons(".ov-pack .pack-item ha-icon", card)).toEqual(["mdi:candle", "mdi:shower-head"]);
    expect(all(card, ".ov-pack .pack-item")[0]?.getAttribute("style")).toBe("--subject: #4db6ac");
  });

  it("shows for a child only where its rule is for the child", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: {
        packing: [
          { subject: "Idræt", items: ["Bodysuit"], for: "only", children: [1002] },
          { subject: "Idræt", items: ["Idrætstøj"], for: "except", children: [1002] },
          { subject: "Idræt", items: ["Fløjte"], for: "except", children: [1001] },
        ],
      },
    });
    expect(texts(card, ".ov-pack")).toEqual(["Husk: Idrætstøj"]);
  });
});
