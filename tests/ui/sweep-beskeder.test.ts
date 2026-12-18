import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { listed } from "../fixtures/listed.ts";
import { MESSAGE_THREADS, THREAD_MESSAGES, threadOf } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { after, checks, NOT_DONE, outcomes, sentOf, UNKNOWN } from "./outcome-helpers.ts";

const MESSAGES = "aula-connect-messages-card";
const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: [...child.reads, "messages", "unread"],
  allowed: [...EVERY_CHANGE, "read_messages"],
}));
const ENTRY = present(READING[0]).entry_id;
const SEND = "Send svar til alle";

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/thread/subscribe": () => ({ ...MESSAGE_THREADS, more: false }),
    "aula_connect/thread/get": () => THREAD_MESSAGES,
    "aula_connect/thread/mark_read": () => ({ changed: true }),
    "aula_connect/thread/mark_unread": () => ({ changed: true }),
    "aula_connect/thread/reply": () => ({ read: true }),
    ...overrides,
  };
}

/** An answer held back until the test lets it come, or fail. */
function later<T = unknown>(): {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
} {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const RAW = /undefined|\bnull\b|NaN|\[object|\b[a-z]+[A-Z][A-Za-z]+\b/;

/** Fails where a view flashed back, stood empty, or said something raw. */
function clean(views: readonly string[]): void {
  expect(flashes(views)).toEqual([]);
  expect(blanks(views)).toEqual([]);
  expect(views.filter((view) => RAW.test(view))).toEqual([]);
}

async function opened(
  overrides: Commands = {},
  options: { thread?: number; language?: string; children?: Child[] } = {},
) {
  const mounted = await mount(MESSAGES, "thu-1000", {
    children: options.children ?? READING,
    commands: commands(overrides),
    ...(options.language === undefined ? {} : { language: options.language }),
  });
  await tap(mounted.card, `[data-detail="thread|${String(options.thread ?? 601)}"]`);
  await settled(mounted.card);
  return mounted;
}

/** Lists the change `u-own` as Aula Connect does while the same change is not settled. */
async function listOwn(card: Card, hass: FakeHass, command: string, thread: number): Promise<void> {
  hass.connection.unsettled = [
    listed({ id: "u-own", command, about: { from: null, to: null, thread_id: thread } }),
  ];
  hass.connection.listUnsettled();
  await settled(card);
}

function button(card: Card, label: string): HTMLButtonElement | undefined {
  return [...root(card).querySelectorAll("dialog button")].find(
    (each): each is HTMLButtonElement =>
      each instanceof HTMLButtonElement && each.textContent.includes(label),
  );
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

describe("opening a thread, watched frame by frame", () => {
  it("records views as the window opens, says it reads, then shows the conversation without flashing", async () => {
    const answer = later();
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/get": () => answer.promise }),
    });
    const frames = recordFrames(card);
    await tap(card, '[data-detail="thread|601"]');
    expect(all(card, "dialog .status")).toHaveLength(1);
    answer.resolve(THREAD_MESSAGES);
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    clean(views);
    expect(texts(card, "dialog .msg-text")).toHaveLength(3);
  });

  it("says why a thread could not be read, with nothing raw", async () => {
    for (const code of ["home_assistant_error", "not_allowed", "invalid_format"]) {
      const { card } = await mount(MESSAGES, "thu-1000", {
        children: READING,
        commands: commands({
          "aula_connect/thread/get": () => {
            throw wsError(code, "Refused");
          },
        }),
      });
      const frames = recordFrames(card);
      await tap(card, '[data-detail="thread|601"]');
      await settled(card);
      clean(frames.stop());
      expect(all(card, "dialog .alert")).toHaveLength(1);
      expect(all(card, "dialog .window-actions .filled-button:not([disabled])")).toEqual([]);
      unmountAll();
    }
  });

  it("asks nothing of a thread listed sensitive, and shows no button", async () => {
    const { card, hass } = await opened({}, { thread: 603 });
    expect(sentOf(hass, "thread/get")).toEqual([]);
    expect(all(card, "dialog button.filled-button")).toEqual([]);
    expect(RAW.test(windowText(card))).toBe(false);
  });

  it("shows a stale answer of a window closed and opened again for the window it was asked for alone", async () => {
    const first = later();
    let calls = 0;
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/get": () => {
          calls += 1;
          return calls === 1 ? first.promise : THREAD_MESSAGES;
        },
      }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    const frames = recordFrames(card);
    first.reject(wsError("home_assistant_error", "Late"));
    await settled(card);
    clean(frames.stop());
    expect(all(card, "dialog .alert")).toEqual([]);
    expect(texts(card, "dialog .msg-text")).toHaveLength(3);
  });
});

describe("a reply, through every answer", () => {
  async function writing(overrides: Commands, language?: string) {
    const mounted = await opened(overrides, language === undefined ? {} : { language });
    await type(mounted.card, "dialog textarea", "Ja, regntøj.");
    return mounted;
  }

  it("is sent once on a fast answer, the window going from form to sent without flashing", async () => {
    const { card, hass } = await writing({});
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    clean(views);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
  });

  it("while slow, says it sends, takes no second tap and no edit, then says it was sent", async () => {
    const answer = later();
    const { card, hass } = await writing({ "aula_connect/thread/reply": () => answer.promise });
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", SEND);
    const sending = present(button(card, "Sender til Aula"));
    expect(sending.disabled).toBe(true);
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).disabled).toBe(true);
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ja, regntøj.",
    );
    sending.click();
    await settled(card);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
    const mark = button(card, "Markér som");
    expect(mark?.disabled ?? true).toBe(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(button(card, "Sender til Aula")).toBeDefined();
    answer.resolve({ read: true });
    await settled(card);
    clean(frames.stop());
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
  });

  it.each([
    "home_assistant_error",
    "not_allowed",
    "not_found",
    "invalid_format",
    "service_validation_error",
  ])("refused with %s: says so, keeps the text and offers it again on a tap", async (code) => {
    const { card, hass } = await writing({
      "aula_connect/thread/reply": () => {
        throw wsError(code, "Refused");
      },
    });
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(views.filter((view) => RAW.test(view))).toEqual([]);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ja, regntøj.",
    );
    expect(present(button(card, SEND)).disabled).toBe(false);
    expect(texts(card, "dialog .done-line")).toEqual([]);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
  });

  it("refused with an error slowly, goes from sending back to the form with what was written", async () => {
    const answer = later();
    const { card } = await writing({ "aula_connect/thread/reply": () => answer.promise });
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", SEND);
    answer.reject(wsError("home_assistant_error", "Down"));
    await settled(card);
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(views.filter((view) => RAW.test(view))).toEqual([]);
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ja, regntøj.",
    );
  });

  it("done though Aula answered with an error: says it was sent, and that Aula answered with an error", async () => {
    const { card, hass } = await writing({
      "aula_connect/thread/reply": outcomes(["after"], { read: true }),
    });
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    clean(frames.stop());
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
    expect(texts(card, "dialog .after-error")).toEqual([after("beskeden er sendt")]);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
  });

  it("not done: says so and offers it again, sending it once more only on a tap", async () => {
    const { card, hass } = await writing({
      "aula_connect/thread/reply": outcomes(["not_done", "ok"], { read: true }),
    });
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    expect(present(button(card, SEND)).disabled).toBe(false);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    clean(frames.stop());
    expect(sentOf(hass, "thread/reply")).toHaveLength(2);
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
    expect(texts(card, "dialog .alert")).toEqual([]);
  });

  it("unknown: holds it with Tjek igen, which only reads back, and is sent once found done", async () => {
    const { card, hass } = await writing({
      "aula_connect/thread/reply": outcomes(["unknown"]),
      "aula_connect/unsettled/check": checks(["unknown", "done"]),
    });
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(present(button(card, SEND)).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    clean(frames.stop());
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
    expect(sentOf(hass, "unsettled/check")).toHaveLength(2);
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
  });

  it("refused as the same reply is not settled: held as that one, never offered again", async () => {
    const { card, hass } = await writing({
      "aula_connect/thread/reply": outcomes(["unsettled"]),
    });
    await listOwn(card, hass, "thread/reply", 601);
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    expect(present(button(card, SEND)).disabled).toBe(true);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    expect(RAW.test(windowText(card))).toBe(false);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
  });

  it("refused as Aula Connect could not note it: says nothing was sent and offers it again", async () => {
    const { card } = await writing({
      "aula_connect/thread/reply": outcomes(["not_written"]),
    });
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    expect(present(button(card, SEND)).disabled).toBe(false);
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ja, regntøj.",
    );
    expect(RAW.test(windowText(card))).toBe(false);
  });

  it("lost with the connection: asks Aula Connect what became of it, and is sent once found done", async () => {
    const { card, hass } = await writing({
      "aula_connect/thread/reply": outcomes(["lost"]),
      "aula_connect/request/get": () => ({ status: "done", result: { read: true } }),
    });
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    await vi.advanceTimersByTimeAsync(1_000);
    await settled(card);
    clean(frames.stop());
    expect(sentOf(hass, "request/get").length).toBeGreaterThan(0);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
  });

  it("closed while it sends and opened again: the late answer does not reach the new window", async () => {
    const answer = later();
    const { card, hass } = await writing({ "aula_connect/thread/reply": () => answer.promise });
    await tap(card, "dialog .window-actions button", SEND);
    await tap(card, "dialog .detail-close");
    expect(windowText(card)).toBe("");
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    const frames = recordFrames(card);
    answer.resolve({ read: true });
    await settled(card);
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(views.filter((view) => RAW.test(view))).toEqual([]);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
  });

  it("says it all in English, with no Danish, through a slow send and its answer", async () => {
    const answer = later();
    const { card } = await opened(
      { "aula_connect/thread/reply": () => answer.promise },
      { language: "en" },
    );
    await type(card, "dialog textarea", "Yes.");
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions button", "Send reply to all");
    answer.resolve({ read: true, after_error: true });
    await settled(card);
    const views = frames.stop();
    clean(views);
    const danish = /\b(Sender|Svar|Markér|Markeret|Aula svarede|beskeden|sendt|Tjek)\b/;
    expect(
      views.filter((view) => danish.test(view.replace(/Ja, regntøj|Vi glæder os/g, ""))),
    ).toEqual([]);
  });
});

describe("marking a thread read or unread, through every answer", () => {
  const READ = {
    label: "Markér som læst",
    command: "thread/mark_read",
    thread: 601,
    done: "Markeret som læst",
  };
  const UNREAD = {
    label: "Markér som ulæst",
    command: "thread/mark_unread",
    thread: 602,
    done: "Markeret som ulæst",
  };
  const MARKS = [
    ["read", READ],
    ["unread", UNREAD],
  ] as const;

  it.each(MARKS)("%s: fast, sent once, done without flashing", async (_name, mark) => {
    const { card, hass } = await opened({}, { thread: mark.thread });
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions .filled-button", mark.label);
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    clean(views);
    expect(sentOf(hass, mark.command)).toHaveLength(1);
    expect(windowText(card)).toContain(mark.done);
  });

  it.each(MARKS)(
    "%s: slow, says it sends, takes no second tap, and no reply meanwhile flips it",
    async (_name, mark) => {
      const answer = later();
      const { card, hass } = await opened(
        { [`aula_connect/${mark.command}`]: () => answer.promise },
        { thread: mark.thread },
      );
      const frames = recordFrames(card);
      await tap(card, "dialog .window-actions .filled-button", mark.label);
      const sending = present(button(card, "Sender til Aula"));
      expect(sending.disabled).toBe(true);
      sending.click();
      await settled(card);
      expect(sentOf(hass, mark.command)).toHaveLength(1);
      answer.resolve({ changed: true });
      await settled(card);
      clean(frames.stop());
      expect(windowText(card)).toContain(mark.done);
    },
  );

  it.each(
    MARKS.flatMap(([name, mark]) =>
      ["home_assistant_error", "not_allowed", "not_found", "invalid_format"].map(
        (code) => [name, code, mark] as const,
      ),
    ),
  )("%s refused with %s: says so and offers it again", async (_name, code, mark) => {
    const { card, hass } = await opened(
      {
        [`aula_connect/${mark.command}`]: () => {
          throw wsError(code, "Refused");
        },
      },
      { thread: mark.thread },
    );
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions .filled-button", mark.label);
    await settled(card);
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(views.filter((view) => RAW.test(view))).toEqual([]);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(present(button(card, mark.label)).disabled).toBe(false);
    expect(windowText(card)).not.toContain(mark.done);
    expect(sentOf(hass, mark.command)).toHaveLength(1);
  });

  it.each(MARKS)("%s: done after an error, says both", async (_name, mark) => {
    const { card } = await opened(
      { [`aula_connect/${mark.command}`]: outcomes(["after"], { changed: true }) },
      { thread: mark.thread },
    );
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions .filled-button", mark.label);
    await settled(card);
    clean(frames.stop());
    expect(windowText(card)).toContain(mark.done);
    expect(texts(card, "dialog .after-error")).toHaveLength(1);
  });

  it.each(MARKS)("%s: not done, offered again and sent on a tap", async (_name, mark) => {
    const { card, hass } = await opened(
      { [`aula_connect/${mark.command}`]: outcomes(["not_done", "ok"], { changed: true }) },
      { thread: mark.thread },
    );
    await tap(card, "dialog .window-actions .filled-button", mark.label);
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions .filled-button", mark.label);
    await settled(card);
    clean(frames.stop());
    expect(sentOf(hass, mark.command)).toHaveLength(2);
    expect(windowText(card)).toContain(mark.done);
    expect(texts(card, "dialog .alert")).toEqual([]);
  });

  it.each(MARKS)(
    "%s: unknown, Tjek igen finds it not done, and it is offered again",
    async (_name, mark) => {
      const { card, hass } = await opened(
        {
          [`aula_connect/${mark.command}`]: outcomes(["unknown"]),
          "aula_connect/unsettled/check": checks(["not_done"]),
        },
        { thread: mark.thread },
      );
      await tap(card, "dialog .window-actions .filled-button", mark.label);
      await settled(card);
      expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
      expect(present(button(card, mark.label)).disabled).toBe(true);
      const frames = recordFrames(card);
      await tap(card, "dialog .check-again button", "Tjek igen");
      await settled(card);
      clean(frames.stop());
      expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
      expect(present(button(card, mark.label)).disabled).toBe(false);
      expect(sentOf(hass, mark.command)).toHaveLength(1);
    },
  );

  it.each(MARKS)("%s: lost, asked of Aula Connect, done once it says so", async (_name, mark) => {
    const { card, hass } = await opened(
      {
        [`aula_connect/${mark.command}`]: outcomes(["lost"]),
        "aula_connect/request/get": () => ({ status: "done", result: { changed: true } }),
      },
      { thread: mark.thread },
    );
    await tap(card, "dialog .window-actions .filled-button", mark.label);
    await settled(card);
    await vi.advanceTimersByTimeAsync(1_000);
    await settled(card);
    expect(sentOf(hass, "request/get").length).toBeGreaterThan(0);
    expect(windowText(card)).toContain(mark.done);
    expect(sentOf(hass, mark.command)).toHaveLength(1);
  });

  it.each(MARKS)(
    "%s: refused as the same is not settled, held with Tjek igen",
    async (_name, mark) => {
      const { card, hass } = await opened(
        { [`aula_connect/${mark.command}`]: outcomes(["unsettled"]) },
        { thread: mark.thread },
      );
      await listOwn(card, hass, mark.command, mark.thread);
      await tap(card, "dialog .window-actions .filled-button", mark.label);
      await settled(card);
      expect(present(button(card, mark.label)).disabled).toBe(true);
      expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
      expect(sentOf(hass, mark.command)).toHaveLength(1);
    },
  );
});

describe("reading on in the threads, watched frame by frame", () => {
  class Near {
    static made: Near[] = [];
    readonly watched = new Set<Element>();
    constructor(readonly callback: IntersectionObserverCallback) {
      Near.made.push(this);
    }
    observe(target: Element): void {
      this.watched.add(target);
      queueMicrotask(() => {
        if (this.watched.has(target))
          this.callback(
            [{ target, isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
      });
    }
    unobserve(target: Element): void {
      this.watched.delete(target);
    }
    disconnect(): void {
      this.watched.clear();
    }
  }

  const listText = (card: Card): string =>
    texts(card, ".news-title, .read-on-status, .read-on-failed, .read-on-end").join(" | ");

  beforeEach(() => {
    Near.made = [];
    vi.stubGlobal("IntersectionObserver", Near);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const OLDER = threadOf({
    id: 604,
    subject: "Ældre tråd",
    time: "2026-09-20T08:00:00+02:00",
    text: "<p>Før</p>",
    read: false,
    child_ids: [1001],
    started_by: "Karen Lund",
    participants: ["Karen Lund"],
  });

  it("says while a page comes, then lists it, the list never flashing or standing empty", async () => {
    const page = later();
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/subscribe": () => ({ ...MESSAGE_THREADS, more: true }),
        "aula_connect/thread/list": () => page.promise,
      }),
    });
    const frames = recordFrames(card, listText);
    await settled(card);
    expect(texts(card, ".read-on-status")).toEqual(["Henter flere tråde…"]);
    page.resolve({ threads: [OLDER], more: false });
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    clean(views);
    expect(sentOf(hass, "thread/list")).toEqual([
      { type: "aula_connect/thread/list", entry_id: ENTRY, page: 1 },
    ]);
    expect(texts(card, ".read-on-end")).toEqual(["Ikke flere tråde"]);
  });

  it("on a failed page says so, and Prøv igen reads it once, saying it reads meanwhile", async () => {
    let fails = true;
    const retry = later();
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/subscribe": () => ({ ...MESSAGE_THREADS, more: true }),
        "aula_connect/thread/list": () => {
          if (fails) throw wsError("home_assistant_error", "Down");
          return retry.promise;
        },
      }),
    });
    await settled(card);
    expect(texts(card, ".read-on-failed .alert")).toEqual(["Kunne ikke hente flere tråde"]);
    fails = false;
    const frames = recordFrames(card, listText);
    await tap(card, ".read-on-failed button", "Prøv igen");
    expect(texts(card, ".read-on-status")).toEqual(["Henter flere tråde…"]);
    expect(all(card, ".read-on-failed")).toEqual([]);
    retry.resolve({ threads: [OLDER], more: false });
    await settled(card);
    clean(frames.stop());
    expect(sentOf(hass, "thread/list")).toHaveLength(2);
    expect(texts(card, ".news-title").at(-1)).toBe("Ældre tråd Ulæst");
  });

  it("opens an older thread with its page, and marks it read with its page through a slow answer", async () => {
    const answer = later();
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/subscribe": () => ({ ...MESSAGE_THREADS, more: true }),
        "aula_connect/thread/list": () => ({ threads: [OLDER], more: false }),
        "aula_connect/thread/mark_read": () => answer.promise,
      }),
    });
    await settled(card);
    await tap(card, '[data-detail="thread|604"]');
    await settled(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    answer.resolve({ changed: true });
    await settled(card);
    clean(frames.stop());
    expect(sentOf(hass, "thread/mark_read")).toEqual([
      { type: "aula_connect/thread/mark_read", entry_id: ENTRY, thread_id: 604, page: 1 },
    ]);
    expect(windowText(card)).toContain("Markeret som læst");
  });
});

describe("in between, deeper", () => {
  it("keeps what was written where the reply was not done, or never reached Aula Connect", async () => {
    for (const outcome of ["not_done", "not_written"] as const) {
      const { card } = await opened({ "aula_connect/thread/reply": outcomes([outcome]) });
      await type(card, "dialog textarea", "Ja, regntøj.");
      await tap(card, "dialog .window-actions button", SEND);
      await settled(card);
      expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
        "Ja, regntøj.",
      );
      unmountAll();
    }
  });

  it("keeps what was written where a lost reply never reached Aula Connect, offering it again", async () => {
    const { card, hass } = await opened({
      "aula_connect/thread/reply": outcomes(["lost", "ok"], { read: true }),
      "aula_connect/request/get": () => ({ status: "not_sent" }),
    });
    await type(card, "dialog textarea", "Ja, regntøj.");
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    await vi.advanceTimersByTimeAsync(1_000);
    await settled(card);
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ja, regntøj.",
    );
    expect(present(button(card, SEND)).disabled).toBe(false);
    await tap(card, "dialog .window-actions button", SEND);
    await settled(card);
    expect(sentOf(hass, "thread/reply")).toHaveLength(2);
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
  });

  it("checks once on Tjek igen while the check is slow, and then says what it found", async () => {
    const check = later();
    const { card, hass } = await opened({
      "aula_connect/thread/mark_read": outcomes(["unknown"]),
      "aula_connect/unsettled/check": () => check.promise,
    });
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await settled(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .check-again button", "Tjek igen");
    const again = find(card, "dialog .check-again button");
    expect(again.disabled).toBe(true);
    again.click();
    await settled(card);
    expect(sentOf(hass, "unsettled/check")).toHaveLength(1);
    check.resolve({ result: "done" });
    hass.connection.unsettled = hass.connection.unsettled.map((each) => ({
      ...each,
      status: "done",
    }));
    hass.connection.listUnsettled();
    await settled(card);
    clean(frames.stop());
    expect(windowText(card)).toContain("Markeret som læst");
  });

  it("closed while a read mark sends and opened again, the late answer leaves the new window whole", async () => {
    const answer = later();
    const { card, hass } = await opened({ "aula_connect/thread/mark_read": () => answer.promise });
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    const frames = recordFrames(card);
    answer.resolve({ changed: true });
    await settled(card);
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(views.filter((view) => RAW.test(view))).toEqual([]);
    expect(sentOf(hass, "thread/mark_read")).toHaveLength(1);
  });

  it("sends the text as written when the reply was tapped, not what was typed while it sends", async () => {
    const answer = later();
    const { card, hass } = await opened({ "aula_connect/thread/reply": () => answer.promise });
    await type(card, "dialog textarea", "Første.");
    await tap(card, "dialog .window-actions button", SEND);
    answer.resolve({ read: true });
    await settled(card);
    expect(sentOf(hass, "thread/reply").map((message) => message.text)).toEqual(["Første."]);
  });
});
