import { describe, expect, it, vi } from "vitest";

import {
  actionErrorText,
  ChangeFailed,
  checkChange,
  clearNotifications,
  reportSick,
  sendChange,
} from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import type { CallWS } from "../../src/core/types.ts";
import { recheck } from "../../src/ui/outcome.ts";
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
    const failing = (): Promise<never> => Promise.reject(wsError("unknown", "Not read back"));
    const error: unknown = await reportSick(failing, IDA).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChangeFailed);
    const failed = error as ChangeFailed;
    expect([failed.code, failed.message]).toEqual(["unknown", "Not read back"]);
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
    expect(actionErrorText(wsError("unknown", "x"), t)).toBe(
      "Aula svarer ikke lige nu, så vi kan ikke se, om det gik igennem.",
    );
    const notWritten = {
      code: "home_assistant_error",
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

describe("reading a change back", () => {
  it("asks aula_connect/check with the change's own arguments and the change it is", async () => {
    const callWS = vi.fn<CallWS>(() => Promise.resolve({ result: "not_done" }));
    await expect(
      checkChange(callWS, {
        type: "aula_connect/notifications/clear",
        entry_id: "entry-a",
        kind: "calendar",
      }),
    ).resolves.toEqual({ result: "not_done", reads: [] });
    expect(callWS.mock.calls[0]?.[0]).toEqual({
      type: "aula_connect/check",
      change: "notifications/clear",
      entry_id: "entry-a",
      kind: "calendar",
    });
  });

  it("asks aula_connect/check for a change Aula Connect lists by its id, through the entry it lists it through", async () => {
    const callWS = vi.fn<CallWS>(() => Promise.resolve({ result: "done" }));
    await expect(
      checkChange(
        callWS,
        { type: "aula_connect/sick/report", entry_id: "entry-x", child_id: 1001 },
        { id: "u-1", through: ["entry-a"] },
      ),
    ).resolves.toEqual({ result: "done", reads: [{ through: "entry-a", result: "done" }] });
    expect(callWS.mock.calls[0]?.[0]).toEqual({
      type: "aula_connect/check",
      entry_id: "entry-a",
      unsettled_id: "u-1",
    });
  });

  it("takes an answer it does not know, and a check that fails, as not knowing", async () => {
    const change = { type: "aula_connect/sick/report", entry_id: "entry-a" };
    const result = async (answer: () => Promise<unknown>): Promise<string> =>
      (await checkChange(answer, change)).result;
    await expect(result(() => Promise.resolve({ result: "done" }))).resolves.toBe("done");
    await expect(result(() => Promise.resolve({ result: "maybe" }))).resolves.toBe("unknown");
    await expect(result(() => Promise.resolve(null))).resolves.toBe("unknown");
    await expect(result(() => Promise.reject(wsError("not_allowed", "No")))).resolves.toBe(
      "unknown",
    );
  });

  it("reads a listed change back through each login listing it, not done where one found it not", async () => {
    const answers: Record<string, string> = { "entry-a": "done", "entry-m": "not_done" };
    const callWS = vi.fn<CallWS>((message) =>
      Promise.resolve({ result: answers[String(message.entry_id)] ?? "unknown" }),
    );
    const change = { type: "aula_connect/vacation/add", entry_id: "entry-a" };
    const listed = (through: string[]) => checkChange(callWS, change, { id: "u-1", through });
    await expect(listed(["entry-a", "entry-m"])).resolves.toMatchObject({ result: "not_done" });
    await expect(listed(["entry-a", "entry-x"])).resolves.toMatchObject({ result: "unknown" });
    await expect(listed(["entry-a"])).resolves.toMatchObject({ result: "done" });
  });

  it("asks nothing of an error that is no change's, and says it again", async () => {
    const callWS = vi.fn(() => Promise.resolve({ result: "done" }));
    const done = vi.fn();
    const failed = vi.fn();
    const error = wsError("unknown", "x");
    await recheck(callWS, error, done, failed);
    expect(callWS).not.toHaveBeenCalled();
    expect(done).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledWith(error);
  });

  it("says what reading back found: done, not done, or still not known", async () => {
    const error = new ChangeFailed(wsError("unknown", "x"), { type: "aula_connect/post/seen" });
    const found: unknown[] = [];
    for (const result of ["done", "not_done", "unknown"]) {
      await recheck(
        () => Promise.resolve({ result }),
        error,
        () => found.push("done"),
        (again: unknown) => found.push((again as ChangeFailed).code),
      );
    }
    expect(found).toEqual(["done", "not_done", "unknown"]);
  });

  it("asks a clear of every part without a kind", async () => {
    const callWS = (): Promise<never> => Promise.reject(wsError("unknown", "x"));
    const error: unknown = await clearNotifications(callWS, "entry-a").catch(
      (caught: unknown) => caught,
    );
    expect((error as ChangeFailed).sent).toEqual({
      type: "aula_connect/notifications/clear",
      entry_id: "entry-a",
    });
  });
});
