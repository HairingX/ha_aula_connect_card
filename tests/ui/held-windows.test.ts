import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child, UnsettledChange } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { sickChange } from "../../src/ui/aula-changes.ts";
import type { AulaChange } from "../../src/ui/ledger.ts";
import { recordsFor } from "../../src/ui/records.ts";
import type { FakeHass } from "../fake-hass.ts";
import {
  ALBUM,
  ALBUMS,
  EVERY_UNREAD,
  MESSAGE_THREADS,
  notificationItems,
  POSTS,
  REQUESTS,
  THREAD_MESSAGES,
  THREADS,
  todayOf,
  VACATIONS,
} from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { checks, outcomes, sentOf, unconfirmed, type Outcome } from "./outcome-helpers.ts";
import { type Commands, usePresenceTests } from "./presence-helpers.ts";
import { listedChange } from "../fixtures/unsettled.ts";

usePresenceTests();

const PRESENCE = "aula-connect-presence-card";
const PRIMARY = "dialog .window-actions .filled-button";
const CHECK = "dialog .check-again button";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const EVERY: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages", "event_answers", "clear_notifications"],
}));

/** Each child's day, Oskar reported sick today, or Ida too where `ida` says so. */
function sickToday(ida = false) {
  return (child: Child): Record<string, unknown> => ({
    ...todayOf(child),
    sick: {
      route: "aula",
      today: child.child_id === OSKAR.child_id || ida,
      since: null,
      wrote_yesterday: false,
    },
  });
}

const ABSENCE: Commands = {
  "aula_connect/vacation_requests": (message) =>
    message.child_id === OSKAR.child_id ? REQUESTS : { requests: [] },
  "aula_connect/vacations": (message) =>
    message.child_id === OSKAR.child_id ? VACATIONS : { vacations: [] },
  "aula_connect/sick/report": () => ({ route: "aula" }),
  "aula_connect/sick/undo": () => ({ route: "aula" }),
  "aula_connect/threads": () => THREADS,
  "aula_connect/message/reply": () => null,
  "aula_connect/check": checks(["unknown"]),
};

/** How the windows' changes are answered; a test that changes it sets it back. */
let refused: Outcome = "lost";

/** What reading a change back finds. */
type Found = "done" | "unknown";

/** A tap: what it taps, and the text it has where several match. */
type Tap = readonly [string, string?];

/** A window that sends a change in Aula, its answer lost on the way. */
interface Held {
  readonly name: string;
  /** Mounts the card, the change's command losing its answer, and reading it back finding `found`. */
  readonly mount: (found: Found) => Promise<{ card: Card; hass: FakeHass }>;
  /** Opens the window. */
  readonly open: readonly Tap[];
  /** Opens the window again after its X, where not as `open` does. */
  readonly again?: readonly Tap[];
  /** Fills in what the change is of, each time the window is opened. */
  readonly fill?: (card: Card) => Promise<void>;
  /** Chooses in the window, the first time only. */
  readonly choose?: readonly Tap[];
  /** The button that sends the change. */
  readonly send: Tap;
  /** The change's command, without `aula_connect/`. */
  readonly command: string;
  /** Fills in other inputs after the change is sent, and whether what they send clashes with it. */
  readonly differ?: { readonly fill: (card: Card) => Promise<void>; readonly clashes: boolean };
}

function absence(change: string, config: Record<string, unknown> = {}, today = sickToday()) {
  return (found: Found) =>
    mount(PRESENCE, "thu-1000", {
      tab: "absence",
      config,
      today,
      commands: {
        ...ABSENCE,
        [`aula_connect/${change}`]: outcomes([refused]),
        "aula_connect/check": checks([found]),
      },
    });
}

function week(change: string) {
  return (found: Found) =>
    mount("aula-connect-week-card", "thu-1930-meeting", {
      children: EVERY,
      config: { children: [IDA.child_id] },
      commands: {
        [`aula_connect/${change}`]: outcomes([refused]),
        "aula_connect/check": checks([found]),
      },
    });
}

function messages(found: Found) {
  return mount("aula-connect-messages-card", "thu-1000", {
    children: EVERY,
    commands: {
      "aula_connect/messages/subscribe": () => MESSAGE_THREADS,
      "aula_connect/thread": () => THREAD_MESSAGES,
      "aula_connect/thread/reply": outcomes([refused]),
      "aula_connect/thread/read": outcomes([refused]),
      "aula_connect/check": checks([found]),
    },
  });
}

const MEETING = ['.focus-day [data-block="timetable"] .more'] as const;

const WINDOWS: readonly Held[] = [
  {
    name: "the window that takes a sick report back",
    mount: absence("sick/undo"),
    open: [[".family-row .text-button", "Fortryd"]],
    send: [PRIMARY, "Fortryd sygemeldingen"],
    command: "sick/undo",
  },
  {
    name: "the sick window, its report",
    mount: absence("sick/report", { sick_write: false }),
    open: [['[data-detail="sick"]'], ["dialog .face-choice", "Ida"]],
    send: [PRIMARY, "Meld syg i dag"],
    command: "sick/report",
  },
  {
    name: "the sick window, its message",
    mount: absence("message/reply", { vacation: false }),
    open: [['[data-detail="sick"]'], ["dialog .face-choice", "Oskar"]],
    send: [PRIMARY, "Send besked"],
    command: "message/reply",
  },
  {
    name: "the sick window, its report taken back",
    mount: absence("sick/undo", { vacation: false }),
    open: [['[data-detail="sick"]'], ["dialog .face-choice", "Oskar"]],
    send: ["dialog .done-line .text-button", "Fortryd sygemeldingen"],
    command: "sick/undo",
  },
  {
    name: "the window that registers a vacation",
    mount: absence("vacation/add", { sick: false }),
    open: [['[data-detail="vacation-add"]']],
    fill: (card) => type(card, 'dialog input[type="date"]', "2026-11-02"),
    send: [PRIMARY, "Meld ferie/fri"],
    command: "vacation/add",
    differ: {
      fill: (card) => type(card, 'dialog input[type="date"]', "2026-11-09"),
      clashes: false,
    },
  },
  {
    name: "the window that deletes a vacation",
    mount: absence("vacation/delete"),
    open: [['.family-row [data-detail^="vacation|"]']],
    send: ["dialog .filled-button.danger"],
    command: "vacation/delete",
  },
  {
    name: "the window that answers a vacation request",
    mount: absence("vacation_request/answer"),
    open: [[".family-row", "Juleferie"]],
    fill: async (card) => {
      for (const day of all(card, "dialog .answer-day .choice:nth-child(2)"))
        if (day instanceof HTMLButtonElement) day.click();
      await settled(card);
    },
    send: [PRIMARY, "Send svar"],
    command: "vacation_request/answer",
    differ: {
      fill: async (card) => {
        for (const day of all(card, "dialog .answer-day .choice:nth-child(1)"))
          if (day instanceof HTMLButtonElement) day.click();
        await settled(card);
      },
      clashes: true,
    },
  },
  {
    name: "the window that answers an invitation",
    mount: week("event/answer"),
    open: [MEETING, ['.opens[data-detail$="|4712"]']],
    again: [['.opens[data-detail$="|4712"]']],
    choose: [['[aria-labelledby="answer-choice"] .choice', "Deltager ikke"]],
    send: ["dialog .event-act .window-actions .filled-button"],
    command: "event/answer",
    differ: {
      fill: (card) => tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager"),
      clashes: true,
    },
  },
  {
    name: "the window that moves a meeting's time",
    mount: week("meeting/move"),
    open: [MEETING, ['.opens[data-detail$="|4711"]']],
    again: [['.opens[data-detail$="|4711"]']],
    choose: [
      ["dialog .event-act .filled-button.tonal", "Skift tidspunkt"],
      ['[aria-labelledby="meeting-times"] .choice'],
    ],
    send: ["dialog .event-act .window-actions .filled-button"],
    command: "meeting/move",
    differ: {
      fill: (card) => tap(card, '[aria-labelledby="meeting-times"] .choice:last-child'),
      clashes: true,
    },
  },
  {
    name: "the window that declines a meeting",
    mount: week("meeting/decline"),
    open: [MEETING, ['.opens[data-detail$="|4711"]']],
    again: [['.opens[data-detail$="|4711"]']],
    choose: [["dialog .event-act .text-button", "Afslå samtalen"]],
    send: ["dialog .event-act .filled-button.danger"],
    command: "meeting/decline",
  },
  {
    name: "a thread's window, its reply",
    mount: messages,
    open: [['[data-detail="thread|601"]']],
    choose: [],
    fill: async (card) => {
      if (all(card, "dialog .msg-input:not([disabled])").length > 0)
        await type(card, "dialog .msg-input", "Tak, vi husker det.");
    },
    send: ["dialog .window-actions .filled-button", "Send svar til alle"],
    command: "thread/reply",
    differ: {
      fill: (card) => type(card, "dialog .msg-input", "Og hun har regntøj med."),
      clashes: false,
    },
  },
  {
    name: "a thread's window, its read mark",
    mount: messages,
    open: [['[data-detail="thread|601"]']],
    send: ["dialog .window-actions .filled-button", "Markér som læst"],
    command: "thread/read",
  },
  {
    name: "a post's window",
    mount: (found) =>
      mount("aula-connect-news-card", "thu-1000", {
        children: EVERY,
        commands: {
          "aula_connect/posts/subscribe": () => POSTS,
          "aula_connect/post/seen": outcomes([refused]),
          "aula_connect/check": checks([found]),
        },
      }),
    open: [['[data-detail="post|9001"]']],
    send: [PRIMARY],
    command: "post/seen",
  },
  {
    name: "an album's window",
    mount: (found) =>
      mount("aula-connect-gallery-card", "thu-1000", {
        children: EVERY,
        commands: {
          "aula_connect/albums/subscribe": () => ALBUMS,
          "aula_connect/album": () => ALBUM,
          "aula_connect/album/seen": outcomes([refused]),
          "aula_connect/check": checks([found]),
        },
      }),
    open: [['[data-detail="album|701"]']],
    send: [PRIMARY, "Markér som set"],
    command: "album/seen",
  },
  {
    name: "the window that clears notifications",
    mount: (found) => {
      history.replaceState(null, "", "/aula/notifikationer?omraade=galleri");
      return mount("aula-connect-notifications-card", "thu-1000", {
        children: EVERY,
        commands: {
          "aula_connect/unread/subscribe": () => EVERY_UNREAD,
          "aula_connect/notifications/items": notificationItems,
          "aula_connect/notifications/clear": outcomes([refused]),
          "aula_connect/check": checks([found]),
        },
      });
    },
    open: [[".notif-clear button"]],
    send: [PRIMARY],
    command: "notifications/clear",
  },
];

/**
 * Sends `window`'s change, its answer lost, closes the window by its X and opens it again, or
 * leaves it ten minutes without a touch, and taps every button there that sends; returns what
 * went otherwise than the change held.
 */
async function heldAfter(window: Held, close: "x" | "idle"): Promise<string[]> {
  const wrong: string[] = [];
  const say = (what: string): void => {
    wrong.push(`${window.name}, closed by ${close}: ${what}`);
  };
  const { card, hass } = await window.mount("unknown");
  for (const [selector, text] of window.open) await tap(card, selector, text);
  await window.fill?.(card);
  for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
  await tap(card, ...window.send);
  if (sentOf(hass, window.command).length !== 1) say("not sent once");
  if (!texts(card, CHECK).includes("Tjek igen")) say("no Tjek igen once sent");
  if (close === "x") {
    await tap(card, "dialog .detail-close");
    if (windowText(card) !== "") say("not closed");
    for (const [selector, text] of window.again ?? window.open) await tap(card, selector, text);
    await window.fill?.(card);
  } else {
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    if (windowText(card) === "") say("closed while its change may have gone");
  }
  if (!texts(card, CHECK).includes("Tjek igen")) say("no Tjek igen afterwards");
  for (const button of all(card, window.send[0]))
    if (button instanceof HTMLButtonElement && !button.disabled) button.click();
  await settled(card);
  if (sentOf(hass, window.command).length !== 1) say("sent again");
  return wrong;
}

describe("every window that sends a change in Aula, its answer lost, opened anew", () => {
  it.each(WINDOWS.map((window) => [window.name, window] as const))(
    "%s: holds the change, with Tjek igen, opened anew after its X and open after ten minutes without a touch",
    async (_name, window) => {
      const wrong = await heldAfter(window, "x");
      unmountAll();
      history.replaceState(null, "", location.pathname);
      wrong.push(...(await heldAfter(window, "idle")));
      expect(wrong).toEqual([]);
    },
  );
});

/** Sends `window`'s change, its answer lost, closes the window by its X and opens it again. */
async function reopened(window: Held, found: Found): Promise<{ card: Card; hass: FakeHass }> {
  const mounted = await window.mount(found);
  const { card } = mounted;
  for (const [selector, text] of window.open) await tap(card, selector, text);
  await window.fill?.(card);
  for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
  await tap(card, ...window.send);
  await tap(card, "dialog .detail-close");
  for (const [selector, text] of window.again ?? window.open) await tap(card, selector, text);
  await window.fill?.(card);
  return mounted;
}

describe("Tjek igen of every window that sends a change in Aula, opened anew", () => {
  it.each(WINDOWS.map((window) => [window.name, window] as const))(
    "%s: settles the change it finds done, and offers it no more",
    async (_name, window) => {
      const { card, hass } = await reopened(window, "done");
      await tap(card, CHECK);
      expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
      expect(texts(card, CHECK)).toEqual([]);
      for (const button of all(card, window.send[0]))
        if (button instanceof HTMLButtonElement && !button.disabled) button.click();
      await settled(card);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );
});

/** Sends `window`'s change, its answer lost, and returns it as the ledger holds it. */
async function ownChange(window: Held): Promise<AulaChange> {
  const { card, hass } = await window.mount("unknown");
  for (const [selector, text] of window.open) await tap(card, selector, text);
  await window.fill?.(card);
  for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
  await tap(card, ...window.send);
  const [own] = recordsFor(hass.connection).aula.entries();
  unmountAll();
  history.replaceState(null, "", location.pathname);
  if (own === undefined) throw new Error(`${window.name} held nothing`);
  return own;
}

const OTHER = "En anden ændring i Aula";

/**
 * Another change than `own`, sent with other arguments: one that changes the same in Aula where
 * `clashes`, else one that changes something else.
 */
function another(own: AulaChange, clashes: boolean): AulaChange {
  return {
    action: own.action,
    entryId: own.entryId,
    childId: own.childId,
    message: { ...own.message, other: true },
    same: `${own.same}|other`,
    clash: clashes
      ? own.clash
      : own.clash.map((clash) => ({ ...clash, key: `${clash.key}|other` })),
    words: () => OTHER,
    opens: own.opens,
  };
}

/** Mounts `window`'s card with `other` held, its answer lost, and opens the window. */
async function besideHeld(
  window: Held,
  other: AulaChange,
): Promise<{ card: Card; hass: FakeHass }> {
  const mounted = await window.mount("done");
  const { card, hass } = mounted;
  const { aula } = recordsFor(hass.connection);
  aula.settle(aula.begin([other]), unconfirmed(other.message));
  for (const [selector, text] of window.open) await tap(card, selector, text);
  await window.fill?.(card);
  for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
  return mounted;
}

function sendOn(card: Card, window: Held): boolean {
  return all(card, window.send[0]).some(
    (button) =>
      button instanceof HTMLButtonElement &&
      !button.disabled &&
      (window.send[1] === undefined || button.textContent.includes(window.send[1])),
  );
}

describe("every window that sends a change in Aula, beside another change held", () => {
  it.each(WINDOWS.map((window) => [window.name, window] as const))(
    "%s: is held back by a change that clashes, named in its words, and is not done when that is found done",
    async (_name, window) => {
      const other = another(await ownChange(window), true);
      const { card, hass } = await besideHeld(window, other);
      expect(windowText(card)).toContain(OTHER);
      expect(sendOn(card, window)).toBe(false);
      await tap(card, CHECK);
      expect(sentOf(hass, "check")).toMatchObject([{ other: true }]);
      expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
      expect(windowText(card)).not.toContain(OTHER);
      expect(sendOn(card, window)).toBe(true);
      expect(sentOf(hass, window.command)).toEqual([]);
    },
  );

  it.each(WINDOWS.map((window) => [window.name, window] as const))(
    "%s: is free beside a change that changes something else",
    async (_name, window) => {
      const other = another(await ownChange(window), false);
      const { card, hass } = await besideHeld(window, other);
      expect(windowText(card)).not.toContain(OTHER);
      expect(texts(card, CHECK)).toEqual([]);
      await tap(card, ...window.send);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );
});

describe("every window with inputs, its change's answer lost and other inputs filled in", () => {
  const differing = WINDOWS.flatMap((window) =>
    window.differ === undefined ? [] : [[window.name, window, window.differ] as const],
  );
  it.each(differing)(
    "%s: holds back what clashes with the change sent, and sends what does not",
    async (_name, window, differ) => {
      const { card, hass } = await window.mount("unknown");
      for (const [selector, text] of window.open) await tap(card, selector, text);
      await window.fill?.(card);
      for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
      await tap(card, ...window.send);
      await differ.fill(card);
      if (differ.clashes) {
        expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
        expect(windowText(card)).toContain("Det kan ikke ses, om dette gik igennem");
        expect(sendOn(card, window)).toBe(false);
      } else {
        expect(sendOn(card, window)).toBe(true);
        await tap(card, ...window.send);
        expect(sentOf(hass, window.command)).toHaveLength(2);
      }
    },
  );
});

// Sends the child's day anew, as Aula Connect does once it read the overview again.
async function pushToday(card: Card, hass: FakeHass, child: Child, ida: boolean): Promise<void> {
  for (const sub of hass.connection.subscriptions)
    if (
      sub.message.type === "aula_connect/today/subscribe" &&
      sub.message.child_id === child.child_id
    )
      sub.callback(sickToday(ida)(child));
  await settled(card);
}

function fravaer(commands: Commands, config: Record<string, unknown>) {
  return mount(PRESENCE, "thu-1000", {
    tab: "absence",
    config,
    today: sickToday(),
    commands: { ...ABSENCE, ...commands },
  });
}

describe("a change in Aula that may have gone outlives its window", () => {
  it("sends a sick message whose answer could not be seen once, though the window is opened anew", async () => {
    const { card, hass } = await fravaer(
      { "aula_connect/message/reply": outcomes(["unknown"]) },
      { vacation: false },
    );
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    await pushToday(card, hass, IDA, true);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    expect(find(card, PRIMARY, "Send besked").disabled).toBe(true);
    expect(sentOf(hass, "message/reply")).toHaveLength(1);
  });

  it("sends a sick report lost on the connection once, though the window is opened anew", async () => {
    const { card, hass } = await fravaer(
      { "aula_connect/sick/report": outcomes(["lost"]) },
      { vacation: false, sick_write: false },
    );
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    expect(find(card, PRIMARY, "Meld syg i dag").disabled).toBe(true);
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    expect(sentOf(hass, "sick/report")).toHaveLength(1);
  });

  it("registers a vacation lost on the connection once, though the window is opened anew", async () => {
    const { card, hass } = await fravaer(
      { "aula_connect/vacation/add": outcomes(["lost"]) },
      { sick: false },
    );
    await tap(card, '[data-detail="vacation-add"]');
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await tap(card, PRIMARY, "Meld ferie/fri");
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="vacation-add"]');
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    expect(find(card, PRIMARY, "Meld ferie/fri").disabled).toBe(true);
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    expect(sentOf(hass, "vacation/add")).toHaveLength(1);
  });

  it("keeps the window of a sick message that may have gone open after ten minutes without a touch", async () => {
    const { card, hass } = await fravaer(
      { "aula_connect/message/reply": outcomes(["unknown"]) },
      { vacation: false },
    );
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    await pushToday(card, hass, IDA, true);
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    await tap(card, CHECK);
    expect(sentOf(hass, "check")).toMatchObject([
      { change: "message/reply", thread_id: 501, child_id: IDA.child_id },
    ]);
  });
});

describe("Tjek igen of a window opened anew", () => {
  async function reopened(found: "done" | "not_done") {
    const mounted = await fravaer(
      {
        "aula_connect/sick/report": outcomes(["lost", "ok"]),
        "aula_connect/check": checks([found]),
      },
      { vacation: false, sick_write: false },
    );
    const { card } = mounted;
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, CHECK);
    return mounted;
  }

  it("settles the change found done, and says it is done", async () => {
    const { card, hass } = await reopened("done");
    expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
    expect(windowText(card)).toContain("Ida er meldt syg");
    expect(texts(card, CHECK)).toEqual([]);
  });

  it("settles the change found not done, and offers it again", async () => {
    const { card, hass } = await reopened("not_done");
    expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(sentOf(hass, "sick/report")).toHaveLength(2);
  });
});

describe("a change in Aula held by the ledger", () => {
  it("holds a window opened anew while the change sent from it before is on its way", async () => {
    const { card, hass } = await fravaer(
      { "aula_connect/sick/report": () => new Promise(() => undefined) },
      { vacation: false, sick_write: false },
    );
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    expect(find(card, PRIMARY, "Meld syg i dag").disabled).toBe(true);
    expect(sentOf(hass, "sick/report")).toHaveLength(1);
  });

  it("lets a window go once what it held is settled elsewhere, offering the change again", async () => {
    const { card, hass } = await fravaer(
      { "aula_connect/sick/report": outcomes(["lost", "ok"]) },
      { vacation: false, sick_write: false },
    );
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    const [report] = sentOf(hass, "sick/report");
    recordsFor(hass.connection).aula.settled({ type: "aula_connect/sick/report", ...report });
    await settled(card);
    expect(texts(card, CHECK)).toEqual([]);
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(sentOf(hass, "sick/report")).toHaveLength(2);
  });

  it("holds back taking a report back while the report may have gone", async () => {
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      today: sickToday(),
      commands: ABSENCE,
    });
    const { aula } = recordsFor(hass.connection);
    const entry = EVERY.find((child) => child.child_id === OSKAR.child_id) ?? OSKAR;
    aula.settle(
      aula.begin([sickChange("sick/report", entry, "2026-10-29", "Oskar")]),
      unconfirmed({ type: "aula_connect/sick/report", entry_id: entry.entry_id, child_id: 1002 }),
    );
    await tap(card, ".family-row .text-button", "Fortryd");
    expect(find(card, PRIMARY, "Fortryd sygemeldingen").disabled).toBe(true);
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    expect(root(card).querySelector("dialog")).not.toBeNull();
  });
});

/** Returns `own` as Aula Connect lists a change not settled, sent from another device. */
function listedOf(own: AulaChange): UnsettledChange {
  const { type, ...args } = own.message;
  return listedChange({
    id: "u-1",
    change: type.replace(/^aula_connect\//, ""),
    arguments: args,
    ...(own.children && { children: own.children }),
    sent: "2026-10-29T08:00:00+00:00",
    status: "unknown",
  });
}

// A window holding its own change shows it in place of the choices that lead to it.
async function chooseWhereOffered(card: Card, window: Held): Promise<void> {
  for (const [selector, text] of window.choose ?? [])
    if (all(card, selector).some((each) => text === undefined || each.textContent.includes(text)))
      await tap(card, selector, text);
}

/** Sends `listed` by every subscription of the changes not settled, as Aula Connect does. */
async function pushListed(card: Card, hass: FakeHass, listed: readonly UnsettledChange[]) {
  for (const sub of hass.connection.subscriptions)
    if (sub.message.type === "aula_connect/unsettled/subscribe") sub.callback({ changes: listed });
  await settled(card);
}

describe("every window that sends a change in Aula, the change listed by Aula Connect", () => {
  it.each(WINDOWS.map((window) => [window.name, window] as const))(
    "%s: holds it after a reload, sent from anywhere, and reads it back by its id",
    async (_name, window) => {
      const listed = listedOf(await ownChange(window));
      const { card, hass } = await window.mount("done");
      await pushListed(card, hass, [listed]);
      for (const [selector, text] of window.open) await tap(card, selector, text);
      await window.fill?.(card);
      await chooseWhereOffered(card, window);
      expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
      expect(sendOn(card, window)).toBe(false);
      await tap(card, CHECK);
      expect(sentOf(hass, "check")).toEqual([
        { type: "aula_connect/check", entry_id: listed.arguments.entry_id, unsettled_id: "u-1" },
      ]);
      for (const button of all(card, window.send[0]))
        if (button instanceof HTMLButtonElement && !button.disabled) button.click();
      await settled(card);
      expect(sentOf(hass, window.command)).toEqual([]);
    },
  );

  it.each(WINDOWS.map((window) => [window.name, window] as const))(
    "%s: holds it opened from the overview's list, filled with it",
    async (_name, window) => {
      const own = await ownChange(window);
      const { card, hass } = await window.mount("unknown");
      const { aula } = recordsFor(hass.connection);
      aula.settle(aula.begin([own]), unconfirmed(own.message));
      history.replaceState(null, "", "/aula/aula");
      const overview = document.createElement("aula-connect-overview-card") as Card;
      overview.setConfig({ type: "custom:aula-connect-overview-card" });
      overview.hass = hass;
      document.body.append(overview);
      await settled(overview);
      await tap(overview, ".aula-pending .family-open");
      await settled(card);
      for (const [selector, text] of windowText(card) === "" ? (window.again ?? window.open) : [])
        await tap(card, selector, text);
      await chooseWhereOffered(card, window);
      expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
      expect(sendOn(card, window)).toBe(false);
    },
  );
});

/** Opens `window`, sends its change, its answer `outcome`, and returns the card. */
async function sentAs(window: Held, outcome: Outcome) {
  refused = outcome;
  try {
    const mounted = await window.mount("unknown");
    const { card } = mounted;
    for (const [selector, text] of window.open) await tap(card, selector, text);
    await window.fill?.(card);
    for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
    await tap(card, ...window.send);
    return mounted;
  } finally {
    refused = "lost";
  }
}

describe("every window that sends a change in Aula, refused by Aula Connect", () => {
  it.each(WINDOWS.map((window) => [window.name, window] as const))(
    "%s: holds a change refused as the same is not settled, with Tjek igen, never offering it again",
    async (_name, window) => {
      const { card, hass } = await sentAs(window, "unsettled");
      expect(windowText(card)).toContain(
        "Den samme ændring er sendt før, og det kan endnu ikke ses, om den gik igennem.",
      );
      expect(all(card, 'dialog .alert.error[role="alert"]')).toEqual([]);
      expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
      expect(sendOn(card, window)).toBe(false);
      expect(sentOf(hass, window.command)).toHaveLength(1);
    },
  );

  it.each(WINDOWS.map((window) => [window.name, window] as const))(
    "%s: offers a change refused unsent again, saying nothing was sent",
    async (_name, window) => {
      const { card, hass } = await sentAs(window, "not_written");
      expect(windowText(card)).toContain(
        "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen.",
      );
      expect(texts(card, CHECK)).toEqual([]);
      expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
      // Offered again by its own name, or as sent again.
      expect(
        all(card, window.send[0]).some(
          (button) => button instanceof HTMLButtonElement && !button.disabled,
        ),
      ).toBe(true);
    },
  );
});
