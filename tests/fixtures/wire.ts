/**
 * What Aula Connect's websocket API sends, made from what the cards read: the children, a week, a
 * day, the plans and a listed change.
 *
 * @packageDocumentation
 */

import { CHANGE_RIGHTS, READ_RIGHTS } from "../../src/core/api.ts";
import { addDays, daysBetween, isWeekend, weekNumber } from "../../src/core/dates.ts";
import { UNREAD_KINDS, type Child, type ListedChange } from "../../src/core/types.ts";
import { subjectKeyOf, SUPPORT_KEY, thingKeyOf } from "./keys.ts";
import { weekPlans } from "./week.ts";

/** Returns a child as `aula_connect/child/subscribe` sends it, with the rights its reads and changes take. */
export function wireChild(child: Child): Record<string, unknown> {
  const { reads, allowed, ...rest } = child;
  return {
    ...rest,
    institution_name: rest.institution_name === "" ? null : rest.institution_name,
    rights: [
      ...Object.entries(READ_RIGHTS)
        .filter(([read]) => (reads as readonly string[]).includes(read))
        .map(([, right]) => right),
      ...Object.entries(CHANGE_RIGHTS)
        .filter(([change]) => (allowed as readonly string[]).includes(change))
        .map(([, right]) => right),
    ],
  };
}

/** A message's fields, as they are sent. */
export type Wire = Record<string, unknown>;

/** Returns each object of a list encoded by `encode`; anything else as it is. */
export function wireList(value: unknown, encode: (item: Wire) => Wire): unknown {
  return Array.isArray(value)
    ? value.map((item: unknown) =>
        typeof item === "object" && item !== null ? encode(item as Wire) : item,
      )
    : value;
}

// The day after a last day: the end Aula Connect sends; null stays null.
function endAfter(last: unknown): unknown {
  return typeof last === "string" ? addDays(last, 1) : last;
}

/** Returns a change to what is brought as Aula Connect sends it, from one as the cards read it. */
export function wirePackChange(change: Wire): Wire {
  if (!("from" in change)) return change;
  const { from, to, children, until, ...rest } = change;
  return {
    thing_key: typeof rest.thing === "string" ? thingKeyOf(rest.thing) : null,
    replaces_key: typeof rest.replaces === "string" ? thingKeyOf(rest.replaces) : null,
    ...rest,
    child_ids: children,
    start: from,
    end: endAfter(to),
    until: endAfter(until === undefined ? to : until),
  };
}

/** Returns a thing of the family's as Aula Connect sends it, its icon settable or not. */
export function wireThing(thing: Wire, settable: boolean): Wire {
  return { key: thingKeyOf(String(thing.name)), icon_settable: settable, ...thing };
}

/** Returns a thing to bring on a day as Aula Connect sends it. */
export function wirePackItem(item: Wire): Wire {
  return {
    key: thingKeyOf(String(item.name)),
    subject_key: typeof item.subject === "string" ? subjectKeyOf(item.subject) : null,
    change_ids: [],
    ...item,
  };
}

// The changes Aula Connect names on a thing brought on a day: those in force that day that
// brought it, or changed what it holds.
function touchingOn(day: string, item: Wire, changes: unknown): string[] {
  const key = thingKeyOf(String(item.name));
  return (Array.isArray(changes) ? (changes as unknown[]) : [])
    .filter(
      (change): change is Wire =>
        typeof change === "object" && change !== null && typeof (change as Wire).id === "string",
    )
    .filter((change) => {
      const from = String(change.from);
      const until = change.until === undefined ? change.to : change.until;
      const where = (change.where ?? {}) as Wire;
      return (
        from <= day &&
        (until === null || day <= (until as string)) &&
        (where.kind === "thing"
          ? thingKeyOf(String(where.name)) === key
          : change.kind !== "remove" && thingKeyOf(String(change.thing)) === key)
      );
    })
    .map((change) => change.id as string);
}

/**
 * Returns a week as `aula_connect/week/subscribe` sends it, from one as the cards read it: a
 * lesson told nothing of as `normal`, a task's id as text, the changes' ranges by their ends.
 */
export function wireWeek(data: Wire, message: Wire = {}): Wire {
  if (data.ended === true) return data;
  const filled: Wire = {
    start: message.start,
    end: message.end,
    weeks: weekPlans(String(message.start), String(message.end), "none"),
    lessons: [],
    events: [],
    tasks: [],
    birthdays: [],
    pack: {},
    changes: [],
    things: [],
    used: [],
    ...data,
  };
  return {
    ...filled,
    // The cards hold a lesson told nothing of as null, which Aula Connect sends as `normal`.
    lessons: wireList(filled.lessons, (lesson) => {
      const key = subjectKeyOf(String(lesson.title));
      return {
        subject_key: key,
        held: true,
        support: key === SUPPORT_KEY,
        ...lesson,
        status: lesson.status ?? "normal",
      };
    }),
    events: wireList(filled.events, (event) => ({ occurrence: null, ...event })),
    tasks: wireList(filled.tasks, (task) => ({
      done: false,
      subject_key: typeof task.subject === "string" ? subjectKeyOf(task.subject) : null,
      ...task,
      id: typeof task.id === "number" ? String(task.id) : task.id,
    })),
    changes: wireList(filled.changes, wirePackChange),
    pack: Object.fromEntries(
      Object.entries((filled.pack ?? {}) as Record<string, unknown>).map(([day, items]) => [
        day,
        wireList(items, (item) =>
          wirePackItem(
            Array.isArray(item.change_ids) && item.change_ids.length > 0
              ? item
              : { ...item, change_ids: touchingOn(day, item, filled.changes) },
          ),
        ),
      ]),
    ),
    things: wireList(filled.things, (thing) => wireThing(thing, false)),
    used: wireList(filled.used, (thing) => ({
      last_used: "2026-10-28",
      ...wireThing(thing, true),
    })),
  };
}

// The made-up guardians, by their names' identity, whom Aula Connect knows a way home's text as.
const GUARDIANS = new Set(["lise testesen", "peter testesen"]);

/**
 * Returns whom a way home of `exitType` names as Aula Connect sends it, from Aula's text: the
 * last part in parentheses is a guardian's relation, or a child's group.
 */
export function wirePerson(text: string, exitType: unknown = "picked_up_by"): Wire {
  const told = /\(([^()]*)\)\s*$/.exec(text)?.[1] ?? null;
  const name = text.replace(/\([^()]*\)\s*$/, "").trim();
  const key = name.split(/\s+/).join(" ").toLowerCase();
  const kind = exitType === "go_home_with" ? "child" : GUARDIANS.has(key) ? "guardian" : null;
  return {
    text,
    name: name || null,
    relation: kind === "guardian" ? told : null,
    group: kind === "child" ? told : null,
    kind,
    pickup_id: null,
    key: key || null,
  };
}

// Aula's label of a series every two weeks: whether its first week's number is even.
function parityOf(start: string): string {
  return weekNumber(start) % 2 === 0 ? "even" : "odd";
}

/**
 * Returns a plan as Aula Connect sends it, from one as the cards read it or as the fixtures keep
 * it; one sent already passes as it is.
 */
export function wirePlan(plan: Wire): Wire {
  if ("series" in plan) return plan;
  const exit = (plan.exit ?? null) as string | null;
  const deciderStart = (plan.self_decider_start ?? null) as string | null;
  const deciderEnd = (plan.self_decider_end ?? null) as string | null;
  const repeat = (plan.repeat ?? "never") as string;
  const start = (plan.repeat_start ?? plan.repeat_from ?? null) as string | null;
  const end = "repeat_end" in plan ? plan.repeat_end : endAfter(plan.repeat_to ?? null);
  const withText = plan.exit_with;
  return {
    id: plan.id ?? null,
    entry: plan.entry ?? null,
    exit,
    leaves_by: plan.leaves_by ?? exit ?? deciderEnd,
    exit_type: plan.exit_type ?? plan.type ?? null,
    exit_with:
      typeof withText === "string"
        ? wirePerson(withText, plan.exit_type ?? plan.type)
        : (withText ?? null),
    self_decider:
      deciderStart !== null && deciderEnd !== null
        ? { start: deciderStart, end: deciderEnd }
        : null,
    spare_time: plan.spare_time ?? null,
    comment: plan.comment ?? null,
    outside_opening_hours: plan.outside_opening_hours ?? false,
    series:
      repeat === "never" || start === null
        ? null
        : {
            repeat,
            start,
            end: end ?? null,
            parity:
              repeat === "every_2_weeks" ? ((plan.parity ?? parityOf(start)) as string) : null,
          },
  };
}

// A name's identity as Aula Connect tells it: its words joined by single spaces, case-folded.
function keyOf(name: unknown): string {
  return String(name).trim().split(/\s+/).join(" ").toLowerCase();
}

/** The commands of a change of a child's times, whose listed changes tell their dates. */
export const TIMES_COMMANDS: readonly string[] = ["plan/save", "plan/repeat/delete"];

// How many days lie between two dates of a series, by how it repeats.
const REPEAT_DAYS: Readonly<Record<string, number>> = { never: 0, weekly: 7, every_2_weeks: 14 };

/**
 * Returns the school days a listed change of a child's times covers, as Aula Connect tells them:
 * within 21 days from its first, a series on each date it repeats on.
 */
export function listedDays(change: ListedChange): string[] {
  const { from, to, repeat } = change.about;
  if (from === null || !TIMES_COMMANDS.includes(change.command)) return [];
  const step = repeat ? (REPEAT_DAYS[repeat] ?? 1) : 1;
  return Array.from({ length: 21 }, (_, n) => addDays(from, n)).filter(
    (day) =>
      !isWeekend(day) &&
      (to === null || day <= to) &&
      (step === 0 ? day === from : daysBetween(from, day) % step === 0),
  );
}

/**
 * Returns a child's plans as `aula_connect/plan/subscribe` sends them, from what the cards read;
 * each date lists the changes of `listing`, as sent, of the child's times that cover it.
 */
export function wirePlans(data: Wire, message: Wire = {}, listing: readonly Wire[] = []): Wire {
  if (data.ended === true) return data;
  const filled: Wire = {
    start: message.start,
    end: message.end,
    days: [],
    types: [],
    fields: { entry: true, exit: true, spare_time: true },
    custody: true,
    pickup: { parents: [], others: [] },
    often: { entry: [], exit: [], picked_up_by: [] },
    ...data,
  };
  const pickup = filled.pickup as { parents?: unknown; others?: unknown };
  return {
    ...filled,
    days: wireList(filled.days, (day) => {
      // What a fixture tells of the child's coming and going on a day is the day's, not the plans'.
      const rest = Object.fromEntries(Object.entries(day).filter(([key]) => key !== "presence"));
      return {
        locked: null,
        bounds: null,
        listed: listing
          .filter((change) => {
            const about = change.about as { days?: unknown } | undefined;
            const children = change.child_ids;
            return (
              Array.isArray(children) &&
              children.includes(message.child_id) &&
              Array.isArray(about?.days) &&
              about.days.includes(day.date)
            );
          })
          .map((change) => change.id),
        ...rest,
        plan: day.plan === null || day.plan === undefined ? null : wirePlan(day.plan as Wire),
      };
    }),
    pickup: {
      parents: wireList(pickup.parents ?? [], (parent) => ({
        relation: null,
        key: keyOf(parent.name),
        text:
          typeof parent.relation === "string" && parent.relation !== ""
            ? `${String(parent.name)} (${parent.relation})`
            : parent.name,
        ...parent,
      })),
      others: wireList(pickup.others ?? [], (other) => ({ key: keyOf(other.name), ...other })),
    },
  };
}

/** Returns a listed change as `aula_connect/unsettled/subscribe` sends it. */
export function wireListed(change: ListedChange): Record<string, unknown> {
  const { about, children, found, ...rest } = change;
  return {
    ...rest,
    about: {
      start: about.from,
      end: about.to === null ? null : addDays(about.to, 1),
      repeat: about.repeat ?? null,
      event_id: about.event_id ?? null,
      occurrence: about.occurrence ?? null,
      thread_id: about.thread_id ?? null,
      post_id: about.post_id ?? null,
      album_id: about.album_id ?? null,
      vacation_request_id: about.request_id ?? null,
      kind: about.kind ?? null,
      days: about.days ?? listedDays(change),
    },
    child_ids: children,
    found: Object.entries(found).map(([id, status]) => ({ child_id: Number(id), status })),
  };
}

/**
 * Returns how many of each kind are unread, as Aula Connect counts them: the posts once per post,
 * the pictures by the pictures of each item, the messages once per thread, and every other item
 * once.
 */
export function unreadCounts(unread: unknown): Record<string, number> {
  const kinds = (unread ?? {}) as Record<string, Record<string, unknown>[] | undefined>;
  const distinct = (items: Record<string, unknown>[], key: string): number =>
    new Set(items.flatMap((item) => (item[key] == null ? [] : [item[key]]))).size;
  return Object.fromEntries(
    UNREAD_KINDS.map((kind) => {
      const items = kinds[kind] ?? [];
      return [
        kind,
        kind === "posts"
          ? distinct(items, "post_id")
          : kind === "pictures"
            ? items.reduce(
                (sum, item) =>
                  sum + Math.max((item.media_ids as unknown[] | undefined)?.length ?? 0, 1),
                0,
              )
            : items.length,
      ];
    }),
  );
}

/**
 * Returns an event as `aula_connect/event/get` sends it, its facts worked out as Aula Connect
 * works them out where the fixture tells none: the guardian asked by an event with no answer
 * awaits one, the room left counts the guardian's own acceptance back, a meeting's free times are
 * bookable, and a child invited without a time needs one before the deadline.
 */
export function wireEvent(event: Wire): Wire {
  const { free, ...participants } = (event.participants ?? {}) as Wire;
  const asked = event.response_required === true || event.can_answer === true;
  const answer = event.answer ?? (asked ? "waiting" : null);
  const answered = answer === "accepted" || answer === "declined";
  const meeting = event.meeting as Wire | null | undefined;
  const canBook = meeting?.can_book === true;
  const children = (event.children ?? []) as Wire[];
  const passed = event.deadline_passed === true;
  const deleted = event.deleted === true;
  const room =
    typeof free === "number"
      ? free +
        (answer === "accepted"
          ? Number(participants.adult_count ?? 0) + Number(participants.child_count ?? 0)
          : 0)
      : null;
  return {
    ...event,
    answer,
    answered: event.answered ?? answered,
    awaits_answer: event.awaits_answer ?? (event.can_answer === true && answer === "waiting"),
    overdue:
      event.overdue ??
      (passed && (meeting ? children.some((child) => child.booked === null) : asked && !answered)),
    participants:
      event.participants === null || event.participants === undefined
        ? null
        : { max_answer: room, ...participants },
    meeting: meeting
      ? {
          ...meeting,
          times: ((meeting.times ?? []) as Wire[]).map((time) => ({
            bookable:
              canBook && Number(time.free) > 0 && time.blocked !== true && time.own !== true,
            ...time,
          })),
        }
      : null,
    children: children.map((child) => ({
      needs_booking:
        meeting !== null && meeting !== undefined && !deleted && !passed && child.booked === null,
      ...child,
    })),
  };
}

/**
 * Returns a thread's page as `aula_connect/thread/get` sends it: where the fixture tells none,
 * each message after the newest the guardian read an unread thread to is unread, every one where
 * it was read to none on the page.
 */
export function wireThreadPage(page: Wire): Wire {
  const thread = page.thread as Wire | null | undefined;
  const messages = (page.messages ?? []) as Wire[];
  const at = messages.findIndex((message) => message.id === thread?.last_read);
  const unreadUntil =
    !thread || thread.read === true || thread.last_read === undefined
      ? 0
      : at < 0
        ? messages.length
        : at;
  return {
    ...page,
    messages: messages.map((message, index) => ({ unread: index < unreadUntil, ...message })),
  };
}

/**
 * Returns vacation requests as `aula_connect/vacation_request/list` sends them: where the fixture
 * tells none, a request can be answered before its deadline has passed, a day is locked where it
 * is today or gone by as of `today`, or its deadline has passed, and a day's answer is held to
 * the hours 06:30 to 17:00.
 */
export function wireRequests(fields: Wire, today = "2026-10-29"): Wire {
  return {
    ...fields,
    vacation_requests: ((fields.vacation_requests ?? []) as Wire[]).map((request) => ({
      can_answer: request.deadline_passed !== true,
      ...request,
      days: ((request.days ?? []) as Wire[]).map((day) => ({
        locked:
          String(day.date) <= today
            ? "today_or_past"
            : request.deadline_passed === true
              ? "deadline"
              : null,
        bounds: { earliest: "06:30", latest: "17:00" },
        ...day,
      })),
    })),
  };
}
