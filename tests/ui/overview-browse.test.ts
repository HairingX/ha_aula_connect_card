import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import type { Child } from "../../src/core/types.ts";
import { todayOf } from "../fixtures/family.ts";
import { mount, type Card } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { weekData, without } from "../fixtures/week.ts";
import { find, settled, tap, texts } from "./family-helpers.ts";
import { commands, presence, usePresenceTests } from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const IDA = 1001;
const WEDNESDAY = "2026-10-28";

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
    expect(texts(card, ".ov-important-head")[0]).toBe("1 vigtig ting til i går");
    expect(texts(card, ".ov-due-head").slice(0, 2)).toEqual([
      "I går · 28. okt.",
      "I dag · 29. okt.",
    ]);
    expect(texts(card, ".ov-big").map(plain)).toEqual(["I skole 8 t 10 min", "I skole 6 t 45 min"]);
  });

  it("says a child came on a day gone by that it was not seen to leave", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      commands: commands({
        "aula_connect/plans/subscribe": (message) => {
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
        "aula_connect/plans/subscribe": (message) => {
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
    const sick = (child: Child): Record<string, unknown> => {
      const day = todayOf(child);
      const was = day.sick as Record<string, unknown>;
      return child.child_id === IDA ? { ...day, sick: { ...was, today: true } } : day;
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
