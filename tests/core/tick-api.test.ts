import { describe, expect, it, vi } from "vitest";

import { NotConnected, tickErrorText, tickPacked, tickTask } from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import type { CallWS } from "../../src/core/types.ts";
import { wsError } from "../fake-hass.ts";

const t = translator("en");

async function failure(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (error: unknown) => error,
  );
}

describe("the ticks' commands", () => {
  it("send a task's tick with its id as text, and a thing's by its name", async () => {
    const callWS = vi.fn<CallWS>(() => Promise.resolve({}));
    await tickTask(callWS, "entry-a", 1001, 3, "2026-10-29", true);
    await tickPacked(callWS, "entry-a", 1001, "2026-10-29", "Madpakke", false);
    expect(callWS.mock.calls.map(([message]) => message)).toEqual([
      expect.objectContaining({
        type: "aula_connect/task/tick",
        entry_id: "entry-a",
        child_id: 1001,
        task_id: "3",
        date: "2026-10-29",
        done: true,
      }),
      expect.objectContaining({
        type: "aula_connect/pack/tick",
        entry_id: "entry-a",
        child_id: 1001,
        date: "2026-10-29",
        thing: "Madpakke",
        done: false,
      }),
    ]);
  });

  it("say nothing was sent where the connection went before the tick could be", async () => {
    const down = vi.fn<CallWS>(() => Promise.reject(new NotConnected()));
    const error = await failure(tickTask(down, "entry-a", 1001, 3, "2026-10-29", true));
    expect(tickErrorText(error, t)).toBe(
      "Nothing was sent: the connection to Home Assistant is down.",
    );
  });

  it("say a tick of what is gone cannot be kept, and any other was not", async () => {
    const gone = vi.fn<CallWS>(() => Promise.reject(wsError("not_found", "x")));
    const failing = vi.fn<CallWS>(() => Promise.reject(wsError("home_assistant_error", "x")));
    const [first, second] = await Promise.all([
      failure(tickPacked(gone, "entry-a", 1001, "2026-10-29", "Madpakke", true)),
      failure(tickPacked(failing, "entry-a", 1001, "2026-10-29", "Madpakke", true)),
    ]);
    expect([tickErrorText(first, t), tickErrorText(second, t)]).toEqual([
      t("tickGone"),
      t("tickFailed"),
    ]);
  });
});
