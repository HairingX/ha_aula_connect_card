import { describe, expect, it } from "vitest";

import type { CalendarEvent } from "../../src/core/types.ts";
import {
  buildDays,
  eventDays,
  holidaySpan,
  holidayOf,
  type DayView,
} from "../../src/model/days.ts";
import type { ChildDays } from "../../src/model/facts.ts";
import { present } from "../fake-hass.ts";
import { childDay } from "../fixtures/days.ts";
import { allDay, idOf, local, weekData, ZONE } from "../fixtures/week.ts";

const RANGE = { start: "2026-10-26", end: "2026-11-09" };

function day(fields: Partial<DayView>): DayView {
  return {
    day: "2026-10-27",
    known: true,
    unread: false,
    lessons: [],
    notes: [],
    events: [],
    birthdays: [],
    pack: [],
    ...fields,
  };
}

function event(type: CalendarEvent["type"]): CalendarEvent {
  return allDay("e", "Begivenhed", type, "2026-10-27", "2026-10-27");
}

describe("the days of the range", () => {
  it("are known where the data covers them, and loading elsewhere", () => {
    const days = buildDays({ ...weekData("2026-10-26"), end: "2026-11-02" }, RANGE, ZONE);
    expect(days).toHaveLength(14);
    expect(days.filter((view) => view.known).map((view) => view.day)).toHaveLength(7);
    expect(buildDays(undefined, RANGE, ZONE).every((view) => !view.known)).toBe(true);
  });

  it("are known but unread where the lessons or events could not be read, and hold none of them", () => {
    const data = { ...weekData("2026-10-26"), end: "2026-11-02" };
    const unread = { lessons: null, events: null, tasks: null, birthdays: null };
    const days = buildDays({ ...data, ...unread }, RANGE, ZONE).filter((view) => view.known);
    expect(days).toHaveLength(7);
    expect(days.every((view) => view.unread)).toBe(true);
    expect(days.flatMap((view) => [...view.lessons, ...view.events, ...view.notes])).toEqual([]);
    const noEvents = buildDays({ ...data, events: null }, RANGE, ZONE);
    expect(noEvents.filter((view) => view.known).every((view) => view.unread)).toBe(true);
    expect(noEvents.flatMap((view) => view.lessons).length).toBeGreaterThan(0);
    expect(buildDays(data, RANGE, ZONE).some((view) => view.unread)).toBe(false);
  });

  it("put all-day events first, in the calendar's order, then the rest by start", () => {
    const data = weekData("2026-10-26");
    const events: CalendarEvent[] = [
      {
        id: "t",
        start: local("2026-10-27", "17:00"),
        end: local("2026-10-27", "18:00"),
        all_day: false,
        title: "Møde",
        type: "event",
        location: null,
      },
      {
        id: "s",
        start: local("2026-10-27", "08:00"),
        end: local("2026-10-27", "09:00"),
        all_day: false,
        title: "Tidlig",
        type: "event",
        location: null,
      },
      allDay("a", "Motionsdag", "event", "2026-10-27", "2026-10-27"),
      allDay("h", "Fridag", "holiday", "2026-10-27", "2026-10-27"),
    ];
    const tuesday = buildDays({ ...data, events }, RANGE, ZONE)[1];
    expect(tuesday?.events.map((item) => item.id)).toEqual([idOf("a"), idOf("h"), "s", "t"]);
  });

  it("put an event that ends at midnight on its own day only, and leave out what cannot be read", () => {
    const late: CalendarEvent = {
      id: "l",
      start: local("2026-10-27", "20:00"),
      end: local("2026-10-28", "00:00"),
      all_day: false,
      title: "Fest",
      type: "event",
      location: null,
    };
    expect(eventDays(late, ZONE)).toEqual(["2026-10-27"]);
    expect(eventDays({ ...late, start: "soon" }, ZONE)).toEqual([]);
    expect(
      eventDays({ ...late, all_day: true, start: "2026-10-27", end: "2026-10-27" }, ZONE),
    ).toEqual(["2026-10-27"]);
    expect(eventDays({ ...late, all_day: true, start: "tuesday" }, ZONE)).toEqual([]);
    expect(eventDays({ ...late, end: "later" }, ZONE)).toEqual(["2026-10-27"]);
  });

  it("leave out a lesson whose start cannot be read", () => {
    const data = weekData("2026-10-26");
    const [lesson] = data.lessons ?? [];
    const days = buildDays(
      {
        ...data,
        lessons: [...(data.lessons ?? []), { ...present(lesson), id: "x", start: "soon" }],
      },
      RANGE,
      ZONE,
    );
    expect(days.flatMap((view) => view.lessons).length).toBe((data.lessons ?? []).length);
  });

  it("give a holiday whose dates cannot be read the day it covers", () => {
    expect(
      holidaySpan({ ...event("holiday"), start: "autumn", end: "spring" }, "2026-10-27"),
    ).toEqual({ first: "2026-10-27", last: "2026-10-27" });
  });
});

describe("a date's holiday", () => {
  it("is the calendar's event Aula Connect names for the date, whatever type it has", () => {
    const view = day({ events: [event("holiday"), { ...event("event"), id: 42 }] });
    const dates = new Map([
      [
        "2026-10-27",
        childDay("2026-10-27", { kind: "holiday", holiday: { event_id: 42, title: "Fri" } }),
      ],
    ]) as unknown as ChildDays;
    expect(holidayOf(view, dates)?.id).toBe(42);
  });

  it("is none where Aula Connect names none, a holiday event in the calendar or not", () => {
    const dates = new Map([["2026-10-27", childDay("2026-10-27", { kind: "school" })]]);
    expect(holidayOf(day({ events: [event("holiday")] }), dates as unknown as ChildDays)).toBe(
      undefined,
    );
    expect(holidayOf(day({ events: [event("holiday")] }), new Map())).toBeUndefined();
  });
});
