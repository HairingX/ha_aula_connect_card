/**
 * What Aula Connect's websocket API sends, made from what the cards read: the children, a week, a
 * day, the plans and a listed change.
 *
 * @packageDocumentation
 */

import { CHANGE_RIGHTS, READ_RIGHTS } from "../../src/core/api.ts";
import { addDays, weekNumber } from "../../src/core/dates.ts";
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
    used: wireList(filled.used, (thing) => ({ last_used: "2026-10-28", ...thing })),
  };
}

/** Returns whom a way home names as Aula Connect sends it, from Aula's text alone. */
export function wirePerson(text: string): Wire {
  return { text, name: null, relation: null, group: null, kind: null, pickup_id: null, key: null };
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
    exit_with: typeof withText === "string" ? wirePerson(withText) : null,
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

/** Returns a child's plans as `aula_connect/plan/subscribe` sends them, from what the cards read. */
export function wirePlans(data: Wire, message: Wire = {}): Wire {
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
        ...rest,
        plan: day.plan === null || day.plan === undefined ? null : wirePlan(day.plan as Wire),
      };
    }),
    pickup: {
      parents: wireList(pickup.parents ?? [], (parent) => ({
        relation: null,
        key: keyOf(parent.name),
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
    },
    child_ids: children,
    found: Object.entries(found).map(([id, status]) => ({ child_id: Number(id), status })),
  };
}
