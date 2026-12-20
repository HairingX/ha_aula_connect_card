import { ERR_CONNECTION_LOST } from "home-assistant-js-websocket";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiMismatch } from "../../src/core/api.ts";
import { knownChildren, forget } from "../../src/core/memory.ts";
import {
  LINGER_MS,
  RETRY_DELAYS_MS,
  RETRY_SLOW_MS,
  RETRY_WINDOW_MS,
  STARTING_MS,
  extraKey,
  plansKey,
  rangeFor,
  storeFor,
  daysKey,
  type AulaStore,
} from "../../src/core/store.ts";
import type { Child, Unsubscribe, WeekData } from "../../src/core/types.ts";
import {
  FakeConnection,
  fakeHass,
  infoAnswer,
  present,
  settle,
  wsError,
  type FakeHass,
  type FakeSubscription,
  wireChild,
} from "../fake-hass.ts";
import { childDay } from "../fixtures/days.ts";
import { CHILDREN, plusDays, weekData } from "../fixtures/week.ts";

// Thursday of week 44, 2026.
const NOW = "2026-10-29T10:05:00+01:00";
const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);
const IDA_KEY = "entry-a/1001";
// The longest wait between two listings: the window ends at the first listing after it.
const RETRY_MAX_MS = Math.max(...RETRY_DELAYS_MS);

interface Setup {
  connection: FakeConnection;
  hass: FakeHass;
  store: AulaStore;
  /**
   * What `aula_connect/child/subscribe` sends: the children, sent at once to a subscription that
   * holds, as Aula Connect sends them anew, or an error to refuse the next subscription with.
   */
  answer: (reply: Child[] | Error) => void;
  /** Holds the next `aula_connect/info` until the returned functions answer or refuse it. */
  holdInfo: () => { answer: (value: unknown) => void; refuse: (error: unknown) => void };
}

function setup(children: Child[] = CHILDREN): Setup {
  const connection = new FakeConnection();
  let reply: Child[] | Error = children;
  const held: Promise<unknown>[] = [];
  const hass = fakeHass({
    connection,
    children,
    info: () => {
      const once = held.shift();
      if (once) return once;
      // Aula Connect not loaded yet answers no command of its own, its first `aula_connect/info`.
      if (reply instanceof Error && (reply as { code?: unknown }).code === "unknown_command")
        throw reply;
      return infoAnswer();
    },
  });
  connection.children = () => {
    if (reply instanceof Error) throw reply;
    return { children: reply.map(wireChild) };
  };
  return {
    connection,
    hass,
    store: storeFor(hass),
    answer: (next) => {
      reply = next;
      if (!(next instanceof Error)) connection.listChildren(next);
    },
    holdInfo: () => {
      const hold: { answer: (value: unknown) => void; refuse: (error: unknown) => void } = {
        answer: () => undefined,
        refuse: () => undefined,
      };
      held.push(
        new Promise((resolve, reject) => {
          hold.answer = resolve;
          hold.refuse = reject;
        }),
      );
      return hold;
    },
  };
}

function data(fields: Partial<WeekData> = {}): WeekData {
  return { ...weekData("2026-10-26"), ...fields };
}

// How many times the store subscribed to the children.
function listings(connection: FakeConnection): number {
  return connection.childFollowers.length;
}

function subscribedIds(connection: FakeConnection): unknown[] {
  return connection.active.map((item) => item.message.child_id);
}

/**
 * Holds every subscription but the children's until `held` is given the function that refuses it;
 * the children are listed as before.
 */
function holdSubscriptions(
  connection: FakeConnection,
  held: (refuse: (error: Error) => void) => void,
): void {
  const listed = connection.subscribeMessage.bind(connection);
  connection.subscribeMessage = vi.fn(
    (
      callback: (message: unknown) => void,
      message: Record<string, unknown>,
      options?: { resubscribe?: boolean },
    ) =>
      message.type === "aula_connect/child/subscribe"
        ? listed(callback, message, options)
        : new Promise<Unsubscribe>((_resolve, reject) => {
            held(reject);
          }),
  );
}

// The store's own listeners: the collection of the entries it follows listens for the connection
// being ready and lost too, while it is followed.
function listeners(connection: FakeConnection): number {
  const all = [...connection.listeners.values()].reduce((sum, list) => sum + list.length, 0);
  const followed = connection.entryFollowers.some(
    (item) => item.unsubscribe.mock.calls.length === 0,
  );
  return all - (followed ? 2 : 0);
}

// The collection of the entries is let go of a few seconds after the store lets go of it.
async function letGo(): Promise<void> {
  await vi.advanceTimersByTimeAsync(5_000);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date(NOW));
});

afterEach(() => {
  forget();
  vi.useRealTimers();
});

describe("the range", () => {
  it("is the Monday of today's week and the 14 days from it", () => {
    expect(rangeFor("2026-10-29")).toEqual({ start: "2026-10-26", end: "2026-11-09" });
    expect(rangeFor("2026-11-01")).toEqual({ start: "2026-10-26", end: "2026-11-09" });
    expect(rangeFor("2026-11-02")).toEqual({ start: "2026-11-02", end: "2026-11-16" });
  });
});

describe("watching", () => {
  it("lists the children once and subscribes once per child for every card and preview", async () => {
    const { connection, store } = setup();
    const onChange = vi.fn();
    store.watch({ children: [], onChange });
    store.watch({ children: [1001], onChange });
    store.watch({ children: [1002, 1001], onChange });
    store.watch({ children: [], onChange });
    await settle();
    expect(listings(connection)).toBe(1);
    expect(subscribedIds(connection)).toEqual([1001, 1002]);
    expect(connection.active[0]?.message).toEqual({
      type: "aula_connect/week/subscribe",
      entry_id: "entry-a",
      child_id: 1001,
      start: "2026-10-26",
      end: "2026-11-09",
    });
    expect(knownChildren()).toEqual(CHILDREN);
  });

  it("subscribes a child listed by two entries once, from the first", async () => {
    const twice = { ...IDA, entry_id: "entry-b" };
    const { connection, store } = setup([IDA, twice]);
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    expect(connection.active.map((item) => item.message.entry_id)).toEqual(["entry-a"]);
  });

  it("subscribes only the children the cards want", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1002], onChange: vi.fn() });
    await settle();
    expect(subscribedIds(connection)).toEqual([1002]);
  });

  it("gives a watcher the data the store already has at once", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    const week = data();
    connection.subscriptions[0]?.callback(week);
    release();
    store.watch({ children: [1001], onChange: vi.fn() });
    expect(store.snapshot.data.get(IDA_KEY)).toMatchObject({ data: week, stale: false });
    expect(connection.subscriptions).toHaveLength(1);
  });

  it("keeps a week whose lessons could not be read as not read", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    connection.subscriptions[0]?.callback(data({ lessons: null }));
    expect(store.snapshot.data.get(IDA_KEY)?.data?.lessons).toBeNull();
  });

  it("tells each watcher of changes once per microtask, with a new snapshot", async () => {
    const { connection, store } = setup();
    const onChange = vi.fn();
    store.watch({ children: [], onChange });
    await settle();
    onChange.mockClear();
    const before = store.snapshot;
    expect(store.snapshot).toBe(before);
    connection.subscriptions[0]?.callback(data());
    connection.subscriptions[1]?.callback(data());
    expect(onChange).not.toHaveBeenCalled();
    await settle();
    expect(onChange).toHaveBeenCalledOnce();
    expect(store.snapshot).not.toBe(before);
  });

  it("keeps a subscription when a card is made again in the same task", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    release();
    store.watch({ children: [1001], onChange: vi.fn() });
    await vi.advanceTimersByTimeAsync(LINGER_MS * 2);
    expect(connection.subscriptions).toHaveLength(1);
    expect(connection.active).toHaveLength(1);
  });

  it("ends a subscription no card wants after LINGER_MS, and then holds nothing", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [], onChange: vi.fn() });
    await settle();
    release();
    release();
    await vi.advanceTimersByTimeAsync(LINGER_MS - 1);
    expect(connection.active).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(connection.active).toHaveLength(0);
    expect(listeners(connection)).toBe(0);
    await letGo();
    expect(vi.getTimerCount()).toBe(0);
    expect(connection.childFollowers[0]?.unsubscribe).toHaveBeenCalledOnce();
    // Woken again, it lists the children anew: the integration may have been reloaded meanwhile.
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    expect(listings(connection)).toBe(2);
    expect(connection.active).toHaveLength(2);
  });

  it("follows a card that shows other children", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    store.watch({ children: [1002], onChange: vi.fn() });
    release();
    expect(subscribedIds(connection)).toEqual([1001, 1002]);
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    expect(subscribedIds(connection)).toEqual([1002]);
  });

  it("subscribes for the new range at Monday 00:00, keeping the old data stale", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    const old = data();
    connection.subscriptions[0]?.callback(old);
    vi.setSystemTime(new Date("2026-11-02T00:00:00.050+01:00"));
    store.touch(new Date());
    await settle();
    expect(connection.subscriptions[0]?.unsubscribe).toHaveBeenCalledOnce();
    expect(connection.active.map((item) => item.message.start)).toEqual(["2026-11-02"]);
    expect(store.snapshot.range).toEqual({ start: "2026-11-02", end: "2026-11-16" });
    expect(store.snapshot.data.get(IDA_KEY)).toMatchObject({ data: old, stale: true });
    // The old subscription's events count no more.
    connection.subscriptions[0]?.callback(data({ lessons: [] }));
    expect(store.snapshot.data.get(IDA_KEY)?.data).toEqual(old);
    const fresh = weekData("2026-11-02");
    connection.subscriptions[1]?.callback(fresh);
    expect(store.snapshot.data.get(IDA_KEY)).toMatchObject({ data: fresh, stale: false });
  });

  it("ends an unwanted subscription of an old range at once", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    release();
    vi.setSystemTime(new Date("2026-11-02T08:00:00+01:00"));
    store.touch(new Date());
    await settle();
    expect(connection.active).toHaveLength(0);
    await letGo();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps days in the time zone Aula Connect counts them in, whatever the user's", async () => {
    // Monday 2 November 03:00 in Copenhagen is still Sunday evening in New York.
    vi.setSystemTime(new Date("2026-11-02T03:00:00+01:00"));
    const { connection, hass, store } = setup();
    hass.config.time_zone = "America/New_York";
    store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    expect(connection.active[0]?.message.start).toBe("2026-11-02");
    expect(store.snapshot.timeZone).toBe("Europe/Copenhagen");
  });

  it("takes the time zone info tells, and moves its range by it", async () => {
    vi.setSystemTime(new Date("2026-11-02T03:00:00+01:00"));
    const { connection, store, holdInfo } = setup();
    const hold = holdInfo();
    store.watch({ children: [1001], onChange: vi.fn() });
    hold.answer({ ...infoAnswer(), time_zone: "America/New_York" });
    await settle();
    expect(store.snapshot.timeZone).toBe("America/New_York");
    expect(connection.active.map((item) => item.message.start)).toEqual(["2026-10-26"]);
  });
});

describe("days beyond the range", () => {
  const LAST_WEEK = { start: "2026-10-19", end: "2026-10-26" };
  const LAST_KEY = extraKey(IDA_KEY, LAST_WEEK);

  it("are subscribed once per child for every card that shows them, beside the range", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], extra: LAST_WEEK, onChange: vi.fn() });
    store.watch({ children: [1001], extra: LAST_WEEK, onChange: vi.fn() });
    await settle();
    expect(connection.active.map((item) => item.message.start)).toEqual([
      "2026-10-26",
      "2026-10-19",
    ]);
    const week = weekData("2026-10-19");
    connection.subscriptions[1]?.callback(week);
    expect(store.snapshot.data.get(LAST_KEY)).toMatchObject({ data: week, stale: false });
    expect(store.snapshot.data.get(IDA_KEY)).toBeUndefined();
  });

  it("linger after the card has moved on, so that going back finds them, then end", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], extra: LAST_WEEK, onChange: vi.fn() });
    await settle();
    store.watch({ children: [1001], onChange: vi.fn() });
    release();
    await vi.advanceTimersByTimeAsync(LINGER_MS - 1);
    expect(connection.active).toHaveLength(2);
    store.watch({ children: [1001], extra: LAST_WEEK, onChange: vi.fn() });
    await vi.advanceTimersByTimeAsync(LINGER_MS * 2);
    expect(connection.subscriptions).toHaveLength(2);
  });

  it("are kept when the range moves on at Monday 00:00", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], extra: LAST_WEEK, onChange: vi.fn() });
    await settle();
    vi.setSystemTime(new Date("2026-11-02T00:00:00.050+01:00"));
    store.touch(new Date());
    await settle();
    expect(connection.active.map((item) => item.message.start)).toEqual([
      "2026-10-19",
      "2026-11-02",
    ]);
  });

  it("are dropped with their child when it is no longer listed", async () => {
    const { connection, answer, store } = setup();
    store.watch({ children: [], extra: LAST_WEEK, onChange: vi.fn() });
    await settle();
    const last = connection.active.find((item) => item.message.start === "2026-10-19");
    last?.callback(weekData("2026-10-19"));
    expect(store.snapshot.data.get(LAST_KEY)).toBeDefined();
    connection.subscriptions[0]?.callback({ ended: true });
    answer([OSKAR]);
    connection.reloaded("entry-a");
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS + RETRY_MAX_MS);
    expect(store.snapshot.data.has(LAST_KEY)).toBe(false);
  });
});

describe("the connection", () => {
  it("lists again and subscribes anew after a reconnect, never unsubscribing the lost", async () => {
    const { connection, store } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    const week = data();
    connection.subscriptions[0]?.callback(week);
    connection.emit("disconnected");
    expect(store.snapshot.data.get(IDA_KEY)).toMatchObject({ data: week, stale: true });
    // A tick while the connection is down subscribes nothing.
    store.touch(new Date());
    expect(connection.subscriptions).toHaveLength(2);
    connection.subscriptions[0]?.callback(data({ lessons: [] }));
    expect(store.snapshot.data.get(IDA_KEY)?.data).toEqual(week);
    connection.emit("ready");
    await settle();
    expect(listings(connection)).toBe(2);
    expect(connection.childFollowers[0]?.unsubscribe).not.toHaveBeenCalled();
    expect(connection.subscriptions).toHaveLength(4);
    expect(connection.subscriptions.every((item) => item.unsubscribe.mock.calls.length === 0)).toBe(
      true,
    );
  });

  it("lists the children again at once when subscriptions end, once for all that end together", async () => {
    const { connection, store } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    connection.subscriptions[0]?.callback(data());
    connection.subscriptions[0]?.callback({ ended: true });
    connection.subscriptions[1]?.callback({ ended: true });
    connection.subscriptions[1]?.callback({ ended: true });
    expect(store.snapshot.children.refreshing).toBe(true);
    expect(store.snapshot.data.get(IDA_KEY)?.stale).toBe(true);
    await settle();
    // The subscription to the children holds: its last list is taken again.
    expect(listings(connection)).toBe(1);
    expect(subscribedIds(connection)).toEqual([1001, 1002]);
    expect(store.snapshot.children.refreshing).toBe(false);
  });

  it("drops at once a child its loaded entry no longer lists, as when its device is disabled", async () => {
    const { connection, store, answer } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    connection.subscriptions[0]?.callback(data());
    answer([OSKAR]);
    connection.subscriptions[0]?.callback({ ended: true });
    await settle();
    expect(store.snapshot.children).toEqual({ list: [OSKAR], error: undefined, refreshing: false });
    expect(store.snapshot.data.has(IDA_KEY)).toBe(false);
    expect(subscribedIds(connection)).toEqual([1002]);
    answer(CHILDREN);
    connection.reloaded("entry-a");
    await settle();
    expect(subscribedIds(connection)).toEqual([1002, 1001]);
  });

  it("keeps the children of an entry being reloaded until it is loaded anew", async () => {
    const { connection, store, answer } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    connection.entryChanged("entry-a", "not_loaded");
    answer([]);
    connection.subscriptions[0]?.callback({ ended: true });
    connection.subscriptions[1]?.callback({ ended: true });
    await settle();
    expect(store.snapshot.children).toMatchObject({ list: CHILDREN, refreshing: true });
    connection.entryChanged("entry-a", "loaded");
    answer(CHILDREN);
    await settle();
    expect(listings(connection)).toBe(1);
    expect(subscribedIds(connection)).toEqual([1001, 1002]);
    expect(store.snapshot.children.refreshing).toBe(false);
  });

  it("lists again when a subscription ends where Home Assistant has not told the entries", async () => {
    const { connection, store } = setup();
    connection.entries = undefined;
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    connection.subscriptions[0]?.callback({ ended: true });
    await settle();
    expect(subscribedIds(connection)).toEqual([1002, 1001]);
  });

  it("lists nothing when a lingering subscription ends after its card has gone", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [], onChange: vi.fn() });
    await settle();
    release();
    connection.subscriptions[0]?.callback({ ended: true });
    await settle();
    expect(listeners(connection)).toBe(2);
    connection.subscriptions[1]?.callback({ ended: true });
    await settle();
    expect(listings(connection)).toBe(1);
    expect(connection.subscriptions).toHaveLength(2);
    expect(listeners(connection)).toBe(0);
  });

  it("takes the entries first told as what was listed, where it listed before them", async () => {
    const connection = new FakeConnection();
    connection.entries = [{ entry_id: "entry-a" }];
    const hass = fakeHass({ connection, children: CHILDREN });
    const store = storeFor(hass);
    const onChange = vi.fn();
    store.watch({ children: [], onChange });
    await settle();
    onChange.mockClear();
    await settle();
    expect(onChange).not.toHaveBeenCalled();
    // Listed again, the subscription's last list is taken again.
    connection.reloaded("entry-a");
    await settle();
    expect(onChange).toHaveBeenCalled();
  });

  it("listens once when a card comes back after its child's lingering subscription ended", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    release();
    connection.subscriptions[0]?.callback({ ended: true });
    store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    expect(listeners(connection)).toBe(2);
  });

  it("lets go of a lost connection when only lingering subscriptions held it", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    release();
    connection.emit("disconnected");
    await settle();
    expect(listeners(connection)).toBe(0);
    await letGo();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("is online again when watched anew after the connection came back while it was let go", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    release();
    connection.emit("disconnected");
    await settle();
    expect(store.snapshot.online).toBe(false);
    connection.emit("ready");
    store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    expect(store.snapshot.online).toBe(true);
  });

  it("shows a refused subscription as the child's error, keeping its last data", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    const week = data();
    connection.subscriptions[0]?.callback(week);
    connection.refuse = wsError("not_found", "Child not found");
    vi.setSystemTime(new Date("2026-11-02T08:00:00+01:00"));
    store.touch(new Date());
    await settle();
    expect(store.snapshot.data.get(IDA_KEY)).toMatchObject({
      data: week,
      error: connection.refuse,
      stale: true,
    });
    // It is tried again only after the children are listed again.
    store.touch(new Date());
    expect(store.snapshot.data.get(IDA_KEY)?.error).toBe(connection.refuse);
  });

  it("keeps listing while a card wants a child whose subscription was refused", async () => {
    const { connection, store } = setup();
    connection.refuse = wsError("not_found", "Child not found");
    const subscribe = vi.spyOn(connection, "subscribeMessage");
    store.watch({ children: [1001], onChange: vi.fn() });
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS + RETRY_SLOW_MS);
    const tries = subscribe.mock.calls.length;
    await vi.advanceTimersByTimeAsync(RETRY_SLOW_MS);
    expect(subscribe).toHaveBeenCalledTimes(tries + 1);
  });

  it("ignores a refusal that comes after the subscription was given up", async () => {
    const { connection, store } = setup();
    let refuse: (error: Error) => void = () => undefined;
    holdSubscriptions(connection, (reject) => {
      refuse = reject;
    });
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    release();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    refuse(new Error("late"));
    await settle();
    expect(store.snapshot.data.get(IDA_KEY)).toBeUndefined();
  });

  it("swallows an unsubscribe that fails", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    present(connection.subscriptions[0]).unsubscribe.mockRejectedValue(new Error("gone"));
    release();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    await settle();
    expect(connection.subscriptions[0]?.unsubscribe).toHaveBeenCalledOnce();
  });
});

describe("listing the children again", () => {
  it("shows a failing first listing at once, and keeps trying", async () => {
    const { connection, store, answer } = setup();
    const error = wsError("unknown_error", "Timeout");
    answer(error);
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    expect(store.snapshot.children).toEqual({ list: undefined, error, refreshing: false });
    answer(CHILDREN);
    await vi.advanceTimersByTimeAsync(present(RETRY_DELAYS_MS[0]));
    expect(store.snapshot.children).toEqual({
      list: CHILDREN,
      error: undefined,
      refreshing: false,
    });
    expect(subscribedIds(connection)).toEqual([1001, 1002]);
  });

  it("says the integration is not loaded only once Home Assistant has had time to start", async () => {
    const { store, answer } = setup();
    const error = wsError("unknown_command", "Unknown command.");
    answer(error);
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    expect(store.snapshot.children).toEqual({
      list: undefined,
      error: undefined,
      refreshing: false,
    });
    await vi.advanceTimersByTimeAsync(STARTING_MS);
    expect(store.snapshot.children.error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    expect(store.snapshot.children).toEqual({ list: undefined, error, refreshing: false });
  });

  it("says it is refreshing, not that there are no children, while an empty list is retried", async () => {
    const { store, answer } = setup();
    answer([]);
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    expect(store.snapshot.children).toEqual({ list: [], error: undefined, refreshing: true });
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS + RETRY_MAX_MS);
    expect(store.snapshot.children).toEqual({ list: [], error: undefined, refreshing: false });
  });

  it("recovers after a Home Assistant restart: unknown command, then no children, then the children", async () => {
    const { connection, store, answer } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    const week = data();
    connection.subscriptions[0]?.callback(week);
    connection.emit("disconnected");
    answer(wsError("unknown_command", "Unknown command."));
    connection.entries = ["entry-a", "entry-b"].map((id) => ({
      entry_id: id,
      state: "setup_in_progress",
    }));
    connection.emit("ready");
    await settle();
    expect(store.snapshot.children).toEqual({ list: CHILDREN, error: undefined, refreshing: true });
    answer([]);
    await vi.advanceTimersByTimeAsync(present(RETRY_DELAYS_MS[0]));
    expect(store.snapshot.children).toEqual({ list: CHILDREN, error: undefined, refreshing: true });
    expect(connection.subscriptions).toHaveLength(2);
    expect(store.snapshot.data.get(IDA_KEY)).toMatchObject({ data: week, stale: true });
    answer(CHILDREN);
    await vi.advanceTimersByTimeAsync(present(RETRY_DELAYS_MS[1]));
    expect(store.snapshot.children).toEqual({
      list: CHILDREN,
      error: undefined,
      refreshing: false,
    });
    // The subscriptions the restart dropped are not ended; new ones are made.
    expect(connection.subscriptions.slice(2).map((item) => item.message.child_id)).toEqual([
      1001, 1002,
    ]);
  });

  it("keeps a child through an entry reload whose listing lacks it", async () => {
    const { connection, store, answer } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    const week = data();
    connection.entryChanged("entry-a", "not_loaded");
    answer([]);
    connection.subscriptions[0]?.callback(week);
    connection.subscriptions[0]?.callback({ ended: true });
    connection.subscriptions[1]?.callback({ ended: true });
    await settle();
    expect(store.snapshot.children.list).toEqual(CHILDREN);
    expect(store.snapshot.data.get(IDA_KEY)).toMatchObject({ data: week, stale: true });
    answer([OSKAR]);
    await vi.advanceTimersByTimeAsync(present(RETRY_DELAYS_MS[0]));
    expect(store.snapshot.children.list).toEqual(CHILDREN);
    expect(subscribedIds(connection)).toEqual([1002]);
    answer(CHILDREN);
    await vi.advanceTimersByTimeAsync(present(RETRY_DELAYS_MS[1]));
    expect(store.snapshot.children.refreshing).toBe(false);
    expect(subscribedIds(connection)).toEqual([1002, 1001]);
  });

  it("drops a child still missing when the window is over, and takes it back when it returns", async () => {
    const { connection, store, answer } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    connection.subscriptions[0]?.callback(data());
    connection.entryChanged("entry-a", "not_loaded");
    answer([OSKAR]);
    connection.subscriptions[0]?.callback({ ended: true });
    await settle();
    expect(store.snapshot.children.list).toEqual(CHILDREN);
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS + RETRY_MAX_MS);
    expect(store.snapshot.children).toEqual({ list: [OSKAR], error: undefined, refreshing: false });
    expect(store.snapshot.data.has(IDA_KEY)).toBe(false);
    answer(CHILDREN);
    await vi.advanceTimersByTimeAsync(RETRY_SLOW_MS);
    expect(store.snapshot.children.list).toEqual(CHILDREN);
    expect(subscribedIds(connection)).toContain(1001);
  });

  it("lists again for a child a card names that was never listed, as an entry still loading", async () => {
    const { connection, store, answer } = setup([IDA]);
    store.watch({ children: [1001, 1002], onChange: vi.fn() });
    await settle();
    expect(store.snapshot.children).toEqual({ list: [IDA], error: undefined, refreshing: true });
    answer(CHILDREN);
    await vi.advanceTimersByTimeAsync(present(RETRY_DELAYS_MS[0]));
    expect(store.snapshot.children.refreshing).toBe(false);
    expect(subscribedIds(connection)).toEqual([1001, 1002]);
  });

  it("keeps listing for a child a card names after the window, every few minutes", async () => {
    const { store } = setup([IDA]);
    const onChange = vi.fn();
    store.watch({ children: [1002], onChange });
    await settle();
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS + RETRY_MAX_MS);
    expect(store.snapshot.children.refreshing).toBe(false);
    onChange.mockClear();
    await vi.advanceTimersByTimeAsync(RETRY_SLOW_MS);
    expect(onChange).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(RETRY_SLOW_MS);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("recovers when the entry loads an hour after a restart", async () => {
    const { connection, store, answer } = setup();
    const onChange = vi.fn();
    store.watch({ children: [], onChange });
    await settle();
    connection.emit("disconnected");
    answer([]);
    connection.emit("ready");
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(store.snapshot.children).toEqual({ list: [], error: undefined, refreshing: false });
    onChange.mockClear();
    await vi.advanceTimersByTimeAsync(RETRY_SLOW_MS);
    expect(onChange).toHaveBeenCalledOnce();
    answer(CHILDREN);
    await settle();
    expect(store.snapshot.children.list).toEqual(CHILDREN);
    // The subscriptions the restart dropped are not ended; new ones are made.
    expect(connection.subscriptions.slice(2).map((item) => item.message.child_id)).toEqual([
      1001, 1002,
    ]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("tries a refused subscription again while a card wants it", async () => {
    const { connection, store } = setup();
    connection.refuse = wsError("not_found", "Not ready", "child_not_found");
    store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    expect(store.snapshot.data.get(IDA_KEY)?.error).toBe(connection.refuse);
    connection.refuse = undefined;
    await vi.advanceTimersByTimeAsync(present(RETRY_DELAYS_MS[0]));
    expect(subscribedIds(connection)).toEqual([1001]);
    connection.active[0]?.callback(data());
    expect(store.snapshot.data.get(IDA_KEY)).toMatchObject({ error: undefined, stale: false });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows the error and drops missing children when a listing still fails after the window", async () => {
    const { connection, store, answer } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    connection.entryChanged("entry-a", "not_loaded");
    answer([OSKAR]);
    connection.subscriptions[0]?.callback({ ended: true });
    await settle();
    // Only a subscription made anew can be refused, as after the connection was lost.
    const error = wsError("unknown_error", "Timeout");
    answer(error);
    connection.emit("disconnected");
    connection.emit("ready");
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS + RETRY_MAX_MS);
    expect(store.snapshot.children).toEqual({ list: [OSKAR], error, refreshing: false });
  });

  it("subscribes to nothing for a listing a newer one replaced while it asked the API", async () => {
    const { connection, store, holdInfo } = setup();
    const first = holdInfo();
    store.watch({ children: [], onChange: vi.fn() });
    connection.emit("disconnected");
    connection.emit("ready");
    await settle();
    first.answer(infoAnswer());
    await settle();
    expect(listings(connection)).toBe(1);
    expect(store.snapshot.children.list).toEqual(CHILDREN);
  });

  it("ignores the failure of a listing a newer one replaced", async () => {
    const { connection, store, holdInfo } = setup();
    const first = holdInfo();
    store.watch({ children: [], onChange: vi.fn() });
    connection.emit("disconnected");
    connection.emit("ready");
    await settle();
    first.refuse(wsError("unknown_error", "Timeout"));
    await settle();
    expect(store.snapshot.children).toEqual({
      list: CHILDREN,
      error: undefined,
      refreshing: false,
    });
  });

  it("keeps a subscription made again after a refusal when the refused one's linger is up", async () => {
    const { connection, store } = setup();
    connection.refuse = wsError("not_found", "Child not found");
    const release = store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    release();
    connection.refuse = undefined;
    connection.emit("ready");
    await settle();
    store.watch({ children: [1001], onChange: vi.fn() });
    await settle();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    connection.emit("ready");
    await settle();
    expect(subscribedIds(connection)).toEqual([1001]);
  });

  it("waits for the connection where it was lost while the API was asked", async () => {
    const { connection, store, holdInfo } = setup();
    const info = holdInfo();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    info.refuse(ERR_CONNECTION_LOST);
    await settle();
    expect(store.snapshot.children.error).toBeUndefined();
    expect(listings(connection)).toBe(0);
    connection.emit("ready");
    await settle();
    expect(store.snapshot.children.list).toEqual(CHILDREN);
  });

  it("swallows an unsubscribe of the children that fails", async () => {
    const { connection, store } = setup();
    const release = store.watch({ children: [], onChange: vi.fn() });
    await settle();
    const [children] = connection.childFollowers;
    present(children).unsubscribe.mockRejectedValue(new Error("gone"));
    release();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    expect(children?.unsubscribe).toHaveBeenCalledOnce();
  });

  it("stops listing and retrying when it is idle", async () => {
    const { connection, store, answer } = setup();
    answer(wsError("unknown_command", "Unknown command."));
    const release = store.watch({ children: [], onChange: vi.fn() });
    await settle();
    release();
    expect(listeners(connection)).toBe(0);
    await letGo();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the API Aula Connect speaks", () => {
  it.each([
    [{ ...infoAnswer(), api: 2 }, "dashboard"],
    [{ ...infoAnswer(), api: 0 }, "integration"],
    [{ ...infoAnswer(), revision: 0 }, "integration"],
    [{ ...infoAnswer(), revision: 1 }, "integration"],
    [{}, "integration"],
  ])("lists nothing where it answers %j, naming the %s to update", async (info, outdated) => {
    const { connection, store, holdInfo } = setup();
    const held = holdInfo();
    store.watch({ children: [], onChange: vi.fn() });
    held.answer(info);
    await settle();
    expect(listings(connection)).toBe(0);
    expect(store.snapshot.children.list).toBeUndefined();
    expect(store.snapshot.children.error).toBeInstanceOf(ApiMismatch);
    expect(store.snapshot.children.error).toMatchObject({ outdated });
  });

  it("keeps the change groups it tells, from before the children are listed", async () => {
    const { store, holdInfo } = setup();
    expect(store.snapshot.changeGroups).toEqual({});
    const held = holdInfo();
    const groups = { "sick/report": ["sick", "read"] };
    store.watch({ children: [], onChange: vi.fn() });
    held.answer({ ...infoAnswer(), change_groups: { ...groups, odd: "sick", none: [1] } });
    await settle();
    expect(store.snapshot.changeGroups).toEqual({ ...groups, none: [] });
    expect(store.snapshot.children.list).toEqual(CHILDREN);
  });

  it("drops what it listed where the API is found another after a reconnect", async () => {
    const { connection, store, holdInfo } = setup();
    store.watch({ children: [], onChange: vi.fn() });
    await settle();
    expect(store.snapshot.children.list).toEqual(CHILDREN);
    const held = holdInfo();
    connection.emit("disconnected");
    connection.emit("ready");
    held.answer({ ...infoAnswer(), api: 2 });
    await settle();
    expect(store.snapshot.children).toMatchObject({ list: undefined, refreshing: false });
    expect(store.snapshot.children.error).toBeInstanceOf(ApiMismatch);
  });
});

describe("the children's days", () => {
  // A child's dates from `start`, each attending or not as `attends` says.
  function daysFrom(start: string, attends: (date: string) => boolean | null, count = 14) {
    return {
      start,
      end: plusDays(start, count),
      days: Array.from({ length: count }, (_, index) => childDay(plusDays(start, index), attends)),
    };
  }

  function dayOn(connection: FakeConnection): FakeSubscription[] {
    return connection.active.filter((item) => item.message.type === "aula_connect/day/subscribe");
  }

  const SCHOOL = (date: string): boolean =>
    !["0", "6"].includes(String(new Date(date).getUTCDay()));

  it("are subscribed only for a card that shows them, once per child, for the range", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn() });
    store.watch({ children: [1001], onChange: vi.fn(), days: true });
    store.watch({ children: [], onChange: vi.fn(), days: true });
    await settle();
    expect(dayOn(connection).map((item) => item.message)).toEqual([
      {
        type: "aula_connect/day/subscribe",
        entry_id: "entry-a",
        child_id: 1001,
        start: "2026-10-26",
        end: "2026-11-09",
      },
      {
        type: "aula_connect/day/subscribe",
        entry_id: "entry-a",
        child_id: 1002,
        start: "2026-10-26",
        end: "2026-11-09",
      },
    ]);
    expect(daysKey(IDA_KEY)).toBe("entry-a/1001#days");
    const sent = daysFrom("2026-10-26", SCHOOL);
    dayOn(connection)[0]?.callback(sent);
    expect(store.snapshot.days.get(daysKey(IDA_KEY))).toMatchObject({
      data: { start: "2026-10-26", end: "2026-11-09" },
      error: undefined,
      stale: false,
    });
    expect(store.snapshot.data.get(IDA_KEY)).toBeUndefined();
  });

  it("are subscribed for the days beyond the range a card shows too", async () => {
    const { connection, store } = setup();
    const extra = { start: "2026-10-19", end: "2026-10-26" };
    store.watch({ children: [1001], onChange: vi.fn(), days: true, extra });
    await settle();
    expect(dayOn(connection).map((item) => item.message.start)).toEqual([
      "2026-10-26",
      "2026-10-19",
    ]);
  });

  it("shows a refused subscription as the child's error, keeping what came, and tries again", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn(), days: true });
    await settle();
    const sent = daysFrom("2026-10-26", SCHOOL);
    dayOn(connection)[0]?.callback(sent);
    dayOn(connection)[0]?.callback({ ended: true });
    connection.refuse = wsError("unknown_command", "Unknown command.");
    connection.reloaded("entry-a");
    await settle();
    expect(store.snapshot.days.get(daysKey(IDA_KEY))).toMatchObject({
      error: connection.refuse,
      stale: true,
    });
    connection.refuse = undefined;
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    dayOn(connection)[0]?.callback(sent);
    expect(store.snapshot.days.get(daysKey(IDA_KEY))?.error).toBeUndefined();
  });

  it("ignores what comes after the subscription was given up", async () => {
    const { connection, store } = setup();
    let refuse: (error: Error) => void = () => undefined;
    const release = store.watch({ children: [1001], onChange: vi.fn(), days: true });
    await settle();
    const subscription = dayOn(connection)[0];
    holdSubscriptions(connection, (reject) => {
      refuse = reject;
    });
    release();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    subscription?.callback(daysFrom("2026-10-26", SCHOOL));
    expect(store.snapshot.days.get(daysKey(IDA_KEY))).toBeUndefined();
    const again = store.watch({ children: [1001], onChange: vi.fn(), days: true });
    await settle();
    again();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    refuse(new Error("late"));
    await settle();
    expect(store.snapshot.days.get(daysKey(IDA_KEY))?.data).toBeUndefined();
  });

  it("are dropped with their child when it is no longer listed", async () => {
    const { connection, store, answer } = setup();
    store.watch({ children: [], onChange: vi.fn(), days: true });
    await settle();
    for (const item of dayOn(connection)) item.callback(daysFrom("2026-10-26", SCHOOL));
    expect(store.snapshot.days.size).toBe(2);
    answer([OSKAR]);
    connection.emit("ready");
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS + RETRY_SLOW_MS);
    expect([...store.snapshot.days.keys()]).toEqual(["entry-a/1002#days"]);
  });

  it("asks_a_further_range_when_none_attends", async () => {
    const { connection, store } = setup();
    store.watch({ children: [], onChange: vi.fn(), days: true });
    await settle();
    const [ida, oskar] = dayOn(connection);
    // Ida attends nothing from today on; Oskar attends today.
    ida?.callback(daysFrom("2026-10-26", (date) => date < "2026-10-29"));
    oskar?.callback(daysFrom("2026-10-26", SCHOOL));
    await settle();
    const further = { start: "2026-11-09", end: "2026-11-30" };
    expect(dayOn(connection).map((item) => [item.message.child_id, item.message.start])).toEqual([
      [1001, "2026-10-26"],
      [1002, "2026-10-26"],
      [1001, "2026-11-09"],
    ]);
    expect(dayOn(connection)[2]?.message.end).toBe(further.end);
    dayOn(connection)[2]?.callback(daysFrom("2026-11-09", SCHOOL, 21));
    expect(store.snapshot.days.get(daysKey(IDA_KEY, further))?.data?.days).toHaveLength(21);
    // A date not known, null, attends no more than one that does not: the days beyond the range
    // and those before today are asked.
    oskar?.callback(daysFrom("2026-10-26", () => null));
    await settle();
    expect(dayOn(connection).map((item) => [item.message.child_id, item.message.start])).toEqual([
      [1001, "2026-10-26"],
      [1002, "2026-10-26"],
      [1001, "2026-11-09"],
      [1002, "2026-11-09"],
      [1002, "2026-10-08"],
    ]);
  });

  it("asks only the end of a break ending beyond the range, and nothing for a weekend", async () => {
    const { connection, store } = setup();
    store.watch({ children: [], onChange: vi.fn(), days: true });
    await settle();
    const [ida, oskar] = dayOn(connection);
    const autumn = { start: "2026-10-29", end: "2026-11-16", weekend: false, name: "Ferie" };
    ida?.callback({
      ...daysFrom("2026-10-26", (date) => date < "2026-10-29"),
      days: daysFrom("2026-10-26", (date) => date < "2026-10-29").days.map((day) =>
        String(day.date) < "2026-10-29" ? day : { ...day, kind: "closed", days_off: autumn },
      ),
    });
    // The range's last weekend is a run ending on the range's end, as a break's end beyond it is.
    const weekend = { start: "2026-11-07", end: "2026-11-09", weekend: true, name: null };
    oskar?.callback({
      ...daysFrom("2026-10-26", SCHOOL),
      days: daysFrom("2026-10-26", SCHOOL).days.map((day) =>
        day.attends === false && String(day.date) >= weekend.start
          ? { ...day, days_off: weekend }
          : day,
      ),
    });
    await settle();
    expect(
      dayOn(connection).map((item) => [
        item.message.child_id,
        item.message.start,
        item.message.end,
      ]),
    ).toEqual([
      [1001, "2026-10-26", "2026-11-09"],
      [1002, "2026-10-26", "2026-11-09"],
      [1001, "2026-11-16", "2026-11-17"],
    ]);
  });

  it("asks the further days where a break's end is not known and nothing after today is attended", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn(), days: true });
    await settle();
    const sent = daysFrom("2026-10-26", (date) => date < "2026-10-29");
    const open = { start: "2026-10-29", end: null, weekend: false, name: null };
    dayOn(connection)[0]?.callback({
      ...sent,
      days: sent.days.map((day) => (day.attends === false ? { ...day, days_off: open } : day)),
    });
    await settle();
    expect(dayOn(connection).map((item) => [item.message.start, item.message.end])).toEqual([
      ["2026-10-26", "2026-11-09"],
      ["2026-11-09", "2026-11-30"],
    ]);
  });

  it("asks a further range where today is the only date of the range attended", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn(), days: true });
    await settle();
    dayOn(connection)[0]?.callback(daysFrom("2026-10-26", (date) => date <= "2026-10-29"));
    await settle();
    expect(dayOn(connection).map((item) => item.message.start)).toEqual([
      "2026-10-26",
      "2026-11-09",
    ]);
  });

  it("reads the days before today once where the range holds no date before today attended", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn(), days: true });
    await settle();
    const before = { start: "2026-10-08", end: "2026-10-29" };
    dayOn(connection)[0]?.callback(
      daysFrom("2026-10-26", (date) => date >= "2026-10-29" && SCHOOL(date)),
    );
    await settle();
    const [, earlier] = dayOn(connection);
    expect([earlier?.message.start, earlier?.message.end]).toEqual([before.start, before.end]);
    earlier?.callback(daysFrom(before.start, SCHOOL, 21));
    await settle();
    expect(earlier?.unsubscribe).toHaveBeenCalledOnce();
    expect(dayOn(connection).map((item) => item.message.start)).toEqual(["2026-10-26"]);
    // A range holding a date before today attended asks nothing before it.
    dayOn(connection)[0]?.callback(daysFrom("2026-10-26", SCHOOL));
    await settle();
    expect(dayOn(connection).map((item) => item.message.start)).toEqual(["2026-10-26"]);
  });

  it("earlier_range_is_subscribed_until_its_first_event_only_for_wrote", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn(), days: true });
    await settle();
    expect(dayOn(connection).map((item) => item.message.start)).toEqual(["2026-10-26"]);
    const release = store.watch({ children: [1001], onChange: vi.fn(), days: true, earlier: true });
    await settle();
    const before = { start: "2026-10-08", end: "2026-10-29" };
    const [, earlier] = dayOn(connection);
    expect([earlier?.message.start, earlier?.message.end]).toEqual([before.start, before.end]);
    earlier?.callback(daysFrom(before.start, SCHOOL, 21));
    await settle();
    expect(earlier?.unsubscribe).toHaveBeenCalledOnce();
    expect(store.snapshot.days.get(daysKey(IDA_KEY, before))).toMatchObject({ stale: false });
    // Once read, it is not asked again while it is wanted, nor marked stale when let go.
    store.touch(new Date());
    await settle();
    release();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    expect(dayOn(connection).map((item) => item.message.start)).toEqual(["2026-10-26"]);
    expect(store.snapshot.days.get(daysKey(IDA_KEY, before))?.stale).toBe(false);
  });
});

describe("the children's coming and going", () => {
  const PLANS = {
    days: [{ date: "2026-10-29", plan: null, locked: null }],
    types: ["send_home"],
    fields: { entry: true, exit: true, spare_time: false },
    custody: true,
    pickup: { parents: [], others: [] },
  };

  function plans(connection: FakeConnection): FakeSubscription[] {
    return connection.active.filter((item) => item.message.type === "aula_connect/plan/subscribe");
  }

  // Refuses the subscriptions of the coming and going with `error`, and no other.
  function refusePlans(connection: FakeConnection, error: Error): void {
    const subscribe = connection.subscribeMessage.bind(connection);
    connection.subscribeMessage = (callback, message, options) =>
      message.type === "aula_connect/plan/subscribe"
        ? Promise.reject(error)
        : subscribe(callback, message, options);
  }

  it("is subscribed only for a card that shows it, once per child, and for days browsed to apart", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn() });
    store.watch({ children: [1001], onChange: vi.fn(), plans: true });
    store.watch({
      children: [1001],
      onChange: vi.fn(),
      plans: true,
      planDays: [{ start: "2026-11-23", end: "2026-11-30" }],
    });
    await settle();
    expect(plans(connection).map((item) => item.message)).toEqual([
      {
        type: "aula_connect/plan/subscribe",
        entry_id: "entry-a",
        child_id: 1001,
        start: "2026-10-26",
        end: "2026-11-09",
      },
      {
        type: "aula_connect/plan/subscribe",
        entry_id: "entry-a",
        child_id: 1001,
        start: "2026-11-23",
        end: "2026-11-30",
      },
    ]);
    expect(plansKey(IDA_KEY)).toBe("entry-a/1001#plans");
    plans(connection)[0]?.callback(PLANS);
    plans(connection)[1]?.callback({ ...PLANS, days: [] });
    expect(store.snapshot.plans.get(plansKey(IDA_KEY))).toMatchObject({
      range: { start: "2026-10-26", end: "2026-11-09" },
      data: { custody: true, types: ["send_home"] },
      error: undefined,
      stale: false,
    });
    expect(
      store.snapshot.plans.get(plansKey(IDA_KEY, { start: "2026-11-23", end: "2026-11-30" }))?.data
        ?.days,
    ).toEqual([]);
    // The week's data is kept apart.
    expect(store.snapshot.data.get(IDA_KEY)).toBeUndefined();
  });

  it("is subscribed anew at Monday 00:00, keeping the old data stale; the days browsed to stay", async () => {
    const { connection, store } = setup();
    store.watch({
      children: [1001],
      onChange: vi.fn(),
      plans: true,
      planDays: [{ start: "2026-11-23", end: "2026-11-30" }],
    });
    await settle();
    plans(connection)[0]?.callback(PLANS);
    vi.setSystemTime(new Date("2026-11-02T00:00:00.050+01:00"));
    store.touch(new Date());
    await settle();
    expect(plans(connection).map((item) => item.message.start)).toEqual([
      "2026-11-23",
      "2026-11-02",
    ]);
    expect(store.snapshot.plans.get(plansKey(IDA_KEY))).toMatchObject({ stale: true });
    plans(connection)[1]?.callback(PLANS);
    expect(store.snapshot.plans.get(plansKey(IDA_KEY))).toMatchObject({
      range: { start: "2026-11-02", end: "2026-11-16" },
      stale: false,
    });
  });

  it("shows a refused subscription as the child's error, keeping what came, and tries again", async () => {
    const { connection, store } = setup();
    store.watch({ children: [1001], onChange: vi.fn(), plans: true });
    await settle();
    plans(connection)[0]?.callback(PLANS);
    plans(connection)[0]?.callback({ ended: true });
    expect(store.snapshot.children.refreshing).toBe(true);
    const refusal = wsError("not_found", "Child not found");
    refusePlans(connection, refusal);
    await settle();
    expect(store.snapshot.plans.get(plansKey(IDA_KEY))).toMatchObject({
      error: refusal,
      stale: true,
    });
    expect(store.snapshot.plans.get(plansKey(IDA_KEY))?.data?.custody).toBe(true);
    connection.subscribeMessage = FakeConnection.prototype.subscribeMessage.bind(connection);
    await vi.advanceTimersByTimeAsync(RETRY_MAX_MS);
    plans(connection).at(-1)?.callback(PLANS);
    expect(store.snapshot.plans.get(plansKey(IDA_KEY))?.error).toBeUndefined();
  });

  it("ignores what comes after the subscription was given up", async () => {
    const { connection, store } = setup();
    let refuse: (error: Error) => void = () => undefined;
    const release = store.watch({ children: [1001], onChange: vi.fn(), plans: true });
    await settle();
    const [subscription] = plans(connection);
    holdSubscriptions(connection, (reject) => {
      refuse = reject;
    });
    release();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    subscription?.callback(PLANS);
    subscription?.callback({ ended: true });
    expect(store.snapshot.plans.get(plansKey(IDA_KEY))).toBeUndefined();
    const again = store.watch({ children: [1001], onChange: vi.fn(), plans: true });
    await settle();
    again();
    await vi.advanceTimersByTimeAsync(LINGER_MS);
    refuse(new Error("late"));
    await settle();
    expect(store.snapshot.plans.get(plansKey(IDA_KEY))).toBeUndefined();
  });

  it("is dropped with its child when it is no longer listed", async () => {
    const { connection, store, answer } = setup();
    store.watch({ children: [], onChange: vi.fn(), plans: true });
    await settle();
    for (const item of plans(connection)) item.callback(PLANS);
    expect(store.snapshot.plans.size).toBe(2);
    answer([OSKAR]);
    connection.emit("ready");
    await vi.advanceTimersByTimeAsync(RETRY_WINDOW_MS + RETRY_SLOW_MS);
    expect([...store.snapshot.plans.keys()]).toEqual(["entry-a/1002#plans"]);
  });
});
