/**
 * Renders the built cards with made-up data in Chromium, as Home Assistant shows them: on its own
 * design tokens (`scripts/ha-tokens.css`), in a light or dark theme, with a primary colour as a
 * theme sets it, at a fixed time. Run `npm run build` first, then
 * `node scripts/screenshot.ts --set docs`, or `--set review|round|extra|family|phone|all --out DIR`
 * with a directory outside the repository, and `--only GLOB` for some shots.
 * Playwright with Chromium is installed outside the repository; Roboto is used when installed.
 *
 * Each shot is a scenario of `tests/fixtures/scenarios.ts`, so that it shows a tested case. The
 * page's connection answers only the range the store is expected to ask for: a change of the
 * range policy fails the script. So does a shot whose layout is broken: text past the card's or
 * its column's edge, a time broken across lines, a line that ends with a dot or a dash, a word
 * broken where it need not be, or a thing to bring cut short. A shot of a lesson's or an event's window is of the screen, the
 * window's text checked as the card's.
 *
 * @packageDocumentation
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import * as mdi from "@mdi/js";

import { addDays, localTime } from "../src/core/dates.ts";
import { STORAGE_KEY } from "../src/core/selection.ts";
import { extraKey, rangeFor } from "../src/core/store.ts";
import {
  childKey,
  type Change,
  type Child,
  type DayRange,
  type PackChange,
  type PackContent,
  type PackThing,
  type PackItem,
  type Read,
  type WeekData,
} from "../src/core/types.ts";
import { subjectNamer } from "../src/model/subjects.ts";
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
  goneHomeOf,
  todayOf as familyToday,
  EVERY_UNREAD,
  unreadItem,
  notificationItems,
  notificationOf,
  attachedOf,
  drawnFace,
  fileAt,
  threadOf,
  UNREAD,
  VACATIONS,
  NOTIFICATION_KINDS,
} from "../tests/fixtures/family.ts";
import { GO_HOME_WITH, plansOf } from "../tests/fixtures/plans.ts";
import { type Wire, wireChild, wirePlans, wireWeek } from "../tests/fixtures/wire.ts";
import {
  daysWith,
  listedVacations,
  sickChecked,
  todayFacts,
  toldByPlans,
  wireOpening,
  wireVacations,
  type OpeningTold,
  type TodayTold,
} from "../tests/fixtures/days.ts";
import {
  EVENT_DETAILS,
  local,
  MEETING_TIMES,
  packChange,
  packItem,
  packThing,
  weekData,
} from "../tests/fixtures/week.ts";

/** Where the page stands: a reserved name, never asked of the network, as the page is routed. */
const DASHBOARD = "http://dashboard.invalid";

interface Page {
  clock: { setFixedTime(time: Date): Promise<void> };
  route(
    url: string,
    handler: (route: {
      request(): { url(): string };
      fulfill(response: { contentType: string; body: string | Buffer }): Promise<void>;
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

// Every set but the documentation's is written outside the repository, where `--out` says: asked
// before Playwright, which a run refused needs not have.
const set =
  option("--set") ?? refuse("give the set to render: --set docs, or another with --out DIR");
const out =
  option("--out") ??
  (set === "docs"
    ? "docs"
    : refuse(`the set ${set} is written outside the repository: give --out DIR`));

function refuse(why: string): never {
  throw new Error(why);
}

// Playwright is installed globally in the development container, not as a dependency.
const { chromium } = createRequire(import.meta.url)("playwright") as {
  chromium: { launch(options: { env: Record<string, string | undefined> }): Promise<Browser> };
};

const CARDS = {
  week: "aula-connect-week-card",
  children: "aula-connect-children-card",
  overview: "aula-connect-overview-card",
  important: "aula-connect-important-card",
  news: "aula-connect-news-card",
  presence: "aula-connect-presence-card",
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
  /** The overview's look, as the children's bar keeps it in the browser; rows unless given. */
  readonly look?: "rows" | "columns" | "board";
  /** Configuration besides the children. */
  readonly config?: Readonly<Record<string, unknown>>;
  /** A suffix for the name, for a configuration of its own. */
  readonly tag?: string;
  /** A selector in the card to click before the shot, such as a row to open. */
  readonly click?: string;
  /** The weeks the week card is browsed to before the shot, with its steps. */
  readonly browse?: number;
  /** A lesson's or an event's button to open the window of, after `click`: a shot of the screen. */
  readonly dialog?: string;
  /** Buttons in the window to tap, options of a list to choose, or fields to type into, in order, after it opened. */
  readonly then?: readonly (string | Typed)[];
  /** The children's day as it is now, when not the made-up one. */
  readonly today?: (child: Child) => TodayTold;
  /** What `aula_connect/event` answers, by the event's id, over the made-up events. */
  readonly events?: Readonly<Record<number, unknown>>;
  /** What commands answer, over the made-up answers, as `answers` in the page has them. */
  readonly answers?: Readonly<Record<string, unknown>>;
  /** How many milliseconds a command's answer, or a subscription's first, is held back, by its type. */
  readonly delays?: Readonly<Record<string, number>>;
  /** Whether the shot is taken while what the card shows is still coming. */
  readonly coming?: boolean;
  /** Changes the children's entries allow besides the made-up ones, and "contacts" for the contact lists to be read. */
  readonly allow?: readonly (Change | "contacts")[];
  /** A phone, held upright or on its side: a touch screen without a mouse, at a phone's size. */
  readonly phone?: "portrait" | "landscape";
  /** What the fingers do on the screen, around its middle, in order, after `then`. */
  readonly touches?: readonly Gesture[];
  /** An element in the card scrolled into view, its foot at the screen's, before the shot: the end of a long window. */
  readonly scroll?: string;
  /** Milliseconds to wait before the shot, after the taps and swipes. */
  readonly wait?: number;
  /** Whether the phone is turned to its other side after the taps and swipes. */
  readonly rotate?: boolean;
  /** What a login that belongs to another lets the user signed in read; the user's own unless given. */
  readonly shared?: readonly Read[];
  /** What Aula Connect sends of what a child brings, from its data; the standard's sports and swimming unless given. */
  readonly pack?: Packed;
  /** What the family ticked, from the child's data with what it brings: the tasks and the things. */
  readonly ticked?: Ticked;
  /** Whether the connection to Home Assistant is down when the shot is taken. */
  readonly offline?: boolean;
}

/** What the family ticked done and packed, from a child's data. */
type Ticked = (child: Child, data: WeekData) => Pick<WeekData, "tasks" | "pack">;

/** What Aula Connect sends of what a child brings, worked out from the child's data. */
type Packed = (
  child: Child,
  data: WeekData,
) => Pick<WeekData, "pack" | "changes" | "things"> & Partial<Pick<WeekData, "used">>;

/**
 * What a finger or two do on a touch screen, from its middle: a finger's swipe by so far, a tap
 * so far from the middle and the milliseconds waited after it, or two fingers 80 pixels apart
 * pinched to so many times that.
 */
/** A field in the window and the words typed into it. */
interface Typed {
  readonly field: string;
  readonly text: string;
}

type Gesture =
  | { readonly swipe: { readonly x: number; readonly y: number } }
  | { readonly tap: { readonly x: number; readonly y: number }; readonly after?: number }
  | { readonly pinch: number };

/** The phone the phone shots are taken on: its screen in CSS pixels. */
const PHONE = { width: 390, height: 844 } as const;

/**
 * Returns what a child brings on each day of its data: for each subject held, in the order of
 * its lessons, what `rule` gives for it and the child, each thing once a day, as Aula Connect
 * works it out from the family's standard.
 */
function packDays(
  data: WeekData,
  rule: (subject: string, day: string) => readonly PackItem[],
): Record<string, PackItem[]> {
  const namer = subjectNamer([]);
  const days: Record<string, PackItem[]> = {};
  for (const lesson of data.lessons ?? []) {
    const day = lesson.start.slice(0, 10);
    const items = (days[day] ??= []);
    for (const item of rule(namer(lesson.title).name, day)) {
      if (!items.some((known) => known.name === item.name))
        items.push({ ...item, subject: lesson.title, subject_key: lesson.subject_key });
    }
  }
  return Object.fromEntries(Object.entries(days).filter(([, items]) => items.length > 0));
}

// What a family would set up: the things to bring for sports and swimming.
const SPORTS: Readonly<Record<string, readonly string[]>> = {
  Idræt: ["Idrætstøj", "Indendørssko", "Håndklæde"],
  Svømning: ["Badetøj", "Håndklæde"],
};
const STANDARD: Packed = (_child, data) => ({
  pack: packDays(data, (subject) => (SPORTS[subject] ?? []).map((name) => packItem(name))),
  changes: [],
  things: [],
});

// The whole timetable, unfolded; the parent–teacher meeting and the lesson with a substitute.
const UNFOLD = '[data-block="timetable"] .more';
const MEETING = '.opens[data-detail$="|4711"]';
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

// An invitation answered, and a meeting booked, in the event's window, where the login allows it.
const PARTY = '.opens[data-detail$="|4712"]';
const ANSWERING = { click: UNFOLD, allow: ["event_answers"], scroll: "dialog .event-act" } as const;
const ATTENDING = 'dialog [aria-labelledby="answer-choice"] .choice:nth-child(1)';
const NOT_ATTENDING = 'dialog [aria-labelledby="answer-choice"] .choice:nth-child(2)';
const MORE_ADULTS = "dialog .counters > .counter:nth-child(1) button:last-of-type";
const MORE_CHILDREN = "dialog .counters > .counter:nth-child(2) button:last-of-type";
const ONCE = 'dialog [aria-labelledby="answer-scope"] .choice:nth-child(1)';
const DECLINE_MEETING = "dialog .event-act .text-button.danger";

// The meeting with no time booked for Ida yet, its second free time chosen.
const UNBOOKED_MEETING = {
  4711: {
    ...EVENT_DETAILS[4711],
    booked: null,
    deadline_passed: false,
    meeting: {
      can_book: true,
      per_time: 1,
      times: MEETING_TIMES.map((time) => ({ ...time, own: false })),
    },
    children: [{ id: 1001, booked: null }],
  },
};

// The party asked of one Friday of a series, which Aula lets the guardian answer as a whole.
const PARTY_SERIES = {
  4712: { ...EVENT_DETAILS[4712], series: { occurrence: "2026-10-30", can_answer_series: true } },
};

// What the family's cards act on: the overview's looks, the steps of reporting a child sick,
// and the vacations.
const SICK = '[data-detail="sick"]';
const IDA_SICK = "dialog .face-choice";
const REQUEST_ROW = '.family-row[data-detail="request|1001|91"]';
const ADD_VACATION = '[data-detail="vacation-add"]';
const PRESENCE = '.presence[data-detail="presence|1001"]';
const IMPORTANT = '[data-detail="important|1001"]';

// Coming and going's tabs: Absence, with sickness, vacations or both, and Pickup people.
const ABSENCE = { click: "#kg-tab-absence" } as const;
const SICK_ONLY = { ...ABSENCE, config: { vacation: false } } as const;
const VACATION_ONLY = { ...ABSENCE, config: { sick: false } } as const;
const PICKUP = { click: "#kg-tab-pickup" } as const;

// Ida's weekly Thursday, today, in Times's sheet: the times used most behind the pick-up time's
// button, sent home and saved, and the series changed as a whole, every other week, over times
// saved before.
const IDA_THURSDAY = '[data-row="1001|2026-10-29"]';
const PLAN_SUGGEST = 'dialog .kg-suggest-open[data-suggest="exit"]';
const PLAN_SEND_HOME = 'dialog #kg-type option[value="send_home"]';
const PLAN_SAVE = "dialog .kg-save";
const PLAN_EVERYONE = ".kg-tider > .kg-edit .kg-edit-all";
const PLAN_SCOPE = "dialog .kg-scope-toggle";
const PLAN_REPEAT = 'dialog .kg-step-row[data-step="repeat"]';
const PLAN_EVERY_2_WEEKS = "dialog .kg-repeat label.kg-radio:nth-of-type(3)";
const SHEET_SHOTS = [
  { tag: "sheet" },
  { then: [PLAN_SUGGEST], tag: "sheet-suggest" },
  { then: [PLAN_SEND_HOME, PLAN_SAVE], tag: "sheet-saved" },
  {
    dialog: PLAN_EVERYONE,
    then: [
      'dialog .kg-suggest-open[data-suggest="entry"]',
      "dialog .kg-suggest-item",
      PLAN_SEND_HOME,
      PLAN_SAVE,
    ],
    delays: { "aula_connect/plan/save": 60_000 },
    tag: "sheet-saving",
  },
] as const;
const PLANNING = { children: 2, allow: ["presence_plans"] } as const;

// Ida's institution closes early today, and Oskar's is closed for a planning day.
const HOURS_ANSWERS = {
  "aula_connect/opening_hours/get#1001": {
    ...OPENING_HOURS,
    days: OPENING_HOURS.days.map((day) =>
      day.date === "2026-10-29" ? { ...day, close: "14:00" } : day,
    ),
  },
  "aula_connect/opening_hours/get#1002": {
    closed_days: [
      ...OPENING_HOURS.closed_days,
      { name: "Planlægningsdag", start: "2026-10-29", end: "2026-10-30" },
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

// The album whose first picture's original cannot be loaded, its address being of no host.
const NO_ORIGINAL = {
  ...ALBUM,
  media: ALBUM.media.map((media, index) =>
    index === 0 ? { ...media, file: "https://original.invalid/1.jpg" } : media,
  ),
};

// A thread longer than the screen: its window opens at the newest message.
function olderThread(id: number, subject: string, time: string, text: string, children: number[]) {
  return threadOf({
    id,
    subject,
    time,
    text,
    child_ids: children,
    started_by: "Karen Lund",
    participants: ["Karen Lund"],
  });
}

// The threads further back than the newest, as a page of them answers: the last there is.
const OLDER_THREADS = {
  threads: [
    olderThread(590, "Høstferie", "2026-10-09T13:30:00+02:00", "<p>God ferie.</p>", [1001, 1002]),
    olderThread(589, "Glemt madkasse", "2026-10-02T15:10:00+02:00", "<p>Den er her.</p>", [1002]),
    olderThread(588, "Klassens time", "2026-09-24T09:00:00+02:00", "<p>Om trivsel.</p>", [1001]),
  ],
  more: false,
};

const LONG_THREAD = {
  ...THREAD_MESSAGES,
  messages: [
    ...THREAD_MESSAGES.messages,
    ...Array.from({ length: 8 }, (_, index) => ({
      id: `long${String(8 - index)}`,
      kind: "message",
      time: `2026-10-1${String(8 - index)}T12:00:00+02:00`,
      html: `<p>Besked ${String(8 - index)}. Husk at se i ugeplanen, der kan stå vigtig information.</p>`,
      from: { name: "Karen Lund", role: "employee", own: false },
      attachments: [],
    })),
  ],
};

/** The made-up people's drawn faces, by the last part of their pictures' addresses. */
const FACES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries({
    Alma: "#e3c9b0",
    Bo: "#c4d6e6",
    Ida: "#e8d9c5",
    Karen: "#cfe0d0",
    Kim: "#d9cde4",
    Mette: "#ecd3d3",
    Sam: "#d3dcc3",
  }).map(([name, color]) => [`face${name}`, drawnFace(color)]),
);

// A letter of two pages, as a school attaches one, written as a PDF is.
const LETTER = pdfOf([
  ["Tur til skoven", "Fredag tager vi i skoven med hele klassen.", "Vi går fra skolen klokken 9."],
  ["Husk", "Regnjakke, støvler og madpakke.", "Vi er tilbage klokken 13."],
]);

/** Returns a PDF of a page for each list of lines, the first line of each its heading. */
function pdfOf(pages: readonly (readonly string[])[]): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${String(pages.length)} /Kids [${pages.map((_, index) => `${String(4 + 2 * index)} 0 R`).join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ...pages.flatMap((lines, index) => {
      const text = lines
        .map((line, at) =>
          at === 0
            ? `/F1 28 Tf 60 760 Td (${line}) Tj /F1 14 Tf 0 -20 Td`
            : `0 -26 Td (${line}) Tj`,
        )
        .join("\n");
      const stream = `BT ${text} ET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${String(5 + 2 * index)} 0 R >>`,
        `<< /Length ${String(stream.length)} >>\nstream\n${stream}\nendstream`,
      ];
    }),
  ];
  let body = "%PDF-1.4\n";
  const starts = objects.map((object, index) => {
    const start = body.length;
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
    return start;
  });
  const table = starts.map((start) => `${String(start).padStart(10, "0")} 00000 n \n`).join("");
  body += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${table}trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(body.length)}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

// What is attached: pictures and a video of the album's, a letter, and a list to be saved.
const ATTACHED = [
  ...ALBUM.media.slice(0, 4).map((media, index) =>
    attachedOf({
      name: `Skovtur ${String(index + 1)}.${media.video ? "mp4" : "jpg"}`,
      kind: "media",
      format: media.video ? "video" : "picture",
      preview: media.thumbnail,
      file: media.file,
    }),
  ),
  attachedOf({ name: "Forældrebrev uge 44.pdf", format: "pdf", file: fileAt("letter") }),
  attachedOf({ name: "Pakkeliste.docx", file: fileAt("list") }),
];

// A thread whose newest message has pictures, a letter, a list, a link and a document attached.
const ATTACHED_THREAD = {
  ...THREAD_MESSAGES,
  messages: THREAD_MESSAGES.messages.map((message, index) =>
    index === 0
      ? {
          ...message,
          attachments: [
            ...ATTACHED,
            attachedOf({ name: "Tilmelding", kind: "link", url: "https://drive.example/liste" }),
            attachedOf({ name: "Referat af forældremøde", kind: "document" }),
          ],
        }
      : message,
  ),
};

const ATTACHED_VIDEO = "dialog .attached-media li:nth-child(3) .gallery-thumb";

// The first post with the same attached to it, as a post's attachments tell of no kind.
const ATTACHED_POST = {
  posts: POSTS.posts.map((post, index) =>
    index === 0
      ? {
          ...post,
          attachments: ATTACHED.map(({ kind, ...attached }) => ({
            ...attached,
            media: kind === "media",
          })),
        }
      : post,
  ),
};

// A post as Aula's editor writes one: wrapped in a block, with bold, a link and a list.
const FORMATTED_POSTS = {
  posts: POSTS.posts.map((post, index) =>
    index === 0
      ? {
          ...post,
          html:
            "<div><div><p><strong>Kære forældre</strong></p><p></p>" +
            "<p>Fredag klipper vi julepynt i hele skolen. Børnene må gerne have en <em>saks</em> med.</p><p></p>" +
            "<p>Husk:</p><ul><li>Saks</li><li>Lim<ul><li>gerne en limstift</li></ul></li><li>Glanspapir, hvis I har det</li></ul><ol><li>Vi klipper</li><li>Vi pynter</li></ol><p></p>" +
            '<p>Se programmet <a href="https://example.com/program">her</a>.<br>Med venlig hilsen<br>Indskolingen</p>' +
            "</div></div>",
        }
      : post,
  ),
};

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
    shot("gallery", "thu-1000", tall, {
      ...upright,
      delays: { "aula_connect/album/get": 60_000 },
      tag: "album-coming",
    }),
    shot("gallery", "thu-1000", wide, {
      ...side,
      delays: { "aula_connect/album/get": 60_000 },
      tag: "album-coming",
    }),
    shot("gallery", "thu-1000", wide, { ...side, tag: "album" }),
    shot("gallery", "thu-1000", tall, {
      ...upright,
      answers: { "aula_connect/album/get": NO_ORIGINAL },
      then: picture,
      touches: DOUBLE_TAP,
      wait: 400,
      tag: "picture-original-failed-zoomed",
    }),
    shot("gallery", "thu-1000", tall, { ...upright, then: picture, tag: "picture" }),
    shot("gallery", "thu-1000", wide, { ...side, then: picture, tag: "picture" }),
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
      answers: {
        "aula_connect/thread/subscribe": { ...MESSAGE_THREADS, more: true },
        "aula_connect/thread/list": OLDER_THREADS,
      },
      delays: { "aula_connect/thread/list": 60_000 },
      wait: 200,
      tag: "more-coming",
    }),
    // No page is answered: it fails.
    shot("messages", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      allow: ["read_messages"],
      answers: { "aula_connect/thread/subscribe": { ...MESSAGE_THREADS, more: true } },
      wait: 200,
      tag: "more-failed",
    }),
    shot("messages", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      allow: ["read_messages"],
      answers: {
        "aula_connect/thread/subscribe": { ...MESSAGE_THREADS, more: true },
        "aula_connect/thread/list": OLDER_THREADS,
      },
      wait: 200,
      tag: "no-more",
    }),
    shot("messages", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      allow: ["read_messages"],
      dialog: '[data-detail="thread|601"]',
      tag: "thread",
    }),
    shot("messages", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      allow: ["read_messages"],
      answers: { "aula_connect/thread/get": LONG_THREAD },
      dialog: '[data-detail="thread|601"]',
      tag: "thread-long",
    }),
    shot("messages", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      allow: ["read_messages"],
      answers: {
        "aula_connect/thread/get": {
          ...LONG_THREAD,
          thread: { ...LONG_THREAD.thread, last_read: "long5" },
        },
      },
      dialog: '[data-detail="thread|601"]',
      tag: "thread-unread-from",
    }),
    shot("messages", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      allow: ["read_messages"],
      answers: { "aula_connect/thread/get": ATTACHED_THREAD },
      dialog: '[data-detail="thread|601"]',
      tag: "thread-attachments",
    }),
    ...[
      { tag: "post-attachments" },
      { then: ["dialog .attached-media .gallery-thumb"], tag: "post-picture" },
      { then: [ATTACHED_VIDEO], tag: "post-video" },
      { then: [ATTACHED_VIDEO], touches: [{ swipe: { x: -200, y: 0 } }], tag: "post-video-swiped" },
      { then: ["dialog .attached-open"], wait: 1500, tag: "post-pdf" },
      {
        then: ["dialog .attached-open"],
        // The first tap only waits for the letter to be opened.
        touches: [{ ...TAP, after: 1500 }, { pinch: 2 }, { swipe: { x: 180, y: 300 } }],
        wait: 1500,
        tag: "post-pdf-pinched",
      },
    ].map((look) =>
      shot("news", "thu-1000", tall, {
        children: 2,
        phone: "portrait",
        answers: { "aula_connect/post/subscribe": ATTACHED_POST },
        dialog: '[data-detail="post|9001"]',
        ...look,
      }),
    ),
    shot("messages", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      allow: ["read_messages", "messages"],
      dialog: '[data-detail="thread|602"]',
      tag: "thread-read",
    }),
    shot("presence", "thu-1000", tall, {
      ...VACATION_ONLY,
      children: 2,
      phone: "portrait",
      allow: ["vacations"],
      dialog: ADD_VACATION,
      tag: "add",
    }),
    shot("news", "thu-1000", tall, {
      children: 2,
      phone: "portrait",
      answers: { "aula_connect/post/subscribe": FORMATTED_POSTS },
      dialog: '[data-detail="post|9001"]',
      tag: "post-formatted",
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
      dialog: '.attn-chip[data-detail="attn|news"]',
      tag: "attention-list",
    }),
    // What waits opens in one window over the overview: a kind's list, and one of it in its place.
    ...(["light", "dark"] as const).flatMap((theme) =>
      [
        { dialog: '.attn-chip[data-detail="attn|messages"]', tag: "waiting-messages" },
        {
          dialog: '.attn-chip[data-detail="attn|messages"]',
          then: ['dialog [data-detail="list|thread|601"]'],
          tag: "waiting-thread",
        },
        {
          dialog: '.attn-chip[data-detail="attn|news"]',
          then: ['dialog [data-detail^="list|post|"]'],
          tag: "waiting-post",
        },
        {
          dialog: '.attn-chip[data-detail="attn|news"]',
          then: ['dialog [data-detail^="list|post|"]', "dialog .detail-back"],
          tag: "waiting-back",
        },
        { dialog: '.attn-chip[data-detail="attn|gallery"]', tag: "waiting-gallery" },
      ].map((look) =>
        shot("overview", "thu-1000", tall, { ...WAITING, theme, phone: "portrait", ...look }),
      ),
    ),
    shot("overview", "thu-1000", tall, { ...BAGGED, phone: "portrait", tag: "things" }),
    shot("overview", "thu-1000", tall, {
      ...BAGGED,
      phone: "portrait",
      dialog: '.nx-chip-more[data-detail$="|Idrætstaske"]',
      tag: "thing",
    }),
    shot("overview", "thu-1000", tall, {
      ...BAGGED,
      phone: "portrait",
      look: "board",
      tag: "things-board",
    }),
    shot("overview", "thu-1000", tall, {
      ...BAGGED,
      phone: "portrait",
      look: "board",
      dialog: '.nx-tile-more[data-detail$="|Idrætstaske"] >> nth=0',
      tag: "thing-board",
    }),
    shot("week", "thu-1000", tall, {
      ...BAGGED,
      children: 1,
      phone: "portrait",
      dialog: '[data-block="task"] button[data-detail$="|Idrætstaske"] >> nth=0',
      tag: "thing",
    }),
    shot("overview", "thu-1000", tall, {
      ...CHANGED,
      phone: "portrait",
      dialog: ".nx-pack .nx-pack-head .nx-action >> nth=0",
      then: PACK_EDITS,
      answers: PACK_PREVIEW,
      tag: "pack-change",
    }),
    shot("overview", "thu-1000", tall, { ...CHANGED, phone: "portrait", tag: "pack-changed" }),
    shot("overview", "thu-1000", tall, {
      ...CHANGED,
      phone: "portrait",
      dialog: '.nx-chip-more[data-detail$="|Idrætstaske"] >> nth=0',
      tag: "pack-changed-thing",
    }),
    shot("week", "thu-1000", tall, {
      ...CHANGED,
      children: 1,
      phone: "portrait",
      tag: "pack-week-changes",
    }),
    shot("overview", "thu-1000", tall, {
      ...CHANGED,
      phone: "portrait",
      look: "board",
      dialog: '.nx-tile-more[data-detail$="|Idrætstaske"] >> nth=0',
      tag: "pack-changed-board",
    }),
  ];
}

// The standard's things: the bag holds what each child takes.
const THINGS: readonly PackThing[] = [
  packThing("Idrætstaske", "mdi:bag-personal", false),
  packThing("Drikkedunk", null, false),
  packThing("Madpakke", null, false),
  packThing("Håndklæde", "mdi:shower-head", false),
  packThing("Voks", "mdi:hair-dryer-outline", false),
  packThing("Hårelastik", null, false),
];

/** Returns what the bag holds for a child, `shoes` its shoes. */
function bag(child: Child, shoes = "Indendørssko"): PackContent[] {
  return [
    { name: "Idrætstøj", icon: null },
    { name: shoes, icon: null },
    { name: "Håndklæde", icon: "mdi:shower-head" },
    ...(child.child_id === 1002 ? [] : [{ name: "Voks", icon: "mdi:hair-dryer-outline" }]),
    ...(child.child_id === 1001 ? [{ name: "Hårelastik", icon: null }] : []),
  ];
}

const LUNCH = packItem("Madpakke");

/** Returns the standard's things for a subject and a child, the bag holding `shoes`. */
function bagged(child: Child, subject: string, shoes?: string): PackItem[] {
  if (subject === "Idræt")
    return [
      packItem("Idrætstaske", {
        icon: "mdi:bag-personal",
        contents: bag(child, shoes),
        changed: shoes !== undefined,
      }),
      packItem("Drikkedunk"),
    ];
  return subject === "Dansk" && child.child_id === 1001 ? [LUNCH] : [];
}

const BAGGED = {
  children: 2 as const,
  pack: ((child, data) => ({
    pack: packDays(data, (subject) => bagged(child, subject)),
    changes: [],
    things: [...THINGS],
  })) satisfies Packed,
};

// The overview, with Ida's first task from Thursday on done and the first thing of every
// day packed.
const TICKED = {
  ...BAGGED,
  ticked: ((_child, data) => {
    const first = (data.tasks ?? []).find(
      (task) => task.type === "task" && task.date >= "2026-10-29",
    );
    return {
      tasks: (data.tasks ?? []).map((task) => (task === first ? { ...task, done: true } : task)),
      pack: Object.fromEntries(
        Object.entries(data.pack).map(([day, items]) => [
          day,
          items.map((item, index) => (index === 0 ? { ...item, packed: true } : item)),
        ]),
      ),
    };
  }) satisfies Ticked,
};

// The overview with everything of every day packed.
const ALL_PACKED = {
  ...TICKED,
  ticked: ((_child, data) => ({
    tasks: data.tasks,
    pack: Object.fromEntries(
      Object.entries(data.pack).map(([day, items]) => [
        day,
        items.map((item) => ({ ...item, packed: true })),
      ]),
    ),
  })) satisfies Ticked,
};

// The changes Lise and an automation made: Ida's indoor shoes swapped this Thursday, a bike
// helmet every day from Monday, and no packed lunch next week.
const SHOES = packChange("c1", {
  from: "2026-10-29",
  to: "2026-10-29",
  where: { kind: "thing", name: "Idrætstaske" },
  thing: "Indesko",
  replaces: "Indendørssko",
});
const HELMET = packChange("c2", {
  children: [1001, 1002],
  from: "2026-11-02",
  to: null,
  kind: "add",
  where: { kind: "day", name: null },
  thing: "Cykelhjelm",
  replaces: null,
  author: null,
});
const NO_LUNCH = packChange("c3", {
  from: "2026-11-02",
  to: "2026-11-06",
  kind: "remove",
  where: { kind: "subject", name: "DAN" },
  thing: null,
  replaces: "Madpakke",
  author: "Peter Testesen",
});

const CHANGED = {
  children: 2 as const,
  pack: ((child, data) => {
    const ida = child.child_id === 1001;
    const pack = packDays(data, (subject, day) =>
      bagged(child, subject, ida && day === SHOES.from ? "Indesko" : undefined).filter(
        (item) => !(ida && item.name === "Madpakke" && day >= "2026-11-02" && day <= "2026-11-06"),
      ),
    );
    for (const [day, items] of Object.entries(pack)) {
      if (day >= "2026-11-02") items.push(packItem("Cykelhjelm", { changed: true }));
    }
    const changes: PackChange[] = ida ? [SHOES, HELMET, NO_LUNCH] : [HELMET];
    return { pack, changes, things: [...THINGS] };
  }) satisfies Packed,
};

// Chestnuts for Ida this Thursday, typed with a leaf; a costume typed before, with its masks.
const NUTS = packChange("c4", {
  from: "2026-10-29",
  to: "2026-10-29",
  kind: "add",
  where: { kind: "day", name: null },
  thing: "Kastanjer",
  replaces: null,
  icon: "mdi:leaf",
});
const ICONED = {
  children: 2 as const,
  pack: ((child, data) => {
    const changed = CHANGED.pack(child, data);
    if (child.child_id !== 1001) return changed;
    changed.pack[NUTS.from]?.push(packItem("Kastanjer", { icon: "mdi:leaf", changed: true }));
    return {
      ...changed,
      changes: [...changed.changes, NUTS],
      used: [packThing("Kastanjer", "mdi:leaf"), packThing("Fastelavnskostume", "mdi:drama-masks")],
    };
  }) satisfies Packed,
};

// What Aula Connect previews of the edits below: the costume holds nothing, and taking out the
// wax, the first edit, changes nothing for Oskar, whose bag holds none.
const PACK_PREVIEW = {
  "aula_connect/pack/preview": {
    children: [
      { child_id: 1001, pack: [packItem("Fastelavnskostume", { changed: true })], idle: [] },
      { child_id: 1002, pack: [], idle: [0] },
    ],
  },
};

// A swim bag for Ida, which holds her swimwear, a towel and shampoo, as Aula Connect previews it.
const SWIM_BAG = packThing("Svømmetaske", "mdi:bag-personal", false);
const SWIMMING = {
  children: 2 as const,
  pack: ((child, data) => {
    const changed = ICONED.pack(child, data);
    return { ...changed, things: [...changed.things, SWIM_BAG] };
  }) satisfies Packed,
  answers: {
    "aula_connect/pack/preview": {
      children: [
        {
          child_id: 1001,
          pack: [
            packItem(SWIM_BAG.name, {
              icon: SWIM_BAG.icon,
              changed: true,
              contents: [
                { name: "Badetøj", icon: null },
                { name: "Håndklæde", icon: "mdi:shower-head" },
                { name: "Shampoo", icon: null },
              ],
            }),
          ],
          idle: [],
        },
      ],
    },
  },
};

// Ida's wax taken out of her bag and the costume typed before added for the day, for Oskar too.
const PACK_EDITS: readonly string[] = [
  'dialog .pack-out[data-pick="out|voks"]',
  'dialog .pack-add-line[data-pick="add|day"]',
  "dialog .choices .choice:nth-child(4)",
  "dialog .pack-pick-done",
  'dialog [aria-labelledby="pack-for"] .choice:nth-child(2)',
];

/** The window changing what is brought, the icon of a thing typed in it, every icon offered, and the icon set in the thing's window. */
function iconShots(theme: "light" | "dark", locale: "da" | "en-US"): Shot[] {
  const tall = PHONE.width - 32;
  const ret = {
    ...ICONED,
    theme,
    locale,
    phone: "portrait" as const,
    dialog: ".nx-pack .nx-pack-head .nx-action >> nth=0",
    then: [
      'dialog .pack-add-line[data-pick="add|day"]',
      { field: "dialog .pack-name", text: locale === "da" ? "Gummistøvler" : "Rain boots" },
    ],
    scroll: '[aria-labelledby="pack-icon"]',
  };
  return [
    shot("overview", "thu-1000", tall, {
      ...ICONED,
      theme,
      locale,
      phone: "portrait",
      dialog: ".nx-pack .nx-pack-head .nx-action >> nth=0",
      then: PACK_EDITS,
      answers: PACK_PREVIEW,
      tag: "pack-change",
    }),
    shot("overview", "thu-1000", tall, {
      ...ICONED,
      theme,
      locale,
      phone: "portrait",
      dialog: ".nx-pack .nx-pack-head .nx-action >> nth=0",
      then: [...PACK_EDITS, 'dialog .pack-until option[value="always"]'],
      answers: PACK_PREVIEW,
      scroll: "dialog .pack-save",
      tag: "pack-change-save",
    }),
    shot("overview", "thu-1000", tall, {
      ...SWIMMING,
      theme,
      locale,
      phone: "portrait",
      dialog: ".nx-pack .nx-pack-head .nx-action >> nth=0",
      then: [
        'dialog .pack-add-line[data-pick="add|day"]',
        { field: "dialog .pack-name", text: SWIM_BAG.name },
        "dialog .pack-pick-done",
        'dialog .pack-holds .pack-out[data-pick="out|håndklæde"]',
        'dialog .pack-add-line[data-pick="add|thing|svømmetaske"]',
        { field: "dialog .pack-name", text: locale === "da" ? "Sæbe" : "Soap" },
        "dialog .pack-pick-done",
      ],
      scroll: 'dialog .pack-add-line[data-pick="add|thing|svømmetaske"]',
      tag: "pack-added-contents",
    }),
    shot("overview", "thu-1000", tall, { ...ret, tag: "pack-icon" }),
    shot("overview", "thu-1000", tall, {
      ...ret,
      then: [...ret.then, ".icon-more"],
      tag: "pack-icon-all",
    }),
    shot("overview", "thu-1000", tall, {
      ...ICONED,
      theme,
      locale,
      phone: "portrait",
      dialog: '.nx-chip-more[data-detail$="|Kastanjer"] >> nth=0',
      tag: "pack-icon-thing",
    }),
  ];
}

// Oskar brings nothing on the day: his Remember says so, with Add.
const EMPTY_PACK = {
  children: 2 as const,
  pack: ((child, data) => {
    const changed = CHANGED.pack(child, data);
    return child.child_id === 1001 ? changed : { ...changed, pack: {} };
  }) satisfies Packed,
};

/** The albums and an album's pictures while they come, and a day that brings nothing. */
function comingShots(theme: "light" | "dark", locale: "da" | "en-US"): Shot[] {
  const tall = PHONE.width - 32;
  const look = { theme, locale, children: 2 as const, phone: "portrait" as const };
  return [
    shot("gallery", "thu-1000", tall, {
      ...look,
      delays: { "aula_connect/album/subscribe": 60_000 },
      coming: true,
      tag: "albums-coming",
    }),
    shot("gallery", "thu-1000", tall, {
      ...look,
      dialog: '[data-detail="album|701"]',
      tag: "album-unseen",
    }),
    shot("overview", "thu-1000", tall, { ...look, ...EMPTY_PACK, tag: "pack-none" }),
  ];
}

/** The child's window, on the day itself and once the overview shows the next. */
function childShots(theme: "light" | "dark", locale: "da" | "en-US"): Shot[] {
  const tall = PHONE.width - 32;
  const look = {
    theme,
    locale,
    children: 2 as const,
    phone: "portrait" as const,
    dialog: '[data-detail="small|1001"]:visible',
  };
  return [
    shot("overview", "thu-1000", tall, { ...look, tag: "child" }),
    shot("overview", "thu-1930", tall, { ...look, tag: "child" }),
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
    "aula_connect/post/subscribe": {
      posts: POSTS.posts.map((post) => ({ ...post, unread: false })),
    },
    "aula_connect/album/subscribe": {
      albums: ALBUMS.albums.map((album) => ({ ...album, unseen_count: 0 })),
    },
  },
};

// The calendar's unread items: the party awaiting an answer, and the meeting with Ida's time to book.
const INVITED = {
  ...WAITING,
  answers: {
    "aula_connect/unread/subscribe": {
      unread: {
        ...UNREAD.unread,
        calendar: [
          unreadItem("5:4712", {
            event_type: "invited_to_event_response_required",
            event_id: 4712,
          }),
          unreadItem("5:4711", {
            event_type: "invited_to_school_home_meeting",
            event_id: 4711,
            child_id: 1001,
          }),
        ],
      },
    },
    "aula_connect/notification/list:calendar": {
      kind: "calendar",
      clearable: true,
      notifications: [
        notificationOf(
          unreadItem("5:4712", {
            event_type: "invited_to_event_response_required",
            event_id: 4712,
          }),
          {
            time: "2026-10-26T09:00:00+01:00",
            title: "Halloween-fest i SFO",
            event: EVENT_DETAILS[4712],
          },
        ),
        notificationOf(
          unreadItem("5:4711", {
            event_type: "invited_to_school_home_meeting",
            event_id: 4711,
            child_id: 1001,
          }),
          {
            time: "2026-10-19T08:12:00+01:00",
            title: "Skole-hjem-samtaler 3.B",
            event: {
              ...UNBOOKED_MEETING[4711],
              deadline: local("2026-11-05", "23:00"),
            },
          },
        ),
      ],
      message_notification_count: null,
    },
  },
};

function family(width: number): Shot[] {
  const look = { children: 2 as const };
  return [
    shot("overview", "thu-1000", width, { ...WAITING, tag: "attention" }),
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
      dialog: '[data-detail^="small|1001"]:visible',
      then: ['[data-detail^="child-hours|1001"]'],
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
    shot("presence", "thu-1000", width, { ...look, ...SICK_ONLY, tag: "sick" }),
    shot("presence", "thu-1000", width, { ...look, ...SICK_ONLY, dialog: SICK, tag: "sick-who" }),
    shot("presence", "thu-1000", width, {
      ...look,
      ...SICK_ONLY,
      dialog: SICK,
      then: [IDA_SICK],
      tag: "sick-form",
    }),
    shot("presence", "thu-1000", width, {
      ...look,
      ...SICK_ONLY,
      dialog: SICK,
      then: [IDA_SICK, "dialog .window-actions .filled-button"],
      tag: "sick-sent",
    }),
    shot("presence", "thu-1000", width, {
      ...look,
      ...SICK_ONLY,
      today: (child) => ({
        ...familyToday(child),
        sick: { route: "aula", sick_today: true, since: "2026-10-28", wrote_yesterday: true },
      }),
      dialog: SICK,
      then: [IDA_SICK],
      tag: "sick-since-yesterday",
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
          planned_entry: null,
          planned_exit: null,
          exit_with: null,
        },
        sick: { route: "aula", sick_today: false, since: "2026-10-28", wrote_yesterday: false },
      }),
      tag: "sick-yesterday",
    }),
    shot("presence", "thu-1000", width, { ...look, ...VACATION_ONLY, tag: "vacation" }),
    shot("presence", "thu-1000", width, {
      ...look,
      ...VACATION_ONLY,
      dialog: REQUEST_ROW,
      tag: "vacation-answer",
    }),
    shot("presence", "thu-1000", width, {
      ...look,
      ...VACATION_ONLY,
      dialog: ADD_VACATION,
      tag: "vacation-add",
    }),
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
      dialog: '[data-detail="contact|53"]',
      tag: "contact",
    }),
    shot("contacts", "thu-1000", width, {
      ...look,
      allow: ["contacts"],
      dialog: '[data-detail="contact|51"]',
      then: ["dialog button.contact-way-value"],
      tag: "contact-map",
    }),
    shot("contacts", "thu-1000", width, {
      ...look,
      allow: ["contacts"],
      dialog: '[data-detail="contact|53"]',
      then: ["dialog .person-button"],
      tag: "contact-picture",
    }),
    shot("presence", "thu-1000", width, { ...look, ...ABSENCE, tag: "absence" }),
    shot("presence", "thu-1000", width, {
      ...look,
      ...ABSENCE,
      today: (child) => ({
        ...familyToday(child),
        vacation_requests_pending: 1,
        sick: {
          route: "aula",
          sick_today: child.child_id === 1002,
          since: null,
          wrote_yesterday: false,
        },
      }),
      tag: "absence-busy",
    }),
    shot("presence", "thu-1000", width, {
      ...look,
      ...ABSENCE,
      today: (child) => ({
        ...familyToday(child),
        sick: {
          route: "aula",
          sick_today: child.child_id === 1002,
          since: null,
          wrote_yesterday: false,
        },
      }),
      dialog: '[data-detail="sick-undo|1002"]',
      tag: "absence-undo",
    }),
  ];
}

const SETS: Record<string, () => Shot[]> = {
  fresh: () => [
    shot("overview", "thu-1000", 380, { ...TICKED, tag: "ticked" }),
    shot("overview", "thu-1000", 1216, { ...TICKED, look: "columns", tag: "columns-ticked" }),
    shot("overview", "thu-1000", 800, { ...TICKED, look: "board", tag: "board-ticked" }),
    shot("overview", "thu-1000", 800, { ...ALL_PACKED, look: "board", tag: "board-packed" }),
    shot("overview", "thu-1000", 380, {
      ...TICKED,
      theme: "dark",
      locale: "en-US",
      tag: "ticked-dark-en",
    }),
    shot("overview", "thu-1000", 1216, { ...TICKED, tag: "ticked-wide" }),
    shot("overview", "thu-1000", 800, {
      ...TICKED,
      look: "board",
      config: { board: { clock: "analog" } },
      answers: HOURS_ANSWERS,
      tag: "board-ticked-analog",
    }),
  ],
  docs: () =>
    inEnglish([
      // The README's tour.
      ...(
        [
          ["overview", 1216, { ...WAITING, tag: "tour" }],
          ["overview", 380, { ...WAITING, tag: "tour" }],
          ["overview", 800, { children: 2, look: "board", theme: "dark", tag: "tour" }],
          ["presence", 380, { ...PLANNING, tag: "tour" }],
          ["important", 380, { children: 2, tag: "tour" }],
          ["news", 380, { children: 2, tag: "tour" }],
          ["gallery", 380, { children: 2, dialog: '[data-detail="album|701"]', tag: "tour" }],
          [
            "messages",
            380,
            {
              children: 2,
              allow: ["read_messages"],
              dialog: '[data-detail="thread|601"]',
              tag: "tour",
            },
          ],
          ["contacts", 380, { children: 2, allow: ["contacts"], tag: "tour" }],
          ["notifications", 380, { ...NOTIFIED, tag: "tour" }],
        ] as const
      ).map(([card, width, look]) => shot(card, "thu-1000", width, { ...look, locale: "en-US" })),
      shot("week", "thu-1010", 380, { locale: "en-US", tag: "tour" }),
      ...iconShots("light", "da").slice(0, 4),
      shot("week", "thu-1010", 380),
      shot("week", "thu-1930", 800),
      shot("week", "sun-1800", 380),
      shot("week", "thu-1010", 380, { browse: -1, tag: "browsed-back" }),
      shot("week", "thu-1930-meeting", 380, { click: UNFOLD, dialog: MEETING, tag: "event" }),
      shot("week", "thu-1930-meeting", 380, {
        ...ANSWERING,
        dialog: PARTY,
        then: [ATTENDING, MORE_ADULTS, MORE_ADULTS, MORE_CHILDREN],
        tag: "invitation",
      }),
      shot("week", "thu-1930-meeting", 380, {
        ...ANSWERING,
        dialog: PARTY,
        events: PARTY_SERIES,
        then: [NOT_ATTENDING, ONCE],
        tag: "invitation-series",
      }),
      shot("week", "thu-1930-meeting", 380, {
        ...ANSWERING,
        dialog: MEETING,
        events: UNBOOKED_MEETING,
        then: ['dialog [aria-labelledby="meeting-times"] .choice:nth-child(2)'],
        tag: "meeting",
      }),
      shot("week", "thu-1930-meeting", 380, {
        ...ANSWERING,
        dialog: MEETING,
        tag: "meeting-booked",
      }),
      shot("week", "thu-1930-meeting", 380, {
        ...ANSWERING,
        dialog: MEETING,
        then: [DECLINE_MEETING],
        tag: "meeting-decline",
      }),
      shot("news", "thu-1000", 380, {
        children: 2,
        answers: { "aula_connect/post/subscribe": ATTACHED_POST },
        dialog: '[data-detail="post|9001"]',
        tag: "attached",
      }),
      shot("children", "thu-1000", 380, { children: 2 }),
      shot("overview", "thu-1000", 380, { children: 2, tag: "rows" }),
      shot("overview", "thu-1000", 380, {
        children: 2,
        today: (child) => ({ ...familyToday(child), vacation_requests_pending: 1 }),
        tag: "request",
      }),
      shot("overview", "thu-1000", 1216, { children: 2, tag: "rows" }),
      shot("overview", "thu-1000", 800, { children: 2, look: "board", tag: "board" }),
      ...([380, 800] as const).flatMap((width) =>
        (["light", "dark"] as const).flatMap((theme) =>
          (["da", "en-US"] as const).map((locale) =>
            shot("overview", "thu-1000", width, {
              children: 2,
              theme,
              locale,
              look: "board",
              config: { board: { clock: "analog" } },
              answers: HOURS_ANSWERS,
              tag: "board-analog",
            }),
          ),
        ),
      ),
      // What is brought and the homework, each ticked.
      ...(["light", "dark"] as const).flatMap((theme) =>
        (["da", "en-US"] as const).flatMap((locale) => [
          shot("overview", "thu-1000", 380, { ...TICKED, theme, locale, tag: "ticked" }),
          shot("overview", "thu-1000", 800, {
            ...TICKED,
            theme,
            locale,
            look: "board",
            tag: "board-ticked",
          }),
        ]),
      ),
      shot("overview", "thu-1000", 1216, { ...TICKED, look: "columns", tag: "columns-ticked" }),
      // The day before, browsed to with ‹: when the children came and went, as it was kept.
      ...(["light", "dark"] as const).flatMap((theme) =>
        (["da", "en-US"] as const).map((locale) =>
          shot("overview", "thu-1000", 380, {
            children: 2,
            theme,
            locale,
            click: '[data-detail="day-previous"]',
            tag: "yesterday",
          }),
        ),
      ),
      // The Christmas holiday, the children back on different days.
      shot("overview", "christmas", 380, {
        children: 2,
        today: () => ({}),
        answers: { "aula_connect/vacation_request/list": { vacation_requests: [] } },
        tag: "break",
      }),
      shot("overview", "thu-1000", 1920, { ...WAITING, tag: "attention" }),
      shot("overview", "thu-1000", 1920, { ...SHARED, tag: "attention-shared" }),
      shot("overview", "thu-1000", 1920, { ...INVITED, tag: "attention-invitations" }),
      shot("overview", "thu-1000", PHONE.width - 32, {
        ...WAITING,
        phone: "portrait",
        tag: "attention",
      }),
      shot("overview", "thu-1000", PHONE.width - 32, {
        ...WAITING,
        phone: "portrait",
        dialog: '.attn-chip[data-detail="attn|news"]',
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
        dialog: '[data-detail="contact|53"]',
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
      shot("presence", "thu-1000", 380, PLANNING),
      ...SHEET_SHOTS.map((sheet) =>
        shot("presence", "thu-1000", 380, { ...PLANNING, dialog: IDA_THURSDAY, ...sheet }),
      ),
      shot("presence", "thu-1000", 380, {
        ...PLANNING,
        dialog: IDA_THURSDAY,
        then: [PLAN_SCOPE, PLAN_REPEAT, PLAN_EVERY_2_WEEKS],
        scroll: "dialog .kg-foot",
        answers: {
          "aula_connect/plan/overlap/get": { overlap: { start: "2026-11-12", end: "2026-12-17" } },
        },
        tag: "overlap",
      }),
      shot("presence", "thu-1000", 380, {
        children: 2,
        ...ABSENCE,
        dialog: SICK,
        then: [IDA_SICK],
        tag: "sick-form",
      }),
      shot("presence", "thu-1000", 380, {
        children: 2,
        ...ABSENCE,
        dialog: REQUEST_ROW,
        tag: "vacation-answer",
      }),
      shot("presence", "thu-1000", 380, { children: 2, ...ABSENCE, tag: "absence" }),
      shot("presence", "thu-1000", 380, { ...PLANNING, ...PICKUP, tag: "pickup" }),
    ]),
  family: () => [
    ...family(380),
    ...family(800),
    ...family(1216),
    shot("overview", "thu-1000", 1920, { ...WAITING, tag: "attention" }),
    shot("overview", "thu-1000", 1920, { ...SHARED, tag: "attention-shared" }),
    ...([380, 800, 1920] as const).map((width) =>
      shot("overview", "thu-1000", width, { ...WAITING, look: "board", tag: "attention-board" }),
    ),
  ],
  phone,
  review: () => [
    ...SCENARIOS.map((item) => shot("week", item.id, 380)),
    // The connection down: every button that changes something waits for it, by a note.
    ...(["light", "dark"] as const).flatMap((theme) => [
      shot("overview", "thu-1000", 400, { theme, children: 2, offline: true, tag: "offline" }),
      shot("week", "thu-1930-meeting", 380, { theme, offline: true, tag: "offline" }),
      shot("week", "thu-1930-meeting", 380, {
        theme,
        offline: true,
        ...ANSWERING,
        dialog: PARTY,
        then: [ATTENDING],
        tag: "offline-answer",
      }),
    ]),
    // A child there: today's window counts how long it has been there.
    ...(["light", "dark"] as const).flatMap((theme) =>
      (["da", "en-US"] as const).map((locale) =>
        shot("overview", "thu-1000", 400, {
          theme,
          locale,
          children: 2,
          dialog: PRESENCE,
          tag: "presence-here",
        }),
      ),
    ),
    // With the pages as subviews, the overview has tiles to them.
    ...(["light", "dark"] as const).flatMap((theme) =>
      (["da", "en-US"] as const).flatMap((locale) =>
        [400, 1216].map((width) =>
          shot("overview", "thu-1000", width, {
            theme,
            locale,
            ...WAITING,
            config: { tabs: false },
            tag: "tiles",
          }),
        ),
      ),
    ),
    // A child gone home, the overview on the next day: its presence opens today's window.
    ...(["light", "dark"] as const).flatMap((theme) =>
      (["da", "en-US"] as const).map((locale) =>
        shot("overview", "thu-1930", 400, {
          theme,
          locale,
          children: 2,
          today: goneHomeOf,
          dialog: PRESENCE,
          tag: "presence-gone",
        }),
      ),
    ),
    ...["thu-1930", "sun-1800"].flatMap((scenario) =>
      (["light", "dark"] as const).map((theme) =>
        shot("week", scenario, 800, { theme, children: 2 }),
      ),
    ),
    shot("week", "thu-1010", 380, { theme: "dark", primary: "yellow" }),
    shot("week", "thu-1010", 380, { primary: "orange" }),
    shot("week", "thu-1010", 304, { primary: "indigo" }),
    shot("week", "thu-1010", 380, { locale: "en-US" }),
    ...SHEET_SHOTS.flatMap((sheet) =>
      (["light", "dark"] as const).flatMap((theme) =>
        (["da", "en-US"] as const).map((locale) =>
          shot("presence", "thu-1000", 380, {
            ...PLANNING,
            dialog: IDA_THURSDAY,
            ...sheet,
            theme,
            locale,
          }),
        ),
      ),
    ),
    ...(["light", "dark"] as const).flatMap((theme) =>
      (["da", "en-US"] as const).flatMap((locale) => [
        shot("contacts", "thu-1000", 380, { children: 2, allow: ["contacts"], theme, locale }),
        shot("contacts", "thu-1000", 380, {
          children: 2,
          allow: ["contacts"],
          theme,
          locale,
          dialog: '[data-detail="contact|53"]',
          tag: "contact",
        }),
      ]),
    ),
    ...(["light", "dark"] as const).flatMap((theme) =>
      (["da", "en-US"] as const).flatMap((locale) => iconShots(theme, locale)),
    ),
    ...(["light", "dark"] as const).flatMap((theme) =>
      (["da", "en-US"] as const).flatMap((locale) => comingShots(theme, locale)),
    ),
    ...(["light", "dark"] as const).flatMap((theme) =>
      (["da", "en-US"] as const).flatMap((locale) => childShots(theme, locale)),
    ),
  ],
  // The review rounds' matrix: each card at the moments that matter, as the brief asks.
  round: () => [
    shot("week", "thu-1010", 380),
    shot("week", "thu-1010", 800),
    shot("week", "sat-1000", 380),
    shot("week", "sat-1000", 800),
    shot("week", "thu-1010", 800, { theme: "dark", children: 2 }),
  ],
  // The cases the reviewers added: the kiosk, as installed and with three children, an
  // unpublished week plan, holidays, a long one at the narrowest width, an opened weekend and an
  // opened day.
  extra: () => [
    shot("overview", "thu-1000", 1216, { children: 2, tag: "rows" }),
    shot("overview", "thu-1000", 1920, { ...WAITING, tag: "attention" }),
    shot("overview", "thu-1000", 1920, { ...SHARED, tag: "attention-shared" }),
    shot("week", "thu-1010", 380, { browse: 2, tag: "browsed-ahead" }),
    shot("week", "thu-0715-3child", 900, { children: 3 }),
    shot("week", "thu-0715-3child", 1216, { children: 3 }),
    shot("week", "thu-0715-3child", 1560, { children: 3 }),
    shot("week", "thu-0715", 1020, { children: 2 }),
    shot("week", "thu-1930", 1600, { children: 2 }),
    shot("week", "fri-1400-noplan", 380),
    shot("week", "fri-1400-longholiday", 304),
    shot("week", "sat-1000-birthday", 380, { click: ".weekend-row > summary", tag: "open" }),
    shot("week", "sat-1000-birthday", 380, { locale: "en-US" }),
    shot("week", "thu-1930", 380, { click: ".day-row:not(.focus-day) > summary", tag: "open" }),
    shot("week", "thu-1930", 340, { click: ".day-row:not(.focus-day) > summary", tag: "open" }),
    shot("week", "thu-1010", 380, {
      click: '[data-block="timetable"] .more',
      tag: "timetable-open",
    }),
    shot("week", "thu-1930-events5", 380),
    shot("week", "thu-1930-satlesson", 380),
    shot("week", "before-holiday", 380),
    shot("week", "sun-1800", 800),
    shot("week", "thu-0715", 1216, {
      click: UNFOLD,
      dialog: SUBSTITUTE,
      tag: "lesson",
    }),
  ],
};

/** The shots in English, each file once. */
function inEnglish(shots: readonly Shot[]): Shot[] {
  const seen = new Set<string>();
  return shots
    .map((item) => ({ ...item, locale: "en-US" as const }))
    .filter((item) => {
      const key = name(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function name(item: Shot): string {
  return [
    item.card,
    item.scenario,
    String(item.width),
    item.theme,
    item.primary,
    item.locale,
    `${String(item.children)}child`,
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
// The API the copy of Aula Connect's contract states, as `aula_connect/info` answers it.
const CONTRACT = JSON.parse(readFileSync("contract/aula_connect.api.json", "utf8")) as {
  readonly api: number;
  readonly revision: number;
  readonly groups: Readonly<Record<string, readonly string[]>>;
};
// The bundle's icons, and those the shots' configurations set, as for a thing.
const named = bundle + readFileSync("scripts/screenshot.ts", "utf8");
const icons = Object.fromEntries(
  [...new Set(named.match(/mdi:[a-z0-9-]+/g) ?? [])].map((icon) => [icon, iconPath(icon)]),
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
  /** The children as \`aula_connect/child/subscribe\` lists them. */
  children: readonly Wire[];
  /** Each child's week as the API sends it, by its key. */
  data: Record<string, Wire>;
  range: DayRange;
  /** The data of the days beyond the range a browsed card asks for, by `extraKey`. */
  extra: Record<string, Wire>;
  /** What `aula_connect/event` answers, by the event's id. */
  events: Readonly<Record<number, unknown>>;
  /** What the other commands answer, by their type, or by their type and `#` a child's id. */
  answers: Readonly<Record<string, unknown>>;
  /** How many milliseconds a command's answer is held back, by its type. */
  delays: Readonly<Record<string, number>>;
  /** Each child's dates for weeks around this one, by its key; a range is cut from them. */
  days: Readonly<Record<string, { readonly days: readonly { readonly date: string }[] }>>;
  /** Each child's coming and going for a year from this week, by its id; a range is cut from it. */
  plans: Readonly<Record<string, { readonly days: readonly { readonly date: string }[] }>>;
  /** Home Assistant's entities' states. */
  states: Readonly<Record<string, unknown>>;
  width: number;
  language: string;
  locale: string;
  zone: string;
}

// What a shot answers over the made-up answers, in the shapes Aula Connect sends.
function answered(answers: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(answers).map(([key, answer]) => {
      const type = key.replace(/[#@:].*$/, "");
      const fields = answer as Wire;
      if (type === "aula_connect/opening_hours/get") return [key, wireOpening(answer)];
      if (type === "aula_connect/vacation/list" && answer) return [key, wireVacations(fields)];
      if (type === "aula_connect/sick/check" && answer && !("sick_report" in fields))
        return [key, sickChecked(fields)];
      return [key, answer];
    }),
  );
}

/** Runs in the page: a fake hass whose connection answers the expected range, and the card. */
function mount(arg: Mount): void {
  const errors: string[] = [];
  (window as unknown as { aulaErrors: string[] }).aulaErrors = errors;
  // What the card listens for on the connection, by the event's type, for a shot to tell it.
  const listeners: Record<string, (() => void)[]> = {};
  (window as unknown as { aulaListeners: typeof listeners }).aulaListeners = listeners;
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
      const delay = arg.delays[message.type];
      const answer: Promise<unknown> =
        kind in arg.answers
          ? Promise.resolve(arg.answers[kind])
          : message.type === "aula_connect/event/get" && arg.events[Number(message.event_id)]
            ? Promise.resolve(arg.events[Number(message.event_id)])
            : login in arg.answers
              ? Promise.resolve(arg.answers[login])
              : own in arg.answers
                ? Promise.resolve(arg.answers[own])
                : message.type in arg.answers
                  ? Promise.resolve(arg.answers[message.type])
                  : Promise.reject(new Error(`unexpected ${JSON.stringify(message)}`));
      return delay === undefined
        ? answer
        : answer.then(
            (value) =>
              new Promise((resolve) => {
                setTimeout(() => {
                  resolve(value);
                }, delay);
              }),
          );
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
        if (type === "aula_connect/child/subscribe") {
          setTimeout(() => {
            callback({ children: arg.children });
          }, 0);
          return Promise.resolve(() => Promise.resolve());
        }
        if (message.child_id === undefined && type.endsWith("/subscribe")) {
          const login = `${type}@${String(message.entry_id)}`;
          const sent = login in arg.answers ? arg.answers[login] : arg.answers[type];
          if (sent !== undefined) {
            setTimeout(() => {
              callback(sent);
            }, arg.delays[type] ?? 0);
          }
          return Promise.resolve(() => Promise.resolve());
        }
        if (message.type === "aula_connect/plan/subscribe") {
          const start = String(message.start);
          const end = String(message.end);
          const year = arg.plans[String(message.child_id)];
          setTimeout(() => {
            callback({
              ...year,
              start,
              end,
              days: year?.days.filter((day) => day.date >= start && day.date < end) ?? [],
            });
          }, 0);
          return Promise.resolve(() => Promise.resolve());
        }
        if (message.type === "aula_connect/day/subscribe") {
          const start = String(message.start);
          const end = String(message.end);
          setTimeout(() => {
            callback({
              start,
              end,
              days: arg.days[key]?.days.filter((day) => day.date >= start && day.date < end) ?? [],
            });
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
      addEventListener: (type: string, listener: () => void) => {
        (listeners[type] ??= []).push(listener);
      },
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

/**
 * Runs in the page: tells what is wrong with a card's layout, if anything. No text may reach past
 * the card's content box or its column, the overview's side column among them, unless an element
 * within clips it; no time of day is broken across lines; no line ends with a dot or a dash; no
 * word is broken where the line had room for it whole; and no thing to bring is cut short.
 */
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

function rendered({ tag, coming }: { tag: string; coming: boolean }): boolean {
  const root = document.querySelector(tag)?.shadowRoot;
  // The threads further back come only as the list is scrolled: the list is shown without them.
  return (
    root?.querySelector(".body") != null &&
    (coming || root.querySelector('[aria-busy="true"]:not(.read-on-status)') == null)
  );
}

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

// The browser's own controls, such as a date picker, follow the system's language, not the page's.
const browser = await chromium.launch({ env: { ...process.env, LANG: "da_DK.UTF-8" } });
const done: { file: string; item: Shot; scenario: Scenario }[] = [];
// Every shot is taken, so that one run shows every problem; the script fails at the end.
const failed: string[] = [];
for (const item of shots) {
  const scenario = scenarioNamed(item.scenario);
  const children = scenario.children.slice(0, item.children);
  const today = localTime(new Date(scenario.clock), scenario.zone).day;
  const range = rangeFor(today);
  const opening = (item.answers?.["aula_connect/opening_hours/get"] ?? OPENING_HOURS) as unknown;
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
      : { viewport: { width: item.width + 32, height: 900 } }),
  });
  const tab = await context.newPage();
  await tab.clock.setFixedTime(new Date(scenario.clock));
  // A page of an origin of its own, as a dashboard is, keeps the history the cards' windows write.
  await tab.route(`${DASHBOARD}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    const name = pathname.slice(pathname.lastIndexOf("/") + 1);
    // The bundle, and what draws a PDF beside it, where HACS has a card's files.
    if (pathname.startsWith("/hacsfiles/")) {
      const contentType = name.endsWith(".js") ? "text/javascript" : "application/wasm";
      return route.fulfill({ contentType, body: readFileSync(join("dist", name)) });
    }
    // A video never comes, and so stands at its still.
    if (pathname === new URL(fileAt("c3"), DASHBOARD).pathname) return Promise.resolve();
    const face = FACES[name];
    if (face !== undefined)
      return route.fulfill({
        contentType: "image/svg+xml",
        body: decodeURIComponent(face.slice(face.indexOf(",") + 1)),
      });
    if (pathname.startsWith("/api/aula_connect/file/"))
      return route.fulfill({ contentType: "application/pdf", body: LETTER });
    return route.fulfill({ contentType: "text/html", body: page(item) });
  });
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
  await tab.addScriptTag({
    content: 'import "/hacsfiles/card/aula-connect-card.js";',
    type: "module",
  });
  const tag = CARDS[item.card];
  await tab.waitForFunction((name) => customElements.get(name) !== undefined, tag, {
    timeout: 10_000,
  });
  await tab.evaluate(mount, {
    tag,
    config: {
      type: `custom:${tag}`,
      children: item.children === 1 ? children.map((child) => child.child_id) : [],
      ...item.config,
    },
    children: scenario.children.map((listed) => {
      const child = { ...listed, ...todayFacts((item.today ?? familyToday)(listed), today).child };
      return wireChild(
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
      );
    }),
    data: Object.fromEntries(
      children.map((child) => {
        const data = scenario.data(child);
        const brought = { ...data, ...(item.pack ?? STANDARD)(child, data) };
        return [
          childKey(child),
          wireWeek({ ...brought, ...item.ticked?.(child, brought) }, { ...range }),
        ];
      }),
    ),
    range,
    extra: Object.fromEntries(
      children.flatMap((child) => {
        const days = extraWeeks(range, 2, item.browse ?? 0);
        return days
          ? [
              [
                extraKey(childKey(child), days),
                wireWeek(
                  {
                    ...weekData(days.start),
                    ...(item.pack ?? STANDARD)(child, weekData(days.start)),
                    ...days,
                  },
                  { ...days },
                ),
              ],
            ]
          : [];
      }),
    ),
    events: { ...EVENT_DETAILS, ...item.events },
    answers: {
      "aula_connect/info": {
        api: CONTRACT.api,
        revision: CONTRACT.revision,
        version: "0.0.0",
        change_groups: CONTRACT.groups,
        deprecated: [],
        time_zone: "Europe/Copenhagen",
        notification_kinds: NOTIFICATION_KINDS,
      },
      "aula_connect/child/thread/list": THREADS,
      "aula_connect/sick/check": sickChecked({ route: "aula" }),
      "aula_connect/sick/report": { route: "aula" },
      "aula_connect/sick/undo": { route: "aula" },
      "aula_connect/vacation/list": listedVacations(VACATIONS, REQUESTS),
      // Ida has no vacation of her own: she is at school while Oskar is on his.
      "aula_connect/vacation/list#1001": listedVacations({ vacations: [] }, REQUESTS),
      "aula_connect/vacation/create": null,
      "aula_connect/vacation/delete": null,
      "aula_connect/vacation_request/list": REQUESTS,
      "aula_connect/post/subscribe": POSTS,
      "aula_connect/album/subscribe": ALBUMS,
      "aula_connect/unread/subscribe": item.card === "notifications" ? EVERY_UNREAD : UNREAD,
      ...Object.fromEntries(
        UNREAD_KINDS.map((kind) => [
          `aula_connect/notification/list:${kind}`,
          notificationItems({ kind }),
        ]),
      ),
      "aula_connect/notification/clear": {
        cleared: [{ kind: "pictures", count: 2 }],
        threads_unread: null,
      },
      "aula_connect/album/get": ALBUM,
      "aula_connect/album/mark_seen": { notifications_deleted: 2 },
      "aula_connect/thread/subscribe": MESSAGE_THREADS,
      "aula_connect/thread/get": THREAD_MESSAGES,
      "aula_connect/thread/mark_read": { changed: true },
      "aula_connect/thread/reply": { read: true },
      "aula_connect/contact_group/subscribe": CONTACT_GROUPS,
      "aula_connect/contact_group/get": CONTACTS,
      "aula_connect/opening_hours/get": wireOpening(opening),
      "aula_connect/post/mark_seen": { notifications_deleted: 1 },
      "aula_connect/vacation_request/answer": null,
      "aula_connect/plan/overlap/get": { overlap: null },
      "aula_connect/plan/save": null,
      "aula_connect/plan/repeat/delete": null,
      "aula_connect/pickup/create": null,
      "aula_connect/pickup/delete": null,
      "aula_connect/go_home_with/list": GO_HOME_WITH,
      "aula_connect/event/answer": { answered: true },
      "aula_connect/meeting/book": { booked: true },
      "aula_connect/meeting/move": { moved: true },
      "aula_connect/meeting/decline": { declined: true },
      ...answered(item.answers ?? {}),
    },
    delays: item.delays ?? {},
    days: Object.fromEntries(
      scenario.children.map((child) => {
        const year = plansOf({
          child_id: child.child_id,
          start: scenario.monday,
          end: addDays(scenario.monday, 7 * 54),
        }) as { days: { date: string; plan: Wire | null }[] };
        const around = { start: addDays(scenario.monday, -28), end: addDays(scenario.monday, 56) };
        return [
          childKey(child),
          daysWith(scenario.data(child), around, {
            date: today,
            facts: todayFacts((item.today ?? familyToday)(child), today),
            opening: opening as OpeningTold,
            told: toldByPlans(year, {}, today),
          }) as { days: { date: string }[] },
        ];
      }),
    ),
    plans: Object.fromEntries(
      scenario.children.map((child) => [
        String(child.child_id),
        wirePlans(
          plansOf({
            child_id: child.child_id,
            start: scenario.monday,
            end: addDays(scenario.monday, 7 * 54),
          }),
        ) as { days: { date: string }[] },
      ]),
    ),
    states: STATES,
    width: item.phone ? 0 : item.width,
    language: item.locale.slice(0, 2),
    locale: item.locale,
    zone: scenario.zone,
  } satisfies Mount);
  await tab.waitForFunction(rendered, { tag, coming: item.coming ?? false }, { timeout: 10_000 });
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
  if (item.offline === true)
    await tab.evaluate(async (selector) => {
      for (const listener of (
        window as unknown as { aulaListeners: Record<string, (() => void)[]> }
      ).aulaListeners.disconnected ?? [])
        listener();
      await document.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(selector)
        ?.updateComplete;
    }, tag);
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
    for (const step of item.then ?? []) {
      await tab.evaluate(
        async ({ selector, button, text }) => {
          const card = document.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
            selector,
          );
          const target = card?.shadowRoot?.querySelector<HTMLElement>(button);
          if (target instanceof HTMLInputElement && text !== null) {
            target.value = text;
            target.dispatchEvent(new Event("input"));
          } else if (target instanceof HTMLOptionElement) {
            target.selected = true;
            target.closest("select")?.dispatchEvent(new Event("change"));
          } else target?.click();
          // What the window sends is answered after a task, and its threads after another.
          await new Promise((resolve) => setTimeout(resolve, 100));
          await card?.updateComplete;
        },
        typeof step === "string"
          ? { selector: tag, button: step, text: null }
          : { selector: tag, button: step.field, text: step.text },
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
  if (item.scroll !== undefined) {
    await tab.evaluate(
      ({ selector, target }) => {
        document
          .querySelector(selector)
          ?.shadowRoot?.querySelector(target)
          ?.scrollIntoView({ block: "end" });
      },
      { selector: tag, target: item.scroll },
    );
  }
  if (item.wait) await tab.waitForTimeout(item.wait);
  // The layout is measured where the windows' animations end, as the picture is taken.
  await tab.evaluate((selector) => {
    const root = document.querySelector(selector)?.shadowRoot;
    // One that never ends, as a pulse saying something is on its way, has no end to go to.
    for (const animation of root?.getAnimations() ?? [])
      if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
  }, tag);
  const problems = [
    ...((await tab.evaluate(viewerFits, tag)) as string[]),
    ...((await tab.evaluate(layout, { tag, box: ".body" })) as string[]),
    ...(item.dialog === undefined
      ? []
      : ((await tab.evaluate(layout, { tag, box: ".detail-body, .viewer" })) as string[])),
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
<figcaption><b>${item.card} card · ${scenario.title}</b>${String(item.width)} px · ${item.theme} · ${item.primary} · ${item.locale} · ${String(item.children)} ${item.children === 1 ? "child" : "children"}${item.tag === undefined ? "" : ` · ${item.tag}`}<br><code>${file}</code></figcaption>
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
