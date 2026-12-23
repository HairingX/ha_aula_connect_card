/**
 * A child's dates as `aula_connect/day/subscribe` sends them, made up: every fact told, and the
 * kind of each date worked out from a made-up week as the tests need it. All made up.
 *
 * @packageDocumentation
 */

import { childDaysOf } from "../../src/core/api.ts";
import { addDays, dayOf, daysBetween, isWeekend } from "../../src/core/dates.ts";
import type { Child, ChildDay, DayRange, WeekData } from "../../src/core/types.ts";
import type { ChildDays } from "../../src/model/facts.ts";
import { wireList, wirePerson, wirePlans, type Wire } from "./wire.ts";
import { ZONE } from "./week.ts";

/** A presence nothing was read of. */
export const NOT_READ: Wire = {
  state: null,
  phase: null,
  since: null,
  check_in: null,
  check_out: null,
  location: null,
  comment: null,
};

/** The presence of a date the child is off. */
export const NO_PRESENCE: Wire = { ...NOT_READ, state: "off", phase: "none" };

/** The phase of each state, as Aula Connect tells it. */
export const PHASES: Readonly<Record<string, string>> = {
  upcoming: "expected",
  not_arrived: "expected",
  present: "in_care",
  sleeping: "in_care",
  field_trip: "in_care",
  spare_time_activity: "in_care",
  physical_placement: "in_care",
  gone: "gone",
  sick: "not_coming",
  absent: "not_coming",
  vacation: "not_coming",
  did_not_come: "not_coming",
  off: "none",
  not_registered: "none",
  unknown: "unknown",
};

/** Returns a presence in `state`, its phase as Aula Connect tells it, with what else is told. */
export function presence(state: string, fields: Wire = {}): Wire {
  return { ...NOT_READ, state, phase: PHASES[state] ?? null, ...fields };
}

/** Returns a plan as Aula Connect sends it, every key told. */
export function sentPlan(fields: Wire = {}): Wire {
  return {
    id: null,
    entry: null,
    exit: null,
    leaves_by: null,
    exit_type: null,
    exit_with: null,
    self_decider: null,
    spare_time: null,
    comment: null,
    outside_opening_hours: false,
    series: null,
    ...fields,
  };
}

const ATTENDING = new Set(["school", "open", "weekday"]);

/** Returns whether a child attends a date of the kind told, as Aula Connect tells it. */
function attendsOf(kind: unknown): boolean | null {
  return typeof kind !== "string" || kind === "unknown" ? null : ATTENDING.has(kind);
}

/**
 * Returns whether the child's school holds lessons on a date of the kind told; not known on a
 * vacation, which tells nothing of the class.
 */
function schoolDayOf(kind: unknown): boolean | null {
  if (kind === "school") return true;
  return kind === "weekend" || kind === "holiday" || kind === "no_school" ? false : null;
}

// The runs of days off a test tells as they are, never worked out again from the dates beside them.
const TOLD_RUNS = new WeakSet<object>();

/** Returns a run of days off a test tells of a date, kept as told beside any other date. */
export function toldRun(run: {
  start: string | null;
  end: string | null;
  weekend: boolean | null;
  name: string | null;
}): Wire {
  const told = { ...run };
  TOLD_RUNS.add(told);
  return told;
}

// A date alone: a run of its own, neither of its bounds known.
function aloneRun(date: string, attends: boolean | null): Wire | null {
  if (attends !== false) return null;
  return { start: null, end: null, weekend: isWeekend(date) ? null : false, name: null };
}

// The name covering most of a run's dates, as Aula Connect names it: ties go to the one covering
// the earliest date, then a closed period before a holiday, then the text.
function runName(run: readonly Wire[]): string | null {
  const named = new Map<string, { count: number; first: string; rank: number; text: string }>();
  for (const day of run) {
    const closure = (day.institution as Wire | undefined)?.closure as Wire | null | undefined;
    const names: [string, number][] = [];
    if (closure?.reason === "closed_period" && typeof closure.name === "string")
      names.push([closure.name.trim(), 0]);
    const holiday = day.holiday as Wire | null | undefined;
    if (typeof holiday?.title === "string") names.push([holiday.title.trim(), 1]);
    for (const [text, rank] of names) {
      if (text === "") continue;
      const key = `${String(rank)}|${text}`;
      const known = named.get(key);
      if (known) known.count++;
      else named.set(key, { count: 1, first: String(day.date), rank, text });
    }
  }
  const [best] = [...named.values()].sort(
    (a, b) =>
      b.count - a.count ||
      a.first.localeCompare(b.first) ||
      a.rank - b.rank ||
      a.text.localeCompare(b.text),
  );
  return best?.text ?? null;
}

/**
 * Returns consecutive dates with the run of days off each is in, as Aula Connect works it out of
 * their `attends`: a bound is known where the date beside the run is attended, and a run told
 * stays as told.
 */
export function withRuns(days: readonly Wire[]): Wire[] {
  const result = days.map((day) => ({ ...day }));
  for (let first = 0; first < result.length; first++) {
    if (result[first]?.attends !== false) continue;
    let last = first;
    while (result[last + 1]?.attends === false) last++;
    const run = result.slice(first, last + 1);
    const start = result[first - 1]?.attends === true ? String(result[first]?.date) : null;
    const end = result[last + 1]?.attends === true ? String(result[last + 1]?.date) : null;
    const weekday = run.some((day) => !isWeekend(String(day.date)));
    const made = {
      start,
      end,
      weekend: weekday ? false : start !== null && end !== null ? true : null,
      name: runName(run),
    };
    for (const day of run) {
      const told = day.days_off;
      if (!(typeof told === "object" && told !== null && TOLD_RUNS.has(told))) day.days_off = made;
    }
    first = last;
  }
  return result;
}

// The events that are no school: holidays, and the registration of a child's vacation.
const NOT_SCHOOL = ["holiday", "presence_holiday", "vacation_registration"];

/**
 * Returns a date of a child as Aula Connect sends it: nothing read but what `fields` tell, its
 * `attends` following its `kind`; given a function, a date it says the child attends is a school
 * day, one it says it does not a weekend's or one without school, and one it cannot say not known.
 */
export function childDay(
  date: string,
  fields: Wire | ((date: string) => boolean | null) = {},
): Wire {
  const told: Wire =
    typeof fields === "function"
      ? {
          kind: ((attends) =>
            attends === null
              ? null
              : attends
                ? "school"
                : isWeekend(date)
                  ? "weekend"
                  : "no_school")(fields(date)),
        }
      : fields;
  const kind = told.kind === undefined ? null : told.kind;
  return {
    date,
    kind,
    attends: attendsOf(kind),
    school_day: schoolDayOf(kind),
    days_off: aloneRun(date, attendsOf(kind)),
    institution: { open: null, hours: null, closure: null },
    holiday: null,
    vacation: null,
    school: null,
    planned: null,
    presence: NOT_READ,
    wrote: false,
    ...told,
  };
}

/** Returns what a range of dates sends, each made by `day`. */
export function daysEvent(range: DayRange, day: (date: string) => Wire): Wire {
  const count = Math.max(0, daysBetween(range.start, range.end));
  return {
    start: range.start,
    end: range.end,
    days: withRuns(Array.from({ length: count }, (_, index) => day(addDays(range.start, index)))),
  };
}

/**
 * Returns a child's dates of a range as Aula Connect would tell them of a made-up week: a date with
 * lessons is a school day, its lessons counted, as is a weekday with a week plan's note or an event
 * at school; a holiday the calendar has all day, a weekend, and another weekday where the child has
 * lessons, are not; a weekday of a child without lessons is a weekday. `more` tells what else a
 * date has, by its date.
 */
export function weekDays(
  data: WeekData | undefined,
  range: DayRange,
  more: (date: string) => Wire = () => ({}),
): Wire {
  const timetable = (data?.lessons?.length ?? 0) > 0;
  // Each lesson's date is worked out once, as a range may span many weeks.
  const dated = (data?.lessons ?? []).map((lesson) => ({
    lesson,
    date: dayOf(new Date(lesson.start), ZONE),
  }));
  return daysEvent(range, (date) => {
    const lessons = dated
      .filter((each) => each.date === date)
      .map((each) => each.lesson)
      .sort((a, b) => a.start.localeCompare(b.start));
    const holiday = (data?.events ?? []).find(
      (event) =>
        event.all_day &&
        ["holiday", "presence_holiday"].includes(event.type) &&
        event.start <= date &&
        date < event.end,
    );
    const known = data !== undefined && data.start <= date && date < data.end;
    const atSchool =
      (data?.tasks ?? []).some((task) => task.date === date) ||
      (data?.events ?? []).some(
        (event) =>
          !NOT_SCHOOL.includes(event.type) &&
          event.start.slice(0, 10) <= date &&
          date <= (event.all_day ? addDays(event.end.slice(0, 10), -1) : event.end.slice(0, 10)),
      );
    const kind = !known
      ? null
      : lessons.length > 0
        ? "school"
        : isWeekend(date)
          ? "weekend"
          : holiday
            ? "holiday"
            : !timetable
              ? "weekday"
              : atSchool
                ? "school"
                : "no_school";
    return childDay(date, {
      kind,
      holiday:
        holiday && typeof holiday.id === "number"
          ? { event_id: holiday.id, title: holiday.title }
          : null,
      school: known
        ? {
            lessons: lessons.length,
            cancelled: 0,
            unknown: 0,
            start: lessons[0]?.start ?? null,
            end: lessons.at(-1)?.end ?? null,
          }
        : null,
      ...more(date),
    });
  });
}

/** What a test tells of a child's today: its presence, its sickness and its requests waiting. */
export interface TodayTold {
  /** The presence: Aula's status, the times the child came and went and was planned to. */
  readonly presence?: Wire | null;
  /** The sickness: its route, whether the child is sick today, since when, and what was written. */
  readonly sick?: Wire;
  /** How many vacation requests wait for an answer, null where it could not be read. */
  readonly vacation_requests_pending?: number | null;
}

/** What a test's today tells, as Aula Connect tells it apart. */
export interface TodayFacts {
  /** What the child carries: its sick route and report, and its requests waiting. */
  readonly child: Partial<Child>;
  /** What today's date tells. */
  readonly today: Wire;
  /** What the last date attended before today tells. */
  readonly before: Wire;
}

// Aula's statuses of a child, as the states Aula Connect tells.
const STATES: Readonly<Record<string, string>> = {
  present: "present",
  checked_out: "gone",
  sick: "sick",
  reported_absent: "absent",
  field_trip: "field_trip",
  sleeping: "sleeping",
  spare_time_activity: "spare_time_activity",
};

/** Returns what a test tells of a child's today as the facts Aula Connect sends of it. */
export function todayFacts(told: TodayTold, date: string): TodayFacts {
  const sick = (told.sick ?? {}) as {
    route?: string | null;
    sick_today?: boolean;
    since?: string | null;
    wrote_yesterday?: boolean;
  };
  const route = sick.route === undefined ? "aula" : sick.route;
  const reported = sick.sick_today === true;
  const was = told.presence ?? null;
  const status = was === null ? null : String(was.status);
  const checkIn = (was?.check_in ?? null) as string | null;
  const checkOut = (was?.check_out ?? null) as string | null;
  // A today told without a presence is one the institution registers none of.
  const state = reported
    ? "sick"
    : status === null
      ? "not_registered"
      : status === "not_present"
        ? checkOut
          ? "gone"
          : "not_arrived"
        : (STATES[status] ?? "unknown");
  const since = sick.since ?? null;
  const entry = (was?.planned_entry ?? null) as string | null;
  const exit = (was?.planned_exit ?? null) as string | null;
  const by = (was?.exit_with ?? null) as string | null;
  return {
    child: {
      sick_route: route as Child["sick_route"],
      sick_report: {
        reported,
        can_report: !reported && route !== "none",
        cannot_report: route === "none" ? "no_route" : reported ? "already_reported" : null,
        can_undo: reported && route === "aula",
      },
      ...(told.vacation_requests_pending === undefined
        ? {}
        : { vacation_requests_pending: told.vacation_requests_pending }),
    },
    today: {
      presence: presence(state, {
        since: state === "sick" ? (since ?? date) : null,
        check_in: checkIn,
        check_out: checkOut,
      }),
      ...(entry !== null || exit !== null || by !== null
        ? {
            planned: sentPlan({
              entry,
              exit,
              leaves_by: exit,
              exit_type: by === null ? null : "picked_up_by",
              exit_with: by === null ? null : wirePerson(by),
            }),
          }
        : {}),
    },
    before: {
      ...(since !== null && !reported ? { presence: presence("sick", { since }) } : {}),
      ...(sick.wrote_yesterday === true ? { wrote: true } : {}),
    },
  };
}

/** Opening hours as a test tells them: the closed days, and each date's hours or closed. */
export interface OpeningTold {
  /** The closures by name, each `end` excluded. */
  readonly closed_days: readonly { name: string; start: string; end: string }[];
  /** The dates told, each closed or open between its hours. */
  readonly days: readonly {
    date: string;
    closed: boolean;
    open: string | null;
    close: string | null;
    /** Aula's kind of the date's hours: its general ones where not told. */
    kind?: string;
  }[];
}

/** Returns the institution on `date` as Aula Connect tells it of the opening hours a test tells. */
export function institutionOf(told: OpeningTold | undefined, date: string): Wire {
  const closure = told?.closed_days.find((each) => each.start <= date && date < each.end);
  const day = told?.days.find((each) => each.date === date);
  if (day !== undefined && "institution" in day) return day.institution as Wire;
  if (closure !== undefined)
    return {
      open: false,
      hours: null,
      closure: { reason: "closed_period", ...closure },
    };
  if (day === undefined) return { open: null, hours: null, closure: null };
  return day.closed
    ? {
        open: false,
        hours: null,
        closure: { reason: "closed_day", name: null, start: null, end: null },
      }
    : {
        open: true,
        hours: { open: day.open, close: day.close, kind: day.kind ?? "general" },
        closure: null,
      };
}

/** Returns `aula_connect/opening_hours/get`'s answer of what a test tells, as sent already where it is. */
export function wireOpening(told: unknown): unknown {
  const opening = told as OpeningTold | undefined;
  if (opening?.days === undefined || opening.days.every((day) => "institution" in day)) return told;
  return {
    closed_days: opening.closed_days,
    days: opening.days.map((day) => ({
      date: day.date,
      institution: institutionOf(opening, day.date),
    })),
  };
}

/** What else a test tells of a child's dates besides its week. */
export interface DaysTold {
  /** Today's date. */
  readonly date: string;
  /** What the test tells of today, and of the last date attended before it. */
  readonly facts?: Pick<TodayFacts, "today" | "before">;
  /** The opening hours, which tell the institution on each date. */
  readonly opening?: OpeningTold;
  /** What else a date tells, where a test tells more of it: its plan, its presence. */
  readonly told?: (date: string) => Wire | undefined;
}

/**
 * Returns a range's dates as `weekDays` makes them, each with its institution as the opening hours
 * tell it and its kind as Aula Connect works it out of that, its plan, and what `facts` tell of
 * today and of the last date attended before it.
 */
export function daysWith(data: WeekData | undefined, range: DayRange, told: DaysTold): Wire {
  const event = weekDays(data, range, (day) => {
    return {
      ...(day === told.date ? told.facts?.today : {}),
      ...told.told?.(day),
    };
  });
  const days = (event.days as Wire[]).map((day) => {
    if (told.opening === undefined) return day;
    const institution = institutionOf(told.opening, String(day.date));
    const kind =
      typeof day.kind !== "string" || ["school", "vacation", "closed"].includes(day.kind)
        ? day.kind
        : institution.closure !== null
          ? "closed"
          : institution.open === true
            ? "open"
            : day.kind;
    return {
      ...day,
      institution,
      kind,
      attends: attendsOf(kind),
      school_day: schoolDayOf(kind),
    };
  });
  const before = days.filter((day) => String(day.date) < told.date && day.attends === true).at(-1);
  return {
    ...event,
    days: withRuns(days.map((day) => (day === before ? { ...day, ...told.facts?.before } : day))),
  };
}

/** Returns a date sent with what a test tells of it besides, its `attends` following a kind told. */
export function toldDay(day: Wire, told: Wire | undefined): Wire {
  if (told === undefined) return day;
  return {
    ...day,
    ...(told.kind === undefined ? {} : { school_day: schoolDayOf(told.kind) }),
    ...told,
    ...(told.kind === undefined ? {} : { attends: attendsOf(told.kind) }),
  };
}

/**
 * Returns what each date tells by a child's coming and going as a test answers it, as Aula Connect
 * tells it of the date: closed or a vacation where it cannot be planned for it, its plan, and when
 * the child came and went on a date before `today`; a date the answer tells nothing of is
 * undefined.
 */
export function toldByPlans(
  answer: unknown,
  message: Wire,
  today: string,
): (date: string) => Wire | undefined {
  if (typeof answer !== "object" || answer === null || !Array.isArray((answer as Wire).days))
    return () => undefined;
  const kept = (answer as { days: Wire[] }).days;
  const days = wirePlans(answer as Wire, message).days as Wire[];
  return (date) => {
    const plan = days.find((day) => day.date === date)?.plan;
    const came = kept.find((day) => day.date === date)?.presence as
      { check_in: string | null; check_out: string | null } | null | undefined;
    const locked = kept.find((day) => day.date === date)?.locked;
    const fields: Wire = {
      ...(locked === "closed" || locked === "vacation" ? { kind: locked } : {}),
      ...(plan === null || plan === undefined ? {} : { planned: plan }),
      ...(came === undefined || date >= today
        ? {}
        : {
            presence:
              came === null
                ? NOT_READ
                : presence(came.check_out ? "gone" : "present", {
                    check_in: came.check_in,
                    check_out: came.check_out,
                  }),
          }),
    };
    return Object.keys(fields).length === 0 ? undefined : fields;
  };
}

/** Returns a range's dates as the cards read them, by date, from what Aula Connect sends. */
export function datesOf(event: Wire): ChildDays {
  const read = childDaysOf(event, { start: String(event.start), end: String(event.end) });
  return new Map(read.days.map((day): [string, ChildDay] => [day.date, day]));
}

/** Returns a date as the cards read it from what Aula Connect sends of it, as `childDay` makes it. */
export function readDay(date: string, fields: Wire = {}): ChildDay {
  const day = datesOf({ start: date, end: addDays(date, 1), days: [childDay(date, fields)] }).get(
    date,
  );
  if (!day) throw new Error("not a date");
  return day;
}

/** Returns the dates of a made-up week as the cards read them, as `weekDays` makes them. */
export function weekDates(data: WeekData | undefined, range: DayRange): ChildDays {
  return datesOf(weekDays(data, range));
}

/**
 * Returns `aula_connect/sick/check`'s answer of what a test tells: whether the route knows the
 * child, at the same institution, and whether it is reported sick today.
 */
export function sickChecked(fields: Wire): Wire {
  const route = fields.route === undefined ? "aula" : fields.route;
  const found = fields.child_found !== false && fields.same_institution !== false;
  const reported = fields.sick_today === true;
  return {
    route,
    sick_report: {
      reported,
      can_report: found && !reported && route !== "none",
      cannot_report:
        route === "none"
          ? "no_route"
          : fields.child_found === false
            ? "child_not_found"
            : fields.same_institution === false
              ? "other_institution"
              : reported
                ? "already_reported"
                : null,
      can_undo: reported,
    },
  };
}

/**
 * Returns `aula_connect/vacation/list`'s answer of the vacations a test tells, as sent already
 * where they are.
 */
export function wireVacations(fields: Wire): Wire {
  return {
    ...fields,
    vacations: wireList(fields.vacations, (vacation) =>
      "source" in vacation
        ? vacation
        : {
            source: "registered",
            vacation_id: vacation.id ?? null,
            vacation_request_id: null,
            start: vacation.start,
            end: vacation.end,
            title: vacation.title ?? null,
            comment: vacation.comment ?? "",
            editable: vacation.editable ?? true,
          },
    ),
  };
}

// The runs of the dates away, each from its first date to its last, bridging only weekend dates
// not answered.
function runsOf(away: readonly string[], answered: ReadonlySet<string>): [string, string][] {
  const runs: [string, string][] = [];
  for (const date of [...away].sort()) {
    const last = runs.at(-1);
    if (last !== undefined) {
      const between: string[] = [];
      for (let day = addDays(last[1], 1); day < date; day = addDays(day, 1)) between.push(day);
      if (between.every((day) => isWeekend(day) && !answered.has(day))) {
        last[1] = date;
        continue;
      }
    }
    runs.push([date, date]);
  }
  return runs;
}

/**
 * Returns `aula_connect/vacation/list`'s answer as Aula Connect makes it of the vacations
 * registered and the vacation requests a test tells: the registrations, and each run of a
 * request's days answered not coming that no registration covers, in order of their start.
 */
export function listedVacations(registered: unknown, requests: unknown): Wire {
  const vacations = wireVacations(registered as Wire).vacations as Wire[];
  const asked = ((requests as Wire | undefined)?.vacation_requests ?? []) as Wire[];
  const requested = asked.flatMap((request) => {
    const days = (request.days ?? []) as { date: string; is_coming: boolean | null }[];
    const answered = new Set(days.map((day) => day.date));
    const away = days.filter((day) => day.is_coming === false).map((day) => day.date);
    return runsOf(away, answered)
      .map(([first, last]) => ({
        source: "request",
        vacation_id: null,
        vacation_request_id: request.id,
        start: first,
        end: addDays(last, 1),
        title: request.title ?? null,
        comment: null,
        editable: false,
      }))
      .filter(
        (run) =>
          !vacations.some((each) => String(each.start) <= run.start && run.end <= String(each.end)),
      );
  });
  return {
    vacations: [...vacations, ...requested].sort((a, b) =>
      String(a.start).localeCompare(String(b.start)),
    ),
  };
}

type Answer = (message: Record<string, unknown>) => unknown;

/**
 * Returns a test's commands with `aula_connect/vacation/list` answering as Aula Connect does, the
 * days the vacation requests are answered not coming listed with the registrations, where both are
 * answered at once.
 */
export function withRequestsListed<T extends Partial<Record<string, Answer>>>(commands: T): T {
  const list = commands["aula_connect/vacation/list"];
  const requests = commands["aula_connect/vacation_request/list"];
  if (list === undefined || requests === undefined) return commands;
  return {
    ...commands,
    "aula_connect/vacation/list": (message: Record<string, unknown>) => {
      const listed = list(message);
      let asked: unknown;
      try {
        asked = requests(message);
      } catch {
        return listed;
      }
      const sync = (value: unknown) =>
        typeof value === "object" && value !== null && !(value instanceof Promise);
      return sync(listed) && sync(asked) && Array.isArray((listed as Wire).vacations)
        ? listedVacations(listed, asked)
        : listed;
    },
  };
}
