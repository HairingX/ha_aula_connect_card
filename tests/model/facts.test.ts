import { describe, expect, it } from "vitest";

import type { ChildDay } from "../../src/core/types.ts";
import { dayGoesOn, lastAttended, nextAttended, offOn } from "../../src/model/facts.ts";
import { childDay, datesOf, presence, sentPlan } from "../fixtures/days.ts";
import type { Wire } from "../fixtures/wire.ts";
import { ZONE } from "../fixtures/week.ts";

const DATE = "2026-12-14";

function read(fields: Wire): ChildDay {
  const dates = datesOf({ start: DATE, end: "2026-12-15", days: [childDay(DATE, fields)] });
  const day = dates.get(DATE);
  if (!day) throw new Error("no date");
  return day;
}

const at = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

describe("holds_today_by_its_own_policy_over_phase", () => {
  it("goes on all day while the child is expected or in care, until the institution closes", () => {
    const hours = { open: true, hours: { open: "06:30", close: "17:00", kind: "general" } };
    for (const state of ["not_arrived", "upcoming", "present", "sleeping", "field_trip"]) {
      const day = read({
        kind: "school",
        institution: { ...hours, closure: null },
        presence: presence(state),
        planned: sentPlan({ leaves_by: "12:00" }),
      });
      expect([state, dayGoesOn(day, at("16:59"), ZONE)]).toEqual([state, true]);
      expect([state, dayGoesOn(day, at("17:00"), ZONE)]).toEqual([state, false]);
    }
  });

  it("is over once the child has gone or does not come, whatever its times say", () => {
    for (const state of ["gone", "sick", "absent", "vacation", "did_not_come"]) {
      const day = read({
        kind: "school",
        presence: presence(state, { check_in: "07:45", check_out: null }),
      });
      expect([state, dayGoesOn(day, at("08:00"), ZONE)]).toEqual([state, false]);
    }
  });

  it("goes on by the plan where the phase tells nothing, else by the last lesson", () => {
    const planned = read({ kind: "school", planned: sentPlan({ leaves_by: "14:00" }) });
    expect([dayGoesOn(planned, at("13:59"), ZONE), dayGoesOn(planned, at("14:00"), ZONE)]).toEqual([
      true,
      false,
    ]);
    const lessons = read({
      kind: "school",
      presence: presence("not_registered"),
      school: {
        lessons: 5,
        cancelled: 0,
        unknown: 0,
        start: "2026-12-14T07:00:00+00:00",
        end: "2026-12-14T11:45:00+00:00",
      },
    });
    expect([dayGoesOn(lessons, at("12:44"), ZONE), dayGoesOn(lessons, at("12:45"), ZONE)]).toEqual([
      true,
      false,
    ]);
    expect(dayGoesOn(read({ kind: "weekday" }), at("23:59"), ZONE)).toBe(true);
  });

  it("is over on a date the child does not attend, and goes on on one not told yet", () => {
    expect(dayGoesOn(read({ kind: "closed" }), at("07:00"), ZONE)).toBe(false);
    expect(dayGoesOn(read({ kind: null }), at("07:00"), ZONE)).toBe(false);
    expect(dayGoesOn(undefined, at("23:59"), ZONE)).toBe(true);
  });
});

describe("the dates attended", () => {
  const dates = datesOf({
    start: "2026-12-10",
    end: "2026-12-17",
    days: [
      childDay("2026-12-10", { kind: "school" }),
      childDay("2026-12-11", { kind: "school", wrote: true }),
      childDay("2026-12-12", { kind: "weekend" }),
      childDay("2026-12-13", { kind: "weekend" }),
      childDay("2026-12-14", { kind: "school" }),
      childDay("2026-12-15", { kind: "closed" }),
      childDay("2026-12-16", { kind: "open" }),
    ],
  });

  it("are the last before a date and the first after it that Aula Connect says the child attends", () => {
    expect(lastAttended(dates, "2026-12-14")?.date).toBe("2026-12-11");
    expect(lastAttended(dates, "2026-12-10")).toBeUndefined();
    expect(nextAttended(dates, "2026-12-14")).toBe("2026-12-16");
    expect(nextAttended(dates, "2026-12-11")).toBe("2026-12-14");
    expect(nextAttended(dates, "2026-12-16")).toBeUndefined();
  });
});

describe("a date off", () => {
  it("is the date's kind where it is told, else the lock of its coming and going", () => {
    expect(offOn(read({ kind: "closed" }), null)).toBe("closed");
    expect(offOn(read({ kind: "vacation" }), "closed")).toBe("vacation");
    expect(offOn(read({ kind: "school" }), "vacation")).toBeUndefined();
    expect(offOn(undefined, "vacation")).toBe("vacation");
    expect(offOn(undefined, "past")).toBeUndefined();
    expect(offOn(undefined, undefined)).toBeUndefined();
  });
});
