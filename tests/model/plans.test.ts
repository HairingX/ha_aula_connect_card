import { describe, expect, it } from "vitest";

import { plansOf } from "../../src/core/api.ts";
import { plansKey, type StoreSnapshot } from "../../src/core/store.ts";
import { childKey, type PlanDay, type PlansData } from "../../src/core/types.ts";
import {
  canPlan,
  dayOf,
  draftExitWith,
  draftRepeat,
  draftRepeatTo,
  inSeries,
  overlapKey,
  overwritesFrom,
  parentValue,
  pickupGroups,
  planDraft,
  planOffset,
  planProblem,
  planRequest,
  plansFor,
  plansView,
  planWeek,
  weekDays,
  type PlanDraft,
} from "../../src/model/plans.ts";
import { plansOf as fixture } from "../fixtures/plans.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { snapshotOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { present } from "../fake-hass.ts";

const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);
const RANGE = { start: "2026-10-26", end: "2026-11-09" };

function data(childId: number, start = RANGE.start, end = RANGE.end): PlansData {
  return plansOf(fixture({ child_id: childId, start, end }), { start, end });
}

const IDA_DATA = data(1001);
const OSKAR_DATA = data(1002);

function day(date: string, of = IDA_DATA): PlanDay {
  return present(dayOf(of, date));
}

const THURSDAY = day("2026-11-05");
const FRIDAY = day("2026-10-30");
const MONDAY = day("2026-11-02");

function draft(fields: Partial<PlanDraft> = {}, of = MONDAY): PlanDraft {
  return { ...planDraft(of), ...fields };
}

describe("the weeks of the coming and going", () => {
  it("holds this week and next apart from the weeks browsed to, from the second week on", () => {
    expect(planWeek(RANGE, 0)).toBeUndefined();
    expect(planWeek(RANGE, 1)).toBeUndefined();
    expect(planWeek(RANGE, 4)).toEqual({ start: "2026-11-23", end: "2026-11-30" });
    expect(planOffset(-2)).toBe(0);
    expect(planOffset(3)).toBe(3);
    expect(planOffset(60)).toBe(52);
  });

  it("finds a child's plans in the store, and a week's days in order", () => {
    const snapshot: StoreSnapshot = {
      ...snapshotOf(scenarioNamed("thu-1000")),
      plans: new Map([
        [plansKey(childKey(IDA)), { range: RANGE, data: IDA_DATA, error: undefined, stale: false }],
      ]),
    };
    expect(plansFor(snapshot, IDA)?.data).toBe(IDA_DATA);
    expect(plansFor(snapshot, OSKAR)).toBeUndefined();
    expect(plansFor(snapshot, IDA, { start: "2026-11-23", end: "2026-11-30" })).toBeUndefined();
    const shuffled = { ...IDA_DATA, days: [...IDA_DATA.days].reverse() };
    expect(weekDays(shuffled, "2026-11-02").map((item) => item.date)).toEqual([
      "2026-11-02",
      "2026-11-03",
      "2026-11-04",
      "2026-11-05",
      "2026-11-06",
    ]);
    expect(dayOf(undefined, "2026-11-02")).toBeUndefined();
    expect(dayOf(IDA_DATA, "2026-11-07")).toBeUndefined();
  });

  it("shows the week browsed to, a year ahead at the most, with each child's plans", () => {
    const base = snapshotOf(scenarioNamed("thu-1000"));
    const week = { start: "2026-11-23", end: "2026-11-30" };
    const snapshot: StoreSnapshot = {
      ...base,
      plans: new Map([
        [
          plansKey(childKey(IDA), week),
          { range: week, data: data(1001, week.start, week.end), error: undefined, stale: false },
        ],
      ]),
    };
    const view = plansView(snapshot, [], 4);
    expect(view.monday).toBe("2026-11-23");
    expect(view.offset).toBe(4);
    expect(view.size).toBe(7);
    expect(view.children.map((item) => item.plans?.range)).toEqual([week, undefined]);
    expect(plansView(snapshot, [1002, 9], 99)).toMatchObject({
      monday: "2027-10-25",
      offset: 52,
      missing: [9],
    });
  });
});

describe("a day's plan", () => {
  it("is one of a series only where it repeats and has an id", () => {
    expect(inSeries(THURSDAY.plan)).toBe(true);
    expect(inSeries(FRIDAY.plan)).toBe(false);
    expect(inSeries(null)).toBe(false);
    expect(inSeries({ ...present(THURSDAY.plan), id: null })).toBe(false);
  });

  it("may be planned with custody on a day Aula does not lock", () => {
    expect(canPlan(IDA_DATA, MONDAY)).toBe(true);
    expect(canPlan(IDA_DATA, day("2026-11-04"))).toBe(false);
    expect(canPlan({ ...IDA_DATA, custody: false }, MONDAY)).toBe(false);
  });

  it("is drafted as it is, else with the times Aula offers", () => {
    expect(planDraft(MONDAY)).toEqual({
      type: null,
      entry: "08:00",
      exit: "16:00",
      who: "",
      typed: "",
      withChild: "",
      selfStart: "15:00",
      selfEnd: "16:00",
      comment: "",
      spare: false,
      spareStart: "",
      spareEnd: "",
      spareComment: "",
      repeat: "never",
      repeatTo: "",
      scope: undefined,
    });
    expect(planDraft(THURSDAY)).toMatchObject({
      type: "picked_up_by",
      entry: "08:00",
      exit: "15:30",
      who: "Lise Testesen (Mor)",
      withChild: "",
      comment: "Tager cyklen med",
      repeat: "weekly",
      repeatTo: "2026-12-17",
      scope: null,
    });
    expect(planDraft(FRIDAY)).toMatchObject({
      type: "self_decider",
      exit: "16:00",
      selfStart: "14:00",
      selfEnd: "15:00",
      spare: true,
      spareStart: "13:00",
      spareEnd: "14:00",
      spareComment: "Fodbold",
      scope: undefined,
    });
    const going = {
      ...MONDAY,
      plan: {
        ...present(THURSDAY.plan),
        type: "go_home_with" as const,
        exit_with: "Alma Jensen (3.B)",
        repeat_to: null,
        spare_time: { start: "13:00", end: "14:00", comment: null },
      },
    };
    expect(planDraft(going)).toMatchObject({
      who: "",
      withChild: "Alma Jensen (3.B)",
      repeatTo: "",
      spareComment: "",
    });
    const unnamed = { ...MONDAY, plan: { ...present(going.plan), exit_with: null } };
    expect(planDraft(unnamed).withChild).toBe("");
  });

  it("keeps the series' end for a day changed alone, which repeats never", () => {
    expect(draftRepeat(draft({ repeat: "weekly", scope: "day" }))).toBe("never");
    expect(draftRepeat(draft({ repeat: "weekly", scope: "series" }))).toBe("weekly");
    expect(draftRepeatTo(draft({ scope: "day" }, THURSDAY), THURSDAY)).toBe("2026-12-17");
    expect(draftRepeatTo(draft({ scope: "day" }), MONDAY)).toBeNull();
    expect(draftRepeatTo(draft({ repeat: "never", repeatTo: "2026-12-01" }), MONDAY)).toBeNull();
    expect(draftRepeatTo(draft({ repeat: "weekly" }), MONDAY)).toBeNull();
    expect(draftRepeatTo(draft({ repeat: "weekly", repeatTo: "2026-12-01" }), MONDAY)).toBe(
      "2026-12-01",
    );
  });

  it("names who collects the child, a name typed before one chosen, or whom it goes home with", () => {
    expect(draftExitWith(draft({ type: "picked_up_by", who: "Mormor Grethe" }))).toBe(
      "Mormor Grethe",
    );
    expect(
      draftExitWith(draft({ type: "picked_up_by", who: "Mormor Grethe", typed: " Moster Ane " })),
    ).toBe("Moster Ane");
    expect(draftExitWith(draft({ type: "picked_up_by" }))).toBeNull();
    expect(draftExitWith(draft({ type: "go_home_with", withChild: "Viggo Holm" }))).toBe(
      "Viggo Holm",
    );
    expect(draftExitWith(draft({ type: "go_home_with" }))).toBeNull();
    expect(draftExitWith(draft({ type: "send_home", who: "Mormor Grethe" }))).toBeNull();
  });
});

describe("checking a draft as Aula checks it", () => {
  const ok = { type: "send_home" as const };

  it("finds nothing wrong with a full draft", () => {
    expect(planProblem(draft(ok), IDA_DATA, MONDAY)).toBeUndefined();
    expect(planProblem(draft({ type: null }), { ...IDA_DATA, types: [] }, MONDAY)).toBeUndefined();
  });

  it("asks a day of a series to be changed alone or with the series first", () => {
    expect(planProblem(draft({ scope: null }, THURSDAY), IDA_DATA, THURSDAY)).toBe("scope");
  });

  it("asks for the type and the times the institution lets the family set", () => {
    expect(planProblem(draft({ type: null }), IDA_DATA, MONDAY)).toBe("type");
    expect(planProblem(draft({ ...ok, entry: "" }), IDA_DATA, MONDAY)).toBe("entry");
    expect(planProblem(draft({ ...ok, exit: "" }), IDA_DATA, MONDAY)).toBe("exit");
    expect(
      planProblem(draft({ type: "self_decider", exit: "" }), IDA_DATA, MONDAY),
    ).toBeUndefined();
    expect(
      planProblem(draft({ ...ok, exit: "" }), OSKAR_DATA, day("2026-11-02", OSKAR_DATA)),
    ).toBeUndefined();
    expect(planProblem(draft({ ...ok, entry: "16:00" }), IDA_DATA, MONDAY)).toBe("order");
    expect(
      planProblem(
        draft({ ...ok, entry: "16:00" }),
        { ...IDA_DATA, fields: { entry: true, exit: false, spare_time: false } },
        MONDAY,
      ),
    ).toBeUndefined();
    expect(
      planProblem(
        draft({ ...ok, entry: "", exit: "08:00" }),
        { ...IDA_DATA, fields: { entry: false, exit: true, spare_time: false } },
        MONDAY,
      ),
    ).toBeUndefined();
    expect(
      planProblem(draft({ type: null, exit: "" }), { ...IDA_DATA, types: [] }, MONDAY),
    ).toBeUndefined();
  });

  it("asks who collects the child, a name of two characters at least, and whom it goes with", () => {
    expect(planProblem(draft({ type: "picked_up_by" }), IDA_DATA, MONDAY)).toBe("who");
    expect(planProblem(draft({ type: "picked_up_by", typed: " A " }), IDA_DATA, MONDAY)).toBe(
      "name",
    );
    expect(
      planProblem(draft({ type: "picked_up_by", typed: "Ane" }), IDA_DATA, MONDAY),
    ).toBeUndefined();
    expect(
      planProblem(draft({ type: "picked_up_by", who: "Mormor Grethe" }), IDA_DATA, MONDAY),
    ).toBeUndefined();
    expect(planProblem(draft({ type: "go_home_with" }), IDA_DATA, MONDAY)).toBe("with");
  });

  it("asks a child deciding itself for an interval after it comes", () => {
    const self = { type: "self_decider" as const };
    expect(planProblem(draft({ ...self, selfStart: "" }), IDA_DATA, MONDAY)).toBe("interval");
    expect(planProblem(draft({ ...self, selfEnd: "" }), IDA_DATA, MONDAY)).toBe("interval");
    expect(planProblem(draft({ ...self, selfEnd: "15:00" }), IDA_DATA, MONDAY)).toBe("interval");
    expect(planProblem(draft({ ...self, entry: "15:00" }), IDA_DATA, MONDAY)).toBe("intervalEntry");
    expect(
      planProblem(
        draft({ ...self, entry: "15:00" }),
        { ...IDA_DATA, fields: { entry: false, exit: true, spare_time: false } },
        MONDAY,
      ),
    ).toBeUndefined();
  });

  it("asks an activity for its times, where the institution has activities", () => {
    const spare = { ...ok, spare: true, spareStart: "13:00", spareEnd: "14:00" };
    expect(planProblem(draft(spare), IDA_DATA, MONDAY)).toBeUndefined();
    expect(planProblem(draft({ ...spare, spareStart: "" }), IDA_DATA, MONDAY)).toBe("spare");
    expect(planProblem(draft({ ...spare, spareEnd: "" }), IDA_DATA, MONDAY)).toBe("spare");
    expect(planProblem(draft({ ...spare, spareEnd: "12:00" }), IDA_DATA, MONDAY)).toBe("spare");
    expect(planProblem(draft({ ...spare, spareEnd: "" }), OSKAR_DATA, MONDAY)).toBeUndefined();
  });

  it("asks a repeat's end to be the day or after", () => {
    expect(
      planProblem(draft({ ...ok, repeat: "weekly", repeatTo: "2026-11-01" }), IDA_DATA, MONDAY),
    ).toBe("end");
    expect(
      planProblem(draft({ ...ok, repeat: "weekly", repeatTo: "2026-11-02" }), IDA_DATA, MONDAY),
    ).toBeUndefined();
    expect(
      planProblem(draft({ ...ok, repeat: "never", repeatTo: "2026-11-01" }), IDA_DATA, MONDAY),
    ).toBeUndefined();
  });
});

describe("the plan a draft saves", () => {
  it("sends what the institution lets the family set, and none of the rest", () => {
    expect(
      planRequest(
        draft({
          type: "picked_up_by",
          who: "Lise Testesen (Mor)",
          comment: "  ",
          spare: true,
          spareStart: "13:00",
          spareEnd: "14:00",
          spareComment: " Fodbold ",
          repeat: "every_2_weeks",
          repeatTo: "2026-12-31",
        }),
        IDA_DATA,
        MONDAY,
      ),
    ).toEqual({
      date: "2026-11-02",
      exit_type: "picked_up_by",
      entry: "08:00",
      exit: "16:00",
      exit_with: "Lise Testesen (Mor)",
      self_decider_start: null,
      self_decider_end: null,
      comment: null,
      spare_time: { start: "13:00", end: "14:00", comment: "Fodbold" },
      repeat: "every_2_weeks",
      repeat_to: "2026-12-31",
    });
    expect(
      planRequest(
        draft({
          type: "self_decider",
          comment: " Går selv ",
          spare: true,
          spareStart: "13:00",
          spareEnd: "14:00",
        }),
        IDA_DATA,
        MONDAY,
      ),
    ).toMatchObject({
      exit: null,
      self_decider_start: "15:00",
      self_decider_end: "16:00",
      comment: "Går selv",
      spare_time: { start: "13:00", end: "14:00", comment: null },
    });
    expect(
      planRequest(draft({ type: "send_home", entry: "", spare: true }), OSKAR_DATA, MONDAY),
    ).toMatchObject({ entry: null, exit: null, spare_time: null });
    expect(
      planRequest(draft({ type: "send_home", exit: "", spare: false }), IDA_DATA, MONDAY),
    ).toMatchObject({ exit: null, spare_time: null });
  });

  it("asks the overlap only of a repeat, and overwrites from the day at the earliest", () => {
    expect(overlapKey(draft(), MONDAY)).toBeUndefined();
    expect(overlapKey(draft({ repeat: "weekly" }), MONDAY)).toBe("weekly|");
    expect(overlapKey(draft({ repeat: "weekly", repeatTo: "2026-12-01" }), MONDAY)).toBe(
      "weekly|2026-12-01",
    );
    expect(overlapKey(draft({ scope: "day" }, THURSDAY), THURSDAY)).toBeUndefined();
    expect(overwritesFrom({ start: "2026-11-09", end: null }, "2026-11-02")).toBe("2026-11-09");
    expect(overwritesFrom({ start: "2026-10-01", end: null }, "2026-11-02")).toBe("2026-11-02");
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

  it("names a parent as Aula's list does", () => {
    expect(parentValue({ name: "Lise Testesen", relation: "Mor" })).toBe("Lise Testesen (Mor)");
    expect(parentValue({ name: "Lise Testesen", relation: "" })).toBe("Lise Testesen");
  });
});
