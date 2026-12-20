import { describe, expect, it } from "vitest";

import { resolveOverviewConfig } from "../../src/config/family.ts";
import { childDaysOf } from "../../src/core/api.ts";
import { viewContext } from "../../src/core/context.ts";
import { addDays, isWeekend } from "../../src/core/dates.ts";
import { daysKey, type DaysState, type StoreSnapshot } from "../../src/core/store.ts";
import { childKey, type Child } from "../../src/core/types.ts";
import { childBases } from "../../src/model/child.ts";
import { childDay, daysEvent, presence } from "../fixtures/days.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { noHold, snapshotOf } from "../fixtures/snapshot.ts";
import type { Wire } from "../fixtures/wire.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { fakeHass, wsError } from "../fake-hass.ts";

const [IDA, OSKAR] = CHILDREN as [Child, Child];
const OPTIONS = resolveOverviewConfig({});
const TODAY = "2026-10-29";
const BASE = snapshotOf(scenarioNamed("thu-1000"));

// Today as `today` tells it, every other weekday a school day the child is expected on.
function dates(today: Wire): DaysState {
  const range = BASE.range;
  const event = daysEvent(range, (date) =>
    childDay(
      date,
      date === TODAY
        ? { kind: "school", ...today }
        : isWeekend(date)
          ? { kind: "weekend" }
          : { kind: "school", presence: presence(date < TODAY ? "gone" : "upcoming") },
    ),
  );
  return { range, data: childDaysOf(event, range), error: undefined, stale: false };
}

function snapshotWith(told: (child: Child) => DaysState): StoreSnapshot {
  const days = new Map(BASE.days);
  for (const child of CHILDREN) days.set(daysKey(childKey(child)), told(child));
  return { ...BASE, days };
}

function refused(error: unknown): DaysState {
  return { range: BASE.range, data: undefined, error, stale: false };
}

const LESSONS_TO_1330: Wire = {
  presence: presence("not_registered"),
  school: {
    lessons: 5,
    cancelled: 0,
    unknown: 0,
    start: "2026-10-29T07:00:00+00:00",
    end: "2026-10-29T12:30:00+00:00",
  },
};

describe("the children's today", () => {
  it("is held by the last lesson on the clock Aula Connect counts days in, whatever the user's", () => {
    // 12:45 in Copenhagen; the last lesson ends at 13:30 there, 12:30 in UTC.
    const ctx = viewContext(
      fakeHass({ timeZone: "UTC" }),
      new Date("2026-10-29T11:45:00Z"),
      "Europe/Copenhagen",
    );
    const snapshot = snapshotWith(() => dates(LESSONS_TO_1330));
    const { bases } = childBases(snapshot, OPTIONS, ctx, noHold);
    expect(bases.map((basis) => [basis.focus.day, basis.focus.todayOver])).toEqual([
      [TODAY, false],
      [TODAY, false],
    ]);
  });

  it("gives way where a child's dates were refused and the others are done with it", () => {
    const ctx = viewContext(fakeHass(), new Date("2026-10-29T14:00:00Z"), "Europe/Copenhagen");
    const error = wsError("not_found", "Child not found", "child_not_found");
    const snapshot = snapshotWith((child) =>
      child === OSKAR
        ? refused(error)
        : dates({ presence: presence("gone", { check_in: "07:40", check_out: "14:50" }) }),
    );
    const { bases } = childBases(snapshot, OPTIONS, ctx, noHold);
    const [ida, oskar] = bases;
    expect(ida?.focus).toMatchObject({ day: addDays(TODAY, 1), todayOver: true });
    expect(oskar?.state).toEqual({ kind: "error", error });
    expect(ida?.child).toBe(IDA);
  });

  it("holds today while a child's dates are still on their way", () => {
    const ctx = viewContext(fakeHass(), new Date("2026-10-29T14:00:00Z"), "Europe/Copenhagen");
    const days = new Map(BASE.days);
    days.delete(daysKey(childKey(OSKAR)));
    days.set(
      daysKey(childKey(IDA)),
      dates({ presence: presence("gone", { check_in: "07:40", check_out: "14:50" }) }),
    );
    const { bases } = childBases({ ...BASE, days }, OPTIONS, ctx, noHold);
    expect(bases.map((basis) => [basis.focus.todayOver, basis.state.kind])).toEqual([
      [false, "ready"],
      [false, "loading"],
    ]);
  });
});
