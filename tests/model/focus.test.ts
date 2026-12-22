import { describe, expect, it } from "vitest";

import { isWeekend, localTime } from "../../src/core/dates.ts";
import { rangeFor } from "../../src/core/store.ts";
import type { WeekData } from "../../src/core/types.ts";
import { NO_DAYS, type ChildDays } from "../../src/model/facts.ts";
import {
  HOLD_MS,
  chooseFocus,
  heldFocus,
  type Focus,
  type FocusReason,
} from "../../src/model/focus.ts";
import { childDay, datesOf, daysEvent, readDay, weekDays } from "../fixtures/days.ts";
import { allDay, holidayFortnight, local, weekData, without, ZONE } from "../fixtures/week.ts";

const fortnight = weekData("2026-10-26");
const tuesdayOnly = (add: Partial<WeekData>): WeekData => {
  const empty = without(fortnight, "2026-10-27", "2026-10-27");
  return {
    ...empty,
    events: [...(empty.events ?? []), ...(add.events ?? [])],
    tasks: [...(empty.tasks ?? []), ...(add.tasks ?? [])],
  };
};
const noLessons: WeekData = { ...fortnight, lessons: [] };
const saturdayLesson: WeekData = {
  ...fortnight,
  lessons: [
    ...(fortnight.lessons ?? []),
    {
      id: "s",
      start: local("2026-10-31", "09:00"),
      end: local("2026-10-31", "10:30"),
      title: "IDR",
      subject_key: "idræt",
      held: true,
      support: false,
      teachers: [],
      location: null,
      status: null,
    },
  ],
};
const importantTuesday = tuesdayOnly({
  tasks: [
    {
      id: "t",
      date: "2026-10-27",
      type: "task",
      title: null,
      content: "Læs s. 12.",
      subject: "Dansk",
      subject_key: "dansk",
      group: "3.B",
      author: "",
      done: false,
    },
  ],
});

/** Returns the focus at `now` for the dates of a made-up week, in the store's range of that day. */
function focus(now: string, data: WeekData | undefined, over = false, zone = ZONE): Focus {
  const today = localTime(new Date(now), zone).day;
  return chooseFocus({ today, todayOver: over, dates: datesOf(weekDays(data, rangeFor(today))) });
}

type Row = [
  moment: string,
  now: string,
  data: WeekData | undefined,
  over: boolean,
  zone: string,
  day: string | undefined,
  reason: FocusReason,
  todayOver: boolean,
];

const thu = (time: string): string => local("2026-10-29", time);
const ROWS: Row[] = [
  ["Thursday morning is today", thu("07:15"), fortnight, false, ZONE, "2026-10-29", "today", false],
  [
    "a day not over at noon is today",
    thu("11:59"),
    fortnight,
    false,
    ZONE,
    "2026-10-29",
    "today",
    false,
  ],
  [
    "a day over moves to tomorrow",
    thu("12:00"),
    fortnight,
    true,
    ZONE,
    "2026-10-30",
    "tomorrow",
    true,
  ],
  ["the evening is tomorrow", thu("19:30"), fortnight, true, ZONE, "2026-10-30", "tomorrow", true],
  [
    "a day not over keeps today all evening",
    thu("19:30"),
    fortnight,
    false,
    ZONE,
    "2026-10-29",
    "today",
    false,
  ],
  [
    "a day not over keeps today after noon",
    thu("13:00"),
    fortnight,
    false,
    ZONE,
    "2026-10-29",
    "today",
    false,
  ],
  [
    "Friday morning is today",
    local("2026-10-30", "07:15"),
    fortnight,
    false,
    ZONE,
    "2026-10-30",
    "today",
    false,
  ],
  [
    "Friday once over passes the weekend to Monday",
    local("2026-10-30", "12:40"),
    fortnight,
    true,
    ZONE,
    "2026-11-02",
    "next_school_day",
    true,
  ],
  [
    "Saturday looks to Monday",
    local("2026-10-31", "10:00"),
    fortnight,
    false,
    ZONE,
    "2026-11-02",
    "next_school_day",
    false,
  ],
  [
    "Sunday morning is Monday tomorrow",
    local("2026-11-01", "09:00"),
    fortnight,
    false,
    ZONE,
    "2026-11-02",
    "tomorrow",
    false,
  ],
  [
    "Sunday evening is Monday tomorrow",
    local("2026-11-01", "18:00"),
    fortnight,
    true,
    ZONE,
    "2026-11-02",
    "tomorrow",
    true,
  ],
  [
    "a Saturday with a lesson is a school day",
    local("2026-10-31", "10:00"),
    saturdayLesson,
    false,
    ZONE,
    "2026-10-31",
    "today",
    false,
  ],
  [
    "an empty Tuesday is passed over",
    local("2026-10-26", "19:30"),
    tuesdayOnly({}),
    true,
    ZONE,
    "2026-10-28",
    "next_school_day",
    true,
  ],
  [
    "a sports day without lessons is a school day",
    local("2026-10-26", "19:30"),
    tuesdayOnly({ events: [allDay("m", "Motionsdag", "event", "2026-10-27", "2026-10-27")] }),
    true,
    ZONE,
    "2026-10-27",
    "tomorrow",
    true,
  ],
  [
    "a day with only important is a school day",
    local("2026-10-26", "19:30"),
    importantTuesday,
    true,
    ZONE,
    "2026-10-27",
    "tomorrow",
    true,
  ],
  [
    "a registered vacation is no school day",
    local("2026-10-26", "19:30"),
    tuesdayOnly({
      events: [allDay("v", "Ferie", "vacation_registration", "2026-10-27", "2026-10-27")],
    }),
    true,
    ZONE,
    "2026-10-28",
    "next_school_day",
    true,
  ],
  [
    "a school without a timetable has today",
    thu("07:15"),
    noLessons,
    false,
    ZONE,
    "2026-10-29",
    "today",
    false,
  ],
  [
    "a school without a timetable passes the weekend",
    local("2026-10-30", "14:00"),
    noLessons,
    true,
    ZONE,
    "2026-11-02",
    "next_school_day",
    true,
  ],
  [
    "a day off passes to Tuesday",
    local("2026-11-01", "18:00"),
    {
      ...noLessons,
      events: [
        ...(noLessons.events ?? []),
        allDay("f", "Fridag", "holiday", "2026-11-02", "2026-11-02"),
      ],
    },
    true,
    ZONE,
    "2026-11-03",
    "next_school_day",
    true,
  ],
  [
    "inside a holiday is the Monday after",
    local("2026-10-14", "10:00"),
    holidayFortnight("2026-10-12"),
    false,
    ZONE,
    "2026-10-19",
    "next_school_day",
    false,
  ],
  [
    "the last evening of a holiday is Monday tomorrow",
    local("2026-10-18", "18:00"),
    holidayFortnight("2026-10-12"),
    true,
    ZONE,
    "2026-10-19",
    "tomorrow",
    true,
  ],
  [
    "the morning before a holiday is today",
    local("2026-10-09", "07:15"),
    holidayFortnight("2026-10-05"),
    false,
    ZONE,
    "2026-10-09",
    "today",
    false,
  ],
  [
    "the afternoon before a holiday has no school day ahead",
    local("2026-10-09", "14:00"),
    holidayFortnight("2026-10-05"),
    true,
    ZONE,
    undefined,
    "none",
    true,
  ],
  [
    "no data for today has no focus yet",
    thu("07:15"),
    weekData("2026-10-12"),
    false,
    ZONE,
    undefined,
    "none",
    false,
  ],
  [
    "the day summer time ends counts its hours right",
    local("2026-10-25", "18:00"),
    weekData("2026-10-19"),
    true,
    ZONE,
    "2026-10-26",
    "tomorrow",
    true,
  ],
  [
    "after midnight in Copenhagen is the next day",
    "2026-10-29T23:30:00Z",
    fortnight,
    false,
    ZONE,
    "2026-10-30",
    "today",
    false,
  ],
  [
    "the same instant in New York is still the evening",
    "2026-10-29T23:30:00Z",
    fortnight,
    true,
    "America/New_York",
    "2026-10-30",
    "tomorrow",
    true,
  ],
];

describe("the focus day", () => {
  it.each(ROWS)("%s (%s)", (_moment, now, data, over, zone, day, reason, todayOver) => {
    const chosen = focus(now, data, over, zone);
    expect(chosen).toMatchObject({ day, reason, todayOver });
  });

  it("looks up to the range's last day when no day ahead is a school day", () => {
    expect(focus(local("2026-10-09", "14:00"), holidayFortnight("2026-10-05"), true).horizon).toBe(
      "2026-10-18",
    );
  });

  it("looks no further than the dates told", () => {
    const told = datesOf(weekDays(fortnight, { start: "2026-10-26", end: "2026-11-02" }));
    expect(chooseFocus({ today: "2026-10-30", todayOver: true, dates: told })).toMatchObject({
      day: undefined,
      reason: "none",
      horizon: "2026-11-01",
    });
  });

  it("knows no day while today is not told, as before the dates have come", () => {
    expect(chooseFocus({ today: "2026-10-29", todayOver: false, dates: NO_DAYS })).toMatchObject({
      reason: "none",
      known: false,
      horizon: "2026-10-29",
    });
  });

  it("passes over a date whose attendance is not known", () => {
    expect(focus(thu("07:15"), undefined)).toMatchObject({ day: undefined, known: true });
  });
});

describe("focus_moves_to_the_first_date_that_attends", () => {
  const closed = (date: string) =>
    date === "2026-10-29" || date === "2026-10-30" ? { kind: "closed" } : {};
  const dates = datesOf(weekDays(fortnight, rangeFor("2026-10-29"), closed));

  it("passes over today where it is closed, its day going on or not", () => {
    for (const todayOver of [false, true])
      expect(chooseFocus({ today: "2026-10-29", todayOver, dates })).toMatchObject({
        day: "2026-11-02",
        reason: "next_school_day",
        skipped: ["2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"],
      });
  });

  it("stays on a date Aula Connect says the child attends, a weekend's or with no lessons", () => {
    const told = datesOf(
      weekDays(noLessons, rangeFor("2026-10-29"), (date) =>
        date === "2026-10-31" ? { kind: "open" } : { kind: "no_school" },
      ),
    );
    expect(chooseFocus({ today: "2026-10-29", todayOver: false, dates: told })).toMatchObject({
      day: "2026-10-31",
      reason: "next_school_day",
    });
  });

  it("names the days it passed over", () => {
    expect(focus(local("2026-10-30", "14:00"), fortnight, true).skipped).toEqual([
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
    ]);
  });
});

describe("holding the focus while the card is touched", () => {
  // A tap at Thursday 11:59:40; the ticks at 12:00 and 12:01.
  const tap = new Date(local("2026-10-29", "11:59")).getTime() + 40_000;
  const before = focus(thu("11:59"), fortnight);
  const atNoon = focus(thu("12:00"), fortnight, true);
  const after = focus(thu("12:01"), fortnight, true);

  it("keeps Thursday at the 12:00 tick, 20 seconds after the tap", () => {
    expect(heldFocus(before, atNoon, tap, new Date(thu("12:00")).getTime() + 50).day).toBe(
      "2026-10-29",
    );
  });

  it("moves to Friday at the 12:01 tick, a minute after the tap", () => {
    expect(heldFocus(before, after, tap, new Date(thu("12:01")).getTime() + 50).day).toBe(
      "2026-10-30",
    );
  });

  it("takes the chosen focus when nothing was shown, or the day is the same", () => {
    expect(heldFocus(undefined, atNoon, tap, tap)).toBe(atNoon);
    const again = focus(thu("19:30"), fortnight, true);
    expect(heldFocus(atNoon, again, tap, tap)).toBe(again);
    expect(heldFocus(focus(thu("07:15"), undefined), atNoon, tap, tap)).toBe(atNoon);
    expect(HOLD_MS).toBe(60_000);
  });
});

// A child's dates from 14 December to 6 January: school on weekdays, closed from 19 December to 4
// January for Christmas, and the Wednesday 9 December closed; `held` leaves out dates not held.
function christmas(held: (date: string) => boolean = () => true): ChildDays {
  const range = { start: "2026-12-07", end: "2027-01-07" };
  const closed = (date: string): boolean =>
    (date >= "2026-12-19" && date < "2027-01-05") || date === "2026-12-09";
  const event = daysEvent(range, (date) =>
    childDay(date, {
      kind: closed(date) ? "closed" : isWeekend(date) ? "weekend" : "school",
      institution:
        date >= "2026-12-19" && date < "2027-01-05"
          ? {
              open: false,
              hours: null,
              closure: {
                reason: "closed_period",
                name: "Juleferie",
                start: "2026-12-19",
                end: "2027-01-05",
              },
            }
          : { open: null, hours: null, closure: null },
    }),
  );
  return new Map([...datesOf(event)].filter(([date]) => held(date)));
}

const JULEFERIE = { start: "2026-12-19", end: "2027-01-05", weekend: false, name: "Juleferie" };

describe("the days off passed over to the focus day", () => {
  const at = (today: string, todayOver = false, dates = christmas()): Focus =>
    chooseFocus({ today, todayOver, dates });

  it("keeps the day and its reason, and sets the run of days off passed over", () => {
    const focus = at("2026-12-20");
    expect([focus.day, focus.reason]).toEqual(["2027-01-05", "next_school_day"]);
    expect(focus.daysOff).toEqual({ on: "2026-12-20", fact: JULEFERIE });
  });

  it("sets the run that starts tomorrow, once today's school day is over", () => {
    expect(at("2026-12-18", false).daysOff).toBeUndefined();
    const focus = at("2026-12-18", true);
    expect([focus.day, focus.daysOff]).toEqual([
      "2027-01-05",
      { on: "2026-12-19", fact: JULEFERIE },
    ]);
  });

  it("shows Monday without a run on a Friday afternoon, as Saturday's run is a weekend", () => {
    const focus = at("2026-12-11", true);
    expect([focus.day, focus.reason, focus.daysOff]).toEqual([
      "2026-12-14",
      "next_school_day",
      undefined,
    ]);
  });

  it("makes the end tomorrow on the day before it, without the run", () => {
    const focus = at("2027-01-04");
    expect([focus.day, focus.reason, focus.daysOff]).toEqual(["2027-01-05", "tomorrow", undefined]);
  });

  it("sets a closed Wednesday the evening before, and goes to Thursday on the Wednesday", () => {
    expect(at("2026-12-08", true).daysOff).toEqual({
      on: "2026-12-09",
      fact: { start: "2026-12-09", end: "2026-12-10", weekend: false, name: null },
    });
    const wednesday = at("2026-12-09");
    expect([wednesday.day, wednesday.reason, wednesday.daysOff]).toEqual([
      "2026-12-10",
      "tomorrow",
      undefined,
    ]);
  });

  it("takes the ordinary path where the run's weekend or today's attendance is not known", () => {
    const unknown = new Map(christmas());
    unknown.set("2026-12-20", readDay("2026-12-20"));
    expect(at("2026-12-20", false, unknown).daysOff).toBeUndefined();
    const saturday = new Map(christmas());
    saturday.set(
      "2026-12-12",
      readDay("2026-12-12", {
        kind: "weekend",
        days_off: { start: "2026-12-12", end: null, weekend: null, name: null },
      }),
    );
    expect(at("2026-12-12", false, saturday).daysOff).toBeUndefined();
  });

  it("goes on a date at a time where a run's end is not after the date", () => {
    const odd = new Map(christmas());
    odd.set(
      "2026-12-20",
      readDay("2026-12-20", {
        kind: "closed",
        days_off: { start: "2026-12-19", end: "2026-12-20", weekend: false, name: null },
      }),
    );
    expect(at("2026-12-20", false, odd).day).toBe("2027-01-05");
  });

  it("goes over a run to its end where the dates between are not held", () => {
    const focus = at(
      "2026-12-20",
      false,
      christmas((date) => date < "2026-12-28" || date >= "2027-01-05"),
    );
    expect([focus.day, focus.daysOff?.fact.end]).toEqual(["2027-01-05", "2027-01-05"]);
  });
});

describe("the days off where no date attended is held after them", () => {
  const summer = { start: "2026-12-19", end: null, weekend: false, name: "Sommerferie" };
  // The Christmas dates up to `last`, each date of the break carrying `run`.
  const breakOnly = (run: typeof summer | typeof JULEFERIE, last: string): ChildDays =>
    new Map(
      [...christmas((date) => date <= last)].map(([date, day]) => [
        date,
        day.days_off === null || day.days_off.weekend === true ? day : { ...day, days_off: run },
      ]),
    );

  it("sets the run whose end is not known, with no focus day", () => {
    const focus = chooseFocus({
      today: "2026-12-20",
      todayOver: false,
      dates: breakOnly(summer, "2027-01-04"),
    });
    expect([focus.day, focus.reason]).toEqual([undefined, "none"]);
    expect(focus.daysOff).toEqual({ on: "2026-12-20", fact: summer });
  });

  it("goes to the end of a run beyond the dates held, before that date has come", () => {
    const focus = chooseFocus({
      today: "2026-12-18",
      todayOver: true,
      dates: breakOnly(JULEFERIE, "2026-12-27"),
    });
    expect([focus.day, focus.reason]).toEqual([JULEFERIE.end, "next_school_day"]);
    expect(focus.daysOff).toEqual({ on: "2026-12-19", fact: JULEFERIE });
  });

  it("names the end of a run tomorrow before that date has come", () => {
    const end = "2026-12-22";
    const focus = chooseFocus({
      today: "2026-12-21",
      todayOver: true,
      dates: breakOnly({ ...JULEFERIE, end }, "2026-12-21"),
    });
    expect([focus.day, focus.reason, focus.daysOff]).toEqual([end, "tomorrow", undefined]);
  });
});
