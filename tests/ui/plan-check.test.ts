import { describe, expect, it } from "vitest";

import { ChangeFailed, NotConnected } from "../../src/core/api.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { failedStatus, failureOf, lockOf, notSentText, reasonOf } from "../../src/ui/plan-check.ts";
import type { PlanRecord } from "../../src/ui/records.ts";
import { lostCommand, present, wsError } from "../fake-hass.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";

const CTX = contextOf(scenarioNamed("thu-1000"));
const IDA = present(CHILDREN[0]);
const SENT = { type: "aula_connect/plan/save", entry_id: "entry-a", child_id: 1001 };

function record(changes: Partial<PlanRecord>): PlanRecord {
  return {
    child: IDA,
    entry: IDA,
    day: CTX.today,
    values: valuesOf(null),
    scope: undefined,
    status: "notSent",
    progress: undefined,
    hidden: false,
    lost: false,
    lock: undefined,
    ...changes,
  };
}

const failed = (code: string, message = "No", key?: string): ChangeFailed =>
  new ChangeFailed(wsError(code, message, key), SENT);

describe("a change of Komme/gå's times that failed", () => {
  it("may have gone through where Aula did not answer, and says where the day stands else", () => {
    expect(failureOf(failed("outcome_unknown"))).toEqual({
      code: "outcome_unknown",
      key: undefined,
      unsure: true,
      lost: false,
      notWritten: false,
    });
    expect(failureOf(failed("not_allowed"))).toMatchObject({ code: "not_allowed", unsure: false });
    expect(failureOf(wsError("home_assistant_error", "Down"))).toEqual({
      code: "home_assistant_error",
      key: undefined,
      unsure: false,
      lost: false,
      notWritten: false,
    });
    expect(failureOf("Down")).toEqual({
      code: undefined,
      key: undefined,
      unsure: false,
      lost: false,
      notWritten: false,
    });
    expect(failedStatus(failureOf(failed("home_assistant_error")))).toBe("notSent");
    expect(failedStatus(failureOf(failed("not_done")))).toBe("notSent");
    expect(failedStatus(failureOf(failed("unsettled")))).toBe("notSent");
    expect(
      failedStatus(
        failureOf(failed("service_validation_error", "Outside the hours", "plan_outside_hours")),
      ),
    ).toBe("outside");
    expect(failedStatus(failureOf(failed("not_sent", "No", "not_sent")))).toBe("notSent");
    expect(failedStatus(failureOf(failed("service_validation_error")))).toBe("refused");
    expect(failedStatus(failureOf(failed("not_allowed")))).toBe("refused");
    const closed = failureOf(failed("service_validation_error", "Closed", "plan_day_closed"));
    expect(failedStatus(closed)).toBe("locked");
    expect(lockOf(closed)).toBe("closed");
    expect(lockOf(failureOf(failed("not_allowed", "No", "plan_day_closed")))).toBeUndefined();
    expect(lockOf(failureOf(failed("service_validation_error", "No", "plan_day_other")))).toBe(
      undefined,
    );
  });

  it("was not sent where the connection was down, and may have gone where it was lost on its way", () => {
    const offline = failureOf(new ChangeFailed(new NotConnected(), SENT));
    expect(offline).toMatchObject({ unsure: false, lost: true });
    expect(failedStatus(offline)).toBe("notSent");
    expect(failureOf(new ChangeFailed(lostCommand(), SENT))).toMatchObject({
      unsure: true,
      lost: true,
    });
  });

  it("says why it was not done: found not done, held by another change, or not noted", () => {
    const notWritten = { ...failureOf(failed("home_assistant_error")), notWritten: true };
    expect(reasonOf(failureOf(failed("not_done")))).toBe("notDone");
    expect(reasonOf(failureOf(failed("unsettled")))).toBe("waits");
    expect(reasonOf(failureOf(failed("not_allowed")))).toBeUndefined();
    expect(reasonOf(notWritten)).toBe("notWritten");
    expect(failedStatus({ ...notWritten, code: undefined })).toBe("notSent");
  });

  it("is said by its reason, else as the connection down or Aula not reached", () => {
    const said = (changes: Partial<PlanRecord>): string => notSentText(record(changes), "Ida", CTX);
    expect(said({ reason: "waits" })).toBe(CTX.t("kgWaitsFor", { name: "Ida", owner: "Idas" }));
    expect(said({ reason: "notDone" })).toBe(CTX.t("kgCheckedNotDone", { name: "Idas" }));
    expect(said({ reason: "notWritten" })).toBe(CTX.t("changeNotWritten"));
    expect(said({ lost: true })).toBe(CTX.t("kgNotSentOffline", { name: "Ida", owner: "Idas" }));
    expect(said({})).toBe(CTX.t("kgNotSentFor", { name: "Ida", owner: "Idas" }));
    expect(said({ reason: "stopped" })).toBe(
      CTX.t("kgTimesNotSent", { name: "Ida", owner: "Idas" }),
    );
    expect(said({ reason: "stopped", lost: true })).toBe(
      CTX.t("kgNotSentOffline", { name: "Ida", owner: "Idas" }),
    );
    expect(said({ reason: "moved", day: "2026-11-05" }).replace(/\s/gu, " ")).toBe(
      "Ikke gemt for Ida: Idas tider for torsdag 5. nov. er ikke sendt.",
    );
  });
});
