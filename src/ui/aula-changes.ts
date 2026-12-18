/**
 * The changes in Aula that Aula Connect lists as not settled, in words: each said from what Aula
 * Connect tells of it alone, with the guardian it was sent as, and the window it is shown in.
 *
 * @packageDocumentation
 */

import type { MeetingChange } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { addDays, formatDayMonth, formatDayRange } from "../core/dates.ts";
import type { Child, Day, ListedAbout, ListedChange } from "../core/types.ts";
import { UNREAD_KINDS } from "../core/types.ts";
import { areaOf } from "../model/notifications.ts";
import { oneLine } from "../model/notes.ts";
import type { Paths } from "../config/family.ts";
import type { Address } from "./address.ts";

/** The entry a change goes through: its id, and the name of its guardian. */
type Through = Pick<Child, "entry_id" | "guardian">;

/** Where a change is shown: the page, and on it the window or the part of Aula it is about. */
export interface Opens {
  /** The page. */
  readonly page: keyof Paths;
  /** The window's address on it, where it has one. */
  readonly address?: Address;
  /** The rest of the page's address, such as the area of Aula it shows. */
  readonly query?: string;
}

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
    case "vacation/create":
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
    case "thread/reply":
      if (title !== null && text !== null)
        return t("kgChangeReply", { subject: quoted(title), text: quoted(text) });
      return text === null
        ? t("changeReplyThread")
        : t("changeReplyThreadText", { text: quoted(text) });
    case "thread/mark_read":
    case "thread/mark_unread": {
      const read = change.command === "thread/mark_read";
      return title === null
        ? t(read ? "changeReadThread" : "changeUnreadThread")
        : t(read ? "kgChangeRead" : "kgChangeUnread", { subject: quoted(title) });
    }
    case "post/mark_seen":
    case "album/mark_seen":
      return title === null
        ? t(change.command.startsWith("post/") ? "changeSeenPost" : "changeSeenAlbum")
        : t("kgChangeSeen", { title: quoted(title) });
    case "notification/clear": {
      const kind = UNREAD_KINDS.find((each) => each === about.kind);
      return kind === undefined
        ? t("kgChangeClearAll")
        : t("kgChangeClear", { area: t(areaOf(kind).name) });
    }
    // A change of the times that tells no day has no words: what it changed cannot be said.
    case "plan/save": {
      const { from, to } = about;
      if (from === null) return undefined;
      if (to === from) return t("kgChangePlan", { names, day: onDay(ctx, from) });
      return to === null
        ? t("kgChangeSeries", { names, day: formatDayMonth(from, ctx.language) })
        : t("kgChangeSeriesTo", { names, days: days(ctx, from, to) });
    }
    case "plan/repeat/delete":
      return about.from === null
        ? undefined
        : t("kgChangeDeleteRepeat", { names, day: formatDayMonth(about.from, ctx.language) });
    case "pickup/create":
    case "pickup/delete": {
      const add = change.command === "pickup/create";
      return title === null
        ? t(add ? "changePickupAdd" : "changePickupDelete", { names })
        : t(add ? "kgChangePickupAdd" : "kgChangePickupDelete", { who: title, names });
    }
    default:
      return undefined;
  }
}

const MEETING_WORDS = {
  book: "kgChangeBook",
  move: "kgChangeMove",
  decline: "kgChangeDecline",
} as const;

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

// A listed change's id of what it is about, as an address carries it.
function idOf(value: number | null | undefined): string[] {
  return value === null || value === undefined ? [] : [String(value)];
}

// Where a change of each group is shown: a change of a child's day names no window of its own, and
// is shown on Coming and going, where the child's day is.
const GROUP_OPENS: Readonly<Record<string, (about: ListedAbout) => Opens>> = {
  sick: () => ABSENCE,
  vacation: () => ABSENCE,
  plan: () => ABSENCE,
  pickup: () => ABSENCE,
  request: (about) => ({
    page: "absence",
    address: { kind: "request", ids: idOf(about.request_id) },
  }),
  answer: eventOpens,
  meeting: eventOpens,
  reply: threadOpens,
  read: threadOpens,
  post: (about) => ({ page: "news", address: { kind: "post", ids: idOf(about.post_id) } }),
  album: (about) => ({ page: "gallery", address: { kind: "album", ids: idOf(about.album_id) } }),
  notifications: (about) => {
    const kind = UNREAD_KINDS.find((each) => each === about.kind);
    return {
      page: "notifications",
      ...(kind === undefined ? {} : { query: `area=${areaOf(kind).slug}` }),
    };
  },
};

function eventOpens(about: ListedAbout): Opens {
  return {
    page: "week",
    address: {
      kind: "event",
      ids: [...idOf(about.event_id), ...(about.occurrence ? [about.occurrence] : [])],
    },
  };
}

function threadOpens(about: ListedAbout): Opens {
  return { page: "messages", address: { kind: "thread", ids: idOf(about.thread_id) } };
}

/**
 * Returns where a listed change's window is opened, by the first of its groups the cards show and
 * what it is about; undefined where none of its groups is one they show.
 */
export function listedOpens(change: ListedChange): Opens | undefined {
  const group = change.groups.find((each) => Object.hasOwn(GROUP_OPENS, each));
  return group === undefined ? undefined : GROUP_OPENS[group]?.(change.about);
}
