/**
 * Mounting a card on a fake `hass` at a scenario's time, for testing the elements.
 *
 * @packageDocumentation
 */

import { vi } from "vitest";

import { addDays, dayOf, startOfWeek } from "../../src/core/dates.ts";
import type { Child, DayRange, WeekData } from "../../src/core/types.ts";
import type { Wire } from "./wire.ts";
import { forgetAlbums } from "../../src/ui/gallery.ts";
import {
  FakeConnection,
  fakeHass,
  present,
  settle,
  type FakeHass,
  type FakeHassOptions,
} from "../fake-hass.ts";
import {
  daysWith,
  todayFacts,
  toldByPlans,
  toldDay,
  withRuns,
  type OpeningTold,
  type TodayTold,
} from "./days.ts";
import { scenarioNamed } from "./scenarios.ts";
import { EVENT_DETAILS, held } from "./week.ts";

/** A card element as Home Assistant sees it. */
export type Card = HTMLElement & {
  setConfig(config: unknown): void;
  hass: unknown;
  getCardSize(): number;
  updateComplete: Promise<unknown>;
};

const mounted: Card[] = [];

// How far before and beyond a range a child's runs of days off are worked out, in days.
const RUN_BEFORE = 21;
const RUN_AHEAD = 63;

/** Options of a mount. */
export interface MountOptions {
  /** Configuration besides the type. */
  readonly config?: Record<string, unknown>;
  /** Changes the fake `hass` before the card gets it. */
  readonly setup?: (hass: FakeHass) => void;
  /** The time, when not the scenario's. */
  readonly clock?: string;
  /** Home Assistant's language. */
  readonly language?: string;
  /**
   * What a child's today tells, by child: its presence, its sickness and its requests waiting,
   * sent as the facts of its dates and of the child; without it, nothing of today's presence is
   * read.
   */
  readonly today?: (child: Child) => TodayTold;
  /** Whether the children's dates are held back, as before Aula Connect has read them. */
  readonly holdDays?: boolean;
  /** Whether no date tells the run of days off it is in, as where that is not known. */
  readonly noRuns?: boolean;
  /**
   * What Aula Connect tells of a child's date besides the made-up week, by child and date: its
   * kind, its institution and so on; `attends` follows a kind told.
   */
  readonly day?: (child: Child, date: string) => Record<string, unknown> | undefined;
  /** A child's week, when not the scenario's; undefined holds it back. */
  readonly week?: (child: Child, start: string) => unknown;
  /** The children listed, when not the scenario's. */
  readonly children?: readonly Child[];
  /** What other commands answer, by their type. */
  readonly commands?: FakeHassOptions["commands"];
  /** Home Assistant's entities' states. */
  readonly states?: FakeHassOptions["states"];
  /** What `aula_connect/event` answers besides the fixtures' events, by the event's id. */
  readonly events?: FakeHassOptions["events"];
  /** The tab of Coming and going to show, by its id's end: `absence` or `pickup`. */
  readonly tab?: string;
  /** What `aula_connect/info` answers, when not the contract's API. */
  readonly info?: FakeHassOptions["info"];
}

/** Mounts a card in a scenario, its data answered at once; timers must be fake. */
export async function mount(
  tag: string,
  scenario: string,
  options: MountOptions = {},
): Promise<{ card: Card; hass: FakeHass }> {
  const item = scenarioNamed(scenario);
  vi.setSystemTime(new Date(options.clock ?? item.clock));
  const connection = new FakeConnection();
  const date = dayOf(new Date(options.clock ?? item.clock), item.zone);
  const facts = (child: Child) =>
    options.today === undefined ? undefined : todayFacts(options.today(child), date);
  const children = (options.children ?? item.children).map((child) => ({
    ...child,
    ...facts(child)?.child,
  }));
  const opening = options.commands?.["aula_connect/opening_hours/get"];
  const plans = options.commands?.["aula_connect/plan/subscribe"];
  connection.respond = (message) => {
    // What a test does not answer is not sent.
    if (message.child_id === undefined) return undefined;
    // The coming and going is answered by a test's commands alone.
    if (message.type === "aula_connect/plan/subscribe") return undefined;
    const child = present(children.find((known) => known.child_id === message.child_id));
    // A scenario's data is the same for every week asked, and costly to make for each of them.
    const data = options.week ? undefined : item.data(child);
    const weekOf = (start: string) => (options.week ? options.week(child, start) : data);
    if (message.type !== "aula_connect/day/subscribe") return weekOf(String(message.start));
    if (options.holdDays === true) return undefined;
    const range = { start: String(message.start), end: String(message.end) };
    const told = facts(child);
    // The runs of days off reach beyond the range, as Aula Connect reads as far as they go.
    const wide = { start: addDays(range.start, -RUN_BEFORE), end: addDays(range.end, RUN_AHEAD) };
    const event = daysWith(weeksOver(wide, weekOf), wide, {
      date,
      ...(told === undefined ? {} : { facts: told }),
      ...openingOf(opening, message),
      told: plannedOf(plans, message, date),
    });
    const days = withRuns(
      (event.days as Wire[]).map((day) => toldDay(day, options.day?.(child, String(day.date)))),
    ).filter((day) => String(day.date) >= range.start && String(day.date) < range.end);
    return {
      ...range,
      days: options.noRuns === true ? days.map((day) => ({ ...day, days_off: null })) : days,
    };
  };
  const hass = fakeHass({
    connection,
    children: [...children],
    ...(options.commands === undefined ? {} : { commands: options.commands }),
    ...(options.states === undefined ? {} : { states: options.states }),
    timeZone: item.zone,
    events: { ...EVENT_DETAILS, ...options.events },
    ...(options.language === undefined ? {} : { language: options.language }),
    ...(options.info === undefined ? {} : { info: options.info }),
  });
  options.setup?.(hass);
  const card = document.createElement(tag) as Card;
  card.setConfig({ type: `custom:${tag}`, ...options.config });
  card.hass = hass;
  document.body.append(card);
  mounted.push(card);
  await settle();
  await card.updateComplete;
  if (options.tab !== undefined) {
    present(card.shadowRoot?.querySelector<HTMLElement>(`#kg-tab-${options.tab}`)).click();
    await card.updateComplete;
    await settle();
    await card.updateComplete;
  }
  return { card, hass };
}

// The opening hours a test answers, which tell the institution of each date, where it answers them
// at once and as a test tells them.
function openingOf(
  command: ((message: Record<string, unknown>) => unknown) | undefined,
  message: Record<string, unknown>,
): { opening?: OpeningTold } {
  let told: unknown;
  try {
    told = command?.(message);
  } catch {
    return {};
  }
  const opening = told as Partial<OpeningTold> | undefined;
  return Array.isArray(opening?.days) && Array.isArray(opening.closed_days)
    ? { opening: opening as OpeningTold }
    : {};
}

// What each date tells as a test answers the child's coming and going, where it answers it at once.
function plannedOf(
  command: ((message: Record<string, unknown>) => unknown) | undefined,
  message: Record<string, unknown>,
  today: string,
): (date: string) => Wire | undefined {
  let told: unknown;
  try {
    told = command?.({ ...message, type: "aula_connect/plan/subscribe" });
  } catch {
    return () => undefined;
  }
  return toldByPlans(told, message, today);
}

// The weeks a range covers, as one: every week asked of the child from the range's Monday on.
function weeksOver(range: DayRange, weekOf: (start: string) => unknown): WeekData | undefined {
  const weeks: WeekData[] = [];
  for (let monday = startOfWeek(range.start); monday < range.end; monday = addDays(monday, 7)) {
    const week = weekOf(monday) as WeekData | undefined;
    if (week !== undefined && !weeks.some((each) => each.start === week.start)) weeks.push(week);
  }
  const [first] = weeks;
  if (first === undefined) return undefined;
  return weeks.slice(1).reduce(
    (all, week) => ({
      ...all,
      start: all.start < week.start ? all.start : week.start,
      end: all.end > week.end ? all.end : week.end,
      lessons: [
        ...held(all.lessons),
        ...held(week.lessons).filter((each) => !held(all.lessons).includes(each)),
      ],
      events: [
        ...held(all.events),
        ...held(week.events).filter((each) => !held(all.events).some((e) => e.id === each.id)),
      ],
      tasks: [
        ...held(all.tasks),
        ...held(week.tasks).filter((each) => !held(all.tasks).includes(each)),
      ],
    }),
    first,
  );
}

/**
 * Sends every child's dates to the subscriptions of them, with what `today` tells of each child's
 * today, as Aula Connect does once it has read them.
 */
export function answerDays(
  hass: FakeHass,
  scenario: string,
  today?: (child: Child) => TodayTold,
): void {
  const item = scenarioNamed(scenario);
  const date = dayOf(new Date(), item.zone);
  for (const each of hass.connection.active) {
    if (each.message.type !== "aula_connect/day/subscribe") continue;
    const child = item.children.find((known) => known.child_id === each.message.child_id);
    if (!child) continue;
    const range = { start: String(each.message.start), end: String(each.message.end) };
    each.callback(
      daysWith(item.data(child), range, {
        date,
        ...(today === undefined ? {} : { facts: todayFacts(today(child), date) }),
      }),
    );
  }
}

/** Removes every mounted card, and forgets the albums they read, as a page loaded anew. */
export function unmountAll(): void {
  for (const card of mounted.splice(0)) card.remove();
  forgetAlbums();
}

/** Returns the text of an element of a card, its white space collapsed. */
export function text(card: Card, selector = ".body"): string {
  return (present(card.shadowRoot).querySelector(selector)?.textContent ?? "")
    .replace(/\u2060/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Returns every element of a card that a selector matches. */
export function all(card: Card, selector: string): Element[] {
  return [...present(card.shadowRoot).querySelectorAll(selector)];
}
