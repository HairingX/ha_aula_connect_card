import { describe, expect, it, vi } from "vitest";

import {
  actionErrorText,
  ChangeFailed,
  clearNotifications,
  reportSick,
  sendChange,
} from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { present, wsError } from "../fake-hass.ts";

const t = translator("da");
const IDA = present(CHILDREN[0]);

describe("a change sent to Aula", () => {
  it("answers whether Aula answered with an error, though the change was done", async () => {
    const callWS = vi.fn(() => Promise.resolve({ after_error: true }));
    await expect(reportSick(callWS, IDA)).resolves.toEqual({ afterError: true });
    await expect(reportSick(() => Promise.resolve(null), IDA)).resolves.toEqual({
      afterError: false,
    });
    await expect(
      sendChange(() => Promise.resolve({ marked: 2, after_error: "yes" }), { type: "x" }),
    ).resolves.toEqual({ answer: { marked: 2, after_error: "yes" }, afterError: false });
  });

  it("fails with its code and message, and the change as it was sent", async () => {
    const failing = (): Promise<never> =>
      Promise.reject(wsError("outcome_unknown", "Not read back"));
    const error: unknown = await reportSick(failing, IDA).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChangeFailed);
    const failed = error as ChangeFailed;
    expect([failed.code, failed.message]).toEqual(["outcome_unknown", "Not read back"]);
    expect(failed.sent).toEqual({
      type: "aula_connect/sick/report",
      entry_id: IDA.entry_id,
      child_id: IDA.child_id,
    });
    const found = failed.withCode("not_done");
    expect([found.code, found.message, found.sent]).toEqual([
      "not_done",
      "Not read back",
      failed.sent,
    ]);
    const plain = new ChangeFailed("Lost", { type: "x" });
    expect([plain.code, plain.message]).toEqual([undefined, "Lost"]);
  });

  it("says that it was not done, and that it cannot be seen whether it was", () => {
    expect(actionErrorText(wsError("not_done", "x"), t)).toBe(
      "Aula svarede med en fejl, og det blev ikke gjort.",
    );
    expect(actionErrorText(wsError("outcome_unknown", "x"), t)).toBe(
      "Aula svarer ikke lige nu, så vi kan ikke se, om det gik igennem.",
    );
    const notWritten = {
      code: "not_sent",
      message: "x",
      translation_key: "not_written",
    };
    expect(actionErrorText(notWritten, t)).toBe(
      "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen.",
    );
    expect(actionErrorText(new ChangeFailed(notWritten, { type: "x" }), t)).toBe(
      "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen.",
    );
    expect(actionErrorText(wsError("unsettled", "x"), t)).toBe(
      "Den samme ændring er sendt før, og det kan endnu ikke ses, om den gik igennem.",
    );
    expect(actionErrorText(wsError("home_assistant_error", "Aula could not be reached"), t)).toBe(
      "Det kunne ikke gøres i Aula lige nu. Prøv igen senere.",
    );
  });
});

describe("a clear of notifications", () => {
  it("asks a clear of every part without a kind", async () => {
    const callWS = (): Promise<never> => Promise.reject(wsError("outcome_unknown", "x"));
    const error: unknown = await clearNotifications(callWS, "entry-a").catch(
      (caught: unknown) => caught,
    );
    expect((error as ChangeFailed).sent).toEqual({
      type: "aula_connect/notifications/clear",
      entry_id: "entry-a",
    });
  });
});
