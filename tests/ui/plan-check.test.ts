import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CallWS, Child, Plan } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { ChangeFailed, NotConnected } from "../../src/core/api.ts";
import {
  checkAdd,
  checkDelete,
  checkPending,
  checkRecord,
  failedStatus,
  failureOf,
  lockOf,
  nameAddText,
  pendingText,
} from "../../src/ui/plan-check.ts";
import { nameChange, type Change, type Unsettled } from "../../src/ui/ledger.ts";
import {
  hasName,
  PlanRecords,
  SAY_MS,
  type NameAdd,
  type PlanRecord,
} from "../../src/ui/records.ts";
import { lostCommand, present, wsError } from "../fake-hass.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { unconfirmed as unsureOf } from "./outcome-helpers.ts";
import { CHILDREN } from "../fixtures/week.ts";

const CTX = contextOf(scenarioNamed("thu-1000"));
const [IDA, OSKAR] = [present(CHILDREN[0]), present(CHILDREN[1])];
const SENT = {
  type: "aula_connect/pickup/add",
  entry_id: "entry-a",
  child_ids: [1001],
  name: "Ruth",
};

function record(changes: Partial<PlanRecord>): PlanRecord {
  return {
    child: IDA,
    entry: IDA,
    day: CTX.today,
    values: valuesOf(null),
    scope: undefined,
    status: "unknown",
    sent: SENT,
    progress: undefined,
    hidden: false,
    checked: undefined,
    lost: false,
    lock: undefined,
    ...changes,
  };
}

const RUTH_TIMES = { ...valuesOf(null), type: "picked_up_by" as const, who: "Ruth" };

/**
 * Keeps an add of `name` for `children`, not confirmed in the ledger, with each child's times
 * today held by it.
 */
function adding(
  records: PlanRecords,
  children: readonly [Child, ...Child[]],
  name = "Ruth",
  sent = SENT,
): number {
  const add = records.newAdd({
    entryId: "entry-a",
    name,
    children,
    sent,
    outcome: undefined,
    notDone: false,
    lost: false,
    waits: false,
  });
  records.ledger.settle(
    records.ledger.begin(children.map((child) => nameChange("entry-a", child.child_id, name))),
    unsureOf(sent),
  );
  for (const child of children)
    records.set(
      record({
        child,
        entry: child,
        status: "notSent",
        sent: undefined,
        reason: "stopped",
        add,
        values: { ...RUTH_TIMES, who: name },
      }),
    );
  return add;
}

function heldBy(records: PlanRecords, child: Child): NameAdd {
  return present(records.get(child, CTX.today)?.heldBy);
}

async function spoken(records: PlanRecords): Promise<string> {
  await new Promise((resolve) => setTimeout(resolve, SAY_MS));
  return records.region.textContent;
}

function seriesPlan(): Plan {
  return {
    id: null,
    type: null,
    entry: null,
    exit: null,
    exit_with: null,
    self_decider_start: null,
    self_decider_end: null,
    comment: null,
    spare_time: null,
    repeat: "weekly",
    repeat_from: null,
    repeat_to: null,
    default_entry: false,
    default_exit: false,
    outside_opening_hours: false,
  };
}

// A child named on the dashboard as no first name of its own says.
function face(child: Child): string {
  return child.child_id === IDA.child_id ? "Mus" : child.first_name;
}

function answering(result: string): CallWS {
  return vi.fn(() => Promise.resolve({ result }));
}

describe("reading back a name who collects", () => {
  it("holds back every child's times of the save until it is found added", async () => {
    for (const [result, status] of [
      ["not_done", "notSent"],
      ["maybe", "unknown"],
      ["done", undefined],
    ] as const) {
      const records = new PlanRecords();
      adding(records, [IDA, OSKAR]);
      await checkAdd(records, heldBy(records, IDA), answering(result), CTX);
      expect(records.all(CTX.today).map((each) => each.heldBy?.status)).toEqual([status, status]);
      expect(await spoken(records)).toContain("Ruth");
    }
  });

  it("says a name found not added can be added again, and no longer holds it back anywhere", async () => {
    for (const [result, said, held] of [
      ["not_done", "Ruth blev ikke tilføjet og kan tilføjes igen.", false],
      ["done", "Ruth", false],
      ["maybe", "Det kan stadig ikke ses", true],
    ] as const) {
      const records = new PlanRecords();
      adding(records, [IDA]);
      await checkAdd(records, heldBy(records, IDA), answering(result), CTX);
      expect(await spoken(records)).toContain(said);
      expect(records.ledger.blocking(nameChange("entry-a", 1001, "ruth")) !== undefined).toBe(held);
    }
  });

  it("settles only the times of the same add", async () => {
    const records = new PlanRecords();
    adding(records, [IDA]);
    adding(records, [OSKAR], "Bent", { ...SENT, child_ids: [1002], name: "Bent" });
    await checkAdd(records, heldBy(records, IDA), answering("done"), CTX);
    expect(records.all(CTX.today).map((each) => each.heldBy?.status)).toEqual([
      undefined,
      "unknown",
    ]);
  });

  it("remembers a name found added for the children it was sent for, and no other", async () => {
    const records = new PlanRecords();
    adding(records, [IDA]);
    await checkAdd(records, heldBy(records, IDA), answering("done"), CTX);
    expect(hasName(records.names("entry-a", 1001), " ruth ")).toBe(true);
    expect(hasName(records.names("entry-a", 1002), "Ruth")).toBe(false);
    records.listed("entry-a", 1001, [{ id: 7, name: "RUTH" }]);
    expect(records.names("entry-a", 1001)).toEqual([{ id: 7, name: "RUTH" }]);
  });

  it("reads nothing for times with no change sent", async () => {
    const records = new PlanRecords();
    const callWS = answering("done");
    expect(
      await checkRecord(records, record({ sent: undefined }), callWS, CTX, face),
    ).toBeUndefined();
    expect(callWS).not.toHaveBeenCalled();
  });

  it("reads nothing for an add that is not unknown", async () => {
    const records = new PlanRecords();
    adding(records, [IDA]);
    const callWS = answering("done");
    expect(
      await checkAdd(
        records,
        { ...heldBy(records, IDA), status: "checking", sent: SENT },
        callWS,
        CTX,
      ),
    ).toBeUndefined();
    expect(callWS).not.toHaveBeenCalled();
  });
});

describe("reading back a series saved", () => {
  it("forgets the later days it covers once it is found saved, and only those", async () => {
    for (const [repeat, to, left] of [
      ["weekly", null, ["2026-11-06"]],
      ["weekly", "2026-11-01", ["2026-11-05", "2026-11-06"]],
      ["never", null, ["2026-11-05", "2026-11-06"]],
    ] as const) {
      const records = new PlanRecords();
      const save = { type: "aula_connect/plan/save", repeat, repeat_to: to };
      const touch =
        repeat === "never"
          ? ({ kind: "day", day: CTX.today, planId: null } as const)
          : ({ kind: "series", day: CTX.today, planId: null, repeat, to } as const);
      records.ledger.settle(
        records.ledger.begin([{ action: "plan/save", entryId: "entry-a", childId: 1001, touch }]),
        unsureOf(save),
      );
      records.set(record({ status: "unknown", sent: save }));
      for (const day of ["2026-11-05", "2026-11-06"]) records.set(record({ day }));
      await checkRecord(
        records,
        present(records.get(IDA, CTX.today)),
        answering("done"),
        CTX,
        face,
      );
      expect(records.all(CTX.today).map((each) => each.day)).toEqual(left);
      expect(await spoken(records)).toBe("Gemt for Mus i dag.");
      expect(records.ledger.entries()).toEqual([]);
    }
  });
});

describe("reading back a series delete", () => {
  it("reads nothing while it is read back or where nothing was sent", async () => {
    const records = new PlanRecords();
    const callWS = answering("done");
    const pending = {
      child: IDA,
      planId: 11,
      plan: { ...seriesPlan(), id: 11 },
      day: CTX.today,
      status: "checking" as const,
      sent: { type: "aula_connect/plan/delete_repeat" },
      lost: false,
      checked: false,
      hidden: false,
    };
    expect(await checkDelete(records, pending, callWS, CTX, face)).toBeUndefined();
    const unsent = { ...pending, status: "unknown" as const, sent: undefined };
    expect(await checkDelete(records, unsent, callWS, CTX, face)).toBeUndefined();
    expect(callWS).not.toHaveBeenCalled();
  });
});

// Enters `change` in the ledger of `records`, not confirmed as `sent`, and returns its entry.
function unconfirmed(records: PlanRecords, change: Change, sent: Record<string, unknown>) {
  records.ledger.settle(
    records.ledger.begin([change]),
    unsureOf({ type: "aula_connect/x", ...sent }),
  );
  const [entry] = records.ledger.unsettled().slice(-1);
  if (!entry) throw new Error("not entered");
  return entry;
}

const DAY_SAVE: Change = {
  action: "plan/save",
  entryId: "entry-a",
  childId: 1001,
  touch: { kind: "day", day: CTX.today, planId: null },
};

describe("a change not confirmed", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date("2026-10-29T09:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is said by what it does, and by what holds it", () => {
    const records = new PlanRecords();
    const said = (entry: Unsettled): string =>
      pendingText(records, entry, CTX, face).replace(/\s/g, " ");
    const name = unconfirmed(records, nameChange("entry-a", 1001, "Ruth"), { n: 1 });
    expect(said(name)).toBe("Det kan ikke ses, om Ruth blev tilføjet.");
    const deleted = unconfirmed(
      records,
      { ...nameChange("entry-a", 1002, "Ruth"), action: "pickup/delete" },
      { n: 2 },
    );
    expect(said(deleted)).toBe("Det kan ikke ses, om Ruth blev slettet.");
    const loose = unconfirmed(records, DAY_SAVE, { n: 3 });
    expect(said(loose)).toBe("Det kan ikke ses, om en ændring af tiderne gik igennem.");
    records.set(record({ status: "unknown", sent: loose.sent }));
    expect(said(loose)).toBe("Det kan ikke ses, om Mus' tider i dag blev gemt.");
    const series = unconfirmed(
      records,
      {
        ...DAY_SAVE,
        touch: { kind: "series", day: "2026-11-05", planId: null, repeat: "weekly", to: null },
      },
      { n: 4 },
    );
    records.set(record({ day: "2026-11-05", status: "unknown", sent: series.sent }));
    expect(said(series)).toBe(
      "Det kan ikke ses, om Mus' gentagelse fra torsdag 5. nov. blev gemt.",
    );
    const removal = unconfirmed(
      records,
      {
        ...DAY_SAVE,
        childId: 1002,
        action: "plan/delete_repeat",
        touch: { kind: "series", day: CTX.today, planId: 11, repeat: "weekly", to: null },
      },
      { n: 5 },
    );
    records.setDeleting(IDA, 11, {
      child: IDA,
      planId: 11,
      plan: { ...seriesPlan(), id: 11 },
      day: CTX.today,
      status: "unknown",
      sent: removal.sent,
      lost: false,
      checked: false,
      hidden: false,
    });
    expect(said(removal)).toBe(
      "Det kan ikke ses, om Mus' gentagelse blev slettet. Aula svarede ikke.",
    );
  });

  it("is read back as what holds it reads it back, else in its own words, and once settled never", async () => {
    const records = new PlanRecords();
    const loose = unconfirmed(records, DAY_SAVE, { n: 1 });
    await checkPending(records, loose, answering("done"), CTX, face);
    expect(await spoken(records)).toBe("Ændringen gik igennem.");
    const held = unconfirmed(records, DAY_SAVE, { n: 2 });
    records.set(record({ status: "unknown", sent: held.sent }));
    await checkPending(records, held, answering("not_done"), CTX, face);
    expect(await spoken(records)).toBe("Mus' tider er ikke gemt. Aula har dagen, som den var.");
    const removal = unconfirmed(
      records,
      {
        ...DAY_SAVE,
        action: "plan/delete_repeat",
        touch: { kind: "series", day: CTX.today, planId: 11, repeat: "weekly", to: null },
      },
      { n: 3 },
    );
    records.setDeleting(IDA, 11, {
      child: IDA,
      planId: 11,
      plan: { ...seriesPlan(), id: 11 },
      day: CTX.today,
      status: "unknown",
      sent: removal.sent,
      lost: false,
      checked: false,
      hidden: false,
    });
    await checkPending(records, removal, answering("maybe"), CTX, face);
    expect(await spoken(records)).toContain("Det kan stadig ikke ses, om Mus' gentagelse");
    const callWS = answering("done");
    expect(await checkPending(records, loose, callWS, CTX, face)).toBeUndefined();
    expect(callWS).not.toHaveBeenCalled();
  });

  it("leaves out a series delete every day of which is gone by, and forgets it as the day passes", () => {
    const records = new PlanRecords();
    const changed = vi.fn();
    records.onChange(changed);
    const kept = (to: string | null): boolean => {
      records.setDeleting(IDA, 11, {
        child: IDA,
        planId: 11,
        plan: { ...seriesPlan(), id: 11, repeat_to: to },
        day: "2026-10-15",
        status: "unknown",
        sent: { type: "aula_connect/plan/delete_repeat" },
        lost: false,
        checked: false,
        hidden: false,
      });
      const shown = records.pending(CTX.today).map((item) => item.day);
      changed.mockClear();
      records.passDay();
      expect(changed).toHaveBeenCalledTimes(1);
      expect(records.deletes().map((each) => each.day)).toEqual(shown);
      return shown.length > 0;
    };
    expect(kept(CTX.today)).toBe(true);
    expect(kept("2026-10-28")).toBe(false);
  });
});

describe("a change that failed", () => {
  it("is read back only where Aula did not answer, and says where the day stands", () => {
    const failed = (code: string, message = "No"): ChangeFailed =>
      new ChangeFailed(wsError(code, message), SENT);
    expect(failureOf(failed("unknown"))).toEqual({
      code: "unknown",
      message: "No",
      unsure: SENT,
      lost: false,
    });
    expect(failureOf(failed("not_allowed"))).toMatchObject({
      code: "not_allowed",
      unsure: undefined,
    });
    expect(failureOf(wsError("home_assistant_error", "Down"))).toEqual({
      code: "home_assistant_error",
      message: "Down",
      unsure: undefined,
      lost: false,
    });
    expect(failureOf("Down")).toEqual({
      code: undefined,
      message: "Down",
      unsure: undefined,
      lost: false,
    });
    expect(failedStatus(failureOf(failed("unknown")))).toBe("unknown");
    expect(failedStatus(failureOf(failed("home_assistant_error")))).toBe("notSent");
    expect(failedStatus(failureOf(failed("not_done")))).toBe("notSent");
    expect(
      failedStatus(
        failureOf(
          failed(
            "invalid_format",
            "Not sent: a time is outside the institution's hours, 07:00 to 17:00",
          ),
        ),
      ),
    ).toBe("outside");
    expect(failedStatus(failureOf(failed("invalid_format")))).toBe("refused");
    expect(failedStatus(failureOf(failed("not_allowed")))).toBe("refused");
    const closed = failureOf(
      failed("invalid_format", "Not sent: 2026-10-29 cannot be planned (closed)"),
    );
    expect(failedStatus(closed)).toBe("locked");
    expect(lockOf(closed)).toBe("closed");
    expect(lockOf(failureOf(failed("not_allowed", "cannot be planned (closed)")))).toBeUndefined();
  });

  it("is not sent where the connection was down, and not confirmed where it was lost on its way", () => {
    const offline = failureOf(new ChangeFailed(new NotConnected(), SENT));
    expect(offline).toMatchObject({ unsure: undefined, lost: true });
    expect(failedStatus(offline)).toBe("notSent");
    const lost = failureOf(new ChangeFailed(lostCommand(), SENT));
    expect(lost).toMatchObject({ unsure: SENT, lost: true });
    expect(failedStatus(lost)).toBe("unknown");
  });

  it("names every child an unsure add was sent for, and the children a sure failure holds back", () => {
    const first = (child: Child): string => child.first_name;
    const base = {
      id: 1,
      entryId: "entry-a",
      name: "Ruth",
      children: [IDA, OSKAR],
      outcome: undefined,
      notDone: true,
      lost: false,
      waits: false,
      hidden: false,
      held: [OSKAR],
    } as const;
    const unsure: NameAdd = { ...base, status: "unknown", sent: SENT };
    const failed: NameAdd = { ...base, status: "notSent", sent: undefined };
    expect(nameAddText(unsure, first, CTX)).toBe(
      "Det kan ikke ses, om Ruth blev tilføjet for Ida og Oskar. Ingen tider er sendt.",
    );
    expect(nameAddText(failed, first, CTX)).toBe(
      "Ruth blev ikke tilføjet for Oskar. Ingen tider er sendt.",
    );
  });
});
