import { describe, expect, it } from "vitest";

import { plansOf } from "../../src/core/api.ts";
import type { PlansData } from "../../src/core/types.ts";
import {
  common,
  effective,
  exitWith,
  hasField,
  minutesOf,
  parseClock,
  parseDay,
  planOf,
  requestOf,
  sameRequest,
  seriesCovers,
  valuesOf,
  type PlanValues,
} from "../../src/model/presence.ts";
import { FRIDAY_PLAN, plansOf as fixture, THURSDAYS_PLAN } from "../fixtures/plans.ts";
import { wirePlans } from "../fixtures/wire.ts";
import { present } from "../fake-hass.ts";

const RANGE = { start: "2026-10-26", end: "2026-11-09" };

function data(childId: number): PlansData {
  return plansOf(wirePlans(fixture({ child_id: childId, ...RANGE })), RANGE);
}

const IDA = data(1001);
const OSKAR = data(1002);
const NONE = valuesOf(null);

function values(fields: Partial<PlanValues>): PlanValues {
  return { ...NONE, ...fields };
}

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
      valuesOf({
        ...THURSDAYS_PLAN,
        exit_type: "go_home_with",
        exit_with: { ...present(THURSDAYS_PLAN.exit_with), text: "Alma", kind: "child" },
      }),
    ).toMatchObject({
      who: "",
      with: "Alma",
    });
    expect(valuesOf({ ...THURSDAYS_PLAN, exit_type: "unknown", repeat: "unknown" })).toMatchObject({
      type: null,
      who: "",
      repeat: "never",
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
  it("sends the values as they are written, whatever the institution offers", () => {
    expect(requestOf(valuesOf(FRIDAY_PLAN), "2026-10-30", undefined)).toEqual({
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
      scope: null,
    });
    expect(
      requestOf(
        values({ ...valuesOf(FRIDAY_PLAN), spareComment: " ", comment: " Hej " }),
        "2026-10-30",
        undefined,
      ),
    ).toMatchObject({ entry: "08:15", comment: "Hej", spare_time: { comment: null } });
    expect(requestOf(values({ ...SEND_HOME, exit: "" }), "2026-11-02", undefined)).toMatchObject({
      exit: null,
      entry: "08:00",
    });
    expect(requestOf(values({ type: "self_decider" }), "2026-11-02", undefined)).toMatchObject({
      entry: null,
      self_decider_start: null,
      self_decider_end: null,
    });
    expect(
      requestOf(values({ ...SEND_HOME, spare: true }), "2026-11-02", undefined).spare_time,
    ).toEqual({ start: null, end: null, comment: null });
  });

  it("names its scope for a day of a series, and shows a day alone without a repeat", () => {
    const thursday = valuesOf(THURSDAYS_PLAN);
    expect(requestOf(thursday, "2026-11-05", "day")).toMatchObject({
      repeat: "never",
      repeat_to: null,
      scope: "day",
    });
    expect(requestOf(thursday, "2026-11-05", "series")).toMatchObject({
      repeat: "weekly",
      repeat_to: "2026-12-17",
      scope: "series",
    });
    expect(requestOf({ ...thursday, repeatTo: "" }, "2026-11-05", "series")).toMatchObject({
      repeat_to: null,
    });
    expect(requestOf({ ...thursday, repeat: "never" }, "2026-11-05", undefined)).toMatchObject({
      repeat_to: null,
      scope: null,
    });
    const request = requestOf(thursday, "2026-11-05", "day");
    expect(sameRequest(request, { ...request })).toBe(true);
    expect(sameRequest(request, { ...request, comment: null })).toBe(false);
  });
});

describe("a clock's minutes", () => {
  it("count the minutes of a time", () => {
    expect(minutesOf("15:30")).toBe(930);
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

describe("a value of several children", () => {
  it("is theirs where all agree, and none where they differ or there are none", () => {
    expect(common([], "")).toBe("");
    expect(common(["15:00", "15:00"], "")).toBe("15:00");
    expect(common(["15:00", "16:00"], "")).toBe("");
  });
});

describe("a plan made from what is saved", () => {
  it("tells no time the child leaves by, as only Aula Connect tells it", () => {
    const request = requestOf(valuesOf(FRIDAY_PLAN), "2026-10-30", undefined);
    expect(planOf(request, IDA).leaves_by).toBeNull();
    expect(
      planOf(requestOf(values({ spare: true }), "2026-10-30", undefined), IDA).spare_time,
    ).toBeNull();
  });
});

describe("who_is_shown_from_person, of a plan written", () => {
  it("names a guardian or a name saved as the pickup list holds them, and anyone else by the text", () => {
    const written = (who: string): ReturnType<typeof planOf>["exit_with"] =>
      planOf(
        requestOf(values({ type: "picked_up_by", exit: "15:30", who }), "2026-10-30", undefined),
        IDA,
      ).exit_with;
    expect(written("Lise Testesen (Mor)")).toEqual({
      text: "Lise Testesen (Mor)",
      name: "Lise Testesen",
      relation: "Mor",
      group: null,
      kind: "guardian",
      pickup_id: null,
      key: "lise testesen",
    });
    expect(written("Mormor Grethe")).toEqual({
      text: "Mormor Grethe",
      name: "Mormor Grethe",
      relation: null,
      group: null,
      kind: "pickup_name",
      pickup_id: 501,
      key: "mormor grethe",
    });
    expect(written("Faster Inge")).toEqual({
      text: "Faster Inge",
      name: null,
      relation: null,
      group: null,
      kind: null,
      pickup_id: null,
      key: null,
    });
  });
});
