import { describe, expect, it } from "vitest";

import { resolveOverviewConfig } from "../../src/config/family.ts";
import { reloadSelection, rememberSender } from "../../src/core/selection.ts";
import { childDaysOf } from "../../src/core/api.ts";
import { daysKey, extraKey, rangeFor, type StoreSnapshot } from "../../src/core/store.ts";
import {
  childKey,
  type Child,
  type ChildDay,
  type VacationDay,
  type VacationRequest,
} from "../../src/core/types.ts";
import { allowing, entriesOf, familyView, senderOf } from "../../src/model/family.ts";
import { importantPageView } from "../../src/model/important-page.ts";
import { clockOf, overviewView, presenceOf, tileOf } from "../../src/model/overview.ts";
import {
  answerableDays,
  answerProblem,
  answerReady,
  deadlinePassed,
  openRequests,
  vacationProblem,
  vacationValid,
} from "../../src/model/vacation.ts";
import { REQUESTS, SECOND_ENTRY, todayOf } from "../fixtures/family.ts";
import {
  daysWith,
  NOT_READ,
  presence,
  readDay,
  sentPlan,
  todayFacts,
  type TodayTold,
} from "../fixtures/days.ts";
import type { Wire } from "../fixtures/wire.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf, noHold, snapshotOf } from "../fixtures/snapshot.ts";
import { allDay, CHILDREN, local, weekData } from "../fixtures/week.ts";
import { present } from "../fake-hass.ts";

const [IDA, OSKAR] = CHILDREN as [Child, Child];
const OPTIONS = resolveOverviewConfig({});

function withToday(snapshot: StoreSnapshot, today: (child: Child) => TodayTold): StoreSnapshot {
  const date = "2026-10-29";
  const list = snapshot.children.list ?? [];
  const children = list.map((child) => ({ ...child, ...todayFacts(today(child), date).child }));
  const days = new Map(snapshot.days);
  for (const child of children) {
    const key = daysKey(childKey(child));
    const range = days.get(key)?.range ?? rangeFor(date);
    const facts = todayFacts(today(child), date);
    const event = daysWith(snapshot.data.get(childKey(child))?.data, range, { date, facts });
    days.set(key, { range, data: childDaysOf(event, range), error: undefined, stale: false });
  }
  return { ...snapshot, children: { ...snapshot.children, list: children }, days };
}

/** A date of today with what a test tells of it, its kind a school day's. */
function today(fields: Wire = {}): ChildDay {
  return readDay("2026-10-29", { kind: "school", ...fields });
}

describe("the family", () => {
  it("shows each child once, with every entry it is in and its day", () => {
    const item = scenarioNamed("thu-1000");
    const base = snapshotOf(item);
    const snapshot = withToday(
      { ...base, children: { ...base.children, list: [...CHILDREN, ...SECOND_ENTRY] } },
      todayOf,
    );
    const view = familyView(snapshot, [], "2026-10-29");
    expect(view.children.map((family) => [family.child.child_id, family.entries.length])).toEqual([
      [1001, 2],
      [1002, 2],
    ]);
    expect(view.children[0]?.child.vacation_requests_pending).toBe(0);
    expect(view.children[0]?.today?.presence.state).toBe("present");
    expect(view.size).toBe(3);
    expect(familyView(snapshotOf(item), [1002, 4004], "2026-10-29")).toMatchObject({
      children: [{ child: OSKAR, today: { date: "2026-10-29" }, error: undefined }],
      missing: [4004],
    });
    const empty = {
      ...snapshotOf(item),
      children: { list: undefined, error: undefined, refreshing: false },
    };
    expect(familyView(empty, [], "2026-10-29").children).toEqual([]);
  });

  it("acts as the guardian named, else the one acted as last, else the first", () => {
    const entries = entriesOf([...CHILDREN, ...SECOND_ENTRY], 1001);
    const family = { child: IDA, entries };
    expect(senderOf(family, "Peter Testesen", "vacations").entry_id).toBe("entry-b");
    expect(senderOf(family, undefined, "vacations").entry_id).toBe("entry-a");
    rememberSender(1001, "entry-b");
    expect(senderOf(family, "Nobody", "vacations").entry_id).toBe("entry-b");
    expect(senderOf({ child: IDA, entries: [] }, undefined, "vacations")).toBe(IDA);
    reloadSelection();
  });

  it("acts from an entry that allows the change, where any does", () => {
    const [lise, peter] = entriesOf([...CHILDREN, ...SECOND_ENTRY], 1001) as [Child, Child];
    const family = { child: IDA, entries: [{ ...lise, allowed: [] }, peter] };
    expect(allowing(family, "messages")).toEqual([peter]);
    expect(senderOf(family, "Lise Testesen", "messages")).toBe(peter);
    expect(allowing({ entries: [{ ...lise, allowed: ["vacations"] }] }, "messages")).toEqual([]);
    const none = {
      child: IDA,
      entries: [
        { ...lise, allowed: [] },
        { ...peter, allowed: [] },
      ],
    };
    expect(senderOf(none, "Peter Testesen", "messages").entry_id).toBe("entry-b");
  });
});

describe("a child's presence", () => {
  const item = scenarioNamed("thu-1000");
  const ctx = contextOf(item);
  const hours = { start: local("2026-10-29", "08:00"), end: local("2026-10-29", "12:55") };
  const after = contextOf(scenarioNamed("thu-1530"));

  it("reads a time of day in the time zone", () => {
    expect(clockOf(hours.end, ctx.zone)).toBe("12:55");
    expect(clockOf("later", ctx.zone)).toBe("00:00");
  });

  it.each<[string, Wire | undefined, object | undefined]>([
    ["nothing without the date", undefined, undefined],
    ["nothing where nothing is read", { presence: NOT_READ }, undefined],
    [
      "gone home",
      { presence: presence("gone", { check_in: "07:05", check_out: "14:10" }) },
      { kind: "home", key: "presenceGone", time: "14:10" },
    ],
    [
      "late once the time it was to come has passed",
      { presence: presence("not_arrived"), planned: sentPlan({ entry: "07:45" }) },
      { kind: "late", key: "presenceNotIn" },
    ],
    ["nothing while it is not yet late", { presence: presence("not_arrived") }, undefined],
    ["nothing while it is upcoming", { presence: presence("upcoming") }, undefined],
    ["sick", { presence: presence("sick") }, { kind: "sick", key: "presenceSick" }],
    ["absent", { presence: presence("absent") }, { kind: "away", key: "presenceAbsent" }],
    ["on vacation", { presence: presence("vacation") }, { kind: "away", key: "presenceVacation" }],
    [
      "here since it came",
      { presence: presence("present", { check_in: "07:05" }) },
      { kind: "here", key: "presenceArrived", time: "07:05" },
    ],
    ["on a trip", { presence: presence("field_trip") }, { kind: "away", key: "presenceTrip" }],
    ["sleeping", { presence: presence("sleeping") }, { kind: "here", key: "presenceSleeping" }],
    [
      "at an activity",
      { presence: presence("spare_time_activity") },
      { kind: "away", key: "presenceActivity" },
    ],
    [
      "placed elsewhere",
      { presence: presence("physical_placement") },
      { kind: "here", key: "presencePlacement" },
    ],
    [
      "nothing for a state it does not know, whatever times it has",
      { presence: presence("unknown", { check_in: "07:10" }) },
      undefined,
    ],
    [
      "gone home without a time",
      { presence: presence("gone") },
      { kind: "home", key: "presenceLeft", time: undefined },
    ],
  ])("is %s", (_name, fields, expected) => {
    const found = presenceOf(fields === undefined ? undefined : today(fields), ctx);
    if (expected === undefined) expect(found).toBeUndefined();
    else expect(found).toMatchObject(expected);
  });

  it("is not gone home while Aula Connect says it is expected, a time it went or not", () => {
    const coming = today({
      presence: presence("not_arrived", { check_out: "14:10" }),
      planned: sentPlan({ entry: "07:45" }),
    });
    expect(presenceOf(coming, ctx)).toMatchObject({ kind: "late" });
    expect(tileOf(coming, undefined, ctx)).toMatchObject({ phase: "coming" });
  });

  it("is late only once the time it was to come has passed, and until today is over", () => {
    const early = contextOf(scenarioNamed("thu-0715"));
    const coming = today({
      presence: presence("not_arrived"),
      planned: sentPlan({ entry: "07:45" }),
    });
    expect(presenceOf(coming, early)).toBeUndefined();
    expect(presenceOf(coming, ctx)).toMatchObject({ kind: "late" });
    expect(presenceOf(coming, ctx, true)).toBeUndefined();
    expect(presenceOf(today({ presence: presence("present") }), after)).toMatchObject({
      kind: "here",
      key: "presenceHere",
      time: undefined,
    });
  });

  it("asks about a child sick the last date it attended while it is still expected today", () => {
    const sick = readDay("2026-10-28", { kind: "school", presence: presence("sick") });
    const expected = today({ presence: presence("not_arrived") });
    expect(presenceOf(expected, ctx, false, sick)).toMatchObject({ kind: "ask" });
    expect(presenceOf(today({ presence: NOT_READ }), ctx, false, sick)).toMatchObject({
      kind: "ask",
    });
    expect(presenceOf(expected, ctx, true, sick)).toBeUndefined();
    expect(presenceOf(today({ presence: presence("present") }), ctx, false, sick)).toMatchObject({
      kind: "here",
    });
  });
});

describe("did_not_come_is_worded_from_state", () => {
  it("says a child did not come where Aula Connect says so, never from its times", () => {
    const ctx = contextOf(scenarioNamed("thu-1530"));
    const past = readDay("2026-10-28", { kind: "school", presence: presence("did_not_come") });
    expect(presenceOf(past, ctx)).toMatchObject({ kind: "away", key: "presenceDidNotCome" });
    const notRead = readDay("2026-10-28", { kind: "school", presence: NOT_READ });
    expect(presenceOf(notRead, ctx)).toBeUndefined();
  });
});

describe("a child's tile", () => {
  const ctx = contextOf(scenarioNamed("thu-1000"));

  it("waits for a child to come, marking the clock late once its time has passed", () => {
    const coming = today({
      presence: presence("not_arrived"),
      planned: sentPlan({ entry: "07:45" }),
    });
    const tile = tileOf(coming, undefined, ctx);
    expect(tile).toMatchObject({ phase: "coming", entry: "07:45" });
    expect(tile.mark).toEqual({ time: "07:45", kind: "late" });
    const early = contextOf(scenarioNamed("thu-0715"));
    expect(tileOf(coming, undefined, early).mark).toEqual({ time: "07:45", kind: "due" });
  });

  it("waits for a child there to go home by its plan, marking when", () => {
    const there = today({
      presence: presence("present", { check_in: "07:05" }),
      planned: sentPlan({ exit: "16:00" }),
    });
    expect(tileOf(there, undefined, ctx)).toMatchObject({
      phase: "here",
      exit: "16:00",
      mark: { time: "16:00", kind: "home" },
    });
    expect(tileOf(today({ presence: presence("present") }), undefined, ctx).mark).toBeUndefined();
  });

  it("tells no time to come or go or plan on a date the child is off, and the closure's name", () => {
    const closed = today({
      kind: "closed",
      institution: {
        open: false,
        hours: null,
        closure: { reason: "closed_period", name: "Juleferie", start: null, end: null },
      },
      planned: sentPlan({ entry: "08:00", exit: "16:00" }),
    });
    expect(tileOf(closed, undefined, ctx)).toMatchObject({
      off: "closed",
      closure: "Juleferie",
      plan: null,
      entry: undefined,
      exit: undefined,
      mark: undefined,
    });
    expect(tileOf(today({ kind: "vacation" }), undefined, ctx)).toMatchObject({
      off: "vacation",
      closure: null,
    });
  });

  it("says when the institution closes, and whether its hours are changed for the date", () => {
    const hours = (kind: string) =>
      today({
        institution: { open: true, hours: { open: "06:30", close: "13:00", kind }, closure: null },
      });
    expect(tileOf(hours("specific"), undefined, ctx)).toMatchObject({
      close: "13:00",
      changed: true,
    });
    expect(tileOf(hours("general"), undefined, ctx)).toMatchObject({
      close: "13:00",
      changed: false,
    });
  });

  it("says how long a child gone home was there, and marks nothing", () => {
    const gone = today({ presence: presence("gone", { check_in: "07:32", check_out: "14:47" }) });
    expect(tileOf(gone, undefined, ctx)).toMatchObject({
      phase: "gone",
      stayed: 435,
      mark: undefined,
    });
    expect(tileOf(today({ presence: presence("gone") }), undefined, ctx).stayed).toBeUndefined();
  });

  it("marks no clock on another date", () => {
    const tomorrow = readDay("2026-10-30", {
      kind: "school",
      presence: presence("upcoming"),
      planned: sentPlan({ entry: "08:00" }),
    });
    expect(tileOf(tomorrow, undefined, ctx)).toMatchObject({
      phase: "coming",
      entry: "08:00",
      mark: undefined,
    });
    expect(tileOf(undefined, undefined, ctx)).toMatchObject({ phase: "coming", plan: null });
  });
});

describe("the overview", () => {
  it("counts only the important notes not yet ticked done", () => {
    const item = scenarioNamed("thu-1000");
    const ticked = {
      ...item,
      data: (child: Child) => {
        const data = item.data(child);
        return { ...data, tasks: data.tasks.map((task) => ({ ...task, done: true })) };
      },
    };
    const view = overviewView(
      withToday(snapshotOf(ticked), todayOf),
      OPTIONS,
      contextOf(item),
      noHold,
    );
    expect(view.importantSoon).toBe(0);
  });

  it("shows each child's day, its important notes from it, and what is coming the next week", () => {
    const item = scenarioNamed("thu-1000");
    const view = overviewView(
      withToday(snapshotOf(item), todayOf),
      OPTIONS,
      contextOf(item),
      noHold,
    );
    expect(view.sameDay).toBe("2026-10-29");
    expect(view.importantSoon).toBe(8);
    expect(view.size).toBe(17);
    expect(
      view.children.map((child) => [child.child.first_name, child.important.map((due) => due.day)]),
    ).toEqual([
      ["Ida", ["2026-10-29", "2026-10-30", "2026-10-30", "2026-11-02", "2026-11-03", "2026-11-04"]],
      ["Oskar", ["2026-11-02", "2026-11-04"]],
    ]);
    expect(view.children[0]?.presence).toMatchObject({ kind: "here", time: "07:05" });
    expect(view.children[1]?.presence).toMatchObject({ kind: "late" });
    expect(view.children[0]?.tile).toMatchObject({ phase: "here", exit: "15:30" });
    expect(view.children[0]?.content?.view.day).toBe("2026-10-29");
    expect(
      view.coming.map((coming) => [
        coming.day,
        coming.kind === "event" ? coming.event.title : coming.name,
        coming.children.map((child) => child.first_name),
      ]),
    ).toEqual([
      ["2026-10-30", "Skolefoto", ["Ida", "Oskar"]],
      ["2026-10-30", "Alma", ["Ida"]],
      ["2026-10-31", "Loppemarked i skolegården", ["Ida", "Oskar"]],
      ["2026-11-03", "Forældremøde 3.B", ["Ida"]],
      ["2026-11-04", "Karla", ["Oskar"]],
    ]);
  });

  it("has no shared day when the children's days differ, and nothing while they load", () => {
    const item = scenarioNamed("thu-1530");
    const gone = withToday(snapshotOf(item), () => ({
      presence: { status: "checked_out", check_in: "07:50", check_out: "14:35" },
    }));
    // Oskar has no school on Friday, so the children's next days differ.
    const oskar = daysKey(childKey(OSKAR));
    const told = present(gone.days.get(oskar));
    const days = present(told.data).days.map((day) =>
      day.date === "2026-10-30" ? { ...day, kind: "no_school" as const, attends: false } : day,
    );
    const snapshot = {
      ...gone,
      days: new Map(gone.days).set(oskar, { ...told, data: { ...present(told.data), days } }),
    };
    expect(overviewView(snapshot, OPTIONS, contextOf(item), noHold).sameDay).toBeUndefined();
    const [first] = snapshot.data.keys();
    const loading = {
      ...snapshot,
      data: new Map([...snapshot.data].slice(0, 1)),
      days: new Map([...snapshot.days].filter(([key]) => key.startsWith(`${String(first)}#`))),
    };
    const view = overviewView(loading, OPTIONS, contextOf(item), noHold);
    expect(view.children[1]).toMatchObject({
      content: undefined,
      today: undefined,
      presence: undefined,
    });
  });

  it("browses to this week's Sunday where no date after it is attended", () => {
    const item = scenarioNamed("thu-1000");
    const snapshot = withToday(snapshotOf(item), todayOf);
    const days = new Map(
      [...snapshot.days].map(([key, told]) => [
        key,
        {
          ...told,
          data: {
            ...present(told.data),
            days: present(told.data).days.map((day) =>
              day.date > "2026-11-01" ? { ...day, kind: "vacation" as const, attends: false } : day,
            ),
          },
        },
      ]),
    );
    const view = overviewView({ ...snapshot, days }, OPTIONS, contextOf(item), noHold);
    expect(view.browse?.days.at(-1)).toBe("2026-10-31");
    expect(view.browse?.days.every((day) => day <= "2026-11-01")).toBe(true);
  });

  it("shows an event of several days once, on its first day in the week", () => {
    const item = scenarioNamed("thu-1000");
    const snapshot = snapshotOf(item, [IDA]);
    const camp = allDay("camp", "Lejrskole", "event", "2026-10-30", "2026-11-02");
    const data = new Map(
      [...snapshot.data].map(([key, entry]) => [
        key,
        {
          ...entry,
          data: { ...present(entry.data), events: [...present(entry.data).events, camp] },
        },
      ]),
    );
    const view = overviewView(
      { ...snapshot, data },
      { ...OPTIONS, children: [1001] },
      contextOf(item),
      noHold,
    );
    expect(
      view.coming.filter((coming) => coming.kind === "event" && coming.event.title === "Lejrskole"),
    ).toMatchObject([{ day: "2026-10-30", children: [IDA] }]);
  });

  it("has no school hours today on a day beyond the children's days", () => {
    const item = scenarioNamed("thu-1000");
    const view = overviewView(
      snapshotOf(item),
      OPTIONS,
      contextOf(scenarioNamed("holiday")),
      noHold,
    );
    expect(view.children[0]?.hoursToday).toBeUndefined();
  });

  it("shows nobody before the children are listed", () => {
    const snapshot = snapshotOf(scenarioNamed("thu-1000"));
    const unlisted = {
      ...snapshot,
      children: { list: undefined, error: undefined, refreshing: true },
    };
    expect(
      overviewView(unlisted, OPTIONS, contextOf(scenarioNamed("thu-1000")), noHold).children,
    ).toEqual([]);
  });

  it("leaves birthdays out without a week plan", () => {
    const item = scenarioNamed("thu-1000");
    const snapshot = snapshotOf(item);
    const noPlan = {
      ...snapshot,
      data: new Map(
        [...snapshot.data].map(([key, entry]) => [
          key,
          { ...entry, data: { ...present(entry.data), week_plan: false } },
        ]),
      ),
    };
    const view = overviewView(noPlan, OPTIONS, contextOf(item), noHold);
    expect(view.coming.every((coming) => coming.kind === "event")).toBe(true);
    expect(view.importantSoon).toBe(0);
  });
});

describe("the Important page", () => {
  const item = scenarioNamed("thu-1000");
  const ctx = contextOf(item);

  it("folds this week's days before today, and names a child with nothing more due", () => {
    const view = importantPageView(snapshotOf(item), OPTIONS, ctx, noHold, 0);
    expect(view).toMatchObject({
      week: "2026-10-26",
      number: 44,
      offset: 0,
      loading: false,
      size: 11,
    });
    expect(view.earlier.map((entry) => [entry.child.first_name, entry.day])).toEqual([
      ["Ida", "2026-10-27"],
      ["Ida", "2026-10-28"],
      ["Oskar", "2026-10-27"],
    ]);
    expect(view.days.map((day) => [day.day, day.items.length])).toEqual([
      ["2026-10-29", 1],
      ["2026-10-30", 2],
    ]);
    expect(view.none).toEqual([OSKAR]);
  });

  it("shows every day of another week in the store's range", () => {
    const view = importantPageView(snapshotOf(item), OPTIONS, ctx, noHold, 1);
    expect(view.earlier).toEqual([]);
    expect(view.days.map((day) => day.day)).toEqual(
      ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-06"].filter((day) =>
        view.days.some((shown) => shown.day === day),
      ),
    );
    expect(view.days[0]?.day).toBe("2026-11-02");
  });

  it("waits for a week beyond the store's range, or says why it cannot have it", () => {
    const snapshot = snapshotOf(item);
    expect(importantPageView(snapshot, OPTIONS, ctx, noHold, 2)).toMatchObject({
      loading: true,
      days: [],
    });
    const days = { start: "2026-11-09", end: "2026-11-16" };
    const error = new Error("down");
    const failed: StoreSnapshot = {
      ...snapshot,
      data: new Map([
        ...snapshot.data,
        [extraKey(childKey(IDA), days), { range: days, data: undefined, error, stale: false }],
        [
          extraKey(childKey(OSKAR), days),
          { range: days, data: weekData("2026-11-09"), error: undefined, stale: false },
        ],
      ]),
    };
    const view = importantPageView(failed, OPTIONS, ctx, noHold, 2);
    expect(view).toMatchObject({ loading: false, error, week: "2026-11-09", number: 46 });
    expect(view.days.length).toBeGreaterThan(0);
  });

  it("waits for this week's data, or says why it cannot have it", () => {
    const snapshot = snapshotOf(item);
    const loading = { ...snapshot, data: new Map() };
    expect(importantPageView(loading, OPTIONS, ctx, noHold, 0)).toMatchObject({ loading: true });
    const error = new Error("down");
    const failed = {
      ...snapshot,
      data: new Map(
        [...snapshot.data].map(([key, entry]) => [key, { ...entry, data: undefined, error }]),
      ),
    };
    expect(importantPageView(failed, OPTIONS, ctx, noHold, 0)).toMatchObject({
      loading: false,
      error,
    });
  });

  it("has nothing important without a week plan", () => {
    const snapshot = snapshotOf(item);
    const noPlan = {
      ...snapshot,
      data: new Map(
        [...snapshot.data].map(([key, entry]) => [
          key,
          { ...entry, data: { ...present(entry.data), week_plan: false } },
        ]),
      ),
    };
    expect(importantPageView(noPlan, OPTIONS, ctx, noHold, 0).none).toEqual([IDA, OSKAR]);
  });
});

describe("vacations and vacation requests", () => {
  const requests = REQUESTS.vacation_requests as VacationRequest[];
  const [christmas, winter] = requests as [VacationRequest, VacationRequest];

  it("keeps the requests that can still be answered, those awaiting an answer first", () => {
    expect(openRequests([winter, christmas], "2026-10-29")).toEqual([christmas, winter]);
    expect(openRequests(requests, "2026-11-21")).toEqual([christmas, winter]);
    const over = { ...winter, end: "2026-10-01" };
    const closed = { ...winter, deadline: "2026-11-01" };
    expect(openRequests([over, closed], "2026-11-02")).toEqual([]);
    expect(openRequests([{ ...christmas, start: "2026-12-22" }, christmas], "2026-10-29")[0]).toBe(
      christmas,
    );
  });

  it("tells whether the deadline has passed", () => {
    expect(deadlinePassed(christmas, "2026-11-20")).toBe(false);
    expect(deadlinePassed(christmas, "2026-11-21")).toBe(true);
    expect(deadlinePassed(winter, "2027-03-01")).toBe(false);
  });

  it("is whole when every day is answered, with times where asked for", () => {
    const day = { date: "2026-12-21", is_coming: true, entry: "08:00", exit: "15:00" };
    expect(answerReady([], false, "2026-12-01")).toBe(false);
    expect(answerReady([{ ...day, is_coming: null }], false, "2026-12-01")).toBe(false);
    expect(answerReady([{ ...day, entry: null }], false, "2026-12-01")).toBe(true);
    expect(answerReady([{ ...day, is_coming: false, entry: null }], true, "2026-12-01")).toBe(true);
    expect(answerReady([day], true, "2026-12-01")).toBe(true);
    expect(answerReady([{ ...day, exit: "07:00" }], true, "2026-12-01")).toBe(false);
    expect(answerReady([{ ...day, exit: null }], true, "2026-12-01")).toBe(false);
    expect(answerReady([{ ...day, entry: "8" }], true, "2026-12-01")).toBe(false);
  });

  it("says why an answer is not whole: a day unanswered, then a time missing, then leaving before coming", () => {
    const day = { date: "2026-12-21", is_coming: true, entry: "08:00", exit: "15:00" };
    const late = { ...day, exit: "07:00" };
    const timeless = { ...day, date: "2026-12-22", entry: null };
    const open = { ...day, date: "2026-12-23", is_coming: null };
    const problem = (days: VacationDay[], times = true): string | undefined =>
      answerProblem(days, times, "2026-12-01");
    expect(problem([day, { ...day, is_coming: false, entry: null }])).toBeUndefined();
    expect(problem([late, timeless, open])).toBe("unanswered");
    expect(problem([late, timeless])).toBe("times");
    expect(problem([day, late])).toBe("order");
    expect(problem([{ ...day, exit: "08:00" }])).toBe("order");
    expect(problem([late, timeless], false)).toBeUndefined();
    expect(answerProblem([open], true, "2026-12-24")).toBeUndefined();
  });

  it("answers only the days from today", () => {
    const days = [
      { date: "2026-12-01", is_coming: null, entry: null, exit: null },
      { date: "2026-12-02", is_coming: false, entry: null, exit: null },
    ];
    expect(answerableDays(days, "2026-12-02")).toEqual([days[1]]);
    expect(answerReady(days, false, "2026-12-02")).toBe(true);
    expect(answerReady(days, false, "2026-12-03")).toBe(false);
  });

  it("registers a vacation from today, within a year", () => {
    expect(vacationValid("2026-10-29", "2026-10-29", "2026-10-29")).toBe(true);
    expect(vacationValid("2026-10-28", "2026-10-29", "2026-10-29")).toBe(false);
    expect(vacationValid("2026-11-02", "2026-11-01", "2026-10-29")).toBe(false);
    expect(vacationValid("2026-11-02", "2027-10-30", "2026-10-29")).toBe(false);
    expect(vacationValid("", "2026-11-01", "2026-10-29")).toBe(false);
    expect(vacationProblem("2026-10-28", "2026-10-29", "2026-10-29")).toBe("past");
    expect(vacationProblem("2026-11-02", "2026-11-01", "2026-10-29")).toBe("order");
    expect(vacationProblem("2026-11-02", "2027-10-30", "2026-10-29")).toBe("ahead");
    expect(vacationProblem("2026-11-02", "2026-11-03", "2026-10-29")).toBeUndefined();
    expect(vacationProblem("", "2026-11-01", "2026-10-29")).toBeUndefined();
    expect(vacationValid("2026-11-02", "2026-11-31", "2026-10-29")).toBe(false);
  });
});
