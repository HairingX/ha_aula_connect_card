import { describe, expect, it } from "vitest";

import type { PlanDay, Presence, TodayData } from "../../src/core/types.ts";
import { dayOver, type DayFacts } from "../../src/model/day-over.ts";
import { buildDays } from "../../src/model/days.ts";
import { present } from "../fake-hass.ts";
import { weekData, ZONE } from "../fixtures/week.ts";

const THURSDAY = "2026-10-29";
const view = present(
  buildDays(weekData("2026-10-26"), { start: "2026-10-26", end: "2026-11-09" }, ZONE).find(
    (day) => day.day === THURSDAY,
  ),
);
const at = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

function today(presence: Partial<Presence> | null, sick = false): TodayData {
  return {
    presence:
      presence === null
        ? null
        : {
            status: 3,
            check_in: "07:05",
            check_out: null,
            planned_in: "07:00",
            planned_out: "15:30",
            exit_with: "Mor",
            ...presence,
          },
    sick: { route: "aula", today: sick, since: null, wrote_yesterday: false },
    vacation_requests_pending: 0,
  };
}

function plan(locked: PlanDay["locked"], exit: string | null = null): PlanDay {
  return {
    date: THURSDAY,
    locked,
    presence: null,
    plan:
      exit === null
        ? null
        : {
            id: 1,
            type: "picked_up_by",
            entry: "07:00",
            exit,
            exit_with: "Mor",
            self_decider_start: null,
            self_decider_end: null,
            comment: null,
            spare_time: null,
            repeat: "never",
            repeat_from: null,
            repeat_to: null,
            default_entry: false,
            default_exit: false,
            outside_opening_hours: false,
          },
  };
}

const facts = (more: Partial<DayFacts>): DayFacts => ({
  view,
  today: undefined,
  plan: undefined,
  hours: undefined,
  ...more,
});
const over = (more: Partial<DayFacts>, clock: string): boolean =>
  dayOver(facts(more), at(clock), ZONE);

describe("a child's day", () => {
  it("is over once the child is checked out, by its time or its status", () => {
    expect(over({ today: today({ check_out: "14:10" }) }, "14:15")).toBe(true);
    expect(over({ today: today({ status: 8, check_out: null }) }, "14:15")).toBe(true);
  });

  it("is over when the child does not come: sick, absent, on vacation or with the institution closed", () => {
    expect(over({ today: today(null, true) }, "08:00")).toBe(true);
    expect(over({ today: today({ status: 1, check_in: null }) }, "08:00")).toBe(true);
    expect(over({ today: today({ status: 2, check_in: null }) }, "08:00")).toBe(true);
    expect(over({ plan: plan("vacation") }, "08:00")).toBe(true);
    expect(over({ plan: plan("closed") }, "08:00")).toBe(true);
    const closed = { closed: true, name: "", close: null, early: false };
    expect(over({ hours: closed }, "08:00")).toBe(true);
  });

  it("goes on after the lessons while the child is at the institution, until it closes", () => {
    const hours = { closed: false, name: "", close: "17:00", early: false };
    expect(over({ today: today({}), hours }, "15:00")).toBe(false);
    expect(over({ today: today({}), hours }, "17:00")).toBe(true);
    expect(over({ today: today({ status: 0, check_in: null }) }, "20:00")).toBe(false);
  });

  it("is over after the last lesson where the institution registers no presence", () => {
    expect(over({ today: today(null) }, "12:54")).toBe(false);
    expect(over({ today: today(null) }, "12:55")).toBe(true);
    expect(over({}, "12:55")).toBe(true);
  });

  it("is over at the planned exit without lessons or presence, and goes on without either", () => {
    const free = { ...view, lessons: [] };
    expect(over({ view: free, plan: plan(null, "14:00") }, "13:59")).toBe(false);
    expect(over({ view: free, plan: plan(null, "14:00") }, "14:00")).toBe(true);
    expect(over({ view: free, plan: plan(null) }, "23:00")).toBe(false);
    expect(over({ view: undefined }, "23:00")).toBe(false);
  });
});
