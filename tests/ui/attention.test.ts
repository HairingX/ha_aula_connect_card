import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setViewer, viewing } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { readStatus } from "../../src/model/family.ts";
import { present } from "../fake-hass.ts";
import {
  ALBUM,
  ALBUMS,
  MESSAGE_THREADS,
  POSTS,
  REQUESTS,
  SECOND_ENTRY,
  THREAD_MESSAGES,
  todayOf,
} from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, windowText } from "./family-helpers.ts";

const OVERVIEW = "aula-connect-overview-card";
const BAR = "aula-connect-children-card";
const READING: readonly Child[] = [...CHILDREN, ...SECOND_ENTRY].map((child) => ({
  ...child,
  allowed: [...EVERY_CHANGE, "read_messages"],
}));
const [LISE, , PETER] = READING as [Child, Child, Child, Child];

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

// Peter has read the thread about the trip, Lise has not; neither has seen the posts.
function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/vacations": () => ({ vacations: [] }),
    "aula_connect/vacation_requests": () => REQUESTS,
    "aula_connect/vacation_request/answer": () => null,
    "aula_connect/messages": (message) =>
      message.entry_id === "entry-a"
        ? MESSAGE_THREADS
        : {
            threads: MESSAGE_THREADS.threads.map((thread) =>
              thread.id === 601 ? { ...thread, read: true } : thread,
            ),
          },
    "aula_connect/thread": () => THREAD_MESSAGES,
    "aula_connect/thread/read": () => ({ marked: true }),
    "aula_connect/posts": () => POSTS,
    "aula_connect/post/seen": () => ({ marked: 1 }),
    "aula_connect/albums": () => ALBUMS,
    "aula_connect/album": () => ALBUM,
    "aula_connect/album/seen": () => ({ marked: 2 }),
    ...overrides,
  };
}

const pending = (child: Child): Record<string, unknown> => ({
  ...todayOf(child),
  vacation_requests_pending: 1,
});

function asked(calls: readonly (readonly unknown[])[], kind: string): number {
  return calls.filter(
    ([message]) => (message as Record<string, unknown>).type === `aula_connect/${kind}`,
  ).length;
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

describe("who has read something", () => {
  it("is the guardians of the logins it was read through that it is not unread for, each once", () => {
    expect(readStatus([LISE, PETER, LISE], [LISE])).toEqual({ read: [PETER], unread: [LISE] });
    expect(readStatus([LISE], [])).toEqual({ read: [LISE], unread: [] });
  });
});

describe("what waits for the family", () => {
  it("lists the requests, the unread threads, the new posts and pictures, what none has read first", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      today: pending,
      commands: commands(),
    });
    expect(texts(card, ".attn-head")).toEqual(["Mangler jer5"]);
    expect(texts(card, ".attn-group-head")).toEqual([
      "Ferieanmodninger1",
      "Ulæste beskeder1",
      "Nye opslag2",
      "Nye billeder1",
    ]);
    expect(texts(card, ".attn .attn-title")).toEqual([
      "Juleferie",
      "Tur til skoven fredag",
      "Juleklip for hele skolen fredag",
      "Kor for 3.-5. klasse",
      "Udflugt til skoven",
    ]);
    expect(texts(card, ".attn .attn-row.is-some .attn-status")).toEqual([
      "Peter har læst · mangler Lise",
    ]);
    expect(texts(card, ".attn .attn-row.is-none .attn-title")[0]).toBe("Juleferie");
    expect(texts(card, ".attn .attn-row.is-none .attn-status")).toEqual([
      "Ingen af jer har læst",
      "Ingen af jer har læst",
      "Ingen af jer har læst",
    ]);
    expect(texts(card, ".attn .attn-sub")).toContain("2 nye billeder");
    expect(texts(card, ".attn-strip .attn-chip")).toEqual(["1", "1", "2", "1"]);
    expect(
      all(card, ".attn-chip").map((chip) => (chip as HTMLElement).getAttribute("aria-label")),
    ).toEqual(["Ferieanmodninger: 1", "Ulæste beskeder: 1", "Nye opslag: 2", "Nye billeder: 1"]);
  });

  it("says who has read it in the window, and reads the threads again once it is marked read", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    await tap(card, '.attn [data-detail="thread|601"]');
    await settled(card);
    expect(windowText(card)).toContain("Peter har læst · mangler Lise");
    const before = asked(hass.callWS.mock.calls, "messages");
    await tap(card, "dialog .window-actions button", "Markér som læst");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "messages")).toBeGreaterThan(before);
  });

  it("opens a post, an album and a request, and reads each again once it is done", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      today: pending,
      commands: commands(),
    });
    await tap(card, '.attn [data-detail="post|9001"]');
    expect(windowText(card)).toContain("Ingen af jer har læst");
    const posts = asked(hass.callWS.mock.calls, "posts");
    await tap(card, "dialog .window-actions button", "Markér som læst");
    await settled(card);
    expect(windowText(card)).toContain("Lise og Peter har læst");
    expect(asked(hass.callWS.mock.calls, "posts")).toBeGreaterThan(posts);
    await tap(card, "dialog .detail-close");
    await tap(card, '.attn [data-detail="album|701"]');
    await settled(card);
    expect(windowText(card)).toContain("Ingen af jer har læst");
    const albums = asked(hass.callWS.mock.calls, "albums");
    await tap(card, "dialog .filled-button", "Markér som set");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "albums")).toBeGreaterThan(albums);
    await tap(card, "dialog .detail-close");
    await tap(card, ".attn .attn-row", "Juleferie");
    expect(windowText(card)).toContain("Ida og Oskar");
    for (const row of [1, 2, 3]) {
      present(
        all(card, `dialog .answer-day:nth-child(${String(row)}) .choice`)[1] as
          HTMLButtonElement | undefined,
      ).click();
      await settled(card);
    }
    const requests = asked(hass.callWS.mock.calls, "vacation_requests");
    await tap(card, "dialog .filled-button", "Send svar");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "vacation_requests")).toBeGreaterThan(requests);
  });

  it("opens a kind's list from its count, and a row from the list", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    await tap(card, '.attn-chip[data-detail="attn|news"]');
    expect(texts(card, "dialog .detail-title")).toEqual(["Nye opslag"]);
    expect(texts(card, "dialog .attn-title")).toEqual([
      "Juleklip for hele skolen fredag",
      "Kor for 3.-5. klasse",
    ]);
    await tap(card, "dialog .attn-row", "Kor");
    expect(texts(card, "dialog .detail-title")).toEqual(["Kor for 3.-5. klasse"]);
  });

  it("shows the first few of a kind, and a way to its page for the rest", async () => {
    const thread = present(MESSAGE_THREADS.threads[0]);
    const five = {
      threads: [1, 2, 3, 4, 5].map((n) => ({
        ...thread,
        id: 610 + n,
        subject: `Tråd ${String(n)}`,
      })),
    };
    const { card } = await mount(OVERVIEW, "thu-1000", {
      commands: commands({ "aula_connect/messages": () => five }),
      children: READING.map((child) => ({ ...child })),
    });
    expect(all(card, '.attn-group[aria-label="Ulæste beskeder"] .attn-row')).toHaveLength(3);
    await tap(card, ".attn-more", "+ 2 mere");
    expect(location.pathname).toBe("/lovelace/beskeder");
  });

  it("says that nothing waits, and shows no counts, and nothing of who where one guardian reads", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      commands: commands({
        "aula_connect/vacation_requests": () => ({ requests: [] }),
        "aula_connect/messages": () => ({ threads: [] }),
        "aula_connect/posts": () => ({ posts: [] }),
        "aula_connect/albums": () => ({ albums: [] }),
      }),
    });
    expect(texts(card, ".attn .empty")).toEqual(["Intet mangler"]);
    expect(all(card, ".attn-strip")).toEqual([]);
    unmountAll();
    setViewer("entry-a");
    const { card: one } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    expect(all(one, ".attn-status")).toEqual([]);
    expect(all(one, ".attn .whose")).toEqual([]);
  });

  it("leaves out the kinds whose pages are not shown", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      today: pending,
      commands: commands(),
      config: { paths: { news: false, gallery: false, messages: false, absence: false } },
    });
    expect(texts(card, ".attn-group-head")).toEqual(["Ferieanmodninger1"]);
  });
});

describe("a user the family shares", () => {
  const locked = READING.map((child) => ({
    ...child,
    locked: ["read_messages", "messages", "mark_seen"] as const,
    allowed: child.allowed.filter((change) => change !== "messages" && change !== "mark_seen"),
  }));

  it("sees what waits and who has read it, and is sent to their own phone for the text", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: locked,
      commands: commands(),
    });
    expect(texts(card, ".attn .attn-title")).toContain("Tur til skoven fredag");
    await tap(card, '.attn [data-detail="thread|601"]');
    expect(windowText(card)).toContain("Peter har læst · mangler Lise");
    expect(windowText(card)).toContain("åbn den på din telefon");
    expect(asked(hass.callWS.mock.calls, "thread")).toBe(0);
    expect(all(card, "dialog .msg-composer")).toEqual([]);
  });
});

describe("the guardian a signed-in user is", () => {
  it("is found by the person their entry names, with the person's picture as it changes", async () => {
    const people = READING.map((child) => ({
      ...child,
      person: child.entry_id === "entry-b" ? "person.peter" : "person.lise",
    }));
    const { card, hass } = await mount(BAR, "thu-1000", {
      children: people,
      states: {
        "person.peter": {
          state: "home",
          attributes: { user_id: "peter-id", entity_picture: "/peter.png" },
        },
        "person.lise": { state: "home", attributes: { user_id: 7 } },
      },
      setup: (hass) => {
        hass.user = { id: "peter-id", name: "Peter" };
      },
    });
    expect(viewing()).toBe("entry-b");
    expect(find(card, ".guardian", "Peter").getAttribute("aria-pressed")).toBe("true");
    expect(root(card).querySelector(".guardian img")?.getAttribute("src")).toBe("/peter.png");
    card.hass = {
      ...hass,
      states: {
        ...hass.states,
        "person.peter": {
          ...present(present(hass.states)["person.peter"]),
          attributes: { user_id: "peter-id", entity_picture: "/peter-2.png" },
        },
      },
    };
    await settled(card);
    expect(root(card).querySelector(".guardian img")?.getAttribute("src")).toBe("/peter-2.png");
  });

  it("is none for a user no entry's person is", async () => {
    await mount(BAR, "thu-1000", {
      children: READING.map((child) => ({ ...child, person: null })),
      setup: (hass) => {
        hass.user = { id: "wall-id", name: "Nygaard" };
      },
    });
    expect(viewing()).toBeUndefined();
  });
});
