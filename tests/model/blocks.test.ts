import { describe, expect, it } from "vitest";

import { dayContent, DEFAULT_ORDER, planBlocks, TIMETABLE_FIRST } from "../../src/model/blocks.ts";
import { buildDays } from "../../src/model/days.ts";
import { subjectNamer } from "../../src/model/subjects.ts";
import { present } from "../fake-hass.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, ZONE } from "../fixtures/week.ts";

const RANGE = { start: "2026-10-26", end: "2026-11-09" };

describe("the order of the blocks", () => {
  it("is what to do and bring first, or the timetable first and then the rest", () => {
    expect(DEFAULT_ORDER).toEqual(["task", "pack", "timetable", "comment", "events", "birthdays"]);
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
      packing: [],
      weekPlan: true,
      timetabled: true,
      planMissing: new Set<string>(),
      zone: ZONE,
    },
    new Date(item.clock),
    false,
  );

  it("give the timetable the day's events, as a calendar has them", () => {
    const plan = planBlocks(content, DEFAULT_ORDER);
    expect(plan.allDay.length + plan.timed.length).toBeGreaterThan(0);
    expect(plan.blocks.map((block) => block.id)).toEqual(["task", "timetable", "comment"]);
  });

  it("hold Husk in Vigtigt, which says why it has no task where the week plan marks none", () => {
    const pack = [{ subject: subjectNamer([])("IDR"), items: ["Idrætstøj"] }];
    const bare = { ...content, important: [], pack };
    const plan = planBlocks(bare, DEFAULT_ORDER);
    expect(plan.blocks.map((block) => block.id)).toEqual(["task", "timetable", "comment"]);
    expect([plan.pack, plan.important, plan.noImportant]).toEqual([pack, [], "noImportant"]);
    expect(
      planBlocks({ ...bare, pack: [] }, DEFAULT_ORDER).blocks.map((block) => [
        block.id,
        block.empty,
      ]),
    ).toEqual([
      ["task", "noImportant"],
      ["timetable", undefined],
      ["comment", undefined],
    ]);
  });
});
