import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectNotificationsCard } from "../../src/cards/notifications-card.ts";
import { clearNotifications, fetchNotificationItems } from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { notificationKindsOf } from "../../src/core/limits.ts";
import { areaNamed, clearedCount, clearedKinds, itemPath } from "../../src/model/notifications.ts";
import { UNREAD_KINDS, type NotificationItem, type Read } from "../../src/core/types.ts";
import { unreadOf } from "../../src/core/api.ts";
import {
  infoAnswer,
  NOTIFICATION_KINDS,
  present,
  sendingOffContract,
  wsError,
} from "../fake-hass.ts";
import {
  EVERY_UNREAD,
  notificationItems,
  notificationOf,
  UNREAD,
  unreadItem,
  unreadWith,
} from "../fixtures/family.ts";
import { listing } from "../fixtures/listed.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE, EVENT_DETAILS } from "../fixtures/week.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import { after, checks, NOT_DONE, outcomes, sentOf, UNKNOWN } from "./outcome-helpers.ts";

const NOTIFICATIONS = "aula-connect-notifications-card";
const OVERVIEW = "aula-connect-overview-card";
const SEEING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages"],
  allowed: [...EVERY_CHANGE, "clear_notifications"],
}));

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/unread/subscribe": () => EVERY_UNREAD,
    "aula_connect/notification/list": notificationItems,
    "aula_connect/notification/clear": () => ({ cleared: [{ kind: "pictures", count: 2 }] }),
    "aula_connect/refresh": () => ({}),
    ...overrides,
  };
}

function notificationItemOf(ids: Partial<NotificationItem>): NotificationItem {
  return {
    ...present(unreadOf(unreadWith({ posts: [unreadItem("1")] })).posts[0]),
    time: null,
    title: null,
    event: null,
    occurrence: null,
    unseen: 0,
    request: null,
    thread: null,
    ...ids,
  };
}

function asked(calls: readonly (readonly unknown[])[], kind: string): Record<string, unknown>[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

async function mountOn(
  address: string,
  options: { children?: readonly Child[]; commands?: Commands; info?: () => unknown } = {},
) {
  history.replaceState(null, "", address);
  const mounted = await mount(NOTIFICATIONS, "thu-1000", {
    children: options.children ?? SEEING,
    commands: options.commands ?? commands(),
    ...(options.info ? { info: options.info } : {}),
  });
  await settled(mounted.card);
  return mounted;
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

describe("the overview of what is unread", () => {
  it("lists Aula's areas with something unread, each with how many, in Aula's order", async () => {
    const { card, hass } = await mountOn("/aula/notifications");
    expect(card).toBeInstanceOf(AulaConnectNotificationsCard);
    expect(texts(card, ".notif-area")).toEqual([
      "Kalender 1",
      "Skema 1",
      "Komme/gå 1",
      "Beskeder 1",
      "Overblik 2",
      "Galleri 2",
      "Dokumenter 1",
    ]);
    expect(texts(card, ".notif-clear button")).toEqual(["Ryd alle notifikationer"]);
    expect(asked(hass.callWS.mock.calls, "notification/list")).toEqual([]);
  });

  it("says nothing is unread, while it comes, and why it could not be read", async () => {
    const empty = { unread: Object.fromEntries(Object.keys(UNREAD.unread).map((k) => [k, []])) };
    const { card: none } = await mountOn("/aula/notifications", {
      commands: commands({ "aula_connect/unread/subscribe": () => empty }),
    });
    expect(texts(none, ".empty")).toEqual(["Intet er ulæst"]);
    expect(all(none, ".notif-clear")).toEqual([]);
    unmountAll();
    const { card: waiting } = await mountOn("/aula/notifications", {
      commands: commands({ "aula_connect/unread/subscribe": () => undefined }),
    });
    expect(all(waiting, ".status")).toHaveLength(1);
    unmountAll();
    const { card: broken } = await mountOn("/aula/notifications", {
      commands: commands({
        "aula_connect/unread/subscribe": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      }),
    });
    expect(all(broken, ".alert")).toHaveLength(1);
  });

  it("says it is turned off where no login lets the user see what is unread", async () => {
    const { card, hass } = await mountOn("/aula/notifications", { children: CHILDREN });
    expect(texts(card, ".off")).toEqual([
      "Aula Connects indstillinger giver dig ikke lov at se det ulæste.",
    ]);
    expect(asked(hass.callWS.mock.calls, "unread/subscribe")).toEqual([]);
  });

  it("shows an area's items one by one, named in the address in place, and every area again", async () => {
    const { card, hass } = await mountOn("/aula/notifications");
    const before = history.length;
    await tap(card, ".notif-area", "Kalender");
    expect(location.search).toBe("?area=calendar");
    expect(history.length).toBe(before);
    expect(asked(hass.callWS.mock.calls, "notification/list")).toEqual([
      { type: "aula_connect/notification/list", entry_id: "entry-a", kind: "calendar" },
    ]);
    expect(texts(card, ".notif-head")).toEqual(["Kalender"]);
    expect(texts(card, ".notif-item .news-title")).toEqual(["Skole-hjem-samtaler 3.B"]);
    expect(texts(card, ".notif-item .news-by")).toEqual(["19. okt. 09.12"]);
    await tap(card, ".notif-back button");
    expect(location.search).toBe("");
    expect(texts(card, ".notif-area")).toHaveLength(7);
  });

  it("opens an item's window on its page by the window's address", async () => {
    const cases = [
      ["calendar", "/lovelace/week?aula=event-4711"],
      ["presence", "/lovelace/presence?aula=request-91"],
      ["messages", "/lovelace/messages?aula=thread-601"],
      ["posts", "/lovelace/news?aula=post-9001"],
      ["pictures", "/lovelace/pictures?aula=album-701"],
    ] as const;
    for (const [area, path] of cases) {
      unmountAll();
      const { card } = await mountOn(`/lovelace/notifications?area=${area}`);
      await tap(card, "button.notif-item");
      expect(`${location.pathname}${location.search}`).toBe(path);
    }
  });

  it("opens a repeating event's window for the occurrence its notification names", async () => {
    const { card } = await mountOn("/lovelace/notifications?area=calendar", {
      commands: commands({
        "aula_connect/notification/list": (message) => {
          const answer = notificationItems(message) as {
            notifications: Record<string, unknown>[];
          };
          return {
            ...answer,
            notifications: answer.notifications.map((item) => ({
              ...item,
              occurrence: "2026-11-05",
            })),
          };
        },
      }),
    });
    await tap(card, "button.notif-item");
    expect(`${location.pathname}${location.search}`).toBe(
      "/lovelace/week?aula=event-4711-2026-11-05",
    );
  });

  it("names each item as Aula tells it, or by its kind, and opens none that has no window", async () => {
    const titles: Record<string, string[]> = {
      schedule: ["En ændring i skemaet"],
      presence: ["Juleferie"],
      messages: ["Tur til skoven fredag"],
      pictures: ["Udflugt til skoven"],
      documents: ["Dokument"],
    };
    for (const [area, expected] of Object.entries(titles)) {
      unmountAll();
      const { card } = await mountOn(`/aula/notifications?area=${area}`);
      expect(texts(card, ".notif-item .news-title")).toEqual(expected);
      if (area === "schedule" || area === "documents") {
        expect(all(card, "button.notif-item")).toEqual([]);
      }
    }
    unmountAll();
    const { card: gallery } = await mountOn("/aula/notifications?area=pictures");
    expect(texts(gallery, ".notif-item .news-by")).toEqual(["2 usete billeder"]);
    unmountAll();
    const { card: counted } = await mountOn("/aula/notifications?area=pictures", {
      commands: commands({
        "aula_connect/notification/list": (message) => {
          const list = notificationItems(message) as { notifications: Record<string, unknown>[] };
          return {
            ...list,
            notifications: list.notifications.map((item) => ({ ...item, unseen_count: 1 })),
          };
        },
      }),
    });
    expect(texts(counted, ".notif-item .news-by")).toEqual(["1 uset billede"]);
    unmountAll();
    const { card: nothingRead } = await mountOn("/aula/notifications?area=posts", {
      children: SEEING.map((child) => ({ ...child, reads: ["day", "unread"] })),
    });
    expect(all(nothingRead, "button.notif-item")).toEqual([]);
    expect(all(nothingRead, ".notif-item.is-plain")).toHaveLength(2);
  });

  it("asks an area's items again only when what is unread of it changes", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures");
    const unread = hass.connection.last("aula_connect/unread/subscribe");
    unread.callback({ unread: { ...EVERY_UNREAD.unread, posts: [] } });
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "notification/list")).toHaveLength(1);
    unread.callback({
      unread: {
        ...EVERY_UNREAD.unread,
        pictures: [{ ...present(EVERY_UNREAD.unread.pictures[0]), media_ids: [802] }],
      },
    });
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "notification/list")).toHaveLength(2);
  });

  it("says when an area has nothing unread any more, while its items come, and why they could not be read", async () => {
    const { card: none } = await mountOn("/aula/notifications?area=file-scanning");
    expect(texts(none, ".empty")).toEqual(["Intet er ulæst"]);
    unmountAll();
    const { card: slow } = await mountOn("/aula/notifications?area=calendar", {
      commands: commands({
        "aula_connect/notification/list": () => new Promise(() => undefined),
      }),
    });
    expect(all(slow, ".status")).toHaveLength(1);
    unmountAll();
    const { card: broken } = await mountOn("/aula/notifications?area=calendar", {
      commands: commands({
        "aula_connect/notification/list": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      }),
    });
    expect(all(broken, ".alert")).toHaveLength(1);
  });

  it("shows every area again after ten minutes without a touch, and leaves its own area behind", async () => {
    const { card } = await mountOn("/aula/notifications?area=pictures");
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(location.search).toBe("");
    await tap(card, ".notif-area", "Galleri");
    history.pushState(null, "", "/aula/pictures?area=pictures");
    card.remove();
    expect(location.search).toBe("");
    const { card: again } = await mountOn("/aula/notifications?area=pictures");
    history.pushState(null, "", "/aula/week?area=calendar");
    again.remove();
    expect(location.search).toBe("?area=calendar");
  });
});

describe("clearing notifications", () => {
  it("clears an area's part of Aula once, in a window that says what it clears, with no count", async () => {
    const clear = vi.fn(() => ({ cleared: [{ kind: "pictures", count: 2 }] }));
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      commands: commands({ "aula_connect/notification/clear": clear }),
    });
    expect(texts(card, ".notif-clear button")).toEqual(["Ryd notifikationer for Galleri"]);
    await tap(card, ".notif-clear button");
    const text = windowText(card);
    expect(text).toContain("Rydder notifikationerne for Galleri, i Aula og her.");
    expect(text).toContain("Opslag, billeder og beskeder slettes ikke.");
    expect(text).toContain("Bagefter kan det ikke ses, hvad der var ulæst.");
    expect(text).not.toMatch(/\d/);
    expect(text).not.toContain("Tråde");
    expect(clear).not.toHaveBeenCalled();
    await tap(card, "dialog .filled-button", "Ryd notifikationer for Galleri");
    expect(asked(hass.callWS.mock.calls, "notification/clear")).toEqual([
      { type: "aula_connect/notification/clear", entry_id: "entry-a", kind: "pictures" },
    ]);
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
    expect(all(card, "dialog .filled-button")).toEqual([]);
  });

  it("says that threads marked unread in Aula stay unread where the messages are cleared", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=messages", {
      commands: commands({
        "aula_connect/notification/clear": () => ({
          cleared: [{ kind: "messages", count: 2 }],
          threads_unread: 1,
        }),
      }),
    });
    await tap(card, ".notif-clear button", "Ryd notifikationer for Beskeder");
    expect(windowText(card)).toContain(
      "Tråde, der er markeret som ulæste i Aula, forbliver ulæste.",
    );
    await tap(card, "dialog .filled-button", "Ryd notifikationer for Beskeder");
    expect(windowText(card)).toContain(
      "1 tråd er stadig ulæst, da den er markeret som ulæst i Aula.",
    );
    expect(asked(hass.callWS.mock.calls, "notification/list")).toHaveLength(2);
  });

  it("clears every part with something unread, counting the messages' notifications", async () => {
    const { card, hass } = await mountOn("/aula/notifications", {
      commands: commands({
        "aula_connect/notification/clear": () => ({
          cleared: [
            { kind: "posts", count: 3 },
            { kind: "pictures", count: 2 },
          ],
        }),
      }),
    });
    await tap(card, ".notif-clear button", "Ryd alle notifikationer");
    expect(asked(hass.callWS.mock.calls, "notification/list")).toEqual([
      { type: "aula_connect/notification/list", entry_id: "entry-a", kind: "messages" },
    ]);
    expect(windowText(card)).toContain(
      "Rydder notifikationerne for Kalender, Komme/gå, Beskeder, Overblik, Galleri og Dokumenter, i Aula og her.",
    );
    expect(windowText(card)).toContain("Tråde, der er markeret som ulæste i Aula");
    await tap(card, "dialog .filled-button", "Ryd alle notifikationer");
    expect(asked(hass.callWS.mock.calls, "notification/clear")).toEqual([
      { type: "aula_connect/notification/clear", entry_id: "entry-a" },
    ]);
    expect(windowText(card)).toContain(
      "Notifikationerne for Kalender, Komme/gå, Beskeder, Overblik, Galleri og Dokumenter er ryddet.",
    );
  });

  it("says nothing of threads marked unread where no notification of a message is cleared", async () => {
    const { card } = await mountOn("/aula/notifications", {
      commands: commands({
        "aula_connect/notification/list": (message) =>
          message.kind === "messages"
            ? { ...(notificationItems(message) as object), message_notification_count: 0 }
            : notificationItems(message),
      }),
    });
    await tap(card, ".notif-clear button", "Ryd alle notifikationer");
    expect(windowText(card)).not.toContain("Beskeder");
    expect(windowText(card)).not.toContain("Tråde");
  });

  it("offers no clearing of an area Aula clears nothing of, nor where the login does not allow it", async () => {
    const { card: schedule } = await mountOn("/aula/notifications?area=schedule");
    expect(all(schedule, ".notif-clear")).toEqual([]);
    unmountAll();
    const reading = SEEING.map((child) => ({ ...child, allowed: EVERY_CHANGE }));
    const { card: overview } = await mountOn("/aula/notifications", { children: reading });
    expect(all(overview, ".notif-clear")).toEqual([]);
    unmountAll();
    const { card: area } = await mountOn("/aula/notifications?area=pictures", {
      children: reading,
    });
    expect(all(area, ".notif-clear")).toEqual([]);
  });

  it("clearable_comes_from_info: offers clearing only of a kind Aula Connect tells is clearable", async () => {
    const kinds = { ...NOTIFICATION_KINDS, pictures: { clearable: false, clears: [] } };
    const info = () => ({ ...infoAnswer(), notification_kinds: kinds });
    const { card: pictures } = await mountOn("/aula/notifications?area=pictures", { info });
    expect(all(pictures, ".notif-clear")).toEqual([]);
    unmountAll();
    const { card: posts } = await mountOn("/aula/notifications?area=posts", { info });
    expect(texts(posts, ".notif-clear button")).toEqual(["Ryd notifikationer for Overblik"]);
  });

  it("says clearing Aula did not take was not done, and offers it again", async () => {
    const { card } = await mountOn("/aula/notifications?area=pictures", {
      commands: commands({
        "aula_connect/notification/clear": () => {
          throw wsError("home_assistant_error", "Timeout");
        },
      }),
    });
    await tap(card, ".notif-clear button");
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([
      "Det kunne ikke gøres i Aula lige nu. Prøv igen senere.",
    ]);
    expect(all(card, "dialog .check-again")).toEqual([]);
    expect(find(card, "dialog .filled-button").disabled).toBe(false);
  });

  it("says clearing was refused before it was sent, offering it again and no reading back", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      commands: commands({
        "aula_connect/notification/clear": () => {
          throw wsError("not_allowed", "Not allowed");
        },
      }),
    });
    await tap(card, ".notif-clear button");
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([
      "Aula Connects indstillinger tillader ikke dette. Slå det til der, og prøv igen.",
    ]);
    expect(all(card, "dialog .check-again")).toEqual([]);
    expect(find(card, "dialog .filled-button").disabled).toBe(false);
    await tap(card, "dialog .filled-button");
    expect(sentOf(hass, "notification/clear")).toHaveLength(2);
    expect(sentOf(hass, "unsettled/check")).toEqual([]);
  });

  it("shows a listed clearing of its own part, or of every part, and not one of another part", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      commands: commands(),
    });
    hass.connection.last("aula_connect/unsettled/subscribe").callback(
      listing(
        {
          id: "u-1",
          command: "notification/clear",
          about: { from: null, to: null, kind: "pictures" },
        },
        {
          id: "u-2",
          command: "notification/clear",
          about: { from: null, to: null, kind: "messages" },
        },
        { id: "u-3", command: "notification/clear" },
      ),
    );
    await settled(card);
    await tap(card, ".notif-clear button");
    expect(all(card, "dialog .check-again")).toHaveLength(2);
  });

  it("reads clearing back where it cannot be seen whether it was done, and clears again on a tap", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      commands: commands({
        "aula_connect/notification/clear": outcomes(["unknown", "after"], {
          cleared: [{ kind: "pictures", count: 2 }],
        }),
        "aula_connect/unsettled/check": checks(["unknown", "not_done"]),
      }),
    });
    await tap(card, ".notif-clear button");
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    const check = { type: "aula_connect/unsettled/check", unsettled_id: "u-own" };
    expect(asked(hass.callWS.mock.calls, "unsettled/check")).toEqual([check, check]);
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    await tap(card, "dialog .filled-button");
    expect(asked(hass.callWS.mock.calls, "notification/clear")).toHaveLength(2);
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
    expect(texts(card, "dialog .after-error")).toEqual([after("notifikationerne er ryddet")]);
  });

  it("takes notifications found cleared on reading back as cleared", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      commands: commands({
        "aula_connect/notification/clear": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".notif-clear button");
    await tap(card, "dialog .filled-button", "Ryd notifikationer for Galleri");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(asked(hass.callWS.mock.calls, "notification/clear")).toHaveLength(1);
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
    expect(texts(card, "dialog .after-error")).toEqual([after("notifikationerne er ryddet")]);
    expect(all(card, "dialog .filled-button")).toEqual([]);
  });

  it("says what was cleared once done, not what is unread since nor that it is about to clear", async () => {
    const { card, hass } = await mountOn("/aula/notifications");
    await tap(card, ".notif-clear button", "Ryd alle notifikationer");
    await tap(card, "dialog .filled-button", "Ryd alle notifikationer");
    hass.connection
      .last("aula_connect/unread/subscribe")
      .callback({ unread: { ...EVERY_UNREAD.unread, pictures: [] } });
    await settled(card);
    const text = windowText(card);
    expect(text).toContain(
      "Notifikationerne for Kalender, Komme/gå, Beskeder, Overblik, Galleri og Dokumenter er ryddet.",
    );
    expect(text).not.toContain("Rydder");
    expect(text).not.toContain("Bagefter kan det ikke ses");
  });

  it("speaks of the clearing it sent while it is held, and takes it found done as that many", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      commands: commands({
        "aula_connect/notification/clear": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".notif-clear button");
    await tap(card, "dialog .filled-button", "Ryd notifikationer for Galleri");
    hass.connection
      .last("aula_connect/unread/subscribe")
      .callback({ unread: { ...EVERY_UNREAD.unread, pictures: [] } });
    await settled(card);
    expect(windowText(card)).toContain("Rydder notifikationerne for Galleri, i Aula og her.");
    expect(texts(card, "dialog .filled-button")).toEqual(["Ryd notifikationer for Galleri"]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
  });

  it("waits for the messages' count, and offers no clearing where it could not be read", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { card } = await mountOn("/aula/notifications", {
      commands: commands({
        "aula_connect/notification/list": () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      }),
    });
    await tap(card, ".notif-clear button");
    expect(all(card, "dialog .status")).toHaveLength(1);
    expect(all(card, "dialog .filled-button")).toEqual([]);
    answer(Promise.reject(wsError("home_assistant_error", "Timeout")));
    await settled(card);
    expect(all(card, "dialog .filled-button")).toEqual([]);
    expect(texts(card, "dialog .alert.error")).toEqual([
      "Aula kunne ikke læses lige nu. Prøv igen senere.",
    ]);
  });

  it("cannot be sent where nothing is left to clear", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures");
    await tap(card, ".notif-clear button");
    hass.connection
      .last("aula_connect/unread/subscribe")
      .callback({ unread: { ...EVERY_UNREAD.unread, pictures: [] } });
    await settled(card);
    expect((all(card, "dialog .filled-button")[0] as HTMLButtonElement).disabled).toBe(true);
    unmountAll();
    const { card: every, hass: other } = await mountOn("/aula/notifications", {
      commands: commands({
        "aula_connect/notification/list": (message) => ({
          kind: message.kind,
          notifications: [],
          message_notification_count: 0,
        }),
      }),
    });
    await tap(every, ".notif-clear button");
    other.connection.last("aula_connect/unread/subscribe").callback(unreadWith({}));
    await settled(every);
    expect(windowText(every)).not.toContain("Rydder");
    expect((all(every, "dialog .filled-button")[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it("asks how many notifications of messages there are where their items have not come", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=messages", {
      commands: commands({
        "aula_connect/notification/list": () => new Promise(() => undefined),
      }),
    });
    await tap(card, ".notif-clear button");
    expect(asked(hass.callWS.mock.calls, "notification/list")).toHaveLength(2);
    expect(all(card, "dialog .status")).toHaveLength(1);
  });

  it("names an item with no time Aula told by its title alone", async () => {
    const { card } = await mountOn("/aula/notifications?area=documents", {
      commands: commands({
        "aula_connect/notification/list": () => ({
          kind: "documents",
          notifications: [
            notificationOf(unreadItem("8:31", { document_id: 31 }), { title: "Samtykke" }),
          ],
          message_notification_count: 0,
        }),
      }),
    });
    expect(texts(card, ".notif-item")).toEqual(["Samtykke"]);
  });
});

describe("the overview card", () => {
  it("has a tile of what is unread, going to the overview of it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: SEEING,
      config: { tabs: false },
      commands: commands(),
    });
    expect(texts(card, ".ov-tile")).toContain("9 Notifikationer");
    await tap(card, ".ov-tile", "Notifikationer");
    expect(location.pathname).toBe("/lovelace/notifications");
    unmountAll();
    const { card: none } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      commands: commands(),
    });
    expect(texts(none, ".ov-tile").join()).not.toContain("Notifikationer");
  });
});

describe("what is unread as the card reads it", () => {
  it("takes an item and its parts only with their types", async () => {
    sendingOffContract();
    const answer = await fetchNotificationItems(
      () =>
        Promise.resolve({
          message_notification_count: -3,
          notifications: [
            {
              key: "1",
              event_id: 4711,
              event: EVENT_DETAILS[4711],
              thread: { id: "x" },
              vacation_request: { id: 1 },
            },
            {
              key: "2",
              event: EVENT_DETAILS[4711],
              thread: { id: 3, time: "2026-10-28T08:00:00+01:00" },
            },
            { title: "no id" },
          ],
        }),
      "entry-a",
      "calendar",
    );
    expect(answer.notifications).toBe(0);
    expect(
      answer.items.map((item) => [
        item.event?.event.title ?? null,
        item.thread?.id ?? null,
        item.request,
      ]),
    ).toEqual([
      ["Skole-hjem-samtaler 3.B", null, null],
      [null, 3, null],
    ]);
    await expect(
      fetchNotificationItems(() => Promise.resolve(null), "entry-a", "posts"),
    ).resolves.toEqual({ notifications: 0, items: [] });
    await expect(clearNotifications(() => Promise.resolve(null), "entry-a")).resolves.toEqual({
      cleared: 0,
      threads_unread: null,
      afterError: false,
    });
    await expect(
      clearNotifications(
        () =>
          Promise.resolve({
            cleared: [
              { kind: "pictures", count: 2 },
              { kind: "later", count: 5 },
            ],
            threads_unread: 1,
          }),
        "entry-a",
      ),
    ).resolves.toEqual({ cleared: 2, threads_unread: 1, afterError: false });
  });

  it("opens an item only where it names what its window shows, and the user may read it", () => {
    const paths = {
      news: "news",
      gallery: "pictures",
      messages: "messages",
      week: "week",
      absence: "presence",
    };
    const none = notificationItemOf({});
    const all = new Set<Read>(["news", "gallery", "messages"]);
    for (const kind of UNREAD_KINDS) {
      expect(itemPath(none, kind, all, paths)).toBeUndefined();
    }
    const named = notificationItemOf({
      post_id: 1,
      album_id: 2,
      thread_id: 3,
      vacation_request_id: 4,
      event_id: 5,
    });
    expect(itemPath(named, "posts", new Set(), paths)).toBeUndefined();
    expect(itemPath(named, "pictures", new Set(), paths)).toBeUndefined();
    expect(itemPath(named, "messages", new Set(), paths)).toBeUndefined();
    expect(itemPath(named, "schedule", all, paths)).toBe("week?aula=event-5");
  });

  it("knows each area by its name in the address, and counts what clearing one kind clears", () => {
    expect(areaNamed("pictures")?.kind).toBe("pictures");
    expect(areaNamed("nothing")).toBeUndefined();
    const kinds = notificationKindsOf(NOTIFICATION_KINDS);
    expect(clearedKinds(kinds, "file_scanning")).toEqual(["posts", "file_scanning"]);
    const unread = unreadOf(EVERY_UNREAD);
    expect(clearedCount(unread, kinds, "file_scanning", 2)).toBe(
      unread.counts.posts + unread.counts.file_scanning,
    );
    expect(clearedCount(unread, kinds, "messages", 2)).toBe(2);
  });
});
