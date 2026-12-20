import { describe, expect, it } from "vitest";

import type { StoreSnapshot } from "../../src/core/store.ts";
import type { CalendarEvent } from "../../src/core/types.ts";
import { TIMETABLE_FIRST } from "../../src/model/blocks.ts";
import {
  extraWeeks,
  weekCardView,
  type WeekRow,
  type WeekViewOptions,
} from "../../src/model/week-view.ts";
import { present } from "../fake-hass.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { presence } from "../fixtures/days.ts";
import {
  contextOf,
  noHold,
  snapshotOf,
  withDay,
  withoutDays,
  withWeek,
} from "../fixtures/snapshot.ts";
import { allDay, local, weekData, without } from "../fixtures/week.ts";

const OPTIONS: WeekViewOptions = {
  children: [1001],
  subjectNames: [],
  expandAbbreviations: true,
  blocks: TIMETABLE_FIRST,
};

function weeks(id: string, options: Partial<WeekViewOptions> = {}, snapshot?: StoreSnapshot) {
  const item = scenarioNamed(id);
  const view = weekCardView(
    snapshot ?? snapshotOf(item),
    { ...OPTIONS, ...options },
    contextOf(item),
    noHold,
  );
  return view.children[0]?.weeks ?? [];
}

function shape(row: WeekRow): string {
  switch (row.kind) {
    case "earlier":
      return `earlier ${String(row.days.length)}${row.span ? ` ${row.span}` : ""}`;
    case "today":
    case "focus":
    case "day":
      return `${row.kind} ${row.row.day.slice(8)}${row.row.relation ? ` ${row.row.relation}` : ""}`;
    case "weekend":
      return `weekend ${row.days.map((day) => day.day.slice(8)).join("+")}${row.today ? " today" : ""}`;
    case "holiday":
      return `holiday ${row.event.title}${row.today ? " today" : ""}`;
  }
}

/** Returns a scenario's snapshot with Ida's data cut at `end`, or without notes from `notes`. */
function changed(id: string, change: { end?: string; notes?: string }): StoreSnapshot {
  const snapshot = snapshotOf(scenarioNamed(id));
  const key = "entry-a/1001";
  const entry = snapshot.data.get(key);
  if (!entry?.data) throw new Error("no data");
  const data = new Map(snapshot.data);
  const { notes, end } = change;
  data.set(key, {
    ...entry,
    data: {
      ...entry.data,
      end: end ?? entry.data.end,
      weeks: entry.data.weeks.map((week) =>
        notes === undefined || week.start < notes ? week : { ...week, plan: "empty" as const },
      ),
      tasks: (entry.data.tasks ?? []).filter((task) => notes === undefined || task.date < notes),
    },
  });
  return { ...snapshot, data };
}

describe("the week card", () => {
  it("folds the days before today, opens today, and closes the rest (Thursday 10:00)", () => {
    const [thisWeek, nextWeek] = weeks("thu-1000");
    expect(thisWeek?.rows.map(shape)).toEqual([
      "earlier 3",
      "focus 29 today",
      "day 30 tomorrow",
      "weekend 31",
    ]);
    expect(nextWeek?.rows.map(shape)).toEqual([
      "day 02",
      "day 03",
      "day 04",
      "day 05",
      "day 06",
      "weekend 08",
    ]);
    expect(nextWeek).toMatchObject({ number: 45, relation: 1, loading: false });
  });

  it("keeps today as a closed row with its end while school is on, once the child's day is over", () => {
    const item = scenarioNamed("thu-1200");
    const plain = snapshotOf(item);
    const [ida] = item.children;
    const snapshot = withDay(plain, present(ida), "2026-10-29", {
      presence: presence("sick", { since: "2026-10-29" }),
    });
    expect(weeks("thu-1200")[0]?.rows.map(shape)).toContain("focus 29 today");
    const [thisWeek] = weeks("thu-1200", {}, snapshot);
    expect(thisWeek?.rows.map(shape)).toEqual([
      "earlier 3",
      "today 29 today",
      "focus 30 tomorrow",
      "weekend 31",
    ]);
    const today = thisWeek?.rows[1];
    expect(today?.kind === "today" && today.ends).toBe("2026-10-29T12:55:00+01:00");
  });

  it("waits for the child's dates before it shows its weeks", () => {
    const item = scenarioNamed("thu-1930");
    const [ida] = item.children;
    expect(weeks("thu-1930", {}, withoutDays(snapshotOf(item), present(ida)))).toEqual([]);
  });

  it("folds today once it is over", () => {
    const [thisWeek] = weeks("thu-1930");
    expect(thisWeek?.rows.map(shape)).toEqual(["earlier 4", "focus 30 tomorrow", "weekend 31"]);
  });

  it("marks the weekend today while its event is on, and opens Monday next week", () => {
    const [thisWeek, nextWeek] = weeks("sat-1000");
    expect(thisWeek?.rows.map(shape)).toEqual(["earlier 5 weekdays", "weekend 31 today"]);
    expect(nextWeek?.rows[0] && shape(nextWeek.rows[0])).toBe("focus 02");
  });

  it("folds a weekend day that is over with the rest of the week", () => {
    const [thisWeek] = weeks("sun-1800");
    expect(thisWeek?.rows.map(shape)).toEqual(["earlier 6 toSaturday"]);
  });

  it("joins both weekend days with something on into one row, today first", () => {
    const [thisWeek] = weeks("sat-1000-birthday");
    expect(thisWeek?.rows.map(shape)).toEqual(["earlier 5 weekdays", "weekend 31+01 today"]);
  });

  it("opens a Saturday with a lesson as the focus day", () => {
    const [thisWeek] = weeks("sat-1000-lesson");
    expect(thisWeek?.rows.map(shape)).toEqual(["earlier 5 weekdays", "focus 31 today"]);
  });

  it("makes the days a holiday covers one row, marked when today is one of them", () => {
    const [holiday, after] = weeks("holiday");
    expect(holiday?.rows.map(shape)).toEqual(["holiday Efterårsferie today"]);
    expect(weeks("before-holiday").flatMap((week) => week.rows.map(shape))).toContain(
      "holiday Efterårsferie",
    );
    expect(after?.rows[0] && shape(after.rows[0])).toBe("focus 19");
  });

  it("is sized for its weeks of days before the data comes", () => {
    const item = scenarioNamed("thu-1010");
    const view = weekCardView(
      { ...snapshotOf(item), data: new Map() },
      OPTIONS,
      contextOf(item),
      noHold,
    );
    expect(view.size).toBe(17);
  });

  it("loads a week the data does not cover yet, rather than call its days empty", () => {
    const [thisWeek, nextWeek] = weeks("thu-1000", {}, changed("thu-1000", { end: "2026-11-02" }));
    expect(thisWeek?.loading).toBe(false);
    expect(nextWeek).toMatchObject({ loading: true, rows: [] });
  });

  it("says a later week's plan is not in Aula yet, once, and not where its open day says so", () => {
    const [, nextWeek] = weeks("thu-1000", {}, changed("thu-1000", { notes: "2026-11-02" }));
    expect(nextWeek?.notYet).toBe(45);
    const [, monday] = weeks("fri-1400-noplan");
    expect(monday?.notYet).toBeUndefined();
    const focus = monday?.rows[0];
    expect(focus?.kind === "focus" && focus.row.plan.blocks).toContainEqual({
      id: "task",
      empty: "planMissing",
    });
  });

  it("says no week's plan is not in Aula yet where the child attends none of its days", () => {
    const snapshot = changed("thu-1000", { notes: "2026-11-02" });
    const days = new Map(
      [...snapshot.days].map(([key, state]) => [
        key,
        state.data === undefined
          ? state
          : {
              ...state,
              data: {
                ...state.data,
                days: state.data.days.map((day) =>
                  day.date >= "2026-11-02" ? { ...day, attends: false } : day,
                ),
              },
            },
      ]),
    );
    const [, nextWeek] = weeks("thu-1000", {}, { ...snapshot, days });
    expect(nextWeek?.notYet).toBeUndefined();
  });

  it("shows a Saturday with a lesson as a day of its own, with its hours", () => {
    const [thisWeek] = weeks("thu-1930-satlesson");
    expect(thisWeek?.rows.map(shape)).toEqual(["earlier 4", "focus 30 tomorrow", "day 31"]);
    const saturday = thisWeek?.rows[2];
    expect(saturday?.kind === "day" && saturday.row.content.hours).toBeTruthy();
  });

  it("keeps a holiday's own dates on its first row, and the next week's days on the next", () => {
    const [first, second] = weeks("before-holiday");
    const holidays = [first, second].flatMap((week) =>
      (week?.rows ?? []).flatMap((row) =>
        row.kind === "holiday" ? [[row.first, row.last, row.whole]] : [],
      ),
    );
    expect(holidays).toEqual([
      ["2026-10-10", "2026-10-18", false],
      ["2026-10-12", "2026-10-18", true],
    ]);
  });

  it("names the days a holiday covers in its second week, up to its own last day", () => {
    const snapshot = snapshotOf(scenarioNamed("before-holiday"));
    const key = "entry-a/1001";
    const entry = snapshot.data.get(key);
    if (!entry) throw new Error("no data");
    const base = without(weekData("2026-10-05"), "2026-10-08", "2026-10-14");
    const holiday = {
      ...base,
      events: [
        ...(base.events ?? []),
        allDay("h", "Efterårsferie", "holiday", "2026-10-08", "2026-10-14"),
      ],
    };
    const [, second] = weeks(
      "before-holiday",
      {},
      withWeek(snapshot, key, present(entry.range), { data: holiday }),
    );
    const row = second?.rows.find((item) => item.kind === "holiday");
    expect(row?.kind === "holiday" && [row.first, row.last, row.whole]).toEqual([
      "2026-10-12",
      "2026-10-14",
      false,
    ]);
  });

  it("calls the days folded by their number when a Sunday is among them without its Saturday", () => {
    const snapshot = snapshotOf(scenarioNamed("sun-1800"));
    const key = "entry-a/1001";
    const entry = snapshot.data.get(key);
    if (!entry?.data) throw new Error("no data");
    const base = without(entry.data, "2026-10-31", "2026-11-01");
    const football: CalendarEvent = {
      id: "f",
      start: local("2026-11-01", "10:00"),
      end: local("2026-11-01", "12:00"),
      all_day: false,
      title: "Fodbold",
      type: "event",
      location: null,
    };
    const data = new Map(snapshot.data);
    data.set(key, { ...entry, data: { ...base, events: [...(base.events ?? []), football] } });
    const [thisWeek] = weeks("sun-1800", {}, { ...snapshot, data });
    expect(thisWeek?.rows.map(shape)[0]).toBe("earlier 6");
  });

  it("names the days a holiday covers in its second week, when not the whole week", () => {
    const [, second] = weeks("two-holidays", { children: [1002] });
    const row = second?.rows.find((item) => item.kind === "holiday");
    expect(row?.kind === "holiday" && [row.first, row.last, row.whole]).toEqual([
      "2026-10-12",
      "2026-10-18",
      true,
    ]);
  });

  it("shows a camp on its last day by when it ends", () => {
    const [thisWeek] = weeks("tue-1930-camp");
    const thursday = thisWeek?.rows.find(
      (row) => row.kind === "day" && row.row.day === "2026-11-05",
    );
    expect(thursday?.kind === "day" && thursday.row.content.timed.map((item) => item.span)).toEqual(
      ["until"],
    );
  });
});

describe("browsing", () => {
  const RANGE = { start: "2026-10-26", end: "2026-11-09" };

  it.each<[1 | 2, number, { start: string; end: string } | undefined]>([
    [2, 0, undefined],
    [2, -1, { start: "2026-10-19", end: "2026-10-26" }],
    [2, -2, { start: "2026-10-12", end: "2026-10-26" }],
    [2, 1, { start: "2026-11-09", end: "2026-11-16" }],
    [2, 2, { start: "2026-11-09", end: "2026-11-23" }],
    [1, 1, undefined],
    [1, -2, { start: "2026-10-12", end: "2026-10-19" }],
  ])(
    "asks, for %d weeks shown %d weeks away, for the days the store lacks: %j",
    (count, offset, days) => {
      expect(extraWeeks(RANGE, count, offset)).toEqual(days);
    },
  );

  const LAST = { start: "2026-10-19", end: "2026-10-26" };
  const browsed = (
    entry: Partial<{ data: ReturnType<typeof weekData>; error: unknown }>,
    options: Partial<WeekViewOptions> = {},
    offset = -1,
  ) => {
    const item = scenarioNamed("thu-1010");
    return weekCardView(
      withWeek(snapshotOf(item), "entry-a/1001", LAST, entry),
      { ...OPTIONS, ...options },
      contextOf(item),
      noHold,
      offset,
    );
  };

  it("shows a week before this one with every day a row of its own, and this week as ever", () => {
    const view = browsed({ data: { ...weekData("2026-10-19"), ...LAST } });
    const [last, current] = view.children[0]?.weeks ?? [];
    expect(last).toMatchObject({ number: 43, relation: -1, loading: false });
    expect(last?.rows.map(shape)).toEqual([
      "day 19",
      "day 20",
      "day 21",
      "day 22",
      "day 23",
      "weekend 24",
    ]);
    expect(current?.rows.map(shape)[0]).toBe("earlier 3");
    expect(view).toMatchObject({ offset: -1, numbers: [43, 44] });
  });

  it("shows a holiday that is over in a week browsed back to", () => {
    const data = { ...weekData("2026-10-19"), ...LAST };
    const holiday = without(data, "2026-10-19", "2026-10-23");
    const view = browsed({
      data: {
        ...holiday,
        events: [
          ...(holiday.events ?? []),
          allDay("h", "Efterårsferie", "holiday", "2026-10-19", "2026-10-23"),
        ],
      },
    });
    expect(view.children[0]?.weeks[0]?.rows.map(shape)[0]).toBe("holiday Efterårsferie");
  });

  it("waits for a week the store has no data for, and says why it could not be had", () => {
    expect(browsed({}).children[0]?.weeks[0]).toMatchObject({ loading: true, error: undefined });
    const error = new Error("gone");
    expect(browsed({ error }).children[0]?.weeks[0]).toMatchObject({ loading: true, error });
  });
});
