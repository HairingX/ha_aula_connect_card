import { describe, expect, it } from "vitest";

import { dayContent, planBlocks, TIMETABLE_FIRST } from "../../src/model/blocks.ts";
import { buildDays } from "../../src/model/days.ts";
import { subjectNamer } from "../../src/model/subjects.ts";
import { present } from "../fake-hass.ts";
import { weekDates } from "../fixtures/days.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, packItem, ZONE } from "../fixtures/week.ts";

const RANGE = { start: "2026-10-26", end: "2026-11-09" };

describe("the order of the blocks", () => {
  it("is the timetable first and then the rest", () => {
    expect(TIMETABLE_FIRST).toEqual([
      "timetable",
      "task",
      "pack",
      "comment",
      "events",
      "birthdays",
    ]);
  });
});

describe("the subjects in Husk", () => {
  const item = scenarioNamed("thu-1930");
  const days = buildDays(item.data(present(CHILDREN[0])), RANGE, ZONE);
  const content = dayContent(
    present(days[4]),
    {
      namer: subjectNamer([]),
      changes: [],
      things: [],
      used: [],
      weekPlan: true,
      dates: weekDates(item.data(present(CHILDREN[0])), RANGE),
      planMissing: new Set<string>(),
      zone: ZONE,
    },
    new Date(item.clock),
    false,
  );

  it("give the timetable the day's events, as a calendar has them", () => {
    const plan = planBlocks(content, TIMETABLE_FIRST);
    expect(plan.allDay.length + plan.timed.length).toBeGreaterThan(0);
    expect(plan.blocks.map((block) => block.id)).toEqual(["timetable", "task", "comment"]);
  });

  it("hold Husk in Vigtigt, which says why it has no task where the week plan marks none", () => {
    const pack = [{ subject: subjectNamer([])("IDR"), items: [packItem("Idrætstøj")] }];
    const bare = { ...content, important: [], pack };
    const plan = planBlocks(bare, TIMETABLE_FIRST);
    expect(plan.blocks.map((block) => block.id)).toEqual(["timetable", "task", "comment"]);
    expect([plan.pack, plan.important, plan.noImportant]).toEqual([pack, [], "noImportant"]);
    expect(
      planBlocks({ ...bare, pack: [] }, TIMETABLE_FIRST).blocks.map((block) => [
        block.id,
        block.empty,
      ]),
    ).toEqual([
      ["timetable", undefined],
      ["task", "noImportant"],
      ["comment", undefined],
    ]);
  });
});
