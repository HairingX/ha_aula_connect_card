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

// Friday 30 October as Aula Connect tells it of a day off, Ida's plan of it kept; the hours say it
// is closed where `hours` is.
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

// Friday 30 October of every child as Aula Connect tells it: closed, by a closed day named where
// `name` is, or a vacation.
function offFriday(kind: "closed" | "vacation", name: string | null = "Lukkedag") {
  const institution =
    kind === "closed"
      ? {
          open: false,
          hours: null,
          closure:
            name === null ? null : { reason: "closed_day", name, start: FRIDAY, end: "2026-10-31" },
        }
      : undefined;
  return (_child: unknown, date: string) =>
    date === FRIDAY ? { kind, ...(institution ? { institution } : {}) } : undefined;
}

describe("a day the institution is closed or the child is on vacation, on the overview", () => {
  it("is passed over as the next school day", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      day: offFriday("closed"),
      commands: friday("closed"),
    });
    expect(title(card)).toBe("Mandag 2. november");
  });

  it("is the next school day where Aula Connect tells it is one, though the hours close it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      commands: commands({ "aula_connect/opening_hours/get": () => CLOSED_FRIDAY }),
      day: (_child, date) => (date === FRIDAY ? { kind: "school" } : undefined),
    });
    expect(title(card)).toBe("I morgen fredag 30. oktober");
  });

  it("is passed over as the next school day on a vacation", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      day: offFriday("vacation"),
      commands: friday("vacation"),
    });
    expect(title(card)).toBe("Mandag 2. november");
  });

  it("shows no planned times or collector when browsed to, only that it is closed", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      day: offFriday("closed"),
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
      "Lukket: Lukkedag",
    );
  });

  it("says in the child's window that the day is closed, with no times planned", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      day: offFriday("closed"),
      commands: friday("closed"),
    });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="child|1001"]');
    expect(texts(card, "dialog .child-times")).toEqual(["Lukket"]);
    expect(windowText(card)).toContain("Kan ikke planlægges.");
    expect(windowText(card)).not.toContain("08.15");
  });

  it("says in the child's window that a day closed with its plan open is closed, offering its times to edit", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      day: offFriday("closed"),
      commands: commands({ "aula_connect/opening_hours/get": () => CLOSED_FRIDAY }),
    });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("I morgen fredag 30. oktober");
    expect(texts(card, ".ov-plan")).toEqual([]);
    await tap(card, '[data-detail="child|1001"]');
    expect(texts(card, "dialog .child-times")).toEqual(["Lukket"]);
    expect(card.shadowRoot?.querySelector('dialog [data-detail^="child-plan|"]')).not.toBeNull();
  });

  it("shows a child off today its next date attended, while the other child's today goes on", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      day: (child, date) =>
        date === "2026-10-29" && child.child_id === 1001 ? { kind: "closed" } : undefined,
    });
    expect(title(card)).toBeUndefined();
    const text = card.shadowRoot?.querySelector("ha-card")?.textContent.replace(/\s+/g, " ") ?? "";
    const ida = text.indexOf("Fredag 30. oktober");
    const oskar = text.indexOf("Torsdag 29. oktober");
    expect(ida).toBeGreaterThan(-1);
    expect(oskar).toBeGreaterThan(ida);
    expect(texts(card, ".ov-big").map(plain)).toContain("Kommer 07.45");
  });

  it("says it is closed as Coming and going does where the hours tell nothing of it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      day: offFriday("closed", null),
      commands: friday("closed", false),
    });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-previous"]');
    expect(plain(find(card, '[data-detail="small|1001"]').getAttribute("title"))).toBe("Lukket");
  });

  it("shows no planned times on a vacation, only that it is one", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", {
      today: todayOf,
      day: offFriday("vacation"),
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
