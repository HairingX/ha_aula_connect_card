import { describe, expect, it } from "vitest";

import { resolveOverviewConfig } from "../../src/config/family.ts";
import { daysKey } from "../../src/core/store.ts";
import { childKey, type Child, type ChildDay } from "../../src/core/types.ts";
import { overviewView, type OverviewView } from "../../src/model/overview.ts";
import { readDay } from "../fixtures/days.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf, noHold, snapshotOf } from "../fixtures/snapshot.ts";
import type { Wire } from "../fixtures/wire.ts";
import { local } from "../fixtures/week.ts";

const CHRISTMAS = scenarioNamed("christmas");
const [IDA, OSKAR] = CHRISTMAS.children as [Child, Child];
const OPTIONS = resolveOverviewConfig({});
const IDA_BREAK = { start: "2026-12-19", end: "2027-01-05", weekend: false, name: "Juleferie" };
const OSKAR_BREAK = { ...IDA_BREAK, end: "2027-01-11" };

// The overview of the Christmas scenario at a time, of the children given, browsed to `browsed`.
function overview(
  options: {
    readonly children?: readonly Child[];
    readonly at?: string;
    readonly browsed?: string;
    readonly told?: (child: Child, date: string) => Wire;
  } = {},
): OverviewView {
  const children = options.children ?? [IDA, OSKAR];
  const item = { ...CHRISTMAS, clock: options.at ?? CHRISTMAS.clock };
  return overviewView(
    snapshotOf(item, children, options.told),
    { ...OPTIONS, children: children.map((child) => child.child_id) },
    contextOf(item),
    noHold,
    options.browsed,
  );
}

const between = (view: OverviewView, from: string, to: string): string[] =>
  view.browse?.days.filter((day) => day > from && day < to) ?? [];

describe("a break on the overview", () => {
  it("is one step at today: forward goes to its end, and back from its end to the break", () => {
    const view = overview({ children: [IDA] });
    const days = view.browse?.days ?? [];
    expect(view.browse?.now).toBe("2027-01-05");
    expect(days.slice(days.indexOf("2026-12-18"))).toEqual([
      "2026-12-18",
      "2026-12-20",
      "2027-01-05",
    ]);
    expect(view.daysOff?.lines).toEqual([{ children: [IDA], fact: IDA_BREAK }]);
  });

  it("makes a sibling's later end a step of its own, each child with a line of its own", () => {
    const view = overview();
    expect(view.browse?.days.filter((day) => day > "2026-12-18")).toEqual([
      "2026-12-20",
      "2027-01-05",
      "2027-01-11",
    ]);
    expect(view.daysOff?.lines).toEqual([
      { children: [IDA], fact: IDA_BREAK },
      { children: [OSKAR], fact: OSKAR_BREAK },
    ]);
  });

  it("puts children with equal runs on one line", () => {
    const same = (child: Child, date: string): Wire =>
      child === OSKAR && date === "2027-01-05" ? { kind: "school" } : {};
    const view = overview({ told: same });
    expect(view.daysOff?.lines).toEqual([{ children: [IDA, OSKAR], fact: IDA_BREAK }]);
  });

  it("shows the break's runs of the step's date when browsed to, and none on another day", () => {
    const step = overview({ browsed: "2026-12-20" });
    expect(step.browse?.browsed).toBe("2026-12-20");
    expect(step.children.map((item) => item.focus.day)).toEqual(["2026-12-20", "2026-12-20"]);
    expect(step.daysOff?.lines.map((line) => line.fact.end)).toEqual(["2027-01-05", "2027-01-11"]);
    expect(overview({ browsed: "2026-12-18" }).daysOff).toBeUndefined();
    expect(overview({ browsed: "2027-01-05" }).daysOff).toBeUndefined();
  });

  it("sits at its first date where today is before it", () => {
    const view = overview({ children: [IDA], at: local("2026-12-18", "15:00") });
    expect(view.browse?.days.filter((day) => day >= "2026-12-18")).toEqual([
      "2026-12-18",
      "2026-12-19",
      "2027-01-05",
    ]);
    expect(view.daysOff?.lines).toEqual([{ children: [IDA], fact: IDA_BREAK }]);
  });

  it("splits at a date not known: the break, the unknown day, the break", () => {
    const unknown = (_child: Child, date: string): Wire =>
      date === "2026-12-23"
        ? {
            kind: null,
            planned: {
              id: null,
              entry: "08:00",
              exit: null,
              leaves_by: null,
              exit_type: null,
              exit_with: null,
              self_decider: null,
              spare_time: null,
              comment: null,
              outside_opening_hours: false,
              series: null,
            },
          }
        : {};
    const view = overview({ children: [IDA], told: unknown });
    expect(between(view, "2026-12-18", "2027-01-05")).toEqual([
      "2026-12-20",
      "2026-12-23",
      "2026-12-24",
    ]);
  });

  it("keeps one step where a range let go holds other runs of its dates", () => {
    const item = CHRISTMAS;
    const snapshot = snapshotOf(item, [IDA]);
    const old = { start: "2026-12-28", end: "2027-01-04" };
    const stale: ChildDay[] = ["2026-12-28", "2026-12-29", "2026-12-30"].map((date) =>
      readDay(date, {
        kind: "holiday",
        days_off: { start: null, end: null, weekend: false, name: null },
      }),
    );
    const days = new Map(snapshot.days).set(daysKey(childKey(IDA), old), {
      range: old,
      data: { ...old, days: stale },
      error: undefined,
      stale: true,
    });
    const view = overviewView(
      { ...snapshot, days },
      { ...OPTIONS, children: [IDA.child_id] },
      contextOf(item),
      noHold,
    );
    expect(between(view, "2026-12-18", "2027-01-05")).toEqual(["2026-12-20"]);
  });

  it("shows no break when browsed back to one this week that is over", () => {
    const view = overview({
      children: [IDA],
      at: local("2027-01-07", "10:00"),
      browsed: "2027-01-04",
    });
    expect(view.browse?.browsed).toBe("2027-01-04");
    expect(view.daysOff).toBeUndefined();
  });

  it("shows the break whose end is not known where no date after it is attended", () => {
    const view = overview({
      children: [IDA],
      told: (_child, date) => (date >= "2027-01-05" ? { kind: null } : {}),
    });
    expect([view.children[0]?.focus.day, view.browse]).toEqual([undefined, undefined]);
    expect(view.daysOff?.lines).toEqual([{ children: [IDA], fact: { ...IDA_BREAK, end: null } }]);
  });

  it("shows no break on the day before its end, which is tomorrow", () => {
    const view = overview({ children: [IDA], at: local("2027-01-04", "10:00") });
    expect(view.children[0]?.focus).toMatchObject({ day: "2027-01-05", reason: "tomorrow" });
    expect(view.daysOff).toBeUndefined();
  });
});
