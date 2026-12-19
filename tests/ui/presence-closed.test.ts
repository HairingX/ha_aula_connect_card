import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import { plansOf } from "../fixtures/plans.ts";
import { all } from "../fixtures/mount.ts";
import { tap, texts } from "./family-helpers.ts";
import {
  commands,
  FRIDAY,
  presence,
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

// What a sick report sends and reads, with Friday closed, on `page`.
function sickCommands(page: "absence" | "overview"): Commands {
  return {
    ...friday("closed"),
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

describe("a day every child shown is off, in Times", () => {
  it("is passed over as the next school day on the switch", async () => {
    const { card } = await presence({ commands: friday("closed") });
    expect(all(card, ".kg-segment").map((button) => plain(button.textContent).trim())).toEqual([
      "I dag",
      "Mandag",
    ]);
  });

  it("is passed over as the day that matters once today is over", async () => {
    const { card } = await presence({
      clock: "2026-10-29T17:10:00+01:00",
      commands: friday("vacation"),
    });
    expect(texts(card, ".kg-day")).toEqual(["Mandag 2. november"]);
  });

  it("is not passed over where one child shown is not off", async () => {
    const { card } = await presence({
      clock: "2026-10-29T17:10:00+01:00",
      commands: friday("closed", [1001]),
    });
    expect(texts(card, ".kg-day")).toEqual(["Fredag 30. oktober"]);
  });

  it("is passed over by a sick report's times of the coming days", async () => {
    const { card, hass } = await presence({ tab: "absence", commands: sickCommands("absence") });
    await tap(card, '.absence-actions [data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .window-actions .filled-button", "Meld syg i dag");
    expect(sent(hass, "sick/report")).toHaveLength(1);
    await tap(card, '[data-detail="sick-times|1001"]');
    expect(texts(card, "dialog .kg-head .detail-meta")[0]).toContain("2. november");
  });

  it("is passed over by a sick report's times from the overview", async () => {
    const { card } = await presence({ tag: OVERVIEW, commands: sickCommands("overview") });
    await tap(card, '[data-detail="child|1001"]');
    await tap(card, '[data-detail="child-sick|1001"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .window-actions .filled-button", "Meld syg i dag");
    await tap(card, '[data-detail="sick-times|1001"]');
    expect(texts(card, "dialog .kg-head .detail-meta")[0]).toContain("2. november");
  });
});
