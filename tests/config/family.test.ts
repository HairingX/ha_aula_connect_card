import { afterEach, describe, expect, it } from "vitest";

import {
  DEFAULT_PATHS,
  parseFlag,
  parseBoardSettings,
  parsePaths,
  parsePeople,
  parseSickThreads,
  parseText,
  resolveActionConfig,
  resolveChildrenConfig,
  resolveImportantConfig,
  resolveOverviewConfig,
} from "../../src/config/family.ts";
import { assertDashboardConfig, dashboardForm } from "../../src/config/dashboard.ts";
import type { Thread } from "../../src/core/types.ts";
import {
  forget,
  rememberChildren,
  rememberLanguage,
  rememberThreads,
} from "../../src/core/memory.ts";
import { READ_THREADS, SECOND_ENTRY } from "../fixtures/family.ts";
import { CHILDREN } from "../fixtures/week.ts";

afterEach(() => {
  forget();
});

describe("the family's cards' configuration", () => {
  it("fills in the defaults", () => {
    expect(resolveChildrenConfig({})).toMatchObject({ children: [], people: [], lookSwitch: true });
    expect(resolveOverviewConfig({})).toMatchObject({
      paths: DEFAULT_PATHS,
      sickMessage: undefined,
      sender: undefined,
    });
    expect(resolveImportantConfig({})).toMatchObject({ children: [] });
    expect(resolveActionConfig({ sick_message: " ", sender: "" })).toMatchObject({
      sickMessage: undefined,
      sender: undefined,
    });
  });

  it("reads what is set", () => {
    expect(
      resolveChildrenConfig({
        people: [
          { child: "1001", person: " person.lille_ida " },
          { child: 1002, person: "person.oskar" },
        ],
        look_switch: false,
      }),
    ).toMatchObject({
      people: [
        { child: 1001, person: "person.lille_ida" },
        { child: 1002, person: "person.oskar" },
      ],
      lookSwitch: false,
    });
    expect(
      resolveOverviewConfig({
        look: "board",
        paths: { week: null, absence: false },
        sick_message: " {name} er syg. ",
        sender: "Peter Testesen",
      }),
    ).toMatchObject({
      paths: { important: "important", week: "week", absence: null },
      sickMessage: "{name} er syg.",
      sender: "Peter Testesen",
    });
    expect(resolveOverviewConfig({ look: "board" })).not.toHaveProperty("look");
  });

  it.each([
    [() => parsePeople("x"), "people: must be a list of children and people"],
    [() => parsePeople(["x"]), "people[0]: must be a mapping of child and person"],
    [
      () => parsePeople([{ child: "Ida", person: "person.ida" }]),
      "people[0].child: must be a child id, such as 1001",
    ],
    [
      () => parsePeople([{ child: 1001, person: "sensor.ida" }]),
      "people[0].person: must be a person, such as person.ida",
    ],
    [
      () => parsePeople([{ child: 1001 }]),
      "people[0].person: must be a person, such as person.ida",
    ],
    [() => parseBoardSettings("full"), "board: must be a mapping of its settings"],
    [() => parseBoardSettings({ clock: "round" }), "board.clock: must be digital or analog"],
    [() => parseSickThreads("501"), "sick_threads: must be a list of children and threads"],
    [() => parseSickThreads([501]), "sick_threads[0]: must be a mapping of child and thread"],
    [
      () => parseSickThreads([{ child: "Ida", thread: 501 }]),
      "sick_threads[0].child: must be a child id, such as 1001",
    ],
    [
      () => parseSickThreads([{ child: 1001, thread: "Sygdom" }]),
      "sick_threads[0].thread: must be a thread's id, such as 12345",
    ],
    [
      () => parseSickThreads([{ child: 1001, thread: 0 }]),
      "sick_threads[0].thread: must be a thread's id, such as 12345",
    ],
    [() => parseFlag("no", "sick_write"), "sick_write: must be true or false"],
    [() => parseFlag("yes", "look_switch"), "look_switch: must be true or false"],
    [
      () => parsePaths("important"),
      "paths: must be a mapping of important, week, absence, news, gallery, messages, contacts and notifications",
    ],
    [
      () => parsePaths({ events: "x" }),
      'paths: unknown key "events"; the keys are important, week, absence, news, gallery, messages, contacts and notifications',
    ],
    [() => parsePaths({ week: 3 }), "paths.week: must be false to leave the tile out"],
    [() => parsePaths({ week: "/aula/week" }), "paths.week: must be false to leave the tile out"],
    [() => parsePaths({ weekplan: false }), 'paths: unknown key "weekplan"'],
    [() => parseText(3, "sender"), "sender: must be a text"],
  ])("names what is wrong: %#", (parse, message) => {
    expect(parse).toThrow(message);
  });

  it("shows the board's school hours as times unless set otherwise", () => {
    expect(resolveOverviewConfig({}).board).toEqual({ clock: "digital" });
    expect(resolveOverviewConfig({ board: { clock: "analog" } }).board).toEqual({
      clock: "analog",
    });
  });

  it("leaves the pages to Home Assistant's tabs unless tabs is off", () => {
    expect(resolveOverviewConfig({}).tabs).toBe(true);
    expect(resolveOverviewConfig({ tabs: false }).tabs).toBe(false);
    expect(() => resolveOverviewConfig({ tabs: "yes" })).toThrow("tabs: must be true or false");
    expect(() => {
      assertDashboardConfig({ tabs: 1 });
    }).toThrow("tabs: must be true or false");
  });

  it("takes a configuration written with the overview's settings since left out", () => {
    const config = resolveOverviewConfig({
      new_overview: true,
      rows: { important: "list", important_max: 99 },
      columns: { important: "button" },
      board: { important: "button", important_max: 5, clock: "analog" },
    });
    expect(config.board).toEqual({ clock: "analog" });
    expect(() => {
      assertDashboardConfig({
        new_overview: false,
        rows: { important_max: 3 },
        board: { important: "list" },
      });
    }).not.toThrow();
  });

  it("reads each child's thread as numbers, whether written as text or not", () => {
    expect(parseSickThreads(null)).toEqual([]);
    expect(
      parseSickThreads([
        { child: "1001", thread: "501" },
        { child: 1002, thread: 77 },
      ]),
    ).toEqual([
      { child: 1001, thread: 501 },
      { child: 1002, thread: 77 },
    ]);
    expect(parseSickThreads([{ child: "1001" }, { child: 1002, thread: 77 }], true)).toEqual([
      { child: 1002, thread: 77 },
    ]);
    expect(resolveActionConfig({}).sickWrite).toBe(true);
    expect(resolveActionConfig({ sick_write: false }).sickWrite).toBe(false);
  });

  it("leaves out a person the editor is still filling in", () => {
    expect(parsePeople([{ child: "1001" }, { child: 1002, person: "person.oskar" }], true)).toEqual(
      [{ child: 1002, person: "person.oskar" }],
    );
  });
});

describe("the dashboard's editor, for the family's cards", () => {
  it("offers each child's threads that can be replied in, a shared one once", () => {
    rememberChildren(CHILDREN);
    const [open, closed] = READ_THREADS.threads as [Thread, Thread];
    rememberThreads(1001, READ_THREADS.threads);
    rememberThreads(1002, [
      open,
      closed,
      { ...open, thread_id: 9, subject: "Klassen", employees: [] },
    ]);
    const field = dashboardForm().schema.find((item) => item.name === "sick_threads");
    const options = (
      field as unknown as {
        selector: {
          object: { fields: { thread: { selector: { select: { options: unknown } } } } };
        };
      }
    ).selector.object.fields.thread.selector.select.options;
    expect(options).toEqual([
      { value: "501", label: "Ida, Oskar · Sygdom 3.B · Karen Lund" },
      { value: "9", label: "Oskar · Klassen" },
    ]);
  });

  it("offers the children and the guardians the integration lists", () => {
    rememberLanguage("da");
    rememberChildren([...CHILDREN, ...SECOND_ENTRY]);
    const form = dashboardForm();
    expect(form.schema.find((item) => item.name === "people")).toMatchObject({
      selector: {
        object: {
          fields: {
            child: {
              selector: {
                select: {
                  options: [
                    { value: "1001", label: "Ida" },
                    { value: "1002", label: "Oskar" },
                    { value: "1001", label: "Ida" },
                    { value: "1002", label: "Oskar" },
                  ],
                },
              },
            },
            person: { selector: { entity: { filter: { domain: "person" } } } },
          },
        },
      },
    });
    expect(dashboardForm().schema.find((item) => item.name === "sender")).toMatchObject({
      selector: { select: { options: ["Lise Testesen", "Peter Testesen"], custom_value: true } },
    });
  });

  it("checks a configuration with the cards' own rules, letting an unfinished person be", () => {
    const form = dashboardForm();
    expect(() => {
      form.assertConfig({ people: [{ child: "1001" }] });
    }).not.toThrow();
    expect(() => {
      form.assertConfig({ board: { clock: "round" } });
    }).toThrow("board.clock: must be digital or analog");
  });
});
