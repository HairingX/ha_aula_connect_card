import { describe, expect, it, vi } from "vitest";

import {
  checkApi,
  checkSick,
  childDaysOf,
  childrenOf,
  fetchOpeningHours,
  fetchVacations,
  plansOf,
  subscribeDays,
} from "../../src/core/api.ts";
import type { CallWS, ChildDay } from "../../src/core/types.ts";
import { transcript } from "../contract.ts";
import { FakeConnection, infoAnswer, present, sendingOffContract } from "../fake-hass.ts";
import { CHILDREN } from "../fixtures/week.ts";

const IDA = present(CHILDREN[0]);

// The events a subscription's transcript recorded, in order.
function events(command: string, name: string): unknown[] {
  return (transcript(command)[name] ?? []).flatMap(({ answers }) =>
    answers.filter((answer) => answer.type === "event").map((answer) => answer.event),
  );
}

function answering(reply: unknown): ReturnType<typeof vi.fn<CallWS>> {
  return vi.fn<CallWS>(() => Promise.resolve(reply as never));
}

const S11 = "S11 a date a week ahead";

describe("a child's days", () => {
  it("subscribes a child's range of days, not renewed on reconnect, and ends when told", async () => {
    const connection = new FakeConnection();
    const onData = vi.fn();
    const onEnded = vi.fn();
    await subscribeDays(
      connection,
      IDA,
      { start: "2026-12-07", end: "2026-12-14" },
      onData,
      onEnded,
    );
    const [subscription] = connection.subscriptions;
    expect(subscription?.message).toEqual({
      type: "aula_connect/day/subscribe",
      entry_id: "entry-a",
      child_id: 1001,
      start: "2026-12-07",
      end: "2026-12-14",
    });
    expect(subscription?.options).toEqual({ resubscribe: false });
    subscription?.callback(events("aula_connect/day/subscribe", S11)[0]);
    const data = present(onData.mock.calls[0]?.[0] as { days: ChildDay[] } | undefined);
    expect(data.days.map((day) => [day.date, day.kind, day.attends])).toEqual([
      ["2026-12-07", "school", true],
      ["2026-12-08", "no_school", false],
      ["2026-12-09", "no_school", false],
      ["2026-12-10", "no_school", false],
      ["2026-12-11", "no_school", false],
      ["2026-12-12", "weekend", false],
      ["2026-12-13", "weekend", false],
    ]);
    subscription?.callback({ ended: true });
    expect(onEnded).toHaveBeenCalledOnce();
  });

  it("reads every fact of a date as it is sent, the ends of its periods as last days", () => {
    const [event] = events(
      "aula_connect/day/subscribe",
      "S1 a closed Saturday with Friday's times carried",
    );
    const { days } = childDaysOf(event, { start: "2026-12-18", end: "2026-12-21" });
    const [friday, saturday] = days;
    expect(friday?.presence).toEqual({
      state: "gone",
      phase: "gone",
      since: null,
      check_in: "07:45",
      check_out: "12:53",
      location: null,
      comment: null,
    });
    expect(friday?.institution.hours).toEqual({ open: "06:30", close: "13:00", kind: "specific" });
    expect(friday?.planned?.leaves_by).toBe("13:00");
    expect(saturday?.institution.closure).toEqual({
      reason: "closed_period",
      name: "Juleferie",
      start: "2026-12-19",
      end: "2027-01-01",
    });
  });

  it("reads a value of a set it does not know as unknown, and what is missing as nothing", () => {
    sendingOffContract();
    const read = childDaysOf(
      {
        days: [
          {
            date: "2026-12-14",
            kind: "camp",
            attends: "yes",
            institution: { open: true, hours: { open: "06:30", close: "17:00", kind: "odd" } },
            presence: { state: "teleported", phase: "away", check_in: "7:05:30" },
            vacation: { source: "registered", start: "2026-12-14", end: "2026-12-15" },
          },
          { date: "not a day" },
        ],
      },
      { start: "2026-12-14", end: "2026-12-15" },
    );
    expect(read.start).toBe("2026-12-14");
    const [day] = read.days;
    expect(read.days).toHaveLength(1);
    expect([day?.kind, day?.attends, day?.institution.hours?.kind]).toEqual([
      "unknown",
      null,
      "unknown",
    ]);
    expect(day?.presence).toMatchObject({ state: "unknown", phase: "unknown", check_in: null });
    expect([day?.planned, day?.school, day?.holiday, day?.wrote]).toEqual([
      null,
      null,
      null,
      false,
    ]);
    expect(day?.vacation).toMatchObject({ vacation_id: null, end: "2026-12-14", comment: "" });
  });

  it("reads hours without a kind as unknown, and a day without a presence as no presence told", () => {
    sendingOffContract();
    const [day] = childDaysOf(
      { days: [{ date: "2026-12-14", institution: { hours: { open: "06:30", close: "17:00" } } }] },
      { start: "2026-12-14", end: "2026-12-15" },
    ).days;
    expect(day?.institution.hours?.kind).toBe("unknown");
    expect(day?.presence).toMatchObject({ state: null, phase: null, check_in: null });
  });

  it("reads the run of days off each date is in, and none where the child attends", () => {
    const [weekend] = events("aula_connect/day/subscribe", "S13 a plain weekend");
    const plain = childDaysOf(weekend, { start: "2026-12-11", end: "2026-12-15" }).days;
    expect(plain.map((day) => day.days_off)).toEqual([
      null,
      { start: "2026-12-12", end: "2026-12-14", weekend: true, name: null },
      { start: "2026-12-12", end: "2026-12-14", weekend: true, name: null },
      null,
    ]);
    const [christmas] = events(
      "aula_connect/day/subscribe",
      "S14 a closed period ending ahead of the dates asked for",
    );
    const run = childDaysOf(christmas, { start: "2026-12-18", end: "2026-12-23" }).days;
    expect(run.at(-1)?.days_off).toEqual({
      start: "2026-12-19",
      end: "2027-01-05",
      weekend: false,
      name: "Juleferie",
    });
  });

  it("reads a run of days off it cannot read as none, off strict mode", () => {
    sendingOffContract();
    const read = (days_off: unknown) =>
      childDaysOf(
        { days: [{ date: "2026-12-19", days_off }] },
        { start: "2026-12-19", end: "2026-12-20" },
      ).days[0]?.days_off;
    expect(read("Juleferie")).toBeNull();
    expect(read({ start: "2026-12-19", end: "2027-01-05", weekend: false })).toBeNull();
    expect(read(undefined)).toBeNull();
    expect(read({ start: "19-12", end: 5, weekend: "no", name: 7 })).toEqual({
      start: null,
      end: null,
      weekend: null,
      name: null,
    });
  });

  it("refuses a run of days off with a key the contract lacks, read strictly", () => {
    const [christmas] = events(
      "aula_connect/day/subscribe",
      "S14 a closed period ending ahead of the dates asked for",
    ) as { days: { days_off: unknown }[] }[];
    const days = (christmas?.days ?? []).map((day) => ({
      ...day,
      days_off: day.days_off === null ? null : { ...(day.days_off as object), length: 17 },
    }));
    expect(() => childDaysOf({ days }, { start: "2026-12-18", end: "2026-12-23" })).toThrow(
      "Aula Connect sent a run of days off outside its API",
    );
  });

  it("reads an event that is no object as the range asked, without a date", () => {
    sendingOffContract();
    expect(childDaysOf(null, { start: "2026-12-14", end: "2026-12-21" })).toEqual({
      start: "2026-12-14",
      end: "2026-12-21",
      days: [],
    });
  });
});

describe("plan_parsed_into_the_old_internal_fields", () => {
  it("reads the shared plan as the cards hold a plan: its way home's person, its series' days", () => {
    const [event] = events("aula_connect/day/subscribe", S11);
    const { days } = childDaysOf(event, { start: "2026-12-07", end: "2026-12-14" });
    expect(days[0]?.planned).toEqual({
      id: 7702,
      exit_type: "go_home_with",
      entry: "07:45",
      exit: "14:00",
      exit_with: {
        text: "Oliver Jensen (3.A)",
        name: "Oliver Jensen",
        relation: null,
        group: "3.A",
        kind: "child",
        pickup_id: null,
        key: "oliver jensen",
      },
      self_decider_start: null,
      self_decider_end: null,
      comment: null,
      spare_time: null,
      repeat: "every_2_weeks",
      in_series: true,
      repeat_from: "2026-11-23",
      repeat_to: null,
      parity: "even",
      leaves_by: "14:00",
      outside_opening_hours: false,
    });
  });

  it("takes a self-decider's interval, and the day before a series' end as its last", () => {
    const plans = plansOf(
      {
        start: "2026-12-14",
        end: "2026-12-15",
        days: [
          {
            date: "2026-12-14",
            plan: {
              id: 9,
              entry: null,
              exit: null,
              leaves_by: "15:00",
              exit_type: "self_decider",
              exit_with: null,
              self_decider: { start: "14:00", end: "15:00" },
              spare_time: null,
              comment: null,
              outside_opening_hours: false,
              series: { repeat: "weekly", start: "2026-12-07", end: "2027-01-04", parity: null },
            },
            locked: null,
            bounds: null,
            listed: [],
          },
        ],
        types: [],
        fields: { entry: true, exit: true, spare_time: true },
        custody: true,
        pickup: { parents: [], others: [] },
        often: { entry: [], exit: [], picked_up_by: [] },
      },
      { start: "2026-12-14", end: "2026-12-15" },
    );
    expect(plans.days[0]?.plan).toMatchObject({
      self_decider_start: "14:00",
      self_decider_end: "15:00",
      repeat: "weekly",
      in_series: true,
      repeat_from: "2026-12-07",
      repeat_to: "2027-01-03",
      parity: null,
      leaves_by: "15:00",
    });
  });
});

describe("the facts of a child that are no date's", () => {
  it("reads whether Aula registers its presence, its sick report and its pending requests", () => {
    const [event] = events("aula_connect/child/subscribe", "S9 the presence module is off");
    const [alma] = childrenOf(event);
    expect(alma).toMatchObject({
      registers_presence: false,
      sick_route: "tabulex",
      sick_report: { reported: false, can_report: true, cannot_report: null, can_undo: false },
      vacation_requests_pending: 0,
      timetable: true,
    });
  });

  it("reads what is not read yet as null", () => {
    sendingOffContract();
    const [child] = childrenOf({
      children: [{ entry_id: "e", child_id: 1, first_name: "A", name: "A B", sick_report: 3 }],
    });
    expect(child).toMatchObject({
      registers_presence: null,
      sick_route: null,
      sick_report: null,
      vacation_requests_pending: null,
      timetable: null,
    });
  });

  it("checks a sick report as Aula Connect answers it, sending nothing", async () => {
    const callWS = answering({
      route: "aula",
      sick_report: {
        reported: true,
        can_report: false,
        cannot_report: "already_reported",
        can_undo: true,
      },
    });
    await expect(checkSick(callWS, IDA)).resolves.toEqual({
      route: "aula",
      sick_report: {
        reported: true,
        can_report: false,
        cannot_report: "already_reported",
        can_undo: true,
      },
    });
  });
});

describe("vacations_list_as_vacation_list_sends_them", () => {
  it("lists the registrations and the requests' runs, each with its own ids", async () => {
    const callWS = answering({
      vacations: [
        {
          source: "registered",
          vacation_id: 4711,
          vacation_request_id: null,
          start: "2026-12-17",
          end: "2026-12-19",
          title: null,
          comment: "Hos bedsteforældre",
          editable: true,
        },
        {
          source: "request",
          vacation_id: null,
          vacation_request_id: 812,
          start: "2026-12-21",
          end: "2026-12-23",
          title: "Ferie i uge 51",
          comment: null,
          editable: false,
        },
      ],
    });
    await expect(fetchVacations(callWS, IDA)).resolves.toEqual([
      {
        source: "registered",
        vacation_id: 4711,
        vacation_request_id: null,
        start: "2026-12-17",
        end: "2026-12-18",
        title: null,
        comment: "Hos bedsteforældre",
        editable: true,
      },
      {
        source: "request",
        vacation_id: null,
        vacation_request_id: 812,
        start: "2026-12-21",
        end: "2026-12-22",
        title: "Ferie i uge 51",
        comment: "",
        editable: false,
      },
    ]);
  });
});

describe("the institution's days", () => {
  it("reads each day's institution as it is sent", async () => {
    const institution = {
      open: false,
      hours: null,
      closure: { reason: "closed_day", name: null, start: null, end: null },
    };
    const callWS = answering({ closed_days: [], days: [{ date: "2026-12-14", institution }] });
    const hours = await fetchOpeningHours(callWS, IDA, "2026-12-14", "2026-12-14");
    expect(hours.days).toEqual([{ date: "2026-12-14", institution }]);
  });
});

describe("today_is_the_clock_in_info_time_zone", () => {
  it("takes the time zone Aula Connect counts its days in from info", async () => {
    await expect(checkApi(answering(infoAnswer()))).resolves.toMatchObject({
      timeZone: "Europe/Copenhagen",
    });
    sendingOffContract();
    await expect(checkApi(answering({ ...infoAnswer(), time_zone: 3 }))).resolves.toMatchObject({
      timeZone: "Europe/Copenhagen",
    });
  });
});
