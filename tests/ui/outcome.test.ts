import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit/html.js";

import { ChangeFailed } from "../../src/core/api.ts";
import type { CallWS } from "../../src/core/types.ts";
import type { CardState } from "../../src/ui/card.ts";
import {
  attempt,
  closeText,
  follow,
  listedNote,
  stepFailure,
  type Step,
} from "../../src/ui/outcome.ts";
import { Waiting } from "../../src/ui/waiting.ts";
import { listed, type ListedFields } from "../fixtures/listed.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { lostCommand } from "../fake-hass.ts";

const CTX = contextOf(scenarioNamed("thu-1000"));

/** A card's state with `answer` as what `aula_connect/request` and other commands answer. */
function stateOf(answer: (message: Record<string, unknown>) => Promise<unknown>) {
  const callWS = vi.fn(answer);
  const waiting = new Waiting();
  const state = {
    callWS: callWS as unknown as CallWS,
    waiting,
    online: () => true,
    keep: vi.fn(),
    requestUpdate: vi.fn(),
    say: vi.fn(),
    naming: () => ({
      children: CHILDREN,
      name: (child: { first_name: string }) => child.first_name,
    }),
  } as unknown as CardState;
  return { state, callWS, waiting };
}

function step(fields: Partial<Step> = {}): Step {
  return { busy: false, error: undefined, done: false, ...fields };
}

function shown(template: unknown): string {
  const host = document.createElement("div");
  render(template, host);
  return host.textContent.replace(/\s+/g, " ").trim();
}

function list(waiting: Waiting, ...changes: ListedFields[]): void {
  waiting.take(changes.map(listed));
}

const SICK = { id: "u1", command: "sick/report", children: [1001] } as const;

/** Sends a change whose answer is lost, so that what became of its tap is asked. */
async function lost(state: CardState): Promise<Step> {
  const made = step();
  await attempt(
    state,
    made,
    () => Promise.reject(new ChangeFailed(lostCommand(), { type: "aula_connect/sick/report" })),
    () => undefined,
  );
  return made;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a tap whose answer was lost, asked of Aula Connect", () => {
  it("takes a refusal Aula Connect kept as the change's failure", async () => {
    const { state } = stateOf(() =>
      Promise.resolve({ status: "failed", error: { code: "not_done", message: "x" } }),
    );
    const made = await lost(state);
    follow(state, made);
    await vi.advanceTimersByTimeAsync(0);
    expect(made.lost).toBe(false);
    expect(made.error).toBeInstanceOf(ChangeFailed);
    expect((made.error as ChangeFailed).code).toBe("not_done");
  });

  it("takes its own listed change found done or not done, and offers it again where another one settled", async () => {
    for (const [same, change, done, code] of [
      [true, "done", true, undefined],
      [true, "not_done", false, "not_done"],
      [false, "done", false, undefined],
      [false, null, false, undefined],
    ] as const) {
      const { state } = stateOf(() =>
        Promise.resolve({ status: "unsettled", unsettled_id: "u1", same, change }),
      );
      const made = await lost(state);
      const found = vi.fn();
      made.found = found;
      follow(state, made);
      await vi.advanceTimersByTimeAsync(0);
      expect(found.mock.calls.length > 0).toBe(done);
      expect(made.held).toBeUndefined();
      expect(made.error instanceof ChangeFailed ? made.error.code : made.error).toBe(code);
    }
  });

  it("asks again only once the list has changed since an answer that did not settle it", async () => {
    const { state, callWS, waiting } = stateOf(() =>
      Promise.resolve({ status: "unsettled", unsettled_id: "u1", same: true, change: "unknown" }),
    );
    const made = await lost(state);
    list(waiting, SICK);
    follow(state, made);
    await vi.advanceTimersByTimeAsync(0);
    expect(made.held).toEqual({ id: "u1", same: true });
    waiting.take([]);
    follow(state, made);
    await vi.advanceTimersByTimeAsync(0);
    expect(callWS).toHaveBeenCalledTimes(2);
    follow(state, made);
    await vi.advanceTimersByTimeAsync(0);
    expect(callWS).toHaveBeenCalledTimes(2);
  });

  it("leaves an answer untaken that comes once the tap was settled otherwise", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { state } = stateOf(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const made = await lost(state);
    follow(state, made);
    made.lost = false;
    answer({ status: "not_sent" });
    await vi.advanceTimersByTimeAsync(0);
    expect(made.error).toBeInstanceOf(ChangeFailed);
    expect((made.error as ChangeFailed).lost).toBe(true);
  });

  it("does not ask again until the list changes where the question failed", async () => {
    const { state, callWS, waiting } = stateOf(() => Promise.reject(new Error("gone")));
    const made = await lost(state);
    follow(state, made);
    await vi.advanceTimersByTimeAsync(0);
    follow(state, made);
    await vi.advanceTimersByTimeAsync(0);
    expect(callWS).toHaveBeenCalledTimes(1);
    list(waiting, SICK);
    follow(state, made);
    await vi.advanceTimersByTimeAsync(0);
    expect(callWS).toHaveBeenCalledTimes(2);
  });
});

describe("a step held by another change it clashes with", () => {
  it("of no child it names, waits for that change as a whole", () => {
    const { state, waiting } = stateOf(() => Promise.resolve({}));
    list(waiting, { ...SICK, found: { "1001": "done" } });
    const made = step({ error: new Error("x"), held: { id: "u1", same: false } });
    follow(state, made);
    expect(made.held).toEqual({ id: "u1", same: false });
    list(waiting, { ...SICK, status: "done" });
    follow(state, made);
    expect(made.held).toBeUndefined();
  });
});

describe("a step held by its own listed change", () => {
  it("is offered again where it is found not done, whatever it failed with", () => {
    const { state, waiting } = stateOf(() => Promise.resolve({}));
    list(waiting, { ...SICK, status: "not_done" });
    const made = step({ error: new Error("x"), held: { id: "u1", same: true } });
    follow(state, made);
    expect((made.error as ChangeFailed).code).toBe("not_done");
    expect(made.own).toEqual(["u1"]);
  });

  it("says another listed change that holds it in that change's words", () => {
    const { state, waiting } = stateOf(() => Promise.resolve({}));
    list(waiting, { ...SICK, about: { from: "2026-10-29", to: "2026-10-29" } });
    const made = step({
      error: new ChangeFailed(
        { code: "unsettled", message: "", translation_placeholders: { unsettled_id: "u1" } },
        { type: "aula_connect/sick/report" },
      ),
      held: { id: "u1", same: false },
    });
    expect(shown(stepFailure(state, made, CTX))).toContain("Tjek igen");
  });
});

describe("a listed change shown in a window", () => {
  const about = { from: "2026-10-29", to: "2026-10-29" };

  it("says one on its way, one found not done, and what was found of each child", () => {
    const { state } = stateOf(() => Promise.resolve({}));
    expect(shown(listedNote(state, listed({ ...SICK, about, status: "sending" }), CTX))).toContain(
      "Ida",
    );
    expect(shown(listedNote(state, listed({ ...SICK, about, status: "not_done" }), CTX))).toContain(
      "Ændringen gik ikke igennem",
    );
    expect(
      shown(listedNote(state, listed({ ...SICK, about, found: { "1001": "done" } }), CTX)),
    ).toContain("Ida");
  });
});

describe("a step refused as the same change is not settled", () => {
  it("is said to be held, not failed, once the change is listed no more", () => {
    const { state } = stateOf(() => Promise.resolve({}));
    const made = step({
      error: new ChangeFailed(
        { code: "unsettled", message: "", translation_placeholders: { unsettled_id: "u1" } },
        { type: "aula_connect/sick/report" },
      ),
      held: { id: "u1", same: true },
    });
    const host = document.createElement("div");
    render(stepFailure(state, made, CTX), host);
    expect(host.querySelector(".alert")?.className).toContain("info");
  });
});

describe("a step held by its own listed change read back in part", () => {
  it("says what was found of each child, with Tjek igen", () => {
    const { state, waiting } = stateOf(() => Promise.resolve({}));
    list(waiting, { ...SICK, found: { "1001": "done" } });
    const made = step({
      error: new ChangeFailed(
        { code: "outcome_unknown", message: "", translation_placeholders: { unsettled_id: "u1" } },
        { type: "aula_connect/sick/report" },
      ),
      held: { id: "u1", same: true },
    });
    const said = shown(stepFailure(state, made, CTX));
    expect(said).toContain("Fundet gennemført for Ida.");
    expect(said).toContain("Tjek igen");
  });
});

describe("a change that failed with an error not Aula Connect's", () => {
  it("is held by no listed change and not followed as lost", async () => {
    const { state } = stateOf(() => Promise.resolve(null));
    const made = step();
    const done = await attempt(
      state,
      made,
      () => Promise.reject(new Error("Card not ready")),
      () => undefined,
    );
    expect(done).toBe(false);
    expect(made.held).toBeUndefined();
    expect(made.lost).toBe(false);
  });
});

describe("the button that closes a window acting in Aula", () => {
  const failed = (code: string): ChangeFailed =>
    new ChangeFailed({ code, message: "" }, { type: "aula_connect/sick/report" });

  it("says Annullér while nothing of the window went to Aula, or what was sent was refused or not done", () => {
    expect(closeText(CTX.t, [step(), step()])).toBe("Annullér");
    expect(closeText(CTX.t, [step({ error: failed("home_assistant_error") })])).toBe("Annullér");
    expect(closeText(CTX.t, [step({ error: failed("not_done") })])).toBe("Annullér");
    expect(
      closeText(CTX.t, [
        step({ error: failed("unsettled"), held: { id: "u-other", same: false } }),
      ]),
    ).toBe("Annullér");
  });

  it("says Luk once anything is on its way, done, partly done, or cannot be seen to have gone", () => {
    expect(closeText(CTX.t, [step(), step({ busy: true })])).toBe("Luk");
    expect(closeText(CTX.t, [step({ done: true })])).toBe("Luk");
    expect(closeText(CTX.t, [step()], true)).toBe("Luk");
    expect(closeText(CTX.t, [step({ error: failed("outcome_unknown") })])).toBe("Luk");
    expect(
      closeText(CTX.t, [
        step({ error: new ChangeFailed(lostCommand(), { type: "aula_connect/sick/report" }) }),
      ]),
    ).toBe("Luk");
    expect(
      closeText(CTX.t, [step({ error: failed("unsettled"), held: { id: "u-own", same: true } })]),
    ).toBe("Luk");
  });

  it("is in English where Home Assistant is", () => {
    const english = contextOf(scenarioNamed("thu-1000"), "en");
    expect(closeText(english.t, [step()])).toBe("Cancel");
    expect(closeText(english.t, [step({ done: true })])).toBe("Close");
  });
});
