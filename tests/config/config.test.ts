import { afterEach, describe, expect, it } from "vitest";

import {
  forget,
  rememberChildren,
  rememberLanguage,
  rememberSubjects,
} from "../../src/core/memory.ts";
import { parseSwitchTime } from "../../src/config/common.ts";
import { dashboardForm } from "../../src/config/dashboard.ts";
import { resolveDayConfig } from "../../src/config/day.ts";
import { resolveWeekplanConfig } from "../../src/config/weekplan.ts";
import { resolveWeekConfig } from "../../src/config/week.ts";
import type { FormSchema } from "../../src/config/form.ts";
import { CHILDREN } from "../fixtures/week.ts";

afterEach(() => {
  forget();
});

const ALL = ["task", "pack", "timetable", "comment", "events", "birthdays"];
const WEEK = ["timetable", "task", "pack", "comment", "events", "birthdays"];

describe("the week card's configuration", () => {
  it("fills in the defaults", () => {
    expect(resolveWeekConfig({ type: "custom:aula-connect-week-card" })).toEqual({
      children: [],
      switchAt: 720,
      size: "normal",
      subjectNames: [],
      expandAbbreviations: true,
      packing: [],
      timetable: "compact",
      infoLines: 6,
      order: ["timetable"],
      show: {},
      blocks: WEEK,
      weeks: 2,
    });
  });

  it("keeps the children, shown in the order given", () => {
    expect(resolveWeekConfig({ children: [1002, 1001] }).children).toEqual([1002, 1001]);
  });

  it("refuses a child id written as text", () => {
    expect(() => resolveWeekConfig({ children: ["1001"] })).toThrow(
      new Error('children: "1001" is not a child id, which is a number such as 1001'),
    );
  });

  it("takes weeks: 1 and 2, as numbers or text", () => {
    expect(resolveWeekConfig({ weeks: 1 }).weeks).toBe(1);
    expect(resolveWeekConfig({ weeks: "2" }).weeks).toBe(2);
  });

  it("hides the blocks show turns off", () => {
    expect(resolveWeekConfig({ show: { timetable: false, birthdays: false } }).blocks).toEqual([
      "task",
      "pack",
      "comment",
      "events",
    ]);
  });

  it("refuses show.tasks, naming the blocks", () => {
    expect(() => resolveWeekConfig({ show: { tasks: false } })).toThrow(
      new Error(
        'show: unknown block "tasks"; the blocks are task, pack, timetable, comment, events, birthdays',
      ),
    );
  });

  it("accepts and ignores any key Home Assistant adds", () => {
    const config = resolveWeekConfig({ grid_options: { columns: 12 }, visibility: [] });
    expect(config).not.toHaveProperty("grid_options");
    expect(config.blocks).toEqual(WEEK);
  });

  it("shows a day's timetable first, unless order says otherwise", () => {
    expect(resolveWeekConfig({ order: ["task"] }).blocks).toEqual(ALL);
    expect(resolveWeekConfig({ order: [] }).blocks).toEqual(ALL);
  });
});

describe("checking a configuration", () => {
  it.each<[unknown, string]>([
    [null, "The configuration must be a mapping"],
    [{ children: "1001" }, "children: must be a list of child ids"],
    [{ children: ["Ida"] }, 'children: "Ida" is not a child id, which is a number such as 1001'],
    [{ weeks: 3 }, "weeks: must be 1 or 2, not 3"],
    [{ size: "huge" }, "size: must be normal or large"],
    [{ switch_time: "25:00" }, 'switch_time: "25:00" is not a time; write it as "12:00"'],
    [{ switch_time: true }, "switch_time: true is not a time"],
    [{ order: "timetable" }, "order: must be a list of blocks"],
    [
      { order: ["timetable", "pack", "lunch"] },
      'order[2]: unknown block "lunch"; the blocks are task, pack, timetable, comment, events, birthdays',
    ],
    [{ show: [] }, "show: must be a mapping of blocks to true or false"],
    [
      { show: { notes: false } },
      'show: unknown block "notes"; the blocks are task, pack, timetable, comment, events, birthdays',
    ],
    [{ show: { timetable: "no" } }, "show.timetable: must be true or false"],
    [{ packing: [{ subject: "Idræt" }] }, "packing[0].items: must name at least one thing"],
    [{ packing: [{ items: ["Tøj"] }] }, "packing[0].subject: must be a subject"],
    [{ packing: [{ subject: "Idræt", items: [3] }] }, "packing[0].items: must be things to bring"],
    [{ packing: ["Idræt"] }, "packing[0]: must be a mapping"],
    [
      { packing: [{ subject: "Idræt", item: "Tøj" }] },
      'packing[0]: unknown key "item"; the keys are subject and items',
    ],
    [
      { subject_names: [{ aula: "UUV" }] },
      "subject_names[0]: must give a name, a color or how it merges",
    ],
    [{ expand_abbreviations: "no" }, "expand_abbreviations: must be true or false"],
    [{ subject_names: [{ name: "Bevægelse" }] }, "subject_names[0].aula: must be a lesson title"],
    [
      { subject_names: [{ aula: "DAN", color: "red" }] },
      'subject_names[0].color: must be a colour such as "#e57373"',
    ],
    [
      { subject_names: [{ aula: "DAN", color: [1, 2] }] },
      'subject_names[0].color: must be a colour such as "#e57373"',
    ],
    [
      { subject_names: [{ aula: "DAN", color: ["a", 2, 3] }] },
      'subject_names[0].color: must be a colour such as "#e57373"',
    ],
    [
      { subject_names: [{ aula: "DAN", color: [1, 2, 300] }] },
      'subject_names[0].color: must be a colour such as "#e57373"',
    ],
    [
      { subject_names: [{ aula: "2Lær", merge: "always" }] },
      "subject_names[0].merge: must be overlap, equal or never",
    ],
    [
      { subject_names: [{ aula: "DAN", colour: "#ffffff" }] },
      'subject_names[0]: unknown key "colour"; the keys are aula, name, color and merge',
    ],
  ])("refuses %j: %s", (config, message) => {
    expect(() => resolveWeekConfig(config)).toThrow(message);
  });

  it("gives a subject a colour, as text or as the colour picker's, and a way to merge", () => {
    expect(
      resolveDayConfig({
        subject_names: [
          { aula: "DAN", color: "#E57373" },
          { aula: "MAT", color: [100, 181, 246.2], merge: "never" },
        ],
      }).subjectNames,
    ).toEqual([
      { aula: "DAN", name: undefined, color: "#e57373", merge: undefined },
      { aula: "MAT", name: undefined, color: "rgb(100 181 246)", merge: "never" },
    ]);
  });

  it("reads a colour written empty as none, and one left out as the built-in one", () => {
    expect(
      resolveDayConfig({
        subject_names: [
          { aula: "DAN", color: null },
          { aula: "MAT", color: "" },
          { aula: "ENG", name: "Engelsk", color: undefined },
        ],
      }).subjectNames,
    ).toEqual([
      { aula: "DAN", name: undefined, color: null, merge: undefined },
      { aula: "MAT", name: undefined, color: null, merge: undefined },
      { aula: "ENG", name: "Engelsk", color: undefined, merge: undefined },
    ]);
    expect(() => resolveDayConfig({ subject_names: [{ aula: "ENG", color: undefined }] })).toThrow(
      "subject_names[0]: must give a name, a color or how it merges",
    );
  });

  it("drops repeated blocks and counts emptied editor fields as absent", () => {
    const config = resolveDayConfig({
      order: ["comment", "comment", "", null, "task"],
      show: { events: null },
      switch_time: "",
      size: null,
      packing: [{ subject: " Idræt ", items: ["Idrætstøj", "", null] }],
      subject_names: null,
    });
    expect(config.order).toEqual(["comment", "task"]);
    expect(config.show).toEqual({});
    expect(config.switchAt).toBe(720);
    expect(config.size).toBe("normal");
    expect(config.packing).toEqual([{ subject: "Idræt", items: ["Idrætstøj"] }]);
  });

  it("takes one text as one thing to bring", () => {
    expect(
      resolveDayConfig({ packing: [{ subject: "Svømning", items: "Badetøj" }] }).packing,
    ).toEqual([{ subject: "Svømning", items: ["Badetøj"] }]);
  });

  it("gives every card the shared keys", () => {
    const shared = { children: [1001], switch_time: "07:30", size: "large" };
    expect(resolveWeekplanConfig({ ...shared, packing: [] })).toMatchObject({
      children: [1001],
      switchAt: 450,
      size: "large",
    });
    expect(resolveDayConfig(shared).blocks).toEqual([
      "task",
      "pack",
      "timetable",
      "comment",
      "events",
      "birthdays",
    ]);
  });

  it("puts Vigtigt, with Husk in it, first on a wall screen as anywhere, unless order says otherwise", () => {
    expect(resolveDayConfig({ size: "large" }).blocks.slice(0, 2)).toEqual(["task", "pack"]);
    expect(resolveWeekConfig({ size: "large", order: [] }).blocks.slice(0, 2)).toEqual([
      "task",
      "pack",
    ]);
    expect(resolveDayConfig({ size: "large", order: ["timetable"] }).blocks[0]).toBe("timetable");
  });
});

describe("the school day card's grouping", () => {
  it.each<[unknown, string]>([
    [undefined, "child"],
    ["", "child"],
    ["block", "block"],
  ])("is %j: %s", (groupBy, shown) => {
    expect(resolveDayConfig({ group_by: groupBy }).groupBy).toBe(shown);
  });

  it("refuses anything but block or child", () => {
    expect(() => resolveDayConfig({ group_by: "type" })).toThrow(
      "group_by: must be block or child",
    );
  });
});

describe("the week plan card's grouping", () => {
  it.each<[unknown, string]>([
    [undefined, "child"],
    ["", "child"],
    ["day", "day"],
  ])("is %j: %s", (groupBy, shown) => {
    expect(resolveWeekplanConfig({ group_by: groupBy }).groupBy).toBe(shown);
  });

  it("refuses anything but day or child", () => {
    expect(() => resolveWeekplanConfig({ group_by: "block" })).toThrow(
      "group_by: must be day or child",
    );
  });
});

describe("the week plan card's notes", () => {
  it.each<[unknown, string]>([
    [undefined, "all"],
    ["", "all"],
    ["tasks", "tasks"],
    ["comments", "comments"],
    ["all", "all"],
  ])("are %j: %s", (notes, shown) => {
    expect(resolveWeekplanConfig({ notes }).notes).toBe(shown);
  });

  it("refuse anything but tasks, comments or all", () => {
    expect(() => resolveWeekplanConfig({ notes: "important" })).toThrow(
      "notes: must be tasks, comments or all",
    );
  });
});

describe("the folded timetable and plan", () => {
  it("fold the timetable and the plan's notes after six lines, unless told otherwise", () => {
    expect(resolveDayConfig({})).toMatchObject({ timetable: "compact", infoLines: 6 });
    expect(resolveDayConfig({ timetable: "full", info_lines: 0 })).toMatchObject({
      timetable: "full",
      infoLines: 0,
    });
    expect(resolveWeekConfig({ timetable: "compact", info_lines: "10" })).toMatchObject({
      timetable: "compact",
      infoLines: 10,
    });
  });

  it.each([
    [{ timetable: "short" }, "timetable: must be compact or full"],
    [{ info_lines: 51 }, "info_lines: must be a whole number from 0 to 50, not 51"],
    [{ info_lines: -1 }, "info_lines: must be a whole number from 0 to 50, not -1"],
    [{ info_lines: 2.5 }, "info_lines: must be a whole number from 0 to 50, not 2.5"],
    [{ info_lines: "six" }, 'info_lines: must be a whole number from 0 to 50, not "six"'],
    [{ info_lines: true }, "info_lines: must be a whole number from 0 to 50, not true"],
  ])("refuses %j", (config, message) => {
    expect(() => resolveDayConfig(config)).toThrow(new Error(message));
  });
});

describe("the switch time", () => {
  it.each<[unknown, number | null]>([
    [undefined, 720],
    [null, 720],
    ["", 720],
    ["12:00", 720],
    ["12.00", 720],
    ["9:05", 545],
    ["12:00:30", 720],
    ["00:00", null],
    ["00:00:00", null],
    [0, null],
    [12, 720],
    [23, 1380],
    [60, 60],
    [720, 720],
    [1439, 1439],
    [3600, 60],
    [43_200, 720],
    [86_399, 1439],
    ["12", 720],
    [" 7 ", 420],
    ["0", null],
  ])("reads %j as %j", (value, minutes) => {
    expect(parseSwitchTime(value)).toBe(minutes);
  });

  it.each([
    ["12:60"],
    ["24:00"],
    ["24"],
    ["noon"],
    [24],
    [59],
    [1440],
    [3599],
    [86_400],
    [-1],
    [12.5],
  ])("refuses %j, saying how to write a time the editor can show", (value) => {
    expect(() => parseSwitchTime(value)).toThrow(
      new Error(`switch_time: ${JSON.stringify(value)} is not a time; write it as "12:00"`),
    );
  });
});

describe("rows the editor is still filling in", () => {
  const unfinished = {
    packing: [
      { subject: "Idræt", items: [] },
      { subject: "", items: ["Tøj"] },
      { subject: "Svømning", items: ["Badetøj"] },
    ],
    subject_names: [{ aula: "UUV" }, { name: "Bevægelse" }, { aula: "IDR", name: "Idræt" }],
  };

  it("are left out for the editor, which stays", () => {
    expect(resolveDayConfig(unfinished, true)).toMatchObject({
      packing: [{ subject: "Svømning", items: ["Badetøj"] }],
      subjectNames: [{ aula: "IDR", name: "Idræt" }],
    });
    expect(() => {
      dashboardForm().assertConfig(unfinished);
    }).not.toThrow();
  });

  it("are said by the card itself, with what they lack", () => {
    expect(() => resolveDayConfig({ packing: unfinished.packing })).toThrow(
      "packing[0].items: must name at least one thing",
    );
    expect(() => resolveDayConfig({ subject_names: unfinished.subject_names })).toThrow(
      "subject_names[0]: must give a name, a color or how it merges",
    );
  });

  it("still refuse what is not a row", () => {
    expect(() => resolveDayConfig({ packing: ["Idræt"] }, true)).toThrow(
      "packing[0]: must be a mapping",
    );
  });
});

describe("the editor", () => {
  it("lists the children the cards have seen, by their ids as YAML has them, and nothing else", () => {
    expect(dashboardForm().schema[0]).toEqual({
      name: "children",
      selector: { select: { multiple: true, mode: "list", options: [] } },
    });
    rememberChildren(CHILDREN);
    expect(dashboardForm().schema[0]).toEqual({
      name: "children",
      selector: {
        select: {
          multiple: true,
          mode: "list",
          options: [
            { value: 1001, label: "Ida · Bakkedal Skole" },
            { value: 1002, label: "Oskar · Bakkedal Skole" },
          ],
        },
      },
    });
  });

  it("shows only what it can show as the cards do, and says how to write the rest", () => {
    rememberChildren(CHILDREN);
    const form = dashboardForm();
    expect(() => {
      form.assertConfig({ children: [1001], switch_time: "07:30" });
    }).not.toThrow();
    expect(() => {
      form.assertConfig({ children: ["1001"] });
    }).toThrow('children: "1001" is not a child id, which is a number such as 1001');
    expect(() => {
      form.assertConfig({ switch_time: 720 });
    }).toThrow('switch_time: write the time as "12:00" to set it here');
    expect(() => {
      form.assertConfig({ switch_time: "12" });
    }).toThrow('switch_time: write the time as "12:00" to set it here');
  });

  it("offers the subjects seen, written out, for the things to bring and the names", () => {
    rememberSubjects(["IDR", "DAN", "Lejrskole", " "], ["Dansk", "Musik", ""]);
    const form = dashboardForm();
    const packing = form.schema.find((item) => item.name === "packing_group");
    expect(JSON.stringify(packing)).toContain('"options":["Dansk","Idræt","Lejrskole","Musik"]');
    const subjectNames = form.schema.find((item) => item.name === "subject_names_group");
    expect(JSON.stringify(subjectNames)).toContain('"options":["DAN","IDR","Lejrskole"]');
  });

  it("labels and explains the fields in Danish and English", () => {
    rememberLanguage("da");
    const da = dashboardForm();
    expect(da.computeLabel({ name: "packing" })).toBe("Fag og ting");
    expect(da.computeLabel({ name: "subject_names" })).toBe("Egne navne");
    expect(da.computeLabel({ name: "unknown" })).toBeUndefined();
    expect(da.computeHelper({ name: "switch_time" })).toBe(
      "Tomt felt = 12.00. Før dette klokkeslæt vises i dag; 00.00 viser i dag hele dagen.",
    );
    expect(da.computeHelper({ name: "sick_write", selector: { boolean: {} } })).toBeUndefined();
    rememberLanguage("en");
    const en = dashboardForm();
    expect(en.computeLabel({ name: "switch_time" })).toBe("Show the next school day from");
    expect(en.computeLabel({ name: "packing" })).toBe("Subjects and things");
    expect(en.computeLabel({ name: "subject_names" })).toBe("Your names");
    expect(en.schema.find((item) => item.name === "packing_group")).toMatchObject({
      title: "Things to bring",
    });
  });

  it("labels every field, as Home Assistant shows the key's name in place of an empty label", () => {
    rememberChildren(CHILDREN);
    const fieldsOf = (schema: readonly FormSchema[]): FormSchema[] =>
      schema.flatMap((field) => ("schema" in field ? fieldsOf(field.schema) : [field]));
    const form = dashboardForm();
    for (const field of fieldsOf(form.schema)) {
      expect(form.computeLabel(field), field.name).toBeTruthy();
    }
  });

  it("leaves a colour written as text to YAML, as its colour picker shows [r, g, b] only", () => {
    const form = dashboardForm();
    expect(() => {
      form.assertConfig({ subject_names: [{ aula: "DAN", color: "#e57373" }] });
    }).toThrow("subject_names: write a colour as [229, 115, 115] to set it here");
    expect(() => {
      form.assertConfig({ subject_names: [{ aula: "DAN", color: [229, 115, 115] }, null] });
    }).toThrow();
    expect(() => {
      form.assertConfig({ subject_names: [{ aula: "DAN", color: [229, 115, 115] }] });
    }).not.toThrow();
    expect(() => {
      form.assertConfig({
        subject_names: [
          { aula: "DAN", color: "" },
          { aula: "MAT", color: null },
        ],
      });
    }).not.toThrow();
  });
});
