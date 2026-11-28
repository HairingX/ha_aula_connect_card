import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import {
  parseGuardianReset,
  parseGuardians,
  resolveChildrenConfig,
} from "../../src/config/family.ts";
import { forget } from "../../src/core/memory.ts";
import {
  DEFAULT_GUARDIAN_RESET,
  lastActive,
  markActive,
  reloadSelection,
  resetViewer,
  selection,
  setGuardians,
  setViewer,
  viewing,
} from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { eachOnce, guardiansOf, loginsOf, senderOf } from "../../src/model/family.ts";
import {
  ALBUMS,
  MESSAGE_THREADS,
  POSTS,
  SECOND_ENTRY,
  THREAD_MESSAGES,
} from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type } from "./family-helpers.ts";

const BAR = "aula-connect-children-card";
const MESSAGES = "aula-connect-messages-card";
const NEWS = "aula-connect-news-card";
const GALLERY = "aula-connect-gallery-card";
const OVERVIEW = "aula-connect-overview-card";
const READING: readonly Child[] = [...CHILDREN, ...SECOND_ENTRY].map((child) => ({
  ...child,
  allowed: [...EVERY_CHANGE, "read_messages"],
}));
const [IDA_A, , IDA_B] = READING as [Child, Child, Child, Child];

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/messages": () => MESSAGE_THREADS,
    "aula_connect/thread": () => THREAD_MESSAGES,
    "aula_connect/thread/read": () => ({ marked: true }),
    "aula_connect/thread/reply": () => ({ read: true }),
    "aula_connect/posts": () => POSTS,
    "aula_connect/albums": () => ALBUMS,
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
  reloadSelection();
  vi.useRealTimers();
});

describe("the guardians in the configuration", () => {
  it("reads each guardian with the user that is them and their picture", () => {
    expect(
      parseGuardians([
        { guardian: " Lise Testesen ", user: "Lise", person: "person.lise" },
        { guardian: "Peter Testesen", user: " ", person: "" },
      ]),
    ).toEqual([
      { guardian: "Lise Testesen", user: "Lise", person: "person.lise" },
      { guardian: "Peter Testesen", user: undefined, person: undefined },
    ]);
    expect(parseGuardians(undefined)).toEqual([]);
    expect(parseGuardians([{ user: "x" }, { guardian: "P", person: "x" }], true)).toEqual([]);
  });

  it("names what is wrong with a guardian", () => {
    expect(() => parseGuardians("Lise")).toThrow("guardians: must be a list");
    expect(() => parseGuardians(["Lise"])).toThrow("guardians[0]: must be a mapping");
    expect(() => parseGuardians([{ user: "Lise" }])).toThrow("guardians[0].guardian");
    expect(() => parseGuardians([{ guardian: "Lise", person: "lise" }])).toThrow(
      "guardians[0].person",
    );
  });

  it("keeps a guardian chosen a quarter of an hour by default, the minutes set, or for good at 0 or less", () => {
    expect(parseGuardianReset(undefined)).toBe(DEFAULT_GUARDIAN_RESET);
    expect(parseGuardianReset("30")).toBe(30);
    expect(parseGuardianReset(-1)).toBe(-1);
    expect(() => parseGuardianReset("soon")).toThrow("guardian_reset");
    expect(resolveChildrenConfig({ type: "x" })).toMatchObject({
      guardians: [],
      guardianReset: DEFAULT_GUARDIAN_RESET,
    });
  });
});

describe("the guardian the cards show for", () => {
  it("is every guardian until one is chosen, kept in the browser, and back on asking", () => {
    expect(viewing()).toBeUndefined();
    setGuardians("entry-b", new Map([["Lise Testesen", "person.lise"]]));
    expect(viewing()).toBe("entry-b");
    setGuardians("entry-b", new Map([["Lise Testesen", "person.lise"]]));
    setViewer("");
    setViewer("");
    expect(viewing()).toBeUndefined();
    setViewer("entry-a");
    expect(viewing()).toBe("entry-a");
    expect(JSON.parse(window.localStorage.getItem("aula-connect-card") ?? "{}")).toMatchObject({
      viewer: "entry-a",
    });
    resetViewer();
    resetViewer();
    expect(viewing()).toBe("entry-b");
    expect(selection().guardianPeople).toEqual(new Map([["Lise Testesen", "person.lise"]]));
  });

  it("knows when the page was last used", () => {
    expect(lastActive()).toBe(Number.NEGATIVE_INFINITY);
    markActive();
    expect(lastActive()).toBe(Date.now());
  });

  it("reads and acts through the guardian chosen alone", () => {
    const ida = { child: IDA_A, entries: [IDA_A, IDA_B] };
    const family = [ida];
    expect(loginsOf(family).map((entry) => entry.entry_id)).toEqual(["entry-a", "entry-b"]);
    expect(senderOf(ida, "Lise Testesen", "sick_reports")).toBe(IDA_A);
    setViewer("entry-b");
    expect(loginsOf(family)).toEqual([IDA_B]);
    expect(guardiansOf(family)).toHaveLength(2);
    expect(senderOf(ida, "Lise Testesen", "sick_reports")).toBe(IDA_B);
    setViewer("entry-gone");
    expect(loginsOf(family)).toHaveLength(2);
    expect(eachOnce([[IDA_A, IDA_B], [IDA_A]])).toEqual([IDA_A, IDA_B]);
  });
});

describe("the children's bar", () => {
  it("offers every guardian together or one, where the children are read through more than one", async () => {
    const { card } = await mount(BAR, "thu-1000", { children: READING });
    expect(texts(card, ".guardian .look-name")).toEqual(["Alle", "Lise", "Peter"]);
    expect(find(card, ".guardian", "Alle").getAttribute("aria-pressed")).toBe("true");
    await tap(card, ".guardian", "Peter");
    expect(viewing()).toBe("entry-b");
    expect(find(card, ".guardian", "Peter").getAttribute("aria-pressed")).toBe("true");
    await tap(card, ".guardian", "Alle");
    expect(viewing()).toBeUndefined();
    unmountAll();
    const { card: one } = await mount(BAR, "thu-1000", { children: [...CHILDREN] });
    expect(all(one, ".guardians")).toEqual([]);
  });

  it("shows for the guardian a signed-in user is, with their person's picture", async () => {
    const { card } = await mount(BAR, "thu-1000", {
      children: READING,
      config: {
        guardians: [
          { guardian: "Peter Testesen", user: "peter-id", person: "person.peter" },
          { guardian: "Lise Testesen", user: "Lise" },
        ],
      },
      states: { "person.peter": { state: "home", attributes: { entity_picture: "/peter.png" } } },
      setup: (hass) => {
        hass.user = { id: "peter-id", name: "Peter" };
      },
    });
    expect(viewing()).toBe("entry-b");
    expect(find(card, ".guardian", "Peter").getAttribute("aria-pressed")).toBe("true");
    expect(root(card).querySelector(".guardian img")?.getAttribute("src")).toBe("/peter.png");
  });

  it("goes back to the guardian it shows for by itself after the minutes set without a touch", async () => {
    const { card } = await mount(BAR, "thu-1000", {
      children: READING,
      config: { guardian_reset: 5 },
    });
    await tap(card, ".guardian", "Peter");
    card.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(viewing()).toBe("entry-b");
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(viewing()).toBeUndefined();
  });

  it("keeps the guardian chosen at 0", async () => {
    const { card } = await mount(BAR, "thu-1000", {
      children: READING,
      config: { guardian_reset: 0 },
    });
    await tap(card, ".guardian", "Peter");
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(viewing()).toBe("entry-b");
  });
});

describe("whose something is new to", () => {
  it("shows the faces of the guardians a thread is unread for, and marks it read for both", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/messages": (message) =>
          message.entry_id === "entry-a"
            ? MESSAGE_THREADS
            : {
                threads: MESSAGE_THREADS.threads.map((thread) =>
                  thread.id === 602 ? { ...thread, read: false } : thread,
                ),
              },
      }),
    });
    expect(texts(card, ".news-title .whose .sr")).toEqual(["Lise og Peter", "Peter"]);
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    await tap(card, "dialog .window-actions button", "Markér som læst");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/read").map((message) => message.entry_id)).toEqual(
      ["entry-a", "entry-b"],
    );
  });

  it("replies as the guardian chosen in the window, the one shown for first", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/reply": () => ({ read: false }) }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    expect(texts(card, "dialog .choice")).toEqual(["Lise Testesen", "Peter Testesen"]);
    expect(find(card, "dialog .choice", "Lise").getAttribute("aria-pressed")).toBe("true");
    await tap(card, "dialog .choice", "Peter");
    await type(card, "dialog textarea", "Ja.");
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    expect(
      asked(hass.callWS.mock.calls, "thread/reply").map((message) => message.entry_id),
    ).toEqual(["entry-b"]);
    expect(texts(card, "dialog .window-actions button")).toContain("Markér som læst");
  });

  it("leaves the other guardian's copy unread once the reply marked the thread read", async () => {
    setViewer("");
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/messages": (message) =>
          message.entry_id === "entry-a"
            ? MESSAGE_THREADS
            : { threads: MESSAGE_THREADS.threads.map((thread) => ({ ...thread, read: true })) },
      }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    await type(card, "dialog textarea", "Ja.");
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    expect(texts(card, "dialog .window-actions button")).toEqual(["Skriv et svar mere"]);
  });

  it("says nothing of whose where one guardian is shown for", async () => {
    setViewer("entry-b");
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    expect(all(card, ".whose")).toEqual([]);
    expect(asked(hass.callWS.mock.calls, "messages").map((message) => message.entry_id)).toEqual([
      "entry-b",
    ]);
  });

  it("shows whose a post and an album's pictures are new to, and on the overview's tiles", async () => {
    const { card } = await mount(NEWS, "thu-1000", { children: READING, commands: commands() });
    expect(texts(card, ".news-title .whose .sr")[0]).toBe("Lise og Peter");
    unmountAll();
    const { card: gallery } = await mount(GALLERY, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    expect(texts(gallery, ".gallery-title .whose .sr")).toEqual(["Lise og Peter"]);
    unmountAll();
    const { card: overview } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    expect(texts(overview, ".ov-tile .whose .sr")).toEqual([
      "Lise og Peter",
      "Lise og Peter",
      "Lise og Peter",
    ]);
  });
});
