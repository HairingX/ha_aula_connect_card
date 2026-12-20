import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import type { Child } from "../../src/core/types.ts";
import type { TodayTold } from "../fixtures/days.ts";
import { todayOf } from "../fixtures/family.ts";
import { mount, type Card } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { allDay, weekData, without } from "../fixtures/week.ts";
import { find, settled, tap, texts } from "./family-helpers.ts";
import { commands, presence, usePresenceTests } from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const IDA = 1001;
const OSKAR = 1002;
const WEDNESDAY = "2026-10-28";
const MONDAY = "2026-11-02";

// Oskar has Monday off at his school alone, so that his day that matters is Tuesday, Ida's Monday.
function oskarOffMonday(child: Child, start: string): unknown {
  const data = weekData(start);
  if (child.child_id !== OSKAR) return data;
  const off = without(data, MONDAY, MONDAY);
  return {
    ...off,
    events: [...(off.events ?? []), allDay("fri", "Fridag", "holiday", MONDAY, MONDAY)],
  };
}

// Oskar's Monday as Aula Connect tells it of his holiday, the institution open or not.
function oskarHolidayMonday(child: Child, date: string) {
  return child.child_id === OSKAR && date === MONDAY ? { kind: "holiday" } : undefined;
}

function title(card: Card): string | undefined {
  return texts(card, ".ov-title")[0];
}

function step(card: Card, which: "previous" | "next"): HTMLButtonElement {
  return find(card, `[data-detail="day-${which}"]`, undefined, HTMLButtonElement);
}

// Each title from the day shown on, as ‹ or › is tapped until there is no day further.
async function walk(card: Card, which: "previous" | "next"): Promise<(string | undefined)[]> {
  const seen = [title(card)];
  while (!step(card, which).disabled) {
    await tap(card, `[data-detail="day-${which}"]`);
    seen.push(title(card));
  }
  return seen;
}

// Without the joiners and narrow spaces that keep a time together on a line.
function plain(text: string | undefined): string | undefined {
  return text?.replace(/\u2060/g, "").replace(/[\u202f\u2009\u00a0]/g, " ");
}

describe("browsing the overview's days", () => {
  it("goes with › through the days that hold something to the first school day after Sunday", async () => {
    const { card } = await presence({ tag: OVERVIEW });
    expect(await walk(card, "next")).toEqual([
      "I dag torsdag 29. oktober",
      "I morgen fredag 30. oktober",
      "Lørdag 31. oktober",
      "Mandag 2. november",
    ]);
  });

  it("goes no further than Sunday while no school day after it is known", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      week: (_child, start) => without(weekData(start), "2026-11-02", "2026-11-15"),
    });
    expect((await walk(card, "next")).at(-1)).toBe("Lørdag 31. oktober");
  });

  it("goes with ‹ back to Monday this week", async () => {
    const { card } = await presence({ tag: OVERVIEW });
    expect(await walk(card, "previous")).toEqual([
      "I dag torsdag 29. oktober",
      "I går onsdag 28. oktober",
      "Tirsdag 27. oktober",
      "Mandag 26. oktober",
    ]);
    expect(plain(step(card, "previous").getAttribute("aria-label") ?? undefined)).toBe(
      "Ingen tidligere dag at vise",
    );
    expect(plain(step(card, "next").getAttribute("aria-label") ?? undefined)).toBe(
      "Næste dag, tirsdag 27. oktober",
    );
  });

  it("marks the day browsed to and goes back to the day that matters on a tap", async () => {
    const { card } = await presence({ tag: OVERVIEW });
    expect(texts(card, ".ov-back")).toEqual([]);
    await tap(card, '[data-detail="day-next"]');
    expect(find(card, ".ov-title", undefined, HTMLElement).classList.contains("is-browsed")).toBe(
      true,
    );
    expect(texts(card, ".ov-back")).toEqual(["I dag"]);
    await tap(card, '[data-detail="day-back"]');
    expect(title(card)).toBe("I dag torsdag 29. oktober");
    expect(find(card, ".ov-title", undefined, HTMLElement).classList.contains("is-browsed")).toBe(
      false,
    );
    expect(texts(card, ".ov-back")).toEqual([]);
  });

  it("is back at the day that matters when › reaches it", async () => {
    const { card } = await presence({ tag: OVERVIEW });
    await tap(card, '[data-detail="day-previous"]');
    await tap(card, '[data-detail="day-next"]');
    expect(texts(card, ".ov-back")).toEqual([]);
  });

  it("names the day that matters by its weekday on the way back where it is further ahead", async () => {
    const { card } = await mount(OVERVIEW, "sat-1000", { today: todayOf, commands: commands() });
    expect(title(card)).toBe("Mandag 2. november");
    await tap(card, '[data-detail="day-previous"]');
    expect(texts(card, ".ov-back")).toEqual(["Mandag"]);
  });

  it("says when a child came and went on a day gone by, as it was kept", async () => {
    const { card } = await presence({ tag: OVERVIEW });
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("I går onsdag 28. oktober");
    expect(texts(card, ".presence")).toEqual(["Gået 15.20", "Gået 14.35"]);
    expect(texts(card, ".ov-big").map(plain)).toEqual(["I skole 8 t 10 min", "I skole 6 t 45 min"]);
  });

  it("says a child came on a day gone by that it was not seen to leave", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          const days = plans.days as Record<string, unknown>[];
          return {
            ...plans,
            days: days.map((day) =>
              day.date === WEDNESDAY && message.child_id === IDA
                ? { ...day, presence: { check_in: "07:10", check_out: null } }
                : day,
            ),
          };
        },
      }),
    });
    await tap(card, '[data-detail="day-previous"]');
    expect(texts(card, ".presence")).toEqual(["Mødt 07.10", "Gået 14.35"]);
  });

  it("says nothing of a child's presence on a day gone by that nothing was kept of", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          const days = plans.days as Record<string, unknown>[];
          return {
            ...plans,
            days: days.map((day) =>
              day.date === WEDNESDAY && message.child_id === IDA ? { ...day, presence: null } : day,
            ),
          };
        },
      }),
    });
    await tap(card, '[data-detail="day-previous"]');
    expect(texts(card, ".presence")).toEqual(["Gået 14.35"]);
  });

  it("shows nothing of today's presence on a day ahead browsed to", async () => {
    const { card } = await presence({ tag: OVERVIEW });
    expect(texts(card, ".presence")).toEqual(["Mødt 07.05", "Ikke tjekket ind"]);
    await tap(card, '[data-detail="day-next"]');
    expect(texts(card, ".presence")).toEqual([]);
  });

  it("does not say a child sick today is sick on a day gone by", async () => {
    const sick = (child: Child): TodayTold => {
      const day = todayOf(child);
      return child.child_id === IDA ? { ...day, sick: { ...day.sick, sick_today: true } } : day;
    };
    const { card } = await presence({ tag: OVERVIEW, today: sick });
    expect(texts(card, ".ov-sick")).toHaveLength(1);
    await tap(card, '[data-detail="day-previous"]');
    expect(texts(card, ".ov-sick")).toEqual([]);
  });

  it("comes back to the day that matters after ten minutes without a touch", async () => {
    const { card } = await presence({ tag: OVERVIEW });
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("I går onsdag 28. oktober");
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(title(card)).toBe("I dag torsdag 29. oktober");
  });

  it("offers the days where the children's days that matter differ, each child at its own day until browsed", async () => {
    const { card } = await mount(OVERVIEW, "sat-1000", {
      today: todayOf,
      commands: commands(),
      week: oskarOffMonday,
      day: oskarHolidayMonday,
    });
    expect(title(card)).toBeUndefined();
    expect(texts(card, ".ov-small .is-day")).toEqual(["Mandag 2. november", "Tirsdag 3. november"]);
    expect(step(card, "previous").disabled).toBe(false);
    expect(step(card, "next").disabled).toBe(false);
  });

  it("browses every child to the earliest of their days that matter, then on from it", async () => {
    const { card } = await mount(OVERVIEW, "sat-1000", {
      today: todayOf,
      commands: commands(),
      week: oskarOffMonday,
      day: oskarHolidayMonday,
    });
    await tap(card, '[data-detail="day-next"]');
    expect(title(card)).toBe("Mandag 2. november");
    expect(texts(card, ".ov-small .is-day")).toEqual([]);
    expect(texts(card, ".ov-back")).toEqual(["Tilbage"]);
    expect(await walk(card, "next")).toEqual(["Mandag 2. november", "Tirsdag 3. november"]);
    expect(texts(card, ".ov-small .is-day")).toEqual([]);
    await tap(card, '[data-detail="day-previous"]');
    expect(await walk(card, "previous")).toEqual([
      "Mandag 2. november",
      "I dag lørdag 31. oktober",
      "I går fredag 30. oktober",
      "Torsdag 29. oktober",
      "Onsdag 28. oktober",
      "Tirsdag 27. oktober",
      "Mandag 26. oktober",
    ]);
    expect(texts(card, ".ov-small .is-day")).toEqual([]);
    await tap(card, '[data-detail="day-back"]');
    expect(title(card)).toBeUndefined();
    expect(texts(card, ".ov-small .is-day")).toEqual(["Mandag 2. november", "Tirsdag 3. november"]);
  });

  it("goes with › past a day off for every child, one step with the weekend before it, to the first school day after", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      day: (_child, date) => (date === MONDAY ? { kind: "closed" } : undefined),
    });
    expect(await walk(card, "next")).toEqual([
      "I dag torsdag 29. oktober",
      "I morgen fredag 30. oktober",
      "Lørdag 31. oktober",
      "Tirsdag 3. november",
    ]);
  });

  it("names the day the other children share while one child's week is not known", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      week: (child, start) => (child.child_id === OSKAR ? undefined : weekData(start)),
    });
    expect(title(card)).toBe("I dag torsdag 29. oktober");
    expect(await walk(card, "next")).toEqual([
      "I dag torsdag 29. oktober",
      "I morgen fredag 30. oktober",
      "Lørdag 31. oktober",
      "Mandag 2. november",
    ]);
  });

  it("browses from the day before the earliest day that matters with ‹", async () => {
    const { card } = await mount(OVERVIEW, "sat-1000", {
      today: todayOf,
      commands: commands(),
      week: oskarOffMonday,
      day: oskarHolidayMonday,
    });
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("I dag lørdag 31. oktober");
  });

  it("says the arrows' days in English", async () => {
    const { card } = await presence({ tag: OVERVIEW, language: "en" });
    expect(plain(step(card, "previous").getAttribute("aria-label") ?? undefined)).toBe(
      "Previous day, Wednesday, October 28",
    );
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("Yesterday Wednesday, October 28");
    expect(texts(card, ".ov-back")).toEqual(["Today"]);
  });
});
