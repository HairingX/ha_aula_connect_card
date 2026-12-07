import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { ChangeFailed, type ChangeMessage } from "../../src/core/api.ts";
import type { UnsettledChange } from "../../src/core/types.ts";
import {
  FOUND_MS,
  Ledger,
  nameChange,
  type Keyed,
  type Listed,
  type Partly,
} from "../../src/ui/ledger.ts";
import { itemText } from "../../src/ui/plan-check.ts";
import type { PendingItem } from "../../src/ui/records.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { mount } from "../fixtures/mount.ts";
import { listedChange } from "../fixtures/unsettled.ts";
import { CHILDREN } from "../fixtures/week.ts";

// A ledger of plain changes, each listed change held as one entry of each child it is for, or of
// the guardian where it names none. Made-up data.
const SENT: ChangeMessage = { type: "aula_connect/pickup/add", entry_id: "entry-a", name: "Ruth" };

function entriesOf(listed: readonly UnsettledChange[]): Listed<Keyed>[] {
  return listed.flatMap((each) => {
    const { same, guardian } = each.arguments;
    const ids = guardian === true || each.children.length === 0 ? [0] : each.children;
    return ids.map((childId): Listed<Keyed> => ({
      action: each.change,
      entryId: String(each.arguments.entry_id),
      childId,
      same: typeof same === "string" ? same : each.id,
      unsettledId: each.id,
      listedFor: each.children.map((id) => ({ id, name: id === 1001 ? "Ida" : "" })),
      untold: each.untold,
      ...(each.status === "sending"
        ? { status: "sending", sent: undefined }
        : {
            status: "unknown",
            sent: SENT,
            error: new ChangeFailed({ code: "unknown", message: "" }, SENT, false),
          }),
    }));
  });
}

function listing(id: string, fields: Partial<UnsettledChange> = {}): UnsettledChange {
  return listedChange({
    id,
    change: "pickup/add",
    arguments: { entry_id: "entry-a", ...(fields.arguments ?? {}) },
    sent: "2026-10-29T08:00:00+00:00",
    status: "unknown",
    ...fields,
  });
}

function ledgerOf(gone: (entry: Listed<Keyed>) => boolean = () => false): Ledger<Keyed> {
  return new Ledger<Keyed>(
    () => undefined,
    () => false,
    { entries: entriesOf, gone: (entry) => gone(entry as Listed<Keyed>) },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a listed change held by a ledger", () => {
  it("is held by no ledger without rules for what is listed", () => {
    const ledger = new Ledger<Keyed>(
      () => undefined,
      () => false,
    );
    ledger.listing("entry-a", [listing("u-1", { children: [1001] })]);
    expect(ledger.entries()).toEqual([]);
  });

  it("merges what two logins list of it, every field any tells, and the fields none tells left untold", () => {
    const ledger = ledgerOf();
    ledger.listing("entry-a", [
      listing("u-1", { children: [1001], untold: ["name", "comment"], whole: true }),
    ]);
    ledger.listing("entry-m", [
      listing("u-1", {
        arguments: { entry_id: "entry-m", name: "Ruth" },
        children: [1002],
        untold: ["comment"],
        whole: true,
      }),
    ]);
    const held = ledger.entries() as Listed<Keyed>[];
    expect(held.map((entry) => entry.childId)).toEqual([1001, 1002]);
    expect(held[0]?.untold).toEqual(["comment"]);
    expect(ledger.listedId(SENT)).toEqual({ id: "u-1", through: ["entry-a"] });
    ledger.listing("entry-m", undefined);
    expect(ledger.entries().map((entry) => entry.childId)).toEqual([1001]);
  });

  it("is hidden, read back and said for a while once it is listed no more, for the guardian where it names no child", () => {
    const changed = vi.fn();
    const ledger = new Ledger<Keyed>(changed, () => false, {
      entries: entriesOf,
      gone: () => false,
    });
    const away = listing("u-2", {
      arguments: { entry_id: "entry-a", same: "away" },
      children: [1002],
      status: "sending",
    });
    const mine = listing("u-1", {
      arguments: { entry_id: "entry-a", guardian: true },
      children: [1001, 1002],
    });
    ledger.listing("entry-a", [mine, away]);
    changed.mockClear();
    ledger.listing("entry-a", [mine, away]);
    expect(changed).not.toHaveBeenCalled();
    ledger.hide(SENT);
    expect(ledger.entries().map((entry) => entry.hidden)).toEqual([true, undefined]);
    const check = ledger.checking(SENT);
    expect(ledger.entries()[0]?.status).toBe("checking");
    ledger.checked(check, {
      result: "unknown",
      reads: [{ through: "entry-a", result: "not_done" }],
    });
    const [held] = ledger.unsettled();
    expect(held?.partly).toEqual([{ result: "not_done", names: ["Ida"] }]);
    ledger.listing("entry-a", []);
    expect(ledger.said().map((each) => each.result)).toEqual(["not_done"]);
    vi.advanceTimersByTime(FOUND_MS);
    if (held === undefined) throw new Error("not held");
    ledger.found({ ...held, same: "other" }, "done");
    expect(ledger.said().map((each) => each.result)).toEqual(["done"]);
  });

  it("says found done of a change of no child once it is listed no more", () => {
    const ledger = ledgerOf();
    ledger.listing("entry-a", [listing("u-3", { children: [] })]);
    const check = ledger.checking(SENT);
    ledger.checked(check, { result: "unknown", reads: [{ through: "entry-a", result: "done" }] });
    ledger.listing("entry-a", []);
    expect(ledger.said().map((each) => each.result)).toEqual(["done"]);
  });

  it("leaves out a listed change sent from here with what the list does not tell", () => {
    const ledger = ledgerOf();
    const [id] = ledger.begin([
      { action: "pickup/add", entryId: "entry-a", childId: 1001, same: "mine" },
    ]);
    ledger.settle([id ?? 0], new ChangeFailed({ code: "unknown", message: "" }, SENT, false));
    ledger.listing("entry-a", [
      listing("u-1", {
        arguments: { entry_id: "entry-a", same: "listed" },
        children: [1001],
        untold: ["name"],
      }),
    ]);
    expect(ledger.entries().map((entry) => entry.same)).toEqual(["mine"]);
  });

  it("holds no listed change whose every day is gone by, and settles nothing it does not hold", () => {
    const changed = vi.fn();
    const ledger = new Ledger<Keyed>(changed, () => false, {
      entries: entriesOf,
      gone: () => true,
    });
    ledger.listing("entry-a", [listing("u-1", { children: [1001] })]);
    expect(ledger.entries()).toEqual([]);
    changed.mockClear();
    ledger.settled({ type: "aula_connect/pickup/delete", entry_id: "entry-a" });
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("what a card tells of whom a listed change of Komme/gå is for", () => {
  it("names its children and tells their days read", async () => {
    vi.useRealTimers();
    const { hass } = await mount("aula-connect-overview-card", "thu-1000", { children: CHILDREN });
    const records = recordsFor(hass.connection);
    records.listing("entry-a", [
      listedChange({
        id: "u-9",
        change: "plan/save",
        arguments: { entry_id: "entry-a", child_id: 1001, date: "2026-10-30", repeat: "never" },
        sent: "2026-10-29T08:00:00+00:00",
        status: "unknown",
      }),
      listedChange({
        id: "u-10",
        change: "pickup/delete",
        arguments: { entry_id: "entry-a", pickup_id: 41 },
        children: [1001],
        sent: "2026-10-29T08:00:00+00:00",
        status: "unknown",
      }),
    ]);
    expect(records.ledger.unsettled().map((entry) => entry.listedFor)).toEqual([
      [{ id: 1001, name: "Ida" }],
    ]);
    records.listing("entry-a", undefined);
  });
});

describe("a listed change of Komme/gå read back in part", () => {
  it("says what was found of each login's children, and of a change of none as any change", () => {
    const sent: ChangeMessage = { type: "aula_connect/pickup/add", name: "Faster Ruth" };
    const change = nameChange("entry-a", 1001, "Faster Ruth");
    const item = (partly: Partly[]): PendingItem => ({
      id: "u-1",
      action: change.action,
      childId: 1001,
      touch: change.touch,
      status: "unknown",
      day: undefined,
      hidden: false,
      sent,
      holder: {
        kind: "entry",
        entry: {
          ...change,
          status: "unknown",
          sent,
          error: new ChangeFailed({ code: "unknown", message: "" }, sent, false),
          partly,
        },
      },
    });
    const ctx = contextOf(scenarioNamed("thu-1000"));
    const name = (child: { first_name: string }): string => child.first_name;
    expect(
      itemText(
        item([
          { result: "done", names: ["Ida"] },
          { result: "not_done", names: ["Oskar"] },
        ]),
        ctx,
        name,
      ),
    ).toContain("Fundet gennemført for Ida. Fundet ikke gennemført for Oskar.");
    expect(itemText(item([{ result: "done", names: [] }]), ctx, name)).toContain(
      "Ændringen gik igennem.",
    );
  });
});
