import { describe, expect, it, vi } from "vitest";

import { nestedState } from "../../src/ui/nested.ts";
import { covers, problemText } from "../../src/ui/sheet.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";

const CTX = contextOf(scenarioNamed("thu-1000"));
const DAY = "2026-10-29";

function plain(text: string): string {
  return text.replace(/\u2060/g, "").replace(/\u00a0/g, " ");
}

describe("a series", () => {
  it("covers the days it repeats on from its first, until its end", () => {
    expect(covers("never", null, DAY, DAY)).toBe(true);
    expect(covers("never", null, DAY, "2026-11-05")).toBe(false);
    expect(covers("weekly", "2026-11-05", DAY, "2026-11-12")).toBe(false);
    expect(covers("weekly", "2026-11-05", DAY, "2026-11-05")).toBe(true);
    expect(covers("weekly", null, DAY, "2026-11-06")).toBe(false);
    expect(covers("weekly", null, DAY, "2026-10-22")).toBe(false);
    expect(covers("every_2_weeks", null, DAY, "2026-11-05")).toBe(false);
    expect(covers("every_2_weeks", null, DAY, "2026-11-12")).toBe(true);
  });
});

describe("a problem of the sheet", () => {
  it("is said with its times, days and way home as the user reads them", () => {
    expect(
      plain(
        problemText(
          {
            field: "exit",
            key: "kgOutsideHours",
            values: { name: "Ida", open: "06:30", close: "17:00" },
          },
          DAY,
          CTX,
        ),
      ),
    ).toBe("Idas institution har åbent 06.30–17.00 torsdag 29. okt.");
    expect(
      problemText(
        { field: "entry", key: "kgEntryOrder", values: { name: "Ida", exit: "send_home" } },
        DAY,
        CTX,
      ),
    ).toBe("Kommer kl. skal være før Sendes hjem kl.");
    expect(
      plain(problemText({ field: "repeatTo", key: "kgEndBefore", values: { day: DAY } }, DAY, CTX)),
    ).toBe("Slutdatoen kan ikke være før torsdag 29. okt.");
    expect(
      plain(
        problemText(
          { field: "repeatTo", key: "kgEndFar", values: { day: "2027-10-29" } },
          DAY,
          CTX,
        ),
      ),
    ).toBe("Slutdatoen kan højst være fredag 29. okt., et år frem.");
    expect(
      problemText({ field: "exit", key: "kgTimeFormat", values: { open: "06:30" } }, DAY, CTX),
    ).toBe("Skriv tiden som 14.30.");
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
      renew: vi.fn(),
      readdress: vi.fn(),
      stepBack: vi.fn(),
      requestUpdate: vi.fn(),
      face: vi.fn(() => ({ name: "Ida", picture: undefined, initial: "I" })),
      navigate: vi.fn(),
      callWS: vi.fn(),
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
    nested.readdress({ kind: "sygemeld" } as never);
    nested.stepBack({ kind: "sygemeld" } as never);
    nested.requestUpdate();
    nested.face({ child_id: 1 } as never);
    nested.navigate("fravaer");
    expect(nested.callWS).toBe(state.callWS);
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
    expect(state.navigate).toHaveBeenCalledWith("fravaer");
  });
});
