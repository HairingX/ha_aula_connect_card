/**
 * Renders the built cards with made-up data in Chromium, as Home Assistant shows them: on its own
 * design tokens (`scripts/ha-tokens.css`), in a light or dark theme, with a primary colour as a
 * theme sets it, at a fixed time. Run `npm run build` first, then
 * `node scripts/screenshot.ts [--set docs|review|round|extra|family|phone|all] [--out DIR] [--only GLOB]`.
 * Playwright with Chromium is installed outside the repository; Roboto is used when installed.
 *
 * Each shot is a scenario of `tests/fixtures/scenarios.ts`, so that it shows a tested case. The
 * page's connection answers only the range the store is expected to ask for: a change of the
 * range policy fails the script. So does a shot whose layout is broken: text past the card's or
 * its column's edge, children side by side whose names do not share a line, a time broken
 * across lines, a line that ends with a dot or a dash, a word broken where it need not be, or a
 * thing to bring cut short. A shot of a lesson's or an event's window is of the screen, the
 * window's text checked as the card's.
 *
 * @packageDocumentation
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import * as mdi from "@mdi/js";

import { localTime } from "../src/core/dates.ts";
import { STORAGE_KEY } from "../src/core/selection.ts";
import { extraKey, rangeFor } from "../src/core/store.ts";
import {
  childKey,
  type Change,
  type Child,
  type DayRange,
  type Read,
  type WeekData,
} from "../src/core/types.ts";
import { extraWeeks } from "../src/model/week-view.ts";
import { UNREAD_KINDS } from "../src/core/types.ts";
import { scenarioNamed, SCENARIOS, type Scenario } from "../tests/fixtures/scenarios.ts";
import {
  OPENING_HOURS,
  POSTS,
  ALBUMS,
  ALBUM,
  MESSAGE_THREADS,
  THREAD_MESSAGES,
  CONTACT_GROUPS,
  CONTACTS,
  REQUESTS,
  STATES,
  THREADS,
  todayOf as familyToday,
  EVERY_UNREAD,
  notificationItems,
  UNREAD,
  VACATIONS,
} from "../tests/fixtures/family.ts";
import { EVENT_DETAILS, weekData } from "../tests/fixtures/week.ts";

/** Where the page stands: a reserved name, never asked of the network, as the page is routed. */
const DASHBOARD = "http://dashboard.invalid";

interface Page {
  clock: { setFixedTime(time: Date): Promise<void> };
  route(
    url: string,
    handler: (route: {
      fulfill(response: { contentType: string; body: string }): Promise<void>;
    }) => Promise<void>,
  ): Promise<void>;
  goto(url: string): Promise<unknown>;
  addScriptTag(options: { content: string; type: string }): Promise<void>;
  evaluate<A>(fn: (arg: A) => unknown, arg: A): Promise<unknown>;
  waitForFunction<A>(
    fn: (arg: A) => boolean,
    arg: A,
    options: { timeout: number },
  ): Promise<unknown>;
  locator(selector: string): {
    screenshot(options: { path: string; animations: string }): Promise<void>;
    click(): Promise<void>;
  };
  screenshot(options: { path: string; animations: string }): Promise<void>;
  waitForTimeout(milliseconds: number): Promise<void>;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  viewportSize(): { width: number; height: number } | null;
}
interface Context {
  newPage(): Promise<Page>;
  newCDPSession(page: Page): Promise<{ send(method: string, params: object): Promise<unknown> }>;
  close(): Promise<void>;
}
interface Browser {
  newContext(options: {
    deviceScaleFactor: number;
    colorScheme: string;
    locale: string;
    timezoneId: string;
    viewport: { width: number; height: number };
    isMobile?: boolean;
    hasTouch?: boolean;
  }): Promise<Context>;
  close(): Promise<void>;
}

// Playwright is installed globally in the development container, not as a dependency.
const { chromium } = createRequire(import.meta.url)("playwright") as {
  chromium: { launch(): Promise<Browser> };
};

const CARDS = {
  day: "aula-connect-day-card",
  weekplan: "aula-connect-weekplan-card",
  week: "aula-connect-week-card",
  children: "aula-connect-children-card",
  overview: "aula-connect-overview-card",
  important: "aula-connect-important-card",
  news: "aula-connect-news-card",
  hours: "aula-connect-hours-card",
  sick: "aula-connect-sick-card",
  vacation: "aula-connect-vacation-card",
  absence: "aula-connect-absence-card",
  gallery: "aula-connect-gallery-card",
  messages: "aula-connect-messages-card",
  contacts: "aula-connect-contacts-card",
  notifications: "aula-connect-notifications-card",
} as const;

const PRIMARIES = {
  blue: undefined,
  orange: "#ff6d00",
  yellow: "#ffeb3b",
  indigo: "#3f51b5",
} as const;

/** A shot: a card in a scenario, with a look. */
interface Shot {
  readonly card: keyof typeof CARDS;
  readonly scenario: string;
  readonly width: number;
  readonly theme: "light" | "dark";
  readonly primary: keyof typeof PRIMARIES;
  readonly locale: "da" | "en-US";
  readonly children: 1 | 2 | 3;
  readonly large?: boolean;
  /** The overview's look, as the children's bar keeps it in the browser; rows unless given. */
  readonly look?: "rows" | "columns" | "board";
  /** Configuration besides the children and the size. */
  readonly config?: Readonly<Record<string, unknown>>;
  /** A suffix for the name, for a configuration of its own. */
  readonly tag?: string;
  /** Whether to check the wall screen's first glance: the header and the children's columns. */
  readonly glance?: boolean;
  /** A selector in the card to click before the shot, such as a row to open. */
  readonly click?: string;
  /** The weeks the week card is browsed to before the shot, with its steps. */
  readonly browse?: number;
  /** A lesson's or an event's button to open the window of, after `click`: a shot of the screen. */
  readonly dialog?: string;
  /** Buttons in the window to tap, in order, after it opened. */
  readonly then?: readonly string[];
  /** The children's day as it is now, when not the made-up one. */
  readonly today?: (child: Child) => Record<string, unknown>;
  /** What commands answer, over the made-up answers, as `answers` in the page has them. */
  readonly answers?: Readonly<Record<string, unknown>>;
  /** Changes the children's entries allow besides the made-up ones, and "contacts" for the contact lists to be read. */
  readonly allow?: readonly (Change | "contacts")[];
  /** A phone, held upright or on its side: a touch screen without a mouse, at a phone's size. */
  readonly phone?: "portrait" | "landscape";
  /** What the fingers do on the screen, around its middle, in order, after `then`. */
  readonly touches?: readonly Gesture[];
  /** Milliseconds to wait before the shot, after the taps and swipes. */
  readonly wait?: number;
  /** Whether the phone is turned to its other side after the taps and swipes. */
  readonly rotate?: boolean;
  /** What a login that belongs to another lets the user signed in read; the user's own unless given. */
  readonly shared?: readonly Read[];
}

/**
 * What a finger or two do on a touch screen, from its middle: a finger's swipe by so far, a tap
 * so far from the middle and the milliseconds waited after it, or two fingers 80 pixels apart
 * pinched to so many times that.
 */
type Gesture =
  | { readonly swipe: { readonly x: number; readonly y: number } }
  | { readonly tap: { readonly x: number; readonly y: number }; readonly after?: number }
  | { readonly pinch: number };

/** The phone the phone shots are taken on: its screen in CSS pixels. */
const PHONE = { width: 390, height: 844 } as const;

// What a family would set up: the things to bring for sports and swimming.
const PACKING = [
  { subject: "Idræt", items: ["Idrætstøj", "Indendørssko", "Håndklæde"] },
  { subject: "Svømning", items: ["Badetøj", "Håndklæde"] },
];

// The day card on a wall screen: large, with nothing else to set.
const WALL = { large: true, glance: true } as const;

// The whole timetable, unfolded; the parent–teacher meetings and the lesson with a substitute.
const UNFOLD = '[data-block="timetable"] .more';
const MEETING = '.opens[data-detail$="|4711"]';
const PARTY = '.opens[data-detail$="|4712"]';
const SUBSTITUTE = '.opens[data-detail$="|2026-10-29T12:10:00+01:00"]';

function shot(
  card: Shot["card"],
  scenario: string,
  width: number,
  look: Partial<Omit<Shot, "card" | "scenario" | "width">> = {},
): Shot {
  return {
    card,
    scenario,
    width,
    theme: "light",
    primary: "blue",
    locale: "da",
    children: 1,
    ...look,
  };
}

// The cards of the school days; the family's cards have shots of their own.
const ALL_CARDS: Shot["card"][] = ["day", "weekplan", "week"];

// What the family's cards act on: the overview's looks, the steps of reporting a child sick,
// and the vacations.
const SICK = '[data-detail="sick"]';
const IDA_SICK = "dialog .face-choice";
const REQUEST_ROW = '.family-row[data-detail="request|1001|91"]';
const ADD_VACATION = '[data-detail="vacation-add"]';
const PRESENCE = '.presence[data-detail="presence|1001"]';
const IMPORTANT = '[data-detail="important|1001"]';

// Ida's institution closes early today, and Oskar's is closed for a planning day.
const HOURS_ANSWERS = {
  "aula_connect/opening_hours#1001": {
    ...OPENING_HOURS,
    days: OPENING_HOURS.days.map((day) =>
      day.date === "2026-10-29" ? { ...day, close: "14:00" } : day,
    ),
  },
  "aula_connect/opening_hours#1002": {
    closed_days: [
      ...OPENING_HOURS.closed_days,
      { name: "Planlægningsdag", start: "2026-10-29", end: "2026-10-29" },
    ],
    days: OPENING_HOURS.days.map((day) =>
      day.date === "2026-10-29" ? { ...day, closed: true, open: null, close: null } : day,
    ),
  },
};

// A tap in the middle of the screen, and a double tap above and left of it, as a finger's.
const TAP: Gesture = { tap: { x: 0, y: 0 } };
const DOUBLE_TAP: Gesture[] = [
  { tap: { x: -60, y: -120 }, after: 150 },
  { tap: { x: -60, y: -120 }, after: 400 },
];

// The pictures and a thread on a phone, upright and on its side, tapped, swiped and pinched by a
// finger or two.
function phone(): Shot[] {
  const album = '[data-detail="album|701"]';
  const picture = ["dialog .gallery-thumb"];
  const upright = { children: 2 as const, phone: "portrait" as const, dialog: album };
  const side = { ...upright, phone: "landscape" as const };
  const tall = PHONE.width - 32;
  const wide = PHONE.height - 32;
  return [
    shot("gallery", "thu-1000", tall, { children: 2, phone: "portrait" }),
    shot("gallery", "thu-1000", tall, { ...upright, tag: "album" }),
    shot("gallery", "thu-1000", tall, { ...upright, then: picture, tag: "picture" }),
    shot("gallery", "thu-1000", wide, { ...side, then: picture, tag: "picture" }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: [...picture, "dialog .viewer-original"],
      wait: 400,
      tag: "picture-original",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [TAP],
      wait: 400,
      tag: "picture-tap",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: DOUBLE_TAP,
      tag: "picture-double-tap",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [...DOUBLE_TAP, ...DOUBLE_TAP],
      tag: "picture-double-tap-twice",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ pinch: 3 }],
      tag: "picture-pinch",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ pinch: 3 }, { swipe: { x: 150, y: 400 } }],
      tag: "picture-pinch-pan",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ pinch: 3 }, { swipe: { x: -220, y: 10 } }, { swipe: { x: 10, y: 300 } }],
      tag: "picture-pinch-swipes",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ pinch: 8 }],
      tag: "picture-pinch-most",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ pinch: 3 }, { pinch: 0.2 }],
      tag: "picture-pinch-back",
    }),
    shot("gallery", "thu-1000", wide, {
      ...side,
      then: picture,
      touches: [{ pinch: 3 }],
      tag: "picture-pinch",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ swipe: { x: -220, y: 10 } }],
      tag: "picture-swipe-next",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ swipe: { x: 10, y: -260 } }],
      tag: "picture-swipe-up",
    }),
    shot("gallery", "thu-1000", wide, {
      ...side,
      then: picture,
      touches: [{ swipe: { x: 10, y: -200 } }],
      tag: "picture-swipe-up",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ swipe: { x: 10, y: -260 } }, { swipe: { x: 10, y: 260 } }],
      tag: "picture-swipe-up-down",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ swipe: { x: 10, y: 300 } }],
      tag: "picture-swipe-down",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      rotate: true,
      tag: "picture-turned",
    }),
    shot("gallery", "thu-1000", wide, {
      ...side,
      then: picture,
      rotate: true,
      tag: "picture-turned",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: [...picture, 'dialog .viewer-bar [aria-label="Information"]'],
      rotate: true,
      tag: "picture-info-turned",
    }),
    shot("gallery", "thu-1000", wide, {
      ...side,
      then: [...picture, 'dialog .viewer-bar [aria-label="Information"]'],
      rotate: true,
      tag: "picture-info-turned",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [TAP],
      wait: 400,
      rotate: true,
      tag: "picture-tap-turned",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: DOUBLE_TAP,
      rotate: true,
      tag: "picture-double-tap-turned",
    }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      then: picture,
      touches: [{ swipe: { x: -220, y: 10 } }],
      rotate: true,
      tag: "picture-swipe-next-turned",
    }),
    shot("messages", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      allow: ["read_messages"],
      dialog: '[data-detail="thread|601"]',
      tag: "thread",
    }),
    shot("notifications", "thu-1000", tall, { ...NOTIFIED, phone: "portrait" }),
    shot("notifications", "thu-1000", tall, {
      ...NOTIFIED,
      phone: "portrait",
      click: GALLERY_AREA,
      tag: "area",
    }),
    shot("notifications", "thu-1000", tall, {
      ...NOTIFIED,
      phone: "portrait",
      click: ".news-list > li:nth-child(4) .notif-area",
      dialog: ".notif-clear button",
      tag: "clear-messages",
    }),
    shot("notifications", "thu-1000", tall, {
      ...NOTIFIED,
      phone: "portrait",
      dialog: ".notif-clear button",
      then: ["dialog .filled-button"],
      tag: "clear-all-done",
    }),
    shot("overview", "thu-1000", tall, { ...WAITING, phone: "portrait", tag: "attention" }),
    shot("overview", "thu-1000", tall, {
      ...WAITING,
      phone: "portrait",
      dialog: '.attn-chip[data-detail="attn|messages"]',
      tag: "attention-list",
    }),
  ];
}

// Something is unread in every area, and the login allows clearing it.
const NOTIFIED = {
  children: 2 as const,
  allow: ["read_messages", "clear_notifications"] as const,
};

// The areas stand in Aula's order: Galleri is the sixth of those the made-up data has.
const GALLERY_AREA = ".news-list > li:nth-child(6) .notif-area";

// A request awaits an answer, a thread is unread, and posts and pictures are unread and unseen.
const WAITING = {
  children: 2 as const,
  allow: ["read_messages"] as const,
  today: (child: Child) => ({ ...familyToday(child), vacation_requests_pending: 1 }),
};

// The wall's user, whom a login that belongs to a guardian shares the children's days, the news
// and the pictures with: nothing is unread to them, as Aula Connect tells it.
const SHARED = {
  ...WAITING,
  shared: ["day", "news", "gallery"] as const,
  answers: {
    "aula_connect/posts/subscribe": {
      posts: POSTS.posts.map((post) => ({ ...post, unread: false })),
    },
    "aula_connect/albums/subscribe": {
      albums: ALBUMS.albums.map((album) => ({ ...album, unread: 0 })),
    },
  },
};

function family(width: number, large = false): Shot[] {
  const look = { children: 2 as const, large };
  return [
    shot("overview", "thu-1000", width, { ...WAITING, large, tag: "attention" }),
    // A wall screen is wider than the card's large text needs for the list beside the children.
    ...(large
      ? [
          shot("overview", "thu-1000", 1920, { ...WAITING, large, tag: "attention" }),
          shot("overview", "thu-1000", 1920, { ...SHARED, large, tag: "attention-shared" }),
        ]
      : []),
    shot("children", "thu-1000", width, look),
    ...(["rows", "columns", "board"] as const).flatMap((view) => [
      shot("overview", "thu-1000", width, { ...look, look: view, tag: view }),
      shot("overview", "thu-1530", width, { ...look, look: view, tag: view }),
    ]),
    shot("overview", "thu-1000", width, { ...look, theme: "dark", tag: "rows" }),
    shot("overview", "thu-1000", width, { ...look, dialog: IMPORTANT, tag: "important" }),
    shot("overview", "thu-1000", width, { ...look, answers: HOURS_ANSWERS, tag: "hours" }),
    shot("week", "thu-1000", width, { ...look, answers: HOURS_ANSWERS, tag: "hours" }),
    shot("overview", "thu-1000", width, {
      ...look,
      answers: HOURS_ANSWERS,
      dialog: '[data-detail^="hours|1001"]:visible',
      tag: "hours-open",
    }),
    shot("overview", "thu-1530", width, { ...look, dialog: PRESENCE, tag: "presence" }),
    shot("important", "thu-1000", width, look),
    shot("news", "thu-1000", width, look),
    shot("news", "thu-1000", width, { ...look, dialog: '[data-detail="post|9001"]', tag: "post" }),
    shot("news", "thu-1000", width, {
      ...look,
      dialog: '[data-detail="post|9001"]',
      then: ["dialog .window-actions .filled-button"],
      tag: "post-read",
    }),
    shot("sick", "thu-1000", width, look),
    shot("sick", "thu-1000", width, { ...look, dialog: SICK, tag: "who" }),
    shot("sick", "thu-1000", width, { ...look, dialog: SICK, then: [IDA_SICK], tag: "form" }),
    shot("sick", "thu-1000", width, {
      ...look,
      dialog: SICK,
      then: [IDA_SICK, "dialog .window-actions .filled-button"],
      tag: "sent",
    }),
    shot("sick", "thu-1000", width, {
      ...look,
      today: (child) => ({
        ...familyToday(child),
        sick: { route: "aula", today: true, since: "2026-10-28", wrote_yesterday: true },
      }),
      dialog: SICK,
      then: [IDA_SICK],
      tag: "since-yesterday",
    }),
    shot("overview", "thu-1000", width, {
      ...look,
      today: (child) => ({ ...familyToday(child), vacation_requests_pending: 1 }),
      tag: "request",
    }),
    shot("overview", "thu-1000", width, {
      ...look,
      today: (child) => ({ ...familyToday(child), vacation_requests_pending: 1 }),
      dialog: REQUEST_ROW,
      tag: "request-answer",
    }),
    shot("overview", "thu-1000", width, {
      ...look,
      today: (child) => ({
        ...familyToday(child),
        presence: {
          status: 0,
          check_in: null,
          check_out: null,
          planned_in: null,
          planned_out: null,
          exit_with: null,
        },
        sick: { route: "aula", today: false, since: "2026-10-28", wrote_yesterday: false },
      }),
      tag: "sick-yesterday",
    }),
    shot("vacation", "thu-1000", width, look),
    shot("vacation", "thu-1000", width, { ...look, dialog: REQUEST_ROW, tag: "answer" }),
    shot("vacation", "thu-1000", width, { ...look, dialog: ADD_VACATION, tag: "add" }),
    shot("gallery", "thu-1000", width, look),
    shot("gallery", "thu-1000", width, {
      ...look,
      dialog: '[data-detail="album|701"]',
      tag: "album",
    }),
    shot("gallery", "thu-1000", width, {
      ...look,
      dialog: '[data-detail="album|701"]',
      then: ["dialog .gallery-thumb"],
      tag: "picture",
    }),
    shot("gallery", "thu-1000", width, {
      ...look,
      dialog: '[data-detail="album|701"]',
      then: ["dialog .gallery-thumb", 'dialog .viewer-bar [aria-label="Information"]'],
      tag: "picture-info",
    }),
    shot("messages", "thu-1000", width, { ...look, allow: ["read_messages"] }),
    shot("messages", "thu-1000", width, {
      ...look,
      allow: ["read_messages"],
      dialog: '[data-detail="thread|601"]',
      tag: "thread",
    }),
    shot("contacts", "thu-1000", width, { ...look, allow: ["contacts"] }),
    shot("contacts", "thu-1000", width, {
      ...look,
      allow: ["contacts"],
      dialog: '[data-detail="contact|41"]',
      tag: "contact",
    }),
    shot("contacts", "thu-1000", width, {
      ...look,
      allow: ["contacts"],
      dialog: '[data-detail="contact|41"]',
      then: ["dialog button.contact-way-value"],
      tag: "contact-map",
    }),
    shot("absence", "thu-1000", width, look),
    shot("absence", "thu-1000", width, {
      ...look,
      today: (child) => ({
        ...familyToday(child),
        vacation_requests_pending: 1,
        sick: {
          route: "aula",
          today: child.child_id === 1002,
          since: null,
          wrote_yesterday: false,
        },
      }),
      tag: "busy",
    }),
    shot("absence", "thu-1000", width, {
      ...look,
      today: (child) => ({
        ...familyToday(child),
        sick: {
          route: "aula",
          today: child.child_id === 1002,
          since: null,
          wrote_yesterday: false,
        },
      }),
      dialog: '[data-detail="sick-undo|1002"]',
      tag: "undo",
    }),
  ];
}

const SETS: Record<string, () => Shot[]> = {
  docs: () => [
    shot("week", "thu-1010", 380),
    shot("week", "thu-1930", 800),
    shot("week", "sun-1800", 380),
    shot("week", "thu-1010", 380, { browse: -1, tag: "browsed-back" }),
    shot("week", "thu-1930-meeting", 380, { click: UNFOLD, dialog: MEETING, tag: "event" }),
    shot("children", "thu-1000", 380, { children: 2 }),
    shot("overview", "thu-1000", 380, { children: 2, tag: "rows" }),
    shot("overview", "thu-1000", 380, {
      children: 2,
      today: (child) => ({ ...familyToday(child), vacation_requests_pending: 1 }),
      tag: "request",
    }),
    shot("overview", "thu-1000", 1216, { children: 2, tag: "rows" }),
    shot("overview", "thu-1000", 800, { children: 2, look: "board", tag: "board" }),
    shot("overview", "thu-1000", 1920, { ...WAITING, tag: "attention" }),
    shot("overview", "thu-1000", 1920, { ...SHARED, tag: "attention-shared" }),
    shot("overview", "thu-1000", PHONE.width - 32, {
      ...WAITING,
      phone: "portrait",
      tag: "attention",
    }),
    shot("overview", "thu-1000", PHONE.width - 32, {
      ...WAITING,
      phone: "portrait",
      dialog: '.attn-chip[data-detail="attn|messages"]',
      tag: "attention-list",
    }),
    shot("important", "thu-1000", 380, { children: 2 }),
    shot("news", "thu-1000", 380, { children: 2 }),
    shot("messages", "thu-1000", 380, { children: 2, allow: ["read_messages"] }),
    shot("messages", "thu-1000", 380, {
      children: 2,
      allow: ["read_messages"],
      dialog: '[data-detail="thread|601"]',
      tag: "thread",
    }),
    shot("gallery", "thu-1000", 380, { children: 2 }),
    shot("gallery", "thu-1000", 380, {
      children: 2,
      dialog: '[data-detail="album|701"]',
      tag: "album",
    }),
    shot("contacts", "thu-1000", 380, { children: 2, allow: ["contacts"] }),
    shot("contacts", "thu-1000", 380, {
      children: 2,
      allow: ["contacts"],
      dialog: '[data-detail="contact|41"]',
      tag: "contact",
    }),
    shot("notifications", "thu-1000", 380, NOTIFIED),
    shot("notifications", "thu-1000", 380, { ...NOTIFIED, click: GALLERY_AREA, tag: "area" }),
    shot("notifications", "thu-1000", 380, {
      ...NOTIFIED,
      click: GALLERY_AREA,
      dialog: ".notif-clear button",
      tag: "clear",
    }),
    shot("sick", "thu-1000", 380, { children: 2, dialog: SICK, then: [IDA_SICK], tag: "form" }),
    shot("vacation", "thu-1000", 380, { children: 2, dialog: REQUEST_ROW, tag: "answer" }),
    shot("absence", "thu-1000", 380, { children: 2 }),
  ],
  family: () => [...family(380), ...family(800), ...family(1216, true)],
  phone,
  review: () => [
    ...ALL_CARDS.flatMap((card) => SCENARIOS.map((item) => shot(card, item.id, 380))),
    ...ALL_CARDS.flatMap((card) =>
      ["thu-1930", "sun-1800"].flatMap((scenario) =>
        (["light", "dark"] as const).map((theme) =>
          shot(card, scenario, 800, { theme, children: 2 }),
        ),
      ),
    ),
    ...ALL_CARDS.flatMap((card) => [
      shot(card, "thu-1010", 380, { theme: "dark", primary: "yellow" }),
      shot(card, "thu-1010", 380, { primary: "orange" }),
      shot(card, "thu-1010", 304, { primary: "indigo" }),
      shot(card, "thu-1010", 380, { locale: "en-US" }),
    ]),
    shot("day", "thu-0715", 800, { ...WALL, children: 2 }),
    shot("day", "thu-0715", 800, { ...WALL, children: 2, theme: "dark" }),
  ],
  // The review rounds' matrix: each card at the moments that matter, as the brief asks.
  round: () => [
    shot("day", "thu-0715", 380),
    shot("day", "thu-1530", 380),
    shot("day", "thu-1530", 380, { theme: "dark" }),
    shot("day", "fri-1240", 380),
    shot("day", "fri-1400", 380),
    shot("day", "sun-1800", 380),
    shot("day", "holiday", 380),
    shot("day", "before-holiday", 380),
    shot("day", "thu-1010", 380, { locale: "en-US", primary: "orange" }),
    shot("day", "no-week-plan", 380),
    shot("day", "thu-0715", 800),
    shot("day", "thu-0715", 800, { ...WALL, children: 2 }),
    shot("day", "thu-1930", 800, { ...WALL, children: 2 }),
    shot("day", "thu-1530", 800, { theme: "dark", children: 2 }),
    shot("day", "two-schools", 800, { children: 2 }),
    shot("weekplan", "thu-1530", 380),
    shot("weekplan", "thu-1530", 380, { theme: "dark", children: 2 }),
    shot("weekplan", "thu-1530", 800),
    shot("weekplan", "thu-1530", 800, { children: 2 }),
    shot("week", "thu-1010", 380),
    shot("week", "thu-1010", 800),
    shot("week", "sat-1000", 380),
    shot("week", "sat-1000", 800),
    shot("week", "thu-1010", 800, { theme: "dark", children: 2 }),
  ],
  // The cases the reviewers added: children on a phone, the wall and the kiosk, as installed
  // and with three children, an unpublished week plan, a camp, cancelled lessons, holidays,
  // long names and reminders at the narrowest width, an opened weekend and an opened day.
  extra: () => [
    shot("day", "thu-1930", 380),
    shot("day", "thu-1930", 380, { click: UNFOLD, tag: "timetable-open" }),
    shot("day", "thu-1010", 380, { theme: "dark" }),
    shot("day", "fri-1240", 380, { primary: "orange", locale: "en-US" }),
    shot("day", "thu-0715", 800, { ...WALL, children: 2 }),
    shot("day", "thu-1930", 800, { ...WALL, children: 2 }),
    shot("day", "thu-1930", 800, { children: 2, config: { group_by: "block" }, tag: "lined-up" }),
    shot("day", "thu-1930-meeting", 380, { click: UNFOLD, dialog: MEETING, tag: "event" }),
    shot("weekplan", "thu-1930", 380),
    shot("weekplan", "thu-1930", 800, { children: 2 }),
    shot("weekplan", "thu-1930", 380, { config: { notes: "tasks" }, tag: "notes-tasks" }),
    shot("hours", "thu-1000", 380, { children: 2 }),
    shot("overview", "thu-1000", 1216, { children: 2, large: true, tag: "rows" }),
    shot("overview", "thu-1000", 1920, { ...WAITING, large: true, tag: "attention" }),
    shot("overview", "thu-1000", 1920, { ...SHARED, large: true, tag: "attention-shared" }),
    shot("day", "thu-1930", 380, { children: 2, config: { group_by: "block" }, tag: "lined-up" }),
    shot("day", "thu-0715-3child", 1216, {
      ...WALL,
      children: 3,
      config: { group_by: "block" },
      tag: "lined-up",
    }),
    shot("day", "thu-0715-3child", 900, {
      children: 3,
      config: { group_by: "block" },
      tag: "lined-up",
    }),
    shot("weekplan", "thu-1930", 800, {
      children: 2,
      config: { group_by: "day" },
      tag: "lined-up",
    }),
    shot("week", "thu-1010", 380, { browse: 2, tag: "browsed-ahead" }),
    shot("day", "thu-1010", 380, { config: { expand_abbreviations: false }, tag: "abbreviations" }),
    shot("day", "thu-1930", 380, { children: 2 }),
    shot("day", "sun-1800", 380, { children: 2 }),
    shot("day", "fri-1240", 380, { children: 2 }),
    shot("day", "thu-1300", 380, { children: 2 }),
    shot("weekplan", "thu-1930", 380, { children: 2 }),
    shot("weekplan", "sun-1800", 380, { children: 2 }),
    shot("day", "thu-0715", 800, { ...WALL }),
    shot("day", "thu-0715", 1216, { ...WALL, children: 2 }),
    shot("day", "thu-0715", 1216, { ...WALL, locale: "en-US", children: 2 }),
    shot("day", "thu-0715-3child", 1216, { ...WALL, children: 3 }),
    shot("week", "thu-0715-3child", 900, { children: 3 }),
    shot("week", "thu-0715-3child", 1216, { children: 3 }),
    shot("week", "thu-0715-3child", 1560, { large: true, children: 3 }),
    shot("week", "thu-0715", 1020, { large: true, children: 2 }),
    shot("week", "thu-1930", 1600, { children: 2 }),
    shot("day", "thu-0715", 800, { ...WALL, locale: "en-US", children: 2 }),
    shot("day", "thu-1930", 800, {
      ...WALL,
      children: 2,
      config: { packing: [] },
      tag: "nopacking",
    }),
    shot("day", "thu-1930-reminders", 800, { ...WALL, children: 2 }),
    shot("day", "thu-1930", 800, { ...WALL, locale: "en-US", children: 2 }),
    shot("day", "thu-1930", 640, { children: 2 }),
    shot("day", "thu-1930-reminders", 304),
    shot("day", "fri-1240", 800, { children: 2 }),
    shot("day", "sun-1800-noplan", 380, { children: 2 }),
    shot("week", "fri-1400-noplan", 380),
    shot("day", "tue-1930-camp", 380, { locale: "en-US" }),
    shot("day", "thu-1930-allcancelled", 800, { children: 2 }),
    shot("day", "before-weekday-holiday", 380),
    shot("day", "two-holidays", 800, { children: 2 }),
    shot("day", "juleferie", 304),
    shot("day", "fri-1400-longholiday", 304),
    shot("week", "fri-1400-longholiday", 304),
    shot("day", "fri-1400-longholiday", 800, { children: 2 }),
    shot("day", "thu-1930-stress", 304),
    shot("day", "thu-1930-stress", 380, { large: true }),
    shot("weekplan", "thu-1930-stress", 304, { locale: "en-US" }),
    shot("weekplan", "thu-1530", 1216),
    shot("week", "sat-1000-birthday", 380, { click: ".weekend-row > summary", tag: "open" }),
    shot("week", "sat-1000-birthday", 380, { locale: "en-US" }),
    shot("week", "thu-1930", 380, { click: ".day-row:not(.focus-day) > summary", tag: "open" }),
    shot("week", "thu-1930", 340, { click: ".day-row:not(.focus-day) > summary", tag: "open" }),
    shot("day", "thu-1930", 380, {
      click: '[data-block="timetable"] .more',
      tag: "timetable-open",
    }),
    shot("week", "thu-1010", 380, {
      click: '[data-block="timetable"] .more',
      tag: "timetable-open",
    }),
    ...[1, 3, 5].flatMap((count) => [
      shot("day", `thu-1930-events${String(count)}`, 380),
      shot("day", `thu-1930-events${String(count)}`, 800, { ...WALL, children: 2 }),
    ]),
    shot("day", "thu-1930-events5", 380, { click: ".hero .facts .more", tag: "facts-open" }),
    shot("week", "thu-1930-events5", 380),
    shot("day", "thu-1930-timed4", 380),
    shot("day", "thu-1930-two-teachers", 380),
    shot("day", "thu-1930-longplan", 380),
    shot("day", "thu-1930-longplan", 380, { click: ".plan .more", tag: "plan-open" }),
    shot("week", "thu-1930-satlesson", 380),
    shot("week", "before-holiday", 380),
    shot("week", "sun-1800", 800),
    shot("weekplan", "before-holiday", 800, { children: 2 }),
    shot("day", "thu-1930-meeting", 380, { click: UNFOLD, dialog: MEETING, tag: "event" }),
    shot("day", "thu-1930-meeting", 1216, {
      large: true,
      click: UNFOLD,
      dialog: MEETING,
      tag: "event",
    }),
    shot("day", "thu-1930-meeting", 380, {
      theme: "dark",
      click: UNFOLD,
      dialog: MEETING,
      tag: "event",
    }),
    shot("day", "thu-1930-meeting", 380, {
      locale: "en-US",
      primary: "orange",
      click: UNFOLD,
      dialog: MEETING,
      tag: "event",
    }),
    shot("day", "thu-1930-meeting", 380, { click: UNFOLD, dialog: PARTY, tag: "party" }),
    shot("day", "thu-0715", 380, { click: UNFOLD, dialog: SUBSTITUTE, tag: "lesson" }),
    shot("day", "thu-0715", 380, {
      theme: "dark",
      click: UNFOLD,
      dialog: SUBSTITUTE,
      tag: "lesson",
    }),
    shot("week", "thu-0715", 1216, {
      large: true,
      click: UNFOLD,
      dialog: SUBSTITUTE,
      tag: "lesson",
    }),
    shot("day", "thu-1930", 380, {
      click: UNFOLD,
      dialog: '.opens[data-detail$="|e1"]',
      tag: "event",
    }),
  ],
};

function name(item: Shot): string {
  return [
    item.card,
    item.scenario,
    String(item.width),
    item.theme,
    item.primary,
    item.locale,
    `${String(item.children)}child`,
    ...(item.large ? ["large"] : []),
    ...(item.phone ? [`phone-${item.phone}`] : []),
    ...(item.tag === undefined ? [] : [item.tag]),
  ].join("-");
}

function option(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index < 0 ? undefined : process.argv[index + 1];
}

function iconPath(icon: string): string {
  const key = `mdi${icon
    .slice(4)
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("")}`;
  const path = (mdi as Record<string, string | undefined>)[key];
  if (path === undefined) throw new Error(`${icon} is not in @mdi/js`);
  return path;
}

const bundle = readFileSync("dist/aula-connect-card.js", "utf8");
const icons = Object.fromEntries(
  [...new Set(bundle.match(/mdi:[a-z0-9-]+/g) ?? [])].map((icon) => [icon, iconPath(icon)]),
);
const tokens = readFileSync("scripts/ha-tokens.css", "utf8");

// Home Assistant's own ha-card rules; ha-icon draws the path @mdi/js has for the name.
const shims = `
const icons = ${JSON.stringify(icons)};
customElements.define("ha-icon", class extends HTMLElement {
  static observedAttributes = ["icon"];
  constructor() { super(); this.attachShadow({ mode: "open" }); }
  connectedCallback() { this.draw(); }
  attributeChangedCallback() { this.draw(); }
  draw() {
    this.shadowRoot.innerHTML = '<style>:host{display:inline-flex;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px)}svg{width:100%;height:100%}</style><svg viewBox="0 0 24 24"><path fill="currentColor" d="' + (icons[this.getAttribute("icon")] || "") + '"/></svg>';
  }
});
customElements.define("ha-card", class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" }).innerHTML = '<style>:host{background:var(--ha-card-background,var(--card-background-color,white));box-shadow:var(--ha-card-box-shadow,none);box-sizing:border-box;border-radius:var(--ha-card-border-radius,var(--ha-border-radius-lg));border-width:var(--ha-card-border-width,1px);border-style:solid;border-color:var(--ha-card-border-color,var(--divider-color,#e0e0e0));color:var(--primary-text-color);display:block;position:relative}</style><slot></slot>';
  }
});
`;

function page(item: Shot): string {
  const primary = PRIMARIES[item.primary];
  // The viewport is Home Assistant's own, which keeps the page from zooming.
  return `<!doctype html>
<html lang="${item.locale.slice(0, 2)}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,user-scalable=no,viewport-fit=cover,initial-scale=1"><style>
${tokens}
body { margin: 0; padding: 16px; background: var(--primary-background-color);
  font-family: var(--ha-font-family-body); -webkit-font-smoothing: antialiased; }
</style></head><body class="theme-${item.theme}"${primary === undefined ? "" : ` style="--primary-color: ${primary}"`}></body></html>`;
}

interface Mount {
  tag: string;
  config: Record<string, unknown>;
  children: readonly Child[];
  data: Record<string, WeekData>;
  range: DayRange;
  /** The data of the days beyond the range a browsed card asks for, by `extraKey`. */
  extra: Record<string, WeekData>;
  /** What `aula_connect/event` answers, by the event's id. */
  events: Readonly<Record<number, unknown>>;
  /** What the other commands answer, by their type, or by their type and `#` a child's id. */
  answers: Readonly<Record<string, unknown>>;
  /** Each child's day as it is now, by its key. */
  today: Readonly<Record<string, unknown>>;
  /** Home Assistant's entities' states. */
  states: Readonly<Record<string, unknown>>;
  width: number;
  language: string;
  locale: string;
  zone: string;
}

/** Runs in the page: a fake hass whose connection answers the expected range, and the card. */
function mount(arg: Mount): void {
  const errors: string[] = [];
  (window as unknown as { aulaErrors: string[] }).aulaErrors = errors;
  const hass = {
    language: arg.language,
    locale: {
      language: arg.locale,
      time_format: "language",
      first_weekday: "language",
      time_zone: "server",
    },
    config: { time_zone: arg.zone },
    states: arg.states,
    callWS: (message: {
      type: string;
      event_id?: number;
      child_id?: number;
      entry_id?: string;
      kind?: string;
    }) => {
      const own = `${message.type}#${String(message.child_id)}`;
      const login = `${message.type}@${String(message.entry_id)}`;
      const kind = `${message.type}:${String(message.kind)}`;
      return kind in arg.answers
        ? Promise.resolve(arg.answers[kind])
        : message.type === "aula_connect/children"
          ? Promise.resolve({ children: arg.children })
          : message.type === "aula_connect/event" && arg.events[Number(message.event_id)]
            ? Promise.resolve(arg.events[Number(message.event_id)])
            : login in arg.answers
              ? Promise.resolve(arg.answers[login])
              : own in arg.answers
                ? Promise.resolve(arg.answers[own])
                : message.type in arg.answers
                  ? Promise.resolve(arg.answers[message.type])
                  : Promise.reject(new Error(`unexpected ${JSON.stringify(message)}`));
    },
    connection: {
      subscribeMessage: (
        callback: (message: unknown) => void,
        message: Record<string, unknown>,
      ) => {
        const key = `${String(message.entry_id)}/${String(message.child_id)}`;
        // Home Assistant tells no entry, and so no reload; what an entry keeps is sent once.
        if (message.type === "config_entries/subscribe") {
          setTimeout(() => {
            callback([]);
          }, 0);
          return Promise.resolve(() => Promise.resolve());
        }
        const type = String(message.type);
        if (message.child_id === undefined && type.endsWith("/subscribe")) {
          const login = `${type}@${String(message.entry_id)}`;
          const sent = login in arg.answers ? arg.answers[login] : arg.answers[type];
          if (sent !== undefined) {
            setTimeout(() => {
              callback(sent);
            }, 0);
          }
          return Promise.resolve(() => Promise.resolve());
        }
        if (message.type === "aula_connect/today/subscribe") {
          setTimeout(() => {
            callback(arg.today[key]);
          }, 0);
          return Promise.resolve(() => Promise.resolve());
        }
        const ranged = message.start === arg.range.start && message.end === arg.range.end;
        const data = ranged
          ? arg.data[key]
          : arg.extra[`${key}@${String(message.start)}/${String(message.end)}`];
        if (data === undefined) {
          errors.push(`unexpected subscription ${JSON.stringify(message)}`);
          return Promise.reject(new Error(errors[errors.length - 1]));
        }
        setTimeout(() => {
          callback(data);
        }, 0);
        return Promise.resolve(() => Promise.resolve());
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  };
  const card = document.createElement(arg.tag) as HTMLElement & {
    setConfig(config: unknown): void;
    hass: unknown;
  };
  card.style.display = "block";
  // On a phone the card is as wide as the screen, as a dashboard lays it out, and follows it when
  // the phone is turned.
  if (arg.width > 0) card.style.width = `${String(arg.width)}px`;
  card.setConfig(arg.config);
  card.hass = hass;
  document.body.append(card);
}

// A kitchen tablet of 1280 × 800, less Home Assistant's header.
const FIRST_SCREEN = 800 - 56;

/**
 * Runs in the page: tells what is wrong with the first glance at a wall screen, if anything. The
 * header's title must be the largest text, at least 56 px; each child's hours must be on the
 * first screen, at least 30 px, and so must the things to bring, set up or quoted, and the day's
 * subjects, at least 21 px, none of them cut short; and the children must stand side by side.
 */
function glance(arg: { tag: string; screen: number; packing: boolean }): string[] {
  const root = document.querySelector(arg.tag)?.shadowRoot;
  if (!root) return ["no card"];
  const problems: string[] = [];
  const top = root.host.getBoundingClientRect().top;
  const size = (element: Element): number => parseFloat(getComputedStyle(element).fontSize);
  const below = (element: Element): number => element.getBoundingClientRect().bottom - top;
  const title = root.querySelector(".hero .title");
  // Each child apart has a header of its own, its title the first's size.
  const titles = [...root.querySelectorAll(".hero .title")];
  const largest = Math.max(
    ...[...root.querySelectorAll("*")]
      .filter(
        (element) => !titles.some((each) => each.contains(element)) && !element.closest(".sr"),
      )
      .filter((element) =>
        [...element.childNodes].some(
          (node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== "",
        ),
      )
      .map(size),
  );
  if (!title || size(title) < 56 || size(title) <= largest)
    problems.push(
      `the title is ${String(title && size(title))} px, other text ${String(largest)} px`,
    );
  const hero = root.querySelector(".hero");
  if (!hero || below(hero) > arg.screen) problems.push("the header is not on the first screen");
  const hours = [...root.querySelectorAll(".hero .hours, .strip .hours, .kid-col > .kid .hours")];
  if (hours.length === 0) problems.push("no school hours are shown");
  for (const item of hours) {
    if (size(item) < 30 || below(item) > arg.screen)
      problems.push(`hours of ${String(size(item))} px end ${String(below(item))} px down`);
  }
  const husk = [...root.querySelectorAll('[data-block="task"] .note-pack')];
  // Husk shows only the things to bring set up, so a card with none has no Husk to show.
  if (husk.length === 0 && arg.packing) problems.push("Husk is not shown");
  for (const line of husk) {
    if (below(line) > arg.screen)
      problems.push(`a child's Husk ends ${String(below(line))} px down`);
    for (const item of line.querySelectorAll(".pack-item, .pack-subjects")) {
      if (size(item) < 21) problems.push(`a thing to bring is ${String(size(item))} px`);
    }
    if (line.scrollHeight > line.clientHeight + 1) problems.push("a thing to bring is cut");
  }
  const kids = [...root.querySelectorAll(".strip .kid, .kid-col > .kid")];
  const tops = new Set(kids.map((kid) => Math.round(kid.getBoundingClientRect().top)));
  if (tops.size > 1) problems.push("the children are not side by side");
  return problems;
}

/**
 * Runs in the page: tells what is wrong with a card's layout, if anything. No text may reach past
 * the card's content box or its column, the overview's side column among them, unless an element
 * within clips it; children set side by
 * side have their names on one line; no time of day is broken across lines; no line ends with a
 * dot or a dash; no word is broken where the line had room for it whole; and no thing to bring
 * is cut short.
 */
/**
 * Checks a picture shown on the whole screen: the viewer fills the screen, and its stage, its bar,
 * its information and the picture as large as it fits are all within it, whichever way the screen
 * is turned.
 */
function viewerFits(tag: string): string[] {
  const root = document.querySelector(tag)?.shadowRoot;
  const viewer = root?.querySelector(".viewer");
  if (!root || !viewer) return [];
  const screen = { width: window.innerWidth, height: window.innerHeight };
  const problems: string[] = [];
  const within = (name: string, rect: DOMRect): void => {
    if (
      rect.left < -1 ||
      rect.top < -1 ||
      rect.right > screen.width + 1 ||
      rect.bottom > screen.height + 1
    )
      problems.push(
        `the viewer's ${name} reaches past the screen: ${[rect.left, rect.top, rect.right, rect.bottom].map((n) => String(Math.round(n))).join(", ")} on ${String(screen.width)}x${String(screen.height)}`,
      );
  };
  const whole = viewer.getBoundingClientRect();
  if (Math.abs(whole.width - screen.width) > 1 || Math.abs(whole.height - screen.height) > 1)
    problems.push(
      `the viewer is ${String(Math.round(whole.width))}x${String(Math.round(whole.height))} on a ${String(screen.width)}x${String(screen.height)} screen`,
    );
  for (const [name, selector] of [
    ["stage", ".viewer-stage"],
    ["bar", ".viewer-bar"],
    ["information", ".viewer-info"],
    ["caption", ".viewer-caption"],
  ] as const) {
    const element = viewer.querySelector(selector);
    if (element) within(name, element.getBoundingClientRect());
  }
  const stage = viewer.querySelector(".viewer-stage");
  const picture = viewer.querySelector<HTMLImageElement>("img.viewer-media");
  if (stage && picture && !stage.classList.contains("is-zoomed")) {
    const box = picture.getBoundingClientRect();
    const room = stage.getBoundingClientRect();
    // The picture as drawn: its box, fitted to its own shape.
    const ratio = picture.naturalWidth / picture.naturalHeight || 1;
    const width = Math.min(box.width, box.height * ratio);
    const height = width / ratio;
    within(
      "picture",
      new DOMRect(
        box.left + (box.width - width) / 2,
        box.top + (box.height - height) / 2,
        width,
        height,
      ),
    );
    if (Math.abs(box.width - room.width) > 1 || Math.abs(box.height - room.height) > 1)
      problems.push("the picture does not fill the stage it is fitted in");
    if (width < room.width - 1 && height < room.height - 1)
      problems.push("the picture is smaller than the stage on both sides");
  }
  if (stage && picture && stage.classList.contains("is-zoomed")) {
    // Zoomed, the picture as drawn covers the stage along each side it is larger than, and is in
    // the middle along a side it is not.
    const box = picture.getBoundingClientRect();
    const room = stage.getBoundingClientRect();
    const ratio = picture.naturalWidth / picture.naturalHeight || 1;
    const width = Math.min(box.width, box.height * ratio);
    const height = width / ratio;
    const left = box.left + (box.width - width) / 2;
    const top = box.top + (box.height - height) / 2;
    for (const [side, start, size, roomStart, roomSize] of [
      ["width", left, width, room.left, room.width],
      ["height", top, height, room.top, room.height],
    ] as const) {
      const covers = start <= roomStart + 1 && start + size >= roomStart + roomSize - 1;
      const centred = Math.abs(start + size / 2 - (roomStart + roomSize / 2)) <= 1;
      if (size >= roomSize ? !covers : !centred)
        problems.push(`the zoomed picture leaves the stage's ${side} uncovered or off its middle`);
    }
  }
  return problems;
}

function layout({ tag, box }: { tag: string; box: string }): string[] {
  const root = document.querySelector(tag)?.shadowRoot;
  const body = root?.querySelector(box);
  if (!root || !body) return ["no card"];
  const problems: string[] = [];
  const style = getComputedStyle(body);
  const right =
    body.getBoundingClientRect().right -
    parseFloat(style.paddingRight) -
    parseFloat(style.borderRightWidth);
  // Every character shown, in the order read, with the box it is drawn in.
  const chars: { char: string; at: number; rect: DOMRect; node: Text; free: boolean }[] = [];
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.textContent;
    const parent = node.parentElement;
    if (text.trim() === "" || !parent || parent.closest(".sr")) continue;
    let clip = Infinity;
    for (let element: Element | null = parent; element && element !== body;) {
      if (getComputedStyle(element).overflowX !== "visible")
        clip = Math.min(clip, element.getBoundingClientRect().right);
      element = element.parentElement;
    }
    const cell = parent.closest(".part, .kid, .children > .child, .ov-main, .ov-aside");
    const edge = Math.min(right, cell ? cell.getBoundingClientRect().right : right);
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      const end = Math.min(rect.right, clip);
      if (rect.width > 0 && end > edge + 1)
        problems.push(
          `"${text.trim().slice(0, 24)}" reaches ${String(Math.round(end - edge))} px past its column`,
        );
    }
    // Aula's own long words, as a link in a note, may break anywhere; the cards' words may not.
    const free = parent.closest(".note-text, .plan-text") !== null;
    for (let index = 0; index < text.length; index++) {
      range.setStart(node, index);
      range.setEnd(node, index + 1);
      const [rect] = range.getClientRects();
      if (rect && rect.height > 0)
        chars.push({ char: text.charAt(index), at: index, rect, node, free });
    }
  }
  const visible = chars.filter((item) => !/[\s\u2060]/.test(item.char));
  const sameLine = (a: DOMRect, b: DOMRect): boolean =>
    b.left >= a.right - 1 && b.top < a.bottom - 2 && b.bottom > a.top + 2;
  visible.forEach((item, index) => {
    const next = visible[index + 1];
    const ends = !next || !sameLine(item.rect, next.rect);
    if (ends && /[·–—]/.test(item.char))
      problems.push(
        `a line ends with "${item.char}" in "${item.node.textContent.trim().slice(0, 40)}"`,
      );
    if (
      ends &&
      next &&
      !item.free &&
      next.node === item.node &&
      next.at === item.at + 1 &&
      /\p{L}/u.test(item.char) &&
      /\p{L}/u.test(next.char)
    )
      problems.push(`a word is broken in "${item.node.textContent.trim().slice(0, 40)}"`);
  });
  for (const strip of root.querySelectorAll(".strip")) {
    if (getComputedStyle(strip).display !== "grid") continue;
    const names = [...strip.querySelectorAll(".kid-name, .who-name")];
    const tops = new Set(names.map((name) => Math.round(name.getBoundingClientRect().top)));
    if (tops.size > 1) problems.push(`the children's names stand at ${[...tops].join(", ")} px`);
  }
  // A week's dates stand in one column, whether their days are closed, open or the focus.
  for (const weeks of root.querySelectorAll(".weeks")) {
    const lefts = new Set(
      [...weeks.querySelectorAll(".daycol")].map((day) =>
        Math.round(day.getBoundingClientRect().left),
      ),
    );
    if (lefts.size > 1) problems.push(`a week's dates stand at ${[...lefts].join(", ")} px`);
  }
  for (const time of root.querySelectorAll("time")) {
    // A box for each run of text, on one line unless the time is broken.
    const lines = new Set([...time.getClientRects()].map((rect) => Math.round(rect.bottom)));
    if (lines.size > 1) problems.push(`the time "${time.textContent}" is broken across lines`);
  }
  for (const thing of root.querySelectorAll(".note-pack")) {
    if (thing.scrollHeight > thing.clientHeight + 1)
      problems.push(`"${thing.textContent.slice(0, 24)}" is cut short`);
  }
  return problems;
}

function rendered(tag: string): boolean {
  const root = document.querySelector(tag)?.shadowRoot;
  return root?.querySelector(".body") != null && root.querySelector('[aria-busy="true"]') == null;
}

const set = option("--set") ?? "review";
const out = option("--out") ?? (set === "docs" ? "docs" : "screenshots");
const only = option("--only");
const pattern =
  only === undefined
    ? undefined
    : new RegExp(`^${only.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
const shots = (
  set === "all" ? Object.values(SETS).flatMap((make) => make()) : (SETS[set]?.() ?? [])
).filter((item) => pattern === undefined || pattern.test(name(item)));
if (shots.length === 0) throw new Error(`no shots in set ${set}`);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const done: { file: string; item: Shot; scenario: Scenario }[] = [];
// Every shot is taken, so that one run shows every problem; the script fails at the end.
const failed: string[] = [];
for (const item of shots) {
  const scenario = scenarioNamed(item.scenario);
  const children = scenario.children.slice(0, item.children);
  const range = rangeFor(localTime(new Date(scenario.clock), scenario.zone).day);
  if (range.start !== scenario.monday)
    throw new Error(`${scenario.id}: the store would ask for ${range.start}`);
  const context = await browser.newContext({
    deviceScaleFactor: 2,
    colorScheme: item.theme,
    locale: item.locale,
    timezoneId: scenario.zone,
    ...(item.phone
      ? {
          isMobile: true,
          hasTouch: true,
          viewport:
            item.phone === "portrait" ? PHONE : { width: PHONE.height, height: PHONE.width },
        }
      : // A window on the wall is shot on a kitchen tablet's screen.
        { viewport: { width: item.width + 32, height: item.dialog && item.large ? 800 : 900 } }),
  });
  const tab = await context.newPage();
  await tab.clock.setFixedTime(new Date(scenario.clock));
  // A page of an origin of its own, as a dashboard is, keeps the history the cards' windows write.
  await tab.route(`${DASHBOARD}/**`, (route) =>
    route.fulfill({ contentType: "text/html", body: page(item) }),
  );
  await tab.goto(`${DASHBOARD}/aula`);
  if (item.look !== undefined) {
    await tab.evaluate(
      ([key, look]) => {
        localStorage.setItem(key, JSON.stringify({ look }));
      },
      [STORAGE_KEY, item.look] as const,
    );
  }
  await tab.addScriptTag({ content: shims, type: "module" });
  await tab.addScriptTag({ content: bundle, type: "module" });
  const tag = CARDS[item.card];
  await tab.evaluate(mount, {
    tag,
    config: {
      type: `custom:${tag}`,
      children: item.children === 1 ? children.map((child) => child.child_id) : [],
      packing: PACKING,
      ...(item.large ? { size: "large" } : {}),
      ...item.config,
    },
    children: scenario.children.map((child) =>
      item.shared
        ? { ...child, own: false, reads: item.shared, allowed: [] }
        : {
            ...child,
            reads: [
              ...child.reads,
              "unread" as const,
              ...(item.allow?.includes("read_messages") ? (["messages"] as const) : []),
              ...(item.allow?.includes("contacts") ? (["contacts"] as const) : []),
            ],
            allowed: [
              ...child.allowed,
              ...(item.allow ?? []).filter((change): change is Change => change !== "contacts"),
            ],
          },
    ),
    data: Object.fromEntries(children.map((child) => [childKey(child), scenario.data(child)])),
    range,
    extra: Object.fromEntries(
      children.flatMap((child) => {
        const days = extraWeeks(range, 2, item.browse ?? 0);
        return days
          ? [[extraKey(childKey(child), days), { ...weekData(days.start), ...days }]]
          : [];
      }),
    ),
    events: EVENT_DETAILS,
    answers: {
      "aula_connect/threads": THREADS,
      "aula_connect/message/reply": null,
      "aula_connect/sick/check": {
        route: "aula",
        child_found: true,
        same_institution: true,
        sick_today: false,
        would_send: null,
      },
      "aula_connect/sick/report": { route: "aula" },
      "aula_connect/sick/undo": { route: "aula" },
      "aula_connect/vacations": VACATIONS,
      // Ida has no vacation: she is at school while Oskar is on his.
      "aula_connect/vacations#1001": { vacations: [] },
      "aula_connect/vacation/add": null,
      "aula_connect/vacation/delete": null,
      "aula_connect/vacation_requests": REQUESTS,
      "aula_connect/posts/subscribe": POSTS,
      "aula_connect/albums/subscribe": ALBUMS,
      "aula_connect/unread/subscribe": item.card === "notifications" ? EVERY_UNREAD : UNREAD,
      ...Object.fromEntries(
        UNREAD_KINDS.map((kind) => [
          `aula_connect/notifications/items:${kind}`,
          notificationItems({ kind }),
        ]),
      ),
      "aula_connect/notifications/clear": { cleared: { pictures: 2 } },
      "aula_connect/album": ALBUM,
      "aula_connect/album/seen": { marked: 2 },
      "aula_connect/messages/subscribe": MESSAGE_THREADS,
      "aula_connect/thread": THREAD_MESSAGES,
      "aula_connect/thread/read": { marked: true },
      "aula_connect/thread/reply": { read: true },
      "aula_connect/contact_groups/subscribe": CONTACT_GROUPS,
      "aula_connect/contacts": CONTACTS,
      "aula_connect/opening_hours": OPENING_HOURS,
      "aula_connect/post/seen": { marked: 1 },
      "aula_connect/vacation_request/answer": null,
      ...item.answers,
    },
    today: Object.fromEntries(
      scenario.children.map((child) => [childKey(child), (item.today ?? familyToday)(child)]),
    ),
    states: STATES,
    width: item.phone ? 0 : item.width,
    language: item.locale.slice(0, 2),
    locale: item.locale,
    zone: scenario.zone,
  } satisfies Mount);
  await tab.waitForFunction(rendered, tag, { timeout: 10_000 });
  // A second render measures which plan notes are cut short; fonts settle the measures.
  await tab.evaluate(async (selector) => {
    await document.fonts.ready;
    const card = document.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      selector,
    );
    await card?.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await card?.updateComplete;
  }, tag);
  const errors = (await tab.evaluate(
    () => (window as unknown as { aulaErrors: string[] }).aulaErrors,
    null,
  )) as string[];
  if (errors.length > 0) throw new Error(`${name(item)}: ${errors.join("; ")}`);
  for (let step = 0; step < Math.abs(item.browse ?? 0); step++) {
    await tab.evaluate(
      async ({ selector, target }) => {
        const card = document.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
          selector,
        );
        card?.shadowRoot?.querySelector<HTMLElement>(target)?.click();
        await new Promise((resolve) => setTimeout(resolve, 50));
        await card?.updateComplete;
      },
      { selector: tag, target: `.nav-step[data-step="${(item.browse ?? 0) < 0 ? "-1" : "1"}"]` },
    );
  }
  if (item.click !== undefined) {
    await tab.evaluate(
      async ({ selector, target }) => {
        const card = document.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
          selector,
        );
        card?.shadowRoot?.querySelector<HTMLElement>(target)?.click();
        await card?.updateComplete;
      },
      { selector: tag, target: item.click },
    );
  }
  if (item.dialog !== undefined) {
    // A tap with the mouse, as a finger's: the browser shows no focus ring for it.
    await tab.locator(`${tag} ${item.dialog}`).click();
    await tab.evaluate(async (selector) => {
      const card = document.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
        selector,
      );
      // The event's details come after a task.
      await new Promise((resolve) => setTimeout(resolve, 50));
      await card?.updateComplete;
    }, tag);
    for (const target of item.then ?? []) {
      await tab.evaluate(
        async ({ selector, button }) => {
          const card = document.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
            selector,
          );
          card?.shadowRoot?.querySelector<HTMLElement>(button)?.click();
          // What the window sends is answered after a task, and its threads after another.
          await new Promise((resolve) => setTimeout(resolve, 100));
          await card?.updateComplete;
        },
        { selector: tag, button: target },
      );
    }
  }
  if (item.touches) {
    // The fingers, as the phone's touch screen sends them: down, moving in steps, and up.
    const cdp = await context.newCDPSession(tab);
    const size = tab.viewportSize() ?? PHONE;
    const middle = { x: size.width / 2, y: size.height / 2 };
    const touch = (type: string, points: readonly { x: number; y: number }[]): Promise<unknown> =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map((point, id) => ({ ...point, id })),
      });
    for (const gesture of item.touches) {
      if ("tap" in gesture) {
        const at = { x: middle.x + gesture.tap.x, y: middle.y + gesture.tap.y };
        await touch("touchStart", [at]);
        await tab.waitForTimeout(60);
        await touch("touchEnd", []);
        await tab.waitForTimeout(gesture.after ?? 150);
        continue;
      }
      const steps = Array.from({ length: 9 }, (_, step) =>
        "swipe" in gesture
          ? [
              {
                x: middle.x + (gesture.swipe.x * step) / 8,
                y: middle.y + (gesture.swipe.y * step) / 8,
              },
            ]
          : [-1, 1].map((side) => ({
              x: middle.x + side * 40 * (1 + ((gesture.pinch - 1) * step) / 8),
              y: middle.y,
            })),
      );
      const [first = [], ...rest] = steps;
      await touch("touchStart", first);
      for (const points of rest) await touch("touchMove", points);
      await touch("touchEnd", []);
      await tab.waitForTimeout(400);
    }
  }
  if (item.rotate) {
    const size = tab.viewportSize() ?? PHONE;
    await tab.setViewportSize({ width: size.height, height: size.width });
    await tab.waitForTimeout(400);
  }
  if (item.wait) await tab.waitForTimeout(item.wait);
  // The layout is measured where the windows' animations end, as the picture is taken.
  await tab.evaluate((selector) => {
    const root = document.querySelector(selector)?.shadowRoot;
    for (const animation of root?.getAnimations() ?? []) animation.finish();
  }, tag);
  const problems = [
    ...((await tab.evaluate(viewerFits, tag)) as string[]),
    ...((await tab.evaluate(layout, { tag, box: ".body" })) as string[]),
    ...(item.dialog === undefined
      ? []
      : ((await tab.evaluate(layout, { tag, box: ".detail-body, .viewer" })) as string[])),
    ...(item.glance === true
      ? ((await tab.evaluate(glance, {
          tag,
          screen: FIRST_SCREEN,
          packing: ((item.config?.packing as unknown[] | undefined) ?? PACKING).length > 0,
        })) as string[])
      : []),
  ];
  if (problems.length > 0) failed.push(`${name(item)}: ${problems.join("; ")}`);
  const file = `${name(item)}.png`;
  await (item.dialog === undefined ? tab.locator(tag) : tab).screenshot({
    path: join(out, file),
    animations: "disabled",
  });
  done.push({ file, item, scenario });
  await context.close();
}
await browser.close();

// A contact sheet, captioning each shot with its card, scenario and look.
const sheet = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Aula Connect cards: ${set}</title><style>
body { margin: 24px; font: 14px/1.4 Roboto, system-ui, sans-serif; background: #f2f2f2; color: #212121; }
main { display: flex; flex-wrap: wrap; gap: 24px; align-items: flex-start; }
figure { margin: 0; background: #fff; padding: 12px; border-radius: 8px; }
img { display: block; width: var(--w); }
figcaption { margin-top: 8px; max-width: var(--w); }
figcaption b { display: block; }
</style></head><body>
<h1>Aula Connect cards: ${set} (${String(done.length)} shots)</h1>
<main>
${done
  .map(
    ({ file, item, scenario }) => `<figure style="--w: ${String(Math.min(item.width, 420))}px">
<a href="${file}"><img src="${file}" alt="${item.card} card, ${scenario.title}"></a>
<figcaption><b>${item.card} card · ${scenario.title}</b>${String(item.width)} px · ${item.theme} · ${item.primary} · ${item.locale} · ${String(item.children)} ${item.children === 1 ? "child" : "children"}${item.large ? " · large" : ""}${item.tag === undefined ? "" : ` · ${item.tag}`}<br><code>${file}</code></figcaption>
</figure>`,
  )
  .join("\n")}
</main></body></html>
`;
// The README's set lives in the repository, where only its pictures belong.
if (set !== "docs") writeFileSync(join(out, "index.html"), sheet);
console.info(`Wrote ${String(done.length)} shots to ${out}`);
if (failed.length > 0)
  throw new Error(`${String(failed.length)} shots failed:\n${failed.join("\n")}`);
