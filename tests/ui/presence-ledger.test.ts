import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { wsError } from "../fake-hass.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { THURSDAYS } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { present } from "../fake-hass.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import {
  choose,
  commands,
  FRIDAY,
  presence,
  row,
  sent,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

const IDA = present(CHILDREN[0]);
const SAVE = "dialog .window-actions .filled-button";
const NEXT_THURSDAY = "2026-11-05";

async function pickName(card: Card, name: string): Promise<void> {
  const who = find(card, "#kg-who", undefined, HTMLInputElement);
  who.dispatchEvent(new Event("focus"));
  who.value = name;
  who.dispatchEvent(new Event("input"));
  await settled(card);
  who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settled(card);
}

async function closeSheet(card: Card): Promise<void> {
  find(card, "dialog.kg-sheet", undefined, HTMLElement).dispatchEvent(new Event("close"));
  await settled(card);
}

async function saveSeries(card: Card): Promise<void> {
  await tap(card, row(1001, TODAY));
  await tap(card, "dialog .kg-scope-open");
  const [, series] = find(
    card,
    "dialog.kg-sheet",
    undefined,
    HTMLElement,
  ).querySelectorAll<HTMLInputElement>('input[name="kg-scope-1001"]');
  const input = present(series);
  input.checked = true;
  input.dispatchEvent(new Event("change"));
  await settled(card);
  await write(card, "#kg-exit", "1500");
  await tap(card, "dialog .kg-save");
  await settled(card);
}

describe("a name on its way", () => {
  it("is not added again from another day's sheet, nor from Henteansvarlige, meanwhile", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/add": () => new Promise(() => undefined) }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await write(card, "#kg-exit", "1500");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await closeSheet(card);
    await tap(card, row(1001, FRIDAY));
    await choose(card, "Hentes af");
    await pickName(card, "Faster Ruth");
    await write(card, "#kg-exit", "1500");
    expect(texts(card, "#kg-save-note")).toEqual([
      "En ændring af Faster Ruth er på vej. Vent, til den er gjort.",
    ]);
    expect(all(card, "dialog .kg-check-name")).toHaveLength(0);
    await tap(card, "dialog .kg-save");
    await closeSheet(card);
    await tap(card, "#kg-tab-pickup");
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Faster Ruth");
    expect(texts(card, "dialog .window-note")).toEqual([
      "En ændring af Faster Ruth er på vej. Vent, til den er gjort.",
    ]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
  });
});

describe("a series save not settled", () => {
  it("on its way keeps a delete of the series from being offered or sent", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({ "aula_connect/plan/save": () => new Promise(() => undefined) }),
    });
    await saveSeries(card);
    expect(sent(hass, "plan/save")).toMatchObject([{ date: TODAY, repeat: "weekly" }]);
    await closeSheet(card);
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1001, NEXT_THURSDAY));
    expect(all(card, "dialog .kg-scope-open")).toHaveLength(0);
    expect(windowText(card)).toContain("Gemmer");
    expect(sent(hass, "plan/delete_repeat")).toEqual([]);
  });

  it("not confirmed keeps a delete of the series from being offered or sent", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("unknown", "No answer");
        },
      }),
    });
    await saveSeries(card);
    await closeSheet(card);
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1001, NEXT_THURSDAY));
    expect(all(card, "dialog .kg-scope-open")).toHaveLength(0);
    expect(windowText(card)).toContain("Tjek først");
    expect(sent(hass, "plan/delete_repeat")).toEqual([]);
  });
});

describe("a series delete not settled", () => {
  it("sent while a day's save waited for its name keeps that save unsent", async () => {
    let release: (answer: unknown) => void = () => undefined;
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/pickup/add": () =>
          new Promise((resolve) => {
            release = resolve;
          }),
        "aula_connect/plan/delete_repeat": () => {
          throw wsError("unknown", "No answer");
        },
      }),
    });
    const records = recordsFor(hass.connection);
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await write(card, "#kg-exit", "1500");
    await tap(card, "dialog .kg-save");
    await closeSheet(card);
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1001, NEXT_THURSDAY));
    await tap(card, "dialog .kg-scope-open");
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(records.deletes().map((each) => each.status)).toEqual(["unknown"]);
    release({ added: true });
    await settled(card);
    await settled(card);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(records.deletes().map((each) => each.status)).toEqual(["unknown"]);
    expect(records.get(IDA, TODAY)).toMatchObject({ status: "notSent", waits: true });
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result > p:first-child")).toEqual([
      "Ikke gemt for Ida: en anden ændring af Idas dage er ikke afklaret endnu, så Idas tider blev ikke sendt.",
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
  });
});

describe("a series delete not confirmed from a day gone by", () => {
  function remember(hidden: boolean, records: ReturnType<typeof recordsFor>): void {
    records.setDeleting(IDA, THURSDAYS.id, {
      child: IDA,
      planId: THURSDAYS.id,
      plan: THURSDAYS,
      day: "2026-10-22",
      status: "unknown",
      sent: { type: "aula_connect/plan/delete_repeat" },
      lost: false,
      checked: false,
      hidden,
    });
  }

  it("is shown on today, where Vis brings its row into sight", async () => {
    const { card, hass } = await presence();
    remember(false, recordsFor(hass.connection));
    await settled(card);
    await tap(card, ".kg-snackbar button", "Vis");
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.getAttribute("data-row")).toBe(`1001|${TODAY}`);
  });

  it("is said on the overview, which opens Komme/gå at today", async () => {
    const { card, hass } = await presence({ tag: "aula-connect-overview-card" });
    const records = recordsFor(hass.connection);
    remember(true, records);
    await settled(card);
    expect(texts(card, ".kg-elsewhere")).toEqual(["1 dag ikke bekræftet i Komme/gå"]);
    await tap(card, ".kg-elsewhere");
    expect(records.focus).toEqual({ childId: 1001, day: TODAY });
  });
});
