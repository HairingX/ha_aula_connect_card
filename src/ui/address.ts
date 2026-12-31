/**
 * The dashboard's addresses: the window open, as `?aula=<kind>-<ids>`, and the week browsed, as
 * `?week=YYYY-Www`, beside Home Assistant's own path of the page. A window opened by a tap adds one
 * step to the browser's history, marked as the cards', so that the back button closes it; one
 * opened from an address adds none. Closing it takes away exactly the step it added, and only a
 * step that carries the mark.
 *
 * A page a card's link goes to stands on a step that says which page the link is on. A window the
 * link opens there is closed by going back over that step, to the page the link is on; a page the
 * user chose in Home Assistant's tabs stands on a step that says nothing.
 *
 * Each kind of window is opened from an address and written by the one card of the dashboard's
 * page that has it.
 *
 * @packageDocumentation
 */

import { addDays, startOfWeek } from "../core/dates.ts";
import type { Day } from "../core/types.ts";

/** The parameter of the window open. */
export const WINDOW_PARAM = "aula";

/** The parameter of the week browsed. */
export const WEEK_PARAM = "week";

/** The parameter of the area of Aula the overview of what is unread shows. */
export const AREA_PARAM = "area";

/** The key of the mark on a step of the history a window added. */
export const MARK = "aulaConnectWindow";

/** The key of the page a card's link was followed from, on the steps of the page it leads to. */
export const FROM = "aulaConnectFrom";

/** The pages whose cards link to other pages. */
const ORIGINS = ["overview", "notifications"] as const;

/** A page whose cards link to other pages. */
export type Origin = (typeof ORIGINS)[number];

// The mark of a step a link added, in place of a window's own.
const LINKED = "link";

/**
 * How many ids each kind of window's address carries, but an event's: its id, and the occurrence
 * of a repeating event where it has one.
 */
const ARITY = {
  waiting: 1,
  post: 1,
  postfile: 2,
  album: 1,
  picture: 2,
  thread: 1,
  threadfile: 2,
  request: 1,
  sick: 0,
  vacation: 0,
  important: 1,
  hours: 1,
  presence: 1,
  contact: 2,
  contactpicture: 3,
} as const;

/**
 * A kind of window with an address: the list of a kind of what waits for the family, a post, an album, a picture, a thread, what is attached to a
 * post or in a thread, an event or a lesson,
 * a vacation request, reporting sick, registering a vacation, a child's important notes, its
 * institution's hours, its presence, a contact, and a picture of one of its people.
 */
export type WindowKind = keyof typeof ARITY | "event";

/** A window's address: its kind and the ids that name what it shows. */
export interface Address {
  /** The kind of window. */
  readonly kind: WindowKind;
  /** The ids, as many as the kind has: Aula's, the child's first where it names one. */
  readonly ids: readonly string[];
}

const isKind = (value: string): value is WindowKind => value === "event" || value in ARITY;

/** Returns the address as the URL writes it. */
export function formatAddress(address: Address): string {
  return [address.kind, ...address.ids].join("-");
}

/**
 * Returns the address the URL's parameter names; undefined for none, or one no window has. An
 * event's or a lesson's id is the whole rest, whatever it holds, but for an event's id followed
 * by the day of the occurrence of a repeating event, which is a second id.
 */
export function parseAddress(value: string | null): Address | undefined {
  if (value === null) return undefined;
  const [kind = "", ...parts] = value.split("-");
  if (!isKind(kind)) return undefined;
  const ids = kind === "event" ? eventIds(parts.join("-")) : parts;
  if (kind !== "event" && ids.length !== ARITY[kind]) return undefined;
  if (ids.some((id) => id === "")) return undefined;
  return { kind, ids };
}

// Aula's ids of events are numbers, so a number followed by a day is an event and its occurrence.
function eventIds(rest: string): string[] {
  const occurring = /^(\d+)-(\d{4}-\d{2}-\d{2})$/.exec(rest);
  if (!occurring) return [rest];
  const [, id = "", day = ""] = occurring;
  return [id, day];
}

/** Tells whether two addresses name the same window. */
export function sameAddress(a: Address | undefined, b: Address | undefined): boolean {
  return a !== undefined && b !== undefined && formatAddress(a) === formatAddress(b);
}

/** Returns the window the page's address names; undefined for none. */
export function currentAddress(): Address | undefined {
  return parseAddress(new URLSearchParams(location.search).get(WINDOW_PARAM));
}

function formatWeek(year: string, week: number): string {
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** Returns a day's ISO week as the address writes it, `YYYY-Www`: the week of its Thursday. */
export function weekOf(day: Day): string {
  const thursday = addDays(startOfWeek(day), 3);
  const year = thursday.slice(0, 4);
  const days = (Date.parse(thursday) - Date.parse(`${year}-01-01`)) / 86_400_000;
  return formatWeek(year, Math.floor(days / 7) + 1);
}

/**
 * Returns the Monday of the week the address writes, `YYYY-Www`; undefined for none, or a week
 * that does not exist.
 */
export function parseWeek(value: string | null): Day | undefined {
  const match = /^(\d{4})-W(\d{2})$/.exec(value ?? "");
  if (!match) return undefined;
  const [, year = "", week = ""] = match;
  // Week 1 holds the fourth of January; a week the year does not have names another.
  const monday = addDays(startOfWeek(`${year}-01-04`), (Number(week) - 1) * 7);
  return weekOf(monday) === formatWeek(year, Number(week)) ? monday : undefined;
}

/** Returns the Monday of the week the page's address names; undefined for none. */
export function currentWeek(): Day | undefined {
  return parseWeek(new URLSearchParams(location.search).get(WEEK_PARAM));
}

/** Returns the week the page's address names as it writes it, even one that does not exist. */
export function currentWeekText(): string | undefined {
  return new URLSearchParams(location.search).get(WEEK_PARAM) ?? undefined;
}

/** Returns the area the page's address names, as it writes it; undefined for none. */
export function currentArea(): string | undefined {
  return new URLSearchParams(location.search).get(AREA_PARAM) ?? undefined;
}

/** Writes the area shown in place, adding no step; undefined takes it away. */
export function writeArea(slug: string | undefined): void {
  if (slug === currentArea()) return;
  history.replaceState(history.state, "", withParam(AREA_PARAM, slug));
}

/** Tells whether the page's address names a week, even one that does not exist. */
export function namesWeek(): boolean {
  return new URLSearchParams(location.search).has(WEEK_PARAM);
}

// The page's address with a parameter set, or taken away where `value` is undefined.
function withParam(name: string, value: string | undefined): string {
  const params = new URLSearchParams(location.search);
  if (value === undefined) params.delete(name);
  else params.set(name, value);
  const search = params.toString();
  return `${location.pathname}${search === "" ? "" : `?${search}`}${location.hash}`;
}

function stateAt(key: string): unknown {
  return (history.state as Record<string, unknown> | null)?.[key];
}

/**
 * Returns how many steps of the history the cards' windows added up to the current one, the step of
 * a link that opens a window among them; 0 on a step that carries no mark of theirs.
 */
export function markedSteps(): number {
  const mark = stateAt(MARK);
  if (typeof mark === "number") return mark;
  return mark === true || mark === LINKED ? 1 : 0;
}

/**
 * Tells whether the history's current step carries the cards' mark: a window added it, or a link
 * that opens a window.
 */
export function onMarkedStep(): boolean {
  return markedSteps() > 0;
}

/** Tells whether a link that opens a window added the history's current step. */
export function onLinkedStep(): boolean {
  return stateAt(MARK) === LINKED;
}

/** Returns the page the user followed a link from to the page shown; undefined where none was. */
export function cameFrom(): Origin | undefined {
  const from = stateAt(FROM);
  return ORIGINS.find((origin) => origin === from);
}

/** Returns what the step of a link from `origin` to `url` says. */
export function linkStep(origin: Origin, url: string): Record<string, unknown> {
  const opens = new URL(url, location.href).searchParams.has(WINDOW_PARAM);
  return { [FROM]: origin, ...(opens ? { [MARK]: LINKED } : {}) };
}

/**
 * Writes a window's address: a step of its own, marked with how many the windows have added, for a
 * window opened by a tap; in place of the step otherwise, which keeps its mark.
 */
export function writeAddress(address: Address, step: boolean): void {
  const url = withParam(WINDOW_PARAM, formatAddress(address));
  const from = cameFrom();
  const before = markedSteps();
  const mark = before === 0 ? true : before + 1;
  if (step) history.pushState({ [MARK]: mark, ...(from ? { [FROM]: from } : {}) }, "", url);
  else history.replaceState(history.state, "", url);
}

/** Takes the window's address away in place, adding no step and taking none away. */
export function dropAddress(): void {
  if (new URLSearchParams(location.search).has(WINDOW_PARAM)) {
    history.replaceState(history.state, "", withParam(WINDOW_PARAM, undefined));
  }
}

/** Writes the week browsed in place, adding no step; undefined takes it away. */
export function writeWeek(monday: Day | undefined): void {
  const url = withParam(WEEK_PARAM, monday === undefined ? undefined : weekOf(monday));
  if (url !== `${location.pathname}${location.search}${location.hash}`) {
    history.replaceState(history.state, "", url);
  }
}

/**
 * Calls `changed` each time the page's address may have changed outside the cards: the back and
 * forward buttons, and Home Assistant's own navigation; the returned function stops it.
 */
export function onAddress(changed: () => void): () => void {
  window.addEventListener("popstate", changed);
  window.addEventListener("location-changed", changed);
  return () => {
    window.removeEventListener("popstate", changed);
    window.removeEventListener("location-changed", changed);
  };
}
