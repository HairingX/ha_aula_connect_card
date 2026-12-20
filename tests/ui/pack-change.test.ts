import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setLook } from "../../src/core/selection.ts";
import type { Child, PackItem, WeekData } from "../../src/core/types.ts";
import { DEFAULT_LIMITS } from "../../src/core/limits.ts";

const PACK_TEXT_MAX = DEFAULT_LIMITS.pack_text;
import { CONTRACT } from "../contract.ts";
import {
  infoAnswer,
  lostCommand,
  present,
  rejectedWith,
  wsError,
  type FakeHass,
} from "../fake-hass.ts";
import { all, mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, packChange, packItem, packThing } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";

const OVERVIEW = "aula-connect-overview-card";
const WEEK = "aula-connect-week-card";
const THURSDAY = "2026-10-29";
const ADD = "aula_connect/pack/change/create";
const STANDARD = "aula_connect/pack/standard/update";
const PREVIEW = "aula_connect/pack/preview";
const CLOSE = "dialog .window-actions .text-button";
const EDIT = ".nx-pack .nx-pack-head .nx-action";
const SAVE = "dialog .pack-save";

const PACK: readonly PackItem[] = [
  packItem("Idrætstaske", {
    subject: "IDR",
    contents: [
      { name: "Håndklæde", icon: null },
      { name: "Indesko", icon: null },
    ],
  }),
  packItem("Badetøj", { subject: "IDR" }),
  packItem("Madpakke"),
];

/** Ida's Thursday with her things to bring; Oskar brings only his packed lunch. */
function packed(child: Child): WeekData {
  return {
    ...scenarioNamed("thu-1000").data(child),
    pack: { [THURSDAY]: child.child_id === 1001 ? [...PACK] : [packItem("Madpakke")] },
    things: [
      packThing("Idrætstaske", "mdi:bag-personal", false),
      packThing("Madpakke", null, false),
      packThing("Drikkedunk", "mdi:bottle-soda-outline", false),
    ],
  };
}

function options(more: Partial<MountOptions> = {}): MountOptions {
  return {
    week: packed,
    commands: { [ADD]: () => ({ changes: [] }), [STANDARD]: () => ({}) },
    ...more,
  };
}

function sent(
  card: { calls: readonly (readonly unknown[])[] },
  type = ADD,
): Record<string, unknown>[] {
  return card.calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === type);
}

/** The keys of the taps the saves of what is brought were sent with, in order. */
function keys(hass: FakeHass): unknown[] {
  return hass.requests
    .filter((each) => each.type === ADD || each.type === STANDARD)
    .map((each) => each.request);
}

/** The buttons of a kind in the window, by their label. */
function labels(card: Card, selector: string): string[] {
  return all(card, `dialog ${selector}`).map((element) => element.getAttribute("aria-label") ?? "");
}

async function out(card: Card, name: string): Promise<void> {
  await tap(card, `dialog .pack-out[aria-label="Tag ${name} ud"]`);
}

async function until(card: Card, value: string): Promise<void> {
  const select = find(card, "dialog .pack-until", undefined, HTMLSelectElement);
  select.value = value;
  select.dispatchEvent(new Event("change"));
  await settled(card);
}

/** Adds things at the place a button names: those of the list by name, and one typed. */
async function add(
  card: Card,
  button: string,
  names: readonly string[],
  typed = "",
): Promise<void> {
  await tap(card, "dialog .pack-add-line", button);
  for (const name of names) await tap(card, "dialog .choices .choice", name);
  if (typed !== "") await type(card, "dialog .pack-name", typed);
  await tap(card, "dialog .pack-pick-done");
}

const TWO = (): Child[] => [present(CHILDREN[0]), { ...present(CHILDREN[1]), entry_id: "entry-b" }];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/aula");
});

afterEach(async () => {
  unmountAll();
  forget();
  window.localStorage.clear();
  reloadSelection();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await new Promise((resolve) => setImmediate(resolve));
});

describe("the window that changes what is brought", () => {
  it("shows the child's list for the day, the day's own first, then each subject with what its things hold", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(card, EDIT)).toEqual(["Ret", "Ret"]);
    await tap(card, EDIT);
    expect(texts(card, "dialog .detail-title")).toEqual(["Ret hvad der skal med"]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["Torsdag 29. okt."]);
    expect(
      texts(card, 'dialog [aria-labelledby="pack-for"] [aria-pressed="true"] > span:last-child'),
    ).toEqual(["Ida"]);
    expect(texts(card, "dialog .pack-part-title")).toEqual(["Hele dagen", "Idræt"]);
    expect(texts(card, "dialog .pack-line")).toEqual([
      "Madpakke",
      "Idrætstaske",
      "Håndklæde",
      "Indesko",
      "Badetøj",
    ]);
    expect(texts(card, "dialog .pack-add-line")).toEqual([
      "Tilføj til dagen",
      "Tilføj i Idrætstaske",
      "Tilføj til Idræt",
    ]);
    expect(texts(card, "dialog .pack-lesson")).toEqual(["Tilføj til en anden time"]);
    expect(texts(card, SAVE)).toEqual(["Gem"]);
    expect(find(card, SAVE).disabled).toBe(true);
    expect(all(card, "dialog .pack-summary")).toEqual([]);
  });

  it("keeps a subject's things together, though Aula Connect lists them apart", async () => {
    const apart = (child: Child): WeekData => ({
      ...packed(child),
      pack: { [THURSDAY]: [PACK[0], PACK[2], PACK[1]].flatMap((item) => (item ? [item] : [])) },
    });
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: apart }));
    await tap(card, EDIT);
    expect(texts(card, "dialog .pack-part-title")).toEqual(["Hele dagen", "Idræt"]);
    expect(texts(card, "dialog .pack-line")).toEqual([
      "Madpakke",
      "Idrætstaske",
      "Håndklæde",
      "Indesko",
      "Badetøj",
    ]);
  });

  it("offers nothing to choose where everything is brought already, only to type a name", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: (child) => ({ ...packed(child), things: [packThing("Madpakke", null)] }),
      }),
    );
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til dagen");
    expect(all(card, "dialog .choices")).toEqual([]);
    expect(all(card, "dialog .pack-name")).toHaveLength(1);
  });

  it("takes back a thing chosen to add before it is added", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til Idræt");
    await tap(card, "dialog .choices .choice", "Madpakke");
    await tap(card, "dialog .choices .choice", "Drikkedunk");
    await tap(card, "dialog .choices .choice", "Madpakke");
    expect(texts(card, 'dialog .choices [aria-pressed="true"]')).toEqual(["Drikkedunk"]);
    await tap(card, "dialog .pack-pick-done");
    expect(texts(card, "dialog .pack-line.new")).toEqual(["DrikkedunkNy"]);
  });

  it("takes several things out and adds others, and saves them in one command, once", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await out(card, "Badetøj");
    await out(card, "Håndklæde");
    expect(texts(card, SAVE)).toEqual(["Gem 2 ændringer"]);
    await add(card, "Tilføj til dagen", ["Drikkedunk"], "Svømmebriller");
    expect(texts(card, "dialog .pack-line.gone")).toEqual([
      "HåndklædeTaget ud Byt Fortryd",
      "BadetøjTaget ud Byt Fortryd",
    ]);
    expect(texts(card, "dialog .pack-line.new")).toEqual(["DrikkedunkNy", "SvømmebrillerNy"]);
    expect(texts(card, "dialog .pack-summary li")).toEqual([
      "Ikke Badetøj til Idræt",
      "Ikke Håndklæde i Idrætstaske",
      "Også Drikkedunk for hele dagen",
      "Også Svømmebriller for hele dagen",
    ]);
    expect(texts(card, SAVE)).toEqual(["Gem 4 ændringer"]);
    await tap(card, SAVE);
    expect(keys(hass)).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/)]);
    expect(sent(hass.callWS.mock)).toEqual([
      {
        type: ADD,
        entry_id: "entry-a",
        child_ids: [1001],
        start: THURSDAY,
        end: "2026-10-30",
        changes: [
          {
            kind: "remove",
            where: { kind: "subject", name: "IDR" },
            thing: null,
            replaces: "Badetøj",
            icon: null,
          },
          {
            kind: "remove",
            where: { kind: "thing", name: "Idrætstaske" },
            thing: null,
            replaces: "Håndklæde",
            icon: null,
          },
          {
            kind: "add",
            where: { kind: "day", name: null },
            thing: "Drikkedunk",
            replaces: null,
            icon: null,
          },
          {
            kind: "add",
            where: { kind: "day", name: null },
            thing: "Svømmebriller",
            replaces: null,
            icon: "mdi:glasses",
          },
        ],
      },
    ]);
    expect(texts(card, "dialog .done-line")).toEqual(["De 4 ændringer er gemt."]);
    await tap(card, "dialog .filled-button");
    expect(windowText(card)).toBe("");
  });

  it("says a single change is saved, and gives the focus to Færdig", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        commands: {
          [ADD]: () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        },
      }),
    );
    await tap(card, EDIT);
    await out(card, "Badetøj");
    expect(texts(card, SAVE)).toEqual(["Gem 1 ændring"]);
    const save = find(card, SAVE);
    save.focus();
    save.click();
    await settled(card);
    expect(texts(card, SAVE)).toEqual(["Gemmer…"]);
    expect(root(card).activeElement).toBe(save);
    answer({ changes: [] });
    await settled(card);
    await vi.advanceTimersByTimeAsync(10);
    expect(texts(card, "dialog .done-line")).toEqual(["Ændringen er gemt."]);
    expect(root(card).activeElement).toBe(find(card, "dialog .filled-button", "Færdig"));
  });

  it("takes back what was done to a thing, and a thing added", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await out(card, "Badetøj");
    await vi.advanceTimersByTimeAsync(10);
    expect(root(card).activeElement).toBe(find(card, "dialog .pack-swap"));
    await add(card, "Tilføj til Idræt", ["Drikkedunk"]);
    expect(texts(card, SAVE)).toEqual(["Gem 2 ændringer"]);
    await tap(card, 'dialog .pack-undo[aria-label="Fortryd: Badetøj"]');
    expect(labels(card, ".pack-out")).toContain("Tag Badetøj ud");
    await tap(card, 'dialog .pack-out[aria-label="Tag Drikkedunk ud igen"]');
    expect(all(card, "dialog .pack-line.new")).toEqual([]);
    expect(texts(card, SAVE)).toEqual(["Gem"]);
    expect(find(card, SAVE).disabled).toBe(true);
  });

  it("swaps a thing taken out for one chosen or typed, and takes the swap back", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await out(card, "Badetøj");
    await tap(card, "dialog .pack-swap");
    expect(texts(card, "dialog .pack-pick-title")).toEqual(["Byt Badetøj ud med"]);
    expect(texts(card, "dialog .choices .choice")).toEqual(["Madpakke", "Drikkedunk"]);
    expect(find(card, "dialog .pack-pick-done").disabled).toBe(true);
    await tap(card, "dialog .choices .choice", "Madpakke");
    await tap(card, "dialog .choices .choice", "Drikkedunk");
    expect(texts(card, 'dialog .choices [aria-pressed="true"]')).toEqual(["Drikkedunk"]);
    await type(card, "dialog .pack-name", "Svømmebriller");
    expect(texts(card, 'dialog .choices [aria-pressed="true"]')).toEqual([]);
    await tap(card, "dialog .choices .choice", "Drikkedunk");
    expect(
      find<HTMLInputElement>(card, "dialog .pack-name", undefined, HTMLInputElement).value,
    ).toBe("");
    await tap(card, "dialog .choices .choice", "Drikkedunk");
    expect(find(card, "dialog .pack-pick-done").disabled).toBe(true);
    await tap(card, "dialog .choices .choice", "Drikkedunk");
    await tap(card, "dialog .pack-pick-done");
    expect(texts(card, "dialog .pack-line.swapped")).toEqual([
      "Drikkedunki stedet for Badetøj Fortryd",
    ]);
    expect(texts(card, "dialog .pack-summary li")).toEqual([
      "Drikkedunk i stedet for Badetøj til Idræt",
    ]);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      {
        kind: "replace",
        where: { kind: "subject", name: "IDR" },
        thing: "Drikkedunk",
        replaces: "Badetøj",
        icon: null,
      },
    ]);
  });

  it("takes a swap back to the thing as it was", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await out(card, "Badetøj");
    await tap(card, "dialog .pack-swap");
    await type(card, "dialog .pack-name", "Svømmebriller");
    await tap(card, "dialog .pack-pick-done");
    expect(texts(card, "dialog .pack-line.swapped")).toEqual([
      "Svømmebrilleri stedet for Badetøj Fortryd",
    ]);
    await tap(card, "dialog .pack-line.swapped .pack-undo");
    expect(all(card, "dialog .pack-line.swapped, dialog .pack-line.gone")).toEqual([]);
  });

  it("offers to add only what is not in that list already, and goes back to the list on Annullér", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til Idræt");
    expect(texts(card, "dialog .pack-pick-title")).toEqual(["Tilføj til Idræt"]);
    expect(texts(card, "dialog .choices .choice")).toEqual(["Madpakke", "Drikkedunk"]);
    await tap(card, CLOSE, "Annullér");
    expect(texts(card, "dialog .pack-part-title")).toEqual(["Hele dagen", "Idræt"]);
    await vi.advanceTimersByTimeAsync(10);
    expect(root(card).activeElement).toBe(find(card, "dialog .pack-add-line", "Tilføj til Idræt"));
    await add(card, "Tilføj til dagen", [], "Kage");
    await tap(card, "dialog .pack-add-line", "Tilføj til dagen");
    expect(texts(card, "dialog .choices .choice")).toEqual(["Drikkedunk"]);
    expect(find(card, "dialog .pack-pick-done").disabled).toBe(true);
    await type(card, "dialog .pack-name", "kage");
    await tap(card, "dialog .pack-pick-done");
    expect(texts(card, "dialog .pack-line.new")).toEqual(["KageNy"]);
  });

  it("offers no name longer than Aula Connect takes", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til dagen");
    const input = find<HTMLInputElement>(card, "dialog .pack-name", undefined, HTMLInputElement);
    expect(input.maxLength).toBe(PACK_TEXT_MAX);
    await type(card, "dialog .pack-name", "x".repeat(PACK_TEXT_MAX + 1));
    expect(find(card, "dialog .pack-pick-done").disabled).toBe(true);
    await type(card, "dialog .pack-name", ` ${"x".repeat(PACK_TEXT_MAX)} `);
    expect(find(card, "dialog .pack-pick-done").disabled).toBe(false);
  });

  it("limits_come_from_info: shapes the name by the bound Aula Connect tells", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ info: () => ({ ...infoAnswer(), limits: { ...CONTRACT.limits, pack_text: 12 } }) }),
    );
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til dagen");
    const input = find<HTMLInputElement>(card, "dialog .pack-name", undefined, HTMLInputElement);
    expect(input.maxLength).toBe(12);
  });

  it("adds to what a thing holds", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await add(card, "Tilføj i Idrætstaske", [], " Sæbe ");
    expect(texts(card, "dialog .pack-holds .pack-line")).toEqual([
      "Håndklæde",
      "Indesko",
      "SæbeNy",
    ]);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({
        kind: "add",
        where: { kind: "thing", name: "Idrætstaske" },
        thing: "Sæbe",
      }),
    ]);
  });

  it("matches what is brought to a lesson by its subject, whatever the dashboard renames it", async () => {
    const named = (child: Child): WeekData => ({
      ...packed(child),
      pack: {
        [THURSDAY]: child.child_id === 1001 ? [packItem("Badetøj", { subject: "Idræt" })] : [],
      },
    });
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: named,
        config: { subject_names: [{ aula: "IDR", name: "Gymnastik" }] },
      }),
    );
    await tap(card, EDIT);
    expect(texts(card, "dialog .pack-part-title")).toEqual(["Hele dagen", "Idræt"]);
    await tap(card, "dialog .pack-lesson");
    expect(texts(card, "dialog .choices .choice")).toEqual(["Dansk", "Engelsk"]);
  });

  it("adds a lesson of the day that brings nothing yet, and brings something for it", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await tap(card, "dialog .pack-lesson");
    expect(texts(card, "dialog .pack-pick-title")).toEqual(["Tilføj til en anden time"]);
    expect(texts(card, "dialog .choices .choice")).toEqual(["Dansk", "Engelsk"]);
    await tap(card, "dialog .choices .choice", "Dansk");
    expect(texts(card, "dialog .pack-part-title")).toEqual(["Hele dagen", "Idræt", "Dansk"]);
    await vi.advanceTimersByTimeAsync(10);
    expect(root(card).activeElement).toBe(find(card, "dialog .pack-add-line", "Tilføj til Dansk"));
    await tap(card, "dialog .pack-lesson");
    expect(texts(card, "dialog .choices .choice")).toEqual(["Engelsk"]);
    await tap(card, CLOSE, "Annullér");
    await add(card, "Tilføj til Dansk", ["Drikkedunk"]);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({ kind: "add", where: { kind: "subject", name: "DAN" } }),
    ]);
  });

  it("offers no other lesson where every lesson of the day is shown already", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await tap(card, "dialog .pack-lesson");
    await tap(card, "dialog .choices .choice", "Dansk");
    await tap(card, "dialog .pack-lesson");
    await tap(card, "dialog .choices .choice", "Engelsk");
    expect(all(card, "dialog .pack-lesson")).toEqual([]);
  });

  it("saves to a date not before the day, and the day after it is the end Aula Connect is sent", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    expect(texts(card, "dialog .pack-until option")).toEqual([
      "Kun torsdag 29. okt.",
      "Altid",
      "Til en dato",
    ]);
    await out(card, "Badetøj");
    await until(card, "date");
    expect(find(card, SAVE).disabled).toBe(true);
    await type(card, 'dialog .date-field input[type="date"]', "2026-10-28");
    expect(find(card, SAVE).disabled).toBe(true);
    await type(card, 'dialog .date-field input[type="date"]', "2026-11-05");
    expect(find(card, SAVE).disabled).toBe(false);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock).map((message) => [message.start, message.end])).toEqual([
      [THURSDAY, "2026-11-06"],
    ]);
  });

  it("saves always as a change of the family's standard, for every child chosen, under a key of the tap", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await out(card, "Badetøj");
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await until(card, "always");
    expect(all(card, "dialog .date-field")).toEqual([]);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)).toEqual([]);
    expect(sent(hass.callWS.mock, STANDARD)).toEqual([
      {
        type: STANDARD,
        entry_id: "entry-a",
        child_ids: [1001, 1002],
        changes: [
          {
            kind: "remove",
            where: { kind: "subject", name: "IDR" },
            thing: null,
            replaces: "Badetøj",
            icon: null,
          },
        ],
      },
    ]);
    expect(keys(hass)).toEqual([expect.stringMatching(/^[0-9a-f]{32}$/)]);
    expect(texts(card, "dialog .done-line")).toEqual(["Ændringen er gemt."]);
  });

  it("previews always as the standard would have it, and the day alone as a change of that day", async () => {
    const preview = vi.fn(() => ({ children: [] }));
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { [STANDARD]: () => ({}), [PREVIEW]: preview } }),
    );
    await tap(card, EDIT);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await until(card, "always");
    expect(preview).not.toHaveBeenCalled();
    await out(card, "Badetøj");
    expect(preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ child_ids: [1002], standard: true }),
    );
    await until(card, "day");
    expect(preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ child_ids: [1002], standard: false }),
    );
    expect(preview).toHaveBeenCalledTimes(2);
  });

  it("saves the same changes for the other children chosen, noting those Aula Connect previews change nothing for one", async () => {
    // Oskar brings no swimwear: taking it out changes nothing for him.
    const preview = vi.fn((message: Record<string, unknown>) => ({
      children: (message.child_ids as number[]).map((id) => ({
        child_id: id,
        pack: [],
        idle: (message.changes as { replaces: string | null }[]).flatMap((change, index) =>
          change.replaces === "Badetøj" ? [index] : [],
        ),
      })),
    }));
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { [ADD]: () => ({ changes: [] }), [PREVIEW]: preview } }),
    );
    await tap(card, EDIT);
    await settled(card);
    expect(preview).not.toHaveBeenCalled();
    expect(texts(card, 'dialog [aria-labelledby="pack-for"] .choice > span:last-child')).toEqual([
      "Ida",
      "Oskar",
    ]);
    await out(card, "Badetøj");
    await out(card, "Madpakke");
    expect(preview).not.toHaveBeenCalled();
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    expect(preview).toHaveBeenLastCalledWith(
      expect.objectContaining({ entry_id: "entry-a", child_ids: [1002], date: THURSDAY }),
    );
    expect(texts(card, "dialog .pack-summary .pack-idle")).toEqual([
      "Ændrer intet for Oskar: Ikke Badetøj til Idræt",
    ]);
    await tap(card, 'dialog .pack-undo[aria-label="Fortryd: Badetøj"]');
    expect(all(card, "dialog .pack-idle")).toEqual([]);
    await out(card, "Badetøj");
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Ida");
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Ida");
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)).toEqual([
      expect.objectContaining({ entry_id: "entry-a", child_ids: [1001, 1002] }),
    ]);
  });

  it("asks what the changes make of another login's child through that login", async () => {
    const preview = vi.fn((message: Record<string, unknown>) => ({
      children: [{ child_id: 1002, pack: [], idle: message.entry_id === "entry-b" ? [0] : [] }],
    }));
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        children: TWO(),
        commands: { [ADD]: () => ({ changes: [] }), [PREVIEW]: preview },
      }),
    );
    await tap(card, EDIT);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    expect(preview).not.toHaveBeenCalled();
    await out(card, "Badetøj");
    expect(preview.mock.calls.map(([message]) => [message.entry_id, message.child_ids])).toEqual([
      ["entry-b", [1002]],
    ]);
    expect(texts(card, "dialog .pack-idle")).toEqual([
      "Ændrer intet for Oskar: Ikke Badetøj til Idræt",
    ]);
  });

  it("offers only the children whose entry allows changes, and asks no one where only one is", async () => {
    const children = [present(CHILDREN[0]), { ...present(CHILDREN[1]), allowed: [] }];
    const { card } = await mount(OVERVIEW, "thu-1000", options({ children }));
    await tap(card, EDIT);
    expect(all(card, '[aria-labelledby="pack-for"]')).toEqual([]);
  });

  it("opens with what to add for the day for a child who brings nothing", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: (child) => ({
          ...packed(child),
          pack: child.child_id === 1001 ? { [THURSDAY]: [...PACK] } : {},
        }),
      }),
    );
    await tap(card, ".nx-pack-none .pack-add");
    expect(texts(card, "dialog .pack-pick-title")).toEqual(["Tilføj til dagen"]);
    await tap(card, "dialog .choices .choice", "Madpakke");
    await tap(card, "dialog .pack-pick-done");
    expect(texts(card, "dialog .pack-part-title")).toEqual(["Hele dagen"]);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]).toMatchObject({ child_ids: [1002] });
  });

  it("is offered on a day of the week the child brings nothing, where the login allows it", async () => {
    const nothing = (child: Child): WeekData => ({ ...packed(child), pack: {} });
    const config = { children: [1001] };
    const { card } = await mount(WEEK, "thu-1010", options({ week: nothing, config }));
    const empty = '[data-block="task"] .note-pack';
    expect(texts(card, `${empty} .pack-none`)).toContain("Intet");
    await tap(card, `${empty} .pack-add`);
    expect(texts(card, "dialog .pack-pick-title")).toEqual(["Tilføj til dagen"]);
    unmountAll();
    const children = CHILDREN.map((child) => ({ ...child, allowed: [] }));
    const other = await mount(WEEK, "thu-1010", options({ week: nothing, config, children }));
    expect(all(other.card, empty)).toEqual([]);
  });

  it("stands at the board's heading, in the week's Husk, and in a column", async () => {
    setLook("board");
    const { card: board } = await mount(OVERVIEW, "thu-1000", options());
    await tap(board, ".nx-board-pack .nx-pack-head .nx-action");
    expect(texts(board, "dialog .detail-title")).toEqual(["Ret hvad der skal med"]);
    unmountAll();
    setLook("columns");
    const { card: columns } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(columns, EDIT)).toEqual(["Ret", "Ret"]);
    unmountAll();
    const { card: week } = await mount(WEEK, "thu-1010", options({ config: { children: [1001] } }));
    await tap(week, '[data-block="task"] .note-pack .pack-edit');
    expect(texts(week, "dialog .detail-meta")).toEqual(["Torsdag 29. okt."]);
  });
});

describe("a thing added in the window", () => {
  const SWIM = packItem("Svømmetaske", {
    icon: "mdi:bag-personal",
    contents: [
      { name: "Badetøj", icon: null },
      { name: "Håndklæde", icon: null },
    ],
    changed: true,
  });
  const swimming = (child: Child): WeekData => ({
    ...packed(child),
    things: [...packed(child).things, packThing("Svømmetaske", "mdi:bag-personal")],
  });
  const answer = (pack: readonly PackItem[], idle: readonly number[] = []) => ({
    children: [{ child_id: 1001, pack, idle }],
  });

  it("shows what it holds, as Aula Connect previews it, and is added to and taken from before saving", async () => {
    const preview = vi.fn(() => answer([...PACK, SWIM]));
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: swimming, commands: { [ADD]: () => ({ changes: [] }), [PREVIEW]: preview } }),
    );
    await tap(card, EDIT);
    expect(preview).not.toHaveBeenCalled();
    await add(card, "Tilføj til dagen", ["Svømmetaske"]);
    expect(preview).toHaveBeenCalledTimes(1);
    expect(preview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: PREVIEW,
        entry_id: "entry-a",
        child_ids: [1001],
        date: THURSDAY,
        changes: [
          expect.objectContaining({
            kind: "add",
            where: { kind: "day", name: null },
            thing: "Svømmetaske",
          }),
        ],
      }),
    );
    expect(texts(card, "dialog .pack-holds .pack-line")).toEqual([
      "Badetøj",
      "Håndklæde",
      "Håndklæde",
      "Indesko",
    ]);
    await tap(card, 'dialog .pack-holds .pack-out[aria-label="Tag Badetøj ud"]');
    await add(card, "Tilføj i Svømmetaske", [], "Sæbe");
    expect(texts(card, "dialog .pack-holds .pack-line")).toEqual([
      "BadetøjTaget ud Byt Fortryd",
      "Håndklæde",
      "SæbeNy",
      "Håndklæde",
      "Indesko",
    ]);
    expect(preview).toHaveBeenCalledTimes(1);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({
        kind: "add",
        where: { kind: "day", name: null },
        thing: "Svømmetaske",
      }),
      expect.objectContaining({
        kind: "remove",
        where: { kind: "thing", name: "Svømmetaske" },
        replaces: "Badetøj",
      }),
      expect.objectContaining({
        kind: "add",
        where: { kind: "thing", name: "Svømmetaske" },
        thing: "Sæbe",
      }),
    ]);
  });

  it("shows what a thing swapped in holds, and offers only what it does not hold already", async () => {
    const preview = vi.fn(() => answer([...PACK, SWIM]));
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: swimming, commands: { [ADD]: () => ({ changes: [] }), [PREVIEW]: preview } }),
    );
    await tap(card, EDIT);
    await out(card, "Idrætstaske");
    await tap(card, 'dialog .pack-swap[aria-label="Byt Idrætstaske ud med"]');
    await tap(card, "dialog .choices .choice", "Svømmetaske");
    await tap(card, "dialog .pack-pick-done");
    expect(preview).toHaveBeenLastCalledWith(
      expect.objectContaining({
        changes: [expect.objectContaining({ kind: "replace", thing: "Svømmetaske" })],
      }),
    );
    expect(texts(card, "dialog .pack-holds .pack-line")).toEqual(["Badetøj", "Håndklæde"]);
    await tap(card, "dialog .pack-add-line", "Tilføj i Svømmetaske");
    expect(texts(card, "dialog .choices .choice")).not.toContain("Badetøj");
    await tap(card, "dialog .window-actions .text-button", "Annullér");
    await out(card, "Håndklæde");
    await tap(card, 'dialog .pack-swap[aria-label="Byt Håndklæde ud med"]');
    await tap(card, "dialog .choices .choice", "Drikkedunk");
    await tap(card, "dialog .pack-pick-done");
    expect(all(card, "dialog .pack-holds .pack-holds")).toEqual([]);
    expect(texts(card, "dialog .pack-holds .pack-line.swapped")).toEqual([
      "Drikkedunki stedet for Håndklæde Fortryd",
    ]);
  });

  it("shows nothing below a thing added that Aula Connect does not preview", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: swimming }));
    await tap(card, EDIT);
    await add(card, "Tilføj til dagen", ["Svømmetaske"]);
    expect(all(card, "dialog .pack-holds")).toHaveLength(1);
    expect(texts(card, "dialog .pack-line.new")).toEqual(["SvømmetaskeNy"]);
  });

  it("is added to before saving, though it holds nothing, a thing typed by name too", async () => {
    const HAT = packItem("Nissehue", { icon: "mdi:hat-fedora", changed: true });
    const preview = vi.fn(() => answer([...PACK, HAT]));
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { [ADD]: () => ({ changes: [] }), [PREVIEW]: preview } }),
    );
    await tap(card, EDIT);
    await add(card, "Tilføj til dagen", [], "Nissehue");
    await tap(card, 'dialog .pack-line.new .pack-in[aria-label="Tilføj i Nissehue"]');
    expect(texts(card, "dialog .pack-pick-title")).toEqual(["Tilføj i Nissehue"]);
    await type(card, "dialog .pack-name", "Bjælde");
    await tap(card, "dialog .pack-pick-done");
    expect(texts(card, "dialog .pack-holds .pack-line.new")).toEqual(["BjældeNy"]);
    expect(texts(card, "dialog .pack-add-line")).toContain("Tilføj i Nissehue");
    expect(all(card, 'dialog .pack-in[aria-label="Tilføj i Nissehue"]')).toEqual([]);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({
        kind: "add",
        where: { kind: "day", name: null },
        thing: "Nissehue",
      }),
      expect.objectContaining({
        kind: "add",
        where: { kind: "thing", name: "Nissehue" },
        thing: "Bjælde",
      }),
    ]);
  });

  it("offers to add to every thing of the list that holds nothing, and to none it holds", async () => {
    const lunch = (child: Child): WeekData => ({
      ...packed(child),
      pack: {
        [THURSDAY]: [
          packItem("Madpakke"),
          packItem("Idrætstaske", { contents: [{ name: "Håndklæde", icon: null }] }),
        ],
      },
    });
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: lunch }));
    await tap(card, EDIT);
    expect(all(card, "dialog .pack-in").map((button) => button.getAttribute("aria-label"))).toEqual(
      ["Tilføj i Madpakke"],
    );
  });

  it("keeps the last list while a preview is on its way, and counts only the newest answer", async () => {
    const answers: ((value: unknown) => void)[] = [];
    const preview = vi.fn(
      () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    );
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: swimming, commands: { [ADD]: () => ({ changes: [] }), [PREVIEW]: preview } }),
    );
    await tap(card, EDIT);
    expect(
      find(card, "dialog .pack-parts", undefined, HTMLDivElement).getAttribute("aria-busy"),
    ).toBe("false");
    await add(card, "Tilføj til dagen", ["Svømmetaske"]);
    expect(
      find(card, "dialog .pack-parts", undefined, HTMLDivElement).getAttribute("aria-busy"),
    ).toBe("true");
    answers[0]?.(answer([...PACK, SWIM]));
    await settled(card);
    expect(
      find(card, "dialog .pack-parts", undefined, HTMLDivElement).getAttribute("aria-busy"),
    ).toBe("false");
    expect(texts(card, "dialog .pack-holds .pack-line")).toEqual([
      "Badetøj",
      "Håndklæde",
      "Håndklæde",
      "Indesko",
    ]);
    await add(card, "Tilføj til dagen", ["Drikkedunk"]);
    await add(card, "Tilføj til dagen", [], "Kage");
    expect(texts(card, "dialog .pack-holds .pack-line")).toEqual([
      "Badetøj",
      "Håndklæde",
      "Håndklæde",
      "Indesko",
    ]);
    const fuller = { ...SWIM, contents: [...SWIM.contents, { name: "Shampoo", icon: null }] };
    answers[2]?.(answer([...PACK, fuller]));
    await settled(card);
    answers[1]?.(answer([...PACK, { ...SWIM, contents: [] }]));
    await settled(card);
    expect(texts(card, "dialog .pack-holds .pack-line")).toEqual([
      "Badetøj",
      "Håndklæde",
      "Shampoo",
      "Håndklæde",
      "Indesko",
    ]);
    expect(
      find(card, "dialog .pack-parts", undefined, HTMLDivElement).getAttribute("aria-busy"),
    ).toBe("false");
  });

  it("says so where the preview failed, offers it again, and still saves", async () => {
    let fail = true;
    const preview = vi.fn(() =>
      fail ? rejectedWith(wsError("unknown_command", "Unknown command.")) : answer([...PACK, SWIM]),
    );
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: swimming, commands: { [ADD]: () => ({ changes: [] }), [PREVIEW]: preview } }),
    );
    await tap(card, EDIT);
    await add(card, "Tilføj til dagen", ["Svømmetaske"]);
    expect(windowText(card)).toContain("Kunne ikke vise, hvad ændringerne gør ved dagen.");
    expect(all(card, "dialog .pack-holds")).toHaveLength(1);
    expect(find(card, SAVE).disabled).toBe(false);
    fail = false;
    await tap(card, "dialog .pack-preview-retry");
    expect(preview).toHaveBeenCalledTimes(2);
    expect(all(card, "dialog .pack-preview-failed")).toEqual([]);
    expect(texts(card, "dialog .pack-holds .pack-line")).toContain("Badetøj");
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)).toHaveLength(1);
  });
});

describe("the window opened from a thing's window", () => {
  it("opens at the thing, with the focus on it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-edit");
    expect(texts(card, "dialog .pack-part-title")).toEqual(["Hele dagen", "Idræt"]);
    await vi.advanceTimersByTimeAsync(10);
    expect(root(card).activeElement).toBe(
      find(card, 'dialog .pack-out[aria-label="Tag Idrætstaske ud"]'),
    );
  });

  it("offers to add to a thing that holds nothing yet", async () => {
    const lunch = (child: Child): WeekData => ({
      ...packed(child),
      pack: { [THURSDAY]: [packItem("Madpakke")] },
      changes: [
        packChange("c1", {
          from: THURSDAY,
          to: THURSDAY,
          kind: "add",
          where: { kind: "day", name: null },
          thing: "Madpakke",
          replaces: null,
        }),
      ],
    });
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ week: lunch }));
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-edit");
    expect(texts(card, "dialog .pack-add-line")).toEqual(["Tilføj i Madpakke", "Tilføj til dagen"]);
    await add(card, "Tilføj i Madpakke", [], "Gaffel");
    expect(texts(card, "dialog .pack-add-line")).toEqual(["Tilføj i Madpakke", "Tilføj til dagen"]);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({ where: { kind: "thing", name: "Madpakke" }, thing: "Gaffel" }),
    ]);
  });
});

describe("the icon of a thing typed", () => {
  function icons(card: Card, which = ""): string[] {
    return labels(card, `[aria-labelledby="pack-icon"] .icon-choice:not(.icon-more)${which}`);
  }

  it("is guessed by the name, offered with four more, and saved with the change", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til dagen");
    expect(icons(card)).toEqual([]);
    await type(card, "dialog .pack-name", "Gummistøvler");
    expect(texts(card, "dialog #pack-icon")).toEqual(["Ikon (valgfrit)"]);
    expect(icons(card)).toEqual(["Sko", "Taske", "Tøj", "Mad", "Drikkedunk"]);
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Sko"]);
    await tap(card, "dialog .pack-pick-done");
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({ thing: "Gummistøvler", icon: "mdi:shoe-sneaker" }),
    ]);
  });

  it("is chosen from every icon, and taken away by tapping it again", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til dagen");
    await type(card, "dialog .pack-name", "Skovtur");
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Skov"]);
    await tap(card, "dialog .icon-more");
    expect(icons(card)).toHaveLength(41);
    await tap(card, 'dialog .icon-choice[aria-label="Kamera"]');
    expect(icons(card, '[aria-pressed="true"]')).toEqual(["Kamera"]);
    await tap(card, "dialog .icon-more");
    await tap(card, 'dialog .icon-choice[aria-label="Kamera"]');
    expect(icons(card, '[aria-pressed="true"]')).toEqual([]);
    await tap(card, "dialog .pack-pick-done");
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({ thing: "Skovtur", icon: null }),
    ]);
  });

  it("is not asked for a thing of the standard, which has its own", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til dagen");
    await type(card, "dialog .pack-name", "drikkedunk");
    expect(icons(card)).toEqual([]);
  });

  it("offers first the icons of the things typed before", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: (child) => ({
          ...packed(child),
          used: [packThing("Kastanjer", "mdi:camera-outline"), packThing("Kage", null)],
        }),
      }),
    );
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til dagen");
    await type(card, "dialog .pack-name", "Blyant");
    expect(icons(card)).toContain("Kamera");
  });

  it("offers the things typed before, with the icon they had", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: (child) => ({
          ...packed(child),
          used: [packThing("Kastanjer", "mdi:camera-outline"), packThing("Drikkedunk", null)],
        }),
      }),
    );
    await tap(card, EDIT);
    await tap(card, "dialog .pack-add-line", "Tilføj til Idræt");
    expect(texts(card, "dialog .choices .choice")).toEqual(["Madpakke", "Drikkedunk", "Kastanjer"]);
    await tap(card, "dialog .choices .choice", "Kastanjer");
    await tap(card, "dialog .pack-pick-done");
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({ thing: "Kastanjer", icon: "mdi:camera-outline" }),
    ]);
  });
});

describe("the icon of a thing on the list", () => {
  const ICON = "aula_connect/pack/thing/update";
  const SET = (message: Record<string, unknown>) => ({
    thing: { name: String(message.thing), icon: message.icon },
  });
  const NUTS = packItem("Kastanjer", { changed: true });
  const BRINGS = [
    packChange("c4", {
      from: THURSDAY,
      to: THURSDAY,
      kind: "add",
      where: { kind: "day", name: null },
      thing: "Kastanjer",
      replaces: null,
    }),
    packChange("c5", {
      from: "2026-10-26",
      to: null,
      kind: "add",
      where: { kind: "subject", name: "IDR" },
      thing: "kastanjer ",
      replaces: null,
    }),
  ];

  function brought(icon: string | null = null): (child: Child) => WeekData {
    return (child) => ({
      ...packed(child),
      ...(child.child_id === 1001
        ? { pack: { [THURSDAY]: [...PACK, { ...NUTS, icon }] }, changes: BRINGS }
        : {}),
    });
  }

  function chosen(card: Card): string[] {
    return labels(card, '[aria-labelledby="line-icon"] .icon-choice[aria-pressed="true"]');
  }

  function iconSets(card: { calls: readonly (readonly unknown[])[] }): unknown[] {
    return card.calls
      .map(([message]) => message as Record<string, unknown>)
      .filter((message) => message.type === ICON);
  }

  it("is chosen on the line of a thing a change brings, and set on the thing with the save", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: brought(), commands: { [ADD]: () => ({ changes: [] }), [ICON]: SET } }),
    );
    await tap(card, EDIT);
    expect(labels(card, ".pack-line-icon")).toEqual(["Ikon til Kastanjer"]);
    await tap(card, 'dialog .pack-line-icon[aria-label="Ikon til Kastanjer"]');
    expect(texts(card, "dialog #line-icon")).toEqual(["Ikon (valgfrit)"]);
    expect(chosen(card)).toEqual([]);
    await tap(card, 'dialog [aria-labelledby="line-icon"] .icon-choice[aria-label="Blade"]');
    expect(chosen(card)).toEqual(["Blade"]);
    expect(texts(card, "dialog .pack-summary li")).toEqual(["Ikon til Kastanjer"]);
    expect(texts(card, SAVE)).toEqual(["Gem 1 ændring"]);
    expect(iconSets(hass.callWS.mock)).toEqual([]);
    await tap(card, SAVE);
    expect(iconSets(hass.callWS.mock)).toEqual([
      { type: ICON, entry_id: "entry-a", thing: "Kastanjer", icon: "mdi:leaf" },
    ]);
    expect(sent(hass.callWS.mock)).toEqual([]);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("is chosen on the line of a thing added, and saved with the change, the others as they were", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, EDIT);
    await out(card, "Badetøj");
    await add(card, "Tilføj til dagen", [], "Gummistøvler");
    await tap(card, 'dialog .pack-line-icon[aria-label="Ikon til Gummistøvler"]');
    expect(chosen(card)).toEqual(["Sko"]);
    await tap(card, 'dialog [aria-labelledby="line-icon"] .icon-choice[aria-label="Sko"]');
    expect(chosen(card)).toEqual([]);
    await tap(card, SAVE);
    expect(sent(hass.callWS.mock)[0]?.changes).toEqual([
      expect.objectContaining({ kind: "remove", replaces: "Badetøj" }),
      expect.objectContaining({ thing: "Gummistøvler", icon: null }),
    ]);
  });

  it("is sent with the window's other changes, and offered again where it failed", async () => {
    const set = vi
      .fn<(message: Record<string, unknown>) => unknown>(SET)
      .mockImplementationOnce(() => {
        throw wsError("not_found", "x", "thing_not_found");
      });
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: brought("mdi:leaf"),
        commands: { [ADD]: () => ({ changes: [] }), [ICON]: set },
      }),
    );
    await tap(card, EDIT);
    await out(card, "Badetøj");
    await tap(card, 'dialog .pack-line-icon[aria-label="Ikon til Kastanjer"]');
    expect(chosen(card)).toEqual(["Blade"]);
    await tap(card, 'dialog [aria-labelledby="line-icon"] .icon-choice[aria-label="Taske"]');
    expect(texts(card, SAVE)).toEqual(["Gem 2 ændringer"]);
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toHaveLength(1);
    expect(sent(hass.callWS.mock)).toEqual([]);
    await tap(card, SAVE);
    expect(iconSets(hass.callWS.mock)).toHaveLength(2);
    expect(sent(hass.callWS.mock)).toHaveLength(1);
    expect(windowText(card)).toContain("De 2 ændringer er gemt.");
  });

  it("alone is saved for no period, as it is the thing's for every day", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: brought(), commands: { [ICON]: SET } }),
    );
    await tap(card, EDIT);
    await until(card, "date");
    await tap(card, 'dialog .pack-line-icon[aria-label="Ikon til Kastanjer"]');
    await tap(card, 'dialog [aria-labelledby="line-icon"] .icon-choice[aria-label="Blade"]');
    await tap(card, 'dialog .pack-line-icon[aria-label="Ikon til Kastanjer"]');
    expect(all(card, "dialog #line-icon")).toEqual([]);
    await tap(card, SAVE);
    expect(iconSets(hass.callWS.mock)).toHaveLength(1);
    expect(sent(hass.callWS.mock)).toEqual([]);
  });

  it("offers the icons given before first, and names an icon from outside the set by its name", async () => {
    const used = (child: Child): WeekData => ({
      ...brought("mdi:rocket-launch")(child),
      used: [packThing("Glimmer", null), packThing("Telt", "mdi:tent")],
    });
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: used }));
    await tap(card, EDIT);
    await tap(card, 'dialog .pack-line-icon[aria-label="Ikon til Kastanjer"]');
    expect(labels(card, '[aria-labelledby="line-icon"] .icon-choice:not(.icon-more)')).toEqual([
      "Blade",
      "Telt",
      "Taske",
      "Tøj",
      "rocket launch",
    ]);
    expect(chosen(card)).toEqual(["rocket launch"]);
  });

  it("chosen as it was is no change", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: brought("mdi:leaf") }));
    await tap(card, EDIT);
    await tap(card, 'dialog .pack-line-icon[aria-label="Ikon til Kastanjer"]');
    await tap(card, 'dialog [aria-labelledby="line-icon"] .icon-choice[aria-label="Taske"]');
    expect(texts(card, SAVE)).toEqual(["Gem 1 ændring"]);
    await tap(card, "dialog .icon-more");
    await tap(card, 'dialog [aria-labelledby="line-icon"] .icon-choice[aria-label="Blade"]');
    expect(texts(card, SAVE)).toEqual(["Gem"]);
    expect(all(card, "dialog .pack-summary")).toEqual([]);
  });

  it("is chosen only for a thing the standard has no icon of its own for", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: brought() }));
    await tap(card, EDIT);
    await add(card, "Tilføj til dagen", ["Drikkedunk"]);
    expect(labels(card, ".pack-line-icon")).toEqual(["Ikon til Kastanjer"]);
  });
});

const NO_ANSWER_SAVE =
  "Svaret kom ikke tilbage. Du kan roligt gemme igen her: ændringerne gemmes kun én gang.";

/** An add whose first answer the lost connection keeps away, and which is kept after that. */
function lostOnce(): ReturnType<typeof vi.fn<(message: Record<string, unknown>) => unknown>> {
  return vi
    .fn<(message: Record<string, unknown>) => unknown>(() => ({ changes: [] }))
    .mockImplementationOnce(() => rejectedWith(lostCommand()));
}

async function takeOutBadetoj(card: Card): Promise<void> {
  await tap(card, EDIT);
  await out(card, "Badetøj");
  await add(card, "Tilføj til dagen", ["Drikkedunk"]);
}

describe("changes of what is brought, their answer lost with the connection", () => {
  it("say the answer did not come back, keep the list as it was, and send the same again on a tap", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { [ADD]: lostOnce() } }),
    );
    await takeOutBadetoj(card);
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([NO_ANSWER_SAVE]);
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    expect(
      all(
        card,
        "dialog .pack-out, dialog .pack-swap, dialog .pack-undo, dialog .pack-add-line, dialog .pack-lesson, dialog .pack-until",
      ).every((element) => (element as HTMLButtonElement).disabled),
    ).toBe(true);
    expect(find(card, SAVE).disabled).toBe(false);
    await tap(card, SAVE);
    const [first, again] = sent(hass.callWS.mock);
    expect(again).toEqual(first);
    const [key, same] = keys(hass);
    expect(same).toBe(key);
    expect(windowText(card)).toContain("De 2 ændringer er gemt.");
  });

  it("are not said saved by the same change the week listed already", async () => {
    const theirs = packChange("theirs", {
      from: THURSDAY,
      to: THURSDAY,
      kind: "remove",
      where: { kind: "subject", name: "IDR" },
      thing: null,
      replaces: "Badetøj",
      author: "Anden Forælder",
    });
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: (child) => ({ ...packed(child), changes: child.child_id === 1001 ? [theirs] : [] }),
        commands: { [ADD]: lostOnce() },
      }),
    );
    await takeOutBadetoj(card);
    await tap(card, SAVE);
    expect(windowText(card)).not.toContain("er gemt.");
    expect(texts(card, "dialog .alert")).toEqual([NO_ANSWER_SAVE]);
  });

  it("closed by Luk and opened anew, are offered again", async () => {
    const add = lostOnce();
    const { card } = await mount(OVERVIEW, "thu-1000", options({ commands: { [ADD]: add } }));
    await takeOutBadetoj(card);
    expect(texts(card, CLOSE)).toEqual(["Annullér"]);
    await tap(card, SAVE);
    await tap(card, CLOSE, "Luk");
    await takeOutBadetoj(card);
    await tap(card, SAVE);
    expect(add).toHaveBeenCalledTimes(2);
    expect(windowText(card)).toContain("De 2 ændringer er gemt.");
  });

  it("wait for the connection while it is down, and are offered again once it is back", async () => {
    const add = lostOnce();
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ commands: { [ADD]: add } }));
    await takeOutBadetoj(card);
    await tap(card, SAVE);
    hass.connection.emit("disconnected");
    await settled(card);
    expect(windowText(card)).toContain("Kan ændres, når forbindelsen er tilbage.");
    expect(find(card, SAVE).getAttribute("aria-disabled")).toBe("true");
    hass.connection.emit("ready");
    await settled(card);
    await tap(card, SAVE);
    expect(add).toHaveBeenCalledTimes(2);
  });
});

describe("changes saved through two entries", () => {
  it("say why a save failed, and save again only through the entries not saved yet, under a new key", async () => {
    let fails = true;
    const add = vi.fn((message: Record<string, unknown>) => {
      if (fails && message.entry_id === "entry-b") throw wsError("not_allowed", "no");
      return { changes: [] };
    });
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ children: TWO(), commands: { [ADD]: add } }),
    );
    await takeOutBadetoj(card);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, SAVE);
    expect(add.mock.calls.map(([message]) => message.entry_id)).toEqual(["entry-a", "entry-b"]);
    expect(texts(card, "dialog .alert")).toEqual([
      "Aula Connects indstillinger tillader ikke dette. Slå det til der, og prøv igen.",
    ]);
    expect(texts(card, "dialog .info-line")).toContain("Gemt for Ida.");
    expect(find(card, '[aria-labelledby="pack-for"] .choice', "Ida").disabled).toBe(true);
    expect(find(card, "dialog .pack-out").disabled).toBe(true);
    fails = false;
    await tap(card, SAVE);
    const calls = add.mock.calls.map(([message]) => message);
    expect(calls.map((message) => message.entry_id)).toEqual(["entry-a", "entry-b", "entry-b"]);
    expect({ ...calls[2], request_key: null }).toEqual({ ...calls[1], request_key: null });
    // Aula Connect knows a tap's key across its logins: each login's save has a key of its own,
    // and a save refused kept nothing, so the next tap is a new one.
    const [a, b, again] = keys(hass);
    expect(new Set([a, b, again]).size).toBe(3);
    expect(texts(card, "dialog .done-line")).toEqual(["De 2 ændringer er gemt."]);
  });

  it("saved for Ida as the connection went before Oskar's, say it was saved for Ida and not sent for Oskar", async () => {
    const add = vi.fn(() => {
      hass.connection.connected = false;
      return { changes: [] };
    });
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ children: TWO(), commands: { [ADD]: add } }),
    );
    await takeOutBadetoj(card);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    await tap(card, SAVE);
    expect(texts(card, "dialog .info-line")).toContain("Gemt for Ida.");
    expect(texts(card, "dialog .alert")).toEqual([
      "Ikke gemt for Oskar: forbindelsen til Home Assistant er afbrudt, så den blev ikke sendt.",
    ]);
  });

  it("forget a save refused as the connection went, once the connection is back", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    await takeOutBadetoj(card);
    hass.connection.connected = false;
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([
      "Intet blev sendt: forbindelsen til Home Assistant er afbrudt.",
    ]);
    hass.connection.emit("disconnected");
    await settled(card);
    hass.connection.emit("ready");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([]);
  });
});

describe("the key a save of what is brought is sent with", () => {
  const KEY = /^[0-9a-f]{32}$/;

  it("is new in a window opened anew, and needs no secure context's randomUUID", async () => {
    vi.spyOn(crypto, "randomUUID").mockImplementation(() => {
      throw new Error("Only in a secure context");
    });
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    for (let window = 0; window < 5; window += 1) {
      await takeOutBadetoj(card);
      await tap(card, SAVE);
      await tap(card, "dialog .filled-button", "Færdig");
    }
    const made = keys(hass);
    expect(made).toHaveLength(5);
    expect(made.every((key) => typeof key === "string" && KEY.test(key))).toBe(true);
    expect(new Set(made).size).toBe(5);
  });

  it("is new for a tap after a save Aula Connect refused, which kept nothing", async () => {
    const add = vi
      .fn<(message: Record<string, unknown>) => unknown>(() => ({ changes: [] }))
      .mockImplementationOnce(() => {
        throw wsError("invalid_format", "x", "pack_change_thing");
      });
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ commands: { [ADD]: add } }));
    await takeOutBadetoj(card);
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toHaveLength(1);
    expect(find(card, "dialog .pack-out").disabled).toBe(false);
    await out(card, "Madpakke");
    await tap(card, SAVE);
    const [first, second] = keys(hass);
    expect(second).not.toBe(first);
    expect(windowText(card)).toContain("De 3 ændringer er gemt.");
  });

  it("is kept after a save whose answer was lost, even where the save sent again is refused", async () => {
    const add = lostOnce().mockImplementationOnce(() => {
      throw wsError("not_allowed", "no");
    });
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ commands: { [ADD]: add } }));
    await takeOutBadetoj(card);
    await tap(card, SAVE);
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([
      "Aula Connects indstillinger tillader ikke dette. Slå det til der, og prøv igen.",
    ]);
    await tap(card, SAVE);
    const [first, second, third] = keys(hass);
    expect([second, third]).toEqual([first, first]);
    expect(windowText(card)).toContain("De 2 ændringer er gemt.");
  });
});
