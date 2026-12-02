import { afterEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { assertDashboardConfig, dashboardForm, sharedWith } from "../../src/config/dashboard.ts";
import { followRename } from "../../src/config/form.ts";
import { forget, knownThreads } from "../../src/core/memory.ts";
import { AulaConnectDashboardEditor, DASHBOARD_EDITOR } from "../../src/ui/dashboard-editor.ts";
import { fakeHass, present, settle } from "../fake-hass.ts";
import { THREADS } from "../fixtures/family.ts";
import { CHILDREN } from "../fixtures/week.ts";

interface Form extends HTMLElement {
  hass?: unknown;
  data?: Record<string, unknown>;
  schema?: { name: string; selector?: { select?: { options?: unknown[] } } }[];
  computeLabel?: (schema: { name: string }) => string | undefined;
}

function editor(): AulaConnectDashboardEditor {
  const element = document.createElement(DASHBOARD_EDITOR) as AulaConnectDashboardEditor;
  document.body.append(element);
  return element;
}

function form(element: HTMLElement): Form {
  return present(element.querySelector<Form>("ha-form"));
}

afterEach(() => {
  document.body.replaceChildren();
  forget();
  vi.restoreAllMocks();
});

describe("the dashboard's editor", () => {
  it("shows the configuration in Home Assistant's form, with the children Aula Connect lists", async () => {
    const element = editor();
    const hass = fakeHass({ children: CHILDREN, language: "da" });
    element.hass = hass;
    element.setConfig({ type: "custom:aula-connect", sick: false });
    expect(form(element).data).toEqual({ type: "custom:aula-connect", sick: false });
    expect(form(element).hass).toBe(hass);
    await settle();
    const shown = form(element);
    expect(shown.schema?.map((field) => field.name)).toEqual([
      "children",
      "sick",
      "vacation",
      "board",
      "rows",
      "columns",
      "packing_group",
      "subject_names_group",
      "switch_time",
      "people",
      "sick_write",
      "sick_message",
      "sick_threads",
      "sender",
    ]);
    expect(shown.schema?.[0]?.selector?.select?.options).toHaveLength(CHILDREN.length);
    expect(shown.computeLabel?.({ name: "sick" })).toBe("Sygemelding");
  });

  it("offers the threads each child can be written about in, asking once for a child", async () => {
    const element = editor();
    const threads = vi.fn((message: Record<string, unknown>) => {
      if (message.child_id === 1002) throw new Error("not reachable");
      return THREADS;
    });
    const hass = fakeHass({
      children: [...CHILDREN, { ...present(CHILDREN[0]), entry_id: "entry-b" }],
      commands: { "aula_connect/threads": threads },
    });
    element.hass = hass;
    element.setConfig({ type: "custom:aula-connect" });
    await settle();
    expect(threads).toHaveBeenCalledTimes(2);
    expect(knownThreads().get(1001)).toEqual(THREADS.threads);
    expect(knownThreads().has(1002)).toBe(false);
  });

  it("tells Home Assistant each change as the whole configuration", () => {
    const element = editor();
    element.setConfig({ type: "custom:aula-connect" });
    const changed = vi.fn();
    element.addEventListener("config-changed", changed);
    const value = {
      type: "custom:aula-connect",
      packing: [{ subject: "Idræt", items: ["Taske"] }],
    };
    form(element).dispatchEvent(new CustomEvent("value-changed", { detail: { value } }));
    expect(changed.mock.calls[0]?.[0]).toMatchObject({ detail: { config: value } });
    expect(form(element).data).toEqual({ type: "custom:aula-connect" });
    element.setConfig(value);
    expect(form(element).data).toEqual(value);
  });

  it("shows the form without the children where Aula Connect cannot list them", async () => {
    const element = editor();
    element.hass = fakeHass({ childrenError: new Error("down") });
    element.hass = fakeHass();
    await settle();
    expect(form(element).schema?.[0]?.selector?.select?.options).toEqual([]);
  });

  it("leaves a configuration it cannot show to YAML", () => {
    expect(() => {
      editor().setConfig({ type: "custom:aula-connect", sick: "no" });
    }).toThrow("sick: must be true or false");
    expect(() => {
      dashboardForm().assertConfig({ switch_time: 1200 });
    }).toThrow("switch_time");
  });
});

describe("the dashboard's configuration", () => {
  it("is checked as each card checks it", () => {
    expect(() => {
      assertDashboardConfig({ vacation: 1 });
    }).toThrow("vacation: must be true or false");
    expect(() => {
      assertDashboardConfig({ people: "Ida" });
    }).toThrow("people");
    expect(() => {
      assertDashboardConfig({ pack_icons: "Cykel" });
    }).toThrow("pack_icons");
    expect(() => {
      assertDashboardConfig({ board: { clock: "round" } });
    }).toThrow("board.clock");
    expect(() => {
      assertDashboardConfig({ sick_message: 3 });
    }).toThrow("sick_message");
    expect(() => {
      assertDashboardConfig({ sender: 3 });
    }).toThrow("sender");
    expect(() => {
      assertDashboardConfig({ packing: [{ subject: "Idræt" }] }, true);
    }).not.toThrow();
  });

  it("gives a card nothing it does not have", () => {
    expect(sharedWith("aula-connect-news-card", { packing: [] })).toEqual({});
    expect(sharedWith("aula-connect-sick-card", { sender: "Lise", packing: [] })).toEqual({
      sender: "Lise",
    });
  });
});

describe("the things in the dashboard's editor", () => {
  const THINGS = [
    { name: "Håndklæde", icon: "mdi:shower-head" },
    { name: "Voks" },
    {
      name: "Idrætstaske",
      contents: [{ thing: "håndklæde" }, { thing: "Voks", for: "except", children: [1003] }],
    },
  ];
  const CONFIG = {
    type: "custom:aula-connect",
    things: THINGS,
    packing: [
      { subject: "Idræt", items: ["Idrætstaske", "HÅNDKLÆDE"], for: "only", children: [1001] },
      { subject: "Svømning", items: "Håndklæde" },
      { subject: "Musik" },
    ],
  };

  type Selector = Record<string, Record<string, unknown>>;
  interface Field {
    readonly label: string;
    readonly default?: unknown;
    readonly selector: Selector;
  }
  type Fields = Record<string, Field>;

  // The fields of the object selector named `name` in the packing group, by their key.
  function fieldsOf(shown: Form, name: string): Fields {
    const group = shown.schema?.find((field) => field.name === "packing_group") as unknown as {
      schema: { name: string; selector: { object: { fields: Fields } } }[];
    };
    return present(group.schema.find((field) => field.name === name)).selector.object.fields;
  }

  function changeTo(element: HTMLElement, value: Record<string, unknown>): unknown {
    const changed = vi.fn();
    element.addEventListener("config-changed", changed);
    form(element).dispatchEvent(new CustomEvent("value-changed", { detail: { value } }));
    return (changed.mock.calls[0]?.[0] as CustomEvent<{ config: unknown }>).detail.config;
  }

  function renamed(index: number, name: string): Record<string, unknown> {
    return {
      ...CONFIG,
      things: THINGS.map((thing, at) => (at === index ? { ...thing, name } : thing)),
    };
  }

  it("lists the things, each holding things chosen from those defined, for all, only or all but some", async () => {
    const element = editor();
    element.hass = fakeHass({ children: CHILDREN, language: "da" });
    element.setConfig(CONFIG);
    await settle();
    const shown = form(element);
    const group = shown.schema?.find((field) => field.name === "packing_group") as unknown as {
      schema: { name: string }[];
    };
    expect(group.schema.map((field) => field.name)).toEqual(["things", "packing", "pack_icons"]);
    expect(shown.computeLabel?.({ name: "things" })).toBe("Ting");
    const things = fieldsOf(shown, "things");
    expect(Object.keys(things)).toEqual(["name", "icon", "text", "contents"]);
    expect(things.icon?.selector).toEqual({ icon: {} });
    const parts = (things.contents?.selector.object as { fields: Fields }).fields;
    expect(parts.thing?.selector).toEqual({
      select: { mode: "dropdown", options: ["Håndklæde", "Voks", "Idrætstaske"] },
    });
    expect(parts.for).toMatchObject({ label: "Gælder for", default: "all" });
    expect(parts.for?.selector.select?.options).toEqual([
      { value: "all", label: "Alle børn" },
      { value: "only", label: "Kun de afkrydsede børn" },
      { value: "except", label: "Alle undtagen de afkrydsede børn" },
    ]);
    // The same choice of children as the dashboard's own.
    expect(parts.children?.selector).toEqual(shown.schema?.[0]?.selector);
    const packing = fieldsOf(shown, "packing");
    expect(packing.items?.selector).toEqual({
      select: { multiple: true, custom_value: true, options: ["Håndklæde", "Voks", "Idrætstaske"] },
    });
    expect(packing.for).toEqual(parts.for);
    expect(packing.children).toEqual(parts.children);
  });

  it("offers a thing as soon as it is named, and stays while a thing is being added", () => {
    const element = editor();
    element.setConfig({ type: "custom:aula-connect" });
    expect(fieldsOf(form(element), "packing").items?.selector.select?.options).toEqual([]);
    const adding = { things: [{ name: "Lup" }, { name: "" }, { name: "Taske", contents: [{}] }] };
    element.setConfig({ type: "custom:aula-connect", ...adding });
    expect(fieldsOf(form(element), "packing").items?.selector.select?.options).toEqual([
      "Lup",
      "Taske",
    ]);
    expect(() => {
      assertDashboardConfig(adding);
    }).toThrow("things[1].name: must be a name");
  });

  it("renames a thing wherever another thing or a packing rule names it", () => {
    const element = editor();
    element.setConfig(CONFIG);
    expect(changeTo(element, renamed(0, "Badehåndklæde"))).toEqual({
      ...renamed(0, "Badehåndklæde"),
      things: [
        { name: "Badehåndklæde", icon: "mdi:shower-head" },
        { name: "Voks" },
        {
          name: "Idrætstaske",
          contents: [
            { thing: "Badehåndklæde" },
            { thing: "Voks", for: "except", children: [1003] },
          ],
        },
      ],
      packing: [
        {
          subject: "Idræt",
          items: ["Idrætstaske", "Badehåndklæde"],
          for: "only",
          children: [1001],
        },
        { subject: "Svømning", items: "Badehåndklæde" },
        { subject: "Musik" },
      ],
    });
  });

  it("follows a rename where a row of the configuration is not one", () => {
    const before = {
      things: ["Lup", { name: "Voks" }, { name: "Taske", contents: ["Voks", { thing: "Voks" }] }],
      packing: ["Idræt"],
    };
    expect(
      followRename(before, { ...before, things: ["Lup", { name: "Vaks" }, before.things[2]] }),
    ).toEqual({
      things: ["Lup", { name: "Vaks" }, { name: "Taske", contents: ["Voks", { thing: "Vaks" }] }],
      packing: ["Idræt"],
    });
    expect(followRename({ things: [{ name: "A" }] }, { things: [{ name: "B" }] })).toEqual({
      things: [{ name: "B" }],
    });
  });

  it("renames nothing where no one thing was renamed", () => {
    const element = editor();
    element.setConfig(CONFIG);
    const moved = { ...CONFIG, things: [THINGS[1], THINGS[0], THINGS[2]] };
    expect(changeTo(element, moved)).toBe(moved);
    const twice = { ...CONFIG, things: [{ name: "A" }, { name: "B" }, THINGS[2]] };
    expect(changeTo(element, twice)).toBe(twice);
    const kept = renamed(1, "Håndklæde");
    expect(changeTo(element, kept)).toBe(kept);
    const added = { ...CONFIG, things: [...THINGS, { name: "Lup" }] };
    expect(changeTo(element, added)).toBe(added);
    const emptied = renamed(1, "");
    expect(changeTo(element, emptied)).toBe(emptied);
    element.setConfig({ type: "custom:aula-connect", things: [{ name: "" }] });
    const named = { type: "custom:aula-connect", things: [{ name: "Lup" }] };
    expect(changeTo(element, named)).toBe(named);
  });
});
