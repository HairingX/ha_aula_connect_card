import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setLook } from "../../src/core/selection.ts";
import type { Child, PackItem, WeekData } from "../../src/core/types.ts";
import { lostCommand, present, rejectedWith, wsError } from "../fake-hass.ts";
import { all, mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, packChange, packItem } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";

const OVERVIEW = "aula-connect-overview-card";
const WEEK = "aula-connect-week-card";
const THURSDAY = "2026-10-29";
const CLOSE = "dialog .window-actions .text-button";

const PACK: readonly PackItem[] = [
  packItem("Idrætstaske", {
    subject: "IDR",
    contents: [
      { name: "Håndklæde", icon: null },
      { name: "Indesko", icon: null },
    ],
  }),
  packItem("Badetøj", { subject: "IDR" }),
];

/** Ida's Thursday with her things to bring; Oskar brings nothing. */
function packed(child: Child): WeekData {
  return {
    ...scenarioNamed("thu-1000").data(child),
    ...(child.child_id === 1001 ? { pack: { [THURSDAY]: [...PACK] } } : {}),
    things: [
      { name: "Idrætstaske", icon: "mdi:bag-personal" },
      { name: "Madpakke", icon: null },
    ],
  };
}

function options(more: Partial<MountOptions> = {}): MountOptions {
  return {
    week: packed,
    commands: { "aula_connect/pack/change/add": () => ({ id: "new" }) },
    ...more,
  };
}

function icons(card: Card, which = ""): string[] {
  return [
    ...root(card).querySelectorAll(
      `dialog [aria-labelledby="pack-icon"] .icon-choice:not(.icon-more)${which}`,
    ),
  ].map((cell) => cell.getAttribute("aria-label") ?? "");
}

function pressed(card: Card, group: string): string[] {
  return texts(card, `dialog [aria-labelledby="${group}"] [aria-pressed="true"]`);
}

function sent(card: { calls: readonly (readonly unknown[])[] }): Record<string, unknown>[] {
  return card.calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === "aula_connect/pack/change/add");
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

describe("Ret at Husk", () => {
  it("opens the window for the day, the child chosen, at the first subject that brings something", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(card, ".ov-pack .pack-edit")).toEqual(["Ret"]);
    await tap(card, ".ov-pack .pack-edit");
    expect(texts(card, "dialog .detail-title")).toEqual(["Ret hvad der skal med"]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["Torsdag 29. okt."]);
    expect(texts(card, 'dialog [aria-labelledby="pack-for"] .choice > span:last-child')).toEqual([
      "Ida",
      "Oskar",
    ]);
    expect(
      texts(card, 'dialog [aria-labelledby="pack-for"] [aria-pressed="true"] > span:last-child'),
    ).toEqual(["Ida"]);
    expect(texts(card, 'dialog [aria-labelledby="pack-where"] .choice')).toEqual([
      "Idræt",
      "Dansk",
      "Engelsk",
      "Hele dagen",
    ]);
    expect(pressed(card, "pack-where")).toEqual(["Idræt"]);
    expect(pressed(card, "pack-what")).toEqual(["I stedet for"]);
    expect(texts(card, 'dialog [aria-labelledby="pack-out"] .choice')).toEqual([
      "Idrætstaske",
      "Badetøj",
    ]);
    expect(texts(card, 'dialog [aria-labelledby="pack-in"] .choice')).toEqual([
      "Idrætstaske",
      "Madpakke",
    ]);
    expect(pressed(card, "pack-until")).toEqual(["Samme dag"]);
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Badetøj");
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Madpakke");
    expect(find(card, "dialog .filled-button").disabled).toBe(false);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Ida");
    expect(pressed(card, "pack-for")).toEqual([]);
    expect(texts(card, "dialog .info-line")).toEqual([]);
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
  });

  it("offers to add to Husk for a child who brings nothing, where the login allows it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(all(card, ".ov-pack")).toHaveLength(1);
    expect(texts(card, ".ov-pack-none .pack-label")).toEqual(["Husk:"]);
    expect(texts(card, ".ov-pack-none .pack-none")).toEqual(["Intet"]);
    expect(texts(card, ".ov-pack-none .pack-add")).toEqual(["Tilføj"]);
    await tap(card, ".ov-pack-none .pack-add");
    expect(texts(card, "dialog .detail-title")).toEqual(["Ret hvad der skal med"]);
    expect(
      texts(card, 'dialog [aria-labelledby="pack-for"] [aria-pressed="true"] > span:last-child'),
    ).toEqual(["Oskar"]);
    expect(pressed(card, "pack-what")).toEqual(["Tilføj"]);
    unmountAll();
    const children = CHILDREN.map((child) => ({
      ...child,
      allowed: child.allowed.filter((change) => change !== "pack_changes"),
    }));
    const other = await mount(OVERVIEW, "thu-1000", options({ children }));
    expect(all(other.card, ".ov-pack-none")).toEqual([]);
  });

  it("saves a replacement for the day shown, once, and says it is saved", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack .pack-edit");
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Badetøj");
    await type(card, "dialog .pack-name", "Svømmebriller");
    expect(texts(card, "dialog .info-line")).toEqual([
      "Svømmebriller i stedet for Badetøj til Idræt · Ida",
    ]);
    await tap(card, "dialog .filled-button");
    const [saved] = sent(hass.callWS.mock);
    expect(saved?.request).toMatch(/^[0-9a-f]{32}$/);
    expect(sent(hass.callWS.mock)).toEqual([
      {
        type: "aula_connect/pack/change/add",
        entry_id: "entry-a",
        child_ids: [1001],
        from: THURSDAY,
        to: THURSDAY,
        kind: "replace",
        where: { kind: "subject", name: "IDR" },
        thing: "Svømmebriller",
        replaces: "Badetøj",
        icon: "mdi:glasses",
        request: saved?.request,
      },
    ]);
    expect(texts(card, "dialog .done-line")).toEqual(["Ændringen er gemt."]);
    await tap(card, "dialog .filled-button");
    expect(windowText(card)).toBe("");
  });

  it("gives the focus to Færdig once the change is saved", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        commands: {
          "aula_connect/pack/change/add": () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        },
      }),
    );
    await tap(card, ".ov-pack .pack-edit");
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Badetøj");
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Madpakke");
    const save = find(card, "dialog .filled-button");
    save.focus();
    save.click();
    await settled(card);
    expect(root(card).activeElement).toBe(save);
    answer({ id: "new" });
    await settled(card);
    await vi.advanceTimersByTimeAsync(10);
    expect(root(card).activeElement).toBe(find(card, "dialog .filled-button", "Færdig"));
  });

  it("adds a thing of the standard for the whole day until further notice, for both children", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack .pack-edit");
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, '[aria-labelledby="pack-where"] .choice', "Hele dagen");
    await tap(card, '[aria-labelledby="pack-what"] .choice', "Tilføj");
    expect(all(card, '[aria-labelledby="pack-out"]')).toEqual([]);
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Madpakke");
    expect(
      find<HTMLInputElement>(card, "dialog .pack-name", undefined, HTMLInputElement).value,
    ).toBe("Madpakke");
    await tap(card, '[aria-labelledby="pack-until"] .choice', "Indtil videre");
    await tap(card, "dialog .filled-button");
    expect(sent(hass.callWS.mock)).toEqual([
      expect.objectContaining({
        child_ids: [1001, 1002],
        to: null,
        kind: "add",
        where: { kind: "day", name: null },
        thing: "Madpakke",
        replaces: null,
      }),
    ]);
  });

  it("removes a thing to a date, and waits for a date that is not before the day", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack .pack-edit");
    await tap(card, '[aria-labelledby="pack-what"] .choice', "Fjern");
    expect(all(card, '[aria-labelledby="pack-in"]')).toEqual([]);
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Idrætstaske");
    await tap(card, '[aria-labelledby="pack-until"] .choice', "En dato");
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
    await type(card, 'dialog .date-field input[type="date"]', "2026-10-28");
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
    await type(card, 'dialog .date-field input[type="date"]', "2026-11-05");
    expect(texts(card, "dialog .info-line")).toEqual(["Ikke Idrætstaske til Idræt · Ida"]);
    await tap(card, "dialog .filled-button");
    expect(sent(hass.callWS.mock)).toEqual([
      expect.objectContaining({
        to: "2026-11-05",
        kind: "remove",
        thing: null,
        replaces: "Idrætstaske",
      }),
    ]);
  });

  it("says where nothing is brought to take away, and forgets the thing chosen at another place", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack .pack-edit");
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Badetøj");
    await tap(card, '[aria-labelledby="pack-where"] .choice', "Dansk");
    expect(pressed(card, "pack-where")).toEqual(["Dansk"]);
    expect(windowText(card)).toContain("Der skal intet med her nu.");
    await tap(card, '[aria-labelledby="pack-where"] .choice', "Hele dagen");
    expect(pressed(card, "pack-out")).toEqual([]);
    expect(texts(card, 'dialog [aria-labelledby="pack-out"] .choice')).toEqual([
      "Idrætstaske",
      "Badetøj",
    ]);
  });

  it("says why a save failed, and saves again only through the entries not saved yet", async () => {
    let fails = true;
    const add = vi.fn((message: Record<string, unknown>) => {
      if (fails && message.entry_id === "entry-b") throw wsError("not_allowed", "no");
      return { id: "new" };
    });
    const children = [present(CHILDREN[0]), { ...present(CHILDREN[1]), entry_id: "entry-b" }];
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ children, commands: { "aula_connect/pack/change/add": add } }),
    );
    await tap(card, ".ov-pack .pack-edit");
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Badetøj");
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Idrætstaske");
    await tap(card, "dialog .filled-button");
    expect(add.mock.calls.map(([message]) => message.entry_id)).toEqual(["entry-a", "entry-b"]);
    expect(texts(card, "dialog .alert")).toEqual([
      "Aula Connects indstillinger tillader ikke dette. Slå det til der, og prøv igen.",
    ]);
    expect(texts(card, "dialog .info-line")[1]).toBe("Gemt for Ida.");
    expect(find(card, '[aria-labelledby="pack-for"] .choice', "Ida").disabled).toBe(true);
    fails = false;
    await tap(card, "dialog .filled-button");
    expect(add.mock.calls.map(([message]) => message.entry_id)).toEqual([
      "entry-a",
      "entry-b",
      "entry-b",
    ]);
    expect(texts(card, "dialog .done-line")).toEqual(["Ændringen er gemt."]);
  });

  it("offers only the children whose entry allows changes, and asks no one where only one is", async () => {
    const children = [present(CHILDREN[0]), { ...present(CHILDREN[1]), allowed: [] }];
    const { card } = await mount(OVERVIEW, "thu-1000", options({ children }));
    await tap(card, ".ov-pack .pack-edit");
    expect(all(card, '[aria-labelledby="pack-for"]')).toEqual([]);
  });

  it("stands at the board's heading, in the week's Husk, and in a column", async () => {
    setLook("board");
    const { card: board } = await mount(OVERVIEW, "thu-1000", options());
    await tap(board, ".board-pack-head .pack-edit");
    expect(texts(board, "dialog .detail-title")).toEqual(["Ret hvad der skal med"]);
    unmountAll();
    setLook("columns");
    const { card: columns } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(columns, ".ov-pack .pack-edit")).toEqual(["Ret"]);
    unmountAll();
    const { card: week } = await mount(WEEK, "thu-1010", options({ config: { children: [1001] } }));
    await tap(week, '[data-block="task"] .note-pack .pack-edit');
    expect(texts(week, "dialog .detail-meta")).toEqual(["Torsdag 29. okt."]);
  });
});

describe("Ret where only the day brings something", () => {
  const lunch = (child: Child): WeekData => ({
    ...packed(child),
    pack: { [THURSDAY]: [packItem("Madpakke", { text: "Uden nødder." })] },
  });

  it("opens at the whole day, to take away what the day brings", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: lunch }));
    await tap(card, ".ov-pack .pack-edit");
    expect(pressed(card, "pack-where")).toEqual(["Hele dagen"]);
    expect(pressed(card, "pack-what")).toEqual(["I stedet for"]);
    expect(texts(card, 'dialog [aria-labelledby="pack-out"] .choice')).toEqual(["Madpakke"]);
  });

  it("adds to a thing that holds nothing yet", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: lunch }));
    await tap(card, ".ov-pack button.pack-item");
    await tap(card, "dialog .pack-edit");
    expect(pressed(card, "pack-what")).toEqual(["Tilføj"]);
  });
});

describe("Ret in a thing's window", () => {
  it("changes what the thing holds, choosing from what it holds now", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".ov-pack button.pack-item");
    await tap(card, "dialog .pack-edit");
    expect(texts(card, "dialog .pack-fixed")[0]).toBe("I Idrætstaske");
    expect(all(card, '[aria-labelledby="pack-where"]')).toEqual([]);
    expect(texts(card, 'dialog [aria-labelledby="pack-out"] .choice')).toEqual([
      "Håndklæde",
      "Indesko",
    ]);
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Indesko");
    await type(card, "dialog .pack-name", " Sko ");
    await tap(card, "dialog .filled-button");
    expect(sent(hass.callWS.mock)).toEqual([
      expect.objectContaining({
        where: { kind: "thing", name: "Idrætstaske" },
        thing: "Sko",
        replaces: "Indesko",
      }),
    ]);
    expect(root(card).querySelector("dialog .done-line")).not.toBeNull();
  });
});

const NO_ANSWER_SAVE =
  "Svaret kom ikke tilbage. Du kan roligt gemme igen her: ændringen gemmes kun én gang.";

/** An add whose first answer the lost connection keeps away, and which is kept after that. */
function lostOnce(): ReturnType<typeof vi.fn<(message: Record<string, unknown>) => unknown>> {
  return vi
    .fn<(message: Record<string, unknown>) => unknown>(() => ({ id: "new" }))
    .mockImplementationOnce(() => rejectedWith(lostCommand()));
}

async function replaceBadetoj(card: Card): Promise<void> {
  await tap(card, ".ov-pack .pack-edit");
  await tap(card, '[aria-labelledby="pack-out"] .choice', "Badetøj");
  await tap(card, '[aria-labelledby="pack-in"] .choice', "Madpakke");
}

describe("a change of what is brought, its answer lost with the connection", () => {
  it("says the answer did not come back, and saves it again on a tap, as a change is kept only once", async () => {
    const add = lostOnce();
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/add": add } }),
    );
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([NO_ANSWER_SAVE]);
    expect(find(card, "dialog .filled-button").disabled).toBe(false);
    await tap(card, "dialog .filled-button");
    const [first, again] = sent(hass.callWS.mock);
    expect(again).toEqual(first);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("from a thing's window, is offered again", async () => {
    const add = lostOnce();
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/add": add } }),
    );
    await tap(card, ".ov-pack button.pack-item");
    await tap(card, "dialog .pack-edit");
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Indesko");
    await type(card, "dialog .pack-name", "Sko");
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([NO_ANSWER_SAVE]);
    await tap(card, "dialog .filled-button");
    expect(add).toHaveBeenCalledTimes(2);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("is not said saved by the same change the week listed already", async () => {
    const theirs = packChange("theirs", {
      from: THURSDAY,
      to: THURSDAY,
      kind: "replace",
      where: { kind: "subject", name: "IDR" },
      thing: "Madpakke",
      replaces: "Badetøj",
      author: "Anden Forælder",
    });
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: (child) => ({ ...packed(child), changes: child.child_id === 1001 ? [theirs] : [] }),
        commands: { "aula_connect/pack/change/add": lostOnce() },
      }),
    );
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    expect(windowText(card)).not.toContain("Ændringen er gemt.");
    expect(texts(card, "dialog .alert")).toEqual([NO_ANSWER_SAVE]);
  });

  it("through a second entry, saves it again through that entry alone", async () => {
    let lost = false;
    const add = vi.fn((message: Record<string, unknown>) => {
      if (message.entry_id !== "entry-b" || lost) return { id: "new" };
      lost = true;
      return rejectedWith(lostCommand());
    });
    const children = [present(CHILDREN[0]), { ...present(CHILDREN[1]), entry_id: "entry-b" }];
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ children, commands: { "aula_connect/pack/change/add": add } }),
    );
    await tap(card, ".ov-pack .pack-edit");
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, '[aria-labelledby="pack-out"] .choice', "Badetøj");
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Madpakke");
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([NO_ANSWER_SAVE]);
    await tap(card, "dialog .filled-button");
    expect(add.mock.calls.map(([message]) => message.entry_id)).toEqual([
      "entry-a",
      "entry-b",
      "entry-b",
    ]);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("closed by Luk and opened anew, is offered again", async () => {
    const add = lostOnce();
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/add": add } }),
    );
    await replaceBadetoj(card);
    expect(texts(card, CLOSE)).toEqual(["Annullér"]);
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([NO_ANSWER_SAVE]);
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    await tap(card, "dialog .text-button", "Luk");
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    expect(add).toHaveBeenCalledTimes(2);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("waits for the connection while it is down, and is offered again once it is back", async () => {
    const add = lostOnce();
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/add": add } }),
    );
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    hass.connection.emit("disconnected");
    await settled(card);
    expect(windowText(card)).toContain("Kan ændres, når forbindelsen er tilbage.");
    expect(find(card, "dialog .filled-button").getAttribute("aria-disabled")).toBe("true");
    hass.connection.emit("ready");
    await settled(card);
    await tap(card, "dialog .filled-button");
    expect(add).toHaveBeenCalledTimes(2);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });
});

describe("a change of what is brought, once it may have been kept", () => {
  /** The change's own fields, as Gem sends them. */
  const change = (message: Record<string, unknown>): string =>
    JSON.stringify([
      message.from,
      message.to,
      message.kind,
      message.where,
      message.thing,
      message.replaces,
    ]);
  const TWO = (): Child[] => [
    present(CHILDREN[0]),
    { ...present(CHILDREN[1]), entry_id: "entry-b" },
  ];

  it("saved for Ida and refused for Oskar, keeps its choices, closed by Luk, and sends the same change for Oskar", async () => {
    let refused = false;
    const add = vi.fn((message: Record<string, unknown>) => {
      if (message.entry_id !== "entry-b" || refused) return { id: "new" };
      refused = true;
      throw wsError("home_assistant_error", "busy");
    });
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ children: TWO(), commands: { "aula_connect/pack/change/add": add } }),
    );
    await replaceBadetoj(card);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, "dialog .filled-button");
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    expect(
      all(card, "dialog .choice, dialog .pack-name").every(
        (element) => (element as HTMLButtonElement).disabled,
      ),
    ).toBe(true);
    await tap(card, "dialog .filled-button");
    const [ida, oskar, again] = sent(hass.callWS.mock) as [
      Record<string, unknown>,
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect([oskar.entry_id, again.entry_id]).toEqual(["entry-b", "entry-b"]);
    expect(change(again)).toBe(change(ida));
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("its answer lost, keeps its choices and sends the same change again", async () => {
    const add = lostOnce();
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/add": add } }),
    );
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    expect(find(card, '[aria-labelledby="pack-in"] .choice').disabled).toBe(true);
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Idrætstaske");
    await tap(card, "dialog .filled-button");
    const [first, again] = sent(hass.callWS.mock) as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(again).toEqual(first);
  });

  it("saved for Ida as the connection went before Oskar's, says it was saved for Ida and not sent for Oskar", async () => {
    const add = vi.fn(() => {
      hass.connection.connected = false;
      return { id: "new" };
    });
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ children: TWO(), commands: { "aula_connect/pack/change/add": add } }),
    );
    await replaceBadetoj(card);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .info-line")).toContain("Gemt for Ida.");
    expect(texts(card, "dialog .alert")).toEqual([
      "Ikke gemt for Oskar: forbindelsen til Home Assistant er afbrudt, så den blev ikke sendt.",
    ]);
  });

  it("forgets a save refused as the connection went, once the connection is back", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await replaceBadetoj(card);
    hass.connection.connected = false;
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([
      "Intet blev sendt: forbindelsen til Home Assistant er afbrudt.",
    ]);
    hass.connection.emit("disconnected");
    await settled(card);
    hass.connection.emit("ready");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([]);
  });
});

describe("the request a window of what is brought sends with each save", () => {
  /** The request each add was sent with. */
  const requests = (hass: { callWS: { calls: readonly (readonly unknown[])[] } }): unknown[] =>
    sent(hass.callWS).map((message) => message.request);
  const KEY = /^[0-9a-f]{32}$/;

  it("is the same on a save sent again after its answer was lost", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/add": lostOnce() } }),
    );
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    await tap(card, "dialog .filled-button");
    const [first, again] = requests({ callWS: hass.callWS.mock });
    expect(first).toMatch(KEY);
    expect(again).toBe(first);
  });

  it("is the same for every entry the change is saved through", async () => {
    const children = [present(CHILDREN[0]), { ...present(CHILDREN[1]), entry_id: "entry-b" }];
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ children }));
    await replaceBadetoj(card);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, "dialog .filled-button");
    const [ida, oskar] = requests({ callWS: hass.callWS.mock });
    expect(ida).toMatch(KEY);
    expect(oskar).toBe(ida);
  });

  it("is new in a window opened anew", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/change/add": lostOnce() } }),
    );
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    await tap(card, "dialog .text-button", "Luk");
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    const [first, anew] = requests({ callWS: hass.callWS.mock });
    expect([first, anew]).toEqual([expect.stringMatching(KEY), expect.stringMatching(KEY)]);
    expect(anew).not.toBe(first);
  });

  it("is never one two windows share, and needs no secure context's randomUUID", async () => {
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      throw new Error("Only in a secure context");
    });
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    for (let window = 0; window < 20; window += 1) {
      await replaceBadetoj(card);
      await tap(card, "dialog .filled-button");
      await tap(card, "dialog .filled-button", "Færdig");
    }
    const made = requests({ callWS: hass.callWS.mock });
    expect(made).toHaveLength(20);
    expect(made.every((request) => typeof request === "string" && KEY.test(request))).toBe(true);
    expect(new Set(made).size).toBe(20);
  });
});

describe("the icon of a thing typed in Ret", () => {
  async function adding(
    more: Partial<MountOptions> = {},
  ): Promise<Awaited<ReturnType<typeof mount>>> {
    const mounted = await mount(OVERVIEW, "thu-1000", options(more));
    await tap(mounted.card, ".ov-pack .pack-edit");
    await tap(mounted.card, '[aria-labelledby="pack-what"] .choice', "Tilføj");
    return mounted;
  }

  it("is guessed by the name, offered with four more, and saved with the change", async () => {
    const { card, hass } = await adding();
    expect(icons(card)).toEqual([]);
    await type(card, "dialog .pack-name", "Gummistøvler");
    expect(texts(card, "dialog #pack-icon")).toEqual(["Ikon (valgfrit)"]);
    expect(icons(card)).toEqual(["Sko", "Taske", "Tøj", "Mad", "Drikkedunk"]);
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Sko"]);
    const more = find(card, "dialog .icon-more");
    expect(more.getAttribute("aria-label")).toBe("Flere ikoner");
    expect(more.getAttribute("aria-expanded")).toBe("false");
    await tap(card, "dialog .filled-button");
    expect(sent(hass.callWS.mock)[0]?.icon).toBe("mdi:shoe-sneaker");
  });

  it("is chosen from every icon, and taken away by tapping it again", async () => {
    const { card, hass } = await adding();
    await type(card, "dialog .pack-name", "Skovtur");
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Skov"]);
    await tap(card, "dialog .icon-more");
    expect(find(card, "dialog .icon-more").getAttribute("aria-expanded")).toBe("true");
    expect(find(card, "dialog .icon-more").getAttribute("aria-label")).toBe("Færre ikoner");
    expect(icons(card)).toHaveLength(41);
    await tap(card, 'dialog .icon-choice[aria-label="Kamera"]');
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Kamera"]);
    await tap(card, "dialog .icon-more");
    expect(icons(card)).toEqual(["Skov", "Taske", "Tøj", "Sko", "Kamera"]);
    await tap(card, 'dialog .icon-choice[aria-label="Kamera"]');
    expect(icons(card, '[aria-pressed="true"]')).toEqual([]);
    await tap(card, "dialog .filled-button");
    expect(sent(hass.callWS.mock)[0]?.icon).toBeNull();
  });

  it("is not asked for a thing of the standard, which has its own, nor for one taken away", async () => {
    const { card, hass } = await adding();
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Madpakke");
    expect(icons(card)).toEqual([]);
    await tap(card, '[aria-labelledby="pack-what"] .choice', "Fjern");
    expect(icons(card)).toEqual([]);
    await tap(card, '[aria-labelledby="pack-what"] .choice', "Tilføj");
    await tap(card, "dialog .filled-button");
    expect(sent(hass.callWS.mock)[0]).toMatchObject({ thing: "Madpakke", icon: null });
  });

  it("offers the things typed before, with the icon they had", async () => {
    const { card, hass } = await adding({
      week: (child) => ({
        ...packed(child),
        used: [
          { name: "Kastanjer", icon: "mdi:camera-outline" },
          { name: "Kage", icon: null },
        ],
      }),
    });
    expect(texts(card, 'dialog [aria-labelledby="pack-in"] .choice')).toEqual([
      "Idrætstaske",
      "Madpakke",
      "Kastanjer",
      "Kage",
    ]);
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Kastanjer");
    expect(icons(card)).toEqual(["Blade", "Kamera", "Taske", "Tøj", "Sko"]);
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Kamera"]);
    await type(card, "dialog .pack-name", "kage");
    expect(icons(card, '[aria-pressed="true"]')).toEqual([]);
    await tap(card, "dialog .filled-button");
    expect(sent(hass.callWS.mock)[0]).toMatchObject({ thing: "kage", icon: null });
  });

  it("keeps the icon chosen while the name is typed on, and chooses anew with a thing tapped", async () => {
    const { card } = await adding();
    await type(card, "dialog .pack-name", "Tur");
    await tap(card, 'dialog .icon-choice[aria-label="Taske"]');
    await type(card, "dialog .pack-name", "Tur i skoven");
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Taske"]);
    expect(icons(card)[0]).toBe("Skov");
    await tap(card, '[aria-labelledby="pack-in"] .choice', "Madpakke");
    await type(card, "dialog .pack-name", "Tur i skoven");
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Skov"]);
  });
});
