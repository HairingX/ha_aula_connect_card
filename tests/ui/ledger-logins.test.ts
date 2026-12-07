import { describe, expect, it } from "vitest";

import { ChangeFailed } from "../../src/core/api.ts";
import type { Child, UnsettledChange, Vacation } from "../../src/core/types.ts";
import { listedAula, listedPlans, type ListedAbout } from "../../src/ui/listed.ts";
import { conflicts, Ledger, sameInAula, type AulaChange } from "../../src/ui/ledger.ts";
import { partlyText } from "../../src/ui/outcome.ts";
import { PlanRecords } from "../../src/ui/records.ts";
import {
  sickMessageChange,
  vacationAddChange,
  vacationDeleteChange,
} from "../../src/ui/aula-changes.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { listedChange } from "../fixtures/unsettled.ts";
import { readBack } from "./outcome-helpers.ts";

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

function about(children: readonly Child[], vacations?: readonly Vacation[]): ListedAbout {
  return {
    children,
    name: (child) => child.first_name,
    zone: "Europe/Copenhagen",
    names: () => [],
    vacations: () => vacations,
    days: () => [],
  };
}

function aula(known: ListedAbout = about([IDA, OSKAR, OSKAR_M, EMIL])): Ledger<AulaChange> {
  return new Ledger<AulaChange>(() => undefined, sameInAula, {
    entries: (raw) => listedAula(raw, known),
    gone: () => false,
  });
}

// A login that is not told the comment lists the change for only some of its children, so a
// check through it does not settle it.
function vacation(
  entryId: string,
  childIds: readonly number[],
  comment: string | null,
  id = "u-1",
  whole = comment !== null,
): UnsettledChange {
  return listedChange({
    id,
    change: "vacation/add",
    arguments: {
      entry_id: entryId,
      child_ids: [...childIds],
      start: "2026-12-21",
      end: "2026-12-23",
      comment,
    },
    whole,
    untold: comment === null ? ["comment"] : [],
    sent: SENT,
    status: "unknown",
  });
}

function vacationOf(entryId: string, child: Child) {
  return vacationAddChange({ entry_id: entryId, guardian: "Lise Testesen" }, [child.child_id], {
    start: "2026-12-22",
    end: "2026-12-22",
    comment: "",
    names: child.first_name,
  });
}

describe("a change listed through two logins with different children", () => {
  // Peter's vacation of Oskar and Emil, sent through M, is listed to F projected to Oskar alone.
  const throughM = vacation(M, [OSKAR.child_id, EMIL.child_id], "Jul");
  const throughF = vacation(F, [OSKAR.child_id], null);

  it("holds back another vacation of a child only the other login lists it for", () => {
    const ledger = aula();
    ledger.listing(F, [throughF]);
    ledger.listing(M, [throughM]);
    expect(ledger.blocking(vacationOf(M, EMIL))).toBeDefined();
  });

  it("is read back through the login that lists every child of it", () => {
    const ledger = aula();
    ledger.listing(F, [throughF]);
    ledger.listing(M, [throughM]);
    const [entry] = ledger.unsettled();
    expect(entry && ledger.listedId(entry.sent)).toEqual({ id: "u-1", through: [M] });
  });

  it("holds every child of it, whichever login listed it first", () => {
    const sentF = vacation(F, [IDA.child_id, OSKAR.child_id], "Jul", "u-2");
    const ledger = aula();
    ledger.listing(M, [vacation(M, [OSKAR.child_id], null, "u-2")]);
    ledger.listing(F, [sentF]);
    expect(ledger.blocking(vacationOf(F, IDA))).toBeDefined();
  });

  it("is read back through each login where none lists every child, naming what each read", () => {
    // Ida and Oskar through F, Oskar and Emil through M: no login has all three.
    const ledger = aula();
    ledger.listing(F, [vacation(F, [IDA.child_id, OSKAR.child_id], "Jul", "u-7", false)]);
    ledger.listing(M, [vacation(M, [OSKAR.child_id, EMIL.child_id], null, "u-7")]);
    const [entry] = ledger.unsettled();
    if (!entry) throw new Error("not held");
    const check = ledger.checking(entry.sent);
    expect(check.listing).toEqual({ id: "u-7", through: [F, M] });
    ledger.checked(check, {
      result: "unknown",
      reads: [
        { through: F, result: "done" },
        { through: M, result: "unknown" },
      ],
    });
    const ctx = contextOf(scenarioNamed("thu-1000"));
    const said = ledger.unsettled().map((each) => partlyText(each.partly ?? [], ctx));
    expect(new Set(said)).toEqual(new Set(["Fundet gennemført for Ida og Oskar."]));
  });

  it("takes what one login tells of it that another does not", () => {
    // Sent through F, whose Oskar is disabled, so that F lists Ida alone; M lists Oskar first.
    const ledger = aula();
    ledger.listing(M, [vacation(M, [OSKAR.child_id], null, "u-9")]);
    ledger.listing(F, [vacation(F, [IDA.child_id], "Jul", "u-9", false)]);
    const [entry] = ledger.unsettled();
    expect(entry?.sent).toMatchObject({
      child_ids: [IDA.child_id, OSKAR.child_id],
      comment: "Jul",
    });
  });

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

describe("a change read back through a login with only some of its children", () => {
  it("says what was found for that login's children, not for the change", () => {
    // Ida and Oskar's vacation deleted through F, listed to a card with M alone.
    const held = { id: 71, start: "2026-12-21", end: "2026-12-23" } as Vacation;
    const ledger = aula(about([OSKAR_M], [held]));
    ledger.listing(M, [
      listedChange({
        id: "u-5",
        change: "vacation/delete",
        arguments: { entry_id: M, vacation_id: 71 },
        children: [OSKAR.child_id],
        whole: false,
        sent: SENT,
        status: "unknown",
      }),
    ]);
    const [row] = ledger.unsettled();
    if (!row) throw new Error("not held");
    readBack(ledger, row.sent, "done");
    const [still] = ledger.unsettled();
    const ctx = contextOf(scenarioNamed("thu-1000"));
    expect(partlyText(still?.partly ?? [], ctx)).toBe("Fundet gennemført for Oskar.");
  });
});

describe("a change sent from this tab, its answer lost, listed through every login", () => {
  it("is one row, though another login lists it projected, its comment not told", () => {
    const ledger = aula();
    const own = vacationAddChange(
      { entry_id: F, guardian: "Lise Testesen" },
      [IDA.child_id, OSKAR.child_id],
      { start: "2026-12-21", end: "2026-12-23", comment: "Jul", names: "Ida, Oskar" },
    );
    ledger.settle(
      ledger.begin([own]),
      new ChangeFailed({ code: "unknown", message: "" }, own.message, false),
    );
    ledger.listing(F, [vacation(F, [IDA.child_id, OSKAR.child_id], "Jul", "u-6")]);
    ledger.listing(M, [vacation(M, [OSKAR.child_id], null, "u-6")]);
    expect(ledger.unsettled()).toHaveLength(1);
    expect(ledger.listedId(own.message)).toEqual({ id: "u-6", through: [F] });
  });

  it("is one row where its text is not told", () => {
    const ledger = aula(about(CHILDREN));
    const own = sickMessageChange(IDA, 55, "Ida er syg i dag.", "Ida");
    ledger.settle(
      ledger.begin([own]),
      new ChangeFailed({ code: "unknown", message: "" }, own.message, true),
    );
    const args = Object.fromEntries(
      Object.entries(own.message).filter(([name]) => name !== "type"),
    );
    ledger.listing(F, [
      listedChange({
        id: "u-8",
        change: "message/reply",
        arguments: { ...args, text: null },
        untold: ["text"],
        sent: SENT,
        status: "unknown",
      }),
    ]);
    expect(ledger.unsettled()).toHaveLength(1);
    expect(ledger.listedId(own.message)).toEqual({ id: "u-8", through: [F] });
  });

  it("is a deleted vacation's change of the vacation's children", () => {
    const own = vacationDeleteChange(
      { entry_id: F, guardian: "Lise Testesen" },
      72,
      [IDA.child_id, OSKAR.child_id],
      {
        start: "2026-12-21",
        end: "2026-12-23",
        names: "Ida og Oskar",
      },
    );
    expect(own.children).toEqual([IDA.child_id, OSKAR.child_id]);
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
