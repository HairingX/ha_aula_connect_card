import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setLook } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { present, wsError } from "../fake-hass.ts";
import {
  MESSAGE_THREADS,
  notificationItems,
  OPENING_HOURS,
  REQUESTS,
  SECOND_ENTRY,
  THREAD_MESSAGES,
  todayOf,
  UNREAD,
  unreadItem,
  unreadWith,
} from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, seeingUnread, weekData } from "../fixtures/week.ts";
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
    "aula_connect/vacation/list": () => ({ vacations: [] }),
    "aula_connect/vacation_request/list": () => REQUESTS,
    "aula_connect/vacation_request/answer": () => null,
    "aula_connect/thread/subscribe": () => MESSAGE_THREADS,
    "aula_connect/thread/get": () => THREAD_MESSAGES,
    "aula_connect/thread/mark_read": () => ({ changed: true }),
    "aula_connect/unread/subscribe": () => UNREAD,
    ...overrides,
  };
}

// Aula tells of the second post twice.
function repeating(message: Record<string, unknown>): unknown {
  const answer = notificationItems(message) as { notifications: Record<string, unknown>[] };
  const again = answer.notifications
    .filter((item) => item.post_id === 9002)
    .map((item) => ({ ...item, key: "2:9002" }));
  return { ...answer, notifications: [...answer.notifications, ...again] };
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
  it("lists the requests and the unread threads, and counts the unread posts and unseen pictures", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      today: pending,
      commands: commands(),
    });
    expect(texts(card, ".attn-head")).toEqual(["Mangler jer5"]);
    expect(texts(card, ".attn-group-head")).toEqual([
      "Ferieanmodninger1",
      "Ulæste beskeder1",
      "Ulæste opslag2",
      "Usete billeder1",
    ]);
    expect(texts(card, ".attn .attn-title")).toEqual([
      "Juleferie",
      "Tur til skoven fredag",
      "2 ulæste opslag",
      "1 album med usete billeder",
    ]);
    expect(texts(card, ".attn .attn-row.is-none .attn-title")).toEqual(["Juleferie"]);
    expect(texts(card, ".attn-strip .attn-chip-count")).toEqual(["1", "1", "2", "1"]);
    const types = hass.connection.subscriptions.map(({ message }) => message.type);
    expect(types).not.toContain("aula_connect/post/subscribe");
    expect(types).not.toContain("aula_connect/album/subscribe");
  });

  it.each(["rows", "columns", "board"] as const)(
    "stands with the tiles and what is coming on the overview in the look %s",
    async (look) => {
      setLook(look);
      const { card } = await mount(OVERVIEW, "thu-1000", {
        config: { tabs: false },
        children: seeingUnread(MESSAGING),
        today: pending,
        commands: commands(),
      });
      expect(all(card, `.overview.look-${look}`)).toHaveLength(1);
      expect(texts(card, ".attn-head")).toEqual(["Mangler jer5"]);
      expect(texts(card, ".attn-strip .attn-chip-count")).toEqual(["1", "1", "2", "1"]);
      expect(all(card, ".ov-band")).toHaveLength(1);
      expect(all(card, ".ov-tile").length).toBeGreaterThan(0);
      expect(all(card, ".ov-coming")).toHaveLength(1);
    },
  );

  it("names each count on a narrow card with a word, said once with its count", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      today: pending,
      commands: commands(),
    });
    expect(texts(card, ".attn-strip .attn-chip-word")).toEqual([
      "Ferie",
      "Beskeder",
      "Nyheder",
      "Billeder",
    ]);
    const chips = all(card, ".attn-chip") as HTMLElement[];
    expect(chips.map((chip) => chip.getAttribute("aria-label"))).toEqual([
      "Ferie: 1 anmodning mangler svar",
      "Beskeder: 1 ulæst tråd",
      "Nyheder: 2 ulæste opslag",
      "Billeder: 1 album med usete billeder",
    ]);
    expect(chips.filter((chip) => chip.hasAttribute("title"))).toEqual([]);
    unmountAll();
    const { card: english } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      today: pending,
      commands: commands(),
      language: "en",
    });
    expect(texts(english, ".attn-strip .attn-chip-word")).toEqual([
      "Vacation",
      "Messages",
      "News",
      "Pictures",
    ]);
    expect(
      all(english, ".attn-chip").map((chip) => (chip as HTMLElement).getAttribute("aria-label")),
    ).toEqual([
      "Vacation: 1 request awaiting an answer",
      "Messages: 1 unread thread",
      "News: 2 unread posts",
      "Pictures: 1 album with unseen pictures",
    ]);
  });

  it("takes a thread away once Aula Connect no longer counts it unread", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      commands: commands(),
    });
    await tap(card, '.attn [data-detail="thread|601"]');
    await tap(card, "dialog .window-actions button", "Markér som læst");
    expect(windowText(card)).toContain("Markeret som læst");
    hass.connection
      .last("aula_connect/unread/subscribe")
      .callback({ unread: { ...UNREAD.unread, messages: [] } });
    await settled(card);
    expect(texts(card, ".attn-group-head")).toEqual([
      "Ferieanmodninger1",
      "Ulæste opslag2",
      "Usete billeder1",
    ]);
  });

  it("goes to the page of what it only counts, and says the count where there is no page", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(CHILDREN),
      commands: commands(),
    });
    await tap(card, ".attn .attn-row", "2 ulæste opslag");
    expect(`${location.pathname}${location.search}`).toBe("/lovelace/notifications?area=posts");
    await tap(card, '.attn-chip[data-detail="attn|gallery"]');
    expect(`${location.pathname}${location.search}`).toBe("/lovelace/notifications?area=pictures");
    expect(all(card, "dialog")).toEqual([]);
    unmountAll();
    const { card: nowhere } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(CHILDREN),
      commands: commands(),
      config: { paths: { notifications: false } },
    });
    expect(texts(nowhere, ".attn span.attn-row")).toEqual([
      "2 ulæste opslag",
      "1 album med usete billeder",
    ]);
    await tap(nowhere, '.attn-chip[data-detail="attn|gallery"]');
    expect(all(nowhere, "dialog")).toEqual([]);
    expect(location.search).toBe("?area=pictures");
  });

  it("counts a kind it cannot list yet, and says so in the count where it has no page", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      commands: commands({ "aula_connect/thread/subscribe": () => undefined }),
      config: { paths: { notifications: false } },
    });
    expect(texts(card, ".attn .attn-title")).toContain("1 ulæst tråd");
    expect(texts(card, ".attn span.attn-row")).toEqual([
      "2 ulæste opslag",
      "1 album med usete billeder",
    ]);
    await tap(card, '.attn-chip[data-detail="attn|news"]');
    expect(all(card, "dialog")).toEqual([]);
  });

  it("counts the unread messages per item, as Notifications counts them", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/unread/subscribe": () =>
          unreadWith({ messages: [unreadItem("601", { thread_id: 601 }), unreadItem("602")] }),
      }),
    });
    expect(texts(card, ".attn-group-head")).toEqual(["Ulæste beskeder2"]);
    expect(texts(card, ".attn .attn-title")).toEqual(["Tur til skoven fredag"]);
  });

  it("opens a kind's list from its count, and a row from the list", async () => {
    const thread = present(MESSAGE_THREADS.threads[0]);
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      commands: commands({
        "aula_connect/thread/subscribe": () => ({
          threads: [thread, { ...thread, id: 602, subject: "Lektiecafé" }],
          more: false,
        }),
        "aula_connect/unread/subscribe": () =>
          unreadWith({
            messages: [601, 602].map((id) => unreadItem(String(id), { thread_id: id })),
          }),
      }),
    });
    await tap(card, '.attn-chip[data-detail="attn|messages"]');
    expect(texts(card, "dialog .detail-title")).toEqual(["Ulæste beskeder"]);
    expect(texts(card, "dialog .attn-title")).toEqual(["Tur til skoven fredag", "Lektiecafé"]);
    await tap(card, "dialog .attn-row", "Tur");
    expect(texts(card, "dialog .detail-title")).toEqual(["Tur til skoven fredag"]);
  });

  it("opens the only one that waits of a kind at once from its count", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      commands: commands(),
    });
    await tap(card, '.attn-chip[data-detail="attn|messages"]');
    expect(texts(card, "dialog .detail-title")).toEqual(["Tur til skoven fredag"]);
  });

  it("lists the unread posts and the albums unseen, each opening its window on its page", async () => {
    history.replaceState(null, "", "/aula/aula");
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(CHILDREN),
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/notification/list": repeating,
      }),
    });
    expect(texts(card, '.attn-group[aria-label="Ulæste opslag"] .attn-title')).toEqual([
      "Juleklip for hele skolen fredag",
      "Kor for 3.-5. klasse",
    ]);
    expect(texts(card, '.attn-group[aria-label="Usete billeder"] .attn-text')).toEqual([
      "Udflugt til skoven 2 usete billeder",
    ]);
    expect(all(card, ".attn .attn-row[aria-haspopup]")).toEqual([]);
    expect(
      all(card, ".attn-chip").map((chip) => (chip as HTMLElement).getAttribute("aria-haspopup")),
    ).toEqual(["dialog", null]);
    const steps = history.length;
    await tap(card, '.attn-chip[data-detail="attn|gallery"]');
    expect(all(card, "dialog")).toEqual([]);
    expect(`${location.pathname}${location.search}`).toBe("/aula/pictures?aula=album-701");
    expect(history.length).toBe(steps + 1);
    history.replaceState(null, "", "/aula/aula");
    await tap(card, '.attn-chip[data-detail="attn|news"]');
    expect(texts(card, "dialog .attn-title")).toEqual([
      "Juleklip for hele skolen fredag",
      "Kor for 3.-5. klasse",
    ]);
    await tap(card, "dialog .attn-row", "Kor");
    expect(all(card, "dialog")).toEqual([]);
    expect(`${location.pathname}${location.search}`).toBe("/aula/news?aula=post-9002");
    // One read goes from the list at once, whatever the list read anew still says.
    hass.connection
      .last("aula_connect/unread/subscribe")
      .callback(unreadWith({ posts: [unreadItem("1:9001", { post_id: 9001 })] }));
    await settled(card);
    expect(texts(card, ".attn .attn-title")).toEqual(["Juleklip for hele skolen fredag"]);
  });

  it("keeps the rows' place while what is unread is on its way, and only counts it where it fails", async () => {
    let fail: (error: unknown) => void = () => undefined;
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(CHILDREN),
      commands: commands({
        "aula_connect/unread/subscribe": () =>
          unreadWith({
            posts: [1, 2, 3, 4].map((id) => unreadItem(`1:${String(id)}`, { post_id: id })),
          }),
        "aula_connect/notification/list": () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      }),
    });
    const group = '.attn-group[aria-label="Ulæste opslag"]';
    expect(all(card, `${group} li[aria-hidden="true"] .attn-row`)).toHaveLength(3);
    expect(texts(card, `${group} .attn-more`)).toEqual(["+ 1 mere"]);
    fail(wsError("home_assistant_error", "no answer"));
    await settled(card);
    expect(texts(card, `${group} .attn-title`)).toEqual(["4 ulæste opslag"]);
    expect(all(card, `${group} .attn-more`)).toEqual([]);
  });

  it("only counts the posts where the dashboard has no page of them", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(CHILDREN),
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/notification/list": notificationItems,
      }),
      config: { paths: { news: false } },
    });
    expect(texts(card, ".attn .attn-title")).toEqual(["2 ulæste opslag", "Udflugt til skoven"]);
  });

  it("shows the first few of a kind, and a way to its page for the rest", async () => {
    const thread = present(MESSAGE_THREADS.threads[0]);
    const ids = [1, 2, 3, 4, 5, 6].map((n) => 610 + n);
    const five = {
      threads: ids.slice(0, 5).map((id, n) => ({ ...thread, id, subject: `Tråd ${String(n)}` })),
      more: false,
    };
    const unread = {
      unread: {
        ...UNREAD.unread,
        messages: ids.map((id) => unreadItem(String(id), { thread_id: id })),
      },
    };
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      commands: commands({
        "aula_connect/thread/subscribe": () => five,
        "aula_connect/unread/subscribe": () => unread,
      }),
    });
    expect(all(card, '.attn-group[aria-label="Ulæste beskeder"] .attn-row')).toHaveLength(3);
    await tap(card, '.attn-chip[data-detail="attn|messages"]');
    expect(all(card, "dialog .attn-row")).toHaveLength(5);
    expect(texts(card, "dialog .attn-more")).toEqual(["+ 1 mere"]);
    await tap(card, "dialog .detail-close");
    await tap(card, ".attn-more", "+ 3 mere");
    expect(location.pathname).toBe("/lovelace/messages");
  });

  it("reads the requests again once one is answered", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      today: pending,
      commands: commands(),
    });
    await tap(card, ".attn .attn-row", "Juleferie");
    expect(windowText(card)).toContain("Ida og Oskar");
    for (const row of [1, 2, 3]) {
      present(
        all(card, `dialog .answer-day:nth-child(${String(row)}) .choice`)[1] as
          HTMLButtonElement | undefined,
      ).click();
      await settled(card);
    }
    const requests = asked(hass.callWS.mock.calls, "vacation_request/list");
    await tap(card, "dialog .filled-button", "Send svar");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "vacation_request/list")).toBeGreaterThan(requests);
  });

  it("says that nothing waits, and shows no counts", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/unread/subscribe": () => unreadWith({}),
      }),
    });
    expect(texts(card, ".attn .empty")).toEqual(["Intet mangler"]);
    expect(all(card, ".attn-strip")).toEqual([]);
  });

  it("leaves out the kinds whose pages are not shown", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(MESSAGING),
      today: pending,
      commands: commands(),
      config: { paths: { messages: false, absence: false } },
    });
    expect(texts(card, ".attn-group-head")).toEqual([
      "Ferieanmodninger1",
      "Ulæste opslag2",
      "Usete billeder1",
    ]);
  });
});

describe("what is on its way", () => {
  // Answers that come when the test says so.
  const later = (answer: unknown): { readonly ask: () => unknown; readonly come: () => void } => {
    const waiting: (() => void)[] = [];
    return {
      ask: () =>
        new Promise((resolve) => {
          waiting.push(() => {
            resolve(answer);
          });
        }),
      come: () => {
        for (const each of waiting.splice(0)) each();
      },
    };
  };
  const LOADING = "Henter fra Aula…";

  it.each([
    ["the vacations", "aula_connect/vacation/list", { vacations: [] }],
    ["the opening hours", "aula_connect/opening_hours/get", OPENING_HOURS],
  ])("has nothing said to be coming before %s have come", async (_what, type, answer) => {
    const { ask, come } = later(answer);
    const { card } = await mount(OVERVIEW, "empty-tue", {
      week: (_child, start) => ({ ...weekData(start), events: [], birthdays: [] }),
      commands: commands({ "aula_connect/opening_hours/get": () => OPENING_HOURS, [type]: ask }),
    });
    expect(texts(card, ".ov-coming .empty")).toEqual([]);
    expect(texts(card, ".ov-coming .status")).toEqual([LOADING]);
    come();
    await settled(card);
    expect(texts(card, ".ov-coming .status")).toEqual([]);
    expect(texts(card, ".ov-coming .empty")).toEqual(["Intet i kalenderen"]);
  });

  it("has nothing said to be coming before a child's week has come", async () => {
    const { card } = await mount(OVERVIEW, "empty-tue", {
      week: () => undefined,
      commands: commands({ "aula_connect/opening_hours/get": () => OPENING_HOURS }),
    });
    expect(texts(card, ".ov-coming .status")).toEqual([LOADING]);
  });

  it("has nothing said not to wait before the requests have come", async () => {
    const { ask, come } = later({ vacation_requests: [] });
    const { card } = await mount(OVERVIEW, "thu-1000", {
      commands: commands({ "aula_connect/vacation_request/list": ask }),
    });
    expect(texts(card, ".attn .status")).toEqual([LOADING]);
    come();
    await settled(card);
    expect(texts(card, ".attn .status")).toEqual([]);
    expect(texts(card, ".attn .empty")).toEqual(["Intet mangler"]);
  });

  it("has nothing said not to wait before what is unread has come", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(CHILDREN),
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/unread/subscribe": () => undefined,
      }),
    });
    expect(texts(card, ".attn .status")).toEqual([LOADING]);
    hass.connection.last("aula_connect/unread/subscribe").callback(unreadWith({}));
    await settled(card);
    expect(texts(card, ".attn .status")).toEqual([]);
  });
});

describe("a login that belongs to another", () => {
  // The integration tells nothing unread to a user a login is not the own of.
  const shared = (reads: readonly string[]): Child[] =>
    CHILDREN.map((child) => ({
      ...child,
      own: false,
      reads: reads as Child["reads"],
      allowed: [],
    }));

  it("shows only the pages it shares, and what waits to be answered, with nothing to act on", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      children: shared(["day", "messages"]),
      today: pending,
      commands: commands(),
    });
    expect(texts(card, ".ov-tile").map((tile) => tile.replace(/\d/g, "").trim())).toEqual([
      "Vigtigt",
      "Uge",
      "Komme/gå",
      "Beskeder",
    ]);
    expect(texts(card, ".attn-group-head")).toEqual(["Ferieanmodninger1"]);
    expect(hass.connection.subscriptions.map(({ message }) => message.type)).not.toContain(
      "aula_connect/unread/subscribe",
    );
    await tap(card, ".attn .attn-row", "Juleferie");
    expect(all(card, "dialog .filled-button")).toEqual([]);
  });

  it("shows nothing unread on the board to a user it is not shared with", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      children: shared(["day"]),
      commands: commands(),
    });
    expect(texts(card, ".ov-tile")).toHaveLength(3);
    // A vacation request is of the children's days, which every user reads.
    expect(texts(card, ".attn-group-head")).toEqual(["Ferieanmodninger1"]);
  });

  it("counts what is unread through the user's own login first, where the user has one", async () => {
    const mine = seeingUnread(SECOND_ENTRY.map((child) => ({ ...child, own: true })));
    const theirs = shared(["day", "news", "unread"]);
    const { hass } = await mount(OVERVIEW, "thu-1000", {
      children: [...mine, ...theirs],
      commands: commands(),
    });
    const unread = hass.connection.subscriptions
      .map(({ message }) => message)
      .filter((message) => message.type === "aula_connect/unread/subscribe");
    expect(unread.map((message) => message.entry_id)).toEqual(["entry-b"]);
  });
});
