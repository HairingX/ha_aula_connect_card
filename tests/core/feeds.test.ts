import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { unreadOf } from "../../src/core/api.ts";
import {
  applyEntries,
  entriesCollection,
  feedCollection,
  KEPT_MS,
  retryFeed,
  type FeedState,
} from "../../src/core/feeds.ts";
import type { Post } from "../../src/core/types.ts";
import { unreadPosts, unreadThreads, unseenPictures } from "../../src/model/unread.ts";
import { Feeds, loadOf } from "../../src/ui/feeds.ts";
import { FakeConnection, settle, wsError } from "../fake-hass.ts";
import { POSTS, UNREAD, unreadItem } from "../fixtures/family.ts";

const changed = (id: string, state: string, type: string | null = "updated") => ({
  type,
  entry: { entry_id: id, domain: "aula_connect", state },
});

let connection: FakeConnection;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  connection = new FakeConnection();
  connection.entries = [{ entry_id: "entry-a" }];
});

afterEach(() => {
  vi.useRealTimers();
});

function posts(): {
  readonly states: FeedState<readonly Post[]>[];
  readonly stop: () => void;
} {
  const states: FeedState<readonly Post[]>[] = [];
  const stop = feedCollection(connection, "entry-a", "posts").subscribe((state) => {
    states.push(state);
  });
  return { states, stop };
}

const subscriptionsOf = (type: string) =>
  [...connection.entryFollowers, ...connection.subscriptions].filter(
    (item) => item.message.type === type,
  );

describe("Aula Connect's entries", () => {
  it("keeps only Aula Connect's, counting each time one becomes loaded", () => {
    const first = applyEntries(undefined, [
      changed("entry-a", "loaded", null),
      changed("entry-b", "setup_in_progress", null),
      { type: null, entry: { entry_id: "other", domain: "met", state: "loaded" } },
      { type: null, entry: { domain: "aula_connect" } },
      null,
    ]);
    expect([...first]).toEqual([
      ["entry-a", { loaded: true, loads: 1 }],
      ["entry-b", { loaded: false, loads: 0 }],
    ]);
    const reloaded = applyEntries(
      applyEntries(first, [changed("entry-a", "not_loaded"), changed("entry-b", "loaded")]),
      [changed("entry-a", "loaded")],
    );
    expect([...reloaded]).toEqual([
      ["entry-a", { loaded: true, loads: 2 }],
      ["entry-b", { loaded: true, loads: 1 }],
    ]);
    expect([...applyEntries(reloaded, [changed("entry-b", "loaded", "removed")])]).toEqual([
      ["entry-a", { loaded: true, loads: 2 }],
    ]);
    // The listing after a lost connection keeps the count of an entry loaded all along.
    expect([...applyEntries(reloaded, [changed("entry-a", "loaded", null)])]).toEqual([
      ["entry-a", { loaded: true, loads: 2 }],
    ]);
    expect([...applyEntries(reloaded, "nonsense")]).toEqual([...reloaded]);
  });

  it("follows config_entries/subscribe, again after a lost connection, and not once refused", async () => {
    const entries = entriesCollection(connection);
    const stop = entries.subscribe(() => undefined);
    await settle();
    expect(entries.state?.get("entry-a")).toEqual({ loaded: true, loads: 1 });
    const [first] = subscriptionsOf("config_entries/subscribe");
    expect(first?.options).toEqual({ resubscribe: false });
    connection.emit("ready");
    await settle();
    expect(first?.unsubscribe).toHaveBeenCalled();
    first?.callback([changed("entry-a", "not_loaded")]);
    expect(entries.state?.get("entry-a")?.loaded).toBe(true);
    connection.refuse = new Error("refused");
    connection.emit("ready");
    await settle();
    expect(subscriptionsOf("config_entries/subscribe")).toHaveLength(2);
    stop();
    vi.advanceTimersByTime(5_000);
    await settle();
    expect(connection.listeners.get("ready")).toEqual([]);
  });
});

describe("a collection of what an entry keeps", () => {
  it("is subscribed once for every card of the connection, its state the data sent", async () => {
    connection.feeds = { "aula_connect/posts/subscribe": () => POSTS };
    const one = posts();
    const two = posts();
    await settle();
    expect(subscriptionsOf("aula_connect/posts/subscribe")).toHaveLength(1);
    expect(one.states.at(-1)?.status).toBe("ready");
    expect(one.states.at(-1)?.data?.map((post) => post.id)).toEqual([9001, 9002, 9003]);
    vi.advanceTimersByTime(0);
    expect(two.states.at(-1)?.status).toBe("ready");
    one.stop();
    two.stop();
    vi.advanceTimersByTime(5_000);
    await settle();
    expect(subscriptionsOf("aula_connect/posts/subscribe")[0]?.unsubscribe).toHaveBeenCalled();
    expect(feedCollection(connection, "entry-a", "posts").state).toBeUndefined();
  });

  it("ends with its entry, keeping its data, and is made again once the entry is loaded anew", async () => {
    connection.feeds = { "aula_connect/posts/subscribe": () => POSTS };
    const { states } = posts();
    await settle();
    const entries = connection.last("config_entries/subscribe");
    const [first] = subscriptionsOf("aula_connect/posts/subscribe");
    entries.callback([changed("entry-a", "unload_in_progress")]);
    first?.callback({ ended: true });
    expect(states.at(-1)).toMatchObject({ status: "ended", data: expect.any(Array) as unknown });
    entries.callback([changed("entry-a", "loaded")]);
    await settle();
    expect(subscriptionsOf("aula_connect/posts/subscribe")).toHaveLength(2);
    expect(states.at(-1)?.status).toBe("ready");
    // What the ended subscription still sends counts no more.
    first?.callback({ ended: true });
    expect(states.at(-1)?.status).toBe("ready");
  });

  it("is made again at once when its entry has loaded anew before it ended", async () => {
    connection.feeds = { "aula_connect/posts/subscribe": () => POSTS };
    posts();
    await settle();
    const entries = connection.last("config_entries/subscribe");
    entries.callback([changed("entry-a", "not_loaded")]);
    entries.callback([changed("entry-a", "loaded")]);
    connection.last("aula_connect/posts/subscribe").callback({ ended: true });
    await settle();
    expect(subscriptionsOf("aula_connect/posts/subscribe")).toHaveLength(2);
  });

  it("waits for an entry not loaded, as Aula Connect refuses it, and tells an error apart", async () => {
    let code = "not_found";
    connection.feeds = {
      "aula_connect/posts/subscribe": () => {
        throw wsError(code, "No");
      },
    };
    const { states } = posts();
    await settle();
    expect(states.at(-1)?.status).toBe("unavailable");
    code = "unknown_command";
    const entries = connection.last("config_entries/subscribe");
    entries.callback([changed("entry-a", "loaded")]);
    await settle();
    // Loaded all along, the entry gives no reason to ask again.
    expect(subscriptionsOf("config_entries/subscribe")).toHaveLength(1);
    entries.callback([changed("entry-a", "not_loaded")]);
    entries.callback([changed("entry-a", "loaded")]);
    await settle();
    expect(states.at(-1)?.status).toBe("unavailable");
    code = "home_assistant_error";
    entries.callback([changed("entry-a", "not_loaded")]);
    entries.callback([changed("entry-a", "loaded")]);
    await settle();
    expect(states.at(-1)).toMatchObject({ status: "error" });
    expect(loadOf(states.at(-1))).toMatchObject({ loading: false, data: undefined });
  });

  it("is made again after a lost connection, and not for the loss itself", async () => {
    connection.feeds = { "aula_connect/posts/subscribe": () => POSTS };
    const { states } = posts();
    await settle();
    connection
      .last("aula_connect/posts/subscribe")
      .unsubscribe.mockRejectedValue(new Error("Subscription not found"));
    connection.refuse = Object.assign(new Error("lost"), { error: { code: 3 } });
    connection.emit("ready");
    await settle();
    expect(states.at(-1)?.status).toBe("ready");
    connection.refuse = undefined;
    connection.emit("ready");
    await settle();
    expect(subscriptionsOf("aula_connect/posts/subscribe")).toHaveLength(2);
  });

  it("shows what it sent last at once when it is made again after it was let go, for 45 minutes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    connection.feeds = { "aula_connect/posts/subscribe": () => POSTS };
    const first = posts();
    await settle();
    // The page hidden: its cards leave it, and the connection is suspended.
    first.stop();
    connection.emit("disconnected");
    expect(feedCollection(connection, "entry-a", "posts").state).toBeUndefined();
    const again = posts();
    expect(feedCollection(connection, "entry-a", "posts").state).toMatchObject({
      status: "ready",
      data: first.states.at(-1)?.data,
    });
    vi.advanceTimersByTime(0);
    expect(again.states.map((state) => state.status)).toEqual(["ready"]);
    again.stop();
    connection.emit("disconnected");
    vi.setSystemTime(Date.now() + KEPT_MS);
    posts();
    expect(feedCollection(connection, "entry-a", "posts").state).toBeUndefined();
  });

  it("changes nothing when it sends again what it sent, as after a lost connection", async () => {
    let sent: unknown = POSTS;
    connection.feeds = { "aula_connect/posts/subscribe": () => sent };
    const { states } = posts();
    await settle();
    connection.emit("ready");
    await settle();
    expect(subscriptionsOf("aula_connect/posts/subscribe")).toHaveLength(2);
    expect(states).toHaveLength(1);
    sent = { posts: POSTS.posts.slice(1) };
    connection.emit("ready");
    await settle();
    expect(states).toHaveLength(2);
    expect(states.at(-1)?.data?.map((post) => post.id)).toEqual([9002, 9003]);
  });

  it("is made again where it was refused with an error, and only then", async () => {
    let down = true;
    connection.feeds = {
      "aula_connect/posts/subscribe": () => {
        if (down) throw wsError("home_assistant_error", "Down");
        return POSTS;
      },
    };
    retryFeed(connection, "entry-a", "posts");
    const { states } = posts();
    await settle();
    down = false;
    retryFeed(connection, "entry-a", "posts");
    await settle();
    expect(states.at(-1)?.status).toBe("ready");
    retryFeed(connection, "entry-a", "posts");
    await settle();
    expect(subscriptionsOf("aula_connect/posts/subscribe")).toHaveLength(1);
  });
});

describe("what a card follows", () => {
  it("follows each kind once, lets go what it no longer asks for, and retries only what it follows", async () => {
    connection.feeds = { "aula_connect/posts/subscribe": () => POSTS };
    const changes = vi.fn();
    const feeds = new Feeds(changes);
    expect(feeds.get(undefined, "entry-a", "posts")).toMatchObject({ loading: true });
    expect(feeds.get(connection, "entry-a", "posts")).toMatchObject({ loading: true });
    await settle();
    expect(changes).toHaveBeenCalled();
    expect(feeds.get(connection, "entry-a", "posts").data).toHaveLength(3);
    feeds.retry("entry-b", "posts");
    feeds.retry("entry-a", "posts");
    feeds.sweep();
    feeds.sweep();
    vi.advanceTimersByTime(5_000);
    await settle();
    expect(connection.last("aula_connect/posts/subscribe").unsubscribe).toHaveBeenCalled();
    const other = new FakeConnection();
    feeds.get(connection, "entry-a", "posts");
    feeds.get(other, "entry-a", "posts");
    feeds.close();
    expect(loadOf({ status: "ended", data: [], error: undefined })).toEqual({
      data: [],
      error: undefined,
      loading: true,
    });
  });
});

describe("what is unread", () => {
  it("is read by kind, each item only with an id, a kind not sent empty", () => {
    const unread = unreadOf({
      unread: {
        posts: [unreadItem("1", { post_id: 1.5, media_ids: [1, "2"] }), { post_id: 4 }],
      },
    });
    expect(unread.posts).toEqual([unreadItem("1")].map((item) => ({ ...item, media_ids: [1] })));
    expect(unread.calendar).toEqual([]);
    expect(unreadOf(null).messages).toEqual([]);
  });

  it("is counted each post, picture and thread once", () => {
    const unread = unreadOf(UNREAD);
    expect(unreadPosts(unread)).toBe(2);
    expect(unseenPictures(unread)).toBe(2);
    expect([...unreadThreads(unread)]).toEqual([601]);
    expect(unreadPosts(undefined)).toBe(0);
    expect(unseenPictures(undefined)).toBe(0);
    expect(unreadThreads(undefined).size).toBe(0);
    const bare = unreadOf({ unread: { posts: [unreadItem("x")], messages: [unreadItem("y")] } });
    expect(unreadPosts(bare)).toBe(0);
    expect(unreadThreads(bare).size).toBe(0);
  });
});
