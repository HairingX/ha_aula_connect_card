import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setLook } from "../../src/core/selection.ts";
import type { Child, PackChange, PackItem, WeekData } from "../../src/core/types.ts";
import { lostCommand, present, rejectedWith, sendingOffContract, wsError } from "../fake-hass.ts";
import { all, mount, unmountAll, type MountOptions } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, packChange, packItem } from "../fixtures/week.ts";
import { root, settled, tap, texts, windowText } from "./family-helpers.ts";

const OVERVIEW = "aula-connect-overview-card";
const WEEK = "aula-connect-week-card";
const THURSDAY = "2026-10-29";

const BAG = packItem("Idrætstaske", {
  icon: "mdi:bag-personal",
  text: "Pakkes aftenen før.",
  subject: "IDR",
  contents: [
    { name: "Håndklæde", icon: "mdi:shower-head" },
    { name: "Indesko", icon: null },
  ],
  changed: true,
});
const PACK: readonly PackItem[] = [
  BAG,
  packItem("Badetøj", { subject: "IDR" }),
  packItem("Madpakke", { text: "Uden nødder." }),
];
const CHANGES: readonly PackChange[] = [
  packChange("c1", { from: THURSDAY, to: THURSDAY }),
  packChange("c2", {
    from: "2026-10-01",
    to: null,
    kind: "add",
    where: { kind: "subject", name: "IDR" },
    thing: "Idrætstaske",
    replaces: null,
    author: null,
  }),
  packChange("c3", {
    from: "2026-11-02",
    to: "2026-11-06",
    kind: "remove",
    where: { kind: "day", name: null },
    thing: null,
    replaces: "Madpakke",
  }),
];

/** Ida's and Oskar's Thursday with Ida's things to bring, and the changes as given. */
function packed(changes: readonly PackChange[] = CHANGES): (child: Child) => WeekData {
  return (child) => ({
    ...scenarioNamed("thu-1000").data(child),
    ...(child.child_id === 1001 ? { pack: { [THURSDAY]: [...PACK] }, changes: [...changes] } : {}),
    things: [{ name: "Idrætstaske", icon: "mdi:bag-personal" }],
  });
}

function options(more: Partial<MountOptions> = {}): MountOptions {
  return { week: packed(), config: { children: [1001] }, ...more };
}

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

describe("a thing to bring", () => {
  it("is what Aula Connect sends for the day, by subject in its colour, with the icon sent or one by its name", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(card, ".nx-chip-name")).toEqual(["Idrætstaske", "Badetøj", "Madpakke"]);
    expect(icons(".nx-chip-tick .nx-chip-icon", card)).toEqual([
      "mdi:bag-personal",
      "mdi:swim",
      "mdi:food-apple-outline",
    ]);
    const [sport, day] = all(card, ".nx-pack-row");
    expect(sport?.getAttribute("style")).toBe("--subject: #4db6ac");
    expect(day?.getAttribute("style")).toBe("");
  });

  it("opens a window only where it holds something, has a text or a change touches it", async () => {
    // A thing's text is the pack window's, not moved to the API's contract yet.
    sendingOffContract();
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: packed([]) }));
    expect(texts(card, ".nx-chip-more .sr")).toEqual([
      "Vis Idrætstaske",
      "(ændret)",
      "Vis Madpakke",
    ]);
  });
});

describe("a thing's window", () => {
  it("lists what it holds for the child, with icons, its text, and the changes that touched it", async () => {
    // A thing's text is the pack window's, not moved to the API's contract yet.
    sendingOffContract();
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".nx-pack .nx-chip-more");
    expect(texts(card, "dialog .detail-title")).toEqual(["Idrætstaske"]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["Til Ida"]);
    expect(icons("dialog .thing-icon ha-icon", card)).toEqual(["mdi:bag-personal"]);
    expect(texts(card, "dialog .detail-heading")).toEqual(["Indeholder", "Ændringer"]);
    expect(texts(card, "dialog .thing-contents li")).toEqual(["Håndklæde", "Indesko"]);
    expect(icons("dialog .thing-contents ha-icon", card)).toEqual([
      "mdi:shower-head",
      "mdi:shoe-sneaker",
    ]);
    expect(texts(card, "dialog .thing-text")).toEqual(["Pakkes aftenen før."]);
    expect(texts(card, "dialog .pack-change-title")).toEqual([
      "Indesko i stedet for Sko i Idrætstaske",
      "Også Idrætstaske til Idræt",
    ]);
    expect(texts(card, "dialog .pack-change-sub")).toEqual([
      "Kun torsdag 29. okt. · Lise Testesen",
      "Fra 1. okt. · Automatisk",
    ]);
    await tap(card, "dialog .detail-close");
    expect(windowText(card)).toBe("");
  });

  it("says the days a change lasts to, where a later change ends it", async () => {
    const ended = packChange("c4", { from: "2026-10-01", to: null, ends: "2026-11-30" });
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: packed([ended]) }));
    await tap(card, ".nx-pack .nx-chip-more");
    expect(texts(card, "dialog .pack-change-sub")).toEqual([
      "Fra 1. okt. til 30. nov. · Lise Testesen",
    ]);
  });

  it("with only a text shows the text", async () => {
    // A thing's text is the pack window's, not moved to the API's contract yet.
    sendingOffContract();
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".nx-pack .nx-chip-more", "Madpakke");
    expect(all(card, "dialog .thing-contents")).toEqual([]);
    expect(texts(card, "dialog .thing-text")).toEqual(["Uden nødder."]);
    expect(texts(card, "dialog .detail-heading")).toEqual([]);
  });

  it("deletes a change on a tap, once, and leaves it out from then on", async () => {
    const remove = vi.fn(() => null);
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/delete": remove } }),
    );
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-delete");
    expect(remove).toHaveBeenCalledTimes(1);
    expect(hass.callWS).toHaveBeenCalledWith({
      type: "aula_connect/pack/change/delete",
      entry_id: "entry-a",
      change_id: "c1",
    });
    expect(texts(card, "dialog .pack-change-title")).toEqual(["Også Idrætstaske til Idræt"]);
  });

  it("says a delete answered not found does not know the login or the child, and offers it again", async () => {
    let fails = true;
    const remove = vi.fn(() => {
      if (fails) throw wsError("not_found", "gone");
      return null;
    });
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/delete": remove } }),
    );
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-delete");
    expect(texts(card, "dialog .pack-change .alert")).toEqual([
      "Aula Connect kender ikke dette login eller barn lige nu. Genindlæs siden, og prøv igen.",
    ]);
    fails = false;
    await tap(card, "dialog .pack-delete");
    expect(remove).toHaveBeenCalledTimes(2);
    expect(texts(card, "dialog .pack-change-title")).toEqual(["Også Idrætstaske til Idræt"]);
  });

  it("says a delete that failed could not be deleted", async () => {
    const remove = vi.fn(() => {
      throw wsError("unknown_error", "x");
    });
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/delete": remove } }),
    );
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-delete");
    expect(texts(card, "dialog .pack-change .alert")).toEqual([
      "Aula Connect kunne ikke slette det lige nu. Prøv igen.",
    ]);
  });

  it("forgets a delete refused as the connection went, once the connection is back", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".nx-pack .nx-chip-more");
    hass.connection.connected = false;
    await tap(card, "dialog .pack-delete");
    expect(texts(card, "dialog .pack-change .alert")).toEqual([
      "Intet blev sendt: forbindelsen til Home Assistant er afbrudt.",
    ]);
    hass.connection.emit("disconnected");
    await settled(card);
    hass.connection.emit("ready");
    await settled(card);
    expect(texts(card, "dialog .pack-change .alert")).toEqual([]);
  });

  it("shows what Aula Connect sends now while it is open", async () => {
    // A thing's text is the pack window's, not moved to the API's contract yet.
    sendingOffContract();
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".nx-pack .nx-chip-more");
    const week = hass.connection.subscriptions.find(
      (item) =>
        item.message.type === "aula_connect/week/subscribe" && item.message.child_id === 1001,
    );
    const data = packed([])(present(CHILDREN[0]));
    week?.callback({
      ...data,
      pack: { [THURSDAY]: [{ ...BAG, contents: [], text: "Ny tekst." }] },
    });
    await settled(card);
    expect(texts(card, "dialog .thing-text")).toEqual(["Ny tekst."]);
    expect(all(card, "dialog .pack-change")).toEqual([]);
  });

  it("offers neither Ret nor Slet where the child's entry does not allow changes", async () => {
    const children = CHILDREN.map((child) => ({
      ...child,
      allowed: child.allowed.filter((change) => change !== "pack_changes"),
    }));
    const { card } = await mount(OVERVIEW, "thu-1000", options({ children }));
    expect(all(card, ".pack-edit")).toEqual([]);
    await tap(card, ".nx-pack .nx-chip-more");
    expect(all(card, "dialog .pack-delete, dialog .pack-edit")).toEqual([]);
    expect(texts(card, "dialog .pack-change-title")).toHaveLength(2);
  });
});

describe("a thing on the board", () => {
  it("is a tile in its subject's colour, the day's own with the day's icon", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(card, ".nx-tile-name")).toEqual(["Idrætstaske", "Badetøj", "Madpakke"]);
    expect(icons(".nx-tile .board-thing-for ha-icon", card)[2]).toBe("mdi:calendar-today");
    expect(all(card, ".nx-tile")[0]?.getAttribute("style")).toBe("--subject: #4db6ac");
  });

  it("opens a window that shows what it holds as tiles, and its changes", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".nx-tile-more");
    expect(all(card, "dialog .thing-contents")).toEqual([]);
    expect(texts(card, "dialog .board-tiles .board-thing")).toEqual(["Håndklæde", "Indesko"]);
    expect(texts(card, "dialog .pack-change-title")[0]).toBe(
      "Indesko i stedet for Sko i Idrætstaske",
    );
    expect(all(card, "dialog .board-tiles button")).toEqual([]);
  });
});

describe("a thing in the week", () => {
  it("opens its window from Husk, for the day's child", async () => {
    // A thing's text is the pack window's, not moved to the API's contract yet.
    sendingOffContract();
    const { card } = await mount(WEEK, "thu-1010", options());
    expect(texts(card, '[data-block="task"] .nx-chip-name')).toEqual([
      "Idrætstaske",
      "Badetøj",
      "Madpakke",
    ]);
    expect(texts(card, '[data-block="task"] .nx-chip-more')).toEqual([
      "Vis Idrætstaske (ændret)",
      "Vis Madpakke",
    ]);
    await tap(card, '[data-block="task"] .nx-chip-more');
    expect(texts(card, "dialog .detail-meta")).toEqual(["Til Ida"]);
    expect(texts(card, "dialog .thing-contents li")).toEqual(["Håndklæde", "Indesko"]);
    expect(root(card).querySelector("dialog .window-actions .pack-edit")).not.toBeNull();
  });
});

describe("the changes in the week", () => {
  it("lists every change touching each week shown, under the child's weeks, with Slet", async () => {
    const { card } = await mount(WEEK, "thu-1010", options());
    const lists = all(card, ".week-section .week-changes");
    expect(lists).toHaveLength(2);
    expect(texts(card, ".week-section .week-changes h4")).toEqual([
      "Ændringer i ugen",
      "Ændringer i ugen",
    ]);
    expect(texts(card, ".week-section:first-of-type .week-changes .pack-change-title")).toEqual([
      "Indesko i stedet for Sko i Idrætstaske",
      "Også Idrætstaske til Idræt",
    ]);
    expect(texts(card, ".week-section:last-of-type .week-changes .pack-change-title")).toEqual([
      "Også Idrætstaske til Idræt",
      "Ikke Madpakke for hele dagen",
    ]);
    expect(texts(card, ".week-section:last-of-type .week-changes .pack-change-sub")).toEqual([
      "Fra 1. okt. · Automatisk",
      "Fra 2. nov. til 6. nov. · Lise Testesen",
    ]);
    expect(all(card, ".week-changes .pack-delete")).toHaveLength(4);
  });

  it("says nothing of a week without changes", async () => {
    const { card } = await mount(WEEK, "thu-1010", options({ week: packed([]) }));
    expect(all(card, ".week-changes")).toEqual([]);
  });
});

const NO_ANSWER_DELETE =
  "Svaret kom ikke tilbage. Du kan roligt slette igen: er ændringen allerede slettet, sker der ikke mere.";

/** A delete whose first answer the lost connection keeps away, and which is done after that. */
function lostOnce(): ReturnType<typeof vi.fn<() => unknown>> {
  return vi.fn<() => unknown>(() => ({})).mockImplementationOnce(() => rejectedWith(lostCommand()));
}

describe("a delete of a change of what is brought, its answer lost with the connection", () => {
  it("says the answer did not come back, and deletes it again on a tap, as a delete done stays done", async () => {
    const remove = lostOnce();
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/delete": remove } }),
    );
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-delete");
    expect(texts(card, "dialog .pack-change .alert")).toEqual([NO_ANSWER_DELETE]);
    expect(root(card).querySelector<HTMLButtonElement>("dialog .pack-delete")?.disabled).toBe(
      false,
    );
    await tap(card, "dialog .pack-delete");
    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove.mock.calls[1]).toEqual(remove.mock.calls[0]);
    expect(texts(card, "dialog .pack-change-title")).toEqual(["Også Idrætstaske til Idræt"]);
  });

  it("waits for the connection while it is down, and is offered again once it is back", async () => {
    const remove = lostOnce();
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/delete": remove } }),
    );
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-delete");
    hass.connection.emit("disconnected");
    await settled(card);
    expect(windowText(card)).toContain("Kan ændres, når forbindelsen er tilbage.");
    expect(root(card).querySelector("dialog .pack-delete")?.getAttribute("aria-disabled")).toBe(
      "true",
    );
    hass.connection.emit("ready");
    await settled(card);
    await tap(card, "dialog .pack-delete");
    expect(remove).toHaveBeenCalledTimes(2);
  });
});

describe("the icon of a thing a change brings, in its window", () => {
  const NUTS = packItem("Kastanjer", { changed: true });
  const BRINGS: readonly PackChange[] = [
    packChange("c4", {
      from: THURSDAY,
      to: THURSDAY,
      kind: "add",
      where: { kind: "day", name: null },
      thing: "Kastanjer",
      replaces: null,
    }),
    packChange("c5", {
      from: "2026-10-26",
      to: null,
      kind: "add",
      where: { kind: "subject", name: "IDR" },
      thing: "kastanjer ",
      replaces: null,
    }),
  ];

  function brought(icon: string | null = null): (child: Child) => WeekData {
    return (child) => ({
      ...packed([...CHANGES, ...BRINGS])(child),
      ...(child.child_id === 1001 ? { pack: { [THURSDAY]: [...PACK, { ...NUTS, icon }] } } : {}),
    });
  }

  it("is chosen in the window that changes what is brought, which its Edit opens", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: brought(), commands: { "aula_connect/pack/change/icon": () => ({}) } }),
    );
    await tap(card, ".nx-pack .nx-chip-more", "Kastanjer");
    expect(all(card, "dialog .icon-choice")).toEqual([]);
    await tap(card, "dialog .pack-edit");
    await tap(card, 'dialog .pack-line-icon[aria-label="Ikon til Kastanjer"]');
    await tap(card, 'dialog [aria-labelledby="line-icon"] .icon-choice[aria-label="Blade"]');
    await tap(card, "dialog .pack-save");
    expect(hass.callWS).toHaveBeenCalledWith({
      type: "aula_connect/pack/change/icon",
      entry_id: "entry-a",
      change_id: "c4",
      icon: "mdi:leaf",
    });
  });
});
