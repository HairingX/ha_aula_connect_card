import { describe, expect, it } from "vitest";

import type { Plan, PlansData } from "../../src/core/types.ts";
import {
  dayLine,
  dayWord,
  hoursLine,
  joinSentences,
  leaveText,
  planLine,
  possessive,
  repeatText,
  seriesText,
  whoText,
} from "../../src/ui/plan-lines.ts";
import { clockSpan, clockText, readClock } from "../../src/ui/primitives.ts";
import { plansOf, THURSDAYS } from "../fixtures/plans.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";

const scenario = scenarioNamed("thu-1000");
const DA = contextOf(scenario);
const EN = contextOf(scenario, "en");
const DATA = plansOf({
  child_id: 1001,
  start: "2026-10-26",
  end: "2026-10-31",
}) as unknown as PlansData;
const TODAY = "2026-10-29";

function plan(changes: Partial<Plan>): Plan {
  return { ...(THURSDAYS as unknown as Plan), ...changes };
}

describe("a plan in a line", () => {
  it("says who collects a parent by what they are, and a parent without a relation by name", () => {
    expect(whoText("Lise Testesen (Mor)", DATA)).toBe("Mor");
    const nameless: PlansData = {
      ...DATA,
      pickup: { parents: [{ name: "Lise Testesen", relation: "" }], others: [] },
    };
    expect(whoText("Lise Testesen", nameless)).toBe("Lise Testesen");
    expect(whoText("Mormor Grethe", DATA)).toBe("Mormor Grethe");
  });

  it("says how a child goes home, with what is told of it", () => {
    const leave = (changes: Partial<Plan>): string | undefined =>
      leaveText(plan(changes), DATA, DA);
    expect(leave({})).toBe("Hentes 15.30 af Mor");
    expect(leave({ exit: null })).toBe("Hentes af Mor");
    expect(leave({ exit_with: null })).toBe("Går 15.30");
    expect(leave({ exit_with: null, exit: null })).toBe("Hentes af");
    expect(leave({ type: "self_decider", self_decider_start: null })).toBe("Selvbestemmer");
    expect(leave({ type: "send_home", exit: null })).toBe("Send hjem");
    expect(leave({ type: "send_home" })).toBe("Sendes hjem 15.30");
    expect(leave({ type: "go_home_with", exit_with: null })).toBe("Gå hjem med");
    expect(leave({ type: "go_home_with", exit_with: "Viggo Holm" })).toBe(
      "Går hjem med Viggo Holm 15.30",
    );
    expect(leave({ type: null })).toBe("Går 15.30");
    expect(leave({ type: null, exit: null })).toBeUndefined();
  });

  it("says how a plan repeats, by the week's number where every other", () => {
    expect(repeatText(plan({ repeat: "never" }), TODAY, DA)).toBeUndefined();
    expect(repeatText(plan({ repeat_to: null }), TODAY, DA)).toBe("hver uge");
    expect(repeatText(plan({ repeat: "every_2_weeks", repeat_to: null }), TODAY, DA)).toBe(
      "i lige uger",
    );
    expect(repeatText(plan({ repeat: "every_2_weeks", repeat_to: null }), "2026-11-05", DA)).toBe(
      "i ulige uger",
    );
    expect(seriesText(plan({ repeat: "every_2_weeks", repeat_to: null }), TODAY, DA)).toBe(
      "hver anden torsdag",
    );
    expect(seriesText(plan({}), TODAY, DA)).toBe("hver torsdag til 17.\u00a0dec.");
  });

  it("joins what is told, and says a day with none", () => {
    expect(planLine(plan({ entry: null, outside_opening_hours: true }), DATA, TODAY, DA)).toBe(
      "Hentes 15.30 af Mor · hver uge til 17.\u00a0dec. · Uden for åbningstiden",
    );
    expect(dayLine(null, DATA, TODAY, DA)).toBe("Ingen tider");
    expect(
      dayLine(plan({ entry: null, type: null, exit: null, repeat: "never" }), DATA, TODAY, DA),
    ).toBe("Ingen tider");
  });
});

describe("words of Komme/gå", () => {
  it("say a day, a name as its owner's, a time as a field writes it", () => {
    expect(dayWord(TODAY, DA)).toBe("i dag");
    expect(dayWord("2026-10-30", DA)).toBe("fredag");
    expect(dayWord("2026-11-03", DA)).toBe("tirsdag 3.\u00a0nov.");
    expect(dayWord("2026-10-28", DA)).toBe("onsdag 28.\u00a0okt.");
    expect(possessive("Oskar", DA)).toBe("Oskars");
    expect(possessive("Lars", DA)).toBe("Lars'");
    expect(possessive("Ida", EN)).toBe("Ida's");
    expect(clockText("14:30", DA)).toBe("14.30");
    expect(clockText("14:30", EN).replace(/\s/g, " ")).toBe("2:30 PM");
    expect(clockText("", EN)).toBe("");
    expect(clockSpan("08:00", "14:30", DA)).toBe("08.00–14.30");
    expect(clockSpan("08:00", "14:30", EN)).toBe(
      `${clockText("08:00", EN)}\u2009–\u2060\u202f${clockText("14:30", EN)}`,
    );
    expect(readClock("2:30 pm", EN)).toBe("14:30");
    expect(readClock("14.30", DA)).toBe("14:30");
  });

  it("say the hours once where alike, each child's where not, and nothing where none is told", () => {
    expect(hoursLine([], DA)).toBeUndefined();
    expect(
      hoursLine(
        [
          { name: "Ida", open: "06:30", close: "17:00" },
          { name: "Oskar", open: "06:30", close: "17:00" },
        ],
        DA,
      )?.replace(/\u2060/g, ""),
    ).toBe("Åbent 06.30–17.00");
  });
});

describe("sentences", () => {
  it("are joined by a full stop, but after an abbreviation by its own", () => {
    expect(joinSentences(["I dag", "Fredag 30. okt.", "Mandag"])).toBe(
      "I dag. Fredag 30. okt. Mandag",
    );
  });
});
