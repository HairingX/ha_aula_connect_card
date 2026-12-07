import { describe, expect, it } from "vitest";

import { checkChange } from "../../src/core/api.ts";
import type { Child, UnsettledChange, Vacation } from "../../src/core/types.ts";
import { vacationAddChange } from "../../src/ui/aula-changes.ts";
import {
  conflicts,
  Ledger,
  nameChange,
  nameDeleteChange,
  sameInAula,
  type AulaChange,
} from "../../src/ui/ledger.ts";
import { listedAula, listedPlans, type ListedAbout } from "../../src/ui/listed.ts";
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
const VACATION = {
  id: 77,
  start: "2026-12-21",
  end: "2026-12-23",
  comment: "Jul",
  editable: true,
} as Vacation;

function about(children: readonly Child[]): ListedAbout {
  return {
    children,
    name: (child) => child.first_name,
    zone: "Europe/Copenhagen",
    names: () => [{ id: 31, name: "Faster Ruth" }],
    vacations: () => [VACATION],
    days: () => [],
  };
}

function plans(known: ListedAbout = about([IDA, OSKAR, OSKAR_M, EMIL])): Ledger {
  return new Ledger(() => undefined, conflicts, {
    entries: (raw) => listedPlans(raw, known),
    gone: () => false,
  });
}

function aula(known: ListedAbout = about([IDA, OSKAR, OSKAR_M, EMIL])): Ledger<AulaChange> {
  return new Ledger<AulaChange>(() => undefined, sameInAula, {
    entries: (raw) => listedAula(raw, known),
    gone: () => false,
  });
}

function listed(fields: Omit<ListedFields, "sent" | "status">): UnsettledChange {
  return listedChange({ ...fields, sent: SENT, status: "unknown" });
}

function vacationOf(entryId: string, child: Child): AulaChange {
  return vacationAddChange({ entry_id: entryId, guardian: "" }, [child.child_id], {
    start: "2026-12-22",
    end: "2026-12-22",
    comment: "",
    names: child.first_name,
  });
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

describe("two vacations on the same days, one not told its comment", () => {
  const vacation = (id: string, comment: string | null): UnsettledChange =>
    listed({
      id,
      change: "vacation/add",
      arguments: {
        entry_id: F,
        child_ids: [OSKAR.child_id],
        start: "2026-12-21",
        end: "2026-12-23",
        comment,
      },
      untold: comment === null ? ["comment"] : [],
    });

  it("reads back each by its own id", () => {
    const ledger = aula(about([IDA, OSKAR]));
    ledger.listing(F, [vacation("u-v2", null), vacation("u-v1", "Ferie")]);
    const ids = ledger
      .unsettled()
      .map((each) => [each.unsettledId, ledger.listedId(each.sent)?.id]);
    expect(ids.sort()).toEqual([
      ["u-v1", "u-v1"],
      ["u-v2", "u-v2"],
    ]);
  });
});

describe("Ida's and Oskar's vacation deleted through M, which has Oskar alone", () => {
  const throughM = listed({
    id: "u-9",
    change: "vacation/delete",
    arguments: { entry_id: M, vacation_id: 77 },
    children: [OSKAR.child_id],
    whole: false,
  });
  const throughF = listed({
    id: "u-9",
    change: "vacation/delete",
    arguments: { entry_id: F, vacation_id: 77 },
    children: [IDA.child_id, OSKAR.child_id],
  });

  function ledger(): Ledger<AulaChange> {
    const made = aula(about([IDA, OSKAR, OSKAR_M]));
    made.listing(M, [throughM]);
    made.listing(F, [throughF]);
    return made;
  }

  it("is held once, for both children, under the login their days are read through", () => {
    expect(
      ledger()
        .unsettled()
        .map((each) => [each.entryId, each.children]),
    ).toEqual([[F, [IDA.child_id, OSKAR.child_id]]]);
  });

  it("is held where M listed something else before F listed anything", () => {
    const made = aula(about([IDA, OSKAR, OSKAR_M]));
    const other = listed({
      id: "u-1",
      change: "thread/read",
      arguments: { entry_id: M, thread_id: 5 },
    });
    made.listing(M, [other]);
    made.listing(F, []);
    made.listing(M, [other, throughM]);
    made.listing(F, [throughF]);
    expect(made.unsettled().map((each) => each.action)).toContain("vacation/delete");
  });

  it("holds Ida's vacations on those days, as the delete may have gone out for her too", () => {
    expect(ledger().blocking(vacationOf(F, IDA))).toBeDefined();
  });

  it("is read back through F alone, a check through which settles it", async () => {
    const made = ledger();
    const [entry] = made.unsettled();
    if (!entry) throw new Error("not held");
    const asked: unknown[] = [];
    const check = made.checking(entry.sent);
    made.checked(
      check,
      await checkChange(
        (message) => {
          asked.push(message.entry_id);
          return Promise.resolve({ result: "done" });
        },
        entry.sent,
        check.listing,
      ),
    );
    expect(asked).toEqual([F]);
  });
});

describe("a vacation deleted that no login lists whole: F has Ida, M has Oskar", () => {
  function ledger(): Ledger<AulaChange> {
    const made = aula(about([IDA, OSKAR_M]));
    for (const [entryId, child] of [
      [F, IDA],
      [M, OSKAR_M],
    ] as const)
      made.listing(entryId, [
        listed({
          id: "u-9",
          change: "vacation/delete",
          arguments: { entry_id: entryId, vacation_id: 77 },
          children: [child.child_id],
          whole: false,
        }),
      ]);
    return made;
  }

  it("is read back through both logins", () => {
    const made = ledger();
    const [entry] = made.unsettled();
    expect(entry && made.listedId(entry.sent)).toEqual({ id: "u-9", through: [F, M] });
  });

  it("holds Oskar's vacations in M too", () => {
    expect(ledger().blocking(vacationOf(M, OSKAR_M))).toBeDefined();
  });
});
