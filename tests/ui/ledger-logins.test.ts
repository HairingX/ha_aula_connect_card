import { describe, expect, it } from "vitest";

import type { Child, UnsettledChange } from "../../src/core/types.ts";
import { listedPlans, type ListedAbout } from "../../src/ui/listed.ts";
import { conflicts, Ledger } from "../../src/ui/ledger.ts";
import { PlanRecords } from "../../src/ui/records.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { listedChange } from "../fixtures/unsettled.ts";

// Lise's login F has Ida and Oskar; Peter's login M, in the same Home Assistant, has Oskar and
// Emil. Made-up data.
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
const SENT = "2026-10-29T08:00:00+00:00";

function about(children: readonly Child[]): ListedAbout {
  return {
    children,
    name: (child) => child.first_name,
    zone: "Europe/Copenhagen",
    names: () => [],
    days: () => [],
  };
}

describe("a change listed through two logins with different children", () => {
  it("says nothing found of a child the read did not cover", () => {
    const add = (entryId: string, childIds: readonly number[]): UnsettledChange =>
      listedChange({
        id: "u-3",
        change: "pickup/add",
        arguments: { entry_id: entryId, child_ids: [...childIds], name: "Faster Ruth" },
        whole: false,
        sent: SENT,
        status: "unknown",
      });
    const ledger = new Ledger(() => undefined, conflicts, {
      entries: (raw) => listedPlans(raw, about([IDA, OSKAR, OSKAR_M, EMIL])),
      gone: () => false,
    });
    ledger.listing(M, [add(M, [OSKAR.child_id, EMIL.child_id])]);
    ledger.listing(F, [add(F, [IDA.child_id, OSKAR.child_id])]);
    const [entry] = ledger.unsettled();
    if (!entry) throw new Error("not held");
    const check = ledger.checking(entry.sent);
    // M's own read answers before F's; then M lists it no more.
    ledger.listing(M, []);
    ledger.checked(check, {
      result: "unknown",
      reads: [
        { through: F, result: "unknown" },
        { through: M, result: "done" },
      ],
    });
    const partly = (child: Child): unknown =>
      ledger.unsettled().find((each) => each.childId === child.child_id)?.partly ?? null;
    expect([partly(IDA), partly(OSKAR)]).toEqual([null, [{ result: "done", names: ["Oskar"] }]]);
  });
});

describe("a name to collect listed through two logins", () => {
  function records(children: readonly Child[]): PlanRecords {
    const made = new PlanRecords();
    made.useAbout(() => ({
      children,
      name: (child) => child.first_name,
      zone: "Europe/Copenhagen",
      days: () => [],
    }));
    for (const child of children) made.listed(child.entry_id, child.child_id, []);
    return made;
  }

  it("stays held for Ida while only Oskar's plans through the other login show the name", () => {
    const made = records([IDA, OSKAR, OSKAR_M]);
    const add = listedChange({
      id: "u-4",
      change: "pickup/add",
      arguments: { entry_id: F, child_ids: [IDA.child_id, OSKAR.child_id], name: "Faster Ruth" },
      sent: SENT,
      status: "unknown",
    });
    made.listing(M, [
      {
        ...add,
        arguments: { ...add.arguments, entry_id: M, child_ids: [OSKAR.child_id] },
        children: [OSKAR.child_id],
        whole: false,
      },
    ]);
    made.listing(F, [add]);
    made.listed(M, OSKAR.child_id, [{ id: 9, name: "Faster Ruth" }]);
    expect(made.ledger.unsettled().map((each) => each.childId)).toContain(IDA.child_id);
  });

  it("is remembered when found done, though the list drops it before the answer", async () => {
    const made = records([IDA, OSKAR]);
    const add = listedChange({
      id: "u-10",
      change: "pickup/add",
      arguments: { entry_id: F, child_ids: [IDA.child_id], name: "Faster Ruth" },
      sent: SENT,
      status: "unknown",
    });
    made.listing(F, [add]);
    const [entry] = made.ledger.unsettled();
    if (!entry) throw new Error("not held");
    const callWS = (message: Record<string, unknown>): Promise<unknown> => {
      expect(message).toMatchObject({ type: "aula_connect/check", unsettled_id: "u-10" });
      // Aula Connect settles a whole check before it answers.
      made.listing(F, []);
      return Promise.resolve({ result: "done" });
    };
    expect(await made.readBack(entry.sent, callWS)).toBe("done");
    expect(made.names(F, IDA.child_id).map((each) => each.name)).toContain("Faster Ruth");
  });
});
