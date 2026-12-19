import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectPresenceCard } from "../../src/cards/presence-card.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { infoAnswer, present, type FakeHass } from "../fake-hass.ts";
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
import { all, mount as mountCard, type Card, type MountOptions } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { CONTRACT } from "../contract.ts";
import { listing, type ListedFields } from "../fixtures/listed.ts";
import { checks, outcomes, sentOf, type Outcome } from "./outcome-helpers.ts";
import { type Commands, usePresenceTests } from "./presence-helpers.ts";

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
      sick_today: child.child_id === OSKAR.child_id || ida,
      since: null,
      wrote_yesterday: false,
    },
  });
}

const ABSENCE: Commands = {
  "aula_connect/vacation_request/list": (message) =>
    message.child_id === OSKAR.child_id ? REQUESTS : { vacation_requests: [] },
  "aula_connect/vacation/list": (message) =>
    message.child_id === OSKAR.child_id ? VACATIONS : { vacations: [] },
  "aula_connect/sick/report": () => ({ route: "aula" }),
  "aula_connect/sick/undo": () => ({ route: "aula" }),
  "aula_connect/child/thread/list": () => THREADS,
  "aula_connect/thread/reply": () => null,
  "aula_connect/unsettled/check": checks(["unknown"]),
};

/** What `aula_connect/info` answers where a test tells it; the contract's API otherwise. */
let told: (() => unknown) | undefined;

/** Mounts a card as the fixtures do, `aula_connect/info` answered as `told` says. */
function mount(tag: string, scenario: string, options: MountOptions = {}) {
  return mountCard(tag, scenario, { ...options, ...(told === undefined ? {} : { info: told }) });
}

/** What Aula Connect answers of a tap whose answer was lost; a test that changes it sets it back. */
let request: Record<string, unknown> = { status: "preparing" };

/** Answers `aula_connect/request` with what `request` says now. */
const REQUEST: Commands = { "aula_connect/request/get": () => request };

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
  /** A listed change that concerns the window, where it shows one; the id is the tests'. */
  readonly listed?: Omit<ListedFields, "id">;
  /** The button beside the one that sends, which closes the window or the part it is in. */
  readonly cancel?: string;
}

function absence(change: string, config: Record<string, unknown> = {}, today = sickToday()) {
  return (found: Found) =>
    mount(PRESENCE, "thu-1000", {
      tab: "absence",
      config,
      today,
      commands: {
        ...ABSENCE,
        ...REQUEST,
        [`aula_connect/${change}`]: outcomes([refused]),
        "aula_connect/unsettled/check": checks([found]),
      },
    });
}

function week(change: string) {
  return (found: Found) =>
    mount("aula-connect-week-card", "thu-1930-meeting", {
      children: EVERY,
      config: { children: [IDA.child_id] },
      commands: {
        ...REQUEST,
        [`aula_connect/${change}`]: outcomes([refused]),
        "aula_connect/unsettled/check": checks([found]),
      },
    });
}

function messages(found: Found) {
  return mount("aula-connect-messages-card", "thu-1000", {
    children: EVERY,
    commands: {
      ...REQUEST,
      "aula_connect/thread/subscribe": () => MESSAGE_THREADS,
      "aula_connect/thread/get": () => THREAD_MESSAGES,
      "aula_connect/thread/reply": outcomes([refused]),
      "aula_connect/thread/mark_read": outcomes([refused]),
      "aula_connect/unsettled/check": checks([found]),
    },
  });
}

/** The fixtures' Thursday, as a listed change of a child's day tells it. */
const TODAY = { from: "2026-10-29", to: "2026-10-29" };

const CANCEL = "dialog .window-actions:not(.check-again) .text-button";
const EVENT_CANCEL = "dialog .event-act .window-actions:not(.check-again) .text-button";

const MEETING = ['.focus-day [data-block="timetable"] .more'] as const;

const WINDOWS: readonly Held[] = [
  {
    name: "the window that takes a sick report back",
    mount: absence("sick/undo"),
    open: [[".family-row .text-button", "Fortryd"]],
    send: [PRIMARY, "Fortryd sygemeldingen"],
    command: "sick/undo",
    cancel: CANCEL,
    listed: { command: "sick/report", children: [OSKAR.child_id], about: TODAY },
  },
  {
    name: "the sick window, its report",
    mount: absence("sick/report", { sick_write: false }),
    open: [['[data-detail="sick"]'], ["dialog .face-choice", "Ida"]],
    send: [PRIMARY, "Meld syg i dag"],
    command: "sick/report",
    cancel: CANCEL,
    listed: { command: "sick/undo", children: [IDA.child_id], about: TODAY },
  },
  {
    name: "the sick window, its message",
    mount: absence("thread/reply", { vacation: false }),
    open: [['[data-detail="sick"]'], ["dialog .face-choice", "Oskar"]],
    send: [PRIMARY, "Send besked"],
    command: "thread/reply",
    listed: { command: "sick/undo", children: [OSKAR.child_id], about: TODAY },
  },
  {
    name: "the sick window, its report taken back",
    mount: absence("sick/undo", { vacation: false }),
    open: [['[data-detail="sick"]'], ["dialog .face-choice", "Oskar"]],
    send: ["dialog .done-line .text-button", "Fortryd sygemeldingen"],
    command: "sick/undo",
    cancel: CANCEL,
  },
  {
    name: "the window that registers a vacation",
    mount: absence("vacation/create", { sick: false }),
    open: [['[data-detail="vacation-add"]']],
    fill: (card) => type(card, 'dialog input[type="date"]', "2026-11-02"),
    send: [PRIMARY, "Meld ferie/fri"],
    command: "vacation/create",
    cancel: CANCEL,
    listed: {
      command: "vacation/delete",
      children: [IDA.child_id],
      about: { from: "2026-11-02", to: "2026-11-03" },
    },
  },
  {
    name: "the window that deletes a vacation",
    mount: absence("vacation/delete"),
    open: [['.family-row [data-detail^="vacation|"]']],
    send: ["dialog .filled-button.danger"],
    command: "vacation/delete",
    cancel: CANCEL,
    listed: { command: "vacation/create", children: [OSKAR.child_id] },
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
    cancel: CANCEL,
    listed: {
      command: "vacation_request/answer",
      children: [OSKAR.child_id],
      about: { from: null, to: null, request_id: 91 },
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
    listed: { command: "event/answer", about: { from: null, to: null, event_id: 4712 } },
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
    cancel: EVENT_CANCEL,
    listed: {
      command: "meeting/book",
      children: [IDA.child_id],
      about: { from: null, to: null, event_id: 4711 },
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
    listed: {
      command: "meeting/move",
      children: [IDA.child_id],
      about: { from: null, to: null, event_id: 4711 },
    },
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
    listed: { command: "thread/mark_read", about: { from: null, to: null, thread_id: 601 } },
  },
  {
    name: "a thread's window, its read mark",
    mount: messages,
    open: [['[data-detail="thread|601"]']],
    send: ["dialog .window-actions .filled-button", "Markér som læst"],
    command: "thread/mark_read",
    listed: { command: "thread/mark_unread", about: { from: null, to: null, thread_id: 601 } },
  },
  {
    name: "a post's window",
    mount: (found) =>
      mount("aula-connect-news-card", "thu-1000", {
        children: EVERY,
        commands: {
          ...REQUEST,
          "aula_connect/post/subscribe": () => POSTS,
          "aula_connect/post/mark_seen": outcomes([refused]),
          "aula_connect/unsettled/check": checks([found]),
        },
      }),
    open: [['[data-detail="post|9001"]']],
    send: [PRIMARY],
    command: "post/mark_seen",
    listed: { command: "post/mark_seen", about: { from: null, to: null, post_id: 9001 } },
  },
  {
    name: "an album's window",
    mount: (found) =>
      mount("aula-connect-gallery-card", "thu-1000", {
        children: EVERY,
        commands: {
          ...REQUEST,
          "aula_connect/album/subscribe": () => ALBUMS,
          "aula_connect/album/get": () => ALBUM,
          "aula_connect/album/mark_seen": outcomes([refused]),
          "aula_connect/unsettled/check": checks([found]),
        },
      }),
    open: [['[data-detail="album|701"]']],
    send: ["dialog .gallery-seen .text-button", "Markér som set"],
    command: "album/mark_seen",
    listed: { command: "album/mark_seen", about: { from: null, to: null, album_id: 701 } },
  },
  {
    name: "the window that clears notifications",
    mount: (found) => {
      history.replaceState(null, "", "/aula/notifications?area=pictures");
      return mount("aula-connect-notifications-card", "thu-1000", {
        children: EVERY,
        commands: {
          ...REQUEST,
          "aula_connect/unread/subscribe": () => EVERY_UNREAD,
          "aula_connect/notification/list": notificationItems,
          "aula_connect/notification/clear": outcomes([refused]),
          "aula_connect/unsettled/check": checks([found]),
        },
      });
    },
    open: [[".notif-clear button"]],
    send: [PRIMARY],
    command: "notification/clear",
    listed: { command: "notification/clear", about: { from: null, to: null, kind: null } },
  },
];

const OWN = "u-own";
const NOT_READY = "Ændringen nåede ikke frem til Aula Connect, så intet blev sendt. Prøv igen.";
const FORGOTTEN =
  "Det er for længe siden, så vi kan ikke længere se, om det gik igennem. Se efter i Aula, før du sender det igen.";
const OTHER = "u-other";

/** Opens `window` and fills it in, as it is before its change is sent. */
async function opened(window: Held, found: Found = "unknown") {
  const mounted = await window.mount(found);
  const { card } = mounted;
  for (const [selector, text] of window.open) await tap(card, selector, text);
  await window.fill?.(card);
  for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
  return mounted;
}

/** Opens `window` and sends its change, answered `outcome`. */
async function sentAs(window: Held, outcome: Outcome) {
  refused = outcome;
  try {
    const mounted = await opened(window);
    await tap(mounted.card, ...window.send);
    return mounted;
  } finally {
    refused = "lost";
  }
}

/** Mounts `window`'s card, Aula Connect telling the group `group` of its command and its listed change's. */
async function mountTold(window: Held, group: string) {
  const groups = { [window.command]: [group], [present(window.listed).command]: [group] };
  told = () => ({ ...infoAnswer(), change_groups: groups });
  try {
    return await window.mount("unknown");
  } finally {
    told = undefined;
  }
}

/** Returns a change group the API does not put `window`'s command in. */
function otherGroup(window: Held): string {
  const own = [window.command, present(window.listed).command].flatMap(
    (command) => CONTRACT.groups[command] ?? [],
  );
  return own.includes("post") ? "album" : "post";
}

/** Opens `window` on its mounted card, as a tap does, and chooses in it. */
async function openOn(card: Card, window: Held): Promise<void> {
  for (const [selector, text] of window.open) await tap(card, selector, text);
  await window.fill?.(card);
  for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
}

/** Sends what Aula Connect lists as not settled to the user's subscription. */
async function list(card: Card, hass: FakeHass, ...changes: ListedFields[]): Promise<void> {
  hass.connection.last("aula_connect/unsettled/subscribe").callback(listing(...changes));
  await settled(card);
}

function sendOn(card: Card, window: Held): boolean {
  return all(card, window.send[0]).some(
    (button) =>
      button instanceof HTMLButtonElement &&
      !button.disabled &&
      (window.send[1] === undefined || button.textContent.includes(window.send[1])),
  );
}

/** Tells whether the window offers its change again: by its own name, or as sent again. */
function offered(card: Card, window: Held): boolean {
  return (
    sendOn(card, window) ||
    all(card, window.send[0]).some(
      (button) =>
        button instanceof HTMLButtonElement &&
        !button.disabled &&
        button.textContent.includes("Send igen"),
    )
  );
}

/** Taps every button there that sends, and tells whether the change was sent again. */
async function sentAgain(card: Card, hass: FakeHass, window: Held): Promise<boolean> {
  for (const button of all(card, window.send[0]))
    if (button instanceof HTMLButtonElement && !button.disabled) button.click();
  await settled(card);
  return sentOf(hass, window.command).length > 1;
}

const EACH = WINDOWS.map((window) => [window.name, window] as const);

describe("every window that sends a change in Aula, its answer lost", () => {
  it.each(EACH)(
    "%s: sends the change with a key of its own, and asks Aula Connect what became of it",
    async (_name, window) => {
      const { card, hass } = await sentAs(window, "lost");
      const [sent] = hass.requests;
      expect(hass.requests).toEqual([
        { type: `aula_connect/${window.command}`, request: expect.any(String) as unknown },
      ]);
      expect(sentOf(hass, "request/get")).toEqual([
        {
          type: "aula_connect/request/get",
          request_key: sent?.request,
          age: expect.any(Number) as unknown,
        },
      ]);
      expect(sendOn(card, window)).toBe(false);
    },
  );

  it.each(EACH)(
    "%s: is done where Aula Connect answers that the change was done",
    async (_name, window) => {
      request = { status: "done", result: {} };
      try {
        const { card, hass } = await sentAs(window, "lost");
        expect(texts(card, CHECK)).toEqual([]);
        expect(await sentAgain(card, hass, window)).toBe(false);
      } finally {
        request = { status: "preparing" };
      }
    },
  );

  it.each(EACH)(
    "%s: offers the change again where Aula Connect never had it, saying nothing was sent",
    async (_name, window) => {
      request = { status: "not_sent" };
      try {
        const { card } = await sentAs(window, "lost");
        expect(texts(card, CHECK)).toEqual([]);
        expect(offered(card, window)).toBe(true);
        expect(windowText(card)).toContain(NOT_READY);
        expect(windowText(card)).not.toContain("forbindelsen til Home Assistant er afbrudt");
      } finally {
        request = { status: "preparing" };
      }
    },
  );

  it.each(EACH)(
    "%s: offers the change again where Aula Connect has forgotten the tap, saying to look in Aula first",
    async (_name, window) => {
      request = { status: "forgotten" };
      try {
        const { card } = await sentAs(window, "lost");
        expect(texts(card, CHECK)).toEqual([]);
        expect(offered(card, window)).toBe(true);
        expect(windowText(card)).toContain(FORGOTTEN);
        expect(windowText(card)).not.toContain("intet blev sendt");
      } finally {
        request = { status: "preparing" };
      }
    },
  );

  it.each(EACH)(
    "%s: holds the change while Aula Connect still makes it ready, and asks again after a while, older",
    async (_name, window) => {
      const { card, hass } = await sentAs(window, "lost");
      expect(sentOf(hass, "request/get")).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1_000);
      await settled(card);
      const ages = sentOf(hass, "request/get").map((message) => Number(message.age));
      expect(ages).toHaveLength(2);
      expect((ages[1] ?? 0) - (ages[0] ?? 0)).toBeGreaterThanOrEqual(1);
      expect(sendOn(card, window)).toBe(false);
    },
  );
});

describe("every window that sends a change in Aula, Aula Connect not seeing whether it was done", () => {
  it.each(EACH)(
    "%s: holds the listed change it names, with Tjek igen reading it back by its id, open after ten minutes",
    async (_name, window) => {
      const { card, hass } = await sentAs(window, "unknown");
      await list(card, hass, { id: OWN, command: window.command });
      expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
      expect(sendOn(card, window)).toBe(false);
      await tap(card, CHECK);
      expect(sentOf(hass, "unsettled/check")).toEqual([
        { type: "aula_connect/unsettled/check", unsettled_id: OWN },
      ]);
      await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
      await settled(card);
      expect(windowText(card)).not.toBe("");
      expect(await sentAgain(card, hass, window)).toBe(false);
    },
  );

  it.each(EACH)(
    "%s: is done once the listed change is found done, and sends nothing more",
    async (_name, window) => {
      const { card, hass } = await sentAs(window, "unknown");
      await list(card, hass, { id: OWN, command: window.command });
      await list(card, hass, { id: OWN, command: window.command, status: "done" });
      expect(texts(card, CHECK)).toEqual([]);
      expect(await sentAgain(card, hass, window)).toBe(false);
    },
  );

  it.each(EACH)("%s: offers the change again once it is found not done", async (_name, window) => {
    const { card, hass } = await sentAs(window, "unknown");
    await list(card, hass, { id: OWN, command: window.command });
    await list(card, hass, { id: OWN, command: window.command, status: "not_done" });
    expect(texts(card, CHECK)).toEqual([]);
    expect(offered(card, window)).toBe(true);
  });

  it.each(EACH)(
    "%s: asks what became of the tap where the listed change goes unsaid",
    async (_name, window) => {
      request = { status: "unsettled", unsettled_id: OWN, same: true, change: "done" };
      try {
        const { card, hass } = await sentAs(window, "unknown");
        await list(card, hass, { id: OWN, command: window.command });
        await list(card, hass);
        expect(sentOf(hass, "request/get")).toHaveLength(1);
        expect(await sentAgain(card, hass, window)).toBe(false);
      } finally {
        request = { status: "preparing" };
      }
    },
  );
});

describe("every window that sends a change in Aula, refused by Aula Connect", () => {
  it.each(EACH)(
    "%s: is held back by another change it clashes with until that is listed no more",
    async (_name, window) => {
      refused = "clash";
      const { card, hass } = await opened(window);
      refused = "lost";
      await list(card, hass, { id: OTHER, command: window.command });
      await tap(card, ...window.send);
      expect(all(card, 'dialog .alert.error[role="alert"]')).toEqual([]);
      expect(sendOn(card, window)).toBe(false);
      await list(card, hass);
      expect(offered(card, window)).toBe(true);
    },
  );

  it.each(EACH.filter(([, window]) => window.listed?.children !== undefined))(
    "%s: is offered again once its own children are settled in the change it clashes with",
    async (_name, window) => {
      const own = window.listed?.children ?? [];
      const other = own.includes(IDA.child_id) ? OSKAR.child_id : IDA.child_id;
      const both = [IDA.child_id, OSKAR.child_id];
      refused = "clash";
      const { card, hass } = await opened(window);
      refused = "lost";
      await list(card, hass, { id: OTHER, command: window.command, children: both });
      await tap(card, ...window.send);
      await list(card, hass, {
        id: OTHER,
        command: window.command,
        children: both,
        found: { [String(other)]: "done" },
      });
      expect(sendOn(card, window)).toBe(false);
      await list(card, hass, {
        id: OTHER,
        command: window.command,
        children: both,
        found: {
          [String(other)]: "done",
          ...Object.fromEntries(own.map((id) => [String(id), "not_done"])),
        },
      });
      expect(offered(card, window)).toBe(true);
    },
  );

  it.each(EACH.filter(([, window]) => window.listed?.children === undefined))(
    "%s: of no child, is held until the change it clashes with is settled as a whole",
    async (_name, window) => {
      refused = "clash";
      const { card, hass } = await opened(window);
      refused = "lost";
      await list(card, hass, { id: OTHER, command: window.command, children: [IDA.child_id] });
      await tap(card, ...window.send);
      await list(card, hass, {
        id: OTHER,
        command: window.command,
        children: [IDA.child_id],
        found: { [String(IDA.child_id)]: "done" },
      });
      expect(sendOn(card, window)).toBe(false);
      await list(card, hass, { id: OTHER, command: window.command, status: "done" });
      expect(offered(card, window)).toBe(true);
    },
  );

  it.each(EACH)(
    "%s: offers a change refused unsent again, saying nothing was sent",
    async (_name, window) => {
      const { card } = await sentAs(window, "not_written");
      expect(windowText(card)).toContain(
        "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen.",
      );
      expect(texts(card, CHECK)).toEqual([]);
      expect(offered(card, window)).toBe(true);
    },
  );
});

describe("every window that sends a change in Aula, a change concerning it listed", () => {
  it.each(EACH.filter(([, window]) => window.listed !== undefined))(
    "%s: shows it opened anew, with Tjek igen reading it back by its id, its own button left on",
    async (_name, window) => {
      const { card, hass } = await window.mount("unknown");
      await list(card, hass, { id: OTHER, ...(window.listed ?? { command: window.command }) });
      for (const [selector, text] of window.open) await tap(card, selector, text);
      await window.fill?.(card);
      for (const [selector, text] of window.choose ?? []) await tap(card, selector, text);
      expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
      expect(sendOn(card, window)).toBe(true);
      await tap(card, CHECK);
      expect(sentOf(hass, "unsettled/check")).toEqual([
        { type: "aula_connect/unsettled/check", unsettled_id: OTHER },
      ]);
    },
  );
});

describe("every window that sends a change in Aula, by the change groups Aula Connect tells", () => {
  const LISTED = EACH.filter(([, window]) => window.listed !== undefined);

  it.each(LISTED)(
    "%s: shows a listed change of a group Aula Connect puts its command in, whatever groups the API had",
    async (_name, window) => {
      const told = otherGroup(window);
      const { card, hass } = await mountTold(window, told);
      await list(card, hass, { id: OTHER, ...present(window.listed), groups: [told] });
      await openOn(card, window);
      expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    },
  );

  it.each(LISTED)(
    "%s: shows no listed change of a group Aula Connect puts none of its commands in",
    async (_name, window) => {
      const { card, hass } = await mountTold(window, otherGroup(window));
      await list(card, hass, { id: OTHER, ...present(window.listed) });
      await openOn(card, window);
      expect(texts(card, CHECK)).toEqual([]);
    },
  );

  it("finds no listed change concerning a window of a card not yet connected", () => {
    const bare = document.createElement(PRESENCE);
    if (!(bare instanceof AulaConnectPresenceCard)) throw new Error("not the presence card");
    expect(bare.waiting.concerning({ commands: ["sick/report"] })).toEqual([]);
  });
});

describe("every window that sends a change in Aula, its close button", () => {
  const CLOSING = EACH.filter(([, window]) => window.cancel !== undefined);

  it.each(CLOSING)(
    "%s: says Annullér before anything is sent, and Luk once the change may have gone",
    async (_name, window) => {
      refused = "unknown";
      try {
        const { card, hass } = await opened(window);
        const cancel = window.cancel ?? "";
        expect(texts(card, cancel)).toEqual(["Annullér"]);
        await tap(card, ...window.send);
        await list(card, hass, { id: OWN, command: window.command });
        expect(texts(card, cancel)).toEqual(["Luk"]);
        await list(card, hass, { id: OWN, command: window.command, status: "not_done" });
        expect(offered(card, window)).toBe(true);
        expect(texts(card, cancel)).toEqual(["Annullér"]);
      } finally {
        refused = "lost";
      }
    },
  );

  it.each(CLOSING)(
    "%s: says Luk while the answer to its tap is lost, and Annullér where nothing was sent",
    async (_name, window) => {
      const { card } = await sentAs(window, "lost");
      expect(texts(card, window.cancel ?? "")).toEqual(["Luk"]);
      request = { status: "not_sent" };
      try {
        await vi.advanceTimersByTimeAsync(1_000);
        await settled(card);
        expect(offered(card, window)).toBe(true);
        expect(texts(card, window.cancel ?? "")).toEqual(["Annullér"]);
      } finally {
        request = { status: "preparing" };
      }
    },
  );

  it.each(CLOSING)(
    "%s: says Annullér where its change was refused before it was sent",
    async (_name, window) => {
      const { card } = await sentAs(window, "not_written");
      expect(texts(card, window.cancel ?? "")).toEqual(["Annullér"]);
      refused = "clash";
      try {
        const other = await opened(window);
        await list(other.card, other.hass, { id: OTHER, command: window.command });
        await tap(other.card, ...window.send);
        expect(sendOn(other.card, window)).toBe(false);
        expect(texts(other.card, window.cancel ?? "")).toEqual(["Annullér"]);
      } finally {
        refused = "lost";
      }
    },
  );
});
