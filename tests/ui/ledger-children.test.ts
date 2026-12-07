import { describe, expect, it } from "vitest";

import type { Child, UnsettledChange } from "../../src/core/types.ts";
import { conflicts, Ledger, nameChange, nameDeleteChange } from "../../src/ui/ledger.ts";
import { listedPlans, type ListedAbout } from "../../src/ui/listed.ts";
import { PlanRecords } from "../../src/ui/records.ts";
import { listedChange, type ListedFields } from "../fixtures/unsettled.ts";
import { CHILDREN } from "../fixtures/week.ts";

// Lise's login F has Ida and Oskar; Peter's login M has Oskar and Emil. Ida's and Oskar's days are
// read through F, Emil's through M. Made-up data.
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const F = IDA.entry_id;
const M = "entry-m";
const OSKAR_M: Child = { ...OSKAR, entry_id: M, guardian: "Peter Testesen" };
const EMIL: Child = {
  ...OSKAR_M,
  child_id: 1003,
  first_name: "Emil",
  name: "Emil Testesen",
};
const SENT = "2026-12-07T08:00:00+00:00";

function about(children: readonly Child[]): ListedAbout {
  return {
    children,
    name: (child) => child.first_name,
    zone: "Europe/Copenhagen",
    names: () => [{ id: 31, name: "Faster Ruth" }],
    days: () => [],
  };
}

function plans(known: ListedAbout = about([IDA, OSKAR, OSKAR_M, EMIL])): Ledger {
  return new Ledger(() => undefined, conflicts, {
    entries: (raw) => listedPlans(raw, known),
    gone: () => false,
  });
}

function listed(fields: Omit<ListedFields, "sent" | "status">): UnsettledChange {
  return listedChange({ ...fields, sent: SENT, status: "unknown" });
}

describe("a name added through M for Oskar and Emil, listed through F for Oskar", () => {
  const throughM = listed({
    id: "u-5",
    change: "pickup/add",
    arguments: { entry_id: M, child_ids: [OSKAR.child_id, EMIL.child_id], name: "Faster Ruth" },
  });
  const throughF = listed({
    id: "u-5",
    change: "pickup/add",
    arguments: { entry_id: F, child_ids: [OSKAR.child_id], name: "Faster Ruth" },
    whole: false,
  });

  it.each([
    ["F", [F, M]],
    ["M", [M, F]],
  ] as const)("holds Oskar's add of it in F, %s listing it first", (_first, order) => {
    const ledger = plans();
    for (const entryId of order) ledger.listing(entryId, [entryId === F ? throughF : throughM]);
    expect(ledger.blocking(nameChange(F, OSKAR.child_id, "Faster Ruth"))).toBeDefined();
    expect(ledger.unsettled().map((each) => [each.entryId, each.childId])).toEqual([
      [F, OSKAR.child_id],
      [M, EMIL.child_id],
    ]);
  });

  it("remembers the name found added under the login each child is read through", async () => {
    const made = new PlanRecords();
    made.useAbout(() => ({
      children: [IDA, OSKAR, OSKAR_M, EMIL],
      name: (child) => child.first_name,
      zone: "Europe/Copenhagen",
      days: () => [],
    }));
    for (const child of [IDA, OSKAR, OSKAR_M, EMIL])
      made.listed(child.entry_id, child.child_id, []);
    made.listing(M, [throughM]);
    made.listing(F, [throughF]);
    const [entry] = made.ledger.unsettled();
    if (!entry) throw new Error("not held");
    expect(await made.readBack(entry.sent, () => Promise.resolve({ result: "done" }))).toBe("done");
    const names = (entryId: string, child: Child): string[] =>
      made.names(entryId, child.child_id).map((each) => each.name);
    expect([names(F, OSKAR), names(M, EMIL)]).toEqual([["Faster Ruth"], ["Faster Ruth"]]);
  });
});

describe("a name deleted through M, listed through M for Oskar and through F for both", () => {
  const throughM = listed({
    id: "u-7",
    change: "pickup/delete",
    arguments: { entry_id: M, pickup_id: 31 },
    children: [OSKAR.child_id],
    whole: false,
  });
  const throughF = listed({
    id: "u-7",
    change: "pickup/delete",
    arguments: { entry_id: F, pickup_id: 31 },
    children: [IDA.child_id, OSKAR.child_id],
  });

  function ledger(): Ledger {
    const made = plans(about([IDA, OSKAR, OSKAR_M]));
    made.listing(M, [throughM]);
    made.listing(F, [throughF]);
    return made;
  }

  it("holds Ida's name in F, though M listed it first", () => {
    expect(ledger().blocking(nameDeleteChange(F, IDA.child_id, "Faster Ruth"))).toBeDefined();
  });

  it("is read back through F, which a check settles it through", () => {
    const made = ledger();
    const [entry] = made.unsettled();
    expect(entry && made.listedId(entry.sent)).toEqual({ id: "u-7", through: [F] });
  });
});

describe("two different saves of Oskar's day, both listed", () => {
  const day = {
    entry_id: F,
    child_id: OSKAR.child_id,
    date: "2026-12-09",
    exit_type: "picked_up_by",
    entry: "08:00",
    exit: "15:00",
    exit_with: "Mormor",
    self_decider_start: null,
    self_decider_end: null,
    comment: "",
    repeat: "never",
    repeat_to: null,
  };
  // One with a spare-time activity, one without: two different changes in Aula.
  const withSpare = listed({
    id: "u-x",
    change: "plan/save",
    arguments: { ...day, spare_time: { start: "14:00", end: "15:00", comment: "Fodbold" } },
  });
  const without = listed({
    id: "u-y",
    change: "plan/save",
    arguments: { ...day, spare_time: null },
  });

  it("reads back the one asked for, and leaves the other as it is", () => {
    const ledger = plans(about([IDA, OSKAR]));
    ledger.listing(F, [withSpare, without]);
    const held = (id: string) => ledger.unsettled().find((each) => each.unsettledId === id);
    const asked = held("u-y");
    if (!asked) throw new Error("not held");
    expect(ledger.checking(asked.sent).listing?.id).toBe("u-y");
    expect(held("u-x")?.status).toBe("unknown");
  });
});
