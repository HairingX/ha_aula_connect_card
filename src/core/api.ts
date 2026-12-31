/**
 * The Aula Connect websocket API, api 1: the commands the cards send and the errors they give.
 * What the API sends is normalised here, once, so that nothing after it needs to guard against it:
 * Aula Connect's ranges, which end on the day after the last, are kept here as their last day.
 *
 * @packageDocumentation
 */

import { ERR_CONNECTION_LOST, isConnectionLost } from "home-assistant-js-websocket";

import type { TextKey, Translate } from "./i18n.ts";
import {
  CHANGES,
  READS,
  RIGHTS,
  type Birthday,
  type CalendarEvent,
  type CallWS,
  type ChangeGroups,
  type Change,
  type HomeAssistant,
  type ContactChild,
  type ContactGuardian,
  type ContactGroup,
  CALENDAR_EVENT_TYPES,
  type CalendarEventType,
  type Child,
  type ClosureReason,
  type Day,
  type DayRange,
  type EventAnswerRead,
  type EventAnswerRequest,
  type EventById,
  type EventCreator,
  type EventDetails,
  type Bounds,
  type EventParticipants,
  type RequestDayLock,
  type EventSeries,
  type Meeting,
  type MeetingTime,
  EVENT_ANSWERS,
  type HassConnection,
  type Lesson,
  type Read,
  type Right,
  type SickCheck,
  type SickReport,
  type SickReportBlock,
  type SickRoute,
  type ChildDay,
  type DaysOff,
  type DayKind,
  type DayPresence,
  type DaySchool,
  type DaysData,
  type HoursKind,
  type InstitutionDay,
  type PresencePhase,
  type PresenceState,
  type Task,
  type TaskType,
  type Thread,
  type ThreadList,
  type Unsubscribe,
  type Vacation,
  type VacationDay,
  type VacationSource,
  type Album,
  type AlbumPage,
  ATTACHMENT_FORMATS,
  ATTACHMENT_KINDS,
  MESSAGE_KINDS,
  type ClosedDays,
  type Media,
  type MessageThread,
  type ThreadMessage,
  type ThreadPage,
  type ThreadsPage,
  type OpeningDay,
  type OpeningHours,
  type PackChange,
  type PackChangeItem,
  type PackContent,
  type PackItem,
  type PackPreview,
  type PackThing,
  type WeekPlan,
  type WeekPlanStatus,
  PLAN_LOCKS,
  PLAN_REPEATS,
  PLAN_TYPES,
  type GoHomeWith,
  type Pickup,
  type Person,
  type PersonKind,
  type Plan,
  type PlanDay,
  type PlanOverlap,
  type PlanRequest,
  type PlanOften,
  type PlanUsed,
  type PlansData,
  type SpareTime,
  type WeekParity,
  type Post,
  type Attachment,
  type VacationRequest,
  type WeekData,
  type Unread,
  type UnreadItem,
  type UnreadKind,
  type FoundPart,
  type ListedAbout,
  type ListedChange,
  type ListedStatus,
  type Cleared,
  type NotificationItem,
  type NotificationItems,
  type NotificationRequest,
  UNREAD_KINDS,
} from "./types.ts";
import { addDays, isDay } from "./dates.ts";
import { limitsOf, notificationKindsOf, type Limits, type NotificationKinds } from "./limits.ts";

/** The major API of Aula Connect the cards speak. */
export const API = 1;

/**
 * The revision of `API` the cards need: they send no command or field, and read no answer field, a
 * lower one lacks.
 */
export const REQUIRED_REVISION = 5;

let strict = false;

/**
 * Makes the normalisers throw, `on`, where they would otherwise leave out or mend what the API
 * sends against its contract; off, as in a browser, they read what they can.
 */
export function readStrictly(on: boolean): void {
  strict = on;
}

// What the API sent against its contract: mended, or thrown where the reading is strict.
function mend(what: string): void {
  if (strict) throw new Error(`Aula Connect sent ${what} outside its API`);
}

function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value as unknown[];
  mend("a list");
  return [];
}

type Fields = Partial<Record<string, unknown>>;

const text = (value: unknown): value is string => typeof value === "string";
const or = <T>(value: unknown, fallback: T): string | T => (text(value) ? value : fallback);

// Each item is taken only with the fields the cards read as the types they have; an item
// without a time, a day or a title cannot be shown and is left out.
function items<T>(value: unknown, make: (item: Fields) => T | undefined): T[] {
  return list(value).flatMap((item) => {
    const made = typeof item === "object" && item !== null ? make(item) : undefined;
    if (made === undefined) mend("an item it cannot have");
    return made === undefined ? [] : [made];
  });
}

// A part of a snapshot Aula Connect could not read is null, kept apart from none.
function part<T>(value: unknown, make: (item: Fields) => T | undefined): T[] | null {
  return value === null ? null : items(value, make);
}

function id(item: Fields): string | number {
  return typeof item.id === "number" ? item.id : or(item.id, "");
}

// The day before an end Aula Connect sends, which is the day after the last; null stays null.
function lastDay(end: unknown): Day | null {
  return text(end) && isDay(end) ? addDays(end, -1) : null;
}

// The end Aula Connect is sent for a last day: the day after it; null stays null.
function endAfter(last: Day | null): Day | null {
  return last === null ? null : addDays(last, 1);
}

const LESSON_STATUSES = [
  "normal",
  "substitute",
  "cancelled",
  "absent",
  "to_be_deleted",
  "will_be_updated",
] as const;

// A substitute is said, and a status the cards do not know; any other status says nothing.
function lessonStatus(value: unknown): Lesson["status"] {
  const status = known(LESSON_STATUSES, value);
  return status === "substitute" || status === "unknown" ? status : null;
}

function lesson(item: Fields): Lesson | undefined {
  if (!text(item.start) || !text(item.end) || !text(item.title)) return undefined;
  return {
    id: id(item),
    start: item.start,
    end: item.end,
    title: item.title,
    subject_key: or(item.subject_key, item.title),
    teachers: list(item.teachers).filter(text),
    location: or(item.location, null),
    status: lessonStatus(item.status),
    held: maybe(item.held),
    support: item.support === true,
  };
}

function eventType(value: unknown): CalendarEventType {
  return known(CALENDAR_EVENT_TYPES, value) ?? "unknown";
}

function event(item: Fields): CalendarEvent | undefined {
  if (!text(item.start) || !text(item.end) || !text(item.title)) return undefined;
  return {
    id: id(item),
    start: item.start,
    end: item.end,
    all_day: item.all_day === true,
    title: item.title,
    type: eventType(item.type),
    location: or(item.location, null),
    occurrence: dayOrNull(item.occurrence),
  };
}

const TASK_TYPES: readonly TaskType[] = ["task", "comment"];

function task(item: Fields): Task | undefined {
  if (!text(item.date)) return undefined;
  return {
    id: id(item),
    date: item.date,
    type: known(TASK_TYPES, item.type) ?? "unknown",
    title: or(item.title, null),
    content: or(item.content, ""),
    subject: or(item.subject, ""),
    subject_key: or(item.subject_key, null),
    group: or(item.group, ""),
    author: or(item.author, ""),
    done: item.done === true,
  };
}

const WEEK_PLANS: readonly WeekPlanStatus[] = ["published", "empty", "none"];

function weekPlan(item: Fields): WeekPlan | undefined {
  if (!text(item.start)) return undefined;
  return { start: item.start, plan: known(WEEK_PLANS, item.plan) };
}

function birthday(item: Fields): Birthday | undefined {
  return text(item.date) && text(item.name) ? { date: item.date, name: item.name } : undefined;
}

function fields(value: unknown): Fields | undefined {
  return typeof value === "object" && value !== null ? value : undefined;
}

function packContent(item: Fields): PackContent | undefined {
  return text(item.name) ? { name: item.name, icon: or(item.icon, null) } : undefined;
}

function packThing(item: Fields): PackThing | undefined {
  if (!text(item.name) || !text(item.key)) return undefined;
  return {
    name: item.name,
    key: item.key,
    icon: or(item.icon, null),
    icon_settable: item.icon_settable === true,
  };
}

function packItem(item: Fields): PackItem | undefined {
  if (!text(item.name) || !text(item.key)) return undefined;
  return {
    name: item.name,
    key: item.key,
    icon: or(item.icon, null),
    subject: or(item.subject, null),
    subject_key: or(item.subject_key, null),
    change_ids: list(item.change_ids).filter(text),
    contents: items(item.contents, packContent),
    changed: item.changed === true,
    packed: item.packed === true,
  };
}

function pack(value: unknown): Record<string, PackItem[]> {
  const days = fields(value) ?? {};
  return Object.fromEntries(
    Object.entries(days).flatMap(([day, things]) =>
      isDay(day) ? [[day, items(things, packItem)]] : [],
    ),
  );
}

const PACK_KINDS: readonly PackChange["kind"][] = ["replace", "add", "remove"];
const WHERE_KINDS: readonly PackChange["where"]["kind"][] = ["thing", "subject", "day"];

function packChange(item: Fields): PackChange | undefined {
  const where = fields(item.where);
  const kind = PACK_KINDS.find((known) => known === item.kind);
  const at = WHERE_KINDS.find((known) => known === where?.kind);
  if (!text(item.id) || !text(item.start) || kind === undefined || at === undefined)
    return undefined;
  return {
    id: item.id,
    children: ids(item.child_ids),
    from: item.start,
    to: lastDay(item.end),
    kind,
    where: { kind: at, name: or(where?.name, null) },
    thing: or(item.thing, null),
    replaces: or(item.replaces, null),
    icon: or(item.icon, null),
    author: or(item.author, null),
    created: or(item.created, ""),
    until: lastDay(item.until),
    thing_key: or(item.thing_key, null),
    replaces_key: or(item.replaces_key, null),
  };
}

// A count Aula cannot have, such as a negative one, is none.
function count(value: unknown): number {
  return typeof value === "number" && value > 0 ? Math.floor(value) : 0;
}

function creator(value: unknown): EventCreator | null {
  const item = fields(value);
  return item && text(item.name) ? { name: item.name, role: or(item.role, "") } : null;
}

function booked(value: unknown): EventDetails["booked"] {
  const item = fields(value);
  return item && text(item.start) && text(item.end)
    ? { start: item.start, end: item.end, location: or(item.location, null) }
    : null;
}

/** The right Aula Connect names for each part the cards read through a login; a day needs none. */
export const READ_RIGHTS: Readonly<Record<Exclude<Read, "day">, Right>> = {
  unread: "unread",
  news: "news_read",
  gallery: "gallery_read",
  messages: "messages_read",
  contacts: "contacts",
};

/** The right Aula Connect names for each change the cards make through a login. */
export const CHANGE_RIGHTS: Readonly<Record<Change, Right>> = {
  sick_reports: "sick_reports",
  vacations: "vacations",
  vacation_requests: "vacation_requests",
  messages: "messages_reply",
  read_messages: "messages_mark_read",
  news_seen: "news_seen",
  gallery_seen: "gallery_seen",
  clear_notifications: "clear_notifications",
  pack_changes: "pack_changes",
  presence_plans: "presence_plans",
  event_answers: "event_answers",
};

function child(value: unknown): Child | undefined {
  const item = fields(value);
  if (
    !item ||
    !text(item.entry_id) ||
    typeof item.child_id !== "number" ||
    !text(item.first_name) ||
    !text(item.name)
  )
    return undefined;
  const rights = RIGHTS.filter((right) => list(item.rights).includes(right));
  return {
    entry_id: item.entry_id,
    child_id: item.child_id,
    first_name: item.first_name,
    name: item.name,
    institution_name: or(item.institution_name, ""),
    picture_entity: or(item.picture_entity, null),
    guardian: or(item.guardian, ""),
    own: item.own === true,
    reads: READS.filter((read) => read === "day" || rights.includes(READ_RIGHTS[read])),
    allowed: CHANGES.filter((change) => rights.includes(CHANGE_RIGHTS[change])),
    registers_presence: maybe(item.registers_presence),
    sick_route:
      item.sick_route === null || item.sick_route === undefined ? null : route(item.sick_route),
    sick_report: sickReport(item.sick_report),
    vacation_requests_pending:
      typeof item.vacation_requests_pending === "number"
        ? count(item.vacation_requests_pending)
        : null,
    timetable: maybe(item.timetable),
  };
}

/**
 * Returns how commands are sent through `hass`: each as a copy of the message, so that sending
 * never changes a message the card keeps.
 */
export function sendThrough(hass: Pick<HomeAssistant, "callWS">): CallWS {
  // Home Assistant's connection writes the command's id into the very message it is handed.
  return (message) => hass.callWS({ ...message });
}

/** Which side of a mismatched pair is to be updated: Aula Connect, or the dashboard. */
export type Outdated = "integration" | "dashboard";

/** Aula Connect speaks another API than the cards: the side named is to be updated. */
export class ApiMismatch extends Error {
  /** The side to update. */
  readonly outdated: Outdated;

  /** Makes the error, naming the side to update. */
  constructor(outdated: Outdated) {
    super(`Update the ${outdated}`);
    this.outdated = outdated;
  }
}

/** What Aula Connect tells of the API it speaks, beyond its version. */
export interface ApiInfo {
  /** The change groups of each command that changes Aula. */
  readonly changeGroups: ChangeGroups;
  /** The time zone of every day and time of day Aula Connect sends or takes. */
  readonly timeZone: string;
  /** The bounds Aula Connect holds requests to. */
  readonly limits: Limits;
  /** Each kind of what is unread, with what clearing its notifications does. */
  readonly notificationKinds: NotificationKinds;
}

/** The time zone Aula Connect counts the institutions' days in, where it does not tell one. */
export const INSTITUTIONS_ZONE = "Europe/Copenhagen";

/**
 * Asks Aula Connect which API it speaks, as the first command of a connection, and returns what it
 * tells of it.
 *
 * @throws ApiMismatch where it speaks another `API`, or an older revision than the cards need;
 * the websocket error otherwise, `unknown_command` where Aula Connect is not set up or is older.
 */
export async function checkApi(callWS: CallWS): Promise<ApiInfo> {
  const answer = fields(await callWS({ type: "aula_connect/info" })) ?? {};
  const api = typeof answer.api === "number" ? answer.api : 0;
  const revision = typeof answer.revision === "number" ? answer.revision : 0;
  if (api > API) throw new ApiMismatch("dashboard");
  if (api < API || revision < REQUIRED_REVISION) throw new ApiMismatch("integration");
  const told = fields(answer.change_groups) ?? {};
  return {
    timeZone: or(answer.time_zone, INSTITUTIONS_ZONE),
    limits: limitsOf(answer.limits),
    notificationKinds: notificationKindsOf(answer.notification_kinds),
    changeGroups: Object.fromEntries(
      Object.entries(told).flatMap(([command, groups]) =>
        Array.isArray(groups) ? [[command, groups.filter(text)]] : [],
      ),
    ),
  };
}

/** Returns the children of an event of `aula_connect/child/subscribe`. */
export function childrenOf(message: unknown): Child[] {
  return items(fields(message)?.children, child);
}

/**
 * Subscribes to the children of every Aula Connect entry the user may see, leaving out any the
 * cards could not show; a child two guardians' entries both have is listed once for each.
 * `onData` gets the whole list at once and on every change; the subscription never ends by
 * itself, and is not renewed after the connection is lost.
 *
 * @throws The websocket error when the subscription is refused.
 */
export function subscribeChildren(
  connection: HassConnection,
  onData: (children: Child[]) => void,
): Promise<Unsubscribe> {
  return connection.subscribeMessage(
    (message) => {
      onData(childrenOf(message));
    },
    { type: "aula_connect/child/subscribe" },
    { resubscribe: false },
  );
}

/**
 * Lists the children once: subscribes, takes the first list, and ends the subscription.
 *
 * @throws The websocket error when the subscription is refused.
 */
export function fetchChildren(connection: HassConnection): Promise<Child[]> {
  const first = new Promise<Child[]>((resolve, reject) => {
    subscribeChildren(connection, resolve).then((unsubscribe) => {
      // Ending it can only fail where the connection is gone, which ends it too.
      void first.finally(() => unsubscribe().catch(() => undefined));
    }, reject);
  });
  return first;
}

/**
 * Subscribes to a child's lessons, events, notes and birthdays in a range, `range.end` the day
 * after the last. `onData` gets the whole range on every change; `onEnded` is called instead when
 * the integration ends the subscription, as when its entry is reloaded, and nothing follows. The
 * subscription is not renewed after the connection is lost: the caller makes it again.
 *
 * @throws The websocket error when the subscription is refused.
 */
export function subscribeWeek(
  connection: HassConnection,
  child: Child,
  range: DayRange,
  onData: (data: WeekData) => void,
  onEnded: () => void,
): Promise<Unsubscribe> {
  return connection.subscribeMessage(
    (message) => {
      const data = (typeof message === "object" && message !== null ? message : {}) as Partial<
        Record<keyof WeekData | "ended", unknown>
      >;
      if (data.ended === true) {
        onEnded();
        return;
      }
      onData({
        weeks: items(data.weeks, weekPlan),
        start: or(data.start, range.start),
        end: or(data.end, range.end),
        lessons: part(data.lessons, lesson),
        events: part(data.events, event),
        tasks: part(data.tasks, task),
        birthdays: part(data.birthdays, birthday),
        pack: pack(data.pack),
        changes: items(data.changes, packChange),
        things: items(data.things, packThing),
        used: items(data.used, packThing),
      });
    },
    {
      type: "aula_connect/week/subscribe",
      entry_id: child.entry_id,
      child_id: child.child_id,
      start: range.start,
      end: range.end,
    },
    { resubscribe: false },
  );
}

const SICK_ROUTES: readonly SickRoute[] = ["aula", "tabulex", "none"];

// A time of day is "HH:MM", as Aula Connect sends it; anything else is none.
function time(value: unknown): string | null {
  if (value === null) return null;
  if (text(value) && /^\d{2}:\d{2}$/.test(value)) return value;
  mend("a time of day");
  return null;
}

function route(value: unknown): SickRoute {
  return known(SICK_ROUTES, value) ?? "unknown";
}

const SICK_BLOCKS: readonly SickReportBlock[] = [
  "no_route",
  "no_custody",
  "already_reported",
  "child_not_found",
  "other_institution",
];

const maybe = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);

function sickReport(value: unknown): SickReport | null {
  const item = fields(value);
  if (!item) return null;
  return {
    reported: item.reported === true,
    can_report: item.can_report === true,
    cannot_report: known(SICK_BLOCKS, item.cannot_report),
    can_undo: item.can_undo === true,
  };
}

// A value of a set the cards do not know is read as unknown; null stays null.
function known<T extends string>(values: readonly T[], value: unknown): T | "unknown" | null {
  if (value === null || value === undefined) return null;
  return values.find((each) => each === value) ?? "unknown";
}

const DAY_KINDS: readonly DayKind[] = [
  "vacation",
  "school",
  "closed",
  "open",
  "weekend",
  "holiday",
  "no_school",
  "weekday",
];

const PRESENCE_STATES: readonly PresenceState[] = [
  "upcoming",
  "not_arrived",
  "did_not_come",
  "present",
  "sleeping",
  "field_trip",
  "spare_time_activity",
  "physical_placement",
  "gone",
  "sick",
  "absent",
  "vacation",
  "off",
  "not_registered",
];

const PRESENCE_PHASES: readonly PresencePhase[] = [
  "expected",
  "in_care",
  "gone",
  "not_coming",
  "none",
];

const HOURS_KINDS: readonly HoursKind[] = ["general", "specific", "default"];

const CLOSURE_REASONS: readonly ClosureReason[] = ["closed_period", "closed_day"];

function institutionDay(value: unknown): InstitutionDay {
  const item = fields(value) ?? {};
  const hours = fields(item.hours);
  const closure = fields(item.closure);
  return {
    open: maybe(item.open),
    hours: hours
      ? {
          open: time(hours.open),
          close: time(hours.close),
          kind: known(HOURS_KINDS, hours.kind) ?? "unknown",
        }
      : null,
    closure: closure
      ? {
          reason: known(CLOSURE_REASONS, closure.reason) ?? "unknown",
          name: or(closure.name, null),
          start: or(closure.start, null),
          end: lastDay(closure.end),
        }
      : null,
  };
}

function dayPresence(value: unknown): DayPresence {
  const item = fields(value) ?? {};
  const location = fields(item.location);
  return {
    state: known(PRESENCE_STATES, item.state),
    phase: known(PRESENCE_PHASES, item.phase),
    since: or(item.since, null),
    check_in: time(item.check_in),
    check_out: time(item.check_out),
    location:
      location && text(location.name)
        ? {
            name: location.name,
            description: or(location.description, null),
            icon: or(location.icon, null),
          }
        : null,
    comment: or(item.comment, null),
  };
}

function daySchool(value: unknown): DaySchool | null {
  const item = fields(value);
  if (!item) return null;
  return {
    lessons: count(item.lessons),
    cancelled: count(item.cancelled),
    unknown: count(item.unknown),
    start: or(item.start, null),
    end: or(item.end, null),
  };
}

const DAYS_OFF_KEYS = ["start", "end", "weekend", "name"];

function daysOff(value: unknown): DaysOff | null {
  if (value === null) return null;
  const item = fields(value);
  const keys = item === undefined ? [] : Object.keys(item);
  if (
    item === undefined ||
    keys.length !== DAYS_OFF_KEYS.length ||
    !DAYS_OFF_KEYS.every((key) => keys.includes(key))
  ) {
    mend("a run of days off");
    return null;
  }
  return {
    start: dayOrNull(item.start),
    end: dayOrNull(item.end),
    weekend: maybe(item.weekend),
    name: or(item.name, null),
  };
}

function childDay(item: Fields): ChildDay | undefined {
  if (!text(item.date) || !isDay(item.date)) return undefined;
  const holiday = fields(item.holiday);
  const covering = fields(item.vacation);
  return {
    date: item.date,
    kind: known(DAY_KINDS, item.kind),
    attends: maybe(item.attends),
    school_day: maybe(item.school_day),
    institution: institutionDay(item.institution),
    holiday:
      holiday && isId(holiday.event_id) && text(holiday.title)
        ? { event_id: holiday.event_id, title: holiday.title }
        : null,
    vacation: (covering && vacation(covering)) ?? null,
    school: daySchool(item.school),
    planned: plan(item.planned),
    presence: dayPresence(item.presence),
    wrote: item.wrote === true,
    days_off: daysOff(item.days_off),
  };
}

/** Returns a child's days of what `aula_connect/day/subscribe` sends. */
export function childDaysOf(message: unknown, range: DayRange): DaysData {
  const item = fields(message) ?? {};
  return {
    start: or(item.start, range.start),
    end: or(item.end, range.end),
    days: items(item.days, childDay),
  };
}

/**
 * Subscribes to a child's dates in a range, every fact of each as Aula Connect tells it. `onData`
 * gets the whole range on every change; `onEnded` is called instead when the integration ends the
 * subscription, and nothing follows.
 *
 * @throws The websocket error when the subscription is refused.
 */
export function subscribeDays(
  connection: HassConnection,
  child: Child,
  range: DayRange,
  onData: (data: DaysData) => void,
  onEnded: () => void,
): Promise<Unsubscribe> {
  return connection.subscribeMessage(
    (message) => {
      if (fields(message)?.ended === true) onEnded();
      else onData(childDaysOf(message, range));
    },
    { ...about(child, "day/subscribe"), start: range.start, end: range.end },
    { resubscribe: false },
  );
}

/** What an entry of Aula Connect reads again on a tap of **Refresh**. */
export type RefreshKind = "post" | "album" | "thread" | "contact_group" | "notification";

/**
 * Asks the integration to read a kind of what an entry keeps again now; the subscriptions send
 * what it changed.
 *
 * @throws The websocket error.
 */
export async function refreshKind(
  callWS: CallWS,
  entryId: string,
  kind: RefreshKind,
): Promise<void> {
  await callWS({ type: "aula_connect/refresh", entry_id: entryId, kind });
}

const anId = (value: unknown): value is string | number =>
  text(value) || (typeof value === "number" && Number.isFinite(value));

// Aula's ids are whole numbers from 1.
const isId = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 1;

const nullableId = (value: unknown): number | null => (isId(value) ? value : null);

// A command about one of an entry's children.
function about(child: Child, type: string): ChangeMessage {
  return { type: `aula_connect/${type}`, entry_id: child.entry_id, child_id: child.child_id };
}

// A check that tells nothing lets nothing be reported or taken back.
const NO_SICK_REPORT: SickReport = {
  reported: false,
  can_report: false,
  cannot_report: null,
  can_undo: false,
};

/**
 * Asks the integration whether a child can be reported sick now, and along which route; it sends
 * nothing to Aula. A child the answer does not say is found is not.
 *
 * @throws The websocket error.
 */
export async function checkSick(callWS: CallWS, child: Child): Promise<SickCheck> {
  const item = fields(await callWS(about(child, "sick/check"))) ?? {};
  return {
    route: route(item.route),
    sick_report: sickReport(item.sick_report) ?? NO_SICK_REPORT,
  };
}

/**
 * Reports a child sick today, along the route the integration finds for it.
 *
 * @throws The websocket error: `service_validation_error` for a child with no route.
 */
export async function reportSick(callWS: CallWS, child: Child): Promise<Sent> {
  return sent(await sendChange(callWS, sickMessage("sick/report", child)));
}

/** Returns the report of a child's sickness today, or taking it back, as it is sent. */
export function sickMessage(
  action: "sick/report" | "sick/undo",
  child: Pick<Child, "entry_id" | "child_id">,
): ChangeMessage {
  return { type: `aula_connect/${action}`, entry_id: child.entry_id, child_id: child.child_id };
}

/**
 * Takes back today's report of a child's sickness.
 *
 * @throws The websocket error.
 */
export async function undoSick(callWS: CallWS, child: Child): Promise<Sent> {
  return sent(await sendChange(callWS, sickMessage("sick/undo", child)));
}

// A thread a family can write in, as the thread object tells it: its staff are its participants.
function thread(item: Fields): Thread | undefined {
  if (!isId(item.id) || !text(item.subject)) return undefined;
  return {
    thread_id: item.id,
    subject: item.subject,
    last_activity: or(item.time, ""),
    employees: list(item.participants).filter(text),
    can_reply: item.can_reply !== false,
  };
}

/**
 * Lists the threads a family can write about a child in, the newest first; those `threadIds`
 * names, and the one remembered, are found further back than the newest page too.
 *
 * @throws The websocket error.
 */
export async function fetchThreads(
  callWS: CallWS,
  child: Child,
  threadIds: readonly number[] = [],
): Promise<ThreadList> {
  const asked = threadIds.length > 0 ? { thread_ids: threadIds } : {};
  const item = fields(await callWS({ ...about(child, "child/thread/list"), ...asked })) ?? {};
  const remembered = fields(item.remembered);
  const id = remembered?.thread_id;
  return {
    threads: items(item.threads, thread),
    remembered: isId(id) ? id : null,
    remembered_stale: isId(id) && remembered?.stale === true,
  };
}

/**
 * Writes a message in a thread about a child; the integration remembers the thread for the child.
 *
 * @throws The websocket error.
 */
export async function replyMessage(
  callWS: CallWS,
  child: Child,
  threadId: number,
  message: string,
): Promise<Sent> {
  return sent(await sendChange(callWS, sickReplyMessage(child, threadId, message)));
}

/** Returns a message written in a thread about a child, as it is sent. */
export function sickReplyMessage(
  child: Pick<Child, "entry_id" | "child_id">,
  threadId: number,
  message: string,
): ChangeMessage {
  return {
    type: "aula_connect/thread/reply",
    entry_id: child.entry_id,
    child_id: child.child_id,
    thread_id: threadId,
    text: message,
  };
}

const VACATION_SOURCES: readonly VacationSource[] = ["registered", "request"];

function vacation(item: Fields): Vacation | undefined {
  const end = lastDay(item.end);
  if (!text(item.start) || !isDay(item.start) || end === null) return undefined;
  return {
    source: known(VACATION_SOURCES, item.source) ?? "unknown",
    vacation_id: nullableId(item.vacation_id),
    vacation_request_id: nullableId(item.vacation_request_id),
    start: item.start,
    end,
    title: or(item.title, null),
    comment: or(item.comment, ""),
    editable: item.editable === true,
  };
}

/**
 * Lists a child's vacations: the family's registrations, and the runs of its vacation requests'
 * days answered not coming, in order of their first day.
 *
 * @throws The websocket error.
 */
export async function fetchVacations(callWS: CallWS, child: Child): Promise<Vacation[]> {
  return items(fields(await callWS(about(child, "vacation/list")))?.vacations, vacation);
}

/**
 * Registers a vacation for children of one entry, from `start` to `end`, both included.
 *
 * @throws The websocket error.
 */
export async function addVacation(
  callWS: CallWS,
  entryId: string,
  childIds: readonly number[],
  start: string,
  end: string,
  comment: string,
): Promise<Sent> {
  return sent(await sendChange(callWS, vacationAddMessage(entryId, childIds, start, end, comment)));
}

/** Returns the vacation registered for children of one entry, as it is sent. */
export function vacationAddMessage(
  entryId: string,
  childIds: readonly number[],
  start: string,
  end: string,
  comment: string,
): ChangeMessage {
  return {
    type: "aula_connect/vacation/create",
    entry_id: entryId,
    child_ids: childIds,
    start,
    end: addDays(end, 1),
    ...(comment.trim() === "" ? {} : { comment }),
  };
}

/**
 * Asks what children of one entry would bring on a day were `changes` kept for them - as changes of
 * that day, or applied to the family's standard where `standard` - and which would change nothing
 * for each; it only reads.
 *
 * @throws The websocket error.
 */
export async function previewPack(
  callWS: CallWS,
  entryId: string,
  childIds: readonly number[],
  date: Day,
  changes: readonly PackChangeItem[],
  standard: boolean,
): Promise<PackPreview[]> {
  const answer = fields(
    await callWS({
      type: "aula_connect/pack/preview",
      entry_id: entryId,
      child_ids: childIds,
      date,
      changes,
      standard,
    }),
  );
  return items(answer?.children, (child) =>
    typeof child.child_id === "number"
      ? {
          child_id: child.child_id,
          pack: items(child.pack, packItem),
          idle: list(child.idle).filter((index): index is number => Number.isInteger(index)),
        }
      : undefined,
  );
}

/**
 * Keeps changes to what children of one entry bring, all or none, from `from` to `to`, both
 * included, as the connection's user. Sent again with the same `requestKey`, the key of the tap,
 * they are kept only once.
 *
 * @throws ChangeFailed for any error, with the changes as they were sent.
 */
export async function addPackChanges(
  callWS: CallWS,
  entryId: string,
  childIds: readonly number[],
  period: { readonly from: Day; readonly to: Day },
  changes: readonly PackChangeItem[],
  requestKey: string,
): Promise<void> {
  await sendChange(callWS, {
    type: "aula_connect/pack/change/create",
    entry_id: entryId,
    child_ids: childIds,
    start: period.from,
    end: addDays(period.to, 1),
    changes,
    request_key: requestKey,
  });
}

/**
 * Applies changes to the family's standard of what children of one entry always bring, all or
 * none. Sent again with the same `requestKey`, the key of the tap, they are applied only once.
 *
 * @throws ChangeFailed for any error, with the changes as they were sent.
 */
export async function updatePackStandard(
  callWS: CallWS,
  entryId: string,
  childIds: readonly number[],
  changes: readonly PackChangeItem[],
  requestKey: string,
): Promise<void> {
  await sendChange(callWS, {
    type: "aula_connect/pack/standard/update",
    entry_id: entryId,
    child_ids: childIds,
    changes,
    request_key: requestKey,
  });
}

/**
 * Sets the icon of a thing an entry's family brings, by its name, wherever it is brought, or takes
 * it away with null. Sent again, it sets nothing more.
 *
 * @throws ChangeFailed for any error, with the change as it was sent.
 */
export async function setThingIcon(
  callWS: CallWS,
  entryId: string,
  thing: string,
  icon: string | null,
): Promise<void> {
  await sendChange(callWS, {
    type: "aula_connect/pack/thing/update",
    entry_id: entryId,
    thing,
    icon,
  });
}

/**
 * Deletes a change to what is packed.
 *
 * @throws ChangeFailed for any error, with the change as it was sent.
 */
export async function deletePackChange(
  callWS: CallWS,
  entryId: string,
  changeId: string,
): Promise<void> {
  await sendChange(callWS, {
    type: "aula_connect/pack/change/delete",
    entry_id: entryId,
    change_id: changeId,
  });
}

/**
 * Tells Aula a post of an entry's news feed has been seen, so that it is unread no more; answers how
 * many of Aula's notifications of it were marked.
 *
 * @throws The websocket error.
 */
export async function markPostSeen(
  callWS: CallWS,
  entryId: string,
  postId: number,
): Promise<Marked> {
  return marked(await sendChange(callWS, postSeenMessage(entryId, postId)));
}

/** Returns telling Aula a post was seen, as it is sent. */
export function postSeenMessage(entryId: string, postId: number): ChangeMessage {
  return { type: "aula_connect/post/mark_seen", entry_id: entryId, post_id: postId };
}

/**
 * Deletes a registered vacation.
 *
 * @throws The websocket error.
 */
export async function deleteVacation(
  callWS: CallWS,
  entryId: string,
  id: string | number,
): Promise<Sent> {
  return sent(await sendChange(callWS, vacationDeleteMessage(entryId, id)));
}

/** Returns deleting a registered vacation, as it is sent. */
export function vacationDeleteMessage(entryId: string, id: string | number): ChangeMessage {
  // A message's own `id` is the websocket's: the vacation is named apart.
  return { type: "aula_connect/vacation/delete", entry_id: entryId, vacation_id: id };
}

function vacationDay(item: Fields): VacationDay | undefined {
  if (!text(item.date)) return undefined;
  return {
    date: item.date,
    is_coming: typeof item.is_coming === "boolean" ? item.is_coming : null,
    entry: time(item.entry),
    exit: time(item.exit),
    locked: known(REQUEST_LOCKS, item.locked),
  };
}

const REQUEST_LOCKS: readonly RequestDayLock[] = ["today_or_past", "closed", "deadline"];

function bounds(value: unknown): Bounds | null {
  const item = fields(value);
  if (!item) return null;
  const earliest = time(item.earliest);
  const latest = time(item.latest);
  return earliest && latest ? { earliest, latest } : null;
}

function vacationRequest(item: Fields): VacationRequest | undefined {
  const end = lastDay(item.end);
  if (!anId(item.id) || !text(item.start) || end === null) return undefined;
  return {
    id: item.id,
    title: or(item.title, ""),
    start: item.start,
    end,
    deadline: or(item.deadline, null),
    missing_answer: item.missing_answer === true,
    deadline_passed: item.deadline_passed === true,
    can_answer: item.can_answer === true,
    note: or(item.note, ""),
    times_required: item.times_required === true,
    days: items(item.days, vacationDay),
  };
}

/**
 * Lists a child's vacation requests.
 *
 * @throws The websocket error.
 */
export async function fetchVacationRequests(
  callWS: CallWS,
  child: Child,
): Promise<VacationRequest[]> {
  return items(
    fields(await callWS(about(child, "vacation_request/list")))?.vacation_requests,
    vacationRequest,
  );
}

/**
 * Answers a vacation request: for each day whether the child comes, with the times where they are
 * asked for, and a comment.
 *
 * @throws The websocket error.
 */
export async function answerVacationRequest(
  callWS: CallWS,
  child: Child,
  id: string | number,
  days: readonly VacationDay[],
  comment: string,
): Promise<Sent> {
  return sent(await sendChange(callWS, requestAnswerMessage(child, id, days, comment)));
}

/** Returns the answer of a vacation request, as it is sent. */
export function requestAnswerMessage(
  child: Pick<Child, "entry_id" | "child_id">,
  id: string | number,
  days: readonly VacationDay[],
  comment: string,
): ChangeMessage {
  return {
    type: "aula_connect/vacation_request/answer",
    entry_id: child.entry_id,
    child_id: child.child_id,
    vacation_request_id: id,
    // A day not answered is left out, for Aula Connect to refuse by its date.
    days: days.flatMap((day) =>
      day.is_coming === null
        ? []
        : [
            {
              date: day.date,
              is_coming: day.is_coming,
              ...(day.is_coming && day.entry ? { entry: day.entry } : {}),
              ...(day.is_coming && day.exit ? { exit: day.exit } : {}),
            },
          ],
    ),
    ...(comment.trim() === "" ? {} : { comment: comment.trim() }),
  };
}

// A day as Aula Connect writes it; null for none, or one it does not.
function dayOrNull(value: unknown): Day | null {
  return text(value) && isDay(value) ? value : null;
}

/**
 * Returns Aula's id of an event, which the week gives as a string of digits; undefined for an id
 * Aula would not know, which no request is made for.
 */
export function eventId(event: CalendarEvent): number | undefined {
  const id = Number(event.id);
  return /^\d+$/.test(String(event.id)) && Number.isSafeInteger(id) ? id : undefined;
}

// What `aula_connect/event/get` answers of the event; what it lacks is taken from `event`, or left empty.
function eventDetails(item: Fields, event: CalendarEvent): EventDetails {
  return {
    title: or(item.title, event.title),
    type: item.type === undefined ? event.type : eventType(item.type),
    all_day: typeof item.all_day === "boolean" ? item.all_day : event.all_day,
    start: or(item.start, event.start),
    end: or(item.end, event.end),
    description: or(item.description, ""),
    location: or(item.location, event.location),
    institution_name: or(item.institution_name, ""),
    creator: creator(item.creator),
    co_organizers: list(item.co_organizers).filter(text),
    invited_groups: list(item.invited_groups).filter(text),
    invited_count: count(item.invited_count),
    answered_count: count(item.answered_count),
    response_required: item.response_required === true,
    deadline: or(item.deadline, null),
    deadline_passed: item.deadline_passed === true,
    overdue: item.overdue === true,
    answered: item.answered === true,
    awaits_answer: item.awaits_answer === true,
    answer: answerRead(item.answer),
    answered_at: or(item.answered_at, null),
    booked: booked(item.booked),
    attachment_count: count(item.attachment_count),
    private: item.private === true,
    deleted: item.deleted === true,
    can_answer: item.can_answer === true,
    answer_options: EVENT_ANSWERS.filter((answer) => list(item.answer_options).includes(answer)),
    participants: participants(item.participants),
    series: series(item.series),
    meeting: meeting(item.meeting),
  };
}

const ANSWERS_READ: readonly EventAnswerRead[] = [
  "waiting",
  "accepted",
  "declined",
  "tentative",
  "blocked",
];

function answerRead(value: unknown): EventAnswerRead | null {
  return known(ANSWERS_READ, value);
}

// A number of people Aula cannot have, such as a negative one, is none told.
function people(value: unknown): number | null {
  return typeof value === "number" && value >= 0 ? Math.floor(value) : null;
}

function participants(value: unknown): EventParticipants | null {
  const item = fields(value);
  return item
    ? {
        max: people(item.max),
        taken: people(item.taken),
        max_answer: people(item.max_answer),
        adult_count: people(item.adult_count),
        child_count: people(item.child_count),
      }
    : null;
}

function series(value: unknown): EventSeries | null {
  const item = fields(value);
  return item
    ? {
        occurrence: dayOrNull(item.occurrence),
        can_answer_series: item.can_answer_series === true,
      }
    : null;
}

function meetingTime(item: Fields): MeetingTime | undefined {
  const { slot_id: slot, index } = item;
  if (typeof slot !== "number" || typeof index !== "number" || !text(item.start) || !text(item.end))
    return undefined;
  return {
    slot_id: slot,
    index,
    start: item.start,
    end: item.end,
    location: or(item.location, null),
    free: count(item.free),
    blocked: item.blocked === true,
    own: item.own === true,
    bookable: item.bookable === true,
  };
}

function meeting(value: unknown): Meeting | null {
  const item = fields(value);
  return item
    ? {
        can_book: item.can_book === true,
        per_time: Math.max(1, count(item.per_time)),
        times: items(item.times, meetingTime),
      }
    : null;
}

// An occurrence is asked for only where the event is known to repeat.
function occurrenceOf(occurrence: Day | null | undefined): { occurrence?: Day } {
  return occurrence ? { occurrence } : {};
}

/**
 * Fetches what Aula has of an event by its id, through an entry: the event, its details, and the
 * entry's children Aula lists among the invited; with `childId`, its meeting's times and the time
 * booked as they concern that child, and with `occurrence`, that occurrence of a repeating event.
 * Where `known` gives the event as the week does, it is the event, and fills what the answer
 * lacks; else what the answer lacks is left empty.
 *
 * @throws The websocket error when the integration cannot answer.
 */
export async function fetchEventById(
  callWS: CallWS,
  entryId: string,
  id: number,
  childId?: number,
  occurrence?: Day | null,
  known?: CalendarEvent,
): Promise<EventById> {
  const answer = fields(
    await callWS({
      type: "aula_connect/event/get",
      entry_id: entryId,
      ...(childId === undefined ? {} : { child_id: childId }),
      event_id: id,
      ...occurrenceOf(occurrence),
    }),
  );
  return eventById(fields(answer?.event) ?? {}, id, known);
}

/**
 * Answers an invitation once, through an entry, for the guardian.
 *
 * @throws The websocket error.
 */
export async function answerEvent(
  callWS: CallWS,
  entryId: string,
  eventId: number,
  request: EventAnswerRequest,
): Promise<Sent> {
  return sent(await sendChange(callWS, eventAnswerMessage(entryId, eventId, request)));
}

/** Returns the answer of an invitation, as it is sent. */
export function eventAnswerMessage(
  entryId: string,
  eventId: number,
  request: EventAnswerRequest,
): ChangeMessage {
  return {
    type: "aula_connect/event/answer",
    entry_id: entryId,
    event_id: eventId,
    answer: request.answer,
    occurrence: request.occurrence,
    adult_count: request.adult_count,
    child_count: request.child_count,
  };
}

/** What is done with a meeting's time for a child. */
export type MeetingChange = "book" | "move" | "decline";

/**
 * Books a meeting's time for a child, moves the child's time to it, or declines the meeting with
 * the child's time, once, through an entry.
 *
 * @throws The websocket error; `slot_taken` where the time was taken meanwhile.
 */
export async function changeMeeting(
  callWS: CallWS,
  change: MeetingChange,
  child: Pick<Child, "entry_id" | "child_id">,
  eventId: number,
  time: Pick<MeetingTime, "slot_id" | "index">,
): Promise<Sent> {
  return sent(await sendChange(callWS, meetingMessage(change, child, eventId, time)));
}

/** Returns a change of a child's time in a meeting, as it is sent. */
export function meetingMessage(
  change: MeetingChange,
  child: Pick<Child, "entry_id" | "child_id">,
  eventId: number,
  time: Pick<MeetingTime, "slot_id" | "index">,
): ChangeMessage {
  return {
    type: `aula_connect/meeting/${change}`,
    entry_id: child.entry_id,
    event_id: eventId,
    child_id: child.child_id,
    slot_id: time.slot_id,
    index: time.index,
  };
}

// An event as `aula_connect/event/get` answers of it, or as the week gives it where known.
function eventById(item: Fields, id: number, known?: CalendarEvent): EventById {
  const event: CalendarEvent = known ?? {
    id,
    start: or(item.start, ""),
    end: or(item.end, ""),
    all_day: item.all_day === true,
    title: or(item.title, ""),
    type: eventType(item.type),
    location: or(item.location, null),
    occurrence: null,
  };
  return {
    event,
    details: eventDetails(item, event),
    invited: items(item.children, (invited) =>
      typeof invited.child_id === "number"
        ? {
            child_id: invited.child_id,
            booked: booked(invited.booked),
            needs_booking: invited.needs_booking === true,
          }
        : undefined,
    ),
  };
}

function errorField(
  error: unknown,
  field: "code" | "message" | "translation_key",
): string | undefined {
  if (typeof error !== "object" || error === null || !(field in error)) return undefined;
  const value = (error as Record<string, unknown>)[field];
  return typeof value === "string" ? value : undefined;
}

// The values an error's text names, as Home Assistant's websocket error carries them.
function placeholders(error: unknown): Readonly<Record<string, unknown>> {
  if (error instanceof ChangeFailed) return error.placeholders;
  if (typeof error !== "object" || error === null) return {};
  return fields((error as Record<string, unknown>).translation_placeholders) ?? {};
}

/**
 * Returns where a refusal is: the value of its placeholder `name`, such as the field or the date
 * it names; undefined where it names none.
 */
export function refusedAt(error: unknown, name: "field" | "date"): string | undefined {
  const value = placeholders(error)[name];
  return typeof value === "string" ? value : undefined;
}

/** A change sent to Aula, as Aula Connect was asked it: what `aula_connect/unsettled/check` asks again. */
export type ChangeMessage = Readonly<Record<string, unknown>> & { readonly type: string };

/** How a change went that Aula answered: whether Aula answered with an error, though it was done. */
export interface Sent {
  /** Whether Aula answered with an error, and reading back found the change done. */
  readonly afterError: boolean;
}

/**
 * The error a command is refused with while Home Assistant's connection is down: it was never
 * sent. It carries the connection's own error of a lost connection, so that a read takes it as one.
 */
export class NotConnected extends Error {
  /** Home Assistant's error of a lost connection. */
  readonly error = { code: ERR_CONNECTION_LOST, message: "Connection lost" };

  /** Makes the error. */
  constructor() {
    super("Home Assistant is not connected");
  }
}

/**
 * The code a tap's failure takes where Aula Connect has nothing of it: it never made the change
 * ready, so nothing was sent.
 */
export const NOT_READY = "not_ready";

/**
 * The code a tap's failure takes where Aula Connect has nothing of it and the tap is older than
 * it keeps what became of one: it cannot be told whether the change went through.
 */
export const FORGOTTEN = "forgotten";

/**
 * The listed change a failed change names: its own, where it went without telling whether it was
 * done (`outcome_unknown`); or the one that held it back unsent (`unsettled`), and whether that is the same
 * change.
 */
export interface HeldBy {
  /** Aula Connect's id of the listed change. */
  readonly id: string;
  /** Whether it is the same change as the one that failed. */
  readonly same: boolean;
}

/** A change that failed, with the change as it was sent. */
export class ChangeFailed extends Error {
  /** The error's code, such as `not_done` or `outcome_unknown`; undefined for one without. */
  readonly code: string | undefined;
  /** The change as it was asked. */
  readonly sent: ChangeMessage;
  /** Whether it was refused before it was sent, as the connection was down. */
  readonly unsent: boolean;
  /** Whether the connection was lost after it was sent, before an answer came: it may have gone through. */
  readonly lost: boolean;
  /** Whether Aula Connect answered the change with this error, rather than no answer coming. */
  readonly answered: boolean;
  /** The key of Aula Connect's own words for the error, such as `not_written`; undefined for none. */
  readonly key: string | undefined;
  /** The values the error's words name, as Aula Connect sent them. */
  readonly placeholders: Readonly<Record<string, unknown>>;
  /** The listed change the error names, where it names one. */
  readonly held: HeldBy | undefined;

  /**
   * Takes in `error`, which the change `sent` failed with; `answered` says whether the change had
   * an answer, by default where it was sent and the connection held.
   */
  constructor(error: unknown, sent: ChangeMessage, answered?: boolean) {
    super(errorField(error, "message") ?? String(error));
    this.code = errorCode(error);
    this.sent = sent;
    this.unsent = error instanceof NotConnected;
    this.lost = !this.unsent && isConnectionLost(error);
    this.answered = answered ?? (!this.unsent && !this.lost);
    this.key = errorField(error, "translation_key");
    const named = placeholders(error);
    this.placeholders = named;
    const id = named.unsettled_id;
    this.held =
      (this.code === "outcome_unknown" || this.code === "unsettled") && text(id)
        ? { id, same: this.code === "outcome_unknown" || named.same !== "false" }
        : undefined;
  }

  /**
   * Returns the failure of the same change with another code, `code`, such as what reading it back
   * found, which keeps whether the change itself had an answer.
   */
  withCode(code: string): ChangeFailed {
    return new ChangeFailed(
      {
        code,
        message: this.message,
        translation_key: this.key,
        translation_placeholders: this.placeholders,
      },
      this.sent,
      this.answered,
    );
  }
}

/**
 * Sends a change to Aula once, with `request_key`, the key of the tap that sends it, where given, and
 * returns its answer and whether Aula answered with an error though the change was found done.
 *
 * @throws ChangeFailed for any error, with the change as it was sent.
 */
export async function sendChange(
  callWS: CallWS,
  message: ChangeMessage,
): Promise<{ readonly answer: Fields; readonly afterError: boolean }> {
  let answer: unknown;
  try {
    answer = await callWS(message);
  } catch (error: unknown) {
    throw new ChangeFailed(error, message);
  }
  const found = fields(answer) ?? {};
  return { answer: found, afterError: found.after_error === true };
}

/**
 * Returns `callWS` sending each command with `request_key`, the key of the tap that sends it, so
 * that Aula Connect sends the change once and can tell what became of it.
 */
export function withRequest(callWS: CallWS, key: string): CallWS {
  return (message) => callWS({ ...message, request_key: key });
}

let requests = 0;

/** Returns a new key for a tap that sends a change, unlike any other of this page's. */
export function newRequest(): string {
  requests += 1;
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${requests.toString(36)}`;
}

/** A tap that sends a change: its key, and when it was made, in milliseconds since the epoch. */
export interface Tap {
  /** The key the change is sent with. */
  readonly key: string;
  /** When it was made, by the wall clock. */
  readonly at: number;
}

/** Returns a new tap, made now. */
export function newTap(): Tap {
  // The wall clock, as a monotonic clock may stand still while a phone sleeps.
  return { key: newRequest(), at: Date.now() };
}

/** How many of Aula's notifications a change deleted, and how it went. */
export interface Marked extends Sent {
  /** How many of Aula's notifications went. */
  readonly marked: number;
}

function sent({ afterError }: { readonly afterError: boolean }): Sent {
  return { afterError };
}

function marked({ answer, afterError }: { answer: Fields; afterError: boolean }): Marked {
  return { marked: count(answer.notifications_deleted), afterError };
}

/** What reading back a change found: done, not done, or nothing to tell by. */
export type CheckResult = "done" | "not_done" | "unknown";

/**
 * Tells whether a change that failed with `error` may have been done: no answer told, the
 * connection was lost after it was sent, or Aula Connect refused it as the same change, sent
 * before from anywhere, is not settled.
 */
export function mayHaveGone(error: unknown): error is ChangeFailed {
  return (
    error instanceof ChangeFailed &&
    (error.code === "outcome_unknown" || error.code === "unsettled" || error.lost)
  );
}

/** What reading back a listed change found: in all, and of each of the user's children of it. */
export interface ListedCheck {
  /** What was found: `unknown` too where it is still on its way, or no longer listed. */
  readonly result: CheckResult;
  /** What was found of each of the user's children of it, by the child's id as text. */
  readonly found: Readonly<Record<string, FoundPart>>;
}

// What reading back found of each child, by the child's id as text, from Aula Connect's list.
function foundParts(value: unknown): Record<string, FoundPart> {
  return Object.fromEntries(
    items(value, (item) =>
      typeof item.child_id === "number" && (item.status === "done" || item.status === "not_done")
        ? ([String(item.child_id), item.status] as const)
        : undefined,
    ),
  );
}

/**
 * Reads back the listed change `unsettledId`, sending nothing to Aula but a read: `unknown` where
 * it cannot be told, where it is still on its way, and where it is listed no more.
 */
export async function checkListed(callWS: CallWS, unsettledId: string): Promise<ListedCheck> {
  try {
    const answer = fields(
      await callWS({ type: "aula_connect/unsettled/check", unsettled_id: unsettledId }),
    );
    const result = answer?.result;
    return {
      result: result === "done" || result === "not_done" ? result : "unknown",
      found: foundParts(answer?.found),
    };
  } catch {
    return { result: "unknown", found: {} };
  }
}

/**
 * What became of a tap's change, as Aula Connect kept it: still made ready; never seen, so nothing
 * was sent; too old to tell, as nothing is kept of it any more; done, with its answer; failed,
 * with the error it failed with; or a listed change - its own, or the one that held it back - with
 * that change's status, or what it was settled as, null where neither is kept.
 */
export type RequestAnswer =
  | { readonly status: "preparing" | "unknown" | "forgotten" }
  | { readonly status: "done"; readonly result: Fields }
  | { readonly status: "failed"; readonly error: unknown }
  | {
      readonly status: "unsettled";
      readonly held: HeldBy;
      readonly change: ListedStatus | null;
    };

const STATUSES: readonly ListedStatus[] = ["sending", "unknown", "checking", "done", "not_done"];

// A status Aula Connect may add is one the cards cannot tell from: the change is still listed,
// and whether it went through is not known to them.
function listedStatus(value: string): ListedStatus {
  return STATUSES.find((known) => known === value) ?? "unknown";
}

/**
 * Asks Aula Connect what became of `tap`, telling how long ago it was made, reading nothing;
 * `forgotten` where the answer cannot be read, as it then cannot be told whether the change went.
 *
 * @throws The websocket error, as where the connection is lost again.
 */
export async function askRequest(callWS: CallWS, tap: Tap): Promise<RequestAnswer> {
  // A wall clock set back since the tap would make its age negative, which Aula Connect refuses.
  const age = Math.max(0, (Date.now() - tap.at) / 1000);
  const answer =
    fields(await callWS({ type: "aula_connect/request/get", request_key: tap.key, age })) ?? {};
  switch (answer.status) {
    case "preparing":
      return { status: "preparing" };
    case "not_sent":
      return { status: "unknown" };
    case "forgotten":
      return { status: "forgotten" };
    case "done":
      return { status: "done", result: fields(answer.result) ?? {} };
    case "failed": {
      const error = fields(answer.error) ?? {};
      return { status: "failed", error };
    }
    case "unsettled":
      return text(answer.unsettled_id)
        ? {
            status: "unsettled",
            held: { id: answer.unsettled_id, same: answer.same !== false },
            change: text(answer.change) ? listedStatus(answer.change) : null,
          }
        : { status: "forgotten" };
    default:
      return { status: "forgotten" };
  }
}

const NO_ABOUT: ListedAbout = { from: null, to: null, days: [] };

function aboutOf(value: unknown): ListedAbout {
  const item = fields(value);
  if (!item) return NO_ABOUT;
  const id = (name: string): number | null => {
    const value = item[name];
    return typeof value === "number" ? value : null;
  };
  const word = (name: string): string | null => or(item[name], null);
  return {
    from: word("start"),
    to: lastDay(item.end),
    event_id: id("event_id"),
    occurrence: word("occurrence"),
    thread_id: id("thread_id"),
    post_id: id("post_id"),
    album_id: id("album_id"),
    request_id: id("vacation_request_id"),
    kind: word("kind"),
    repeat: PLAN_REPEATS.find((repeat) => repeat === item.repeat) ?? null,
    days: list(item.days).filter((day): day is Day => text(day) && isDay(day)),
  };
}

function listedChange(item: Fields): ListedChange | undefined {
  if (!text(item.id) || !text(item.command) || !text(item.sent) || !text(item.status))
    return undefined;
  return {
    id: item.id,
    command: item.command,
    groups: list(item.groups).filter(text),
    entry_id: or(item.entry_id, ""),
    status: listedStatus(item.status),
    sent: item.sent,
    about: aboutOf(item.about),
    fingerprint: or(item.fingerprint, item.id),
    children: ids(item.child_ids),
    found: foundParts(item.found),
    title: or(item.title, null),
    comment: or(item.comment, null),
    text: or(item.text, null),
    untold: list(item.untold).filter(text),
  };
}

/**
 * Returns the listed changes that the user's `aula_connect/unsettled/subscribe`, without an entry,
 * sends, the oldest first.
 */
export function listedOf(message: unknown): ListedChange[] {
  return items(fields(message)?.changes, listedChange);
}

/** Tells whether Aula Connect refused a change before anything was sent, as it could not note it. */
export function notWritten(error: unknown): boolean {
  return errorKey(error) === "not_written";
}

/**
 * How Aula Connect refused a change before sending anything to Aula: as the same change, sent
 * before from anywhere, is not settled; or as it could not write the change down.
 */
export type Refusal = "unsettled" | "notWritten";

/** Returns how Aula Connect refused a change before sending it, where it did. */
export function refusalOf(error: unknown): Refusal | undefined {
  if (notWritten(error)) return "notWritten";
  return errorCode(error) === "unsettled" ? "unsettled" : undefined;
}

/**
 * Says a refusal, the same in every window: the same change held as it was sent before, a note
 * with its **Check again**; nothing sent, offered again.
 */
export function refusalText(refusal: Refusal, t: Translate): string {
  return t(refusal === "unsettled" ? "changeUnsettled" : "changeNotWritten");
}

/** Returns the code of an error from the API, such as `unknown_command`. */
export function errorCode(error: unknown): string | undefined {
  return errorField(error, "code");
}

/** Returns the key of Aula Connect's own words for an error from the API, where it has one. */
export function errorKey(error: unknown): string | undefined {
  return error instanceof ChangeFailed ? error.key : errorField(error, "translation_key");
}

/**
 * The cards' words for each of Aula Connect's error keys they tell apart; an error of another key,
 * or of none, is worded by its code.
 */
export const ERROR_WORDS: Readonly<Record<string, TextKey>> = {
  entry_not_loaded: "errorEntryNotLoaded",
  child_not_found: "errorChildNotFound",
  event_not_found: "eventNotFound",
  thread_not_found: "errorThreadNotFound",
  vacation_not_found: "errorVacationNotFound",
  vacation_request_not_found: "errorRequestNotFound",
  pickup_not_found: "errorPickupNotFound",
  thing_not_found: "errorThingNotFound",
  unsettled_not_found: "errorUnsettledNotFound",
  contact_group_not_found: "errorGroupNotFound",
  login_expired: "errorLoginExpired",
  right_missing: "errorRightMissing",
  in_progress: "errorInProgress",
  request_conflict: "errorRequestConflict",
  not_sent: "changeNotSent",
  thread_sensitive: "errorThreadSensitive",
  not_cleared: "errorNotCleared",
  no_sick_route: "errorNoSickRoute",
  sick_report_final: "errorSickReportFinal",
  sick_report_unprepared: "errorSickReportUnprepared",
  no_custody: "errorNoCustody",
  event_not_answerable: "errorEventNotAnswerable",
  invalid_request: "errorInvalidRequest",
  meeting_time_not_booked: "errorMeetingTimeNotBooked",
  message_too_long: "errorMessageTooLong",
  plan_day_closed: "errorPlanDayClosed",
  plan_day_past: "errorPlanDayPast",
  plan_day_too_far: "errorPlanDayTooFar",
  plan_day_unsupported: "errorPlanDayUnsupported",
  plan_day_vacation: "errorPlanDayVacation",
  plan_day_weekend: "errorPlanDayWeekend",
  plan_outside_hours: "errorPlanOutsideHours",
  invalid_period: "errorInvalidPeriod",
  plan_field_missing: "errorPlanFieldMissing",
  plan_times_order: "errorPlanTimesOrder",
  pickup_name_length: "errorPickupNameLength",
  plan_go_home_with_unknown: "errorGoHomeWithUnknown",
  vacation_request_day_unanswered: "errorRequestDayUnanswered",
  vacation_request_times_missing: "errorRequestTimesMissing",
  event_answer_scope_missing: "errorAnswerScopeMissing",
  event_participants_none: "errorParticipantsNone",
  event_participants_too_many: "errorParticipantsTooMany",
};

/** The cards' words for a refusal whose words depend on its `reason`, by key and reason. */
export const REASON_WORDS: Readonly<Record<string, Readonly<Record<string, TextKey>>>> = {
  plan_repeat_end: { before_day: "errorPlanRepeatBeforeDay", too_far: "errorPlanRepeatTooFar" },
  vacation_period: {
    start_past: "vacationPast",
    end_before_start: "vacationOrder",
    end_too_far: "vacationAhead",
  },
  vacation_request_day_locked: {
    today_or_past: "errorRequestDayPast",
    closed: "errorPlanDayClosed",
    deadline: "errorRequestDeadline",
  },
};

// The placeholders the cards' words take from an error: none of them is Aula Connect's English.
const WORDED_PLACEHOLDERS = [
  "right",
  "open",
  "close",
  "days",
  "field",
  "first",
  "then",
  "min",
  "max",
  "name",
  "room",
] as const;

// The parts of a plan a refusal names, in the cards' words.
const FIELD_WORDS: Readonly<Partial<Record<string, TextKey>>> = {
  scope: "fieldScope",
  exit_type: "fieldExitType",
  exit: "fieldExit",
  exit_with: "fieldExitWith",
  self_decider_start: "fieldSelfDeciderStart",
  self_decider_end: "fieldSelfDeciderEnd",
  entry: "fieldEntry",
  spare_time: "fieldSpareTime",
  "spare_time.start": "fieldSpareTimeStart",
  "spare_time.end": "fieldSpareTimeEnd",
};

const FIELD_PLACEHOLDERS: ReadonlySet<string> = new Set(["field", "first", "then"]);

// What each right lets a user do, in the cards' words.
const RIGHT_WORDS: Readonly<Partial<Record<string, TextKey>>> = {
  unread: "rightUnread",
  news_read: "rightNewsRead",
  news_seen: "rightNewsSeen",
  gallery_read: "rightGalleryRead",
  gallery_seen: "rightGallerySeen",
  messages_read: "rightMessagesRead",
  messages_mark_read: "rightMessagesMarkRead",
  messages_reply: "rightMessagesReply",
  contacts: "rightContacts",
  sick_reports: "rightSickReports",
  vacations: "rightVacations",
  vacation_requests: "rightVacationRequests",
  presence_plans: "rightPresencePlans",
  event_answers: "rightEventAnswers",
  clear_notifications: "rightClearNotifications",
  pack_changes: "rightPackChanges",
} satisfies Record<Right, TextKey>;

// A placeholder's value in the cards' words: a right by what it lets do, a part of a plan by its
// name, none for one they do not know, and a time, a number or a name as it is.
function wordedValue(name: string, value: string, t: Translate): string | undefined {
  const table = name === "right" ? RIGHT_WORDS : FIELD_PLACEHOLDERS.has(name) ? FIELD_WORDS : null;
  if (table === null) return value;
  const words = Object.hasOwn(table, value) ? table[value] : undefined;
  return words === undefined ? undefined : t(words);
}

// The words of an error's key, by its reason where they depend on it.
function wordsOf(key: string | undefined, reason: unknown): TextKey | undefined {
  if (key === undefined) return undefined;
  if (Object.hasOwn(ERROR_WORDS, key)) return ERROR_WORDS[key];
  const reasons = Object.hasOwn(REASON_WORDS, key) ? REASON_WORDS[key] : undefined;
  return reasons !== undefined && typeof reason === "string" && Object.hasOwn(reasons, reason)
    ? reasons[reason]
    : undefined;
}

/**
 * Returns the cards' words for an error by its translation key; undefined for a key they lack, or
 * whose words name a value the error does not carry.
 */
export function keyedText(error: unknown, t: Translate): string | undefined {
  const named = error instanceof ChangeFailed ? error.placeholders : placeholders(error);
  const words = wordsOf(errorKey(error), named.reason);
  if (words === undefined) return undefined;
  const text = t(
    words,
    Object.fromEntries(
      WORDED_PLACEHOLDERS.flatMap((name) => {
        const value = named[name];
        const worded = typeof value === "string" ? wordedValue(name, value, t) : undefined;
        return worded === undefined ? [] : [[name, worded]];
      }),
    ),
  );
  return WORDED_PLACEHOLDERS.some((name) => text.includes(`{${name}}`)) ? undefined : text;
}

/**
 * Tells whether an error says that what was asked for is not there: not found, but for the login
 * not loaded, which says nothing of it.
 */
export function gone(error: unknown): boolean {
  return errorCode(error) === "not_found" && errorKey(error) !== "entry_not_loaded";
}

/** Returns the text to show for an error from the API, by its key, else by its code. */
export function errorText(error: unknown, t: Translate): string {
  if (isConnectionLost(error)) return t("errorConnection");
  if (error instanceof ApiMismatch)
    return t(error.outdated === "dashboard" ? "updateDashboard" : "updateIntegration");
  const keyed = keyedText(error, t);
  if (keyed !== undefined) return keyed;
  const code = errorCode(error);
  switch (code) {
    case undefined:
      // Not Aula Connect's error, but one of the cards' own: its message is the cards' too.
      return t("errorGeneric", { message: errorField(error, "message") ?? String(error) });
    case "unknown_command":
      return t("notLoaded");
    case "not_found":
      return t("errorNotFound");
    case "not_allowed":
      return t("actionNotAllowed");
    case "not_supported":
      return t("actionNotSupported");
    case "invalid_format":
    case "service_validation_error":
      return t("errorInvalidFormat");
    default:
      return t("errorUnreadable");
  }
}

/**
 * Returns the text to show for an error of something the cards asked Aula to do: that it was not
 * done, unless Aula Connect read back that it cannot be seen whether it was.
 */
export function actionErrorText(error: unknown, t: Translate): string {
  if (error instanceof NotConnected || (error instanceof ChangeFailed && error.unsent))
    return t("actionOffline");
  if (error instanceof ChangeFailed && error.lost) return t("changeLost");
  const refusal = refusalOf(error);
  if (refusal) return refusalText(refusal, t);
  const keyed = keyedText(error, t);
  if (keyed !== undefined) return keyed;
  switch (errorCode(error)) {
    case "not_supported":
      return t("actionNotSupported");
    case "not_allowed":
      return t("actionNotAllowed");
    case "not_found":
      return t("actionNotFound");
    case "service_validation_error":
      return t("actionRefused");
    case "invalid_format":
      return t("actionInvalid");
    case "not_done":
      // A change that had no answer, read back as not done, was not refused by Aula either.
      return t(
        error instanceof ChangeFailed && !error.answered
          ? "changeNotDoneUnanswered"
          : "changeNotDone",
      );
    case "outcome_unknown":
      return t("changeUnknown");
    case NOT_READY:
      return t("changeNotReady");
    case FORGOTTEN:
      return t("changeForgotten");
    default:
      return t("actionFailed");
  }
}

/**
 * Ticks a task of what is important done for its day, or takes the tick back. Aula Connect keeps
 * the tick at home: nothing of it goes to Aula, and sending it again changes nothing.
 *
 * @throws ChangeFailed for any error, with the tick as it was sent.
 */
export async function tickTask(
  callWS: CallWS,
  entryId: string,
  childId: number,
  taskId: string | number,
  date: Day,
  done: boolean,
): Promise<void> {
  await sendChange(callWS, {
    type: "aula_connect/task/tick",
    entry_id: entryId,
    child_id: childId,
    task_id: String(taskId),
    date,
    done,
  });
}

/**
 * Ticks a thing packed for the day it is brought, or takes the tick back. Aula Connect keeps the
 * tick at home: nothing of it goes to Aula, and sending it again changes nothing.
 *
 * @throws ChangeFailed for any error, with the tick as it was sent.
 */
export async function tickPacked(
  callWS: CallWS,
  entryId: string,
  childId: number,
  date: Day,
  thing: string,
  done: boolean,
): Promise<void> {
  await sendChange(callWS, {
    type: "aula_connect/pack/tick",
    entry_id: entryId,
    child_id: childId,
    date,
    thing,
    done,
  });
}

/** Returns the text to show for a tick that was not kept. */
export function tickErrorText(error: unknown, t: Translate): string {
  if (error instanceof ChangeFailed && error.unsent) return t("actionOffline");
  // A task or a thing no longer there has no words of its key: it is gone from what is shown.
  return keyedText(error, t) ?? t(errorCode(error) === "not_found" ? "tickGone" : "tickFailed");
}

/**
 * Returns the text to show for an error of a change to what is packed, which Aula Connect keeps
 * and never sends to Aula.
 */
export function packErrorText(error: unknown, t: Translate): string {
  if (error instanceof ChangeFailed && error.unsent) return t("actionOffline");
  // Aula Connect keeps a change once per request, and a change it no longer keeps is deleted all
  // the same: one whose answer did not come is safe to send again from its window.
  if (error instanceof ChangeFailed && error.lost)
    return t(
      error.sent.type === "aula_connect/pack/change/delete"
        ? "packNoAnswerDelete"
        : "packNoAnswerSave",
    );
  const keyed = keyedText(error, t);
  if (keyed !== undefined) return keyed;
  switch (errorCode(error)) {
    case "not_allowed":
      return t("actionNotAllowed");
    case "not_found":
      return t("packNotFound");
    case "invalid_format":
      return t("actionInvalid");
    default:
      return t(
        error instanceof ChangeFailed && error.sent.type === "aula_connect/pack/change/delete"
          ? "packDeleteFailed"
          : "packFailed",
      );
  }
}

/**
 * Returns the text to show for an error of an answer to an invitation or a change of a meeting's
 * time: that the time was taken meanwhile, or as for the other changes whose outcome Aula Connect
 * cannot always tell.
 */
export function eventChangeErrorText(error: unknown, t: Translate): string {
  return errorCode(error) === "slot_taken" ? t("meetingTaken") : actionErrorText(error, t);
}

/** Returns the text to show for an error fetching an event: short, as it stands beside it. */
export function eventErrorText(error: unknown, t: Translate): string {
  return (
    keyedText(error, t) ??
    t(errorCode(error) === "not_found" ? "eventNotFound" : "eventUnavailable")
  );
}

function attachment(item: Fields): Attachment | undefined {
  if (!text(item.name)) return undefined;
  return {
    name: item.name,
    kind: known(ATTACHMENT_KINDS, item.kind) ?? "file",
    format: known(ATTACHMENT_FORMATS, item.format) ?? "unknown",
    file: link(item.file),
    preview: link(item.preview),
    url: link(item.url),
  };
}

function post(item: Fields): Post | undefined {
  if (!isId(item.id) || !text(item.time)) return undefined;
  return {
    id: item.id,
    title: or(item.title, ""),
    html: or(item.html, ""),
    time: item.time,
    unread: item.unread === true,
    important: item.important === true,
    important_from: dayOrNull(item.important_start),
    important_to: lastDay(item.important_end),
    author: or(item.author, null),
    author_picture: link(item.author_picture),
    institution: or(item.institution_name, null),
    groups: list(item.groups).filter(text),
    comments: count(item.comment_count),
    attachments: items(item.attachments, attachment),
    children: ids(item.child_ids),
  };
}

/** Returns the posts of what `aula_connect/post/subscribe` sends, the newest first. */
export function postsOf(message: unknown): Post[] {
  return items(fields(message)?.posts, post);
}

const ids = (value: unknown): number[] =>
  list(value).filter((item): item is number => typeof item === "number" && Number.isInteger(item));
const link = (value: unknown): string | null => (text(value) && value !== "" ? value : null);

function album(item: Fields): Album | undefined {
  if (!isId(item.id)) return undefined;
  return {
    id: item.id,
    title: or(item.title, ""),
    description: or(item.description, ""),
    time: link(item.time),
    creator: link(fields(item.creator)?.name),
    creator_picture: link(item.creator_picture),
    thumbnails: list(item.thumbnails).filter((url): url is string => text(url) && url !== ""),
    unread: count(item.unseen_count),
  };
}

function media(item: Fields): Media | undefined {
  if (!isId(item.id)) return undefined;
  return {
    id: item.id,
    video: item.video === true,
    title: link(item.title),
    description: link(item.description),
    time: link(item.time),
    thumbnail: link(item.thumbnail),
    large: link(item.large),
    file: link(item.file),
    by: link(item.by),
    tagged: list(item.tagged).filter((name): name is string => text(name) && name !== ""),
    children: ids(item.child_ids),
    unread: item.unseen === true,
  };
}

/** Returns the albums of what `aula_connect/album/subscribe` sends, the newest first. */
export function albumsOf(message: unknown): Album[] {
  return items(fields(message)?.albums, album);
}

/**
 * Tells an album of an entry's gallery, and its `page`th page of pictures and videos, 0 the
 * first; Aula Connect sets how many a page holds.
 *
 * @throws The websocket error.
 */
export async function fetchAlbum(
  callWS: CallWS,
  entryId: string,
  albumId: number,
  page = 0,
): Promise<AlbumPage> {
  const answer =
    fields(
      await callWS({ type: "aula_connect/album/get", entry_id: entryId, album_id: albumId, page }),
    ) ?? {};
  const shown = fields(answer.album);
  const found = shown ? album(shown) : undefined;
  if (shown && !found) mend("an album it cannot have");
  return {
    album: found ?? null,
    total: count(answer.media_count),
    more: answer.more === true,
    media: items(answer.media, media),
  };
}

/**
 * Tells Aula an album's unseen pictures were seen, through an entry; answers how many of Aula's
 * notifications of them went.
 *
 * @throws The websocket error.
 */
export async function markAlbumSeen(
  callWS: CallWS,
  entryId: string,
  albumId: number,
): Promise<Marked> {
  return marked(await sendChange(callWS, albumSeenMessage(entryId, albumId)));
}

/** Returns telling Aula an album's unseen pictures were seen, as it is sent. */
export function albumSeenMessage(entryId: string, albumId: number): ChangeMessage {
  return { type: "aula_connect/album/mark_seen", entry_id: entryId, album_id: albumId };
}

/**
 * Tells Aula an album was opened, through an entry, as opening it in Aula does: its own
 * notifications, that it was shared or had pictures added, go; answers how many went. It is safe
 * to send again, and Aula Connect does not list it.
 *
 * @throws The websocket error.
 */
export async function markAlbumOpened(
  callWS: CallWS,
  entryId: string,
  albumId: number,
): Promise<number> {
  const answer = await callWS({
    type: "aula_connect/album/mark_opened",
    entry_id: entryId,
    album_id: albumId,
  });
  return count(fields(answer)?.notifications_deleted);
}

/**
 * Tells Aula a picture or video was shown, through an entry, as showing it in Aula does: its
 * badges that it is new or that the guardian is tagged in it go; answers how many went. It is safe
 * to send again, and Aula Connect does not list it.
 *
 * @throws The websocket error.
 */
export async function markMediaShown(
  callWS: CallWS,
  entryId: string,
  mediaId: number,
): Promise<number> {
  const answer = await callWS({
    type: "aula_connect/media/mark_seen",
    entry_id: entryId,
    media_id: mediaId,
  });
  return count(fields(answer)?.notifications_deleted);
}

function messageThread(item: Fields): MessageThread | undefined {
  if (!isId(item.id) || !text(item.time)) return undefined;
  return {
    id: item.id,
    subject: or(item.subject, ""),
    time: item.time,
    text: link(item.text),
    read: item.read !== false,
    sensitive: item.sensitive === true,
    children: ids(item.child_ids),
    from: link(item.started_by),
  };
}

function threadMessage(item: Fields): ThreadMessage | undefined {
  if (!text(item.id) || !text(item.time)) return undefined;
  const from = fields(item.from);
  return {
    id: item.id,
    kind: known(MESSAGE_KINDS, item.kind) ?? "unknown",
    time: item.time,
    html: or(item.html, ""),
    from: {
      name: link(from?.name),
      role: or(from?.role, ""),
      own: from?.own === true,
      picture: link(from?.picture),
    },
    attachments: items(item.attachments, attachment),
    unread: item.unread === true,
  };
}

/**
 * Returns the threads of what `aula_connect/thread/subscribe` sends, the one with the newest
 * message first.
 */
export function threadsOf(message: unknown): MessageThread[] {
  return items(fields(message)?.threads, messageThread);
}

/**
 * Returns the threads of what `aula_connect/thread/subscribe` or `aula_connect/thread/list`
 * sends, and whether Aula has more further back.
 */
export function threadsPageOf(message: unknown): ThreadsPage {
  const more = fields(message)?.more;
  if (typeof more !== "boolean") mend("threads without whether more follow");
  return { threads: threadsOf(message), more: typeof more === "boolean" ? more : undefined };
}

/**
 * Reads a page of the threads, 0 the newest, the one the subscription sends.
 *
 * @throws The websocket error.
 */
export async function fetchThreadPage(
  callWS: CallWS,
  entryId: string,
  page: number,
): Promise<ThreadsPage> {
  return threadsPageOf(await callWS({ type: "aula_connect/thread/list", entry_id: entryId, page }));
}

// A thread further back than the newest is looked for first on the page it was listed on.
function listedOn(page: number | undefined): { page?: number } {
  return page === undefined ? {} : { page };
}

/**
 * Tells what a thread is and lists its newest messages, the newest first.
 *
 * @throws The websocket error.
 */
export async function fetchThread(
  callWS: CallWS,
  entryId: string,
  threadId: number,
  page?: number,
): Promise<ThreadPage> {
  const answer =
    fields(
      await callWS({
        type: "aula_connect/thread/get",
        entry_id: entryId,
        thread_id: threadId,
        ...listedOn(page),
      }),
    ) ?? {};
  const thread = fields(answer.thread);
  // Without the thread nothing of it can be told: the read failed.
  if (!thread || !isId(thread.id)) {
    throw new Error("Aula Connect sent a thread it cannot have outside its API");
  }
  return {
    thread: {
      id: thread.id,
      subject: or(thread.subject, ""),
      read: thread.read !== false,
      children: ids(thread.child_ids),
    },
    messages: items(answer.messages, threadMessage),
  };
}

/**
 * Tells Aula a thread has been read to its newest message, through an entry; answers whether
 * there was one to mark. `page` is the page of threads further back it was listed on, where it was.
 *
 * @throws The websocket error.
 */
export async function markThreadRead(
  callWS: CallWS,
  entryId: string,
  threadId: number,
  page?: number,
): Promise<Sent & { readonly marked: boolean }> {
  const { answer, afterError } = await sendChange(
    callWS,
    threadMarkMessage("thread/mark_read", entryId, threadId, page),
  );
  return { marked: answer.changed === true, afterError };
}

/**
 * Tells Aula, through an entry, that a thread has not been read, once; answers whether it was
 * sent, which it is not where Aula told no subscription to the thread. `page` is the page of
 * threads further back it was listed on, where it was.
 */
export async function markThreadUnread(
  callWS: CallWS,
  entryId: string,
  threadId: number,
  page?: number,
): Promise<Sent & { readonly marked: boolean }> {
  const { answer, afterError } = await sendChange(
    callWS,
    threadMarkMessage("thread/mark_unread", entryId, threadId, page),
  );
  return { marked: answer.changed === true, afterError };
}

/** Returns telling Aula a thread was read, or not, as it is sent. */
export function threadMarkMessage(
  action: "thread/mark_read" | "thread/mark_unread",
  entryId: string,
  threadId: number,
  page?: number,
): ChangeMessage {
  return {
    type: `aula_connect/${action}`,
    entry_id: entryId,
    thread_id: threadId,
    ...listedOn(page),
  };
}

/**
 * Replies to everyone in a thread, through an entry, once; answers whether Aula Connect marked
 * the thread read to the reply after. `page` is the page of threads further back it was listed
 * on, where it was.
 *
 * @throws The websocket error.
 */
export async function replyAll(
  callWS: CallWS,
  entryId: string,
  threadId: number,
  text: string,
  page?: number,
): Promise<Sent & { readonly read: boolean }> {
  const { answer, afterError } = await sendChange(
    callWS,
    threadReplyMessage(entryId, threadId, text, page),
  );
  return { read: answer.read === true, afterError };
}

/** Returns a reply to everyone in a thread, as it is sent. */
export function threadReplyMessage(
  entryId: string,
  threadId: number,
  text: string,
  page?: number,
): ChangeMessage {
  return {
    type: "aula_connect/thread/reply",
    entry_id: entryId,
    thread_id: threadId,
    text,
    ...listedOn(page),
  };
}

function closedDays(item: Fields): ClosedDays | undefined {
  const end = lastDay(item.end);
  if (!text(item.start) || !isDay(item.start) || end === null) return undefined;
  return { name: or(item.name, ""), start: item.start, end };
}

function openingDay(item: Fields): OpeningDay | undefined {
  if (!text(item.date) || !isDay(item.date)) return undefined;
  return { date: item.date, institution: institutionDay(item.institution) };
}

/**
 * Tells the days a child's institution is closed, and its hours from `start` to `end`, both
 * included.
 *
 * @throws The websocket error.
 */
export async function fetchOpeningHours(
  callWS: CallWS,
  child: Child,
  start: string,
  end: string,
): Promise<OpeningHours> {
  const answer = fields(
    await callWS({ ...about(child, "opening_hours/get"), start, end: addDays(end, 1) }),
  );
  return {
    closed_days: items(answer?.closed_days, closedDays),
    days: items(answer?.days, openingDay),
  };
}

function contactGroup(item: Fields): ContactGroup | undefined {
  if (!isId(item.id)) return undefined;
  return {
    id: item.id,
    name: or(item.name, ""),
    default: item.default === true,
    children: ids(item.child_ids),
  };
}

function guardian(item: Fields): ContactGuardian | undefined {
  if (!isId(item.id)) return undefined;
  return {
    id: item.id,
    name: or(item.name, ""),
    first_name: or(item.first_name, ""),
    relation: or(item.relation, ""),
    address: link(item.address),
    home_phone: link(item.home_phone),
    mobile_phone: link(item.mobile_phone),
    work_phone: link(item.work_phone),
    email: link(item.email),
    picture: link(item.picture),
  };
}

function contactChild(item: Fields): ContactChild | undefined {
  if (!isId(item.id)) return undefined;
  return {
    id: item.id,
    own: item.own === true,
    name: or(item.name, ""),
    first_name: or(item.first_name, ""),
    picture: link(item.picture),
    guardians: items(item.guardians, guardian),
  };
}

/** Returns the groups of what `aula_connect/contact_group/subscribe` sends. */
export function groupsOf(message: unknown): ContactGroup[] {
  return items(fields(message)?.contact_groups, contactGroup);
}

/**
 * Lists the children of a group's contact list, by name, each with its guardians.
 *
 * @throws The websocket error.
 */
export async function fetchContacts(
  callWS: CallWS,
  entryId: string,
  groupId: number,
): Promise<ContactChild[]> {
  const answer = fields(
    await callWS({
      type: "aula_connect/contact_group/get",
      entry_id: entryId,
      contact_group_id: groupId,
    }),
  );
  return items(answer?.children, contactChild);
}

function unreadItem(item: Fields): UnreadItem | undefined {
  if (!text(item.key)) return undefined;
  return {
    key: item.key,
    event_type: link(item.event_type),
    child_id: nullableId(item.child_id),
    event_id: nullableId(item.event_id),
    vacation_request_id: nullableId(item.vacation_request_id),
    post_id: nullableId(item.post_id),
    thread_id: nullableId(item.thread_id),
    album_id: nullableId(item.album_id),
    media_ids: ids(item.media_ids),
    common_file_id: nullableId(item.common_file_id),
    document_id: nullableId(item.document_id),
  };
}

/**
 * Returns what is unread of what `aula_connect/unread/subscribe` sends, by kind; a kind it does
 * not send has nothing unread.
 */
export function unreadOf(message: unknown): Unread {
  const kinds = fields(fields(message)?.unread);
  if (!kinds) mend("nothing of what is unread");
  const of = (kind: UnreadKind): UnreadItem[] => (kinds ? items(kinds[kind], unreadItem) : []);
  const told = fields(fields(message)?.counts);
  const counts = Object.fromEntries(
    UNREAD_KINDS.map((kind) => [kind, count(told?.[kind])]),
  ) as Record<UnreadKind, number>;
  return {
    counts,
    calendar: of("calendar"),
    schedule: of("schedule"),
    presence: of("presence"),
    messages: of("messages"),
    posts: of("posts"),
    pictures: of("pictures"),
    documents: of("documents"),
    administration: of("administration"),
    file_scanning: of("file_scanning"),
  };
}

function request(value: unknown): NotificationRequest | null {
  const item = fields(value);
  const end = lastDay(item?.end);
  if (!item || !isId(item.id) || !text(item.start) || end === null) return null;
  return {
    id: item.id,
    child_id: nullableId(item.child_id),
    title: or(item.title, ""),
    start: item.start,
    end,
    deadline: or(item.deadline, null),
    missing_answer: item.missing_answer === true,
  };
}

function notificationItem(item: Fields): NotificationItem | undefined {
  const unread = unreadItem(item);
  if (!unread) return undefined;
  const event = fields(item.event);
  const thread = fields(item.thread);
  return {
    ...unread,
    time: link(item.time),
    title: link(item.title),
    event: event && unread.event_id !== null ? eventById(event, unread.event_id) : null,
    occurrence: dayOrNull(item.occurrence),
    unseen: count(item.unseen_count),
    request: request(item.vacation_request),
    thread: (thread && messageThread(thread)) ?? null,
  };
}

/**
 * Lists what of a kind Aula's notifications leave unread to an entry's guardian, one by one, for
 * the overview of what is unread.
 *
 * @throws The websocket error.
 */
export async function fetchNotificationItems(
  callWS: CallWS,
  entryId: string,
  kind: UnreadKind,
): Promise<NotificationItems> {
  const answer =
    fields(await callWS({ type: "aula_connect/notification/list", entry_id: entryId, kind })) ?? {};
  return {
    notifications: count(answer.message_notification_count),
    items: items(answer.notifications, notificationItem),
  };
}

/**
 * Tells Aula once, through an entry, to clear the guardian's notifications of the part of Aula a
 * kind is in, or of every part with none; answers how many unread items of each kind went, and
 * where the messages were cleared, how many threads stay unread by their own read mark.
 *
 * @throws The websocket error.
 */
export async function clearNotifications(
  callWS: CallWS,
  entryId: string,
  kind?: UnreadKind,
): Promise<Cleared & Sent> {
  const { answer, afterError } = await sendChange(callWS, clearMessage(entryId, kind));
  const cleared = items(answer.cleared, (each) =>
    UNREAD_KINDS.includes(each.kind as UnreadKind) ? count(each.count) : undefined,
  );
  return {
    cleared: cleared.reduce((sum, each) => sum + each, 0),
    threads_unread: typeof answer.threads_unread === "number" ? count(answer.threads_unread) : null,
    afterError,
  };
}

/** Returns clearing the guardian's notifications of a kind's part of Aula, or of every part, as it is sent. */
export function clearMessage(entryId: string, kind?: UnreadKind): ChangeMessage {
  return {
    type: "aula_connect/notification/clear",
    entry_id: entryId,
    ...(kind === undefined ? {} : { kind }),
  };
}

function spareTime(value: unknown): SpareTime | null {
  const item = fields(value);
  if (!item) return null;
  const start = time(item.start);
  const end = time(item.end);
  return start && end ? { start, end, comment: or(item.comment, null) } : null;
}

const PARITIES: readonly WeekParity[] = ["even", "odd"];

const PERSON_KINDS: readonly PersonKind[] = ["guardian", "pickup_name", "child"];

function person(value: unknown): Person | null {
  const item = fields(value);
  if (!item || !text(item.text)) return null;
  return {
    text: item.text,
    name: or(item.name, null),
    relation: or(item.relation, null),
    group: or(item.group, null),
    kind: known(PERSON_KINDS, item.kind),
    pickup_id: nullableId(item.pickup_id),
    key: or(item.key, null),
  };
}

// A plan as the cards hold it: its series by its days.
function plan(value: unknown): Plan | null {
  const item = fields(value);
  if (!item) return null;
  const self = fields(item.self_decider);
  const series = fields(item.series);
  return {
    id: nullableId(item.id),
    exit_type: known(PLAN_TYPES, item.exit_type),
    entry: time(item.entry),
    exit: time(item.exit),
    exit_with: person(item.exit_with),
    self_decider_start: self ? time(self.start) : null,
    self_decider_end: self ? time(self.end) : null,
    comment: or(item.comment, null),
    spare_time: spareTime(item.spare_time),
    repeat: series ? (known(PLAN_REPEATS, series.repeat) ?? "unknown") : "never",
    in_series: text(series?.start) && isDay(series.start),
    repeat_from: or(series?.start, null),
    repeat_to: lastDay(series?.end),
    parity: known(PARITIES, series?.parity),
    leaves_by: time(item.leaves_by),
    outside_opening_hours: item.outside_opening_hours === true,
  };
}

function planDay(item: Fields): PlanDay | undefined {
  if (!text(item.date) || !isDay(item.date)) return undefined;
  return {
    date: item.date,
    plan: plan(item.plan),
    locked: known(PLAN_LOCKS, item.locked),
    bounds: bounds(item.bounds),
    listed: list(item.listed).filter(text),
  };
}

function pickup(value: unknown): Pickup {
  const item = fields(value) ?? {};
  return {
    parents: items(item.parents, (parent) =>
      text(parent.name) && text(parent.key) && text(parent.text)
        ? {
            name: parent.name,
            relation: or(parent.relation, ""),
            key: parent.key,
            text: parent.text,
          }
        : undefined,
    ),
    others: items(item.others, (other) =>
      typeof other.id === "number" && text(other.name) && text(other.key)
        ? { id: other.id, name: other.name, key: other.key }
        : undefined,
    ),
  };
}

/** Returns a child's coming and going of what `aula_connect/plan/subscribe` sends. */
export function plansOf(message: unknown, range: DayRange): PlansData {
  const item = fields(message) ?? {};
  const shown = fields(item.fields) ?? {};
  return {
    start: or(item.start, range.start),
    end: or(item.end, range.end),
    // Aula plans no weekend: its days are sent locked, and the cards leave them out.
    days: items(item.days, planDay).filter((day) => day.locked !== "weekend"),
    types: PLAN_TYPES.filter((type) => list(item.types).includes(type)),
    fields: {
      entry: shown.entry === true,
      exit: shown.exit === true,
      spare_time: shown.spare_time === true,
    },
    custody: item.custody === true,
    pickup: pickup(item.pickup),
    often: often(item.often),
  };
}

// The values Aula Connect counted, most used first, as it sends them.
function used(found: unknown, valid: (value: string) => boolean): PlanUsed[] {
  return items(found, (item) =>
    text(item.value)
      ? {
          value: item.value,
          count: typeof item.count === "number" ? item.count : 1,
          last_used: or(item.last_used, ""),
        }
      : undefined,
  ).filter((each) => valid(each.value));
}

const isClock = (clock: string): boolean => /^\d{2}:\d{2}$/.test(clock);

function often(value: unknown): PlanOften {
  const item = fields(value) ?? {};
  return {
    entry: used(item.entry, isClock),
    exit: used(item.exit, isClock),
    picked_up_by: used(item.picked_up_by, (name) => name.trim() !== ""),
  };
}

/**
 * Subscribes to a child's coming and going in a range: its days' plans, how it may go home, and
 * who may collect it. `onData` gets the whole range on every change; `onEnded` is called instead
 * when the integration ends the subscription, and nothing follows.
 *
 * @throws The websocket error when the subscription is refused.
 */
export function subscribePlans(
  connection: HassConnection,
  child: Child,
  range: DayRange,
  onData: (data: PlansData) => void,
  onEnded: () => void,
): Promise<Unsubscribe> {
  return connection.subscribeMessage(
    (message) => {
      if (fields(message)?.ended === true) onEnded();
      else onData(plansOf(message, range));
    },
    { ...about(child, "plan/subscribe"), start: range.start, end: range.end },
    { resubscribe: false },
  );
}

/**
 * Asks which days a plan repeating from `date` would overwrite plans already saved on; null for
 * none. It only reads.
 *
 * @throws The websocket error.
 */
export async function fetchPlanOverlap(
  callWS: CallWS,
  child: Child,
  date: Day,
  repeat: PlanRequest["repeat"],
  repeatTo: Day | null,
): Promise<PlanOverlap | null> {
  const answer = fields(
    await callWS({
      ...about(child, "plan/overlap/get"),
      date,
      repeat,
      repeat_end: endAfter(repeatTo),
    }),
  );
  const overlap = fields(answer?.overlap);
  return overlap && text(overlap.start)
    ? { start: overlap.start, end: lastDay(overlap.end) }
    : null;
}

/**
 * Saves a child's plan for a day, or for a series from it, once.
 *
 * @throws The websocket error.
 */
export async function savePlan(callWS: CallWS, child: Child, request: PlanRequest): Promise<Sent> {
  return sent(await sendChange(callWS, planSaveMessage(child, request)));
}

/** Returns a child's plan for a day, or a series from it, as it is sent. */
export function planSaveMessage(
  child: Pick<Child, "entry_id" | "child_id">,
  request: PlanRequest,
): ChangeMessage {
  const { repeat_to: repeatTo, ...rest } = request;
  return {
    type: "aula_connect/plan/save",
    entry_id: child.entry_id,
    child_id: child.child_id,
    ...rest,
    repeat_end: endAfter(repeatTo),
  };
}

/**
 * Deletes a series of plans from a day on, once.
 *
 * @throws The websocket error.
 */
export async function deletePlanRepeat(
  callWS: CallWS,
  child: Child,
  planId: number,
  date: Day,
): Promise<Sent> {
  return sent(
    await sendChange(callWS, { ...about(child, "plan/repeat/delete"), plan_id: planId, date }),
  );
}

/**
 * Saves a name that may collect children of one entry, once.
 *
 * @throws The websocket error.
 */
export async function addPickup(
  callWS: CallWS,
  entryId: string,
  childIds: readonly number[],
  name: string,
): Promise<Sent> {
  return sent(await sendChange(callWS, pickupAddMessage(entryId, childIds, name)));
}

/** Returns the change that adds `name` as one who may collect the children `childIds`, as it is sent. */
export function pickupAddMessage(
  entryId: string,
  childIds: readonly number[],
  name: string,
): ChangeMessage {
  return { type: "aula_connect/pickup/create", entry_id: entryId, child_ids: childIds, name };
}

/**
 * Deletes a name that may collect a child, once.
 *
 * @throws The websocket error.
 */
export async function deletePickup(
  callWS: CallWS,
  entryId: string,
  pickupId: number,
): Promise<Sent> {
  return sent(
    await sendChange(callWS, {
      type: "aula_connect/pickup/delete",
      entry_id: entryId,
      pickup_id: pickupId,
    }),
  );
}

/**
 * Lists the children a child may go home with. It only reads.
 *
 * @throws The websocket error.
 */
export async function fetchGoHomeWith(callWS: CallWS, child: Child): Promise<GoHomeWith[]> {
  return items(fields(await callWS(about(child, "go_home_with/list")))?.children, (item) =>
    text(item.name) ? { name: item.name, group: or(item.group, null) } : undefined,
  );
}
