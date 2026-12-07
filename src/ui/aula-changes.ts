/**
 * Every change the cards send to Aula outside Komme/gå, as the ledger holds it: what it sends,
 * which is what it is; what it changes in Aula, which a different change clashes with while it may
 * have gone; how it is said; and the window it is shown in.
 *
 * What it changes is Aula's, whoever sends it: a child's sick day, a child's vacation days where
 * they overlap, a vacation request's answer for a child, a child's time in a meeting, a guardian's
 * answer to an invitation or one time of it, a reply's text in a thread, a thread's read mark, a
 * post or an album seen, and a part of a guardian's notifications.
 *
 * @packageDocumentation
 */

import {
  albumSeenMessage,
  clearMessage,
  eventAnswerMessage,
  meetingMessage,
  postSeenMessage,
  requestAnswerMessage,
  sickMessage,
  sickReplyMessage,
  threadMarkMessage,
  threadReplyMessage,
  vacationAddMessage,
  vacationDeleteMessage,
  type MeetingChange,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { addDays, formatDayMonth, formatDayRange } from "../core/dates.ts";
import type {
  Child,
  Day,
  EventAnswerRequest,
  ListedChange,
  MeetingTime,
  UnreadKind,
  VacationDay,
} from "../core/types.ts";
import { UNREAD_KINDS } from "../core/types.ts";
import { areaOf } from "../model/notifications.ts";
import { oneLine } from "../model/notes.ts";
import type { AulaChange, Clash, Opens } from "./ledger.ts";
import { sameKey } from "./same.ts";

/** The entry a change goes through: its id, and the name of its guardian. */
type Through = Pick<Child, "entry_id" | "guardian">;

/** An entry's child: what a change of one child goes through. */
type ChildThrough = Pick<Child, "entry_id" | "child_id" | "guardian">;

const ABSENCE: Opens = { page: "absence" };

/** Returns a text cut to one short line, as a change quotes it. */
export function quoted(text: string): string {
  const line = oneLine(text);
  return line.length > 40 ? `${line.slice(0, 39).trimEnd()}…` : line;
}

// Says a change, with the guardian it is sent as where there is one.
function sentAs(ctx: ViewContext, what: string, entry: Through): string {
  return entry.guardian === "" ? what : ctx.t("kgChangeAs", { what, guardian: entry.guardian });
}

function days(ctx: ViewContext, from: Day, to: Day): string {
  return formatDayRange(from, to, ctx.language, "long");
}

/** Says the day a change is for, as it reads after what it does: today, yesterday, or its date. */
export function onDay(ctx: ViewContext, day: Day): string {
  if (day === ctx.today) return ctx.t("kgToday");
  if (day === addDays(ctx.today, -1)) return ctx.t("onYesterday");
  return ctx.t("onDate", { day: formatDayMonth(day, ctx.language) });
}

/** Returns a child's sick report of `day`, or taking it back, the child named `name`. */
export function sickChange(
  action: "sick/report" | "sick/undo",
  entry: ChildThrough,
  day: Day,
  name: string,
): AulaChange {
  const message = sickMessage(action, entry);
  return {
    action,
    entryId: entry.entry_id,
    childId: entry.child_id,
    message,
    same: sameKey(message, day),
    on: day,
    clash: [{ key: `sick|${String(entry.child_id)}`, part: day }],
    words: (ctx) =>
      sentAs(
        ctx,
        ctx.t(action === "sick/report" ? "kgChangeSick" : "kgChangeUndo", {
          name,
          day: onDay(ctx, day),
        }),
        entry,
      ),
    opens:
      action === "sick/report"
        ? { page: "absence", address: { kind: "sygemeld", ids: [] } }
        : ABSENCE,
  };
}

// A reply's text in a thread, which two replies of the same text change alike; and the thread's
// read mark, which a reply moves, so that marking the thread read or not clashes with a reply.
function replyClash(entryId: string, threadId: string | number, text: string): Clash[] {
  return [
    { key: `reply|${entryId}|${String(threadId)}`, part: oneLine(text) },
    { key: `read|${entryId}|${String(threadId)}`, part: `reply:${oneLine(text)}` },
  ];
}

/** Returns a message about a child, the child named `name`, written in a thread. */
export function sickMessageChange(
  entry: ChildThrough,
  threadId: string | number,
  text: string,
  name: string,
): AulaChange {
  const message = sickReplyMessage(entry, threadId, text);
  return {
    action: "message/reply",
    entryId: entry.entry_id,
    childId: entry.child_id,
    message,
    same: sameKey(message),
    clash: replyClash(entry.entry_id, threadId, text),
    words: (ctx, shown = true) =>
      sentAs(
        ctx,
        shown
          ? ctx.t("kgChangeMessage", { name, text: quoted(text) })
          : ctx.t("kgChangeMessageUnquoted", { name }),
        entry,
      ),
    opens: { page: "absence", address: { kind: "sygemeld", ids: [] } },
  };
}

/** A vacation, as it is registered: its days, its comment and the names of its children. */
export interface VacationAsked {
  /** Its first day. */
  readonly start: Day;
  /** Its last day. */
  readonly end: Day;
  /** Its comment, as it is sent. */
  readonly comment: string;
  /** The children's names, joined. */
  readonly names: string;
}

/** Returns a vacation registered for the children `childIds` of an entry. */
export function vacationAddChange(
  entry: Through,
  childIds: readonly number[],
  vacation: VacationAsked,
): AulaChange {
  const { start, end, comment, names } = vacation;
  const message = vacationAddMessage(entry.entry_id, childIds, start, end, comment);
  return {
    action: "vacation/add",
    entryId: entry.entry_id,
    childId: 0,
    children: childIds,
    message,
    same: sameKey(message),
    clash: childIds.map((id) => ({ key: `vacation|${String(id)}`, from: start, to: end })),
    words: (ctx) =>
      sentAs(ctx, ctx.t("kgChangeVacation", { names, days: days(ctx, start, end) }), entry),
    opens: { page: "absence", address: { kind: "ferie", ids: [] } },
  };
}

/** Returns deleting the vacation `id` of the children `childIds`, from `start` to `end`. */
export function vacationDeleteChange(
  entry: Through,
  id: string | number,
  childIds: readonly number[],
  vacation: Omit<VacationAsked, "comment">,
): AulaChange {
  const { start, end, names } = vacation;
  const message = vacationDeleteMessage(entry.entry_id, id);
  return {
    action: "vacation/delete",
    entryId: entry.entry_id,
    childId: 0,
    children: childIds,
    message,
    same: sameKey(message),
    clash: childIds.map((child) => ({ key: `vacation|${String(child)}`, from: start, to: end })),
    words: (ctx) =>
      sentAs(ctx, ctx.t("kgChangeVacationDelete", { names, days: days(ctx, start, end) }), entry),
    opens: ABSENCE,
  };
}

/** Returns the answer of the vacation request `id`, titled `title`, for a child named `name`. */
export function requestAnswerChange(
  entry: ChildThrough,
  request: { readonly id: string | number; readonly title: string },
  answer: { readonly days: readonly VacationDay[]; readonly comment: string },
  name: string,
): AulaChange {
  const message = requestAnswerMessage(entry, request.id, answer.days, answer.comment);
  return {
    action: "vacation_request/answer",
    entryId: entry.entry_id,
    childId: entry.child_id,
    message,
    same: sameKey(message),
    clash: [{ key: `request|${String(request.id)}`, part: String(entry.child_id) }],
    words: (ctx) =>
      sentAs(ctx, ctx.t("kgChangeRequest", { title: quoted(request.title), name }), entry),
    opens: { page: "absence", address: { kind: "anmodning", ids: [String(request.id)] } },
  };
}

/** An event as a change names it: its id, its title and the time of it, where it repeats. */
export interface EventAsked {
  /** Aula's id of it. */
  readonly id: number;
  /** Its title. */
  readonly title: string;
  /** The day of the time asked, where it repeats. */
  readonly occurrence: Day | null;
}

function eventOpens(event: EventAsked): Opens {
  const ids = [String(event.id), ...(event.occurrence === null ? [] : [event.occurrence])];
  return { page: "week", address: { kind: "begivenhed", ids } };
}

/**
 * Returns the guardian's answer to an invitation: to the time asked, where it is answered alone,
 * else to the whole of it, which clashes with an answer to any time of it.
 */
export function eventAnswerChange(
  entry: Through,
  event: EventAsked,
  request: EventAnswerRequest,
): AulaChange {
  const message = eventAnswerMessage(entry.entry_id, event.id, request);
  return {
    action: "event/answer",
    entryId: entry.entry_id,
    childId: 0,
    message,
    same: sameKey(message),
    clash: [
      {
        key: `answer|${entry.entry_id}|${String(event.id)}`,
        ...(request.occurrence === null ? {} : { part: request.occurrence }),
      },
    ],
    words: (ctx) => sentAs(ctx, ctx.t("kgChangeAnswer", { title: quoted(event.title) }), entry),
    opens: eventOpens(event),
  };
}

const MEETING_WORDS = {
  book: "kgChangeBook",
  move: "kgChangeMove",
  decline: "kgChangeDecline",
} as const;

/** Returns a change of the child's time, the child named `name`, in a meeting. */
export function meetingChange(
  change: MeetingChange,
  entry: ChildThrough,
  event: EventAsked,
  time: Pick<MeetingTime, "slot_id" | "index">,
  name: string,
): AulaChange {
  const message = meetingMessage(change, entry, event.id, time);
  return {
    action: `meeting/${change}`,
    entryId: entry.entry_id,
    childId: entry.child_id,
    message,
    same: sameKey(message),
    clash: [{ key: `meeting|${String(event.id)}|${String(entry.child_id)}` }],
    words: (ctx) =>
      sentAs(ctx, ctx.t(MEETING_WORDS[change], { name, title: quoted(event.title) }), entry),
    opens: eventOpens(event),
  };
}

/** A thread as a change names it: its id, its subject and the page of threads it was read on. */
export interface ThreadAsked {
  /** Aula's id of it. */
  readonly id: number;
  /** Its subject. */
  readonly subject: string;
  /** The page further back it was read on, where it was. */
  readonly page?: number;
}

function threadOpens(thread: ThreadAsked): Opens {
  return { page: "messages", address: { kind: "traad", ids: [String(thread.id)] } };
}

/** Returns a reply of `text` to everyone in a thread. */
export function threadReplyChange(entry: Through, thread: ThreadAsked, text: string): AulaChange {
  const message = threadReplyMessage(entry.entry_id, thread.id, text, thread.page);
  return {
    action: "thread/reply",
    entryId: entry.entry_id,
    childId: 0,
    message,
    same: sameKey(message),
    clash: replyClash(entry.entry_id, thread.id, text),
    words: (ctx, shown = true) =>
      sentAs(
        ctx,
        shown
          ? ctx.t("kgChangeReply", { subject: quoted(thread.subject), text: quoted(text) })
          : ctx.t("changeReplyThread"),
        entry,
      ),
    opens: threadOpens(thread),
  };
}

/** Returns telling Aula a thread was read, or not: the two clash. */
export function threadMarkChange(
  action: "thread/read" | "thread/unread",
  entry: Through,
  thread: ThreadAsked,
): AulaChange {
  const message = threadMarkMessage(action, entry.entry_id, thread.id, thread.page);
  return {
    action,
    entryId: entry.entry_id,
    childId: 0,
    message,
    same: sameKey(message),
    clash: [{ key: `read|${entry.entry_id}|${String(thread.id)}` }],
    words: (ctx, shown = true) =>
      sentAs(
        ctx,
        shown
          ? ctx.t(action === "thread/read" ? "kgChangeRead" : "kgChangeUnread", {
              subject: quoted(thread.subject),
            })
          : ctx.t(action === "thread/read" ? "changeReadThread" : "changeUnreadThread"),
        entry,
      ),
    opens: threadOpens(thread),
  };
}

/** Returns telling Aula a post, titled `title`, was seen. */
export function postSeenChange(entry: Through, postId: number, title: string): AulaChange {
  const message = postSeenMessage(entry.entry_id, postId);
  return {
    action: "post/seen",
    entryId: entry.entry_id,
    childId: 0,
    message,
    same: sameKey(message),
    clash: [{ key: `post|${entry.entry_id}|${String(postId)}` }],
    words: (ctx) => sentAs(ctx, ctx.t("kgChangeSeen", { title: quoted(title) }), entry),
    opens: { page: "news", address: { kind: "opslag", ids: [String(postId)] } },
  };
}

/** Returns telling Aula an album's pictures, the album titled `title`, were seen. */
export function albumSeenChange(entry: Through, albumId: number, title: string): AulaChange {
  const message = albumSeenMessage(entry.entry_id, albumId);
  return {
    action: "album/seen",
    entryId: entry.entry_id,
    childId: 0,
    message,
    same: sameKey(message),
    clash: [{ key: `album|${entry.entry_id}|${String(albumId)}` }],
    words: (ctx) => sentAs(ctx, ctx.t("kgChangeSeen", { title: quoted(title) }), entry),
    opens: { page: "gallery", address: { kind: "album", ids: [String(albumId)] } },
  };
}

/**
 * Returns clearing the guardian's notifications of the part of Aula `kind` is in, or of every
 * part with `kind` undefined, which clashes with clearing any of them.
 */
export function clearChange(entry: Through, kind: UnreadKind | undefined): AulaChange {
  const area = kind === undefined ? undefined : areaOf(kind);
  const message = clearMessage(entry.entry_id, kind);
  return {
    action: "notifications/clear",
    entryId: entry.entry_id,
    childId: 0,
    message,
    same: sameKey(message),
    clash: [
      {
        key: `notifications|${entry.entry_id}`,
        ...(area?.part === undefined ? {} : { part: area.part }),
      },
    ],
    words: (ctx) =>
      sentAs(
        ctx,
        area?.part === undefined
          ? ctx.t("kgChangeClearAll")
          : ctx.t("kgChangeClear", { area: ctx.t(area.name) }),
        entry,
      ),
    opens: { page: "notifications", ...(area ? { query: `omraade=${area.slug}` } : {}) },
  };
}

/** What says a listed change: the children listed to the user, and how each is named. */
export interface Naming {
  /** The children listed to the user, once for each entry they are listed through. */
  readonly children: readonly Child[];
  /** Names a child as it is shown. */
  readonly name: (child: Child) => string;
}

// The names of the children of a listed change the user is listed, each once.
function namesOf(change: ListedChange, naming: Naming): string[] {
  return change.children.flatMap((id) => {
    const child = naming.children.find((each) => each.child_id === id);
    return child ? [naming.name(child)] : [];
  });
}

// Says a listed change without the guardian it is sent as, in the words its window would use where
// what it is told allows, else in general words.
function listedWhat(change: ListedChange, ctx: ViewContext, naming: Naming): string | undefined {
  const { t } = ctx;
  const { about, title, text } = change;
  const names = namesOf(change, naming).join(", ");
  switch (change.command) {
    case "sick/report":
    case "sick/undo":
      return t(change.command === "sick/report" ? "kgChangeSick" : "kgChangeUndo", {
        name: names,
        day: onDay(ctx, about.from ?? ctx.aulaToday),
      });
    case "vacation/add":
      return t("kgChangeVacation", {
        names,
        days: days(ctx, about.from ?? ctx.aulaToday, about.to ?? ctx.aulaToday),
      });
    case "vacation/delete":
      return about.from !== null && about.to !== null
        ? t("kgChangeVacationDelete", { names, days: days(ctx, about.from, about.to) })
        : t("changeDeleteVacation");
    case "vacation_request/answer":
      return title === null
        ? t("changeAnswerRequest", { name: names })
        : t("kgChangeRequest", { title: quoted(title), name: names });
    case "event/answer":
      return title === null
        ? t("changeAnswerEvent")
        : t("kgChangeAnswer", { title: quoted(title) });
    case "meeting/book":
    case "meeting/move":
    case "meeting/decline": {
      const kind = change.command.slice("meeting/".length) as MeetingChange;
      return title === null
        ? t(MEETING_GENERAL[kind], { name: names })
        : t(MEETING_WORDS[kind], { name: names, title: quoted(title) });
    }
    case "message/reply":
    case "thread/reply":
      if (title !== null && text !== null)
        return t("kgChangeReply", { subject: quoted(title), text: quoted(text) });
      return text === null
        ? t("changeReplyThread")
        : t("changeReplyThreadText", { text: quoted(text) });
    case "thread/read":
    case "thread/unread": {
      const read = change.command === "thread/read";
      return title === null
        ? t(read ? "changeReadThread" : "changeUnreadThread")
        : t(read ? "kgChangeRead" : "kgChangeUnread", { subject: quoted(title) });
    }
    case "post/seen":
    case "album/seen":
      return title === null
        ? t(change.command === "post/seen" ? "changeSeenPost" : "changeSeenAlbum")
        : t("kgChangeSeen", { title: quoted(title) });
    case "notifications/clear": {
      const kind = UNREAD_KINDS.find((each) => each === about.kind);
      return kind === undefined
        ? t("kgChangeClearAll")
        : t("kgChangeClear", { area: t(areaOf(kind).name) });
    }
    default:
      return undefined;
  }
}

const MEETING_GENERAL = {
  book: "changeBookMeeting",
  move: "changeMoveMeeting",
  decline: "changeDeclineMeeting",
} as const;

/**
 * Says a listed change, as a heading would, with the guardian it was sent as: from what Aula
 * Connect tells of it alone, saying nothing of what it does not tell. Undefined for a change the
 * cards have no words for.
 */
export function listedWords(
  change: ListedChange,
  ctx: ViewContext,
  naming: Naming,
): string | undefined {
  const what = listedWhat(change, ctx, naming);
  if (what === undefined) return undefined;
  const guardian =
    naming.children.find((child) => child.entry_id === change.entry_id)?.guardian ?? "";
  return sentAs(ctx, what, { entry_id: change.entry_id, guardian });
}

/** Returns where a listed change's window is opened, from what it is about; undefined for none. */
export function listedOpens(change: ListedChange): Opens | undefined {
  const { about } = change;
  const id = (value: number | null | undefined): string[] =>
    value === null || value === undefined ? [] : [String(value)];
  switch (change.command) {
    case "sick/report":
    case "message/reply":
      return { page: "absence", address: { kind: "sygemeld", ids: [] } };
    case "sick/undo":
    case "vacation/delete":
      return ABSENCE;
    case "vacation/add":
      return { page: "absence", address: { kind: "ferie", ids: [] } };
    case "vacation_request/answer":
      return { page: "absence", address: { kind: "anmodning", ids: id(about.request_id) } };
    case "event/answer":
    case "meeting/book":
    case "meeting/move":
    case "meeting/decline":
      return {
        page: "week",
        address: {
          kind: "begivenhed",
          ids: [...id(about.event_id), ...(about.occurrence ? [about.occurrence] : [])],
        },
      };
    case "thread/reply":
    case "thread/read":
    case "thread/unread":
      return { page: "messages", address: { kind: "traad", ids: id(about.thread_id) } };
    case "post/seen":
      return { page: "news", address: { kind: "opslag", ids: id(about.post_id) } };
    case "album/seen":
      return { page: "gallery", address: { kind: "album", ids: id(about.album_id) } };
    case "notifications/clear": {
      const kind = UNREAD_KINDS.find((each) => each === about.kind);
      return {
        page: "notifications",
        ...(kind === undefined ? {} : { query: `omraade=${areaOf(kind).slug}` }),
      };
    }
    default:
      return undefined;
  }
}
