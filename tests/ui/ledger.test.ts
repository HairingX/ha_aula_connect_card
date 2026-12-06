import { describe, expect, it, vi } from "vitest";

import { ChangeFailed } from "../../src/core/api.ts";
import {
  Blocked,
  conflicts,
  Ledger,
  nameChange,
  sendOnce,
  type Change,
  type Touch,
} from "../../src/ui/ledger.ts";
import { wsError } from "../fake-hass.ts";

function change(touch: Touch, childId = 1001, entryId = "entry-a"): Change {
  return { action: "plan/save", entryId, childId, touch };
}

const day = (on: string, planId: number | null = null): Touch => ({ kind: "day", day: on, planId });
const weekly = (from: string, planId: number | null = null, to: string | null = null): Touch => ({
  kind: "series",
  day: from,
  planId,
  repeat: "weekly",
  to,
});
const SENT = { type: "aula_connect/plan/save", child_id: 1001 };

describe("what one change touches of another", () => {
  it("is the same child's same day, or the same name through the same entry", () => {
    expect(conflicts(change(day("2026-10-29")), change(day("2026-10-29")))).toBe(true);
    expect(conflicts(change(day("2026-10-29")), change(day("2026-10-30")))).toBe(false);
    expect(conflicts(change(day("2026-10-29")), change(day("2026-10-29"), 1002))).toBe(false);
    expect(
      conflicts(nameChange("entry-a", 1001, " Ruth"), nameChange("entry-a", 1001, "ruth")),
    ).toBe(true);
    expect(
      conflicts(nameChange("entry-a", 1001, "Ruth"), nameChange("entry-b", 1001, "Ruth")),
    ).toBe(false);
    expect(conflicts(nameChange("entry-a", 1001, "Ruth"), change(day("2026-10-29")))).toBe(false);
  });

  it("is a series and any day of it, a day it covers, or another series reaching its first day", () => {
    expect(conflicts(change(weekly("2026-11-05", 11)), change(day("2026-10-01", 11)))).toBe(true);
    expect(conflicts(change(day("2026-10-01", 11)), change(day("2026-10-08", 11)))).toBe(false);
    expect(conflicts(change(weekly("2026-10-29")), change(day("2026-11-05")))).toBe(true);
    expect(conflicts(change(day("2026-11-05")), change(weekly("2026-10-29")))).toBe(true);
    expect(conflicts(change(weekly("2026-10-29")), change(day("2026-11-06")))).toBe(false);
    expect(conflicts(change(weekly("2026-10-29")), change(day("2026-10-22")))).toBe(false);
    expect(conflicts(change(weekly("2026-11-05", 12)), change(weekly("2026-10-29")))).toBe(true);
    expect(
      conflicts(change(weekly("2026-10-29", null, "2026-10-29")), change(weekly("2026-11-05"))),
    ).toBe(false);
    expect(conflicts(change(weekly("2026-10-30")), change(weekly("2026-10-29")))).toBe(false);
  });
});

describe("the ledger", () => {
  it("enters nothing where one change is held back, and settles by how a change went", async () => {
    const changed = vi.fn();
    const ledger = new Ledger(changed);
    const [first] = ledger.begin([change(day("2026-10-29"))]);
    expect(() => ledger.begin([change(day("2026-10-30")), change(day("2026-10-29"))])).toThrow(
      Blocked,
    );
    expect(ledger.entries()).toHaveLength(1);
    ledger.settle([first ?? 0, 99], SENT);
    expect(ledger.of(SENT)).toMatchObject([{ status: "unknown", sent: SENT }]);
    ledger.checking(SENT);
    expect(ledger.entries()).toMatchObject([{ status: "checking" }]);
    ledger.checked(SENT, "unknown");
    expect(ledger.entries()).toMatchObject([{ status: "unknown" }]);
    const other = { ...SENT, child_id: 1002 };
    ledger.settle(ledger.begin([change(day("2026-10-29"), 1002)]), other);
    ledger.checking(SENT);
    ledger.checked(SENT, "done");
    expect(ledger.entries()).toMatchObject([{ status: "unknown", sent: other }]);
    ledger.checked(other, "not_done");
    expect(ledger.entries()).toEqual([]);
    expect(changed).toHaveBeenCalled();
    await expect(
      sendOnce(ledger, [change(day("2026-10-29"))], () => Promise.resolve(1)),
    ).resolves.toBe(1);
    await expect(
      sendOnce(ledger, [change(day("2026-10-29"))], () =>
        Promise.reject(new ChangeFailed(wsError("not_done", "No"), SENT)),
      ),
    ).rejects.toBeInstanceOf(ChangeFailed);
    expect(ledger.entries()).toEqual([]);
    await expect(
      sendOnce(ledger, [change(day("2026-10-29"))], () => Promise.reject(new Error("x"))),
    ).rejects.toThrow("x");
    expect(ledger.entries()).toEqual([]);
  });

  it("forgets a child's day gone by, and nothing else", () => {
    const ledger = new Ledger(() => undefined);
    ledger.begin([
      change(day("2026-10-28")),
      change(day("2026-10-29")),
      change(day("2026-10-28"), 1002),
      change(weekly("2026-10-28")),
    ]);
    ledger.forgetDay(1001, "2026-10-28");
    expect(ledger.entries().map((entry) => [entry.childId, entry.touch.kind])).toEqual([
      [1001, "day"],
      [1002, "day"],
      [1001, "series"],
    ]);
  });
});
