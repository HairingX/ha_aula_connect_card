import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { SETTLE_MS, UNDO_MS } from "../../src/ui/read-marks.ts";
import { lostCommand, present, wsError } from "../fake-hass.ts";
import { MESSAGE_THREADS, POSTS, THREAD_MESSAGES, UNREAD } from "../fixtures/family.ts";
import { listed } from "../fixtures/listed.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { closeRead, find, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { sentOf } from "./outcome-helpers.ts";

const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: [...child.reads, "messages", "news", "unread"],
  allowed: [...EVERY_CHANGE, "read_messages"],
}));
const POST = '[data-detail="post|9001"]';
const THREAD = '[data-detail="thread|601"]';
const POST_SAID = "Opslaget er markeret som læst";

interface Said {
  readonly message?: string;
  readonly duration?: number;
  readonly action?: { readonly text: string; readonly action: () => void };
}

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

let said: Said[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/news");
  said = [];
  const app = document.createElement("home-assistant");
  app.addEventListener("hass-notification", (event) => {
    said.push((event as CustomEvent<Said>).detail);
  });
  document.body.append(app);
});

afterEach(() => {
  unmountAll();
  document.querySelector("home-assistant")?.remove();
  forget();
  window.localStorage.clear();
  vi.useRealTimers();
});

const news = (commands: Commands = {}, children = READING) =>
  mount("aula-connect-news-card", "thu-1000", {
    children,
    commands: {
      "aula_connect/post/subscribe": () => POSTS,
      "aula_connect/post/mark_seen": () => ({ notifications_deleted: 1 }),
      ...commands,
    },
  });

const messages = (commands: Commands = {}, children = READING) =>
  mount("aula-connect-messages-card", "thu-1000", {
    children,
    commands: {
      "aula_connect/thread/subscribe": () => ({ ...MESSAGE_THREADS, more: false }),
      "aula_connect/thread/get": () => THREAD_MESSAGES,
      "aula_connect/thread/mark_read": () => ({ changed: true }),
      "aula_connect/thread/mark_unread": () => ({ changed: true }),
      ...commands,
    },
  });

async function pass(card: Card, ms = UNDO_MS): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await settled(card);
}

const dialogOf = (card: Card) => find(card, "dialog", undefined, HTMLDialogElement);
const unread = (card: Card, row: string): boolean => all(card, `${row}.is-unread`).length > 0;

function touch(target: Element, kind: string, y: number, others = 0): void {
  const event = new Event(kind, { bubbles: true, cancelable: true });
  const at = { clientX: 0, clientY: y };
  Object.assign(event, {
    touches: kind === "touchend" ? [] : [at, ...Array.from({ length: others }, () => at)],
    changedTouches: [at],
  });
  target.dispatchEvent(event);
}

describe("a post or a thread the user closes", () => {
  it.each([
    ["a post", news, POST, "post/mark_seen", { post_id: 9001 }, POST_SAID],
    [
      "a thread",
      messages,
      THREAD,
      "thread/mark_read",
      { thread_id: 601 },
      "Beskeden er markeret som læst",
    ],
  ] as const)(
    "%s is shown read at once, and Aula is told once the time to take it back has passed",
    async (_name, open, row, command, about, words) => {
      const { card, hass } = await open();
      await tap(card, row);
      await pass(card);
      expect(sentOf(hass, command)).toEqual([]);
      expect(all(card, "dialog .filled-button")).toEqual([]);
      await tap(card, "dialog .detail-close");
      expect(unread(card, row)).toBe(false);
      expect(said).toEqual([
        {
          id: "aula-read",
          message: words,
          duration: UNDO_MS,
          action: { text: "Fortryd", action: expect.any(Function) as unknown },
        },
      ]);
      await pass(card, UNDO_MS - 1);
      expect(sentOf(hass, command)).toEqual([]);
      await pass(card, 1);
      expect(sentOf(hass, command)).toEqual([
        { type: `aula_connect/${command}`, entry_id: "entry-a", ...about },
      ]);
      expect(unread(card, row)).toBe(false);
      expect(said).toHaveLength(1);
    },
  );

  it.each<[string, (card: Card) => void]>([
    [
      "Escape",
      (card) => {
        dialogOf(card).dispatchEvent(new Event("close"));
      },
    ],
    [
      "a tap outside",
      (card) => {
        dialogOf(card).click();
      },
    ],
    [
      "the browser's back",
      () => {
        history.back();
      },
    ],
    [
      "dragging its head down",
      (card) => {
        const head = find(card, "dialog .detail-head", undefined, HTMLElement);
        touch(head, "touchstart", 10);
        touch(head, "touchmove", 60);
        expect(dialogOf(card).style.translate).toBe("0 50px");
        touch(head, "touchmove", 120);
        touch(head, "touchend", 120);
      },
    ],
  ])("is marked read when closed by %s", async (_way, close) => {
    const { card, hass } = await news();
    await tap(card, POST);
    close(card);
    await settled(card);
    expect(all(card, "dialog")).toEqual([]);
    await pass(card);
    expect(sentOf(hass, "post/mark_seen")).toHaveLength(1);
  });

  it("stays where its head is dragged only a little, up, from its text, or by two fingers", async () => {
    const { card } = await news();
    await tap(card, POST);
    const head = find(card, "dialog .detail-head", undefined, HTMLElement);
    touch(head, "touchstart", 10);
    touch(head, "touchmove", 60);
    touch(head, "touchend", 60);
    expect(dialogOf(card).style.translate).toBe("");
    touch(head, "touchstart", 200);
    touch(head, "touchmove", 20);
    expect(dialogOf(card).style.translate).toBe("0 0px");
    touch(head, "touchend", 20);
    touch(head, "touchstart", 10);
    touch(head, "touchmove", 300);
    touch(head, "touchcancel", 300);
    const text = find(card, "dialog .news-text", undefined, HTMLElement);
    for (const [target, others] of [
      [text, 0],
      [head, 1],
    ] as const) {
      touch(target, "touchstart", 10, others);
      touch(target, "touchmove", 300, others);
      touch(target, "touchend", 300);
    }
    await settled(card);
    expect(all(card, "dialog")).toHaveLength(1);
  });

  it("is left unread where the window closes by itself, or the card goes with the page or is made anew", async () => {
    const { card, hass } = await news();
    await tap(card, POST);
    await pass(card, IDLE_RESET_MS + 60_000);
    expect(all(card, "dialog")).toEqual([]);
    await pass(card);
    expect(unread(card, POST)).toBe(true);
    await tap(card, POST);
    card.remove();
    await vi.advanceTimersByTimeAsync(UNDO_MS);
    expect(sentOf(hass, "post/mark_seen")).toEqual([]);
    expect(said).toEqual([]);
  });

  it("is marked read by the user again after a window closed by itself", async () => {
    const { card, hass } = await news();
    await tap(card, POST);
    await pass(card, IDLE_RESET_MS + 60_000);
    await tap(card, POST);
    await closeRead(card);
    expect(sentOf(hass, "post/mark_seen")).toHaveLength(1);
  });

  it("is told nothing of where it is read already, or no login may mark it", async () => {
    const { card, hass } = await news();
    await tap(card, '[data-detail="post|9003"]');
    await closeRead(card);
    await tap(card, POST);
    await tap(card, "dialog .detail-close");
    await tap(card, POST);
    await tap(card, "dialog .detail-close");
    await pass(card);
    expect(sentOf(hass, "post/mark_seen")).toHaveLength(1);
    unmountAll();
    const without = READING.map((child) => ({ ...child, allowed: [] }));
    const { card: shared, hass: other } = await news({}, without);
    await tap(shared, '[data-detail="post|9002"]');
    await closeRead(shared);
    expect(sentOf(other, "post/mark_seen")).toEqual([]);
    unmountAll();
    const { card: threads, hass: third } = await messages({}, [
      ...READING.map((child) => ({ ...child, allowed: ["messages" as const] })),
    ]);
    await tap(threads, THREAD);
    await closeRead(threads);
    expect(sentOf(third, "thread/mark_read")).toEqual([]);
  });

  it("is not marked read where the messages never came, or a reply is on its way", async () => {
    const { card, hass } = await messages({
      "aula_connect/thread/get": () => new Promise(() => 0),
    });
    await tap(card, THREAD);
    await closeRead(card);
    expect(sentOf(hass, "thread/mark_read")).toEqual([]);
    unmountAll();
    const { card: replying, hass: other } = await messages({
      "aula_connect/thread/reply": () => new Promise(() => 0),
    });
    await tap(replying, THREAD);
    await type(replying, "dialog textarea", "Ja.");
    await tap(replying, "dialog .msg-send");
    await closeRead(replying);
    expect(sentOf(other, "thread/mark_read")).toEqual([]);
  });
});

describe("taking a read mark back", () => {
  it("keeps it unread and tells Aula nothing, by the button in the page's message", async () => {
    const { card, hass } = await news();
    await tap(card, POST);
    await tap(card, "dialog .detail-close");
    present(said[0]?.action).action();
    await settled(card);
    expect(unread(card, POST)).toBe(true);
    await pass(card);
    expect(sentOf(hass, "post/mark_seen")).toEqual([]);
  });

  it("does nothing once Aula is told, or to another mark that waits", async () => {
    const { card, hass } = await news();
    await tap(card, POST);
    await closeRead(card);
    const [first] = said;
    present(first?.action).action();
    await settled(card);
    expect(unread(card, POST)).toBe(false);
    await tap(card, '[data-detail="post|9002"]');
    await tap(card, "dialog .detail-close");
    present(first?.action).action();
    await pass(card);
    expect(sentOf(hass, "post/mark_seen")).toHaveLength(2);
  });

  it("is offered at the foot of a window opened meanwhile, and in the page's message again once that closes", async () => {
    const { card, hass } = await news();
    await tap(card, POST);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="post|9003"]');
    expect(said.at(-1)).toMatchObject({ duration: 0 });
    expect(texts(card, "dialog .undo-bar")).toEqual([`${POST_SAID} Fortryd`]);
    await pass(card, 1_000);
    await tap(card, "dialog .detail-close");
    expect(said.at(-1)).toMatchObject({ message: POST_SAID, duration: UNDO_MS - 1_000 });
    await tap(card, '[data-detail="post|9003"]');
    await tap(card, "dialog .undo-bar button", "Fortryd");
    expect(all(card, "dialog .undo-bar")).toEqual([]);
    expect(unread(card, POST)).toBe(true);
    await pass(card);
    expect(sentOf(hass, "post/mark_seen")).toEqual([]);
  });

  it("does nothing by a window's button tapped just as Aula is told", async () => {
    const { card, hass } = await news();
    await tap(card, POST);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="post|9003"]');
    const undo = find(card, "dialog .undo-bar button");
    vi.advanceTimersByTime(UNDO_MS);
    undo.click();
    await settled(card);
    expect(sentOf(hass, "post/mark_seen")).toHaveLength(1);
    expect(unread(card, POST)).toBe(false);
  });

  it("is over for the first once another is read, which is told of at once", async () => {
    const { card, hass } = await news();
    await tap(card, POST);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="post|9002"]');
    await tap(card, "dialog .detail-close");
    await settled(card);
    expect(sentOf(hass, "post/mark_seen").map((message) => message.post_id)).toEqual([9001]);
    await pass(card);
    expect(sentOf(hass, "post/mark_seen").map((message) => message.post_id)).toEqual([9001, 9002]);
  });
});

describe("a read mark sent", () => {
  it("that Aula refused is unread again, and the page says so", async () => {
    const { card } = await news({
      "aula_connect/post/mark_seen": () => {
        throw wsError("home_assistant_error", "Aula could not be reached");
      },
    });
    await tap(card, POST);
    await closeRead(card);
    expect(unread(card, POST)).toBe(true);
    expect(said.at(-1)).toEqual({
      id: "aula-read",
      message: "Opslaget kunne ikke markeres som læst",
    });
  });

  it("is taken as done where it cannot be seen whether it went, or the same waits to be settled", async () => {
    for (const failed of [lostCommand(), wsError("unsettled", "The same", "unsettled")]) {
      const { card } = await news({
        "aula_connect/post/mark_seen": () => {
          throw failed;
        },
      });
      await tap(card, POST);
      await closeRead(card);
      expect(unread(card, POST)).toBe(false);
      expect(said.filter((each) => each.message !== POST_SAID)).toEqual([]);
      unmountAll();
      forget();
      await vi.advanceTimersByTimeAsync(SETTLE_MS);
    }
  });

  it("is what Aula Connect says of it once a minute has passed", async () => {
    const { card } = await news();
    await tap(card, POST);
    await closeRead(card);
    await pass(card, SETTLE_MS - 1);
    expect(unread(card, POST)).toBe(false);
    await pass(card, 1);
    expect(unread(card, POST)).toBe(true);
  });

  it("not settled is told of in the post's window", async () => {
    const { card, hass } = await news();
    hass.connection.unsettled = [
      listed({
        id: "u-own",
        command: "post/mark_seen",
        about: { from: null, to: null, post_id: 9001 },
      }),
    ];
    hass.connection.listUnsettled();
    await tap(card, POST);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
  });
});

describe("a thread marked unread", () => {
  it("is unread at once, a read mark that waits not sent, and stays so once closed", async () => {
    const { card, hass } = await messages();
    await tap(card, THREAD);
    await tap(card, "dialog .detail-close");
    await tap(card, THREAD);
    await tap(card, "dialog .head-tool", "Markér som ulæst");
    await closeRead(card);
    expect(sentOf(hass, "thread/mark_unread")).toHaveLength(1);
    expect(sentOf(hass, "thread/mark_read")).toEqual([]);
    expect(unread(card, THREAD)).toBe(true);
  });

  it("is unread at once after its read mark was sent", async () => {
    const { card } = await messages();
    await tap(card, THREAD);
    await closeRead(card);
    await tap(card, THREAD);
    await tap(card, "dialog .head-tool", "Markér som ulæst");
    await tap(card, "dialog .detail-close");
    expect(unread(card, THREAD)).toBe(true);
  });
});

describe("what was read, where it is counted", () => {
  it("goes from the overview at once, before what is unread is read anew", async () => {
    history.replaceState(null, "", "/aula/aula");
    const { card } = await mount("aula-connect-overview-card", "thu-1000", {
      children: READING,
      commands: {
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/thread/subscribe": () => ({ ...MESSAGE_THREADS, more: false }),
        "aula_connect/thread/get": () => THREAD_MESSAGES,
        "aula_connect/unread/subscribe": () => UNREAD,
      },
    });
    const counts = (): string[] => texts(card, ".attn-chip .attn-chip-count");
    const before = counts();
    await tap(card, '.attn-chip[data-detail="attn|messages"]');
    expect(windowText(card)).toContain("Tur til skoven fredag");
    await tap(card, "dialog .detail-close");
    expect(all(card, '.attn-chip[data-detail="attn|messages"]')).toEqual([]);
    expect(counts()).toHaveLength(before.length - 1);
  });
});
