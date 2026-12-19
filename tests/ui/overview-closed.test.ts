import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import { OPENING_HOURS, todayOf } from "../fixtures/family.ts";
import { mount, type Card } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { find, tap, texts, windowText } from "./family-helpers.ts";
import { commands, usePresenceTests, type Commands } from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const FRIDAY = "2026-10-30";

function title(card: Card): string | undefined {
  return texts(card, ".ov-title")[0];
}

// Without the joiners and narrow spaces that keep a time together on a line.
function plain(text: string | null | undefined): string | undefined {
  return text?.replace(/\u2060/g, "").replace(/[\u202f\u2009\u00a0]/g, " ");
}

// The institution's hours with Friday 30 October closed.
const CLOSED_FRIDAY = {
  closed_days: [
    ...OPENING_HOURS.closed_days,
    { name: "Lukkedag", start: FRIDAY, end: "2026-10-31" },
  ],
  days: OPENING_HOURS.days.map((day) =>
    day.date === FRIDAY ? { ...day, closed: true, open: null, close: null } : day,
  ),
};

// Friday 30 October as Aula tells it of a day off: Coming and going cannot plan it, `lock`, though
// Ida's plan of it is kept; the hours say it is closed where `hours` is.
function friday(lock: "closed" | "vacation", hours = lock === "closed"): Commands {
  return commands({
    "aula_connect/plan/subscribe": (message) => {
      const plans = plansOf(message);
      const days = plans.days as Record<string, unknown>[];
      return {
        ...plans,
        days: days.map((day) => (day.date === FRIDAY ? { ...day, locked: lock } : day)),
      };
    },
    "aula_connect/opening_hours/get": () => (hours ? CLOSED_FRIDAY : OPENING_HOURS),
  });
}

describe("a day the institution is closed or the child is on vacation, on the overview", () => {
  it("is passed over as the next school day", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: friday("closed"),
    });
    expect(title(card)).toBe("Mandag 2. november");
  });

  it("is passed over as the next school day by the hours alone", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: commands({ "aula_connect/opening_hours/get": () => CLOSED_FRIDAY }),
    });
    expect(title(card)).toBe("Mandag 2. november");
  });

  it("is passed over as the next school day on a vacation", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: friday("vacation"),
    });
    expect(title(card)).toBe("Mandag 2. november");
  });

  it("shows no planned times or collector when browsed to, only that it is closed", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: friday("closed"),
    });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("I morgen fredag 30. oktober");
    expect(texts(card, ".ov-plan")).toEqual([]);
    expect(texts(card, ".ov-big").map(plain)).not.toContainEqual(
      expect.stringMatching(/Kommer|Hentes|Selv/),
    );
    expect(plain(find(card, '[data-detail="small|1001"]').getAttribute("title"))).toBe(
      "Lukket · Lukkedag",
    );
  });

  it("says in the child's window that the day is closed, with no times planned", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: friday("closed"),
    });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="child|1001"]');
    expect(texts(card, "dialog .child-times")).toEqual(["Lukket"]);
    expect(windowText(card)).toContain("Kan ikke planlægges.");
    expect(windowText(card)).not.toContain("08.15");
  });

  it("says in the child's window that a day the hours alone close is closed, with nothing to edit", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: commands({ "aula_connect/opening_hours/get": () => CLOSED_FRIDAY }),
    });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("I morgen fredag 30. oktober");
    expect(texts(card, ".ov-plan")).toEqual([]);
    await tap(card, '[data-detail="child|1001"]');
    expect(texts(card, "dialog .child-times")).toEqual(["Lukket"]);
    expect(card.shadowRoot?.querySelector('dialog [data-detail^="child-plan|"]')).toBeNull();
  });

  it("shows none of Aula's times or collector on a today the child is off", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          const days = plans.days as Record<string, unknown>[];
          return {
            ...plans,
            days: days.map((day) =>
              day.date === "2026-10-29" && message.child_id === 1001
                ? { ...day, locked: "closed" }
                : day,
            ),
          };
        },
      }),
    });
    expect(title(card)).toBe("I dag torsdag 29. oktober");
    // Ida's tile comes first, Oskar's after it.
    const [ida, oskar] = texts(card, ".ov-big").map(plain);
    expect(ida).not.toMatch(/Kommer|henter|Mor|15.30/);
    expect(oskar).toBe("Kommer 07.45");
    const small = plain(find(card, '[data-detail="small|1001"]').getAttribute("title")) ?? "";
    expect(small).toContain("Lukket");
    expect(small).not.toMatch(/Kommer|henter|Mor|15.30/);
  });

  it("says it is closed as Coming and going does where the hours tell nothing of it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: friday("closed", false),
    });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-previous"]');
    expect(plain(find(card, '[data-detail="small|1001"]').getAttribute("title"))).toBe("Lukket");
  });

  it("shows no planned times on a vacation, only that it is one", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: friday("vacation"),
    });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("I morgen fredag 30. oktober");
    expect(texts(card, ".ov-plan")).toEqual([]);
    expect(plain(find(card, '[data-detail="small|1001"]').getAttribute("title"))).toContain(
      "Ferie/fri",
    );
  });
});
