import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setLook } from "../../src/core/selection.ts";
import type { Child, PackChange, PackItem, WeekData } from "../../src/core/types.ts";
import { lostCommand, present, rejectedWith, wsError } from "../fake-hass.ts";
import { all, mount, unmountAll, type MountOptions } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, packChange, packItem } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, windowText } from "./family-helpers.ts";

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
  it("is what Aula Connect sends for the day, in its subject's colour, with the icon sent or one by its name", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(card, ".ov-pack .pack-item")).toEqual([
      "Idrætstaske (ændret)",
      "Badetøj",
      "Madpakke",
    ]);
    expect(icons(".ov-pack .pack-item ha-icon:not(.thing-more)", card)).toEqual([
      "mdi:bag-personal",
      "mdi:swim",
      "mdi:food-apple-outline",
    ]);
    const [bag, swim, lunch] = all(card, ".ov-pack .pack-item");
    expect(bag?.getAttribute("style")).toBe("--subject: #4db6ac");
    expect(swim?.tagName).toBe("SPAN");
    expect(lunch?.getAttribute("style")).toBeNull();
  });

  it("ends in one icon, the arrow that opens it, a change telling only a screen reader", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(icons(".ov-pack button.pack-item ha-icon", card)).toEqual([
      "mdi:bag-personal",
      "mdi:chevron-right",
      "mdi:food-apple-outline",
      "mdi:chevron-right",
    ]);
    expect(texts(card, ".ov-pack .pack-item .sr")).toEqual(["(ændret)"]);
  });

  it("without contents, a text or a change touching it is no button", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: packed([]) }));
    expect(texts(card, ".ov-pack button.pack-item")).toEqual(["Idrætstaske (ændret)", "Madpakke"]);
    expect(texts(card, ".ov-pack span.pack-item")).toEqual(["Badetøj"]);
  });
});

describe("a thing's window", () => {
  it("lists what it holds for the child, with icons, its text, and the changes that touched it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack button.pack-item");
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
    await tap(card, ".ov-pack button.pack-item");
    expect(texts(card, "dialog .pack-change-sub")).toEqual([
      "Fra 1. okt. til 30. nov. · Lise Testesen",
    ]);
  });

  it("with only a text shows the text", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack button.pack-item", "Madpakke");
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
    await tap(card, ".ov-pack button.pack-item");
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
    await tap(card, ".ov-pack button.pack-item");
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
      throw wsError("home_assistant_error", "x");
    });
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/delete": remove } }),
    );
    await tap(card, ".ov-pack button.pack-item");
    await tap(card, "dialog .pack-delete");
    expect(texts(card, "dialog .pack-change .alert")).toEqual([
      "Aula Connect kunne ikke slette det lige nu. Prøv igen.",
    ]);
  });

  it("forgets a delete refused as the connection went, once the connection is back", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack button.pack-item");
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
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack button.pack-item");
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
    await tap(card, ".ov-pack button.pack-item");
    expect(all(card, "dialog .pack-delete, dialog .pack-edit")).toEqual([]);
    expect(texts(card, "dialog .pack-change-title")).toHaveLength(2);
  });
});

describe("a thing on the board", () => {
  it("is a tile in its subject's colour, the day's own with the day's icon", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(card, ".board-thing")).toEqual([
      "Idrætstaske til Idræt (ændret)",
      "Badetøj til Idræt",
      "Madpakke",
    ]);
    expect(icons(".board-thing .board-thing-for ha-icon", card)[2]).toBe("mdi:calendar-today");
    expect(texts(card, ".board-pack-head")).toEqual(["Husk at pakke Ret"]);
  });

  it("opens a window that shows what it holds as tiles, and its changes", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, "button.board-thing");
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
    const { card } = await mount(WEEK, "thu-1010", options());
    expect(texts(card, '[data-block="task"] button.pack-item')).toEqual([
      "Idrætstaske (ændret)",
      "Madpakke",
    ]);
    expect(texts(card, '[data-block="task"] .pack-source')).toEqual(["Idræt"]);
    await tap(card, '[data-block="task"] button.pack-item');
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
  return vi
    .fn<() => unknown>(() => ({ deleted: true }))
    .mockImplementationOnce(() => rejectedWith(lostCommand()));
}

describe("a delete of a change of what is brought, its answer lost with the connection", () => {
  it("says the answer did not come back, and deletes it again on a tap, as a delete done stays done", async () => {
    const remove = lostOnce();
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/delete": remove } }),
    );
    await tap(card, ".ov-pack button.pack-item");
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
    await tap(card, ".ov-pack button.pack-item");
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

  function chosen(card: Parameters<typeof all>[0]): string[] {
    return all(card, 'dialog [aria-labelledby="thing-icon"] .icon-choice[aria-pressed="true"]').map(
      (cell) => cell.getAttribute("aria-label") ?? "",
    );
  }

  it("is set on every change that brings it that day, on a tap, and shown as Aula Connect sends it", async () => {
    const set = vi.fn(() => ({ change: {} }));
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: brought(), commands: { "aula_connect/pack/change/icon": set } }),
    );
    await tap(card, ".ov-pack button.pack-item", "Kastanjer");
    expect(texts(card, "dialog #thing-icon")).toEqual(["Ikon (valgfrit)"]);
    expect(
      all(card, 'dialog [aria-labelledby="thing-icon"] .icon-choice:not(.icon-more)').map((cell) =>
        cell.getAttribute("aria-label"),
      ),
    ).toEqual(["Blade", "Taske", "Tøj", "Sko", "Mad"]);
    expect(chosen(card)).toEqual([]);
    await tap(card, 'dialog .icon-choice[aria-label="Blade"]');
    expect(set).toHaveBeenCalledTimes(2);
    expect(hass.callWS).toHaveBeenCalledWith({
      type: "aula_connect/pack/change/icon",
      entry_id: "entry-a",
      change_id: "c4",
      icon: "mdi:leaf",
    });
    expect(hass.callWS).toHaveBeenCalledWith({
      type: "aula_connect/pack/change/icon",
      entry_id: "entry-a",
      change_id: "c5",
      icon: "mdi:leaf",
    });
    expect(chosen(card)).toEqual(["Blade"]);
    const week = hass.connection.subscriptions.find(
      (item) =>
        item.message.type === "aula_connect/week/subscribe" && item.message.child_id === 1001,
    );
    week?.callback(brought("mdi:leaf")(present(CHILDREN[0])));
    await settled(card);
    expect(chosen(card)).toEqual(["Blade"]);
    expect(icons("dialog .thing-icon ha-icon", card)).toEqual(["mdi:leaf"]);
    await tap(card, 'dialog .icon-choice[aria-label="Blade"]');
    expect(hass.callWS).toHaveBeenLastCalledWith({
      type: "aula_connect/pack/change/icon",
      entry_id: "entry-a",
      change_id: "c5",
      icon: null,
    });
    week?.callback(brought("mdi:camera-outline")(present(CHILDREN[0])));
    await settled(card);
    expect(chosen(card)).toEqual(["Kamera"]);
  });

  it("offers the icons given before first, and names an icon from outside the set by its name", async () => {
    const used = (child: Child): WeekData => ({
      ...brought("mdi:rocket-launch")(child),
      used: [
        { name: "Glimmer", icon: null },
        { name: "Telt", icon: "mdi:tent" },
      ],
    });
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: used }));
    await tap(card, ".ov-pack button.pack-item", "Kastanjer");
    expect(
      all(card, 'dialog [aria-labelledby="thing-icon"] .icon-choice:not(.icon-more)').map((cell) =>
        cell.getAttribute("aria-label"),
      ),
    ).toEqual(["Blade", "Telt", "Taske", "Tøj", "rocket launch"]);
    expect(chosen(card)).toEqual(["rocket launch"]);
  });

  it("is chosen from every icon", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: brought(), commands: { "aula_connect/pack/change/icon": () => ({}) } }),
    );
    await tap(card, ".ov-pack button.pack-item", "Kastanjer");
    await tap(card, "dialog .icon-more");
    await tap(card, 'dialog .icon-choice[aria-label="Telt"]');
    expect(hass.callWS).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "aula_connect/pack/change/icon", icon: "mdi:tent" }),
    );
    expect(find(card, "dialog .icon-more").getAttribute("aria-expanded")).toBe("true");
  });

  it("says it could not be set, and shows the icon Aula Connect has", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: brought("mdi:leaf"),
        commands: {
          "aula_connect/pack/change/icon": () => {
            throw wsError("home_assistant_error", "x");
          },
        },
      }),
    );
    await tap(card, ".ov-pack button.pack-item", "Kastanjer");
    await tap(card, 'dialog .icon-choice[aria-label="Taske"]');
    expect(texts(card, "dialog .thing-icon-field .alert")).toHaveLength(1);
    expect(chosen(card)).toEqual(["Blade"]);
  });

  it("is not offered for a thing of the standard, nor without the right to change what is brought", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: brought() }));
    await tap(card, ".ov-pack button.pack-item", "Idrætstaske");
    expect(all(card, "dialog #thing-icon")).toEqual([]);
    unmountAll();
    const children = CHILDREN.map((child) => ({
      ...child,
      allowed: child.allowed.filter((change) => change !== "pack_changes"),
    }));
    const other = await mount(OVERVIEW, "thu-1000", options({ week: brought(), children }));
    await tap(other.card, ".ov-pack button.pack-item", "Kastanjer");
    expect(all(other.card, "dialog #thing-icon")).toEqual([]);
  });
});
