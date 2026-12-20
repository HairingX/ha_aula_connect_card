import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { OPENING_HOURS } from "../fixtures/family.ts";
import { plansOf } from "../fixtures/plans.ts";
import { all, unmountAll } from "../fixtures/mount.ts";
import { find, settled, tap, texts } from "./family-helpers.ts";
import {
  commands,
  FRIDAY,
  presence,
  row,
  sent,
  usePresenceTests,
  type Commands,
} from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";

// Coming and going with Friday 30 October locked as `lock` for the children `ids`.
function friday(lock: "closed" | "vacation", ids: readonly number[] = [1001, 1002]): Commands {
  return commands({
    "aula_connect/plan/subscribe": (message) => {
      const plans = plansOf(message);
      const days = plans.days as Record<string, unknown>[];
      return {
        ...plans,
        days: days.map((day) =>
          day.date === FRIDAY && ids.includes(Number(message.child_id))
            ? { ...day, locked: lock }
            : day,
        ),
      };
    },
  });
}

// Friday 30 October as Aula Connect tells it of the children `ids`: closed, or a vacation.
function off(kind: "closed" | "vacation", ids: readonly number[] = [1001, 1002]) {
  return (child: { child_id: number }, date: string) =>
    date === FRIDAY && ids.includes(child.child_id) ? { kind } : undefined;
}

// What a sick report sends and reads, with Friday closed as `base` says, on `page`.
function sickCommands(page: "absence" | "overview", base = friday("closed")): Commands {
  return {
    ...base,
    "aula_connect/sick/report": () => ({ route: "aula" }),
    "aula_connect/sick/check": () => ({
      route: "aula",
      child_found: true,
      same_institution: true,
      sick_today: false,
    }),
    "aula_connect/child/thread/list": () => ({ threads: [], remembered: null }),
    ...(page === "absence"
      ? {
          "aula_connect/vacation/list": () => ({ vacations: [] }),
          "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        }
      : {}),
  };
}

function plain(text: string | null | undefined): string {
  return (text ?? "").replace(/\u2060/g, "").replace(/\u00a0/g, " ");
}

// The institution's hours with Friday 30 October closed.
const CLOSED_FRIDAY = {
  ...OPENING_HOURS,
  days: OPENING_HOURS.days.map((day) =>
    day.date === FRIDAY ? { ...day, closed: true, open: null, close: null } : day,
  ),
};

function segments(card: Awaited<ReturnType<typeof presence>>["card"]): string[] {
  return all(card, ".kg-segment").map((button) => plain(button.textContent).trim());
}

describe("whether a day may be planned", () => {
  it("follows its coming and going's lock, whatever kind of day it is", async () => {
    const { card } = await presence({ day: off("vacation", [1001]) });
    await tap(card, ".kg-segment", "I morgen");
    expect(all(card, `button${row(1001, FRIDAY)}`)).toHaveLength(1);
    expect(find(card, row(1001, FRIDAY)).textContent).not.toContain("Kan ikke planlægges");
    unmountAll();
    const { card: locked } = await presence({ commands: friday("vacation", [1001]) });
    await tap(locked, ".kg-segment", "I morgen");
    expect(all(locked, `button${row(1001, FRIDAY)}`)).toEqual([]);
  });

  it("follows the lock alone where Aula Connect says the guardian has no custody", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => ({ ...plansOf(message), custody: false }),
      }),
    });
    await tap(card, ".kg-segment", "I morgen");
    expect(all(card, `button${row(1001, FRIDAY)}`)).toHaveLength(1);
  });
});

describe("a day every child shown is off, in Times", () => {
  it("is passed over as the next school day on the switch", async () => {
    const { card } = await presence({ commands: friday("closed"), day: off("closed") });
    expect(segments(card)).toEqual(["I dag", "Mandag"]);
  });

  it("is passed over as the next school day on the switch though its plan is open", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/opening_hours/get": () => CLOSED_FRIDAY }),
      day: off("closed"),
    });
    expect(segments(card)).toEqual(["I dag", "Mandag"]);
  });

  it("puts a day asked for after it on the switch, not among the days coming", async () => {
    const { card, hass } = await presence({ commands: friday("closed"), day: off("closed") });
    recordsFor(hass.connection).focus = { childId: 1001, day: "2026-11-02" };
    card.setConfig({ type: "custom:aula-connect-presence-card" });
    await settled(card);
    expect(plain(find(card, ".kg-segment[aria-pressed='true']").textContent).trim()).toBe("Mandag");
    expect(find(card, ".kg-coming", undefined, HTMLDetailsElement).open).toBe(false);
  });

  it("is passed over as the day that matters once today is over", async () => {
    const { card } = await presence({
      clock: "2026-10-29T17:10:00+01:00",
      commands: friday("vacation"),
      day: off("vacation"),
    });
    expect(texts(card, ".kg-day")).toEqual(["Mandag 2. november"]);
  });

  it("is not passed over where one child shown is not off", async () => {
    const { card } = await presence({
      clock: "2026-10-29T17:10:00+01:00",
      commands: friday("closed", [1001]),
      day: off("closed", [1001]),
    });
    expect(texts(card, ".kg-day")).toEqual(["Fredag 30. oktober"]);
  });

  it("is passed over by a sick report's times of the coming days", async () => {
    const { card, hass } = await presence({
      tab: "absence",
      commands: sickCommands("absence"),
      day: off("closed"),
    });
    await tap(card, '.absence-actions [data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .window-actions .filled-button", "Meld syg i dag");
    expect(sent(hass, "sick/report")).toHaveLength(1);
    await tap(card, '[data-detail="sick-times|1001"]');
    expect(texts(card, "dialog .kg-head .detail-meta")[0]).toContain("2. november");
  });

  it("is passed over by a sick report's times though its plan is open", async () => {
    const { card } = await presence({
      tab: "absence",
      commands: sickCommands(
        "absence",
        commands({ "aula_connect/opening_hours/get": () => CLOSED_FRIDAY }),
      ),
      day: off("closed"),
    });
    await tap(card, '.absence-actions [data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .window-actions .filled-button", "Meld syg i dag");
    await tap(card, '[data-detail="sick-times|1001"]');
    expect(texts(card, "dialog .kg-head .detail-meta")[0]).toContain("2. november");
  });

  it("is passed over by a sick report's times from the overview", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      commands: sickCommands("overview"),
      day: off("closed"),
    });
    await tap(card, '[data-detail="child|1001"]');
    await tap(card, '[data-detail="child-sick|1001"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .window-actions .filled-button", "Meld syg i dag");
    await tap(card, '[data-detail="sick-times|1001"]');
    expect(texts(card, "dialog .kg-head .detail-meta")[0]).toContain("2. november");
  });
});
