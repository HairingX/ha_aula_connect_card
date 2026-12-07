import { describe, expect, it, vi } from "vitest";
import { ChangeFailed } from "../../src/core/api.ts";
import {
  Blocked,
  conflicts,
  Ledger,
  nameChange,
  pastBy,
  sendOnce,
  type Change,
  type Touch,
} from "../../src/ui/ledger.ts";
import { wsError } from "../fake-hass.ts";
import { readBack, unconfirmed } from "./outcome-helpers.ts";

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
const fortnightly = (from: string, to: string | null = null): Touch => ({
  kind: "series",
  day: from,
  planId: null,
  repeat: "every_2_weeks",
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

  it("is two series of a child that share a day, whichever begins first and however each ends", () => {
    const share = (a: Touch, b: Touch): boolean[] => [
      conflicts(change(a), change(b)),
      conflicts(change(b), change(a)),
    ];
    // Both cover 12 November, the week after the later first day.
    expect(share(weekly("2026-11-05"), fortnightly("2026-10-29"))).toEqual([true, true]);
    expect(share(fortnightly("2026-11-12"), weekly("2026-10-29"))).toEqual([true, true]);
    expect(share(fortnightly("2026-11-12"), fortnightly("2026-10-29"))).toEqual([true, true]);
    // Every other week on the other weeks never meets.
    expect(share(fortnightly("2026-11-05"), fortnightly("2026-10-29"))).toEqual([false, false]);
    // An end before the day they would share.
    expect(share(weekly("2026-11-05"), fortnightly("2026-10-29", "2026-11-05"))).toEqual([
      false,
      false,
    ]);
    expect(share(weekly("2026-11-05", null, "2026-11-11"), fortnightly("2026-10-29"))).toEqual([
      false,
      false,
    ]);
    expect(share(weekly("2026-11-05", null, "2026-11-12"), fortnightly("2026-10-29"))).toEqual([
      true,
      true,
    ]);
    // Another weekday.
    expect(share(weekly("2026-11-06"), weekly("2026-10-29"))).toEqual([false, false]);
  });
});

describe("a change gone by", () => {
  it("is a day before today, or a series with no day from today on; never a name", () => {
    const today = "2026-11-03";
    expect(pastBy(day("2026-11-02"), today)).toBe(true);
    expect(pastBy(day("2026-11-03"), today)).toBe(false);
    expect(pastBy(weekly("2026-10-27"), today)).toBe(false);
    expect(pastBy(weekly("2026-10-27", null, "2026-11-02"), today)).toBe(true);
    expect(pastBy(weekly("2026-10-27", null, "2026-11-03"), today)).toBe(false);
    expect(pastBy(fortnightly("2026-10-27", "2026-11-09"), today)).toBe(true);
    expect(pastBy(fortnightly("2026-10-27", "2026-11-10"), today)).toBe(false);
    expect(pastBy(fortnightly("2026-11-03", "2026-11-03"), today)).toBe(false);
    expect(
      pastBy({ kind: "series", day: "2026-10-27", planId: 1, repeat: "never", to: null }, today),
    ).toBe(true);
    expect(pastBy({ kind: "name", name: "Ruth" }, today)).toBe(false);
  });
});

describe("the ledger", () => {
  it("enters nothing where one change is held back, and settles by how a change went", async () => {
    const changed = vi.fn();
    const ledger = new Ledger(changed, conflicts);
    const [first] = ledger.begin([change(day("2026-10-29"))]);
    expect(() => ledger.begin([change(day("2026-10-30")), change(day("2026-10-29"))])).toThrow(
      Blocked,
    );
    expect(ledger.entries()).toHaveLength(1);
    ledger.settle([first ?? 0, 99], unconfirmed(SENT));
    expect(ledger.of(SENT)).toMatchObject([{ status: "unknown", sent: SENT }]);
    ledger.checking(SENT);
    expect(ledger.entries()).toMatchObject([{ status: "checking" }]);
    readBack(ledger, SENT, "unknown");
    expect(ledger.entries()).toMatchObject([{ status: "unknown", error: { code: "unknown" } }]);
    const other = { ...SENT, child_id: 1002 };
    ledger.settle(ledger.begin([change(day("2026-10-29"), 1002)]), unconfirmed(other));
    ledger.checking(SENT);
    readBack(ledger, SENT, "done");
    expect(ledger.entries()).toMatchObject([{ status: "unknown", sent: other }]);
    readBack(ledger, other, "not_done");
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

  it("leaves out the changes every day of which is gone by, and forgets them as the day passes", () => {
    const changed = vi.fn();
    const ledger = new Ledger(changed, conflicts, {
      entries: () => [],
      gone: (entry) => pastBy(entry.touch, "2026-10-29"),
    });
    ledger.begin([
      change(day("2026-10-28")),
      change(day("2026-10-29")),
      change(weekly("2026-10-21", null, "2026-10-28"), 1002),
      change(weekly("2026-10-22"), 1003),
      nameChange("entry-a", 1001, "Ruth"),
    ]);
    const kept = [
      [1001, "day"],
      [1003, "series"],
      [1001, "name"],
    ];
    const shown = (): unknown[] =>
      ledger.entries().map((entry) => [entry.childId, entry.touch.kind]);
    changed.mockClear();
    expect(shown()).toEqual(kept);
    expect(ledger.blocking(change(day("2026-10-28")))).toBeUndefined();
    // Reading it changes nothing; the day passing does, once.
    expect(changed).not.toHaveBeenCalled();
    ledger.passDay();
    ledger.passDay();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(kept);
  });

  it("hides the entries of a change from the snackbar, and none on their way", () => {
    const ledger = new Ledger(() => undefined, conflicts);
    ledger.settle(ledger.begin([change(day("2026-10-29"))]), unconfirmed(SENT));
    ledger.begin([change(day("2026-10-30"))]);
    ledger.hide(SENT);
    expect(ledger.entries().map((entry) => entry.status !== "sending" && entry.hidden)).toEqual([
      true,
      false,
    ]);
    expect(ledger.unsettled()).toHaveLength(1);
  });
});
