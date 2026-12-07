import { describe, expect, it } from "vitest";

import type { Child, PlanDay, UnsettledChange } from "../../src/core/types.ts";
import { listedMessage, listedPlans, type ListedAbout } from "../../src/ui/listed.ts";
import type { Change, Pending } from "../../src/ui/ledger.ts";
import { FRIDAY, THURSDAYS } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { listedChange } from "../fixtures/unsettled.ts";

const [IDA, OSKAR] = CHILDREN as [Child, Child];

// Ida's plans as read: her weekly Thursdays, a Friday of its own, and a day with none.
const IDA_DAYS: PlanDay[] = [
  { date: "2026-10-30", plan: FRIDAY, locked: null },
  { date: "2026-11-04", plan: null, locked: null },
  { date: "2026-11-05", plan: THURSDAYS, locked: null },
];

const ABOUT: ListedAbout = {
  children: CHILDREN,
  name: (child) => child.first_name,
  zone: "Europe/Copenhagen",
  names: (_entryId, childId) => (childId === IDA.child_id ? [{ id: 41, name: "Mormor" }] : []),
  days: (childId) => (childId === IDA.child_id ? IDA_DAYS : []),
};

function listed(
  change: string,
  args: Record<string, unknown>,
  status: UnsettledChange["status"] = "unknown",
  told: Partial<Pick<UnsettledChange, "children" | "whole" | "untold">> = {},
): UnsettledChange {
  return listedChange({
    id: `u-${change}`,
    change,
    arguments: { entry_id: IDA.entry_id, ...args },
    sent: "2026-10-29T08:00:00+00:00",
    status,
    ...told,
  });
}

function one<C extends Change>(entries: readonly Pending<C>[]): Pending<C> {
  const [entry] = entries;
  if (entries.length !== 1 || entry === undefined) throw new Error("expected one entry");
  return entry;
}

const BOTH = [IDA.child_id, OSKAR.child_id];

describe("a change of Komme/gå Aula Connect lists as not settled, one for each child", () => {
  it("saves a day, or a series from it", () => {
    const save = (args: Record<string, unknown>): Pending =>
      one(listedPlans([listed("plan/save", { child_id: IDA.child_id, ...args })], ABOUT));
    expect(save({ date: "2026-11-02", repeat: "never" }).touch).toEqual({
      kind: "day",
      day: "2026-11-02",
      planId: null,
    });
    expect(save({ date: "2026-11-02" }).touch).toEqual({
      kind: "day",
      day: "2026-11-02",
      planId: null,
    });
    expect(save({ date: "2026-11-02", repeat: "weekly", repeat_to: "2026-12-18" }).touch).toEqual({
      kind: "series",
      day: "2026-11-02",
      planId: null,
      repeat: "weekly",
      to: "2026-12-18",
    });
  });

  it("saves a day of a series read as one of its days", () => {
    const save = (date: string): Pending =>
      one(listedPlans([listed("plan/save", { child_id: IDA.child_id, date })], ABOUT));
    expect(save("2026-11-05").touch).toEqual({ kind: "day", day: "2026-11-05", planId: 11 });
    expect(save("2026-10-30").touch).toEqual({ kind: "day", day: "2026-10-30", planId: 12 });
    expect(save("2026-11-04").touch).toEqual({ kind: "day", day: "2026-11-04", planId: null });
  });

  it("deletes a series read from a day on, as it repeats", () => {
    const [entry] = listedPlans(
      [listed("plan/delete_repeat", { child_id: IDA.child_id, plan_id: 11, date: "2026-11-12" })],
      ABOUT,
    );
    expect(entry?.touch).toEqual({
      kind: "series",
      day: "2026-11-12",
      planId: 11,
      repeat: "weekly",
      to: "2026-12-17",
    });
  });

  it("deletes a series not read from a day on, taken to cover every week", () => {
    const [entry] = listedPlans(
      [listed("plan/delete_repeat", { child_id: IDA.child_id, plan_id: 12, date: "2026-11-02" })],
      ABOUT,
    );
    expect(entry?.touch).toEqual({
      kind: "series",
      day: "2026-11-02",
      planId: 12,
      repeat: "weekly",
      to: null,
    });
  });

  it("adds a name who collects for each child it is for", () => {
    const entries = listedPlans(
      [listed("pickup/add", { child_ids: [IDA.child_id, OSKAR.child_id], name: "Mormor" })],
      ABOUT,
    );
    expect(entries.map((entry) => [entry.childId, entry.touch])).toEqual([
      [IDA.child_id, { kind: "name", name: "Mormor" }],
      [OSKAR.child_id, { kind: "name", name: "Mormor" }],
    ]);
    expect(entries.every((entry) => entry.same === entries[0]?.same)).toBe(true);
  });

  it("deletes a name who collects for the children whose list has it", () => {
    const deleted = (pickupId: number, children: readonly number[]) =>
      listedPlans(
        [listed("pickup/delete", { pickup_id: pickupId }, "unknown", { children })],
        ABOUT,
      );
    expect(deleted(41, BOTH).map((entry) => [entry.childId, entry.touch])).toEqual([
      [IDA.child_id, { kind: "name", name: "Mormor" }],
    ]);
    expect(deleted(99, BOTH)).toEqual([]);
    expect(deleted(41, [OSKAR.child_id])).toEqual([]);
  });

  it("leaves out every other change", () => {
    expect(listedPlans([listed("sick/report", { child_id: IDA.child_id })], ABOUT)).toEqual([]);
  });

  it("is sent again as it was kept", () => {
    expect(listedMessage(listed("plan/save", { child_id: 1, date: "2026-11-02" }))).toEqual({
      type: "aula_connect/plan/save",
      entry_id: IDA.entry_id,
      child_id: 1,
      date: "2026-11-02",
    });
  });
});

describe("a listed change of Komme/gå as little as it tells", () => {
  it("is held on its way, for a child the user is listed no entry of, and of the guardian where it names no child", () => {
    expect(
      one(listedPlans([listed("pickup/add", { child_ids: [IDA.child_id] })], ABOUT)).touch,
    ).toEqual({ kind: "name", name: "" });
    const away = one(
      listedPlans(
        [
          listed("pickup/add", { child_ids: [9999], name: "Faster Ruth" }, "sending", {
            children: [9999],
          }),
        ],
        ABOUT,
      ),
    );
    expect([away.status, away.entryId, away.listedFor]).toEqual([
      "sending",
      IDA.entry_id,
      [{ id: 9999, name: "" }],
    ]);
    const series = one(
      listedPlans(
        [listed("plan/save", { child_id: IDA.child_id, date: "2026-11-02", repeat: "weekly" })],
        ABOUT,
      ),
    );
    expect(series.touch).toEqual({
      kind: "series",
      day: "2026-11-02",
      planId: null,
      repeat: "weekly",
      to: null,
    });
    expect(
      listedPlans(
        [listed("pickup/add", { name: "Faster Ruth" }, "unknown", { children: [] })],
        ABOUT,
      ),
    ).toEqual([]);
  });
});
