import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit/html.js";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { writer } from "../../src/ui/kinds.ts";
import { forgetReadMarks, UNDO_MS } from "../../src/ui/read-marks.ts";
import { grow } from "../../src/ui/window.ts";
import { present, wsError } from "../fake-hass.ts";
import {
  ALBUM,
  ALBUMS,
  fileAt,
  MESSAGE_THREADS,
  notificationItems,
  POSTS,
  REQUESTS,
  THREAD_MESSAGES,
  todayOf,
  UNREAD,
} from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { closeRead, find, settled, tap, texts, windowText } from "./family-helpers.ts";
import { sentOf } from "./outcome-helpers.ts";

const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: [...child.reads, "messages", "news", "gallery", "unread"],
  allowed: [...EVERY_CHANGE, "read_messages"],
}));

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

const COMMANDS: Commands = {
  "aula_connect/vacation/list": () => ({ vacations: [] }),
  "aula_connect/vacation_request/list": () => REQUESTS,
  "aula_connect/thread/subscribe": () => ({ ...MESSAGE_THREADS, more: false }),
  "aula_connect/thread/get": () => THREAD_MESSAGES,
  "aula_connect/thread/mark_read": () => ({ changed: true }),
  "aula_connect/post/subscribe": () => POSTS,
  "aula_connect/post/mark_seen": () => ({ notifications_deleted: 1 }),
  "aula_connect/album/subscribe": () => ALBUMS,
  "aula_connect/album/get": () => ALBUM,
  "aula_connect/album/mark_opened": () => ({ notifications_deleted: 0 }),
  "aula_connect/unread/subscribe": () => UNREAD,
  "aula_connect/notification/list": notificationItems,
};

async function overview(
  named: string,
  commands: Commands = {},
  children: readonly Child[] = READING,
  config: Record<string, unknown> = {},
) {
  history.replaceState(null, "", `/aula/aula${named === "" ? "" : `?aula=${named}`}`);
  const mounted = await mount("aula-connect-overview-card", "thu-1000", {
    children,
    config,
    today: (child: Child) => ({ ...todayOf(child), vacation_requests_pending: 1 }),
    commands: { ...COMMANDS, ...commands },
  });
  await settled(mounted.card);
  return mounted;
}

const title = (card: Card): string[] => texts(card, "dialog .detail-title");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a window of the overview the page's address names", () => {
  it.each([
    ["waiting-messages", "Ulæste beskeder"],
    ["request-91", "Juleferie"],
    ["thread-601", "Tur til skoven fredag"],
    ["post-9001", "Juleklip for hele skolen fredag"],
    ["album-701", "Udflugt til skoven"],
  ])("opens %s, and closes for the overview", async (named, shown) => {
    const { card } = await overview(named);
    expect(title(card)).toEqual([shown]);
    await tap(card, "dialog .detail-close");
    expect(all(card, "dialog")).toEqual([]);
    expect(location.search).toBe("");
  });

  it("opens a file of a post, or the post alone where it has no such file", async () => {
    const { card } = await overview("postfile-9002-a1");
    expect(texts(card, "dialog .viewer-count")).toEqual(["tilmelding.pdf"]);
    expect(find(card, "dialog a[download]", undefined, HTMLAnchorElement).href).toContain(
      fileAt("a1"),
    );
    unmountAll();
    const { card: gone } = await overview("postfile-9002-zz");
    expect(title(gone)).toEqual(["Kor for 3.-5. klasse"]);
    expect(location.search).toBe("?aula=post-9002");
  });

  it("opens a picture of an album over it", async () => {
    const { card } = await overview("picture-701-802");
    await settled(card);
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 2 af 5"]);
  });

  it("opens a thread no longer among the newest by its id", async () => {
    const { card, hass } = await overview("thread-699");
    expect(sentOf(hass, "thread/get")[0]).toMatchObject({ thread_id: 699 });
    expect(title(card)).not.toEqual([]);
  });

  it("opens an album no longer among the newest by its id", async () => {
    const { hass } = await overview("album-799");
    expect(sentOf(hass, "album/get")[0]).toMatchObject({ album_id: 799 });
  });

  it("waits for the threads and for the requests to have come", async () => {
    const { card, hass } = await overview("thread-601", {
      "aula_connect/thread/subscribe": () => undefined,
    });
    expect(title(card)).toEqual([]);
    hass.connection.last("aula_connect/thread/subscribe").callback({
      ...MESSAGE_THREADS,
      more: false,
    });
    await settled(card);
    expect(title(card)).toEqual(["Tur til skoven fredag"]);
    unmountAll();
    const { card: requests } = await overview("request-91", {
      "aula_connect/vacation_request/list": () => new Promise(() => 0),
    });
    expect(all(requests, "dialog")).toEqual([]);
  });

  it.each(["waiting-nothing", "request-599", "event-4799", "thread-x", "album-x", "post-9099"])(
    "says that %s is there no more",
    async (named) => {
      const { card } = await overview(named);
      expect(windowText(card)).toContain("ikke længere");
    },
  );

  it.each(["thread-601", "post-9001", "album-701"])(
    "says that %s is not shared with the user",
    async (named) => {
      const { card } = await overview(
        named,
        {},
        READING.map((child) => ({ ...child, reads: ["day"] })),
      );
      expect(windowText(card)).toContain("ikke delt");
    },
  );

  it("shows a post's window while the posts come, by its title where it is known, and why they could not be read", async () => {
    const { card } = await overview("post-9001", {
      "aula_connect/post/subscribe": () => undefined,
    });
    expect(title(card)).toEqual(["Nyheder"]);
    expect(all(card, "dialog .status")).toHaveLength(1);
    await tap(card, "dialog .detail-close");
    await tap(card, '.attn [data-detail="post|9001"]');
    expect(title(card)).toEqual(["Juleklip for hele skolen fredag"]);
    expect(all(card, "dialog .status")).toHaveLength(1);
    unmountAll();
    const { card: broken } = await overview("post-9001", {
      "aula_connect/post/subscribe": () => {
        throw wsError("home_assistant_error", "Aula could not be reached");
      },
    });
    expect(windowText(broken)).toContain("Det kunne ikke hentes fra Aula");
  });

  it("opens a file once the post has come, and none where the window closed meanwhile", async () => {
    const { card, hass } = await overview("postfile-9002-a1", {
      "aula_connect/post/subscribe": () => undefined,
    });
    expect(all(card, "dialog.viewer")).toEqual([]);
    hass.connection.last("aula_connect/post/subscribe").callback(POSTS);
    await settled(card);
    expect(texts(card, "dialog .viewer-count")).toEqual(["tilmelding.pdf"]);
  });

  it("answers the requests again once one opened from the address is answered", async () => {
    const { card, hass } = await overview("request-91", {
      "aula_connect/vacation_request/answer": () => null,
    });
    for (const row of [1, 2, 3]) {
      present(all(card, `dialog .answer-day:nth-child(${String(row)}) .choice`)[1]).dispatchEvent(
        new Event("click", { bubbles: true }),
      );
      await settled(card);
    }
    const before = sentOf(hass, "vacation_request/list").length;
    await tap(card, "dialog .filled-button", "Send svar");
    await settled(card);
    expect(sentOf(hass, "vacation_request/list").length).toBeGreaterThan(before);
  });
});

describe("a window opened from the list of what waits", () => {
  it("goes back no further than its list's step on an X while the browser goes back from the arrow", async () => {
    const { card } = await overview("");
    await tap(card, '.attn-chip[data-detail="attn|news"]');
    await tap(card, "dialog .news-item", "Kor");
    const back = vi.spyOn(history, "back").mockImplementation(() => undefined);
    const go = vi.spyOn(history, "go").mockImplementation(() => undefined);
    const close = find(card, "dialog .detail-close");
    find(card, "dialog .detail-back").click();
    close.click();
    expect(back).toHaveBeenCalledTimes(2);
    expect(go).not.toHaveBeenCalled();
    back.mockRestore();
    go.mockRestore();
    history.go(-2);
    await settled(card);
  });

  it.each([
    ["post-9001", "post/mark_seen"],
    ["thread-601", "thread/mark_read"],
  ])("is marked read once closed, as %s from the page's address", async (named, command) => {
    for (const way of [named, ""]) {
      const { card, hass } = await overview(way);
      if (way === "") await tap(card, `.attn [data-detail="${named.replace("-", "|")}"]`);
      await closeRead(card);
      expect(sentOf(hass, command)).toHaveLength(1);
      unmountAll();
      forget();
      forgetReadMarks();
    }
  });

  it("closes with the list on an X just after the arrow", async () => {
    const { card } = await overview("");
    await tap(card, '.attn-chip[data-detail="attn|news"]');
    await tap(card, "dialog .news-item", "Kor");
    const close = find(card, "dialog .detail-close");
    find(card, "dialog .detail-back").click();
    close.click();
    await settled(card);
    expect(all(card, "dialog")).toEqual([]);
    expect(location.search).toBe("");
  });

  it("closes with the list where the page's address named the list first", async () => {
    const { card } = await overview("waiting-messages");
    await tap(card, "dialog .news-item", "Tur");
    expect(location.search).toBe("?aula=thread-601");
    await tap(card, "dialog .detail-close");
    await settled(card);
    expect(all(card, "dialog")).toEqual([]);
    expect(location.search).toBe("");
  });

  it("closes by itself with the list after a while without a touch, leaving it unread", async () => {
    const { card, hass } = await overview("waiting-messages");
    await tap(card, "dialog .news-item", "Tur");
    expect(title(card)).toEqual(["Tur til skoven fredag"]);
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(all(card, "dialog")).toEqual([]);
    await vi.advanceTimersByTimeAsync(UNDO_MS);
    expect(sentOf(hass, "thread/mark_read")).toEqual([]);
  });

  it("says what is only counted in the list, and its place while it comes", async () => {
    const fails: ((error: unknown) => void)[] = [];
    const { card } = await overview("waiting-news", {
      "aula_connect/notification/list": () =>
        new Promise((_resolve, reject) => {
          fails.push(reject);
        }),
    });
    expect(all(card, 'dialog li[aria-hidden="true"]')).toHaveLength(2);
    for (const fail of fails) fail(wsError("home_assistant_error", "no answer"));
    await settled(card);
    expect(texts(card, "dialog .news-title")).toEqual(["2 ulæste opslag"]);
  });
});

describe("what Aula's notification gives no title", () => {
  it("opens under its kind's name until it has come", async () => {
    const { card } = await overview("", {
      "aula_connect/post/subscribe": () => undefined,
      "aula_connect/album/subscribe": () => undefined,
      "aula_connect/album/get": () => new Promise(() => 0),
      "aula_connect/notification/list": (message) => {
        const answer = notificationItems(message) as {
          notifications: Record<string, unknown>[];
        };
        return {
          ...answer,
          notifications: answer.notifications.map((item) => ({ ...item, title: null })),
        };
      },
    });
    await tap(card, '.attn [data-detail="post|9001"]');
    expect(title(card)).toEqual(["Nyheder"]);
    await tap(card, "dialog .detail-close");
    await tap(card, '.attn [data-detail="album|701"]');
    expect(all(card, "dialog")).toHaveLength(1);
  });
});

describe("an album opened from the overview", () => {
  it("is marked seen by its button", async () => {
    const { card, hass } = await overview("", {
      "aula_connect/album/mark_seen": () => ({ notifications_deleted: 2 }),
    });
    await tap(card, '.attn [data-detail="album|701"]');
    await settled(card);
    await tap(card, "dialog .gallery-seen .text-button", "Markér som set");
    await settled(card);
    expect(sentOf(hass, "album/mark_seen")).toHaveLength(1);
    expect(windowText(card)).toContain("Markeret som set");
  });
});

describe("an album in a list", () => {
  it("shows three of its pictures where it has them, and its title alone where Aula says no more", async () => {
    const [first] = ALBUMS.albums;
    const picture = present(first?.thumbnails[0]);
    const { card } = await mount("aula-connect-gallery-card", "thu-1000", {
      children: READING,
      commands: {
        ...COMMANDS,
        "aula_connect/album/subscribe": () => ({
          albums: [
            { ...first, thumbnails: [picture, picture, picture, picture] },
            { ...first, id: 702, title: "Uden mere", thumbnails: [], creator: null, time: null },
          ],
        }),
      },
    });
    const rows = all(card, ".gallery-album");
    expect(rows.map((row) => row.querySelectorAll(".gallery-cover img").length)).toEqual([3, 0]);
    expect(rows.map((row) => row.querySelectorAll(".gallery-meta").length)).toEqual([1, 0]);
  });
});

describe("who wrote", () => {
  it.each([
    ["Karen Lund", "KL"],
    ["Karen Marie de Lund (3.B)", "KL"],
    ["Karen", "K"],
    ["", ""],
    [null, ""],
  ])("%s is shown as the letters '%s', or an icon without a name", (name, letters) => {
    const host = document.createElement("div");
    render(writer(name), host);
    expect(host.textContent.trim()).toBe(letters);
    expect(host.querySelectorAll("ha-icon")).toHaveLength(letters === "" ? 1 : 0);
  });
});

describe("a window that takes another's place", () => {
  function dialog(height: number) {
    const animate = vi.fn();
    return {
      animate,
      element: Object.assign(document.createElement("dialog"), { animate }),
      height,
    };
  }
  const run = (from: number, to: number, still = false): number => {
    vi.stubGlobal("matchMedia", () => ({ matches: still }));
    const { animate, element } = dialog(to);
    Object.defineProperty(element, "offsetHeight", { value: to });
    grow(element, from);
    return animate.mock.calls.length;
  };

  it("grows to its own height, measured once it is shown", async () => {
    const heights: unknown[] = [];
    const height = vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        if (!this.hasAttribute("open")) return 0;
        return this.classList.contains("is-list") ? 500 : 800;
      });
    const animated = Object.assign(HTMLDialogElement.prototype, {
      animate: (frames: { height: string }[]) => {
        heights.push(frames.map((frame) => frame.height));
      },
    });
    try {
      const { card } = await overview("");
      await tap(card, '.attn-chip[data-detail="attn|news"]');
      await tap(card, "dialog .news-item", "Kor");
      await tap(card, "dialog .detail-back");
      await settled(card);
      expect(heights).toEqual([
        ["500px", "800px"],
        ["800px", "500px"],
      ]);
    } finally {
      Reflect.deleteProperty(animated, "animate");
      height.mockRestore();
    }
  });

  it("grows from that one's height, where it is another and motion is not turned down", () => {
    expect(run(400, 700)).toBe(1);
    expect(run(400, 400)).toBe(0);
    expect(run(400, 700, true)).toBe(0);
  });
});
