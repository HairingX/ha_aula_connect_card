import { describe, expect, it, vi } from "vitest";

import { ChangeFailed } from "../../src/core/api.ts";
import type { Child, UnsettledChange } from "../../src/core/types.ts";
import { listedAula, type ListedAbout } from "../../src/ui/listed.ts";
import {
  Blocked,
  conflicts,
  FOUND_MS,
  Ledger,
  nameChange,
  pastBy,
  sameInAula,
  sendOnce,
  type AulaChange,
  type Change,
  type Touch,
} from "../../src/ui/ledger.ts";
import {
  albumSeenChange,
  clearChange,
  eventAnswerChange,
  meetingChange,
  postSeenChange,
  requestAnswerChange,
  sickChange,
  sickMessageChange,
  threadMarkChange,
  threadReplyChange,
  vacationAddChange,
  vacationDeleteChange,
} from "../../src/ui/aula-changes.ts";
import { wsError } from "../fake-hass.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { readBack, unconfirmed } from "./outcome-helpers.ts";
import { listedChange } from "../fixtures/unsettled.ts";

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

describe("the ledger of the changes in Aula outside Komme/gå", () => {
  const IDA = { entry_id: "entry-a", child_id: 1001, guardian: "Lise Testesen" };
  const PETER = { ...IDA, entry_id: "entry-b", guardian: "Peter Testesen" };
  const THREAD = { id: 7, subject: "Ida" };

  it("tells a change by what it sends, and a clash by what it changes in Aula", () => {
    const report = sickChange("sick/report", IDA, "2026-10-29", "Ida");
    expect(sameInAula(report, sickChange("sick/report", IDA, "2026-10-29", "Ida"))).toBe(true);
    // Another guardian's report, and taking it back, change the same sick day.
    expect(sameInAula(report, sickChange("sick/report", PETER, "2026-10-29", "Ida"))).toBe(true);
    expect(sameInAula(report, sickChange("sick/undo", IDA, "2026-10-29", "Ida"))).toBe(true);
    expect(sameInAula(report, sickChange("sick/report", IDA, "2026-10-30", "Ida"))).toBe(false);
    expect(
      sameInAula(report, sickChange("sick/report", { ...IDA, child_id: 1002 }, "2026-10-29", "")),
    ).toBe(false);
  });

  it("clashes a child's vacations where their days overlap, and no others", () => {
    const vacation = (start: string, end: string, ids = [1001]) =>
      vacationAddChange(IDA, ids, { start, end, comment: "", names: "Ida" });
    const added = vacation("2026-11-02", "2026-11-04");
    expect(sameInAula(added, vacation("2026-11-04", "2026-11-06"))).toBe(true);
    expect(sameInAula(added, vacation("2026-11-05", "2026-11-06"))).toBe(false);
    expect(sameInAula(added, vacation("2026-11-02", "2026-11-04", [1002]))).toBe(false);
    expect(
      sameInAula(
        added,
        vacationDeleteChange(PETER, 9, [1001], {
          start: "2026-11-01",
          end: "2026-11-02",
          names: "",
        }),
      ),
    ).toBe(true);
  });

  it("clashes replies of the same text alone, and a read mark with an unread one", () => {
    const reply = threadReplyChange(IDA, THREAD, "Tak");
    expect(sameInAula(reply, threadReplyChange(IDA, THREAD, "Tak for i dag"))).toBe(false);
    expect(sameInAula(reply, sickMessageChange(IDA, 7, " Tak ", "Ida"))).toBe(true);
    expect(
      sameInAula(
        threadMarkChange("thread/read", IDA, THREAD),
        threadMarkChange("thread/unread", IDA, THREAD),
      ),
    ).toBe(true);
    expect(
      sameInAula(
        threadMarkChange("thread/read", IDA, THREAD),
        threadMarkChange("thread/read", PETER, THREAD),
      ),
    ).toBe(false);
  });

  it("clashes clearing every part of Aula with clearing any part, and two parts not", () => {
    const all = clearChange(IDA, undefined);
    expect(sameInAula(all, clearChange(IDA, "pictures"))).toBe(true);
    expect(sameInAula(clearChange(IDA, "posts"), clearChange(IDA, "file_scanning"))).toBe(true);
    expect(sameInAula(clearChange(IDA, "posts"), clearChange(IDA, "pictures"))).toBe(false);
    expect(sameInAula(all, clearChange(PETER, undefined))).toBe(false);
  });

  it("clashes an answer to the whole of an invitation with an answer to a time of it", () => {
    const event = { id: 4712, title: "Forældremøde", occurrence: null };
    const answer = (occurrence: string | null) =>
      eventAnswerChange(IDA, event, {
        answer: "accepted",
        occurrence,
        adults: null,
        children: null,
      });
    expect(sameInAula(answer(null), answer("2026-11-03"))).toBe(true);
    expect(sameInAula(answer("2026-11-10"), answer("2026-11-03"))).toBe(false);
  });

  it("keeps a change that may have gone with the error it failed with, and holds back the same", async () => {
    const ledger = new Ledger(() => undefined, sameInAula);
    const change = threadMarkChange("thread/read", IDA, THREAD);
    const lost = new ChangeFailed({ code: "unknown", message: "No answer" }, SENT);
    await expect(sendOnce(ledger, [change], () => Promise.reject(lost))).rejects.toBe(lost);
    expect(ledger.unsettled()).toMatchObject([{ status: "unknown", error: lost, sent: SENT }]);
    expect(() => ledger.begin([threadMarkChange("thread/unread", IDA, THREAD)])).toThrow(Blocked);
    expect(ledger.begin([threadMarkChange("thread/read", IDA, { ...THREAD, id: 8 })])).toHaveLength(
      1,
    );
  });

  it("says every change in its own words, as the guardian it is sent as where there is one", () => {
    const ctx = contextOf(scenarioNamed("thu-1000"));
    const NOBODY = { ...IDA, guardian: "" };
    const event = { id: 4712, title: "Forældremøde", occurrence: "2026-11-03" };
    const said = [
      sickChange("sick/undo", NOBODY, "2026-10-29", "Ida"),
      sickMessageChange(IDA, 7, "Ida har feber og bliver hjemme i dag og i morgen.", "Ida"),
      vacationAddChange(IDA, [1001], {
        start: "2026-11-02",
        end: "2026-11-04",
        comment: "",
        names: "Ida",
      }),
      vacationDeleteChange(IDA, 9, [1001], {
        start: "2026-11-02",
        end: "2026-11-02",
        names: "Ida",
      }),
      requestAnswerChange(IDA, { id: 91, title: "Juleferie" }, { days: [], comment: "" }, "Ida"),
      eventAnswerChange(IDA, event, {
        answer: "accepted",
        occurrence: null,
        adults: null,
        children: null,
      }),
      meetingChange("book", IDA, event, { slot_id: 301, index: 0 }, "Ida"),
      meetingChange("move", IDA, event, { slot_id: 301, index: 1 }, "Ida"),
      meetingChange("decline", IDA, event, { slot_id: 301, index: 1 }, "Ida"),
      threadMarkChange("thread/unread", IDA, { ...THREAD, page: 2 }),
      postSeenChange(NOBODY, 9001, "Høstfest"),
      albumSeenChange(NOBODY, 701, "Skovtur"),
      clearChange(NOBODY, undefined),
    ];
    // A day range is held together by word joiners and spaces that do not break.
    const plain = (text: string): string => text.replace(/\u2060/g, "").replace(/\s/g, " ");
    expect(said.map((change) => plain(change.words(ctx)))).toEqual([
      "Tilbagetrækning af sygemeldingen af Ida i dag",
      "Besked om Ida: “Ida har feber og bliver hjemme i dag og…”, sendt som Lise Testesen",
      "Ferie/fri for Ida, 2.–4. november, sendt som Lise Testesen",
      "Sletning af ferien/fri for Ida, 2. november, sendt som Lise Testesen",
      "Svar på “Juleferie” for Ida, sendt som Lise Testesen",
      "Svar på “Forældremøde”, sendt som Lise Testesen",
      "Tid booket til Ida i “Forældremøde”, sendt som Lise Testesen",
      "Tid flyttet for Ida i “Forældremøde”, sendt som Lise Testesen",
      "“Forældremøde” afslået for Ida, sendt som Lise Testesen",
      "“Ida” markeret som ulæst, sendt som Lise Testesen",
      "“Høstfest” markeret som set",
      "“Skovtur” markeret som set",
      "Rydning af alle notifikationer",
    ]);
    expect(said.map((change) => change.opens)).toMatchObject([
      { page: "absence" },
      { page: "absence", address: { kind: "sygemeld" } },
      { page: "absence", address: { kind: "ferie" } },
      { page: "absence" },
      { page: "absence", address: { kind: "anmodning", ids: ["91"] } },
      { page: "week", address: { kind: "begivenhed", ids: ["4712", "2026-11-03"] } },
      {},
      {},
      {},
      { page: "messages" },
      { page: "news", address: { kind: "opslag", ids: ["9001"] } },
      { page: "gallery", address: { kind: "album", ids: ["701"] } },
      { page: "notifications" },
    ]);
  });

  it("hands the change asked to be filled in to the window that takes it, once", () => {
    const ledger = new Ledger(() => undefined, sameInAula);
    const change = threadMarkChange("thread/read", IDA, THREAD);
    ledger.begin([change]);
    const [entry] = ledger.entries();
    expect(ledger.take(() => true)).toBeUndefined();
    if (entry) ledger.ask(entry);
    expect(ledger.take(() => false)).toBeUndefined();
    expect(ledger.take(() => true)).toBe(entry);
    expect(ledger.take(() => true)).toBeUndefined();
  });
});

describe("the ledger, with what Aula Connect lists as not settled", () => {
  const CHILD = { ...CHILDREN[0], guardian: "Lise Testesen" } as Child;
  const ABOUT: ListedAbout = {
    children: [CHILD, { ...CHILD, entry_id: "entry-b", guardian: "Peter Testesen" }],
    name: (child) => child.first_name,
    zone: "Europe/Copenhagen",
    names: () => [],
    vacations: () => undefined,
    days: () => [],
  };
  // As Aula Connect lists it: its arguments, then the command.
  const SICK = { entry_id: "entry-a", child_id: CHILD.child_id, type: "aula_connect/sick/report" };
  const THREAD_READ = { entry_id: "entry-a", thread_id: 7, type: "aula_connect/thread/read" };

  function listed(
    id: string,
    change: string,
    args: Record<string, unknown>,
    sent = "2026-10-29T08:00:00+00:00",
  ): UnsettledChange {
    return listedChange({
      id,
      change,
      arguments: { entry_id: "entry-a", ...args },
      sent,
      status: "unknown",
    });
  }
  const sick = (id = "u-1", entryId = "entry-a", sent?: string): UnsettledChange[] => [
    listed(id, "sick/report", { entry_id: entryId, child_id: CHILD.child_id }, sent),
  ];
  const read = (id: string, thread: number): UnsettledChange[] => [
    listed(id, "thread/read", { thread_id: thread }),
  ];

  function ledgerOf(): { ledger: Ledger<AulaChange>; changed: ReturnType<typeof vi.fn> } {
    const changed = vi.fn();
    const ledger = new Ledger<AulaChange>(changed, sameInAula, {
      entries: (raw) => listedAula(raw, ABOUT),
      gone: (entry) => entry.on !== undefined && entry.on < "2026-10-29",
    });
    return { ledger, changed };
  }

  it("holds nothing listed without rules to make what is listed by", () => {
    const ledger = new Ledger<AulaChange>(() => undefined, sameInAula);
    ledger.listing("entry-a", sick());
    expect(ledger.entries()).toEqual([]);
  });

  it("holds a change listed through several entries once, and one sent from here as it was sent", () => {
    const { ledger } = ledgerOf();
    ledger.begin([sickChange("sick/report", CHILD, "2026-10-29", "Ida")]);
    ledger.listing("entry-a", sick("u-1", "entry-a"));
    ledger.listing("entry-b", sick("u-1", "entry-b"));
    expect(ledger.entries()).toMatchObject([{ status: "sending" }]);
    expect(ledger.unsettled()).toEqual([]);
    const { ledger: other } = ledgerOf();
    other.listing("entry-a", sick("u-1", "entry-a"));
    other.listing("entry-b", sick("u-1", "entry-b"));
    expect(other.entries()).toMatchObject([{ unsettledId: "u-1", entryId: "entry-a" }]);
  });

  it("reads a listed change back through the entry it is listed through, by its id", () => {
    const { ledger } = ledgerOf();
    const own = sickChange("sick/report", CHILD, "2026-10-29", "Ida");
    ledger.settle(ledger.begin([own]), unconfirmed(own.message));
    expect(ledger.listedId(own.message)).toBeUndefined();
    ledger.listing("entry-b", sick("u-1", "entry-b"));
    expect(ledger.listedId(own.message)).toEqual({ id: "u-1", through: ["entry-b"] });
  });

  it("tells of a change only where what is listed changed, and forgets what is listed no more", () => {
    const { ledger, changed } = ledgerOf();
    ledger.listing("entry-a", sick());
    ledger.listing("entry-a", sick());
    expect(changed).toHaveBeenCalledTimes(1);
    ledger.listing("entry-a", undefined);
    expect(changed).toHaveBeenCalledTimes(2);
    ledger.listing("entry-a", []);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(ledger.entries()).toEqual([]);
  });

  it("changes nothing as it is read, and leaves out a listed change of a day gone by until it is listed no more", () => {
    const { ledger, changed } = ledgerOf();
    ledger.listing("entry-a", [
      ...sick("u-1", "entry-a", "2026-10-28T09:00:00+00:00"),
      ...read("u-2", 7),
    ]);
    changed.mockClear();
    expect(ledger.entries().map((entry) => entry.unsettledId)).toEqual(["u-2"]);
    expect(ledger.blocking(sickChange("sick/report", CHILD, "2026-10-28", "Ida"))).toBeUndefined();
    ledger.passDay();
    expect(changed).not.toHaveBeenCalled();
    expect(ledger.entries().map((entry) => entry.unsettledId)).toEqual(["u-2"]);
  });

  it("keeps a listed change the user hid hidden, listed again", () => {
    const { ledger } = ledgerOf();
    ledger.listing("entry-a", sick());
    ledger.hide(SICK);
    ledger.listing("entry-a", [...read("u-2", 7), ...sick()]);
    expect(ledger.entries().map((entry) => [entry.action, entry.hidden ?? false])).toEqual([
      ["thread/read", false],
      ["sick/report", true],
    ]);
  });

  it("keeps a listed change read back from here as read back, listed again, until it is answered", () => {
    const { ledger } = ledgerOf();
    ledger.listing("entry-a", sick());
    ledger.checking(SICK);
    ledger.listing("entry-a", [...read("u-2", 7), ...sick()]);
    expect(ledger.entries().map((entry) => [entry.unsettledId, entry.status])).toEqual([
      ["u-2", "unknown"],
      ["u-1", "checking"],
    ]);
    readBack(ledger, SICK, "unknown");
    expect(ledger.entries().map((entry) => entry.status)).toEqual(["unknown", "unknown"]);
  });

  it("forgets what it knew of a listing once nothing lists it", () => {
    const { ledger } = ledgerOf();
    ledger.listing("entry-a", sick());
    ledger.checking(SICK);
    ledger.listing("entry-b", sick("u-1", "entry-b"));
    ledger.listing("entry-a", undefined);
    expect(ledger.entries().map((entry) => entry.status)).toEqual(["checking"]);
    ledger.listing("entry-b", undefined);
    ledger.listing("entry-a", sick());
    expect(ledger.entries().map((entry) => entry.status)).toEqual(["unknown"]);
  });

  it("settles one listed change, keeping those beside it", () => {
    const { ledger } = ledgerOf();
    ledger.listing("entry-a", [...read("u-2", 7), ...read("u-3", 8), ...sick()]);
    ledger.settled(SICK);
    expect(ledger.entries().map((entry) => entry.unsettledId)).toEqual(["u-2", "u-3"]);
    const { ledger: empty, changed } = ledgerOf();
    empty.settled(SICK);
    expect(changed).not.toHaveBeenCalled();
  });

  it("does not hold a listing read back again while Aula Connect still lists it", () => {
    const { ledger } = ledgerOf();
    ledger.listing("entry-a", [...sick(), ...read("u-2", 7)]);
    ledger.settled(SICK);
    ledger.listing("entry-a", [...read("u-2", 7), ...sick()]);
    expect(ledger.entries().map((entry) => entry.unsettledId)).toEqual(["u-2"]);
  });

  it("holds a listed change read back here until Aula Connect lists it no more, saying what was found for the login's children", () => {
    const { ledger } = ledgerOf();
    ledger.listing("entry-a", [...sick(), ...read("u-2", 7)]);
    ledger.checking(SICK);
    readBack(ledger, SICK, "done");
    const held = (): unknown[] =>
      ledger.unsettled().map((entry) => [entry.unsettledId, entry.status, entry.partly ?? null]);
    expect(held()).toEqual([
      ["u-1", "unknown", [{ result: "done", names: [CHILD.first_name] }]],
      ["u-2", "unknown", null],
    ]);
    readBack(ledger, SICK, "not_done");
    expect(held()[0]).toEqual([
      "u-1",
      "unknown",
      [{ result: "not_done", names: [CHILD.first_name] }],
    ]);
    readBack(ledger, THREAD_READ, "done");
    expect(held()[1]).toEqual(["u-2", "unknown", [{ result: "done", names: [] }]]);
    ledger.listing("entry-a", read("u-2", 7));
    expect(held()).toEqual([["u-2", "unknown", [{ result: "done", names: [] }]]]);
  });

  it("says a listed change found not done once Aula Connect lists it no more, so that it is offered again", () => {
    vi.useFakeTimers();
    try {
      const { ledger } = ledgerOf();
      ledger.listing("entry-a", sick());
      readBack(ledger, SICK, "not_done");
      ledger.listing("entry-a", undefined);
      expect(ledger.entries()).toEqual([]);
      expect(ledger.said().map((found) => [found.entry.unsettledId, found.result])).toEqual([
        ["u-1", "not_done"],
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says what reading a change back found for a while, the last found for each change", () => {
    vi.useFakeTimers();
    try {
      const { ledger } = ledgerOf();
      const [entry] = listedAula(sick(), ABOUT);
      if (entry === undefined || entry.status === "sending") throw new Error("expected the entry");
      ledger.found(entry, "unknown");
      ledger.found(entry, "done");
      expect(ledger.said().map((found) => found.result)).toEqual(["done"]);
      vi.advanceTimersByTime(FOUND_MS);
      expect(ledger.said()).toEqual([]);
      // What was said of another change goes once its while is over.
      const [other] = listedAula(read("u-2", 7), ABOUT);
      if (other === undefined || other.status === "sending") throw new Error("expected the entry");
      ledger.found(other, "done");
      expect(ledger.said().map((found) => found.entry.unsettledId)).toEqual(["u-2"]);
    } finally {
      vi.useRealTimers();
    }
  });
});
