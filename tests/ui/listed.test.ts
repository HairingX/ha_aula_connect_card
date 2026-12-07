import { describe, expect, it } from "vitest";

import { ChangeFailed } from "../../src/core/api.ts";
import type { Child, PlanDay, UnsettledChange } from "../../src/core/types.ts";
import {
  sickChange,
  threadMarkChange,
  threadReplyChange,
  vacationAddChange,
} from "../../src/ui/aula-changes.ts";
import { listedAula, listedMessage, listedPlans, type ListedAbout } from "../../src/ui/listed.ts";
import { sameInAula, type AulaChange, type Change, type Pending } from "../../src/ui/ledger.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { VACATIONS } from "../fixtures/family.ts";
import { FRIDAY, THURSDAYS } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { listedChange } from "../fixtures/unsettled.ts";

const CTX = contextOf(scenarioNamed("thu-1000"));

// The words as they read, without the joiners and the spaces that keep their parts together.
function plain(text: string): string {
  return text.replace(/\u2060/g, "").replace(/\u00a0/g, " ");
}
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
  vacations: (childId) => (childId === OSKAR.child_id ? VACATIONS.vacations : undefined),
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

function one<C extends AulaChange | Change>(entries: readonly Pending<C>[]): Pending<C> {
  const [entry] = entries;
  if (entries.length !== 1 || entry === undefined) throw new Error("expected one entry");
  return entry;
}

function aula(
  change: string,
  args: Record<string, unknown>,
  children?: readonly number[],
): Pending<AulaChange> {
  return one(listedAula([listed(change, args, "unknown", children && { children })], ABOUT));
}

const BOTH = [IDA.child_id, OSKAR.child_id];

describe("a change Aula Connect lists as not settled, as the ledger holds it", () => {
  it("is the change the cards would make of its command and arguments, sent as it was kept", () => {
    const entry = aula("sick/report", { child_id: IDA.child_id });
    const own = sickChange("sick/report", IDA, "2026-10-29", "Ida");
    expect(entry).toMatchObject({
      action: "sick/report",
      entryId: IDA.entry_id,
      childId: IDA.child_id,
      same: own.same,
      on: "2026-10-29",
      unsettledId: "u-sick/report",
      status: "unknown",
      sent: { type: "aula_connect/sick/report", entry_id: IDA.entry_id, child_id: IDA.child_id },
    });
    expect(entry.words(CTX)).toBe(own.words(CTX));
    expect(entry.status !== "sending" && entry.error).toBeInstanceOf(ChangeFailed);
  });

  it("is on its way, with nothing to read back, while Aula Connect sends it", () => {
    const [entry] = listedAula([listed("thread/read", { thread_id: 601 }, "sending")], ABOUT);
    expect(entry).toMatchObject({
      status: "sending",
      sent: undefined,
      unsettledId: "u-thread/read",
    });
  });

  it("says in general words what only the window that sent it knew", () => {
    const words = (
      change: string,
      args: Record<string, unknown>,
      quote?: boolean,
      children?: readonly number[],
    ): string => plain(aula(change, args, children).words(CTX, quote));
    expect(words("message/reply", { child_id: IDA.child_id, thread_id: 501, text: "Feber." })).toBe(
      "Besked om Ida: “Feber.”, sendt som Lise Testesen",
    );
    expect(words("message/reply", { child_id: IDA.child_id, thread_id: 501, text: null })).toBe(
      "Besked om Ida, sendt som Lise Testesen",
    );
    expect(
      words("vacation/add", {
        child_ids: [IDA.child_id, OSKAR.child_id],
        start: "2026-11-02",
        end: "2026-11-04",
        comment: "",
      }),
    ).toBe("Ferie/fri for Ida, Oskar, 2.–4. november, sendt som Lise Testesen");
    expect(words("vacation/delete", { vacation_id: 77 }, true, BOTH)).toBe(
      "Sletning af en ferie/fri",
    );
    expect(words("vacation/delete", { vacation_id: 71 }, true, BOTH)).toBe(
      "Sletning af ferien/fri for Oskar, 21.–23. december, sendt som Lise Testesen",
    );
    expect(
      words("vacation_request/answer", {
        child_id: OSKAR.child_id,
        request_id: 9,
        days: [{ date: "2026-12-22", is_coming: true, entry_time: "08:00", exit_time: "14:00" }, 3],
        comment: "Ja",
      }),
    ).toBe("Svar på en ferieanmodning for Oskar");
    expect(
      words("event/answer", {
        event_id: 5,
        occurrence: "2026-11-02",
        answer: "accepted",
        adults: 1,
        children: null,
      }),
    ).toBe("Svar på en invitation");
    const meeting = { child_id: IDA.child_id, event_id: 5, slot_id: 3, index: 1 };
    expect(words("meeting/book", meeting)).toBe("Tid booket til Ida i en samtale");
    expect(words("meeting/move", meeting)).toBe("Tid flyttet for Ida i en samtale");
    expect(words("meeting/decline", meeting)).toBe("En samtale afslået for Ida");
    expect(words("thread/reply", { thread_id: 601, text: "Tak." })).toBe("Svar i en tråd: “Tak.”");
    expect(words("thread/reply", { thread_id: 601, text: "Tak." }, false)).toBe("Svar i en tråd");
    expect(words("thread/reply", { thread_id: 601, text: null })).toBe("Svar i en tråd");
    expect(words("thread/read", { thread_id: 601 })).toBe("En tråd markeret som læst");
    expect(words("thread/unread", { thread_id: 601 })).toBe("En tråd markeret som ulæst");
    expect(words("post/seen", { post_id: 8 })).toBe("Et opslag markeret som set");
    expect(words("album/seen", { album_id: 8 })).toBe("Et album markeret som set");
    expect(words("notifications/clear", { kind: "pictures" })).toBe(
      "Rydning af notifikationerne fra Galleri, sendt som Lise Testesen",
    );
    expect(words("notifications/clear", {})).toBe(
      "Rydning af alle notifikationer, sendt som Lise Testesen",
    );
  });

  it("is the same change as the one sent from here, though kept with other arguments", () => {
    const thread = { id: 601, subject: "Tur til skoven fredag", page: 2 };
    expect(aula("thread/reply", { thread_id: 601, text: "Tak. " }).same).toBe(
      threadReplyChange(IDA, thread, "Tak.").same,
    );
    expect(aula("thread/read", { thread_id: 601 }).same).toBe(
      threadMarkChange("thread/read", IDA, thread).same,
    );
  });

  it("is never the same as a vacation sent from here where Aula Connect does not tell its comment, but clashes with it", () => {
    const days = { child_ids: [OSKAR.child_id], start: "2026-11-02", end: "2026-11-04" };
    const own = vacationAddChange(IDA, [OSKAR.child_id], { ...days, comment: "", names: "Oskar" });
    const untold = aula("vacation/add", { ...days, comment: null });
    expect(untold.same).not.toBe(own.same);
    expect(sameInAula(untold, own)).toBe(true);
    expect(aula("vacation/add", { ...days, comment: "" }).same).toBe(own.same);
  });

  it("is said without a guardian where made through a login the user is listed no children of", () => {
    const entry = aula("sick/undo", { entry_id: "entry-x", child_id: IDA.child_id });
    expect(entry.words(CTX)).toBe("Tilbagetrækning af sygemeldingen af Ida i dag");
  });

  it("leaves out a change for none of the children listed to the user, and names only those listed", () => {
    const unknown = 9999;
    for (const [change, args] of [
      ["sick/report", { child_id: unknown }],
      ["message/reply", { child_id: unknown, thread_id: 501, text: "Feber." }],
      ["meeting/book", { child_id: unknown, event_id: 5, slot_id: 3, index: 1 }],
      ["vacation_request/answer", { child_id: unknown, request_id: 9, days: [], comment: "" }],
      ["vacation/add", { child_ids: [unknown], start: "2026-11-02", end: "2026-11-02" }],
      ["vacation/add", { child_ids: "all", start: "2026-11-02", end: "2026-11-02" }],
    ] as const)
      expect(listedAula([listed(change, args)], ABOUT)).toEqual([]);
    expect(
      plain(
        aula("vacation/add", {
          child_ids: [unknown, OSKAR.child_id],
          start: "2026-11-02",
          end: "2026-11-02",
        }).words(CTX),
      ),
    ).toBe("Ferie/fri for Oskar, 2. november, sendt som Lise Testesen");
  });

  it("takes what it cannot read of the arguments as not told", () => {
    expect(
      aula("vacation_request/answer", {
        child_id: OSKAR.child_id,
        request_id: "r-9",
        days: [{ date: "2026-12-22" }, null],
      }),
    ).toMatchObject({ action: "vacation_request/answer", childId: OSKAR.child_id });
    expect(
      aula("vacation_request/answer", { child_id: OSKAR.child_id, request_id: 9, days: "all" }),
    ).toMatchObject({ action: "vacation_request/answer" });
    expect(
      plain(
        aula("thread/reply", { thread_id: 601, text: `${"Tak for i dag ".repeat(4)}.` }).words(CTX),
      ),
    ).toBe("Svar i en tråd: “Tak for i dag Tak for i dag Tak for i d…”");
  });

  it("deletes a vacation read as the cards delete it, with the days and the children it was read for", () => {
    const entry = aula("vacation/delete", { vacation_id: 71 }, BOTH);
    expect(entry.clash).toEqual([
      { key: `vacation|${String(OSKAR.child_id)}`, from: "2026-12-21", to: "2026-12-23" },
    ]);
  });

  it("holds a vacation not read for every vacation of the children it is listed for, whatever its days", () => {
    expect(aula("vacation/delete", { vacation_id: 77 }, BOTH).clash).toEqual([
      { key: `vacation|${String(IDA.child_id)}` },
      { key: `vacation|${String(OSKAR.child_id)}` },
    ]);
    expect(aula("vacation/delete", { vacation_id: 77 }, [OSKAR.child_id]).clash).toEqual([
      { key: `vacation|${String(OSKAR.child_id)}` },
    ]);
    // Aula Connect tells no children of a delete it lists for none of the user's.
    expect(listedAula([listed("vacation/delete", { vacation_id: 77 })], ABOUT)).toEqual([]);
  });

  it("leaves out a change the cards make none of", () => {
    expect(listedAula([listed("media/shown", { media_id: 3 })], ABOUT)).toEqual([]);
  });
});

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

describe("a thread marked from here, said to a user who may not read the messages", () => {
  it("is said without its subject", () => {
    const thread = { id: 601, subject: "Tur til skoven fredag" };
    expect(plain(threadMarkChange("thread/read", IDA, thread).words(CTX, false))).toBe(
      "En tråd markeret som læst, sendt som Lise Testesen",
    );
    expect(plain(threadMarkChange("thread/unread", IDA, thread).words(CTX, false))).toBe(
      "En tråd markeret som ulæst, sendt som Lise Testesen",
    );
  });
});

describe("the day a sick report is said to be for", () => {
  it("is today, yesterday, or its date", () => {
    const words = (day: string): string =>
      plain(sickChange("sick/report", IDA, day, "Ida").words(CTX));
    expect(words("2026-10-29")).toBe("Sygemelding af Ida i dag, sendt som Lise Testesen");
    expect(words("2026-10-28")).toBe("Sygemelding af Ida i går, sendt som Lise Testesen");
    expect(words("2026-10-26")).toBe("Sygemelding af Ida den 26. oktober, sendt som Lise Testesen");
  });
});
