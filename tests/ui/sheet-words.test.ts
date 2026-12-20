import { describe, expect, it, vi } from "vitest";

import { Waiting } from "../../src/ui/waiting.ts";
import { nestedState } from "../../src/ui/nested.ts";
import { problemText } from "../../src/ui/sheet.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";

const CTX = contextOf(scenarioNamed("thu-1000"));

describe("a problem of the sheet", () => {
  it("is said as Aula Connect's refusal words it, else in the sheet's own words", () => {
    expect(
      problemText(
        { field: "exit", key: "kgRefusedFor", values: {}, text: "Intet blev sendt." },
        CTX,
      ),
    ).toBe("Intet blev sendt.");
    expect(problemText({ field: "repeatTo", key: "kgDateFormat", values: {} }, CTX)).toBe(
      "Skriv datoen som 18.12 eller 18.12.2026.",
    );
    expect(problemText({ field: "exit", key: "kgTimeFormat", values: {} }, CTX)).toBe(
      "Skriv tiden som 14.30.",
    );
  });
});

describe("a window over another", () => {
  it("opens its windows over it, leaves the address alone, and asks the card the rest", () => {
    const state = {
      isOpen: vi.fn(() => true),
      toggled: vi.fn(() => () => undefined),
      toggle: vi.fn(),
      cut: vi.fn(() => false),
      showDetail: vi.fn(),
      openModal: vi.fn(),
      stack: vi.fn(),
      renew: vi.fn(),
      readdress: vi.fn(),
      stepBack: vi.fn(),
      requestUpdate: vi.fn(),
      face: vi.fn(() => ({ name: "Ida", picture: undefined, initial: "I" })),
      navigate: vi.fn(),
      callWS: vi.fn(),
      online: vi.fn(() => false),
      waiting: new Waiting(),
      naming: vi.fn(() => ({ children: [], name: () => "" })),
      keep: vi.fn(),
      say: vi.fn(),
    };
    const windows = { open: vi.fn(), renew: vi.fn() };
    const nested = nestedState(state, windows);
    const render = (): never => {
      throw new Error("not rendered");
    };
    const closed = (): void => undefined;
    expect(nested.isOpen("a", false)).toBe(true);
    nested.toggled("a", false);
    nested.toggle("a", false);
    expect(nested.cut("a")).toBe(false);
    nested.showDetail({ kind: "event" } as never, "key");
    nested.openModal("k", render, undefined, undefined, closed);
    nested.renew("k", render);
    const opened = vi.fn();
    nested.stack(opened);
    expect(opened).toHaveBeenCalledOnce();
    expect(state.stack).not.toHaveBeenCalled();
    nested.readdress({ kind: "sick" } as never);
    nested.stepBack({ kind: "sick" } as never);
    nested.requestUpdate();
    nested.face({ child_id: 1 } as never);
    nested.navigate("presence");
    expect(nested.callWS).toBe(state.callWS);
    expect(nested.online()).toBe(false);
    expect(nested.waiting).toBe(state.waiting);
    expect(nested.naming()).toEqual({ children: [], name: expect.any(Function) as unknown });
    nested.keep();
    nested.say("Ændringen gik igennem.");
    expect(state.keep).toHaveBeenCalled();
    expect(state.say).toHaveBeenCalledWith("Ændringen gik igennem.");
    expect(state.toggled).toHaveBeenCalledWith("a", false);
    expect(state.toggle).toHaveBeenCalledWith("a", false);
    expect(windows.open).toHaveBeenCalledWith("k", render, closed);
    expect(windows.renew).toHaveBeenCalledWith("k", render);
    expect(state.showDetail).not.toHaveBeenCalled();
    expect(state.openModal).not.toHaveBeenCalled();
    expect(state.readdress).not.toHaveBeenCalled();
    expect(state.stepBack).not.toHaveBeenCalled();
    expect(state.requestUpdate).toHaveBeenCalled();
    expect(state.face).toHaveBeenCalled();
    expect(state.navigate).toHaveBeenCalledWith("presence");
  });
});
