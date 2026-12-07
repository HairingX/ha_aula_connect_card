import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import type { Card } from "../fixtures/mount.ts";
import { THURSDAYS } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { nameChange } from "../../src/ui/ledger.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { present } from "../fake-hass.ts";
import { find, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { readBack, unconfirmed } from "./outcome-helpers.ts";
import {
  commands,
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
const withDelete = commands({ "aula_connect/pickup/delete": () => ({ deleted: true }) });

async function pickName(card: Card, name: string): Promise<void> {
  const who = find(card, "#kg-who", undefined, HTMLInputElement);
  who.dispatchEvent(new Event("focus"));
  who.value = name;
  who.dispatchEvent(new Event("input"));
  await settled(card);
  who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settled(card);
}

describe("a change begun as another was tapped", () => {
  it("that began as Gem was tapped holds the save back unsent", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    const { ledger } = recordsFor(hass.connection);
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await write(card, "#kg-exit", "1500");
    ledger.begin([nameChange("entry-a", 1001, "Faster Ruth")]);
    find(card, "dialog .kg-save", undefined, HTMLElement).click();
    await settled(card);
    expect(sent(hass, "pickup/add")).toEqual([]);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(recordsFor(hass.connection).get(IDA, TODAY)?.heldBy).toMatchObject({
      status: "notSent",
      waits: true,
    });
    expect(texts(card, "dialog .kg-result > p:first-child")).toEqual([
      "Faster Ruth blev ikke tilføjet for Ida: en anden ændring af Faster Ruth er ikke afklaret endnu, så intet blev sendt.",
    ]);
  });
  it("is not sent where a change of the series began after its step was shown", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    const { ledger } = recordsFor(hass.connection);
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-open");
    await tap(card, "dialog .kg-delete-open");
    ledger.begin([
      {
        action: "plan/save",
        entryId: "entry-a",
        childId: 1001,
        touch: { kind: "day", day: NEXT_THURSDAY, planId: THURSDAYS.id },
      },
    ]);
    find(card, "dialog .kg-delete", undefined, HTMLElement).click();
    await settled(card);
    expect(sent(hass, "plan/delete_repeat")).toEqual([]);
    expect(texts(card, "dialog .kg-error")).toEqual([
      "Idas gentagelse blev ikke slettet: en anden ændring af den er ikke afklaret endnu, så intet blev sendt.",
    ]);
  });
});

describe("a change of a name begun elsewhere", () => {
  it("on its way from elsewhere is waited for, and one that began as Tilføj was tapped is not sent", async () => {
    const { card, hass } = await presence({ tab: "pickup", config: { children: [1001] } });
    const { ledger } = recordsFor(hass.connection);
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    const ids = ledger.begin([nameChange("entry-a", 1001, "moster ane")]);
    find(card, SAVE).click();
    await settled(card);
    expect(sent(hass, "pickup/add")).toEqual([]);
    expect(texts(card, "dialog .window-note")).toEqual([
      "En ændring af Moster Ane er på vej. Vent, til den er gjort.",
    ]);
    expect(find(card, SAVE).disabled).toBe(true);
    ledger.settle(ids, undefined);
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([
      "Moster Ane blev ikke tilføjet for Ida: en anden ændring af Moster Ane er ikke afklaret endnu, så intet blev sendt.",
    ]);
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
  });

  it("not settled holds its delete, and one that began as Slet was tapped is not sent", async () => {
    const { card, hass } = await presence({ tab: "pickup", commands: withDelete });
    const { ledger } = recordsFor(hass.connection);
    await tap(card, ".family-row .icon-button");
    const ids = ledger.begin([
      { ...nameChange("entry-a", 1001, "Mormor Grethe"), action: "pickup/delete" },
    ]);
    find(card, SAVE).click();
    await settled(card);
    expect(sent(hass, "pickup/delete")).toEqual([]);
    expect(texts(card, "dialog .alert")).toEqual([
      "En ændring af Mormor Grethe er på vej. Vent, til den er gjort.",
    ]);
    const other = { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 501 };
    ledger.settle(ids, unconfirmed(other));
    await settled(card);
    expect(texts(card, "dialog .kg-error")).toEqual([
      "Det kan ikke ses, om Mormor Grethe blev slettet.",
    ]);
    expect(texts(card, "dialog .kg-check-held")).toEqual(["Tjek igen"]);
    expect(find(card, SAVE).disabled).toBe(true);
    readBack(ledger, other, "not_done");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([
      "Mormor Grethe blev ikke slettet: en anden ændring af Mormor Grethe var ikke afklaret, så intet blev sendt.",
    ]);
    await tap(card, SAVE);
    expect(sent(hass, "pickup/delete")).toHaveLength(2);
    expect(windowText(card)).toContain("Mormor Grethe er slettet");
  });
});
