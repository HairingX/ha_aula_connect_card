/**
 * The parts of Home Assistant's frontend objects and of the Aula Connect websocket API the cards
 * read. Home Assistant passes much more; only what is used is typed.
 *
 * @packageDocumentation
 */

/** A calendar day, `YYYY-MM-DD`. */
export type Day = string;

/** The days from `start` up to, not including, `end`. */
export interface DayRange {
  /** The first day. */
  readonly start: Day;
  /** The day after the last. */
  readonly end: Day;
}

/** A child's key across the entries of Aula Connect: its entry's id and its own. */
export type ChildKey = `${string}/${string}`;

/** Returns a child's key. */
export function childKey(child: Pick<Child, "entry_id" | "child_id">): ChildKey {
  return `${child.entry_id}/${String(child.child_id)}`;
}

/** A function that ends a websocket subscription. */
export type Unsubscribe = () => Promise<void>;

/** The connection events the card listens to. */
export type ConnectionEvent = "ready" | "disconnected";

/** The websocket connection of `hass.connection`, as far as the card uses it. */
export interface HassConnection {
  /** Sends a subscription message and calls `callback` with every event it gives. */
  subscribeMessage(
    callback: (message: unknown) => void,
    message: Record<string, unknown>,
    options?: { resubscribe?: boolean },
  ): Promise<Unsubscribe>;
  /** Calls `callback` when the connection reaches `event`. */
  addEventListener(event: ConnectionEvent, callback: () => void): void;
  /** Stops calling `callback` for `event`. */
  removeEventListener(event: ConnectionEvent, callback: () => void): void;
  /** Whether the socket is open now; undefined where the connection does not tell. */
  readonly connected?: boolean;
}

/** The user's display preferences, `hass.locale`. */
export interface HassLocale {
  /** The language dates and times are formatted in; empty until the profile has loaded. */
  language: string;
  /** "language", "system", "12" or "24". */
  time_format: string;
  /** "local" for the browser's time zone, "server" for Home Assistant's. */
  time_zone: string;
}

/** Sends a command over the websocket and resolves with its result. */
export type CallWS = (message: Record<string, unknown>) => Promise<unknown>;

/** The `hass` object Home Assistant gives every card. */
export interface HomeAssistant {
  /** The user's language. */
  language: string;
  /** The user's display preferences. */
  locale: HassLocale;
  /** Home Assistant's configuration; its time zone, as far as the card uses it. */
  config: { time_zone: string };
  /** The websocket connection. */
  connection: HassConnection;
  /** Sends a command and resolves with its result. */
  callWS: <T>(message: Record<string, unknown>) => Promise<T>;
  /** The entities' states, as far as the cards read them: pictures and names. */
  states?: Readonly<Record<string, HassEntity | undefined>>;
  /** The user signed in, as far as the cards read it. */
  user?: { readonly id: string; readonly name: string };
}

/** An entity's state, as far as the cards read it. */
export interface HassEntity {
  /** The state. */
  readonly state: string;
  /** The attributes, such as `entity_picture` and `friendly_name`. */
  readonly attributes: Readonly<Record<string, unknown>>;
}

/** What Aula Connect lets a user do through a login, by its own names; the days need none. */
export const RIGHTS = [
  "unread",
  "news_read",
  "news_seen",
  "gallery_read",
  "gallery_seen",
  "messages_read",
  "messages_mark_read",
  "messages_reply",
  "contacts",
  "sick_reports",
  "vacations",
  "vacation_requests",
  "presence_plans",
  "event_answers",
  "clear_notifications",
  "pack_changes",
] as const;

/** A right Aula Connect names. */
export type Right = (typeof RIGHTS)[number];

/** The changes in Aula a user may be let make through an entry of Aula Connect. */
export const CHANGES = [
  "sick_reports",
  "vacations",
  "vacation_requests",
  "messages",
  "read_messages",
  "news_seen",
  "gallery_seen",
  "clear_notifications",
  "pack_changes",
  "presence_plans",
  "event_answers",
] as const;

/**
 * A change a user may make: in Aula, reporting a child sick and taking it back, registering and
 * deleting a vacation, answering a vacation request, writing in a thread about a child, telling
 * Aula a thread has been read, telling Aula a post or an album's pictures have been seen,
 * clearing Aula's notifications, planning when a child comes and goes and who collects it, or
 * answering an invitation and booking a meeting's time; and in Aula Connect alone, changing what
 * is to be packed.
 */
export type Change = (typeof CHANGES)[number];

/**
 * What an entry can be read for: the children's days, what is unread, the news, the
 * pictures, the messages and the contact lists.
 */
export const READS = ["day", "unread", "news", "gallery", "messages", "contacts"] as const;

/**
 * What an entry is read for: the children's days - their timetables, week plans, opening hours,
 * presence, sickness and vacations; what is unread to its guardian; the news; the
 * pictures; the messages; or the contact lists.
 */
export type Read = (typeof READS)[number];

/** A child as `aula_connect/child/subscribe` lists it, its rights as what the cards may do. */
export interface Child {
  /** The Aula Connect entry the child is in. */
  entry_id: string;
  /** Aula's id of the child. */
  child_id: number;
  /** The child's first name. */
  first_name: string;
  /** The child's full name. */
  name: string;
  /** The child's school or institution. */
  institution_name: string;
  /** The `image` entity with the child's picture from Aula; null without one. */
  picture_entity: string | null;
  /** The display name of the guardian whose entry this is; empty when Aula Connect names none. */
  guardian: string;
  /** Whether the entry's login is the user's own: theirs, or no one's. */
  own: boolean;
  /** What the user may read through the entry, of this child. */
  reads: readonly Read[];
  /** The changes in Aula the user may make through the entry; a command for any other is refused. */
  allowed: readonly Change[];
  /** Whether Aula registers the child's presence; null until read. */
  registers_presence: boolean | null;
  /** How the child is reported sick; null until read. */
  sick_route: SickRoute | null;
  /** Whether the child can be reported sick, or the report taken back, now; null until read. */
  sick_report: SickReport | null;
  /** How many vacation requests wait for an answer; null until read. */
  vacation_requests_pending: number | null;
  /** Whether the child has lessons; null until read. */
  timetable: boolean | null;
}

/** A lesson in the timetable. */
export interface Lesson {
  /** Aula's id of the lesson. */
  id: string | number;
  /** ISO 8601 date and time with offset. */
  start: string;
  /** ISO 8601 date and time with offset. */
  end: string;
  /** The subject. */
  title: string;
  /** The key of its subject, the same for each of the subject's names and abbreviations. */
  subject_key: string;
  /** The teachers' full names. */
  teachers: string[];
  /** The room. */
  location: string | null;
  /**
   * "substitute" for a lesson with a substitute teacher, "unknown" for a status the cards do not
   * know; null for any other.
   */
  status: "substitute" | "unknown" | null;
  /** Whether it is held: false only where it is cancelled; null where Aula Connect cannot tell. */
  held: boolean | null;
  /** Whether it is a second teacher in another lesson, held at the time of it. */
  support: boolean;
}

/** A calendar event other than a lesson. */
export interface CalendarEvent {
  /** Aula's id of the event. */
  id: string | number;
  /** The first day of an all-day event, `YYYY-MM-DD`, else an ISO 8601 date and time. */
  start: string;
  /** The day after the last of an all-day event, else the ISO 8601 date and time it ends. */
  end: string;
  /** Whether the event lasts whole days. */
  all_day: boolean;
  /** The event's title, as Aula gives it. */
  title: string;
  /** Aula's type of the event. */
  type: CalendarEventType;
  /** Where the event is. */
  location: string | null;
  /**
   * The day of the occurrence it is, where the event repeats; null for one that does not, and
   * left out where Aula Connect does not tell.
   */
  occurrence?: Day | null;
}

/** Aula's kinds of calendar event; `other` is Aula's own kind. */
export const CALENDAR_EVENT_TYPES = [
  "lesson",
  "event",
  "holiday",
  "presence_holiday",
  "birthday",
  "other",
  "excursion",
  "school_home_meeting",
  "parental_meeting",
  "performance_meeting",
  "vacation_registration",
] as const;

/** Aula's kind of a calendar event; `unknown` for one the cards do not know. */
export type CalendarEventType = (typeof CALENDAR_EVENT_TYPES)[number] | "unknown";

/** What a week plan's note is: a task, such as homework, or a comment; `unknown` for another. */
export type TaskType = "task" | "comment" | "unknown";

/** A note for a day from the school's week plan: homework, something to bring, something to decide, information. */
export interface Task {
  /** The note's id. */
  id: string | number;
  /** The day the task is for, `YYYY-MM-DD`. */
  date: string;
  /** "task" for an assignment, "comment" for information. */
  type: TaskType;
  /** The note's title, if it has one. */
  title: string | null;
  /** May hold HTML; shown as plain text. */
  content: string;
  /** The subject the note is for. */
  subject: string;
  /** The key of its subject, as a lesson's; null without one. */
  subject_key: string | null;
  /** The class or group the note is for. */
  group: string;
  /** Who wrote the note. */
  author: string;
  /** Whether the family ticked the task done; a note is never done. */
  done: boolean;
}

/** A birthday in a child's group. */
export interface Birthday {
  /** The day, `YYYY-MM-DD`. */
  date: string;
  /** Whose birthday it is. */
  name: string;
}

/** A thing another holds, as it is brought. */
export interface PackContent {
  /** The thing's name. */
  readonly name: string;
  /** Its mdi icon; null without one. */
  readonly icon: string | null;
}

/** A thing of the family's, as Aula Connect knows it. */
export interface PackThing extends PackContent {
  /** The key the thing is known by. */
  readonly key: string;
  /** Whether a change bringing it carries its icon: false for a thing of the standard. */
  readonly icon_settable: boolean;
}

/** A thing a child brings on a day, as Aula Connect works it out from the family's standard. */
export interface PackItem extends PackContent {
  /** The key the thing is known by. */
  readonly key: string;
  /** The lesson title it is brought for; null for the day itself. */
  readonly subject: string | null;
  /** The key of the subject it is brought for; null for the day itself. */
  readonly subject_key: string | null;
  /** The ids of the changes of the day that touch it: that bring it, or change what it holds. */
  readonly change_ids: readonly string[];
  /** What it holds for the child, one level deep. */
  readonly contents: readonly PackContent[];
  /** Whether a change touched it, or what it holds. */
  readonly changed: boolean;
  /** Whether the family ticked it packed for the day. */
  readonly packed: boolean;
}

/** What a change puts in place of a thing, adds, or takes away. */
export type PackChangeKind = "replace" | "add" | "remove";

/** The part of the standard a change changes. */
export interface PackWhere {
  /** What a thing holds, what a subject brings, or what the day itself brings. */
  readonly kind: "thing" | "subject" | "day";
  /** The thing's or the subject's name; null for the day. */
  readonly name: string | null;
}

/** What a change to what is packed does, and where, as the cards ask for it. */
export interface PackChangeItem {
  /** What it does. */
  readonly kind: PackChangeKind;
  /** Where. */
  readonly where: PackWhere;
  /** The thing brought; null for a removal. */
  readonly thing: string | null;
  /** The thing taken away; null for an addition. */
  readonly replaces: string | null;
  /** The mdi icon of the thing brought, where the standard has none for it; null without one. */
  readonly icon: string | null;
}

/** What a child would bring on a day were changes not yet kept made, as Aula Connect previews it. */
export interface PackPreview {
  /** The child. */
  readonly child_id: number;
  /** What it would bring, as the week sends a day. */
  readonly pack: readonly PackItem[];
  /** The indexes of the changes that would change nothing of it. */
  readonly idle: readonly number[];
}

/** A change to what is packed, with its days. */
export interface PackChangeRequest extends PackChangeItem {
  /** The first day it applies, `YYYY-MM-DD`. */
  readonly from: Day;
  /** The last day it applies; null until further notice. */
  readonly to: Day | null;
}

/** A change to what is packed, as Aula Connect keeps it. */
export interface PackChange extends PackChangeRequest {
  /** Aula Connect's id of it. */
  readonly id: string;
  /** The children it is for, by id. */
  readonly children: readonly number[];
  /** Who made it; null where an automation did. */
  readonly author: string | null;
  /** When it was made, an ISO 8601 time. */
  readonly created: string;
  /**
   * The last day it applies to the child, by its own end or where a later change takes over;
   * null while it applies until further notice.
   */
  readonly until: Day | null;
  /** The key of the thing it brings; null for a removal. */
  readonly thing_key: string | null;
  /** The key of the thing it takes away; null for an addition. */
  readonly replaces_key: string | null;
}

/** A week's weekly plan for the child, as Aula Connect tells it; `unknown` for another. */
export type WeekPlanStatus = "published" | "empty" | "none" | "unknown";

/** A week a range meets, with its weekly plan. */
export interface WeekPlan {
  /** The week's Monday. */
  readonly start: Day;
  /** Its weekly plan; null where it could not be read. */
  readonly plan: WeekPlanStatus | null;
}

/** An event of `aula_connect/week/subscribe`: everything in the range, replacing the last. */
export interface WeekData {
  /** Each week the range meets, with its weekly plan, which is where notes and birthdays come from. */
  weeks: readonly WeekPlan[];
  /** The first day of the range, `YYYY-MM-DD`. */
  start: string;
  /** The day after the last of the range. */
  end: string;
  /** The lessons in the range; null where they could not be read. */
  lessons: Lesson[] | null;
  /** The events in the range; null where they could not be read. */
  events: CalendarEvent[] | null;
  /** The week plan's notes in the range, none without a week plan; null where not read. */
  tasks: Task[] | null;
  /** The birthdays in the range, none without a week plan; null where not read. */
  birthdays: Birthday[] | null;
  /** What the child brings, by day; a day not told has nothing. */
  pack: Readonly<Record<Day, readonly PackItem[]>>;
  /** The changes for the child that can apply on a day of the range. */
  changes: readonly PackChange[];
  /** The family's things in their order, to choose from. */
  things: readonly PackThing[];
  /** The things typed in the child's changes, newest first, to choose from again. */
  used: readonly PackThing[];
}

/** Who made an event: a name and Aula's institution role, such as "teacher" or "other". */
export interface EventCreator {
  /** The full name. */
  name: string;
  /** Aula's institution role. */
  role: string;
}

/** The time a parents' meeting has booked for the child. */
export interface BookedTime {
  /** ISO 8601 date and time with offset. */
  start: string;
  /** ISO 8601 date and time with offset. */
  end: string;
  /** Where the meeting is. */
  location: string | null;
}

/** An event as `aula_connect/event/get` gives it: what the week gives, and the rest Aula has. */
export interface EventDetails {
  /** The event's title. */
  title: string;
  /** Aula's type of the event. */
  type: CalendarEventType;
  /** Whether the event lasts whole days. */
  all_day: boolean;
  /** The first day of an all-day event, `YYYY-MM-DD`, else an ISO 8601 date and time. */
  start: string;
  /** The day after the last of an all-day event, else the ISO 8601 date and time it ends. */
  end: string;
  /** May hold HTML; shown as plain text. Empty when there is none. */
  description: string;
  /** Where the event is. */
  location: string | null;
  /** The institution the event is at; empty when Aula names none. */
  institution_name: string;
  /** Who made the event. */
  creator: EventCreator | null;
  /** The full names of those who arrange it with the creator. */
  co_organizers: string[];
  /** The groups invited, by name. */
  invited_groups: string[];
  /** How many are invited. */
  invited_count: number;
  /** How many of them have answered. */
  answered_count: number;
  /** Whether Aula asks for an answer. */
  response_required: boolean;
  /** When the answer is due, ISO 8601. */
  deadline: string | null;
  /** Whether its deadline has passed. */
  deadline_passed: boolean;
  /** Whether Aula says its deadline has passed while the guardian is still asked. */
  overdue: boolean;
  /** Whether the guardian's answer is `accepted` or `declined`. */
  answered: boolean;
  /** Whether the guardian may answer it now and has not. */
  awaits_answer: boolean;
  /** The guardian's own answer; null where the guardian is not invited. */
  answer: EventAnswerRead | null;
  /** When the guardian answered, ISO 8601. */
  answered_at: string | null;
  /** The time booked for the child in a parents' meeting. */
  booked: BookedTime | null;
  /** How many files are attached; the files are seen in Aula. */
  attachment_count: number;
  /** Whether the event is private. */
  private: boolean;
  /** Whether the event is deleted in Aula. */
  deleted: boolean;
  /** Whether the guardian may answer it: invited to an event that is no meeting, before its deadline. */
  can_answer: boolean;
  /** The answers the guardian may give, in Aula's order. */
  answer_options: EventAnswer[];
  /** How many may come, where Aula asks for the number; null where it does not. */
  participants: EventParticipants | null;
  /** The occurrence of a repeating event; null for an event that does not repeat. */
  series: EventSeries | null;
  /** The meeting's times, where the event is a meeting with times to book; null otherwise. */
  meeting: Meeting | null;
}

/** A guardian's answer to an invitation, as the card sends it. */
export type EventAnswer = "accepted" | "declined";

/** A guardian's answer to an invitation as Aula has it; `unknown` for one the cards do not know. */
export type EventAnswerRead =
  "waiting" | "accepted" | "declined" | "tentative" | "blocked" | "unknown";

/** The answers a guardian may give to an invitation. */
export const EVENT_ANSWERS: readonly EventAnswer[] = ["accepted", "declined"];

/** How many may come to an event that asks for the number, and how many the guardian said. */
export interface EventParticipants {
  /** How many may come at most; null without a limit. */
  max: number | null;
  /** How many have said they come; null where Aula does not tell. */
  taken: number | null;
  /** The most adults and children together the guardian's answer may say come; null without a limit. */
  max_answer: number | null;
  /** The adults the guardian said come; null before an answer. */
  adult_count: number | null;
  /** The children the guardian said come; null before an answer. */
  child_count: number | null;
}

/** The occurrence of a repeating event an answer is for. */
export interface EventSeries {
  /** The occurrence's day; null where Aula names none. */
  occurrence: Day | null;
  /** Whether the guardian may answer for the whole series rather than this occurrence alone. */
  can_answer_series: boolean;
}

/** A time of a meeting, as it concerns the child asked for. */
export interface MeetingTime {
  /** Aula's id of the slot the time is in. */
  slot_id: number;
  /** The time's place in its slot. */
  index: number;
  /** When it begins, ISO 8601 with offset. */
  start: string;
  /** When it ends, ISO 8601 with offset. */
  end: string;
  /** Where it is, where it has a place of its own. */
  location: string | null;
  /** How many more may book it. */
  free: number;
  /** Whether the staff blocked it. */
  blocked: boolean;
  /** Whether it is booked for the child asked for. */
  own: boolean;
  /** Whether the guardian may book it for the child asked for now. */
  bookable: boolean;
}

/** A meeting's times to book, as they concern the child asked for. */
export interface Meeting {
  /** Whether the guardian may book, move or decline a time for the child. */
  can_book: boolean;
  /** How many may book each time. */
  per_time: number;
  /** The times, in order. */
  times: MeetingTime[];
}

/** A guardian's answer to an invitation, as the card sends it. */
export interface EventAnswerRequest {
  /** The answer. */
  readonly answer: EventAnswer;
  /** The occurrence answered for alone; null for the whole series or an event that does not repeat. */
  readonly occurrence: Day | null;
  /** The adults who come, where Aula asks; null otherwise. */
  readonly adult_count: number | null;
  /** The children who come, where Aula asks; null otherwise. */
  readonly child_count: number | null;
}

/** A child of an entry Aula lists among an event's invited, and the time booked for it. */
export interface InvitedChild {
  /** Aula's id of the child. */
  child_id: number;
  /** The time booked for the child in a parents' meeting; null without one. */
  booked: BookedTime | null;
  /** Whether the guardian may still book a time for the child and none is booked. */
  needs_booking: boolean;
}

/** An event as `aula_connect/event/get` tells it of its id alone. */
export interface EventById {
  /** The event, as the week would give it. */
  event: CalendarEvent;
  /** What Aula tells of it, as it concerns the guardian. */
  details: EventDetails;
  /** The entry's children Aula lists among the invited; none where it lists none. */
  invited: readonly InvitedChild[];
}

/**
 * How a child is reported sick: Aula's own presence module, IST Tabulex, not at all, or a route
 * the cards do not know.
 */
export type SickRoute = "aula" | "tabulex" | "none" | "unknown";

/** Why a child cannot be reported sick now; `unknown` for a reason the cards do not know. */
export type SickReportBlock =
  | "no_route"
  | "no_custody"
  | "already_reported"
  | "child_not_found"
  | "other_institution"
  | "unknown";

/** Whether a child can be reported sick, or the report taken back, now, as Aula Connect tells it. */
export interface SickReport {
  /** Whether the child is reported sick today. */
  readonly reported: boolean;
  /** Whether the child can be reported sick now. */
  readonly can_report: boolean;
  /** Why it cannot; null where it can. */
  readonly cannot_report: SickReportBlock | null;
  /** Whether the report can be taken back now. */
  readonly can_undo: boolean;
}

/** What `aula_connect/sick/check` finds of reporting a child sick now, sending nothing. */
export interface SickCheck {
  /** The route a report would take. */
  readonly route: SickRoute;
  /** Whether the child can be reported sick now. */
  readonly sick_report: SickReport;
}

/** What a date is for a child, as Aula Connect tells it; `unknown` for one the cards do not know. */
export type DayKind =
  | "vacation"
  | "school"
  | "closed"
  | "open"
  | "weekend"
  | "holiday"
  | "no_school"
  | "weekday"
  | "unknown";

/** A child's presence on a date, as Aula Connect tells it; `unknown` for one the cards do not know. */
export type PresenceState =
  | "upcoming"
  | "not_arrived"
  | "did_not_come"
  | "present"
  | "sleeping"
  | "field_trip"
  | "spare_time_activity"
  | "physical_placement"
  | "gone"
  | "sick"
  | "absent"
  | "vacation"
  | "off"
  | "not_registered"
  | "unknown";

/** Where a child's presence on a date is: to come, in care, gone, not coming, or none at all. */
export type PresencePhase = "expected" | "in_care" | "gone" | "not_coming" | "none" | "unknown";

/** Aula's kind of an institution's hours on a date; `specific` are hours changed for it. */
export type HoursKind = "general" | "specific" | "default" | "unknown";

/** What closes an institution: a named closed period, or a closed day of its hours. */
export type ClosureReason = "closed_period" | "closed_day" | "unknown";

/** What closes an institution on a date. */
export interface Closure {
  /** What closes it. */
  readonly reason: ClosureReason;
  /** The period's name, such as "Juleferie"; null for a closed day. */
  readonly name: string | null;
  /** The period's first day; null for a closed day. */
  readonly start: Day | null;
  /** The period's last day; null for a closed day. */
  readonly end: Day | null;
}

/** A child's institution on a date. */
export interface InstitutionDay {
  /** False where it is closed; true where it has hours; null where Aula tells neither. */
  readonly open: boolean | null;
  /** Its hours; null where Aula lists none, and where it is closed. */
  readonly hours: {
    /** When it opens, "HH:MM". */
    readonly open: string | null;
    /** When it closes, "HH:MM". */
    readonly close: string | null;
    /** Aula's kind of the hours. */
    readonly kind: HoursKind;
  } | null;
  /** What closes it; null where nothing does. */
  readonly closure: Closure | null;
}

/** A child's presence on a date, as Aula Connect tells it. */
export interface DayPresence {
  /** The state; null where nothing was read on the date. */
  readonly state: PresenceState | null;
  /** Where the state is in the day; null with no state. */
  readonly phase: PresencePhase | null;
  /** The first date of the sickness, absence or vacation the date is in. */
  readonly since: Day | null;
  /** When the child came on the date, "HH:MM". */
  readonly check_in: string | null;
  /** When the child went on the date, "HH:MM". */
  readonly check_out: string | null;
  /** Where the child is cared for, on the institution's today alone. */
  readonly location: {
    readonly name: string;
    readonly description: string | null;
    readonly icon: string | null;
  } | null;
  /** Aula's comment of the day, on the institution's today alone. */
  readonly comment: string | null;
}

/** The lessons of a child's date. */
export interface DaySchool {
  /** How many are held. */
  readonly lessons: number;
  /** How many are cancelled. */
  readonly cancelled: number;
  /** How many have a status Aula Connect does not know. */
  readonly unknown: number;
  /** When the first held lesson begins, ISO 8601. */
  readonly start: string | null;
  /** When the last held lesson ends, ISO 8601. */
  readonly end: string | null;
}

/**
 * A run of days off: the longest stretch of consecutive dates the child does not attend, each date
 * of it carrying the same run.
 */
export interface DaysOff {
  /** The run's first date; null where the date before it is not known to be attended. */
  readonly start: Day | null;
  /** The first date after the run, which the child attends; null where it is not known. */
  readonly end: Day | null;
  /** Whether the run holds no date from Monday to Friday; null where it is not known. */
  readonly weekend: boolean | null;
  /** The name of the closure or holiday covering most of its dates; null where none names it. */
  readonly name: string | null;
}

/** One date of a child, every fact of it as `aula_connect/day/subscribe` sends it. */
export interface ChildDay {
  /** The date. */
  readonly date: Day;
  /** What the date is for the child; null where Aula Connect has not read what it needs. */
  readonly kind: DayKind | null;
  /** Whether the child goes to school or its institution on the date; null where not known. */
  readonly attends: boolean | null;
  /**
   * Whether the child's school holds lessons on the date, whether or not the child attends; null
   * where not known.
   */
  readonly school_day: boolean | null;
  /** The child's institution on the date. */
  readonly institution: InstitutionDay;
  /** A holiday of the calendar covering the date. */
  readonly holiday: { readonly event_id: number; readonly title: string } | null;
  /** The child's vacation covering the date. */
  readonly vacation: Vacation | null;
  /** The child's lessons; null where the calendar was not read for the date. */
  readonly school: DaySchool | null;
  /** The date's plan; null where there is none to have. */
  readonly planned: Plan | null;
  /** The child's presence on the date. */
  readonly presence: DayPresence;
  /** Whether a message about the child was written through Aula Connect on the date. */
  readonly wrote: boolean;
  /** The run of days off the date is in; null where the child attends it or that is not known. */
  readonly days_off: DaysOff | null;
}

/** An event of `aula_connect/day/subscribe`: a child's dates in a range. */
export interface DaysData {
  /** The first date. */
  readonly start: Day;
  /** The date after the last. */
  readonly end: Day;
  /** Every date of the range, in order. */
  readonly days: readonly ChildDay[];
}

/** A message thread a family can write about a child in. */
export interface Thread {
  /** Aula's id of the thread. */
  thread_id: number;
  /** Its subject. */
  subject: string;
  /** When something last happened in it, ISO 8601. */
  last_activity: string;
  /** Its recipients other than the family's guardians, by name: the staff, mostly. */
  employees: string[];
  /** Whether a reply can be written in it: it is not deleted. */
  can_reply: boolean;
}

/** The threads of `aula_connect/child/thread/list`: the newest first, and the one remembered. */
export interface ThreadList {
  /** The threads. */
  threads: Thread[];
  /** The thread last written in for the child; null for none. */
  remembered: number | null;
  /** Whether the remembered thread should be chosen again: from before the school year, left,
   * or closed to replies. */
  remembered_stale: boolean;
}

/** Where a vacation comes from; `unknown` for a source the cards do not know. */
export type VacationSource = "registered" | "request" | "unknown";

/**
 * A vacation of a child: the family's registration, or a run of a vacation request's days answered
 * not coming.
 */
export interface Vacation {
  /** Where it comes from: the family's registration, or a request answered not coming. */
  readonly source: VacationSource;
  /** Aula's id of a registration; null for a request. */
  readonly vacation_id: number | null;
  /** Aula's id of the request's answer; null for a registration. */
  readonly vacation_request_id: number | null;
  /** Its first day. */
  readonly start: Day;
  /** Its last day. */
  readonly end: Day;
  /** The request's title; null for a registration. */
  readonly title: string | null;
  /** What the family wrote with it; empty for nothing. */
  readonly comment: string;
  /** Whether it can be deleted. */
  readonly editable: boolean;
}

/** A day of a vacation request, and the answer given for it. */
export interface VacationDay {
  /** The day. */
  date: Day;
  /** Whether the child comes; null while it is not answered. */
  is_coming: boolean | null;
  /** When the child comes, "HH:MM", where times are asked for. */
  entry: string | null;
  /** When the child goes, "HH:MM", where times are asked for. */
  exit: string | null;
  /** Why the day cannot be answered; null where it can. */
  locked: RequestDayLock | null;
}

/** Why one day of a vacation request cannot be answered. */
export type RequestDayLock = "today_or_past" | "closed" | "deadline" | "unknown";

/** The earliest and latest times of a day an answer is held to, "HH:MM", both included. */
export interface Bounds {
  /** The earliest. */
  readonly earliest: string;
  /** The latest. */
  readonly latest: string;
}

/** A vacation request from the institution: which days of a holiday the child comes. */
export interface VacationRequest {
  /** Aula's id of the answer it awaits. */
  id: string | number;
  /** The holiday's title. */
  title: string;
  /** Its first day. */
  start: Day;
  /** Its last day. */
  end: Day;
  /** The last day to answer; null for none. */
  deadline: Day | null;
  /** Whether it is not answered yet. */
  missing_answer: boolean;
  /** Whether its deadline has passed, as Aula Connect tells it. */
  deadline_passed: boolean;
  /** Whether the guardian may answer it now, as Aula Connect tells it. */
  can_answer: boolean;
  /** The institution's note to the family. */
  note: string;
  /** Whether the times a child comes and goes are asked for. */
  times_required: boolean;
  /** The days asked about: Monday to Friday. */
  days: VacationDay[];
}

/** What an attachment of a post or a message is. */
export const ATTACHMENT_KINDS = ["file", "media", "link", "document", "unknown"] as const;

/** What an attachment can be shown as; `file` can only be saved. */
export const ATTACHMENT_FORMATS = ["picture", "video", "sound", "pdf", "file", "unknown"] as const;

/** What is attached to a post or a message. */
export interface Attachment {
  /** Its name. */
  name: string;
  /** What it is; a post tells only whether it is a picture or a video, `media`, or a `file`. */
  kind: (typeof ATTACHMENT_KINDS)[number];
  /** What it can be shown as. */
  format: (typeof ATTACHMENT_FORMATS)[number];
  /** Its file, at Home Assistant's address; null where Aula does not keep it, or not here. */
  file: string | null;
  /** A small picture of a picture or a video, at Home Assistant's address. */
  preview: string | null;
  /** Where it opens on the web, for one without a file here; null where it does not. */
  url: string | null;
}

/** A post in Aula's news feed. */
export interface Post {
  /** Aula's id of it. */
  id: number;
  /** Its title. */
  title: string;
  /** Its text, as Aula's HTML; shown as plain text. */
  html: string;
  /** When it was written, an ISO date-time with offset. */
  time: string;
  /** Whether Aula counts it unread to the guardian. */
  unread: boolean;
  /** Whether it is marked important. */
  important: boolean;
  /** The first day it is important, where it says. */
  important_from: Day | null;
  /** The last day it is important, where it says. */
  important_to: Day | null;
  /** Who wrote it. */
  author: string | null;
  /** The author's picture, at Home Assistant's address; null where Aula has none. */
  author_picture: string | null;
  /** The institution its author is at. */
  institution: string | null;
  /** The groups it is shared with, by name. */
  groups: string[];
  /** How many comments it has. */
  comments: number;
  /** What is attached to it. */
  attachments: Attachment[];
  /** The children it is for, by Aula's id, as Aula Connect names them. */
  children: number[];
}

/** A thread of Aula's messages, as the list of threads shows it. */
export interface MessageThread {
  /** Aula's id of it. */
  id: number;
  /** Its subject. */
  subject: string;
  /** When its newest message was sent, an ISO date-time with offset. */
  time: string;
  /** Its newest message's text, as Aula's HTML; null for a thread marked sensitive. */
  text: string | null;
  /** Whether the guardian has read it. */
  read: boolean;
  /** Whether it is marked sensitive, to be read in Aula alone. */
  sensitive: boolean;
  /** The children it is about, by Aula's id. */
  children: number[];
  /** Who started it, where it was an employee. */
  from: string | null;
}

/** Who wrote a message: an employee and the guardian by name, anyone else only by their role. */
export interface MessageSender {
  /** Their name; null where it is not the family's to read. */
  name: string | null;
  /** Their role in Aula: "employee", "guardian" or "child"; empty where Aula does not say. */
  role: string;
  /** Whether the guardian wrote it. */
  own: boolean;
  /** Their picture, at Home Assistant's address; null where Aula has none. */
  picture: string | null;
}

/**
 * What a message of a thread is: one written, edited or an automatic reply, one deleted, or a note
 * that people were added or removed; one not known is `unknown`.
 */
export const MESSAGE_KINDS = [
  "message",
  "message_edited",
  "message_deleted",
  "auto_reply",
  "recipients_added",
  "recipients_removed",
  "unknown",
] as const;

/** A message of a thread. */
export interface ThreadMessage {
  /** Aula's id of it. */
  id: string;
  /** What it is. */
  kind: (typeof MESSAGE_KINDS)[number];
  /** When it was sent, an ISO date-time with offset. */
  time: string;
  /** Its text, as Aula's HTML; shown as plain text. */
  html: string;
  /** Who wrote it. */
  from: MessageSender;
  /** What is attached to it. */
  attachments: Attachment[];
  /** Whether it came after the newest message the guardian read the thread to. */
  unread: boolean;
}

/** Threads in Aula's order, the one with the newest message first, and whether more follow them. */
export interface ThreadsPage {
  /** The threads. */
  threads: MessageThread[];
  /** Whether Aula has threads further back than these; undefined where it could not be read. */
  more: boolean | undefined;
}

/** A thread as `aula_connect/thread/get` tells it, and its newest messages, the newest first. */
export interface ThreadPage {
  /** The thread: its id, subject, whether it is read, and the children it is about. */
  thread: Pick<MessageThread, "id" | "subject" | "read" | "children">;
  /** Its newest messages. */
  messages: ThreadMessage[];
}

/** An album of Aula's gallery. */
export interface Album {
  /** Aula's id of it. */
  id: number;
  /** Its title. */
  title: string;
  /** What it is about; may be empty. */
  description: string;
  /** When it was made, an ISO date-time with offset; null where Aula does not say. */
  time: string | null;
  /** Who made it, by name. */
  creator: string | null;
  /** The picture of who made it, at Home Assistant's address; null where Aula has none. */
  creator_picture: string | null;
  /** Small pictures of it, at Home Assistant's addresses, which the browser keeps a week. */
  thumbnails: string[];
  /** How many of its pictures Aula counts unseen by the guardian. */
  unread: number;
}

/** A picture or a video in an album. */
export interface Media {
  /** Aula's id of it. */
  id: number;
  /** Whether it is a video. */
  video: boolean;
  /** Its title, where it has one. */
  title: string | null;
  /** What it shows, where Aula says. */
  description: string | null;
  /** When it was put in the album, an ISO date-time with offset. */
  time: string | null;
  /** A picture of it at the size of a tile; for a video, a still. At Home Assistant's address. */
  thumbnail: string | null;
  /** A picture of it at the size of a screen; for a video, a still. At Home Assistant's address. */
  large: string | null;
  /** Its file: the picture in full, or the video, at Home Assistant's address. */
  file: string | null;
  /** Who put it in the album; null where Aula does not say. */
  by: string | null;
  /** The names of every child tagged in it. */
  tagged: string[];
  /** The children tagged in it, by Aula's id. */
  children: number[];
  /** Whether Aula counts it unseen by the guardian. */
  unread: boolean;
}

/** An album, and a page of its pictures and videos, the newest first. */
export interface AlbumPage {
  /** The album; null where Aula no longer has it. */
  album: Album | null;
  /** How many pictures and videos it has in all. */
  total: number;
  /** Whether pages follow this one. */
  more: boolean;
  /** The page's pictures and videos. */
  media: Media[];
}

/** A period an institution is closed, such as a holiday, by the name it gives it. */
export interface ClosedDays {
  /** Its name, such as "Juleferie"; may be empty. */
  name: string;
  /** Its first day. */
  start: Day;
  /** Its last day, included. */
  end: Day;
}

/** An institution on one day. */
export interface OpeningDay {
  /** The day. */
  readonly date: Day;
  /** The institution that day. */
  readonly institution: InstitutionDay;
}

/** A child's institution's closed days and hours, from `aula_connect/opening_hours/get`. */
export interface OpeningHours {
  /** The periods it is closed. */
  closed_days: ClosedDays[];
  /** Its hours, day by day, for the days asked. */
  days: OpeningDay[];
}

/** A group the children are in, such as a class, for its contact list. */
export interface ContactGroup {
  /** Aula's id of it. */
  id: number;
  /** Its name. */
  name: string;
  /** Whether Aula's portal shows it first, as a child's own class. */
  default: boolean;
  /** The children in it, by Aula's id. */
  children: number[];
}

/** A guardian of a child of a contact list, with what they let Aula show of how to reach them. */
export interface ContactGuardian {
  /** Aula's id of them. */
  id: number;
  /** Their name. */
  name: string;
  /** Their first name. */
  first_name: string;
  /** What they are to the child, in Aula's words, such as "Mor"; empty where not told. */
  relation: string;
  /** Their address on one line; null where not shown. */
  address: string | null;
  /** Their home phone number; null where not shown. */
  home_phone: string | null;
  /** Their mobile phone number; null where not shown. */
  mobile_phone: string | null;
  /** Their work phone number; null where not shown. */
  work_phone: string | null;
  /** Their email; null where not shown. */
  email: string | null;
  /** Their picture, at Home Assistant's address; null where Aula has none. */
  picture: string | null;
}

/** A child of a group's contact list, with its guardians. */
export interface ContactChild {
  /** Aula's id of the child. */
  id: number;
  /** Whether it is one of the household's own children. */
  own: boolean;
  /** The child's name. */
  name: string;
  /** The child's first name. */
  first_name: string;
  /** The child's picture, at Home Assistant's address; null where Aula has none. */
  picture: string | null;
  /** The child's guardians, as Aula lists them. */
  guardians: ContactGuardian[];
}

/** The kinds of what Aula's notifications leave unread, by Aula's areas. */
export const UNREAD_KINDS = [
  "calendar",
  "schedule",
  "presence",
  "messages",
  "posts",
  "pictures",
  "documents",
  "administration",
  "file_scanning",
] as const;

/** A kind of what is unread: an area of Aula, its Gallery and Album as one, `pictures`. */
export type UnreadKind = (typeof UNREAD_KINDS)[number];

/**
 * A thing Aula's notifications leave unread, with Aula's ids of what it is about; null, or empty,
 * where they tell none.
 */
export interface UnreadItem {
  /** An opaque key: what its notifications share. */
  key: string;
  /** Aula's type of it, in snake case; null for a thread unread by its own read mark. */
  event_type: string | null;
  /** The child it is about. */
  child_id: number | null;
  /** The event it is about. */
  event_id: number | null;
  /** The vacation request it is about. */
  vacation_request_id: number | null;
  /** The post it is about. */
  post_id: number | null;
  /** The thread it is about. */
  thread_id: number | null;
  /** The album it is about. */
  album_id: number | null;
  /** The pictures and videos it is about. */
  media_ids: number[];
  /** The common file it is about. */
  common_file_id: number | null;
  /** The document it is about. */
  document_id: number | null;
}

/** What is unread to an entry's guardian, by kind. */
export type Unread = Readonly<Record<UnreadKind, readonly UnreadItem[]>> & {
  /** How many of each kind are unread, as Aula Connect counts them. */
  readonly counts: Readonly<Record<UnreadKind, number>>;
};

/** A vacation request as the overview of what is unread tells it. */
export interface NotificationRequest {
  /** Aula's id of the answer it awaits. */
  id: number;
  /** The child it is for. */
  child_id: number | null;
  /** The holiday's title. */
  title: string;
  /** Its first day. */
  start: Day;
  /** Its last day. */
  end: Day;
  /** The last day to answer; null for none. */
  deadline: Day | null;
  /** Whether it is not answered yet. */
  missing_answer: boolean;
}

/** An item of the overview of what is unread, as far as the user may see it. */
export interface NotificationItem extends UnreadItem {
  /** When Aula last notified of it, ISO 8601; null where it does not say. */
  time: string | null;
  /** The post's, the event's, the vacation request's or the album's title; null for none told. */
  title: string | null;
  /** The event it names, as Aula tells it of its id alone; null for none, or none read. */
  event: EventById | null;
  /** The local day of the start of the event's time it names, where the event repeats; else null. */
  occurrence: Day | null;
  /** How many of an album's pictures are unseen. */
  unseen: number;
  /** The vacation request it is about; null for none, or none read. */
  request: NotificationRequest | null;
  /** The thread unread by its own read mark; null for none, or one the user may not read. */
  thread: MessageThread | null;
}

/** What of a kind the overview of what is unread lists. */
export interface NotificationItems {
  /** Of the messages, how many of their notifications are unread, which clearing them clears. */
  notifications: number;
  /** The kind's unread items, one by one, in Aula's order. */
  items: NotificationItem[];
}

/** What clearing notifications did. */
export interface Cleared {
  /** How many unread items went. */
  cleared: number;
  /** Where the messages were cleared, how many threads stay unread by their own read mark. */
  threads_unread: number | null;
}

/** How a child goes home, in Aula's order: collected, deciding itself, sent home, or with another child. */
export const PLAN_TYPES = ["picked_up_by", "self_decider", "send_home", "go_home_with"] as const;

/** How a child goes home: collected by someone, deciding for itself, sent home, or going home with another child, as Aula offers them. */
export type PlanType = (typeof PLAN_TYPES)[number];

/** How a plan repeats: never, every week, or every other week. */
export const PLAN_REPEATS = ["never", "weekly", "every_2_weeks"] as const;

/** How a plan repeats. */
export type PlanRepeat = (typeof PLAN_REPEATS)[number];

/**
 * Why a day cannot be planned: it has passed, is a weekend, a vacation, closed, too far ahead, its
 * plan has a way home the cards cannot save, or the guardian has no custody.
 */
export const PLAN_LOCKS = [
  "past",
  "weekend",
  "vacation",
  "closed",
  "too_far",
  "unsupported",
  "no_custody",
] as const;

/** Why a day cannot be planned, as Aula Connect refuses a save for it. */
export type KnownPlanLock = (typeof PLAN_LOCKS)[number];

/** Why a day cannot be planned; `unknown` for a reason the cards do not know. */
export type PlanLock = KnownPlanLock | "unknown";

/** Whom a way home names: a guardian, a name saved to fetch the child, or a child. */
export type PersonKind = "guardian" | "pickup_name" | "child" | "unknown";

/** Whom a way home names, as Aula Connect reads Aula's text of it. */
export interface Person {
  /** Aula's text as it is, "Lise Testesen (Mor)". */
  readonly text: string;
  /** The name in the text; null where it has none. */
  readonly name: string | null;
  /** What a guardian or a name saved is to the child, "Mor"; null for none. */
  readonly relation: string | null;
  /** A child's group, "3.A"; null for none. */
  readonly group: string | null;
  /** Whom it names; null where it matches no one Aula Connect knows of. */
  readonly kind: PersonKind | null;
  /** Aula's id of a name saved to fetch the child; null for any other. */
  readonly pickup_id: number | null;
  /** The name's identity; null where it has none. */
  readonly key: string | null;
}

/** A spare-time activity a child is sent to, "HH:MM" to "HH:MM". */
export interface SpareTime {
  /** When it begins. */
  readonly start: string;
  /** When it ends. */
  readonly end: string;
  /** What the family wrote of it; null for nothing. */
  readonly comment: string | null;
}

/** A day's plan of when a child comes and goes, as Aula keeps it; times are "HH:MM". */
export interface Plan {
  /** Aula's id of it; null for none. */
  readonly id: number | null;
  /** How the child goes home; `unknown` for a way the cards do not know; null where none is chosen. */
  readonly exit_type: PlanType | "unknown" | null;
  /** When the child comes. */
  readonly entry: string | null;
  /** When the child goes. */
  readonly exit: string | null;
  /** Who collects the child, or the child it goes home with. */
  readonly exit_with: Person | null;
  /** When a child that decides itself may go, from. */
  readonly self_decider_start: string | null;
  /** When a child that decides itself may go, until. */
  readonly self_decider_end: string | null;
  /** What the family wrote. */
  readonly comment: string | null;
  /** The spare-time activity the child is sent to. */
  readonly spare_time: SpareTime | null;
  /** How it repeats; `unknown` for a repeat the cards do not know. */
  readonly repeat: PlanRepeat | "unknown";
  /** Whether it is one of a series, as Aula Connect tells it. */
  readonly in_series: boolean;
  /** The first day of its series; null for none. */
  readonly repeat_from: Day | null;
  /** The last day of its series; null for none, or no end. */
  readonly repeat_to: Day | null;
  /** Which weeks a series every other week is in, as Aula labels it; null for any other. */
  readonly parity: WeekParity | "unknown" | null;
  /** When the child leaves: its exit, or the end of a self-decider's interval. */
  readonly leaves_by: string | null;
  /** Whether a time is outside the institution's hours. */
  readonly outside_opening_hours: boolean;
}

/** Aula's label of a series every other week: its even weeks or its odd ones. */
export type WeekParity = "even" | "odd";

/** A day of `aula_connect/plan/subscribe`: its plan, and why it cannot be planned. */
export interface PlanDay {
  /** The day. */
  readonly date: Day;
  /** Its plan; null for none. */
  readonly plan: Plan | null;
  /** Why it cannot be planned; null where it can. */
  readonly locked: PlanLock | null;
  /** The institution's hours of the day, both included, its times are held to; null for none. */
  readonly bounds: Bounds | null;
  /** The ids of the listed changes of the child's times that cover it. */
  readonly listed: readonly string[];
}

/** Which of a plan's times the institution lets the family set. */
export interface PlanFields {
  /** When the child comes. */
  readonly entry: boolean;
  /** When the child goes, and how. */
  readonly exit: boolean;
  /** The spare-time activity. */
  readonly spare_time: boolean;
}

/** A guardian of the child, who may always collect it. */
export interface PickupParent {
  /** Their name. */
  readonly name: string;
  /** What they are to the child, in Aula's words, such as "Mor". */
  readonly relation: string;
  /** Their name's identity, as Aula Connect keys it. */
  readonly key: string;
  /** How Aula names them to collect the child, as a plan holds them and plan/save takes them. */
  readonly text: string;
}

/** Someone else the family has named to collect the child. */
export interface PickupOther {
  /** Aula's id of the name. */
  readonly id: number;
  /** The name. */
  readonly name: string;
  /** The name's identity, as Aula Connect keys it. */
  readonly key: string;
}

/** Who may collect a child: its guardians, and the others the family named. */
export interface Pickup {
  /** The guardians. */
  readonly parents: readonly PickupParent[];
  /** The others. */
  readonly others: readonly PickupOther[];
}

/** An event of `aula_connect/plan/subscribe`: a child's coming and going in a range. */
export interface PlansData {
  /** The first day of the range. */
  readonly start: Day;
  /** The day after the last. */
  readonly end: Day;
  /** The days of the range, the weekends `locked` as such. */
  readonly days: readonly PlanDay[];
  /** How the child may go home, in Aula's order. */
  readonly types: readonly PlanType[];
  /** Which times the family may set. */
  readonly fields: PlanFields;
  /** Whether the guardian has custody of the child, which planning needs. */
  readonly custody: boolean;
  /** Who may collect the child. */
  readonly pickup: Pickup;
  /** The times and names the child's days were planned with most, the most used first. */
  readonly often: PlanOften;
}

/** A time or a name a child's days were planned with, how often and when last. */
export interface PlanUsed {
  /** The time, "HH:MM", or the name. */
  readonly value: string;
  /** How many days it was planned with. */
  readonly count: number;
  /** The last day it was planned with; empty where Aula Connect does not tell. */
  readonly last_used: Day;
}

/** What a child's days were planned with most, as Aula Connect remembers them. */
export interface PlanOften {
  /** The times it came, the most used first. */
  readonly entry: readonly PlanUsed[];
  /** The times it went, the most used first. */
  readonly exit: readonly PlanUsed[];
  /** The names who collected it, the most used first. */
  readonly picked_up_by: readonly PlanUsed[];
}

/** A plan as the cards save it for a day. */
export interface PlanRequest {
  /** The day, the first of a series. */
  readonly date: Day;
  /** How the child goes home; not `type`, which names the websocket command. */
  readonly exit_type: PlanType | null;
  /** When the child comes. */
  readonly entry: string | null;
  /** When the child goes. */
  readonly exit: string | null;
  /** Who collects the child, or the child it goes home with. */
  readonly exit_with: string | null;
  /** When a child that decides itself may go, from. */
  readonly self_decider_start: string | null;
  /** When a child that decides itself may go, until. */
  readonly self_decider_end: string | null;
  /** What the family writes. */
  readonly comment: string | null;
  /** The spare-time activity the child is sent to, its times as written. */
  readonly spare_time: {
    readonly start: string | null;
    readonly end: string | null;
    readonly comment: string | null;
  } | null;
  /** How it repeats. */
  readonly repeat: PlanRepeat;
  /** The last day it repeats; null for no end. */
  readonly repeat_to: Day | null;
  /** For a day of a series, whether the day alone is saved or the series from it; else null. */
  readonly scope: "day" | "series" | null;
}

/** The days a repeat would overwrite plans already saved: from `start`, to `end` or with no end. */
export interface PlanOverlap {
  /** The first day. */
  readonly start: Day;
  /** The last day; null for no end. */
  readonly end: Day | null;
}

/** A child another may go home with, as Aula lists it. */
export interface GoHomeWith {
  /** Its name. */
  readonly name: string;
  /** Its main group, such as its class; null where Aula names none. */
  readonly group: string | null;
}

/**
 * The change groups of each command that changes Aula, by the command without `aula_connect/`, as
 * Aula Connect tells them: two changes clash where their groups meet.
 */
export type ChangeGroups = Readonly<Record<string, readonly string[]>>;

/**
 * Where a change Aula Connect lists stands: out, sent without telling whether it was done, read
 * back now, or settled - found done or not done, for the minute it stays listed after.
 */
export type ListedStatus = "sending" | "unknown" | "checking" | "done" | "not_done";

/** What a listed change is about, for placing it: its days, and what else it concerns. */
export interface ListedAbout {
  /** Its first day; null where it has no days. */
  readonly from: Day | null;
  /** Its last day; null where it has no days, or no end. */
  readonly to: Day | null;
  /** The event it answers or books a time in. */
  readonly event_id?: number | null;
  /** The day of the time of the event it answers, where it answers one time of it. */
  readonly occurrence?: Day | null;
  /** The thread it replies in or marks. */
  readonly thread_id?: number | null;
  /** The post it marks seen. */
  readonly post_id?: number | null;
  /** The album it marks seen or opened. */
  readonly album_id?: number | null;
  /** The vacation request it answers. */
  readonly request_id?: number | null;
  /** The kind of notifications it clears; null for every kind. */
  readonly kind?: string | null;
  /** How a change of a child's plans repeats from its first day; null where not told. */
  readonly repeat?: PlanRepeat | null;
  /**
   * Of a change of a child's times, the dates it covers that Aula Connect tells, a series on each
   * date it repeats on; none for any other change.
   */
  readonly days?: readonly Day[];
}

/** What a read back found of a child's part of a listed change. */
export type FoundPart = "done" | "not_done";

/**
 * A change sent to Aula that Aula Connect lists until it is settled, whoever sent it and from
 * where, as it is told to the user: Aula Connect decides who is told it and what of it.
 */
export interface ListedChange {
  /** Aula Connect's id of it. */
  readonly id: string;
  /** Its command, without `aula_connect/`. */
  readonly command: string;
  /** What it alters in Aula, as Aula Connect groups it: two changes clash where these meet. */
  readonly groups: readonly string[];
  /** The login it went through. */
  readonly entry_id: string;
  /** Where it stands. */
  readonly status: ListedStatus;
  /** When it was sent, ISO. */
  readonly sent: string;
  /** What it is about. */
  readonly about: ListedAbout;
  /** Equal for two listed changes that do the same in Aula; opaque. */
  readonly fingerprint: string;
  /** The children of it the user is told it for; none for a change of the login's own. */
  readonly children: readonly number[];
  /** What a read back found of each of those children, by the child's id as text. */
  readonly found: Readonly<Record<string, FoundPart>>;
  /** What Aula calls what it changes, such as a thread's subject; null where not told. */
  readonly title: string | null;
  /** Its comment; null where it has none, or the user is not told it. */
  readonly comment: string | null;
  /** Its text, such as a reply's; null where it has none, or the user is not told it. */
  readonly text: string | null;
  /** Which of `title`, `comment` and `text` the user is not told. */
  readonly untold: readonly string[];
}
