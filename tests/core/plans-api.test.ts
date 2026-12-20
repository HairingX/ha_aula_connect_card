import { describe, expect, it, vi } from "vitest";

import {
  actionErrorText,
  addPickup,
  deletePickup,
  deletePlanRepeat,
  fetchGoHomeWith,
  fetchPlanOverlap,
  plansOf,
  savePlan,
  subscribePlans,
} from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import type { CallWS, PlanRequest } from "../../src/core/types.ts";
import { FRIDAY, FRIDAY_PLAN, THURSDAYS, THURSDAYS_PLAN, used } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { FakeConnection, present, sendingOffContract, wirePlans, wsError } from "../fake-hass.ts";

const t = translator("en");
const IDA = present(CHILDREN[0]);
const RANGE = { start: "2026-10-26", end: "2026-11-09" };

function answering(reply: unknown): ReturnType<typeof vi.fn<CallWS>> {
  return vi.fn<CallWS>(() => Promise.resolve(reply as never));
}

describe("a child's coming and going, as Aula Connect sends it", () => {
  it("takes the days' plans, the types and fields offered, the custody and who may collect", () => {
    expect(
      plansOf(
        wirePlans({
          start: "2026-10-26",
          end: "2026-11-02",
          days: [
            {
              date: "2026-10-29",
              plan: THURSDAYS,
              locked: null,
              bounds: { earliest: "06:30", latest: "17:00" },
            },
            { date: "2026-10-30", plan: FRIDAY, locked: "vacation" },
            { date: "2026-10-31", plan: null, locked: "weekend" },
          ],
          types: ["send_home", "picked_up_by"],
          fields: { entry: true, exit: false, spare_time: true },
          custody: true,
          pickup: {
            parents: [{ name: "Lise Testesen", relation: "Mor" }],
            others: [{ id: 501, name: "Mormor Grethe" }],
          },
          often: {
            entry: used(["08:00", "07:45", "07:30", "07:15", "07:00", "06:45"]),
            exit: used(["15:30"]),
            picked_up_by: used(["Mormor Grethe"]),
          },
        }),
        RANGE,
      ),
    ).toEqual({
      start: "2026-10-26",
      end: "2026-11-02",
      days: [
        {
          date: "2026-10-29",
          plan: THURSDAYS_PLAN,
          locked: null,
          bounds: { earliest: "06:30", latest: "17:00" },
          listed: [],
        },
        { date: "2026-10-30", plan: FRIDAY_PLAN, locked: "vacation", bounds: null, listed: [] },
      ],
      types: ["picked_up_by", "send_home"],
      fields: { entry: true, exit: false, spare_time: true },
      custody: true,
      pickup: {
        parents: [
          {
            key: "lise testesen",
            name: "Lise Testesen",
            relation: "Mor",
            text: "Lise Testesen (Mor)",
          },
        ],
        others: [{ id: 501, key: "mormor grethe", name: "Mormor Grethe" }],
      },
      often: {
        entry: used(["08:00", "07:45", "07:30", "07:15", "07:00", "06:45"]),
        exit: used(["15:30"]),
        picked_up_by: used(["Mormor Grethe"]),
      },
    });
  });

  it("reads a value of a set it does not know as unknown, and what is missing as nothing", () => {
    sendingOffContract();
    expect(
      plansOf(
        {
          days: [
            {
              date: "2026-10-31",
              plan: {
                exit_type: "teleport",
                series: { repeat: "daily" },
                spare_time: { start: "13:00" },
              },
              locked: "moon",
              bounds: { earliest: "06:30" },
            },
            { date: "29/10", plan: null },
            { plan: null },
          ],
          types: ["send_home", "teleport"],
          pickup: {
            parents: [
              { key: "uden relation", name: "Uden relation", text: "Uden relation" },
              { key: "uden tekst", name: "Uden tekst" },
              { name: "Uden nøgle" },
              {},
            ],
            others: [{ id: "502", name: "Nabo" }, { id: 503 }],
          },
          often: {
            entry: [{ value: "8.15" }, 745],
            picked_up_by: [{ value: "" }, { value: 7 }, 7],
          },
        },
        RANGE,
      ),
    ).toEqual({
      ...RANGE,
      days: [
        {
          date: "2026-10-31",
          plan: {
            id: null,
            exit_type: "unknown",
            entry: null,
            exit: null,
            exit_with: null,
            self_decider_start: null,
            self_decider_end: null,
            comment: null,
            spare_time: null,
            repeat: "unknown",
            in_series: false,
            repeat_from: null,
            repeat_to: null,
            parity: null,
            leaves_by: null,
            outside_opening_hours: false,
          },
          locked: "unknown",
          bounds: null,
          listed: [],
        },
      ],
      types: ["send_home"],
      fields: { entry: false, exit: false, spare_time: false },
      custody: false,
      pickup: {
        parents: [
          { key: "uden relation", name: "Uden relation", relation: "", text: "Uden relation" },
        ],
        others: [],
      },
      often: { entry: [], exit: [], picked_up_by: [] },
    });
  });

  it("reads a series without its repeat as repeating in a way unknown", () => {
    sendingOffContract();
    const read = plansOf(
      { days: [{ date: "2026-10-31", plan: { series: { start: "2026-10-31" } } }] },
      RANGE,
    );
    expect(read.days[0]?.plan?.repeat).toBe("unknown");
  });

  it("takes nothing it does not know: the range asked, no days, nothing offered, no custody", () => {
    sendingOffContract();
    expect(plansOf(null, RANGE)).toEqual({
      ...RANGE,
      days: [],
      types: [],
      fields: { entry: false, exit: false, spare_time: false },
      custody: false,
      pickup: { parents: [], others: [] },
      often: { entry: [], exit: [], picked_up_by: [] },
    });
  });

  it("is subscribed for a child and a range, ending when Aula Connect ends it", async () => {
    const connection = new FakeConnection();
    const onData = vi.fn();
    const onEnded = vi.fn();
    await subscribePlans(connection, IDA, RANGE, onData, onEnded);
    const [subscription] = connection.subscriptions;
    expect(subscription?.message).toEqual({
      type: "aula_connect/plan/subscribe",
      entry_id: "entry-a",
      child_id: 1001,
      ...RANGE,
    });
    expect(subscription?.options).toEqual({ resubscribe: false });
    subscription?.callback({ days: [], custody: true });
    expect(onData).toHaveBeenCalledWith(expect.objectContaining({ ...RANGE, custody: true }));
    subscription?.callback({ ended: true });
    expect(onEnded).toHaveBeenCalledOnce();
    expect(onData).toHaveBeenCalledOnce();
  });
});

describe("the changes to a child's coming and going", () => {
  const REQUEST: PlanRequest = {
    date: "2026-11-05",
    exit_type: "send_home",
    entry: "08:00",
    exit: "15:00",
    exit_with: null,
    self_decider_start: null,
    self_decider_end: null,
    comment: null,
    spare_time: null,
    repeat: "weekly",
    repeat_to: null,
    scope: null,
  };

  const { repeat_to: repeatEnd, ...REQUEST_SENT_REST } = REQUEST;
  const REQUEST_SENT = { ...REQUEST_SENT_REST, repeat_end: repeatEnd };

  it("asks the overlap of a repeat by its last day, and reads none where Aula tells none", async () => {
    const callWS = answering({ overlap: { start: "2026-11-12", end: "2026-12-18" } });
    expect(await fetchPlanOverlap(callWS, IDA, "2026-11-05", "weekly", null)).toEqual({
      start: "2026-11-12",
      end: "2026-12-17",
    });
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/plan/overlap/get",
      entry_id: "entry-a",
      child_id: 1001,
      date: "2026-11-05",
      repeat: "weekly",
      repeat_end: null,
    });
    expect(
      await fetchPlanOverlap(
        answering({ overlap: { start: "2026-11-12", end: null } }),
        IDA,
        "2026-11-05",
        "weekly",
        "2026-12-31",
      ),
    ).toEqual({ start: "2026-11-12", end: null });
    expect(
      await fetchPlanOverlap(answering({ overlap: null }), IDA, "2026-11-05", "weekly", null),
    ).toBeNull();
    sendingOffContract();
    expect(
      await fetchPlanOverlap(answering({ overlap: {} }), IDA, "2026-11-05", "weekly", null),
    ).toBeNull();
    expect(await fetchPlanOverlap(answering(null), IDA, "2026-11-05", "weekly", null)).toBeNull();
  });

  it("saves a plan, deletes a series from a day, and adds and deletes a name, each once", async () => {
    const callWS = answering({ after_error: false });
    await savePlan(callWS, IDA, REQUEST);
    await deletePlanRepeat(callWS, IDA, 11, "2026-11-05");
    await addPickup(callWS, "entry-a", [1001, 1002], "Mormor Grethe");
    await deletePickup(callWS, "entry-a", 501);
    expect(callWS.mock.calls.map(([message]) => message)).toEqual([
      {
        type: "aula_connect/plan/save",
        entry_id: "entry-a",
        child_id: 1001,
        ...REQUEST_SENT,
      },
      {
        type: "aula_connect/plan/repeat/delete",
        entry_id: "entry-a",
        child_id: 1001,
        plan_id: 11,
        date: "2026-11-05",
      },
      {
        type: "aula_connect/pickup/create",
        entry_id: "entry-a",
        child_ids: [1001, 1002],
        name: "Mormor Grethe",
      },
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 501 },
    ]);
  });

  it("lists the children a child may go home with, by name and group", async () => {
    sendingOffContract();
    const callWS = answering({
      children: [{ name: "Alma Jensen", group: "3.B" }, { name: "Viggo Holm" }, { group: "3.B" }],
    });
    expect(await fetchGoHomeWith(callWS, IDA)).toEqual([
      { name: "Alma Jensen", group: "3.B" },
      { name: "Viggo Holm", group: null },
    ]);
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/go_home_with/list",
      entry_id: "entry-a",
      child_id: 1001,
    });
    expect(await fetchGoHomeWith(answering(null), IDA)).toEqual([]);
  });

  it("says what failed, and that a change Aula did not take was not done", () => {
    const plan = actionErrorText;
    expect(plan(wsError("unknown_command", "x"), t)).toBe(t("actionFailed"));
    expect(plan(wsError("not_supported", "x"), t)).toBe(t("actionNotSupported"));
    expect(plan(wsError("not_allowed", "x"), t)).toBe(t("actionNotAllowed"));
    expect(plan(wsError("not_found", "x"), t)).toBe(t("actionNotFound"));
    expect(plan(wsError("invalid_format", "Too long"), t)).toBe(t("actionInvalid"));
    expect(plan({ code: "invalid_format" }, t)).toBe(t("actionInvalid"));
    expect(plan(wsError("home_assistant_error", "Timeout"), t)).toBe(
      "It could not be done in Aula just now. Try again later.",
    );
  });
});
