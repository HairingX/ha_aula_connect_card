import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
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
import { CHILDREN } from "../fixtures/week.ts";
import { settled, tap, texts, windowText } from "./family-helpers.ts";

const OVERVIEW = "aula-connect-overview-card";
const MESSAGING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: [...child.reads, "messages"],
  allowed: [...child.allowed, "read_messages"],
}));

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/vacations": () => ({ vacations: [] }),
    "aula_connect/vacation_requests": () => REQUESTS,
    "aula_connect/vacation_request/answer": () => null,
    "aula_connect/messages": () => MESSAGE_THREADS,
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

describe("what waits for the family", () => {
  it("lists the requests, the unread threads, the new posts and the albums with new pictures", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: MESSAGING,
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
    expect(texts(card, ".attn .attn-row.is-none .attn-title")).toEqual(["Juleferie"]);
    expect(texts(card, ".attn .attn-sub")).toContain("2 nye billeder");
    expect(texts(card, ".attn-strip .attn-chip")).toEqual(["1", "1", "2", "1"]);
    expect(
      all(card, ".attn-chip").map((chip) => (chip as HTMLElement).getAttribute("aria-label")),
    ).toEqual(["Ferieanmodninger: 1", "Ulæste beskeder: 1", "Nye opslag: 2", "Nye billeder: 1"]);
  });

  it("reads the threads again once one is marked read", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: MESSAGING,
      commands: commands(),
    });
    await tap(card, '.attn [data-detail="thread|601"]');
    await settled(card);
    const before = asked(hass.callWS.mock.calls, "messages");
    await tap(card, "dialog .window-actions button", "Markér som læst");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "messages")).toBeGreaterThan(before);
  });

  it("opens a post, an album and a request, and reads each again once it is done", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      today: pending,
      commands: commands(),
    });
    await tap(card, '.attn [data-detail="post|9001"]');
    const posts = asked(hass.callWS.mock.calls, "posts");
    await tap(card, "dialog .window-actions button", "Markér som læst");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "posts")).toBeGreaterThan(posts);
    await tap(card, "dialog .detail-close");
    await tap(card, '.attn [data-detail="album|701"]');
    await settled(card);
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
    const { card } = await mount(OVERVIEW, "thu-1000", { commands: commands() });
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
      children: MESSAGING,
      commands: commands({ "aula_connect/messages": () => five }),
    });
    expect(all(card, '.attn-group[aria-label="Ulæste beskeder"] .attn-row')).toHaveLength(3);
    await tap(card, ".attn-more", "+ 2 mere");
    expect(location.pathname).toBe("/lovelace/beskeder");
  });

  it("says that nothing waits, and shows no counts", async () => {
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
  });

  it("leaves out the kinds whose pages are not shown", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: pending,
      commands: commands(),
      config: { paths: { news: false, gallery: false, messages: false, absence: false } },
    });
    expect(texts(card, ".attn-group-head")).toEqual(["Ferieanmodninger1"]);
  });
});

describe("a login that belongs to another", () => {
  // The integration tells nothing new or unread to a user a login is not the own of.
  const shared = (reads: readonly string[]): Child[] =>
    CHILDREN.map((child) => ({
      ...child,
      own: false,
      reads: reads as Child["reads"],
      allowed: [],
    }));

  it("shows only the pages it shares, and what waits to be answered, with nothing to act on", async () => {
    const quiet = {
      threads: MESSAGE_THREADS.threads.map((thread) => ({ ...thread, read: true })),
    };
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: shared(["day", "messages"]),
      today: pending,
      commands: commands({ "aula_connect/messages": () => quiet }),
    });
    expect(texts(card, ".ov-tile").map((tile) => tile.replace(/\d/g, "").trim())).toEqual([
      "Vigtigt",
      "Uge",
      "Fravær",
      "Beskeder",
    ]);
    expect(texts(card, ".attn-group-head")).toEqual(["Ferieanmodninger1"]);
    expect(asked(hass.callWS.mock.calls, "posts")).toBe(0);
    await tap(card, ".attn .attn-row", "Juleferie");
    expect(all(card, "dialog .filled-button")).toEqual([]);
  });

  it("is read through the user's own login first, where the user has one", async () => {
    const mine = SECOND_ENTRY.map((child) => ({ ...child, own: true }));
    const theirs = shared(["day", "news"]);
    const { hass } = await mount(OVERVIEW, "thu-1000", {
      children: [...mine, ...theirs],
      commands: commands(),
    });
    const posts = hass.callWS.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "aula_connect/posts");
    expect(posts.map((message) => message.entry_id)).toEqual(["entry-b"]);
  });
});
