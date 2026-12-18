import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { fetchThreadPage, threadsPageOf } from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { present, sendingOffContract, wsError } from "../fake-hass.ts";
import { MESSAGE_THREADS, THREAD_MESSAGES, threadOf } from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { settled, tap, texts, type } from "./family-helpers.ts";

const MESSAGES = "aula-connect-messages-card";
const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: [...child.reads, "messages", "unread"],
  allowed: [...EVERY_CHANGE, "read_messages"],
}));
const ENTRY = present(READING[0]).entry_id;

/** The browser's IntersectionObserver, the foot of the list near the screen or not as a test says. */
class Observer {
  static near = false;
  static made: Observer[] = [];
  readonly watched = new Set<Element>();
  readonly seen = new Set<Element>();
  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit | undefined,
  ) {
    Observer.made.push(this);
  }
  observe(target: Element): void {
    this.watched.add(target);
    this.seen.add(target);
    queueMicrotask(() => {
      this.tell(target);
    });
  }
  unobserve(target: Element): void {
    this.watched.delete(target);
  }
  disconnect(): void {
    this.watched.clear();
  }
  tell(target: Element): void {
    if (!this.watched.has(target)) return;
    const entry = { target, isIntersecting: Observer.near } as IntersectionObserverEntry;
    this.callback([entry], this as unknown as IntersectionObserver);
  }
  /** Tells of every foot ever watched as near, as a browser may of one queued before it stopped watching. */
  static late(): void {
    Observer.near = true;
    for (const observer of Observer.made) {
      const entries = [...observer.seen].map(
        (target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry,
      );
      observer.callback(entries, observer as unknown as IntersectionObserver);
    }
  }
  /** Scrolls the foot of the list near the screen, or away from it. */
  static scroll(near: boolean): void {
    Observer.near = near;
    for (const observer of Observer.made)
      for (const target of observer.watched) observer.tell(target);
  }
}

function older(id: number, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return threadOf({
    id,
    subject: `Ældre tråd ${String(id)}`,
    time: `2026-09-${String(30 - (id % 20)).padStart(2, "0")}T08:00:00+02:00`,
    text: "<p>Før</p>",
    child_ids: [1001],
    started_by: "Karen Lund",
    participants: ["Karen Lund"],
    ...fields,
  });
}

type Pages = ((page: number) => unknown)[];

function commands(
  more: unknown,
  pages: Pages = [],
): Record<string, (message: Record<string, unknown>) => unknown> {
  return {
    "aula_connect/thread/subscribe": () => ({ ...MESSAGE_THREADS, more }),
    "aula_connect/thread/list": (message) => {
      const page = Number(message.page);
      const answer = pages[page - 1];
      return answer ? answer(page) : new Promise(() => undefined);
    },
    "aula_connect/thread/get": () => THREAD_MESSAGES,
    "aula_connect/thread/mark_read": () => ({ changed: true }),
    "aula_connect/thread/mark_unread": () => ({ changed: true }),
    "aula_connect/thread/reply": () => ({ read: true }),
  };
}

function asked(calls: readonly (readonly unknown[])[]): unknown[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === "aula_connect/thread/list")
    .map((message) => [message.entry_id, message.page]);
}

function sent(calls: readonly (readonly unknown[])[], kind: string): Record<string, unknown>[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

/** A page held back until the test lets it come. */
function held(answer: unknown): {
  readonly page: () => Promise<unknown>;
  readonly come: () => void;
} {
  let come: () => void = () => undefined;
  const coming = new Promise((resolve) => {
    come = () => {
      resolve(answer);
    };
  });
  return {
    page: () => coming,
    come: () => {
      come();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.stubGlobal("IntersectionObserver", Observer);
  Observer.near = false;
  Observer.made = [];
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

describe("reading on in the messages", () => {
  it("reads the next page as the list's foot nears, one page at a time, saying so while it comes", async () => {
    const first = held({
      threads: [older(604, { read: false }), { ...MESSAGE_THREADS.threads[1], read: false }],
      more: true,
    });
    const second = held({ threads: [older(604), older(605)], more: false });
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(true, [first.page, second.page]),
    });
    expect(asked(hass.callWS.mock.calls)).toEqual([]);
    expect(all(card, ".read-on")).toHaveLength(1);
    expect(present(Observer.made[0]).options?.rootMargin).toBe("0px 0px 100% 0px");
    Observer.scroll(true);
    await settled(card);
    Observer.scroll(true);
    await settled(card);
    expect(asked(hass.callWS.mock.calls)).toEqual([[ENTRY, 1]]);
    expect(texts(card, ".read-on-status")).toEqual(["Henter flere tråde…"]);
    expect(all(card, ".read-on-status .pulse")).toHaveLength(1);
    first.come();
    await settled(card);
    expect(asked(hass.callWS.mock.calls)).toEqual([
      [ENTRY, 1],
      [ENTRY, 2],
    ]);
    second.come();
    await settled(card);
    expect(texts(card, ".news-title")).toEqual([
      "Tur til skoven fredag Ulæst",
      "Forældremøde 3.B",
      "Samtale Følsom",
      "Ældre tråd 604 Ulæst",
      "Ældre tråd 605",
    ]);
    expect(texts(card, ".read-on-end")).toEqual(["Ikke flere tråde"]);
    Observer.scroll(true);
    await settled(card);
    expect(asked(hass.callWS.mock.calls)).toHaveLength(2);
  });

  it("asks for nothing more where the newest page says there is none, saying so under a list", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(false),
    });
    Observer.scroll(true);
    await settled(card);
    expect(texts(card, ".read-on-end")).toEqual(["Ikke flere tråde"]);
    expect(asked(hass.callWS.mock.calls)).toEqual([]);
    unmountAll();
    sendingOffContract();
    const { card: unsaid } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(undefined),
    });
    expect(all(unsaid, ".read-on, .read-on-end, .read-on-status")).toEqual([]);
    unmountAll();
    const { card: none } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: { "aula_connect/thread/subscribe": () => ({ threads: [], more: false }) },
    });
    expect(texts(none, ".empty")).toEqual(["Ingen beskeder"]);
    expect(all(none, ".read-on-end")).toEqual([]);
  });

  it("says why the next page could not be read, and reads it again only on a tap", async () => {
    let fails = true;
    const page = (): unknown => {
      if (fails) throw wsError("home_assistant_error", "Aula could not be read");
      return { threads: [older(604)], more: false };
    };
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      language: "en",
      commands: commands(true, [page]),
    });
    Observer.scroll(true);
    await settled(card);
    expect(texts(card, ".read-on-failed .alert")).toEqual(["Could not load more threads"]);
    expect(all(card, ".read-on")).toEqual([]);
    Observer.scroll(false);
    Observer.scroll(true);
    await vi.advanceTimersByTimeAsync(60_000);
    await settled(card);
    expect(asked(hass.callWS.mock.calls)).toEqual([[ENTRY, 1]]);
    fails = false;
    await tap(card, ".read-on-failed button", "Try again");
    await settled(card);
    expect(asked(hass.callWS.mock.calls)).toEqual([
      [ENTRY, 1],
      [ENTRY, 1],
    ]);
    expect(texts(card, ".read-on-end")).toEqual(["No more threads"]);
    expect(texts(card, ".news-title").at(-1)).toBe("Ældre tråd 604");
  });

  it("reads one page at a time, and none for a list no longer shown, where the browser tells of the foot late", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(true),
    });
    Observer.scroll(true);
    await settled(card);
    Observer.late();
    await settled(card);
    expect(asked(hass.callWS.mock.calls)).toEqual([[ENTRY, 1]]);
    card.remove();
    Observer.late();
    await settled(card);
    expect(asked(hass.callWS.mock.calls)).toEqual([[ENTRY, 1]]);
  });

  it("keeps nothing of a page that comes, or fails, once the list is no longer shown", async () => {
    const coming = held({ threads: [older(604)], more: false });
    let refuse: (error: unknown) => void = () => undefined;
    const failing = (): Promise<unknown> =>
      new Promise((_, reject) => {
        refuse = reject;
      });
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(true, [coming.page]),
    });
    Observer.scroll(true);
    await settled(card);
    card.remove();
    Observer.scroll(false);
    coming.come();
    document.body.append(card);
    await settled(card);
    expect(texts(card, ".news-title")).not.toContain("Ældre tråd 604");
    expect(all(card, ".read-on")).toHaveLength(1);
    unmountAll();
    const again = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(true, [failing]),
    });
    Observer.scroll(true);
    await settled(again.card);
    again.card.remove();
    Observer.scroll(false);
    refuse(wsError("home_assistant_error", "Aula could not be read"));
    document.body.append(again.card);
    await settled(again.card);
    expect(all(again.card, ".read-on-failed")).toEqual([]);
    expect(all(again.card, ".read-on")).toHaveLength(1);
    expect(asked(hass.callWS.mock.calls)).toEqual([[ENTRY, 1]]);
  });

  it("says in English that it reads on", async () => {
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      language: "en",
      commands: commands(true),
    });
    Observer.scroll(true);
    await settled(card);
    expect(texts(card, ".read-on-status")).toEqual(["Loading more threads…"]);
  });

  it("starts again from the newest page when the messages are shown anew, or their login is loaded anew", async () => {
    const page = (): unknown => ({ threads: [older(604)], more: true });
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(true, [page, () => new Promise(() => undefined)]),
    });
    Observer.scroll(true);
    await settled(card);
    expect(texts(card, ".news-title")).toContain("Ældre tråd 604");
    card.remove();
    Observer.scroll(false);
    document.body.append(card);
    await settled(card);
    expect(texts(card, ".news-title")).not.toContain("Ældre tråd 604");
    Observer.scroll(true);
    await settled(card);
    expect(texts(card, ".news-title")).toContain("Ældre tråd 604");
    Observer.scroll(false);
    hass.connection.reloaded(ENTRY);
    await settled(card);
    expect(texts(card, ".news-title")).not.toContain("Ældre tråd 604");
    Observer.scroll(true);
    await settled(card);
    expect(texts(card, ".news-title")).toContain("Ældre tråd 604");
    const started = [
      [ENTRY, 1],
      [ENTRY, 2],
    ];
    expect(asked(hass.callWS.mock.calls)).toEqual([...started, ...started, ...started]);
  });

  it("opens an older thread's window as any other's, and shows it read once marked read there", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(true, [
        () => ({
          threads: [older(604, { read: false }), older(605, { read: false })],
          more: false,
        }),
      ]),
    });
    Observer.scroll(true);
    await settled(card);
    expect(all(card, '[data-detail="thread|604"].is-unread')).toHaveLength(1);
    await tap(card, '[data-detail="thread|604"]');
    await settled(card);
    expect(sent(hass.callWS.mock.calls, "thread/get")).toEqual([
      { type: "aula_connect/thread/get", entry_id: ENTRY, thread_id: 604, page: 1 },
    ]);
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await settled(card);
    expect(all(card, '[data-detail="thread|604"].is-unread')).toEqual([]);
    expect(all(card, '[data-detail="thread|605"].is-unread')).toHaveLength(1);
  });

  it("tells Aula Connect the page an older thread was read on with all its window asks, and none for one among the newest", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(true, [
        () => ({
          threads: [older(604, { read: false }), older(605), MESSAGE_THREADS.threads[1]],
          more: true,
        }),
        () => ({ threads: [older(606)], more: false }),
      ]),
    });
    Observer.scroll(true);
    await settled(card);
    await tap(card, '[data-detail="thread|604"]');
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await settled(card);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="thread|605"]');
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som ulæst");
    await settled(card);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="thread|606"]');
    await settled(card);
    await type(card, "dialog textarea", "Tak");
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="thread|602"]');
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som ulæst");
    await settled(card);
    const asks = ["thread/get", "thread/mark_read", "thread/mark_unread", "thread/reply"].flatMap(
      (kind) =>
        sent(hass.callWS.mock.calls, kind).map((message) => [
          message.type,
          message.thread_id,
          message.page,
        ]),
    );
    expect(asks).toEqual([
      ["aula_connect/thread/get", 604, 1],
      ["aula_connect/thread/get", 605, 1],
      ["aula_connect/thread/get", 606, 2],
      ["aula_connect/thread/get", 606, 2],
      ["aula_connect/thread/get", 602, undefined],
      ["aula_connect/thread/mark_read", 604, 1],
      ["aula_connect/thread/mark_unread", 605, 1],
      ["aula_connect/thread/mark_unread", 602, undefined],
      ["aula_connect/thread/reply", 606, 2],
    ]);
    expect(sent(hass.callWS.mock.calls, "thread/get").at(-1)).not.toHaveProperty("page");
  });

  it("takes a page's threads and whether more follow only with their types", async () => {
    sendingOffContract();
    expect(
      threadsPageOf({ threads: [{ id: 1, time: "2026-10-29T08:00:00+01:00" }], more: "yes" }),
    ).toEqual({
      threads: [expect.objectContaining({ id: 1 })],
      more: undefined,
    });
    await expect(
      fetchThreadPage(
        (message) => Promise.resolve({ threads: [], more: message.page === 2 }),
        "entry-a",
        2,
      ),
    ).resolves.toEqual({ threads: [], more: true });
  });
});
