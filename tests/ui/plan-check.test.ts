import { describe, expect, it, vi } from "vitest";

import type { CallWS, Child, Plan } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { ChangeFailed, NotConnected } from "../../src/core/api.ts";
import {
  checkDelete,
  checkRecord,
  failedStatus,
  failureOf,
  lockOf,
  pickupWords,
} from "../../src/ui/plan-check.ts";
import { nameChange } from "../../src/ui/ledger.ts";
import { PlanRecords, SAY_MS, type PlanRecord } from "../../src/ui/records.ts";
import { present, wsError } from "../fake-hass.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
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
    status: "pickupUnknown",
    sent: SENT,
    pickup: "Ruth",
    pickupFor: "Ida og Oskar",
    progress: undefined,
    hidden: false,
    checked: undefined,
    lost: false,
    lock: undefined,
    ...changes,
  };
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
      ["not_done", "pickupNotSent"],
      ["maybe", "pickupUnknown"],
      ["done", "notSent"],
    ] as const) {
      const records = new PlanRecords();
      records.set(record({}));
      records.set(record({ child: OSKAR, entry: OSKAR }));
      const first = present(records.get(IDA, CTX.today));
      await checkRecord(records, first, answering(result), CTX, face);
      expect(records.all(CTX.today).map((each) => each.status)).toEqual([status, status]);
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
      records.set(record({}));
      records.ledger.settle(records.ledger.begin([nameChange("entry-a", 1001, "Ruth")]), SENT);
      await checkRecord(
        records,
        present(records.get(IDA, CTX.today)),
        answering(result),
        CTX,
        face,
      );
      expect(await spoken(records)).toContain(said);
      expect(records.ledger.blocking(nameChange("entry-a", 1001, "ruth")) !== undefined).toBe(held);
    }
  });

  it("settles only the days of the same name who collects", async () => {
    const records = new PlanRecords();
    records.set(record({}));
    const other = { ...SENT, child_ids: [1002], name: "Bent" };
    records.set(record({ child: OSKAR, entry: OSKAR, sent: other, pickup: "Bent" }));
    await checkRecord(records, present(records.get(IDA, CTX.today)), answering("done"), CTX, face);
    expect(records.all(CTX.today).map((each) => each.status)).toEqual(["notSent", "pickupUnknown"]);
  });

  it("remembers a name found added for the children it was sent for, and no name not told", async () => {
    const records = new PlanRecords();
    records.set(record({}));
    await checkRecord(records, present(records.get(IDA, CTX.today)), answering("done"), CTX, face);
    expect(records.hasName("entry-a", 1001, " ruth ")).toBe(true);
    expect(records.hasName("entry-a", 1002, "Ruth")).toBe(false);
    records.forgetName("entry-a", 1001, "Ruth");
    expect(records.hasName("entry-a", 1001, "Ruth")).toBe(false);
    const other = new PlanRecords();
    other.set(record({ sent: { ...SENT, child_ids: "1001" } }));
    await checkRecord(other, present(other.get(IDA, CTX.today)), answering("done"), CTX, face);
    expect(other.hasName("entry-a", 1001, "Ruth")).toBe(false);
    const nameless = new PlanRecords();
    nameless.set(record({ sent: { type: "aula_connect/pickup/add", child_ids: [1001] } }));
    await checkRecord(
      nameless,
      present(nameless.get(IDA, CTX.today)),
      answering("done"),
      CTX,
      face,
    );
    expect(nameless.hasName("entry-a", 1001, "Ruth")).toBe(false);
  });

  it("says a name not told where the record has none, and reads nothing without a change sent", async () => {
    const records = new PlanRecords();
    records.set(record({ pickup: undefined }));
    await checkRecord(
      records,
      present(records.get(IDA, CTX.today)),
      answering("not_done"),
      CTX,
      face,
    );
    expect(await spoken(records)).not.toContain("Ruth");
    const callWS = answering("done");
    expect(
      await checkRecord(records, record({ sent: undefined }), callWS, CTX, face),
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
      ["weekly", 7, ["2026-11-05", "2026-11-06"]],
    ] as const) {
      const records = new PlanRecords();
      const save = { type: "aula_connect/plan/save", repeat, repeat_to: to };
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
    const lost = failureOf(
      new ChangeFailed(Object.assign(new Error("Connection lost"), { error: { code: 3 } }), SENT),
    );
    expect(lost).toMatchObject({ unsure: SENT, lost: true });
    expect(failedStatus(lost)).toBe("unknown");
  });

  it("names its name who collects, and for whom, the child where not told", () => {
    expect(pickupWords(record({}), "Ida")).toEqual({ who: "Ruth", names: "Ida og Oskar" });
    expect(pickupWords(record({ pickup: undefined, pickupFor: undefined }), "Ida")).toEqual({
      who: "",
      names: "Ida",
    });
  });
});
