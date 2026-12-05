import { describe, expect, it, vi } from "vitest";

import type { CallWS } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { ChangeFailed } from "../../src/core/api.ts";
import { checkRecord, failedStatus, failureOf, pickupWords } from "../../src/ui/plan-check.ts";
import { PlanRecords, type PlanRecord } from "../../src/ui/records.ts";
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
    ...changes,
  };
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
      await checkRecord(records, first, answering(result), CTX);
      expect(records.all(CTX.today).map((each) => each.status)).toEqual([status, status]);
      expect(records.region.textContent).toContain("Ruth");
    }
  });

  it("says a name not told where the record has none, and reads nothing without a change sent", async () => {
    const records = new PlanRecords();
    records.set(record({ pickup: undefined }));
    await checkRecord(records, present(records.get(IDA, CTX.today)), answering("not_done"), CTX);
    expect(records.region.textContent).not.toContain("Ruth");
    const callWS = answering("done");
    expect(await checkRecord(records, record({ sent: undefined }), callWS, CTX)).toBeUndefined();
    expect(callWS).not.toHaveBeenCalled();
  });
});

describe("a change that failed", () => {
  it("is read back only where Aula did not answer, and says where the day stands", () => {
    const failed = (code: string): ChangeFailed => new ChangeFailed(wsError(code, "No"), SENT);
    expect(failureOf(failed("unknown"))).toEqual({ code: "unknown", unsure: SENT });
    expect(failureOf(failed("not_allowed"))).toEqual({ code: "not_allowed", unsure: undefined });
    expect(failureOf(wsError("home_assistant_error", "Down"))).toEqual({
      code: "home_assistant_error",
      unsure: undefined,
    });
    expect(failureOf(new Error("Down"))).toEqual({ code: undefined, unsure: undefined });
    expect(failedStatus(failureOf(failed("unknown")))).toBe("unknown");
    expect(failedStatus(failureOf(failed("home_assistant_error")))).toBe("notSent");
    expect(failedStatus(failureOf(failed("invalid_format")))).toBe("outside");
    expect(failedStatus(failureOf(failed("not_allowed")))).toBe("refused");
  });

  it("names its name who collects, and for whom, the child where not told", () => {
    expect(pickupWords(record({}), "Ida")).toEqual({ who: "Ruth", names: "Ida og Oskar" });
    expect(pickupWords(record({ pickup: undefined, pickupFor: undefined }), "Ida")).toEqual({
      who: "",
      names: "Ida",
    });
  });
});
