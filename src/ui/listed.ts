/**
 * The changes Aula Connect lists as not settled, as the ledgers hold them: each made the change
 * the cards would make of the same command and arguments, so that a window offering it holds it,
 * and a listed change sent from here is held once. What only the window that sent a change knew -
 * the title of the event, the subject of the thread - is said in general words; what the cards
 * have read tells the rest, as the series a save is of, or the days of a vacation deleted. A change
 * for none of the children listed to the user is left out.
 *
 * @packageDocumentation
 */

import { ChangeFailed, type ChangeMessage } from "../core/api.ts";
import { dayOf } from "../core/dates.ts";
import type {
  Child,
  Day,
  EventAnswer,
  PlanDay,
  PlanRepeat,
  UnreadKind,
  UnsettledChange,
  Vacation,
  VacationDay,
} from "../core/types.ts";
import { inSeries } from "../model/plans.ts";
import {
  albumSeenChange,
  clearChange,
  eventAnswerChange,
  meetingChange,
  postSeenChange,
  quoted,
  requestAnswerChange,
  sickChange,
  sickMessageChange,
  threadMarkChange,
  threadReplyChange,
  vacationAddChange,
  vacationDeleteChange,
} from "./aula-changes.ts";
import {
  deleteChange,
  nameChange,
  nameDeleteChange,
  saveChange,
  type AulaChange,
  type Change,
  type Keyed,
  type Listed,
  type ListedChild,
} from "./ledger.ts";
import type { PickupName } from "./records.ts";
import { sameKey } from "./same.ts";

type Fields = UnsettledChange["arguments"];

/** What the cards know of whom a listed change is for. */
export interface ListedAbout {
  /** The children listed to the user, by every entry. */
  readonly children: readonly Child[];
  /** Names a child as it is shown. */
  readonly name: (child: Child) => string;
  /** Home Assistant's time zone, whose days Aula Connect counts, as of a sick report. */
  readonly zone: string;
  /** The names who collect a child of an entry, as the card knows them. */
  readonly names: (entryId: string, childId: number) => readonly PickupName[];
  /** A child's vacations, as they were last read; undefined before they were. */
  readonly vacations: (childId: number) => readonly Vacation[] | undefined;
  /** The days of a child's coming and going that were read, through any entry. */
  readonly days: (childId: number) => readonly PlanDay[];
}

function num(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function anId(value: unknown): string | number {
  return typeof value === "number" ? value : str(value);
}

function days(value: unknown): VacationDay[] {
  return Array.isArray(value)
    ? (value as unknown[]).flatMap((each) => {
        if (typeof each !== "object" || each === null) return [];
        const day = each as Fields;
        return [
          {
            date: str(day.date),
            is_coming: typeof day.is_coming === "boolean" ? day.is_coming : null,
            entry_time: typeof day.entry_time === "string" ? day.entry_time : null,
            exit_time: typeof day.exit_time === "string" ? day.exit_time : null,
          },
        ];
      })
    : [];
}

function countOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function dayOrNull(value: unknown): Day | null {
  return typeof value === "string" ? value : null;
}

/** Returns the message a listed change was sent as. */
export function listedMessage(listed: UnsettledChange): ChangeMessage {
  return { ...listed.arguments, type: `aula_connect/${listed.change}` };
}

type Make = (
  listed: UnsettledChange,
  about: ListedAbout,
) => Omit<AulaChange, "message" | "same"> | undefined;

function entryOf(
  args: Fields,
  about: ListedAbout,
): { readonly entry_id: string; readonly guardian: string } {
  const entryId = str(args.entry_id);
  const guardian = about.children.find((child) => child.entry_id === entryId)?.guardian ?? "";
  return { entry_id: entryId, guardian };
}

// The child a change is for, with its name, or undefined where the user is listed no such child.
function childOf(
  args: Fields,
  about: ListedAbout,
):
  | {
      readonly entry_id: string;
      readonly guardian: string;
      readonly child_id: number;
      readonly name: string;
    }
  | undefined {
  const known = about.children.find((child) => child.child_id === args.child_id);
  return known && { ...entryOf(args, about), child_id: known.child_id, name: about.name(known) };
}

// Words for a change whose window knew more than its arguments tell.
function said(
  change: Omit<AulaChange, "message" | "same">,
  words: AulaChange["words"],
): Omit<AulaChange, "message" | "same"> {
  return { ...change, words };
}

function sick(action: "sick/report" | "sick/undo"): Make {
  return (listed, about) => {
    const child = childOf(listed.arguments, about);
    return child && sickChange(action, child, dayOf(new Date(listed.sent), about.zone), child.name);
  };
}

function meeting(change: "book" | "move" | "decline"): Make {
  const key = (
    {
      book: "changeBookMeeting",
      move: "changeMoveMeeting",
      decline: "changeDeclineMeeting",
    } as const
  )[change];
  return (listed, about) => {
    const args = listed.arguments;
    const child = childOf(args, about);
    if (child === undefined) return undefined;
    const { name } = child;
    return said(
      meetingChange(
        change,
        child,
        { id: num(args.event_id), title: "", occurrence: null },
        { slot_id: num(args.slot_id), index: num(args.index) },
        name,
      ),
      (ctx) => ctx.t(key, { name }),
    );
  };
}

function threadMark(action: "thread/read" | "thread/unread"): Make {
  return (listed, about) =>
    said(
      threadMarkChange(action, entryOf(listed.arguments, about), {
        id: num(listed.arguments.thread_id),
        subject: "",
      }),
      (ctx) => ctx.t(action === "thread/read" ? "changeReadThread" : "changeUnreadThread"),
    );
}

const MAKE: Readonly<Record<string, Make>> = {
  "sick/report": sick("sick/report"),
  "sick/undo": sick("sick/undo"),
  "message/reply": (listed, about) => {
    const args = listed.arguments;
    const child = childOf(args, about);
    if (child === undefined) return undefined;
    const change = sickMessageChange(child, anId(args.thread_id), str(args.text), child.name);
    // A text Aula Connect does not show the user is not quoted.
    return typeof args.text === "string" ? change : said(change, (ctx) => change.words(ctx, false));
  },
  "vacation/add": (listed, about) => {
    const args = listed.arguments;
    const ids = listed.children;
    const known = about.children.filter(
      (child, at, all) =>
        ids.includes(child.child_id) &&
        all.findIndex((each) => each.child_id === child.child_id) === at,
    );
    if (known.length === 0) return undefined;
    return vacationAddChange(entryOf(args, about), ids, {
      start: str(args.start),
      end: str(args.end),
      comment: str(args.comment),
      names: known.map(about.name).join(", "),
    });
  },
  "vacation/delete": (listed, about) => {
    const args = listed.arguments;
    const entry = entryOf(args, about);
    const id = anId(args.vacation_id);
    const children = about.children.filter(
      (child, at, all) =>
        listed.children.includes(child.child_id) &&
        all.findIndex((each) => each.child_id === child.child_id) === at,
    );
    const known = children.flatMap((child) => {
      const vacation = about
        .vacations(child.child_id)
        ?.find((each) => String(each.id) === String(id));
      return vacation ? [{ child, vacation }] : [];
    });
    const [first] = known;
    if (first)
      return vacationDeleteChange(
        entry,
        id,
        known.map((each) => each.child.child_id),
        {
          start: first.vacation.start,
          end: first.vacation.end,
          names: known.map((each) => about.name(each.child)).join(", "),
        },
      );
    if (children.length === 0) return undefined;
    // A vacation not read yet may be any of the children's: it clashes with every vacation of
    // theirs until it is read or settled.
    const ids = children.map((child) => child.child_id);
    const change = vacationDeleteChange(entry, id, ids, { start: "", end: "", names: "" });
    return said(
      { ...change, clash: ids.map((child) => ({ key: `vacation|${String(child)}` })) },
      (ctx) => ctx.t("changeDeleteVacation"),
    );
  },
  "vacation_request/answer": (listed, about) => {
    const args = listed.arguments;
    const child = childOf(args, about);
    if (child === undefined) return undefined;
    const { name } = child;
    return said(
      requestAnswerChange(
        child,
        { id: anId(args.request_id), title: "" },
        { days: days(args.days), comment: str(args.comment) },
        name,
      ),
      (ctx) => ctx.t("changeAnswerRequest", { name }),
    );
  },
  "event/answer": (listed, about) => {
    const args = listed.arguments;
    const occurrence = dayOrNull(args.occurrence);
    return said(
      eventAnswerChange(
        entryOf(args, about),
        { id: num(args.event_id), title: "", occurrence },
        {
          answer: str(args.answer) as EventAnswer,
          occurrence,
          adults: countOrNull(args.adults),
          children: countOrNull(args.children),
        },
      ),
      (ctx) => ctx.t("changeAnswerEvent"),
    );
  },
  "meeting/book": meeting("book"),
  "meeting/move": meeting("move"),
  "meeting/decline": meeting("decline"),
  "thread/reply": (listed, about) => {
    const args = listed.arguments;
    const text = args.text;
    return said(
      threadReplyChange(entryOf(args, about), { id: num(args.thread_id), subject: "" }, str(text)),
      (ctx, quote = true) =>
        quote && typeof text === "string"
          ? ctx.t("changeReplyThreadText", { text: quoted(text) })
          : ctx.t("changeReplyThread"),
    );
  },
  "thread/read": threadMark("thread/read"),
  "thread/unread": threadMark("thread/unread"),
  "post/seen": (listed, about) =>
    said(
      postSeenChange(entryOf(listed.arguments, about), num(listed.arguments.post_id), ""),
      (ctx) => ctx.t("changeSeenPost"),
    ),
  "album/seen": (listed, about) =>
    said(
      albumSeenChange(entryOf(listed.arguments, about), num(listed.arguments.album_id), ""),
      (ctx) => ctx.t("changeSeenAlbum"),
    ),
  "notifications/clear": (listed, about) => {
    const kind = listed.arguments.kind;
    return clearChange(
      entryOf(listed.arguments, about),
      typeof kind === "string" ? (kind as UnreadKind) : undefined,
    );
  },
};

// The children a listed change is for, with their names.
function namesFor(listed: UnsettledChange, about: ListedAbout): ListedChild[] {
  return listed.children.map((id) => {
    const child = about.children.find((each) => each.child_id === id);
    return { id, name: child ? about.name(child) : "" };
  });
}

// The entry a child's day is read through, which holds what is listed of the child; `listed`
// for a child the user is listed no entry of.
function readingOf(about: ListedAbout, childId: number, listed: unknown): string {
  return about.children.find((child) => child.child_id === childId)?.entry_id ?? str(listed);
}

// A listed change as it is held: through the entry its first child's day is read through, where
// it is a child's.
function heldOf(listed: UnsettledChange, about: ListedAbout): UnsettledChange {
  const [first] = listed.children;
  const args = listed.arguments;
  return first === undefined
    ? listed
    : { ...listed, arguments: { ...args, entry_id: readingOf(about, first, args.entry_id) } };
}

// The entry a ledger holds of a listed change: on its way, or not confirmed, or read back now.
function pendingOf<C extends Keyed>(
  listed: UnsettledChange,
  change: C,
  sent: ChangeMessage,
  about: ListedAbout,
): Listed<C> {
  const keyed = {
    ...change,
    unsettledId: listed.id,
    listedFor: namesFor(listed, about),
    untold: listed.untold,
  };
  return listed.status === "sending"
    ? { ...keyed, status: "sending", sent: undefined }
    : {
        ...keyed,
        status: listed.status,
        sent,
        error: new ChangeFailed({ code: "unknown", message: "" }, sent, false),
      };
}

/** Returns the changes in Aula outside Komme/gå among `listed`, as the ledger holds them. */
export function listedAula(
  listed: readonly UnsettledChange[],
  about: ListedAbout,
): Listed<AulaChange>[] {
  return listed.flatMap((listing) => {
    // Said as made through the login that lists it, held through the one the child is read through.
    const made = MAKE[listing.change]?.(listing, about);
    if (made === undefined) return [];
    const each = heldOf(listing, about);
    const sent = listedMessage(each);
    const held = { ...made, entryId: str(each.arguments.entry_id), message: sent };
    return [pendingOf(each, { ...held, same: sameKey(sent, made.on) }, sent, about)];
  });
}

const REPEATS: readonly PlanRepeat[] = ["never", "weekly", "every_2_weeks"];

// A listed change of Komme/gå, for each child it is for, made as the cards make it, with what they
// read of the child's plans.
function planChanges(listed: UnsettledChange, about: ListedAbout): Change[] {
  const args = listed.arguments;
  const entryId = str(args.entry_id);
  const childId = num(args.child_id);
  const days = about.days(childId);
  switch (listed.change) {
    case "plan/save": {
      const date = str(args.date);
      const repeat = REPEATS.find((known) => known === args.repeat) ?? "never";
      const plan = days.find((day) => day.date === date)?.plan ?? null;
      return [
        saveChange(entryId, childId, { date, repeat, repeat_to: dayOrNull(args.repeat_to) }, plan),
      ];
    }
    case "plan/delete_repeat": {
      const id = num(args.plan_id);
      // A series not read is taken to cover every week from the day on.
      const series = days
        .map((day) => day.plan)
        .find((plan) => inSeries(plan) && plan.id === id) ?? {
        id,
        repeat: "weekly",
        repeat_to: null,
      };
      return [deleteChange(entryId, childId, { ...series, id }, str(args.date))];
    }
    case "pickup/add":
      return listed.children.map((id) =>
        nameChange(readingOf(about, id, entryId), id, str(args.name)),
      );
    case "pickup/delete":
      // The name is told by the children's lists of who collects, where it is in one.
      return listed.children.flatMap((id) => {
        const through = readingOf(about, id, entryId);
        const name = about.names(through, id).find((each) => each.id === num(args.pickup_id))?.name;
        return name === undefined ? [] : [nameDeleteChange(through, id, name)];
      });
    default:
      return [];
  }
}

/** Returns the changes of Komme/gå among `listed`, as its ledger holds them, one for each child. */
export function listedPlans(listed: readonly UnsettledChange[], about: ListedAbout): Listed[] {
  return listed.flatMap((listing) => {
    const each = heldOf(listing, about);
    const sent = listedMessage(each);
    return planChanges(each, about).map((change) =>
      pendingOf(each, { ...change, same: sameKey(sent) }, sent, about),
    );
  });
}
