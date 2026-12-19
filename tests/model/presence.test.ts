import { describe, expect, it } from "vitest";

import { plansOf } from "../../src/core/api.ts";
import type { PlansData } from "../../src/core/types.ts";
import {
  common,
  effective,
  exitWith,
  hasField,
  lastPlanDay,
  leavesAt,
  childEnds,
  mattersDay,
  minutesOf,
  nextSchoolDay,
  parseClock,
  parseDay,
  problemsOf,
  requestOf,
  sameRequest,
  seriesCovers,
  valuesOf,
  type CheckOf,
  type PlanValues,
} from "../../src/model/presence.ts";
import { FRIDAY_PLAN, plansOf as fixture, THURSDAYS_PLAN } from "../fixtures/plans.ts";

const RANGE = { start: "2026-10-26", end: "2026-11-09" };

function data(childId: number): PlansData {
  return plansOf(fixture({ child_id: childId, ...RANGE }), RANGE);
}

const IDA = data(1001);
const OSKAR = data(1002);
const NONE = valuesOf(null);
const EXIT_ONLY: PlansData = { ...IDA, fields: { entry: false, exit: true, spare_time: false } };

function values(fields: Partial<PlanValues>): PlanValues {
  return { ...NONE, ...fields };
}

const CHECK: CheckOf = {
  name: "Ida",
  id: 1001,
  day: "2026-11-02",
  today: "2026-10-29",
  hours: undefined,
  scope: undefined,
  newName: false,
};

const SEND_HOME = values({ type: "send_home", entry: "08:00", exit: "15:00" });

describe("a time or a day as people write it", () => {
  it("reads a time of day in each way it is written, and nothing else", () => {
    expect(parseClock("1430")).toBe("14:30");
    expect(parseClock(" 8 ")).toBe("08:00");
    expect(parseClock("14:30")).toBe("14:30");
    expect(parseClock("7.05")).toBe("07:05");
    expect(parseClock("14,30")).toBe("14:30");
    expect(parseClock("")).toBe("");
    expect(parseClock("24")).toBeUndefined();
    expect(parseClock("12:60")).toBeUndefined();
    expect(parseClock("kl. 8")).toBeUndefined();
  });

  it("reads a time of 12 hours by its AM or PM, as Home Assistant writes it or typed", () => {
    expect(parseClock("2:30\u202fPM")).toBe("14:30");
    expect(parseClock("2.30pm")).toBe("14:30");
    expect(parseClock("2 p.m.")).toBe("14:00");
    expect(parseClock("230P")).toBe("14:30");
    expect(parseClock("12:15 AM")).toBe("00:15");
    expect(parseClock("12 pm")).toBe("12:00");
    expect(parseClock("7:05 a.m.")).toBe("07:05");
    expect(parseClock("13:00 PM")).toBeUndefined();
    expect(parseClock("0:30 AM")).toBeUndefined();
    expect(parseClock("2:30 om")).toBeUndefined();
  });

  it("reads the AM and PM of the language Home Assistant speaks", () => {
    const periods = { am: "午前", pm: "午後" };
    expect(parseClock("午後2:30", periods)).toBe("14:30");
    expect(parseClock("午前 9:00", periods)).toBe("09:00");
    expect(parseClock("2:30 PM", periods)).toBe("14:30");
    expect(parseClock("2:30 م", { am: "ص", pm: "م" })).toBe("14:30");
  });

  it("reads a day with or without its year, the next such day where it has none", () => {
    expect(parseDay("18.12", "2026-11-02")).toBe("2026-12-18");
    expect(parseDay("18/12/26", "2026-11-02")).toBe("2026-12-18");
    expect(parseDay("5-1-2027", "2026-11-02")).toBe("2027-01-05");
    expect(parseDay("2026-12-18", "2026-11-02")).toBe("2026-12-18");
    expect(parseDay("1.10", "2026-11-02")).toBe("2027-10-01");
    expect(parseDay("18.12.", "2026-11-02")).toBe("2026-12-18");
    expect(parseDay(" ", "2026-11-02")).toBe("");
    expect(parseDay("31.11", "2026-11-02")).toBeUndefined();
    expect(parseDay("2026-02-30", "2026-11-02")).toBeUndefined();
    expect(parseDay("jul", "2026-11-02")).toBeUndefined();
  });

  it("reads a leap day without its year as the next year that has one", () => {
    expect(parseDay("29.2", "2027-03-01")).toBe("2028-02-29");
    expect(parseDay("29.2", "2028-01-10")).toBe("2028-02-29");
    expect(parseDay("29.2.2027", "2027-01-10")).toBeUndefined();
  });
});

describe("a day's values", () => {
  it("are a plan's, and none for a day without one", () => {
    expect(valuesOf(THURSDAYS_PLAN)).toEqual({
      type: "picked_up_by",
      entry: "08:00",
      exit: "15:30",
      selfStart: "",
      selfEnd: "",
      who: "Lise Testesen (Mor)",
      with: "",
      comment: "Tager cyklen med",
      spare: false,
      spareStart: "",
      spareEnd: "",
      spareComment: "",
      repeat: "weekly",
      repeatTo: "2026-12-17",
    });
    expect(valuesOf(FRIDAY_PLAN)).toMatchObject({
      type: "self_decider",
      exit: "",
      selfStart: "14:00",
      spare: true,
      spareComment: "Fodbold",
    });
    expect(
      valuesOf({ ...FRIDAY_PLAN, spare_time: { start: "13:00", end: "14:00", comment: null } }),
    ).toMatchObject({ spareComment: "" });
    expect(
      valuesOf({ ...THURSDAYS_PLAN, exit_type: "go_home_with", exit_with: "Alma" }),
    ).toMatchObject({
      who: "",
      with: "Alma",
    });
    expect(valuesOf({ ...THURSDAYS_PLAN, exit_with: null })).toMatchObject({ who: "" });
    expect(NONE).toMatchObject({ type: null, repeat: "never", spare: false, repeatTo: "" });
  });

  it("take what the sheet changed only where the institution has the field and the way home", () => {
    expect(hasField(OSKAR, "entry")).toBe(true);
    expect(hasField(OSKAR, "exit")).toBe(false);
    expect(hasField(OSKAR, "spareStart")).toBe(false);
    expect(hasField(OSKAR, "comment")).toBe(true);
    const touched = {
      type: "self_decider" as const,
      exit: "15:00",
      entry: undefined,
      comment: "Cykel",
    };
    expect(effective(NONE, touched, OSKAR)).toMatchObject({
      type: null,
      exit: "",
      comment: "Cykel",
    });
    expect(effective(NONE, touched, IDA, "Alma (3.B)")).toMatchObject({
      type: "self_decider",
      exit: "15:00",
      with: "Alma (3.B)",
    });
  });

  it("name who collects the child or whom it goes home with, and no one else", () => {
    expect(exitWith(values({ type: "picked_up_by", who: " Mor " }))).toBe("Mor");
    expect(exitWith(values({ type: "picked_up_by", who: " " }))).toBeNull();
    expect(exitWith(values({ type: "go_home_with", with: "Alma" }))).toBe("Alma");
    expect(exitWith(values({ type: "go_home_with" }))).toBeNull();
    expect(exitWith(values({ type: "send_home", who: "Mor" }))).toBeNull();
  });
});

describe("the plan a day saves", () => {
  it("sends the times the institution lets the family set, and none of the rest", () => {
    expect(requestOf(valuesOf(FRIDAY_PLAN), IDA, "2026-10-30", undefined, FRIDAY_PLAN)).toEqual({
      date: "2026-10-30",
      exit_type: "self_decider",
      entry: "08:15",
      exit: null,
      exit_with: null,
      self_decider_start: "14:00",
      self_decider_end: "15:00",
      comment: null,
      spare_time: { start: "13:00", end: "14:00", comment: "Fodbold" },
      repeat: "never",
      repeat_to: null,
    });
    expect(
      requestOf(
        values({ ...valuesOf(FRIDAY_PLAN), spareComment: " ", comment: " Hej " }),
        OSKAR,
        "2026-10-30",
        undefined,
        null,
      ),
    ).toMatchObject({ entry: "08:15", exit: null, comment: "Hej", spare_time: null });
    expect(
      requestOf(values({ ...SEND_HOME, exit: "" }), IDA, "2026-11-02", undefined, null),
    ).toMatchObject({ exit: null, entry: "08:00" });
    expect(requestOf(SEND_HOME, EXIT_ONLY, "2026-11-02", undefined, null)).toMatchObject({
      entry: null,
      exit: "15:00",
    });
    expect(
      requestOf(values({ type: "self_decider" }), IDA, "2026-11-02", undefined, null),
    ).toMatchObject({ entry: null, self_decider_start: null, self_decider_end: null });
    expect(
      requestOf(
        values({ ...valuesOf(FRIDAY_PLAN), spareComment: "" }),
        IDA,
        "2026-10-30",
        undefined,
        null,
      ).spare_time,
    ).toEqual({ start: "13:00", end: "14:00", comment: null });
  });

  it("repeats never for a day of a series changed alone, keeping the series' end", () => {
    const thursday = valuesOf(THURSDAYS_PLAN);
    expect(requestOf(thursday, IDA, "2026-11-05", "day", THURSDAYS_PLAN)).toMatchObject({
      repeat: "never",
      repeat_to: "2026-12-17",
    });
    expect(requestOf(thursday, IDA, "2026-11-05", "day", null)).toMatchObject({
      repeat_to: null,
    });
    expect(requestOf(thursday, IDA, "2026-11-05", "series", THURSDAYS_PLAN)).toMatchObject({
      repeat: "weekly",
      repeat_to: "2026-12-17",
    });
    expect(
      requestOf({ ...thursday, repeatTo: "" }, IDA, "2026-11-05", "series", THURSDAYS_PLAN),
    ).toMatchObject({ repeat_to: null });
    expect(
      requestOf({ ...thursday, repeat: "never" }, IDA, "2026-11-05", undefined, THURSDAYS_PLAN),
    ).toMatchObject({ repeat_to: null });
    const request = requestOf(thursday, IDA, "2026-11-05", "day", THURSDAYS_PLAN);
    expect(sameRequest(request, { ...request })).toBe(true);
    expect(sameRequest(request, { ...request, comment: null })).toBe(false);
  });
});

describe("the day that matters", () => {
  it("is today until the last child has left, then the next school day", () => {
    expect(nextSchoolDay("2026-10-29")).toBe("2026-10-30");
    expect(nextSchoolDay("2026-10-30")).toBe("2026-11-02");
    expect(minutesOf("15:30")).toBe(930);
    expect(mattersDay("2026-10-29", 900, ["15:30", "14:00"])).toBe("2026-10-29");
    expect(mattersDay("2026-10-29", 930, ["15:30", "14:00"])).toBe("2026-10-30");
    expect(mattersDay("2026-10-29", 1439, [])).toBe("2026-10-29");
    expect(mattersDay("2026-10-31", 600, [])).toBe("2026-11-02");
  });

  it("passes over the days off as the next school day", () => {
    const off = (day: string): boolean => day === "2026-10-30" || day === "2026-11-02";
    expect(nextSchoolDay("2026-10-29", off)).toBe("2026-11-03");
    expect(mattersDay("2026-10-29", 930, ["15:30"], off)).toBe("2026-11-03");
    expect(mattersDay("2026-10-31", 600, [], off)).toBe("2026-11-03");
  });

  it("takes a child without a time to leave as staying until its institution closes", () => {
    const ends = [
      { leaves: "12:00", closes: "17:00" },
      { leaves: undefined, closes: "17:00" },
      { leaves: undefined, closes: undefined },
    ];
    expect(childEnds(ends)).toEqual(["12:00", "17:00"]);
    expect(mattersDay("2026-10-29", 13 * 60, childEnds(ends))).toBe("2026-10-29");
    expect(mattersDay("2026-10-29", 17 * 60, childEnds(ends))).toBe("2026-10-30");
  });

  it("knows when a child leaves by its plan", () => {
    expect(leavesAt(THURSDAYS_PLAN)).toBe("15:30");
    expect(leavesAt(FRIDAY_PLAN)).toBe("15:00");
    expect(leavesAt({ ...FRIDAY_PLAN, self_decider_end: null })).toBeUndefined();
    expect(leavesAt(null)).toBeUndefined();
    expect(lastPlanDay("2026-10-29")).toBe("2027-10-28");
  });
});

describe("the days a series covers", () => {
  it("are its weekday from its first day, every week or every other, up to its end", () => {
    expect(seriesCovers("weekly", null, "2026-10-29", "2026-11-05")).toBe(true);
    expect(seriesCovers("weekly", null, "2026-10-29", "2026-11-04")).toBe(false);
    expect(seriesCovers("every_2_weeks", null, "2026-10-29", "2026-11-05")).toBe(false);
    expect(seriesCovers("every_2_weeks", null, "2026-10-29", "2026-11-12")).toBe(true);
    expect(seriesCovers("weekly", "2026-11-06", "2026-10-29", "2026-11-12")).toBe(false);
    expect(seriesCovers("never", null, "2026-10-29", "2026-10-29")).toBe(true);
    expect(seriesCovers("never", null, "2026-10-29", "2026-11-05")).toBe(false);
    expect(seriesCovers("weekly", "2026-11-05", "2026-10-29", "2026-11-05")).toBe(true);
    expect(seriesCovers("weekly", null, "2026-10-29", "2026-10-22")).toBe(false);
  });
});

describe("checking a day as Aula checks it", () => {
  const keys = (found: ReturnType<typeof problemsOf>): string[] =>
    found.map((problem) => `${problem.field}:${problem.key}`);

  it("finds nothing wrong with a full day", () => {
    expect(problemsOf(SEND_HOME, IDA, CHECK)).toEqual([]);
    expect(problemsOf(values({ entry: "08:00" }), { ...IDA, types: [] }, CHECK)).toEqual([]);
  });

  it("asks how the child goes home, and when, by the way home", () => {
    expect(keys(problemsOf(values({ entry: "08:00" }), IDA, CHECK))).toEqual(["type:kgNeedType"]);
    expect(keys(problemsOf(values({ type: "picked_up_by", entry: "08:00" }), IDA, CHECK))).toEqual([
      "exit:kgNeedPickedUp",
      "who:kgNeedWho",
    ]);
    expect(keys(problemsOf(values({ type: "send_home", entry: "08:00" }), IDA, CHECK))).toEqual([
      "exit:kgNeedSentHome",
    ]);
    expect(keys(problemsOf(values({ type: "go_home_with", entry: "08:00" }), IDA, CHECK))).toEqual([
      "exit:kgNeedGoes",
      "with-1001:kgNeedWith",
    ]);
    expect(keys(problemsOf(values({ type: "send_home", entry: "08:00" }), OSKAR, CHECK))).toEqual(
      [],
    );
  });

  it("asks a name the family adds to have 2 to 100 characters", () => {
    const named = (who: string): string[] =>
      keys(
        problemsOf(values({ ...SEND_HOME, type: "picked_up_by", who }), IDA, {
          ...CHECK,
          newName: true,
        }),
      );
    expect(named("A")).toEqual(["who:kgNameLength"]);
    expect(named("A".repeat(101))).toEqual(["who:kgNameLength"]);
    expect(named("Moster Ane")).toEqual([]);
    expect(
      keys(problemsOf(values({ ...SEND_HOME, type: "picked_up_by", who: "A" }), IDA, CHECK)),
    ).toEqual([]);
  });

  it("asks a child deciding itself for an interval after it comes", () => {
    const self = (fields: Partial<PlanValues>): string[] =>
      keys(problemsOf(values({ type: "self_decider", entry: "08:00", ...fields }), IDA, CHECK));
    expect(self({})).toEqual(["selfStart:kgNeedSelfStart", "selfEnd:kgNeedSelfEnd"]);
    expect(self({ selfStart: "15:00", selfEnd: "14:00" })).toEqual(["selfEnd:kgSelfOrder"]);
    expect(self({ selfStart: "07:00", selfEnd: "14:00" })).toEqual(["selfStart:kgSelfAfterEntry"]);
    expect(self({ selfStart: "14:00", selfEnd: "15:00" })).toEqual([]);
  });

  it("asks when the child comes, before it goes", () => {
    expect(keys(problemsOf({ ...SEND_HOME, entry: "" }, IDA, CHECK))).toEqual([
      "entry:kgNeedEntry",
    ]);
    const late = problemsOf({ ...SEND_HOME, entry: "16:00" }, IDA, CHECK);
    expect(late).toEqual([
      { field: "entry", key: "kgEntryOrder", values: { name: "Ida", exit: "send_home" } },
    ]);
  });

  it("asks the times to be within the institution's hours", () => {
    const hours = { open: "06:30", close: "17:00" };
    expect(problemsOf({ ...SEND_HOME, exit: "17:30" }, IDA, { ...CHECK, hours })).toEqual([
      {
        field: "exit",
        key: "kgOutsideHours",
        values: { name: "Ida", open: "06:30", close: "17:00" },
      },
    ]);
    expect(keys(problemsOf({ ...SEND_HOME, entry: "06:00" }, IDA, { ...CHECK, hours }))).toEqual([
      "entry:kgOutsideHours",
    ]);
    expect(
      keys(
        problemsOf(
          values({ type: "self_decider", entry: "08:00", selfStart: "14:00", selfEnd: "18:00" }),
          IDA,
          { ...CHECK, hours },
        ),
      ),
    ).toEqual(["selfEnd:kgOutsideHours"]);
    expect(
      keys(
        problemsOf(
          values({ type: "self_decider", entry: "08:00", selfStart: "14:00", selfEnd: "16:00" }),
          OSKAR,
          { ...CHECK, hours },
        ),
      ),
    ).toEqual([]);
    expect(problemsOf(SEND_HOME, IDA, { ...CHECK, hours })).toEqual([]);
    expect(problemsOf({ ...SEND_HOME, entry: "05:00" }, EXIT_ONLY, { ...CHECK, hours })).toEqual(
      [],
    );
  });

  it("asks a comment and an activity's to be short, and the activity for its times", () => {
    const long = "x".repeat(252);
    expect(problemsOf({ ...SEND_HOME, comment: long }, IDA, CHECK)).toEqual([
      { field: "comment", key: "kgTooLong", values: { name: "Ida", n: 2 } },
    ]);
    const spare = (fields: Partial<PlanValues>): string[] =>
      keys(problemsOf({ ...SEND_HOME, spare: true, ...fields }, IDA, CHECK));
    expect(spare({})).toEqual(["spareStart:kgNeedSpare"]);
    expect(spare({ spareStart: "14:00" })).toEqual(["spareStart:kgNeedSpare"]);
    expect(spare({ spareStart: "14:00", spareEnd: "13:00" })).toEqual(["spareEnd:kgSpareOrder"]);
    expect(spare({ spareStart: "13:00", spareEnd: "14:00", spareComment: long })).toEqual([
      "spareComment:kgTooLong",
    ]);
    expect(keys(problemsOf({ ...SEND_HOME, spare: true }, OSKAR, CHECK))).toEqual([]);
  });

  it("asks a repeat's end to be the day or after, and within a year", () => {
    const repeat = (repeatTo: string, scope?: "day"): string[] =>
      keys(
        problemsOf({ ...SEND_HOME, repeat: "weekly", repeatTo }, IDA, {
          ...CHECK,
          scope,
        }),
      );
    expect(repeat("2026-11-01")).toEqual(["repeatTo:kgEndBefore"]);
    expect(repeat("2027-10-29")).toEqual(["repeatTo:kgEndFar"]);
    expect(repeat("2026-12-17")).toEqual([]);
    expect(repeat("")).toEqual([]);
    expect(repeat("2026-11-01", "day")).toEqual([]);
    expect(keys(problemsOf({ ...SEND_HOME, repeatTo: "2026-11-01" }, IDA, CHECK))).toEqual([]);
  });
});

describe("a value of several children", () => {
  it("is theirs where all agree, and none where they differ or there are none", () => {
    expect(common([], "")).toBe("");
    expect(common(["15:00", "15:00"], "")).toBe("15:00");
    expect(common(["15:00", "16:00"], "")).toBe("");
  });
});
