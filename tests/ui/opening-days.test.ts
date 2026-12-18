import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setLook } from "../../src/core/selection.ts";
import type { Child, OpeningHours } from "../../src/core/types.ts";
import { closedBetween, dayHours } from "../../src/model/hours.ts";
import { OPENING_HOURS, todayOf } from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, plusDays } from "../fixtures/week.ts";
import { tap, texts, windowText } from "./family-helpers.ts";

const OVERVIEW = "aula-connect-overview-card";
const WEEK = "aula-connect-week-card";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const TODAY = "2026-10-29";

const day = (date: string, close: string | null = "17:00", closed = false) => ({
  date,
  closed,
  open: closed || close === null ? null : "06:30",
  close: closed ? null : close,
});

/** Ida's institution closes early today; Oskar's is closed for a planning day. */
const EARLY: OpeningHours = {
  ...OPENING_HOURS,
  days: OPENING_HOURS.days.map((item) =>
    item.date === TODAY ? { ...item, close: "14:00" } : item,
  ),
};
const TODAY_CLOSED = { name: "Planlægningsdag", start: TODAY, end: TODAY };
const CHRISTMAS = { name: "Juleferie", start: "2026-12-21", end: "2027-01-03" };
const CLOSED: OpeningHours = {
  closed_days: [TODAY_CLOSED, CHRISTMAS],
  days: OPENING_HOURS.days.map((item) =>
    item.date === TODAY ? { ...item, closed: true, open: null, close: null } : item,
  ),
};

/** Returns hours as Aula Connect sends them, each closure's end the day after its last. */
function sent(read: OpeningHours): OpeningHours {
  return {
    ...read,
    closed_days: read.closed_days.map((item) => ({ ...item, end: plusDays(item.end, 1) })),
  };
}

function hours(byChild: Record<number, OpeningHours>) {
  return {
    "aula_connect/opening_hours/get": (message: Record<string, unknown>) =>
      byChild[Number(message.child_id)] ?? { closed_days: [], days: [] },
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("what an institution tells of a day", () => {
  it("says a day closed, with the closure's name, and nothing of a day not told", () => {
    expect(dayHours(CLOSED, TODAY)).toEqual({
      closed: true,
      name: "Planlægningsdag",
      close: null,
      early: false,
    });
    expect(dayHours({ closed_days: [], days: [day(TODAY, null, true)] }, TODAY)).toMatchObject({
      closed: true,
      name: "",
    });
    expect(
      dayHours({ closed_days: [{ name: "Juleferie", start: TODAY, end: TODAY }], days: [] }, TODAY),
    ).toMatchObject({ closed: true, name: "Juleferie" });
    expect(dayHours({ closed_days: [], days: [] }, TODAY)).toBeUndefined();
  });

  it("calls a day early only where the same weekday closes later in the other week", () => {
    const week = (close: string, other: ReturnType<typeof day>) => ({
      closed_days: [],
      days: [day(TODAY, close), other],
    });
    expect(dayHours(week("14:00", day("2026-11-05")), TODAY)?.early).toBe(true);
    expect(dayHours(week("14:00", day("2026-10-22")), TODAY)?.early).toBe(true);
    expect(dayHours(week("17:00", day("2026-11-05")), TODAY)?.early).toBe(false);
    expect(dayHours(week("14:00", day("2026-11-05", null, true)), TODAY)?.early).toBe(false);
    expect(dayHours(week("14:00", day("2026-11-05", null)), TODAY)?.early).toBe(false);
    expect(
      dayHours({ closed_days: [], days: [day(TODAY, null), day("2026-11-05")] }, TODAY),
    ).toMatchObject({ close: null, early: false });
  });

  it("lists the closures beginning within the days asked, each once with its children and the first's hours", () => {
    const planning = { name: "Planlægningsdag", start: "2026-11-02", end: "2026-11-02" };
    const idas = { closed_days: [planning, CHRISTMAS], days: [] };
    const found = closedBetween(
      [
        { child: IDA, data: idas },
        { child: OSKAR, data: { closed_days: [TODAY_CLOSED, planning], days: [] } },
        { child: { ...OSKAR, child_id: 3 }, data: undefined },
      ],
      TODAY,
      "2026-11-04",
    );
    expect(found).toEqual([
      { period: planning, children: [IDA, OSKAR], hours: { child: IDA, data: idas } },
    ]);
    expect(
      closedBetween(
        [
          {
            child: IDA,
            data: {
              closed_days: [
                { name: "B", start: "2026-11-03", end: "2026-11-03" },
                { name: "A", start: "2026-10-30", end: "2026-10-30" },
              ],
              days: [],
            },
          },
        ],
        TODAY,
        "2026-11-04",
      ).map((item) => item.period.name),
    ).toEqual(["A", "B"]);
  });
});

describe("the hours on the overview", () => {
  it("says quietly until when an institution is open, marks an early close and a closed day", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: hours({ [IDA.child_id]: EARLY, [OSKAR.child_id]: sent(CLOSED) }),
    });
    expect(texts(card, ".ov-small .is-early")).toEqual(["åbent til 14.00"]);
    expect(texts(card, ".ov-small .is-closed")).toEqual(["Lukket · Planlægningsdag"]);
    await tap(card, '[data-detail="small|1001"]');
    await tap(card, '[data-detail="child-hours|1001"]');
    expect(windowText(card)).toContain("Åbningstider Bakkedal Skole");
    expect(windowText(card)).toContain("I dag 06.30–14.00");
  });

  it("is quiet on a usual day, and silent where the institution tells no hours", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: hours({
        [IDA.child_id]: OPENING_HOURS,
        [OSKAR.child_id]: { closed_days: [], days: [day(TODAY, null)] },
      }),
    });
    expect(texts(card, ".ov-small")).toEqual([
      "skole 08.00–12.55 · åbent til 17.00",
      "går 14.30 · skole 08.00–14.30",
    ]);
    expect(all(card, ".ov-small :is(.is-early, .is-closed)")).toEqual([]);
  });

  it("shows the hours in columns too, and none on the board, which is the children's own", async () => {
    for (const [look, shown] of [
      ["columns", ["åbent til 14.00"]],
      ["board", []],
    ] as const) {
      setLook(look);
      const { card } = await mount(OVERVIEW, "thu-1000", {
        today: todayOf,
        commands: hours({ [IDA.child_id]: EARLY }),
      });
      expect(texts(card, ".ov-small .is-early")).toEqual(shown);
      unmountAll();
    }
  });

  it("lists the closures of the week coming among what happens", async () => {
    const closures: OpeningHours = {
      closed_days: [
        { name: "Planlægningsdag", start: "2026-10-30", end: "2026-10-30" },
        { name: "", start: "2026-11-02", end: "2026-11-03" },
      ],
      days: [],
    };
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: hours({ [IDA.child_id]: sent(closures), [OSKAR.child_id]: sent(closures) }),
    });
    const rows = texts(card, ".ov-coming-text");
    expect(rows).toContain("Lukket · Planlægningsdag");
    expect(rows).toContain("Lukket til tirs. 3. nov.");
  });
});

describe("the hours in the week", () => {
  it("marks the days closed, and shows each institution's hours once after the weeks", async () => {
    const { card } = await mount(WEEK, "thu-1000", {
      commands: hours({ [IDA.child_id]: OPENING_HOURS, [OSKAR.child_id]: sent(CLOSED) }),
    });
    expect(texts(card, ".day-row .label.warning")).toEqual([
      "Lukket · Planlægningsdag",
      "Lukket · Planlægningsdag",
      "Lukket",
    ]);
    expect(texts(card, ".hours-section .hours-place-head .family-title")).toEqual([
      "Bakkedal Skole",
      "Bakkedal Skole",
    ]);
  });

  it("leaves the hours out where Aula tells none", async () => {
    const { card } = await mount(WEEK, "thu-1000", { commands: hours({}) });
    expect(all(card, ".hours-section")).toEqual([]);
    expect(all(card, ".day-row .label.warning")).toEqual([]);
  });
});
