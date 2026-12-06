import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { nameChange } from "../../src/ui/ledger.ts";
import { recordsFor } from "../../src/ui/records.ts";
import type { FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { IDA_PICKUP, plansOf } from "../fixtures/plans.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { checks, outcomes } from "./outcome-helpers.ts";
import {
  commands,
  presence,
  row,
  sent,
  TODAY,
  usePresenceTests,
  type Commands,
} from "./presence-helpers.ts";

usePresenceTests();

const GRETHE = "Mormor Grethe";
const NEXT_THURSDAY = "2026-11-05";

async function closeWindow(card: Card): Promise<void> {
  find(card, "dialog", undefined, HTMLElement).dispatchEvent(new Event("close"));
  await settled(card);
}

function focused(card: Card): Element | null {
  return root(card).activeElement;
}

async function addUnconfirmed(card: Card, name: string): Promise<void> {
  await tap(card, '[data-detail="pickup-add"]');
  await type(card, "dialog .pickup-name", name);
  await tap(card, "dialog .window-actions .filled-button");
  await settled(card);
  await closeWindow(card);
}

async function deleteGrethe(card: Card): Promise<void> {
  await tap(card, `[data-detail="pickup|${GRETHE}"]`);
  await tap(card, "dialog .filled-button.danger");
  await settled(card);
  await closeWindow(card);
}

function pickupCard(more: Commands): ReturnType<typeof presence> {
  return presence({
    tab: "pickup",
    config: { children: [1001] },
    commands: commands({ "aula_connect/pickup/delete": () => ({ deleted: true }), ...more }),
  });
}

describe("names not confirmed", () => {
  it("are counted only beside the first one's Tjek igen, and each keeps one on Henteansvarlige", async () => {
    const { card } = await pickupCard({ "aula_connect/pickup/add": outcomes(["unknown"]) });
    await addUnconfirmed(card, "Faster Ruth");
    await addUnconfirmed(card, "Onkel Bo");
    expect(texts(card, ".kg-snack-text")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet. Og 1 ændring mere.",
    ]);
    expect(texts(card, ".kg-snackbar button")).toEqual(["Tjek igen", "Luk"]);
    expect(texts(card, ".pickup-held .kg-error")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet.",
      "Det kan ikke ses, om Onkel Bo blev tilføjet.",
    ]);
  });

  it("keeps its Tjek igen on Henteansvarlige once the snackbar is closed", async () => {
    const { card, hass } = await pickupCard({
      "aula_connect/pickup/add": outcomes(["unknown"]),
      "aula_connect/check": checks(["not_done"]),
    });
    await addUnconfirmed(card, "Faster Ruth");
    await tap(card, ".kg-snack-close");
    await vi.advanceTimersByTimeAsync(10);
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
    const check = find(card, ".pickup-held .kg-check-held");
    check.focus();
    check.click();
    await settled(card);
    await vi.advanceTimersByTimeAsync(10);
    expect(sent(hass, "check")).toHaveLength(1);
    expect(all(card, ".pickup-held")).toHaveLength(0);
    expect(focused(card)?.getAttribute("data-detail")).toBe("pickup-add");
    expect(sent(hass, "pickup/add")).toHaveLength(1);
  });
});

describe("a name's delete found done", () => {
  it("in a window opened anew is not offered to be sent again", async () => {
    const { card, hass } = await pickupCard({
      "aula_connect/pickup/delete": outcomes(["unknown", "ok"]),
      "aula_connect/check": checks(["done"]),
    });
    await deleteGrethe(card);
    await tap(card, `[data-detail="pickup|${GRETHE}"]`);
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
    expect(all(card, "dialog .filled-button.danger")).toHaveLength(0);
    await closeWindow(card);
    await tap(card, `[data-detail="pickup|${GRETHE}"]`);
    expect(all(card, "dialog .filled-button.danger")).toHaveLength(0);
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
  });

  it("from the snackbar is not offered to be sent again", async () => {
    const { card, hass } = await pickupCard({
      "aula_connect/pickup/delete": outcomes(["unknown", "ok"]),
      "aula_connect/check": checks(["done"]),
    });
    await deleteGrethe(card);
    await tap(card, ".kg-snack-check");
    await settled(card);
    await tap(card, `[data-detail="pickup|${GRETHE}"]`);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
    expect(all(card, "dialog .filled-button.danger")).toHaveLength(0);
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
  });

  it("is forgotten once the plans no longer list the name, and after it is added again", async () => {
    let listed = true;
    const plans: Commands[string] = (message) => {
      const found = plansOf(message);
      return listed ? found : { ...found, pickup: { ...IDA_PICKUP, others: [] } };
    };
    const { card, hass } = await pickupCard({ "aula_connect/plans/subscribe": plans });
    const records = recordsFor(hass.connection);
    await deleteGrethe(card);
    expect(records.isDeleted("entry-a", 1001, GRETHE)).toBe(true);
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", GRETHE);
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    await closeWindow(card);
    expect(records.isDeleted("entry-a", 1001, GRETHE)).toBe(false);
    records.nameDeleted("entry-a", 1001, GRETHE);
    listed = false;
    for (const subscription of hass.connection.subscriptions)
      if (subscription.message.type === "aula_connect/plans/subscribe")
        subscription.callback(plans(subscription.message));
    await settled(card);
    expect(records.isDeleted("entry-a", 1001, GRETHE)).toBe(false);
  });
});

describe("a series delete not confirmed", () => {
  async function deleteSeries(card: Card): Promise<void> {
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-open");
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await closeWindow(card);
  }

  it("is shown, from a day that passes, on the next day the series covers, where Vis leads", async () => {
    const { card } = await presence({
      config: { children: [1001] },
      clock: "2026-10-29T23:50:00+01:00",
      commands: commands({ "aula_connect/plan/delete_repeat": outcomes(["unknown"]) }),
    });
    await tap(card, ".kg-segment", "I dag");
    await deleteSeries(card);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await settled(card);
    expect(find(card, row(1001, "2026-10-30")).classList.contains("marked")).toBe(false);
    await tap(card, ".kg-snack-show");
    await settled(card);
    expect(focused(card)?.getAttribute("data-row")).toBe(`1001|${NEXT_THURSDAY}`);
    expect(find(card, row(1001, NEXT_THURSDAY)).classList.contains("marked")).toBe(true);
    expect(texts(card, `${row(1001, NEXT_THURSDAY)} .kg-row-note`)).toEqual([
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
  });

  it("keeps its mark once Aula's plans drop the series and the snackbar is closed", async () => {
    let gone = false;
    const plans: Commands[string] = (message) => {
      const found = plansOf(message) as { days: { date: string; plan: unknown }[] };
      return gone ? { ...found, days: found.days.map((day) => ({ ...day, plan: null })) } : found;
    };
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": plans,
        "aula_connect/plan/delete_repeat": outcomes(["unknown"]),
      }),
    });
    await deleteSeries(card);
    gone = true;
    for (const subscription of hass.connection.subscriptions)
      if (subscription.message.type === "aula_connect/plans/subscribe")
        subscription.callback(plans(subscription.message));
    await settled(card);
    await tap(card, ".kg-snack-close");
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
    expect(find(card, row(1001, TODAY)).classList.contains("marked")).toBe(true);
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-held .kg-check-held")).toEqual(["Tjek igen"]);
  });
});

describe("the focus after Tjek igen or Luk", () => {
  it("stays in a Henteansvarlige window, on its main button", async () => {
    const { card } = await pickupCard({
      "aula_connect/pickup/delete": outcomes(["unknown"]),
      "aula_connect/check": checks(["not_done"]),
    });
    await deleteGrethe(card);
    await tap(card, `[data-detail="pickup|${GRETHE}"]`);
    const check = find(card, "dialog .kg-check-held");
    check.focus();
    check.click();
    await settled(card);
    await vi.advanceTimersByTimeAsync(10);
    expect(focused(card)?.classList.contains("danger")).toBe(true);
  });

  for (const button of [".kg-snack-close", ".kg-snack-check"])
    it(`stays in the overview after ${button} of a name not confirmed`, async () => {
      const { card, hass } = await presence({
        tag: "aula-connect-overview-card",
        today: todayOf,
        commands: commands({ "aula_connect/check": checks(["not_done"]) }),
      });
      settle(hass);
      await settled(card);
      const tapped = find(card, button);
      tapped.focus();
      tapped.click();
      await settled(card);
      await vi.advanceTimersByTimeAsync(10);
      expect(all(card, ".kg-snackbar")).toHaveLength(0);
      expect(focused(card)?.getAttribute("data-detail")).toMatch(/^plan\|/);
    });
});

// Enters an add of a name not confirmed, as a window would have sent it.
function settle(hass: FakeHass): void {
  const { ledger } = recordsFor(hass.connection);
  const ids = ledger.begin([nameChange("entry-a", 1001, "Faster Ruth")]);
  ledger.settle(ids, {
    type: "aula_connect/pickup/add",
    entry_id: "entry-a",
    child_ids: [1001],
    name: "Faster Ruth",
  });
}
