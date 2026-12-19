import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { lostCommand, present, wsError, type FakeHass } from "../fake-hass.ts";
import { POSTS, REQUESTS, THREADS, todayOf, VACATIONS } from "../fixtures/family.ts";
import { listing } from "../fixtures/listed.ts";
import { all, mount, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { checks, sentOf } from "./outcome-helpers.ts";
import { type Commands, usePresenceTests } from "./presence-helpers.ts";

usePresenceTests();

const PRESENCE = "aula-connect-presence-card";
const PRIMARY = "dialog .window-actions .filled-button";
const CHECK = "dialog .check-again button";
const [, OSKAR] = CHILDREN as [Child, Child];
const EVERY: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages", "event_answers", "clear_notifications"],
}));

const ABSENCE: Commands = {
  "aula_connect/vacation_request/list": (message) =>
    message.child_id === OSKAR.child_id ? REQUESTS : { vacation_requests: [] },
  "aula_connect/vacation/list": (message) =>
    message.child_id === OSKAR.child_id ? VACATIONS : { vacations: [] },
  "aula_connect/child/thread/list": () => THREADS,
};

/** A deferred answer a test resolves or rejects when it chooses. */
interface Held<T = unknown> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function held<T = unknown>(): Held<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Words a view must never show: values not made into words, and translation keys. */
function badWords(views: readonly string[]): string[] {
  return views.filter((view) =>
    /\bundefined\b|\bnull\b|\bNaN\b|\[object|\bkg[A-Z]\w*|\b[a-z]+_[a-z_]+\.[a-z_]+\b/.test(view),
  );
}

/** A window that sends a change in Aula. */
interface Window {
  readonly name: string;
  readonly command: string;
  readonly mount: (answer: Commands, language?: string) => Promise<{ card: Card; hass: FakeHass }>;
  readonly open: readonly (readonly [string, string?])[];
  readonly fill?: (card: Card) => Promise<void>;
  readonly send: readonly [string, string?];
}

const WINDOWS: readonly Window[] = [
  {
    name: "the sick window, its report",
    command: "sick/report",
    mount: (answer, language) =>
      mount(PRESENCE, "thu-1000", {
        tab: "absence",
        config: { sick_write: false },
        today: todayOf,
        ...(language === undefined ? {} : { language }),
        commands: { ...ABSENCE, ...answer },
      }),
    open: [['[data-detail="sick"]'], ["dialog .face-choice", "Ida"]],
    send: [PRIMARY, "Meld syg i dag"],
  },
  {
    name: "the window that registers a vacation",
    command: "vacation/create",
    mount: (answer, language) =>
      mount(PRESENCE, "thu-1000", {
        tab: "absence",
        config: { sick: false },
        today: todayOf,
        ...(language === undefined ? {} : { language }),
        commands: { ...ABSENCE, ...answer },
      }),
    open: [['[data-detail="vacation-add"]']],
    fill: (card) => type(card, 'dialog input[type="date"]', "2026-11-02"),
    send: [PRIMARY, "Meld ferie/fri"],
  },
  {
    name: "a post's window",
    command: "post/mark_seen",
    mount: (answer, language) =>
      mount("aula-connect-news-card", "thu-1000", {
        children: EVERY,
        ...(language === undefined ? {} : { language }),
        commands: { "aula_connect/post/subscribe": () => POSTS, ...answer },
      }),
    open: [['[data-detail="post|9001"]']],
    send: [PRIMARY, "Markér"],
  },
];

const EACH = WINDOWS.map((window) => [window.name, window] as const);

async function opened(window: Window, answer: Commands, language?: string) {
  const mounted = await window.mount(answer, language);
  for (const [selector, text] of window.open) await tap(mounted.card, selector, text);
  await window.fill?.(mounted.card);
  return mounted;
}

function sendButton(card: Card, window: Window): HTMLButtonElement | undefined {
  return all(card, window.send[0]).find(
    (button): button is HTMLButtonElement =>
      button instanceof HTMLButtonElement &&
      (window.send[1] === undefined || button.textContent.includes(window.send[1])),
  );
}

function offered(card: Card, window: Window): boolean {
  return all(card, window.send[0]).some(
    (button) =>
      button instanceof HTMLButtonElement &&
      !button.disabled &&
      (window.send[1] === undefined ||
        button.textContent.includes(window.send[1]) ||
        button.textContent.includes("Send igen")),
  );
}

/** Records the window's text, marked where its change is offered. */
function framesOf(card: Card, window: Window) {
  return recordFrames(
    card,
    (each) => windowText(each) + (offered(each, window) ? " [OFFERED]" : ""),
  );
}

/** The views after the first in which the change was not offered, in which it was offered. */
function offeredAgain(views: readonly string[]): string[] {
  const sent = views.findIndex((view) => !view.endsWith("[OFFERED]"));
  return sent < 0 ? [] : views.slice(sent).filter((view) => view.endsWith("[OFFERED]"));
}

function clean(views: readonly string[]): void {
  expect(views.length).toBeGreaterThan(1);
  expect(flashes(views).filter((view) => view !== views[views.length - 1])).toEqual([]);
  expect(blanks(views)).toEqual([]);
  expect(badWords(views)).toEqual([]);
}

describe("a change answered slowly", () => {
  it.each(EACH)(
    "%s: holds its button while it sends, sends once for two taps, and ends done without flashing back",
    async (_name, window) => {
      const answer = held();
      const { card, hass } = await opened(window, {
        [`aula_connect/${window.command}`]: () => answer.promise,
      });
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      expect(sendButton(card, window)?.disabled ?? true).toBe(true);
      sendButton(card, window)?.click();
      await settled(card);
      expect(sentOf(hass, window.command)).toHaveLength(1);
      answer.resolve(window.command === "post/mark_seen" ? { notifications_deleted: 1 } : null);
      await settled(card);
      await settled(card);
      const views = frames.stop();
      clean(views);
      expect(offeredAgain(views)).toEqual([]);
      expect(sentOf(hass, window.command)).toHaveLength(1);
      expect(windowText(card)).not.toContain("Prøv igen");
    },
  );
});

describe("a change whose answer the connection lost", () => {
  it.each(EACH)(
    "%s: asks what became of it only once connected again, and ends done",
    async (_name, window) => {
      const answers: unknown[] = [{ status: "done", result: {} }];
      const { card, hass } = await opened(window, {
        [`aula_connect/${window.command}`]: () => {
          hass.connection.emit("disconnected");
          throw lostCommand();
        },
        "aula_connect/request/get": () => answers.shift() ?? { status: "done", result: {} },
      });
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      await settled(card);
      expect(sentOf(hass, "request/get")).toHaveLength(0);
      expect(offered(card, window)).toBe(false);
      hass.connection.emit("ready");
      await settled(card);
      await settled(card);
      expect(sentOf(hass, "request/get")).toHaveLength(1);
      const views = frames.stop();
      clean(views);
      expect(offeredAgain(views)).toEqual([]);
      expect(texts(card, CHECK)).toEqual([]);
      expect(offered(card, window)).toBe(false);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );

  it.each(EACH)(
    "%s: goes from preparing to done without flashing back to its form",
    async (_name, window) => {
      const answers: unknown[] = [{ status: "preparing" }, { status: "preparing" }];
      const { card, hass } = await opened(window, {
        [`aula_connect/${window.command}`]: () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => answers.shift() ?? { status: "done", result: {} },
      });
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      for (let i = 0; i < 3; i++) {
        await vi.advanceTimersByTimeAsync(1_000);
        await settled(card);
      }
      expect(sentOf(hass, "request/get")).toHaveLength(3);
      const views = frames.stop();
      clean(views);
      expect(offeredAgain(views)).toEqual([]);
      expect(offered(card, window)).toBe(false);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );

  it.each(EACH)(
    "%s: says what it failed with where Aula Connect answers that it failed, and offers it again",
    async (_name, window) => {
      const { card } = await opened(window, {
        [`aula_connect/${window.command}`]: () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => ({
          status: "failed",
          error: { code: "not_done", message: "Aula answered with an error" },
        }),
      });
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      await settled(card);
      clean(frames.stop());
      expect(offered(card, window)).toBe(true);
      expect(windowText(card)).toMatch(/ikke gjort/);
      expect(texts(card, CHECK)).toEqual([]);
    },
  );

  it.each(EACH)(
    "%s: holds it as the listed change Aula Connect names, with Tjek igen, until found done",
    async (_name, window) => {
      const { card, hass } = await opened(window, {
        [`aula_connect/${window.command}`]: () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => ({
          status: "unsettled",
          unsettled_id: "u-own",
          same: true,
          change: "unknown",
        }),
        "aula_connect/unsettled/check": checks(["unknown"]),
      });
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      hass.connection
        .last("aula_connect/unsettled/subscribe")
        .callback(listing({ id: "u-own", command: window.command }));
      await settled(card);
      expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
      await tap(card, CHECK);
      expect(sentOf(hass, "unsettled/check")).toEqual([
        { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      ]);
      hass.connection
        .last("aula_connect/unsettled/subscribe")
        .callback(listing({ id: "u-own", command: window.command, status: "done" }));
      await settled(card);
      const views = frames.stop();
      clean(views);
      expect(offeredAgain(views)).toEqual([]);
      expect(texts(card, CHECK)).toEqual([]);
      expect(offered(card, window)).toBe(false);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );

  it.each(EACH)(
    "%s: says in English that it was forgotten, with no Danish",
    async (_name, window) => {
      const { card } = await opened(
        window,
        {
          [`aula_connect/${window.command}`]: () => {
            throw lostCommand();
          },
          "aula_connect/request/get": () => ({ status: "forgotten" }),
        },
        "en",
      );
      const frames = framesOf(card, window);
      await tap(card, window.send[0]);
      await settled(card);
      const views = frames.stop();
      expect(badWords(views)).toEqual([]);
      expect(windowText(card)).not.toMatch(/Det er for længe siden|Se efter i Aula|Prøv igen/);
      expect(windowText(card)).toMatch(/Aula/);
      expect((all(card, window.send[0])[0] as HTMLButtonElement | undefined)?.disabled).toBe(false);
    },
  );
});

describe("Tjek igen answered slowly", () => {
  it.each(EACH)(
    "%s: reads back once for two taps, and says what it found without flashing",
    async (_name, window) => {
      const check = held();
      const { card, hass } = await opened(window, {
        [`aula_connect/${window.command}`]: () => {
          throw Object.assign(wsError("outcome_unknown", "No answer"), {
            translation_placeholders: { unsettled_id: "u-own" },
          });
        },
        "aula_connect/unsettled/check": () => check.promise,
      });
      await tap(card, ...window.send);
      hass.connection
        .last("aula_connect/unsettled/subscribe")
        .callback(listing({ id: "u-own", command: window.command }));
      await settled(card);
      const frames = framesOf(card, window);
      await tap(card, CHECK);
      for (const button of all(card, CHECK))
        if (button instanceof HTMLButtonElement) button.click();
      await settled(card);
      expect(sentOf(hass, "unsettled/check")).toHaveLength(1);
      check.resolve({ result: "not_done" });
      hass.connection
        .last("aula_connect/unsettled/subscribe")
        .callback(listing({ id: "u-own", command: window.command, status: "not_done" }));
      await settled(card);
      clean(frames.stop());
      expect(offered(card, window)).toBe(true);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );
});

describe("a window closed while its change is sent", () => {
  it.each(EACH)(
    "%s: opened again after the answer came, shows no stale sending state",
    async (_name, window) => {
      const answer = held();
      const { card, hass } = await opened(window, {
        [`aula_connect/${window.command}`]: () => answer.promise,
      });
      await tap(card, ...window.send);
      await tap(card, "dialog .close, dialog [aria-label='Luk']");
      expect(windowText(card)).toBe("");
      answer.resolve(window.command === "post/mark_seen" ? { notifications_deleted: 1 } : null);
      await settled(card);
      await settled(card);
      const frames = framesOf(card, window);
      for (const [selector, text] of window.open)
        if (all(card, selector).length > 0) await tap(card, selector, text);
      const views = frames.stop();
      expect(badWords(views)).toEqual([]);
      expect(windowText(card)).not.toMatch(/Sender|Gemmer/);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );
});

describe("the listing of what is not settled, changing while a window is open", () => {
  it.each(EACH)(
    "%s: shows a change listed and then gone without emptying the window or leaving words unmade",
    async (_name, window) => {
      const { card, hass } = await opened(window, {});
      const frames = framesOf(card, window);
      const follow = hass.connection.last("aula_connect/unsettled/subscribe");
      follow.callback(listing({ id: "u-x", command: window.command }));
      await settled(card);
      follow.callback(listing({ id: "u-x", command: window.command, status: "done" }));
      await settled(card);
      follow.callback(listing());
      await settled(card);
      follow.callback({ ended: true });
      await settled(card);
      const views = frames.stop();
      expect(blanks(views)).toEqual([]);
      expect(badWords(views)).toEqual([]);
      expect(windowText(card)).not.toBe("");
      expect(offered(card, window)).toBe(true);
    },
  );
});

function lostAnswer(window: Window, request: () => unknown, more: Commands = {}): Commands {
  return {
    [`aula_connect/${window.command}`]: () => {
      throw lostCommand();
    },
    "aula_connect/request/get": request,
    ...more,
  };
}

describe("what Aula Connect answers of a tap whose answer was lost", () => {
  it.each(EACH)(
    "%s: is done where it answers the listed change was found done",
    async (_name, window) => {
      const { card, hass } = await opened(
        window,
        lostAnswer(window, () => ({
          status: "unsettled",
          unsettled_id: "u-own",
          same: true,
          change: "done",
        })),
      );
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      await settled(card);
      const views = frames.stop();
      clean(views);
      expect(offeredAgain(views)).toEqual([]);
      expect(texts(card, CHECK)).toEqual([]);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );

  it.each(EACH)(
    "%s: offers it again where it answers the listed change was found not done",
    async (_name, window) => {
      const { card } = await opened(
        window,
        lostAnswer(window, () => ({
          status: "unsettled",
          unsettled_id: "u-own",
          same: true,
          change: "not_done",
        })),
      );
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      await settled(card);
      const views = frames.stop();
      expect(badWords(views)).toEqual([]);
      expect(blanks(views)).toEqual([]);
      expect(texts(card, CHECK)).toEqual([]);
      expect(offered(card, window)).toBe(true);
    },
  );

  it.each(EACH)(
    "%s: says what it failed with where it failed with home_assistant_error, and offers it again",
    async (_name, window) => {
      const { card } = await opened(
        window,
        lostAnswer(window, () => ({
          status: "failed",
          error: { code: "home_assistant_error", message: "Timeout" },
        })),
      );
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      await settled(card);
      const views = frames.stop();
      expect(badWords(views)).toEqual([]);
      expect(offered(card, window)).toBe(true);
      expect(windowText(card)).not.toContain("Forbindelsen til Home Assistant blev afbrudt");
    },
  );

  it.each(EACH)(
    "%s: keeps asking where the question itself fails, and holds the change meanwhile",
    async (_name, window) => {
      const answers: (() => unknown)[] = [
        () => {
          throw wsError("unknown_error", "Timeout");
        },
      ];
      const { card, hass } = await opened(
        window,
        lostAnswer(window, () => (answers.shift() ?? (() => ({ status: "done", result: {} })))()),
      );
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      await settled(card);
      expect(offered(card, window)).toBe(false);
      for (let i = 0; i < 5; i++) {
        await vi.advanceTimersByTimeAsync(5_000);
        await settled(card);
      }
      const views = frames.stop();
      expect(badWords(views)).toEqual([]);
      expect(sentOf(hass, window.command)).toHaveLength(1);
      expect(sentOf(hass, "request/get").length).toBeGreaterThan(0);
    },
  );
});

describe("a window closed while its answer is lost", () => {
  it.each(EACH)(
    "%s: opened again with the change listed, shows it with Tjek igen and no unmade words",
    async (_name, window) => {
      const { card, hass } = await opened(
        window,
        lostAnswer(window, () => ({ status: "preparing" }), {
          "aula_connect/unsettled/check": checks(["unknown"]),
        }),
      );
      await tap(card, ...window.send);
      await tap(card, "dialog .detail-close");
      expect(windowText(card)).toBe("");
      await vi.advanceTimersByTimeAsync(1_000);
      await settled(card);
      const asked = sentOf(hass, "request/get").length;
      hass.connection.last("aula_connect/unsettled/subscribe").callback(
        listing({
          id: "u-own",
          command: window.command,
          fingerprint: String(hass.requests[0]?.request),
          ...(window.command === "post/mark_seen"
            ? { about: { from: null, to: null, post_id: 9001 } }
            : {}),
        }),
      );
      await settled(card);
      const frames = framesOf(card, window);
      for (const [selector, text] of window.open)
        if (all(card, selector).length > 0) await tap(card, selector, text);
      await window.fill?.(card);
      const views = frames.stop();
      expect(asked).toBeGreaterThan(0);
      expect(badWords(views)).toEqual([]);
      expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );
});

describe("a post's window, its subscription ended", () => {
  it("leaves no unmade words while the login is loaded anew", async () => {
    const window = present(WINDOWS[2]);
    const { card, hass } = await opened(window, {});
    const frames = framesOf(card, window);
    hass.connection.last("aula_connect/post/subscribe").callback({ ended: true });
    await settled(card);
    hass.connection.reloaded(String(EVERY[0]?.entry_id));
    await settled(card);
    await settled(card);
    const views = frames.stop();
    expect(badWords(views)).toEqual([]);
  });
});

describe("the connection lost again while Aula Connect makes a change ready", () => {
  it.each(EACH)(
    "%s: asks nothing while disconnected, and asks again once connected, older by the time gone",
    async (_name, window) => {
      const answers: unknown[] = [{ status: "preparing" }];
      const { card, hass } = await opened(
        window,
        lostAnswer(window, () => answers.shift() ?? { status: "done", result: {} }),
      );
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      await settled(card);
      expect(sentOf(hass, "request/get")).toHaveLength(1);
      hass.connection.emit("disconnected");
      await settled(card);
      await vi.advanceTimersByTimeAsync(60_000);
      await settled(card);
      expect(sentOf(hass, "request/get")).toHaveLength(1);
      expect(offered(card, window)).toBe(false);
      hass.connection.emit("ready");
      await settled(card);
      await vi.advanceTimersByTimeAsync(1_000);
      await settled(card);
      const asks = sentOf(hass, "request/get");
      expect(asks).toHaveLength(2);
      expect(Number(asks[1]?.age)).toBeGreaterThanOrEqual(60);
      const views = frames.stop();
      clean(views);
      expect(offeredAgain(views)).toEqual([]);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );

  it.each(EACH)(
    "%s: a slow change whose answer is lost with the connection waits for it, then asks",
    async (_name, window) => {
      const answer = held();
      const { card, hass } = await opened(window, {
        [`aula_connect/${window.command}`]: () => answer.promise,
        "aula_connect/request/get": () => ({ status: "done", result: {} }),
      });
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      hass.connection.emit("disconnected");
      await settled(card);
      expect(offered(card, window)).toBe(false);
      answer.reject(lostCommand());
      await settled(card);
      await vi.advanceTimersByTimeAsync(30_000);
      await settled(card);
      expect(sentOf(hass, "request/get")).toHaveLength(0);
      hass.connection.emit("ready");
      await settled(card);
      await settled(card);
      expect(sentOf(hass, "request/get")).toHaveLength(1);
      const views = frames.stop();
      clean(views);
      expect(offeredAgain(views)).toEqual([]);
    },
  );
});

describe("a tap Aula Connect still sends", () => {
  it.each(EACH)(
    "%s: is held, not offered again, while its listed change is being sent",
    async (_name, window) => {
      const { card, hass } = await opened(
        window,
        lostAnswer(window, () => ({
          status: "unsettled",
          unsettled_id: "u-own",
          same: true,
          change: "sending",
        })),
      );
      const frames = framesOf(card, window);
      await tap(card, ...window.send);
      hass.connection
        .last("aula_connect/unsettled/subscribe")
        .callback(listing({ id: "u-own", command: window.command, status: "sending" }));
      await settled(card);
      const views = frames.stop();
      expect(badWords(views)).toEqual([]);
      expect(blanks(views)).toEqual([]);
      expect(offered(card, window)).toBe(false);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );
});
