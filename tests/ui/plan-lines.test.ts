import { describe, expect, it } from "vitest";

import type { Plan, PlansData } from "../../src/core/types.ts";
import {
  dayLine,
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
import { plansOf, THURSDAYS_PLAN } from "../fixtures/plans.ts";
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
  return { ...THURSDAYS_PLAN, ...changes };
}

describe("a plan in a line", () => {
  it("says who collects a parent by what they are, and a parent without a relation by name", () => {
    expect(whoText("Lise Testesen (Mor)", DATA)).toBe("Mor");
    const nameless: PlansData = {
      ...DATA,
      pickup: {
        parents: [{ name: "Lise Testesen", relation: "", key: "lise testesen" }],
        others: [],
      },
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
    expect(leave({ exit_type: "self_decider", self_decider_start: null })).toBe("Selvbestemmer");
    expect(leave({ exit_type: "send_home", exit: null })).toBe("Send hjem");
    expect(leave({ exit_type: "send_home" })).toBe("Sendes hjem 15.30");
    expect(leave({ exit_type: "go_home_with", exit_with: null })).toBe("Gå hjem med");
    expect(leave({ exit_type: "go_home_with", exit_with: "Viggo Holm" })).toBe(
      "Går hjem med Viggo Holm 15.30",
    );
    expect(leave({ exit_type: null })).toBe("Går 15.30");
    expect(leave({ exit_type: null, exit: null })).toBeUndefined();
  });

  it("says how a plan repeats", () => {
    expect(repeatText(plan({ repeat: "never" }), DA)).toBeUndefined();
    expect(repeatText(plan({ repeat_to: null }), DA)).toBe("hver uge");
    expect(seriesText(plan({ repeat: "every_2_weeks", repeat_to: null }), TODAY, DA)).toBe(
      "hver anden torsdag",
    );
    expect(seriesText(plan({}), TODAY, DA)).toBe("hver torsdag til 17.\u00a0dec.");
  });

  it("joins what is told, and says a day with none", () => {
    expect(planLine(plan({ entry: null, outside_opening_hours: true }), DATA, DA)).toBe(
      "Hentes 15.30 af Mor · hver uge til 17.\u00a0dec. · Uden for åbningstiden",
    );
    expect(dayLine(null, DATA, DA)).toBe("Ingen tider");
    expect(
      dayLine(plan({ entry: null, exit_type: null, exit: null, repeat: "never" }), DATA, DA),
    ).toBe("Ingen tider");
  });
});

describe("series_label_comes_from_parity", () => {
  it("names the weeks of a plan every two weeks as Aula Connect tells its parity, whatever week it is", () => {
    const every2 = { repeat: "every_2_weeks" as const, repeat_to: null };
    expect(repeatText(plan({ ...every2, parity: "even" }), DA)).toBe("i lige uger");
    expect(repeatText(plan({ ...every2, parity: "odd" }), DA)).toBe("i ulige uger");
    expect(repeatText(plan({ ...every2, parity: null }), DA)).toBe("hver anden uge");
    expect(repeatText(plan({ ...every2, parity: "odd" }), EN)).toBe("odd weeks");
  });
});

describe("words of Komme/gå", () => {
  it("say a name as its owner's, a time as a field writes it", () => {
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
