import { afterEach, describe, expect, it } from "vitest";

import "../../src/index.ts";
import { type Look, reloadSelection, setLook } from "../../src/core/selection.ts";
import type { WeekData } from "../../src/core/types.ts";
import { present } from "../fake-hass.ts";
import { mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { held, local } from "../fixtures/week.ts";
import { find, settled, tap, texts } from "./family-helpers.ts";
import { commands, usePresenceTests } from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const IDA = 1001;

// Without the joiners and narrow spaces that keep a date together on a line.
function plain(text: string | undefined): string | undefined {
  return text?.replace(/\u2060/g, "").replace(/[\u202f\u2009\u00a0]/g, " ");
}

function box(card: Card): string[] {
  return texts(card, ".ov-break > *").map((text) => plain(text) ?? "");
}

function bars(card: Card): (string | null)[] {
  return [...(card.shadowRoot?.querySelectorAll(".ov-break-bar > span") ?? [])].map((bar) =>
    bar.getAttribute("style"),
  );
}

function title(card: Card): string | undefined {
  return plain(texts(card, ".ov-title")[0]);
}

describe("a break on the overview", () => {
  it("shows its name, its dates, the day of it with a bar, and the day the child is back", async () => {
    const { card } = await mount(OVERVIEW, "christmas", { config: { children: [IDA] } });
    expect(title(card)).toBe("Tirsdag 5. januar");
    expect(box(card)).toEqual([
      "Juleferie",
      "19. dec.–4. jan. · Dag 2 af 17 Tilbage tirsdag 5. januar",
    ]);
    expect(bars(card)).toEqual([`width: ${String((2 / 17) * 100)}%`]);
    expect(card.shadowRoot?.querySelector(".ov-break")?.getAttribute("aria-label")).toBe(
      "Juleferie",
    );
  });

  it("gives each child a line of its own where their breaks end on different days", async () => {
    const { card } = await mount(OVERVIEW, "christmas", { language: "en" });
    expect(box(card)).toEqual([
      "Juleferie",
      "Ida · Dec 19 – Jan 4 · Day 2 of 17 Back Tuesday, January 5",
      "Oskar · Dec 19 – Jan 10 · Day 2 of 23 Back Monday, January 11",
    ]);
  });

  it("puts the children on one line where their breaks are the same", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      day: (_child, date) => (date >= "2027-01-05" ? { kind: "school" } : undefined),
    });
    expect(box(card)).toEqual([
      "Juleferie",
      "19. dec.–4. jan. · Dag 2 af 17 Tilbage tirsdag 5. januar",
    ]);
  });

  it("names a break without a name by a word for days off, never by its kind", async () => {
    const unnamed = { day: () => ({ holiday: null }), config: { children: [IDA] } };
    expect(box((await mount(OVERVIEW, "christmas", unnamed)).card)[0]).toBe("Fri");
    unmountAll();
    const english = await mount(OVERVIEW, "christmas", { ...unnamed, language: "en" });
    expect(box(english.card)[0]).toBe("Days off");
  });

  it("leaves out the day and the bar where the first date is not known", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      day: (_child, date) => (date === "2026-12-18" ? { kind: null } : undefined),
    });
    expect(box(card)).toEqual(["Juleferie", "Til 4. jan. Tilbage tirsdag 5. januar"]);
    expect(bars(card)).toEqual([]);
  });

  it("says the child's return is not known yet where the end is not, without a bar", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      day: (_child, date) => (date === "2027-01-05" ? { kind: null } : undefined),
    });
    expect(box(card)).toEqual(["Juleferie", "Siden 19. dec. · Dag 2 Tilbage vides ikke endnu"]);
    expect(bars(card)).toEqual([]);
  });

  it("shows the break whose end is not known where no date after it is attended", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      day: (_child, date) => (date >= "2027-01-05" ? { kind: null } : undefined),
    });
    expect(box(card)).toEqual(["Juleferie", "Siden 19. dec. · Dag 2 Tilbage vides ikke endnu"]);
    unmountAll();
    const english = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      language: "en",
      day: (_child, date) => (date >= "2027-01-05" ? { kind: null } : undefined),
    });
    expect(box(english.card)).toEqual(["Juleferie", "Since Dec 19 · Day 2 Back not known yet"]);
  });

  it("names each child's line by its own break where the breaks are named differently", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      day: (child) => (child.child_id === IDA ? undefined : { holiday: null }),
    });
    expect(texts(card, ".ov-break-title")).toEqual([]);
    expect(card.shadowRoot?.querySelector(".ov-break")?.getAttribute("aria-label")).toBe("Fri");
    expect(box(card)).toEqual([
      "Ida · Juleferie · 19. dec.–4. jan. · Dag 2 af 17 Tilbage tirsdag 5. januar",
      "Oskar · Fri · 19. dec.–10. jan. · Dag 2 af 23 Tilbage mandag 11. januar",
    ]);
  });

  it("says only that the return is not known where neither end of the break is", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      day: (_child, date) =>
        date === "2026-12-18" || date === "2027-01-05" ? { kind: null } : undefined,
    });
    expect(box(card)).toEqual(["Juleferie", "Tilbage vides ikke endnu"]);
    expect(bars(card)).toEqual([]);
  });

  it("says when a break starts before it has, with an empty bar", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      clock: local("2026-12-18", "15:00"),
    });
    expect(box(card)).toEqual([
      "Juleferie",
      "19. dec.–4. jan. · Fra i morgen Tilbage tirsdag 5. januar",
    ]);
    expect(bars(card)).toEqual(["width: 0%"]);
  });

  it("steps back from the end to the break, which names its first day ahead", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      clock: local("2026-12-15", "15:00"),
    });
    expect(box(card)).toEqual([]);
    while (title(card) !== "Lørdag 19. december") await tap(card, '[data-detail="day-next"]');
    expect(box(card)[1]).toBe(
      "19. dec.–4. jan. · Fra lørdag 19. december Tilbage tirsdag 5. januar",
    );
    await tap(card, '[data-detail="day-next"]');
    expect([title(card), box(card)]).toEqual(["Tirsdag 5. januar", []]);
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("Lørdag 19. december");
  });

  it("goes from the break a step to its end, and back from the end to the break", async () => {
    const { card } = await mount(OVERVIEW, "christmas", { config: { children: [IDA] } });
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("I dag søndag 20. december");
    expect(box(card)[0]).toBe("Juleferie");
    await tap(card, '[data-detail="day-previous"]');
    expect(title(card)).toBe("Fredag 18. december");
    expect(box(card)).toEqual([]);
    await tap(card, '[data-detail="day-next"]');
    await tap(card, '[data-detail="day-next"]');
    expect(title(card)).toBe("Tirsdag 5. januar");
    expect(find(card, '[data-detail="day-next"]').disabled).toBe(true);
  });

  it("shows no break the day before it ends, the end being tomorrow", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      clock: local("2027-01-04", "10:00"),
    });
    expect([title(card), box(card)]).toEqual(["I morgen tirsdag 5. januar", []]);
  });
});

describe("the homework and notes of a break's own days", () => {
  afterEach(() => {
    window.localStorage.clear();
    reloadSelection();
  });

  // The children's weeks with a task on a date of the break, and on one of it gone by.
  const week = (child: Parameters<ReturnType<typeof scenarioNamed>["data"]>[0]): WeekData => {
    const data = scenarioNamed("christmas").data(child);
    const [task] = held(data.tasks);
    return {
      ...data,
      tasks: ["2026-12-19", "2026-12-23"].map((date) => ({ ...present(task), id: date, date })),
    };
  };

  it.each<Look>(["board", "rows", "columns"])(
    "stay as the day the children are back comes, in the look %s",
    async (look) => {
      setLook(look);
      let back = false;
      const isBack = (message: Record<string, unknown>): boolean =>
        message.type === "aula_connect/day/subscribe" && String(message.start) >= "2027-01-05";
      const { card, hass } = await mount(OVERVIEW, "christmas", {
        week,
        setup: ({ connection }) => {
          const { respond } = connection;
          connection.respond = (message) =>
            isBack(message) && !back ? undefined : respond?.(message);
        },
      });
      const days = (): (string | undefined)[] => texts(card, ".nx-day-head").map(plain);
      const before = days();
      const words = texts(card, ".ov-title, .presence");
      // One for each child; the date gone by is not among them.
      expect(before).toHaveLength(2);
      expect(before[0]).toContain("23. dec.");
      expect(texts(card, ".empty")).not.toContain("Ingen skoledage");
      back = true;
      const waiting = hass.connection.active.filter(({ message }) => isBack(message));
      expect(waiting.length).toBeGreaterThan(0);
      for (const { message, callback } of waiting) callback(hass.connection.respond?.(message));
      await settled(card);
      expect(days()).toEqual(before);
      expect(texts(card, ".ov-title, .presence")).toEqual(words);
    },
  );

  it("are on the break stepped to ahead, and not on the day the child is back", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      clock: local("2026-12-15", "15:00"),
      week,
    });
    while (title(card) !== "Lørdag 19. december") await tap(card, '[data-detail="day-next"]');
    expect(texts(card, ".nx-day-head")).toHaveLength(2);
    await tap(card, '[data-detail="day-next"]');
    expect(title(card)).toBe("Tirsdag 5. januar");
    expect(texts(card, ".nx-day-head")).toEqual([]);
  });
});

// A card's markup, without lit's markers, which differ from one render to the next.
function markup(card: Card): string {
  return (card.shadowRoot?.innerHTML ?? "").replace(/<!--[^>]*-->/g, "");
}

describe("a break beside the overview", () => {
  it("leaves the week and Coming and going as they are without the runs of days off", async () => {
    const cards = [
      ["aula-connect-week-card", "Juleferie"],
      ["aula-connect-presence-card", 'data-row="1001|'],
    ] as const;
    for (const [tag, shows] of cards) {
      const shown: string[] = [];
      for (const noRuns of [false, true]) {
        const { card } = await mount(tag, "christmas", {
          config: { children: [IDA] },
          commands: commands(),
          noRuns,
        });
        shown.push(markup(card));
        unmountAll();
      }
      const [withRuns, without] = shown;
      expect(withRuns).toContain(shows);
      expect(withRuns).toBe(without);
    }
  });
});
