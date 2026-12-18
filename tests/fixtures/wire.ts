/**
 * What Aula Connect's websocket API sends, made from what the cards read: the children, a week, a
 * day, the plans and a listed change, as the fake and the screenshots answer with them.
 *
 * @packageDocumentation
 */

import { CHANGE_RIGHTS, READ_RIGHTS } from "../../src/core/api.ts";
import { addDays } from "../../src/core/dates.ts";
import type { Child, ListedChange } from "../../src/core/types.ts";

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
  const { from, to, children, ends, ...rest } = change;
  return { ...rest, child_ids: children, start: from, end: endAfter(to), ends: endAfter(ends) };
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
    week_plan: false,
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
    lessons: wireList(filled.lessons, (lesson) => ({
      ...lesson,
      status: lesson.status ?? "normal",
    })),
    events: wireList(filled.events, (event) => ({ occurrence: null, ...event })),
    tasks: wireList(filled.tasks, (task) => ({
      done: false,
      ...task,
      id: typeof task.id === "number" ? String(task.id) : task.id,
    })),
    changes: wireList(filled.changes, wirePackChange),
    used: wireList(filled.used, (thing) => ({ last_used: "2026-10-28T08:00:00+00:00", ...thing })),
  };
}

/** Returns a plan as Aula Connect sends it, from one as the cards read it. */
export function wirePlan(plan: Wire): Wire {
  const { type, ...typed } = plan;
  const named = "type" in plan ? { exit_type: type, ...typed } : plan;
  if (!("repeat_from" in named)) return named;
  const { repeat_from: start, repeat_to: last, ...rest } = named;
  return { ...rest, repeat_start: start, repeat_end: endAfter(last) };
}

/** Returns a child's plans as `aula_connect/plan/subscribe` sends them, from what the cards read. */
export function wirePlans(data: Wire, message: Wire = {}): Wire {
  if (data.ended === true) return data;
  return {
    ...{
      start: message.start,
      end: message.end,
      days: [],
      types: [],
      fields: { entry: true, exit: true, spare_time: true },
      custody: true,
      pickup: { parents: [], others: [] },
      often: { entry: [], exit: [], picked_up_by: [] },
      ...data,
    },
    days: wireList(data.days ?? [], (day) => ({
      presence: null,
      locked: null,
      ...day,
      plan: day.plan === null ? null : wirePlan(day.plan as Wire),
    })),
  };
}

/** Returns a child's day as `aula_connect/today/subscribe` sends it, every key told. */
export function wireToday(data: Wire): Wire {
  if (data.ended === true) return data;
  const presence = data.presence as Wire | null | undefined;
  return {
    vacation_requests_pending: 0,
    ...data,
    presence:
      presence === null || presence === undefined
        ? null
        : {
            check_in: null,
            check_out: null,
            planned_entry: null,
            planned_exit: null,
            exit_with: null,
            ...presence,
          },
    sick: {
      route: "aula",
      today: false,
      since: null,
      wrote_yesterday: false,
      ...(data.sick as Wire),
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
    },
    child_ids: children,
    found: Object.entries(found).map(([id, status]) => ({ child_id: Number(id), status })),
  };
}
