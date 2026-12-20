import { describe, expect, it } from "vitest";

import { plansOf } from "../../src/core/api.ts";
import { plansKey, type StoreSnapshot } from "../../src/core/store.ts";
import { childKey, type PlanDay, type PlansData } from "../../src/core/types.ts";
import {
  inSeries,
  mostUsed,
  parentValue,
  pickupGroups,
  plannedDays,
  plansFor,
} from "../../src/model/plans.ts";
import { sentPlan } from "../fixtures/days.ts";
import { plansOf as fixture } from "../fixtures/plans.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { snapshotOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { present, wirePlans } from "../fake-hass.ts";

const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);
const RANGE = { start: "2026-10-26", end: "2026-11-09" };

function data(childId: number, start = RANGE.start, end = RANGE.end): PlansData {
  return plansOf(wirePlans(fixture({ child_id: childId, start, end })), { start, end });
}

const IDA_DATA = data(1001);
const OSKAR_DATA = data(1002);

function day(date: string, of = IDA_DATA): PlanDay {
  return present(of.days.find((item) => item.date === date));
}

const THURSDAY = day("2026-11-05");
const FRIDAY = day("2026-10-30");

describe("the coming and going", () => {
  it("is found in the store by child and days", () => {
    const snapshot: StoreSnapshot = {
      ...snapshotOf(scenarioNamed("thu-1000")),
      plans: new Map([
        [plansKey(childKey(IDA)), { range: RANGE, data: IDA_DATA, error: undefined, stale: false }],
      ]),
    };
    expect(plansFor(snapshot, IDA)?.data).toBe(IDA_DATA);
    expect(plansFor(snapshot, OSKAR)).toBeUndefined();
    expect(plansFor(snapshot, IDA, { start: "2026-11-23", end: "2026-11-30" })).toBeUndefined();
  });
});

describe("the days planned", () => {
  it("are every day of a child's ranges the store holds, none of another child or not read", () => {
    const later = { start: "2026-11-23", end: "2026-11-30" };
    const snapshot: StoreSnapshot = {
      ...snapshotOf(scenarioNamed("thu-1000")),
      plans: new Map([
        [plansKey(childKey(IDA)), { range: RANGE, data: IDA_DATA, error: undefined, stale: false }],
        [
          plansKey(childKey(IDA), later),
          { range: later, data: undefined, error: undefined, stale: false },
        ],
        [
          plansKey(childKey(OSKAR)),
          { range: RANGE, data: OSKAR_DATA, error: undefined, stale: false },
        ],
      ]),
    };
    expect(plannedDays(snapshot, [IDA])).toEqual(IDA_DATA.days);
    expect(plannedDays(snapshot, [])).toEqual([]);
    expect(plannedDays(undefined, [IDA])).toEqual([]);
  });
});

describe("a day's plan", () => {
  it("is one of a series only where it repeats and has an id", () => {
    expect(inSeries(THURSDAY.plan)).toBe(true);
    expect(inSeries(FRIDAY.plan)).toBe(false);
    expect(inSeries(null)).toBe(false);
    expect(inSeries({ ...present(THURSDAY.plan), id: null })).toBe(false);
  });

  it("is one of a series wherever Aula Connect sends its series, a repeat it does not know too", () => {
    const range = { start: "2026-10-29", end: "2026-10-30" };
    const series = { repeat: "unknown", start: "2026-10-01", end: null, parity: null };
    const read = plansOf(
      wirePlans(
        { days: [{ date: "2026-10-29", plan: { ...sentPlan({ id: 7, series }) } }] },
        range,
      ),
      range,
    ).days[0]?.plan;
    expect(inSeries(read ?? null)).toBe(true);
  });
});

describe("who may collect the children", () => {
  it("lists each person once with every child, the parents first", () => {
    const groups = pickupGroups([
      { child: IDA, entry: IDA, data: IDA_DATA },
      { child: OSKAR, entry: OSKAR, data: OSKAR_DATA },
      { child: { ...OSKAR, child_id: 1003 }, entry: OSKAR, data: undefined },
    ]);
    expect(
      groups.map((group) => [
        group.name,
        group.relation,
        group.items.map((item) => [item.child.child_id, item.id]),
      ]),
    ).toEqual([
      [
        "Lise Testesen",
        "Mor",
        [
          [1001, null],
          [1002, null],
        ],
      ],
      [
        "Peter Testesen",
        "Far",
        [
          [1001, null],
          [1002, null],
        ],
      ],
      [
        "Mormor Grethe",
        null,
        [
          [1001, 501],
          [1002, 601],
        ],
      ],
      ["Nabo Hans", null, [[1002, 602]]],
    ]);
  });

  it("pickup_people_group_by_key: one person for each key Aula Connect gives a name, whatever its words", () => {
    const named = (data: PlansData, others: PlansData["pickup"]["others"]): PlansData => ({
      ...data,
      pickup: { parents: [], others },
    });
    const groups = pickupGroups([
      {
        child: IDA,
        entry: IDA,
        data: named(IDA_DATA, [{ id: 501, name: "Mormor  Grethe", key: "mormor grethe" }]),
      },
      {
        child: OSKAR,
        entry: OSKAR,
        data: named(OSKAR_DATA, [
          { id: 601, name: "mormor grethe", key: "mormor grethe" },
          { id: 602, name: "Mormor Grethe", key: "mormor grethe (nabo)" },
        ]),
      },
    ]);
    expect(
      groups.map((group) => [group.key, group.name, group.items.map((item) => item.id)]),
    ).toEqual([
      ["mormor grethe", "Mormor  Grethe", [501, 601]],
      ["mormor grethe (nabo)", "Mormor Grethe", [602]],
    ]);
  });

  it("names a parent as Aula's list does", () => {
    expect(parentValue({ name: "Lise Testesen", relation: "Mor", key: "lise testesen" })).toBe(
      "Lise Testesen (Mor)",
    );
    expect(parentValue({ name: "Lise Testesen", relation: "", key: "lise testesen" })).toBe(
      "Lise Testesen",
    );
  });
});

describe("what several children were planned with most", () => {
  const use = (value: string, count: number, last_used: string) => ({ value, count, last_used });

  it("sums each value's uses across the children, the most used first", () => {
    expect(
      mostUsed([
        [use("Mormor", 5, "2026-10-20"), use("Nabo", 4, "2026-10-21")],
        [use("Nabo", 3, "2026-10-27"), use("Farmor", 6, "2026-10-01"), use("Mormor", 0, "")],
      ]),
    ).toEqual(["Nabo", "Farmor", "Mormor"]);
  });

  it("puts the one used last first among those used as often, else keeps their order", () => {
    expect(
      mostUsed([
        [use("08:00", 2, "2026-10-01"), use("07:45", 2, "2026-10-20"), use("07:30", 2, "")],
        [use("07:15", 2, "2026-10-20"), use("08:00", 0, "2026-10-28")],
      ]),
    ).toEqual(["08:00", "07:45", "07:15", "07:30"]);
  });
});
