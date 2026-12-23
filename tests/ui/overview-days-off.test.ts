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

// What each child's tile says: its title, and the line under it.
function box(card: Card): string[] {
  return texts(card, ".nx-away-title, .nx-away-until").map((text) => plain(text) ?? "");
}

function bars(card: Card): (string | null)[] {
  return [...(card.shadowRoot?.querySelectorAll(".nx-away-bar > span") ?? [])].map((bar) =>
    bar.getAttribute("style"),
  );
}

function title(card: Card): string | undefined {
  return plain(texts(card, ".ov-title")[0]);
}

describe("a break on the overview", () => {
  it("shows its name, the day of it with a bar, and the day the child is back", async () => {
    const { card } = await mount(OVERVIEW, "christmas", { config: { children: [IDA] } });
    expect(title(card)).toBe("Tirsdag 5. januar");
    expect(box(card)).toEqual(["Juleferie", "Dag 2 af 17 · Tilbage tirsdag 5. jan."]);
    expect(bars(card)).toEqual([`width: ${String((2 / 17) * 100)}%`]);
  });

  it("is each child's own, as their breaks may end on different days", async () => {
    const { card } = await mount(OVERVIEW, "christmas", { language: "en" });
    expect(box(card)).toEqual([
      "Juleferie",
      "Day 2 of 17 · Back Tuesday, Jan 5",
      "Juleferie",
      "Day 2 of 23 · Back Monday, Jan 11",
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
    expect(box(card)).toEqual(["Juleferie", "Tilbage tirsdag 5. jan."]);
    expect(bars(card)).toEqual([]);
  });

  it("says the child's return is not known yet where the end is not, without a bar", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      day: (_child, date) => (date === "2027-01-05" ? { kind: null } : undefined),
    });
    expect(box(card)).toEqual(["Juleferie", "Dag 2 · Tilbage vides ikke endnu"]);
    expect(bars(card)).toEqual([]);
  });

  it("shows the break whose end is not known where no date after it is attended", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      day: (_child, date) => (date >= "2027-01-05" ? { kind: null } : undefined),
    });
    expect(box(card)).toEqual(["Juleferie", "Dag 2 · Tilbage vides ikke endnu"]);
    unmountAll();
    const english = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      language: "en",
      day: (_child, date) => (date >= "2027-01-05" ? { kind: null } : undefined),
    });
    expect(box(english.card)).toEqual(["Juleferie", "Day 2 · Back not known yet"]);
  });

  it("names each child's tile by its own break where the breaks are named differently", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      day: (child) => (child.child_id === IDA ? undefined : { holiday: null }),
    });
    expect(box(card)).toEqual([
      "Juleferie",
      "Dag 2 af 17 · Tilbage tirsdag 5. jan.",
      "Fri",
      "Dag 2 af 23 · Tilbage mandag 11. jan.",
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
    expect(box(card)).toEqual(["Juleferie", "Fra i morgen · Tilbage tirsdag 5. jan."]);
    expect(bars(card)).toEqual(["width: 0%"]);
  });

  it("steps back from the end to the break, which names its first day ahead", async () => {
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      clock: local("2026-12-15", "15:00"),
    });
    expect(box(card)).toEqual([]);
    while (title(card) !== "Lørdag 19. december") await tap(card, '[data-detail="day-next"]');
    expect(box(card)[1]).toBe("Fra lørdag · Tilbage tirsdag 5. jan.");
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

describe("the overview while the children's days are on their way", () => {
  afterEach(() => {
    window.localStorage.clear();
    reloadSelection();
  });

  // What stands on the page above and in each child's day, in order, by its class.
  const outline = (card: Card): string[] =>
    [
      ...(card.shadowRoot?.querySelectorAll(".ov-main > *, .nx-panel > *, .nx-child > *") ?? []),
    ].map((element) => element.classList.item(0) ?? "");

  it.each<Look>(["board", "rows", "columns"])(
    "keeps the heading's line, and says the break where it said the child was off or loading, in the look %s",
    async (look) => {
      setLook(look);
      let told = false;
      const isDays = (message: Record<string, unknown>): boolean =>
        message.type === "aula_connect/day/subscribe";
      const vacations = [IDA, 1002].map((child_id) => ({
        id: child_id,
        child_id,
        title: "Ferie",
        start: "2026-12-19",
        end: "2027-01-05",
      }));
      const { card, hass } = await mount(OVERVIEW, "christmas", {
        commands: { "aula_connect/vacation/list": () => ({ vacations }) },
        setup: ({ connection }) => {
          const { respond } = connection;
          connection.respond = (message) =>
            isDays(message) && !told ? undefined : respond?.(message);
        },
      });
      await settled(card);
      const before = outline(card);
      expect(before[0]).toBe("ov-title-row");
      if (look === "board") expect(box(card)[0]).toBe("Fri i dag");
      told = true;
      for (const { message, callback } of hass.connection.active.filter(({ message }) =>
        isDays(message),
      ))
        callback(hass.connection.respond?.(message));
      await settled(card);
      expect(box(card)[0]).toBe("Juleferie");
      // A line that says the data is coming becomes the tile, in its place.
      expect(outline(card)).toEqual(before.map((each) => (each === "status" ? "nx-away" : each)));
    },
  );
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

  // The children's weeks with the plan's own note on each of six dates, and homework on one.
  const DATES = ["21", "22", "23", "24", "25", "26"].map((day) => `2026-12-${day}`);
  const HOMEWORK = "2026-12-23";
  const noted = (child: Parameters<typeof week>[0]): WeekData => {
    const data = scenarioNamed("christmas").data(child);
    const [task] = held(data.tasks);
    const note = { ...present(task), subject: "", subject_key: "", title: "Ugeplan" };
    return {
      ...data,
      tasks: [
        ...DATES.map((date) => ({ ...note, id: date, date, type: "comment" as const })),
        { ...present(task), id: "homework", date: HOMEWORK, type: "task" as const },
      ],
    };
  };

  it.each<Look>(["board", "columns"])(
    "leave out the plan's own notes where no one has school, never the homework, in the look %s",
    async (look) => {
      setLook(look);
      const { card } = await mount(OVERVIEW, "christmas", {
        config: { children: [IDA] },
        week: noted,
        day: (_child, date) => (DATES.includes(date) ? { school_day: false } : undefined),
      });
      expect(texts(card, ".nx-day-head").map(plain)).toEqual(["Onsdag 23. dec. 1 lektie"]);
      expect(card.shadowRoot?.querySelectorAll(".nx-task")).toHaveLength(1);
      expect(card.shadowRoot?.textContent).not.toContain("Ugeplan");
    },
  );

  it.each([
    ["goes on without a child on a vacation of its own", true],
    ["is not known to be off", null],
  ])("keep every note where the class %s", async (_name, school_day) => {
    setLook("columns");
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      week: noted,
      day: (_child, date) => (DATES.includes(date) ? { school_day } : undefined),
    });
    expect(texts(card, ".nx-day-head")).toHaveLength(5);
    expect(card.shadowRoot?.textContent).toContain("Ugeplan");
  });

  it("keep every note where a child without lessons is cared for all the same", async () => {
    setLook("columns");
    const { card } = await mount(OVERVIEW, "christmas", {
      config: { children: [IDA] },
      week: noted,
      day: (_child, date) =>
        DATES.includes(date) ? { kind: "open", school_day: false } : undefined,
    });
    expect(texts(card, ".nx-day-head")).toHaveLength(5);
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
