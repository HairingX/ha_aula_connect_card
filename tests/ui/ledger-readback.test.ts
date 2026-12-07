import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { all, unmountAll, type Card } from "../fixtures/mount.ts";
import { IDA_PICKUP, plansOf } from "../fixtures/plans.ts";
import type { FakeHass } from "../fake-hass.ts";
import { nameChange } from "../../src/ui/ledger.ts";
import { listedChange } from "../fixtures/unsettled.ts";
import { hasName, recordsFor } from "../../src/ui/records.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { checks, outcomes, unconfirmed } from "./outcome-helpers.ts";
import {
  choose,
  commands,
  presence,
  row,
  sent,
  TODAY,
  usePresenceTests,
  write,
  type Commands,
} from "./presence-helpers.ts";

usePresenceTests();

const NEXT_THURSDAY = "2026-11-05";
const RUTH = "Faster Ruth";

// Ida's made-up plans, with Faster Ruth among the others who collect her where `listed` says so.
function listing(listed: () => boolean): Commands[string] {
  return (message) => {
    const plans = plansOf(message);
    return listed()
      ? {
          ...plans,
          pickup: { ...IDA_PICKUP, others: [...IDA_PICKUP.others, { id: 777, name: RUTH }] },
        }
      : plans;
  };
}

async function closeWindow(card: Card): Promise<void> {
  find(card, "dialog", undefined, HTMLElement).dispatchEvent(new Event("close"));
  await settled(card);
}

async function pickName(card: Card, name: string): Promise<void> {
  const who = find(card, "#kg-who", undefined, HTMLInputElement);
  who.dispatchEvent(new Event("focus"));
  who.value = name;
  who.dispatchEvent(new Event("input"));
  await settled(card);
  who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settled(card);
}

async function repeat(card: Card, index: number): Promise<void> {
  const input = all(card, 'dialog input[name="kg-repeat"]')[index];
  if (!(input instanceof HTMLInputElement)) throw new Error("no repeat");
  input.checked = true;
  input.dispatchEvent(new Event("change"));
  await settled(card);
}

async function deleteUnconfirmed(card: Card, name: string): Promise<void> {
  await tap(card, `[data-detail="pickup|${name}"]`);
  await tap(card, "dialog .filled-button.danger");
  await settled(card);
}

async function said(hass: FakeHass): Promise<string> {
  await vi.advanceTimersByTimeAsync(100);
  return recordsFor(hass.connection).region.textContent;
}

describe("a name's delete not confirmed", () => {
  it("is read back as a delete from the add window, never said added", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": listing(() => true),
        "aula_connect/pickup/delete": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    const records = recordsFor(hass.connection);
    records.addName("entry-a", [1001], RUTH);
    await deleteUnconfirmed(card, RUTH);
    await closeWindow(card);
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", RUTH);
    expect(texts(card, "dialog .kg-error")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev slettet.",
    ]);
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(windowText(card)).toContain("Faster Ruth er slettet.");
    expect(windowText(card)).not.toContain("tilføjet");
    expect(await said(hass)).toBe("Faster Ruth er slettet.");
    expect(hasName(records.names("entry-a", 1001), RUTH)).toBe(false);
    expect(sent(hass, "pickup/add")).toEqual([]);
    expect(find(card, "dialog .window-actions .filled-button").disabled).toBe(false);
  });

  it("is said by its name where its read back found it not done", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["unknown"]),
        "aula_connect/check": checks(["not_done"]),
      }),
    });
    await deleteUnconfirmed(card, "Mormor Grethe");
    await closeWindow(card);
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", "Mormor Grethe");
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(texts(card, "dialog .info-line")).toEqual([
      "Mormor Grethe blev ikke slettet og kan slettes igen.",
    ]);
    expect(await said(hass)).toBe("Mormor Grethe blev ikke slettet og kan slettes igen.");
  });

  it("is offered Tjek igen in its window opened anew, and in the snackbar", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["unknown"]),
        "aula_connect/check": checks(["unknown", "done"]),
      }),
    });
    const records = recordsFor(hass.connection);
    await deleteUnconfirmed(card, "Mormor Grethe");
    await closeWindow(card);
    expect(texts(card, ".kg-snackbar .kg-snack-text")).toEqual([
      "Det kan ikke ses, om Mormor Grethe blev slettet.",
    ]);
    expect(texts(card, ".kg-snackbar button")).toEqual(["Tjek igen", "Luk"]);
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    expect(texts(card, "dialog .kg-error")).toEqual([
      "Det kan ikke ses, om Mormor Grethe blev slettet.",
    ]);
    expect(find(card, "dialog .filled-button.danger").disabled).toBe(true);
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(texts(card, "dialog .info-line")).toContain(
      "Det kan stadig ikke ses, om Mormor Grethe blev slettet.",
    );
    await closeWindow(card);
    await tap(card, ".kg-snackbar .kg-snack-check");
    await settled(card);
    expect(await said(hass)).toBe("Mormor Grethe er slettet.");
    expect(records.ledger.entries()).toEqual([]);
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
  });

  it("found done by Tjek igen forgets the name, which a plan then adds again", async () => {
    let listed = false;
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": listing(() => listed),
        "aula_connect/pickup/delete": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    const push = async (): Promise<void> => {
      for (const subscription of hass.connection.subscriptions)
        if (subscription.message.type === "aula_connect/plans/subscribe")
          subscription.callback(listing(() => listed)(subscription.message));
      await settled(card);
    };
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", RUTH);
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    await closeWindow(card);
    listed = true;
    await push();
    await deleteUnconfirmed(card, RUTH);
    await tap(card, "dialog button", "Tjek igen");
    await settled(card);
    await closeWindow(card);
    listed = false;
    await push();
    await tap(card, ".kg-tab", "Tider");
    await tap(card, row(1001, TODAY));
    await pickName(card, RUTH);
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    expect(sent(hass, "pickup/add")).toHaveLength(2);
    expect(sent(hass, "plan/save")).toMatchObject([{ exit_with: RUTH }]);
  });
});

describe("a name's add not confirmed from its window", () => {
  it("is offered Tjek igen in the snackbar once the window is closed, and can be hidden", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
    });
    const records = recordsFor(hass.connection);
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", RUTH);
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    await closeWindow(card);
    expect(texts(card, ".kg-snackbar .kg-snack-text")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet.",
    ]);
    await tap(card, ".kg-snackbar .kg-snack-close");
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
    expect(records.ledger.entries()).toMatchObject([{ status: "unknown", hidden: true }]);
  });
});

describe("a series save not confirmed, from a day that passes", () => {
  it("is shown on the first day it covers from today, not on today, and read back", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      clock: "2026-10-29T23:50:00+01:00",
      commands: commands({
        "aula_connect/plan/save": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    const records = recordsFor(hass.connection);
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1002, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0800");
    await repeat(card, 1);
    await tap(card, "dialog .kg-save");
    await settled(card);
    await closeWindow(card);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await settled(card);
    expect(records.ledger.entries()).toMatchObject([{ status: "unknown" }]);
    const said = "Det kan ikke ses, om Oskars gentagelse fra torsdag 5. nov. blev gemt.";
    expect(texts(card, ".kg-snackbar .kg-snack-text")).toEqual([said]);
    expect(all(card, `${row(1002, "2026-10-30")} .kg-row-mark`)).toHaveLength(0);
    await tap(card, row(1002, "2026-10-30"));
    expect(all(card, "dialog.kg-sheet")).toHaveLength(1);
    expect(sent(hass, "check")).toHaveLength(0);
    await closeWindow(card);
    expect(find(card, row(1002, NEXT_THURSDAY)).classList.contains("marked")).toBe(true);
    await tap(card, ".kg-snackbar .kg-snack-show");
    expect(root(card).activeElement?.getAttribute("data-row")).toBe(`1002|${NEXT_THURSDAY}`);
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1002, "2026-11-12"));
    expect(texts(card, "dialog .kg-held .kg-error")).toEqual([said]);
    await closeWindow(card);
    await tap(card, ".kg-snackbar .kg-snack-check");
    await settled(card);
    expect(records.ledger.entries()).toEqual([]);
    expect(records.all("2026-10-30")).toEqual([]);
  });

  it("is forgotten once every day of it is gone by", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      clock: "2026-10-29T23:50:00+01:00",
      commands: commands({ "aula_connect/plan/save": outcomes(["unknown"]) }),
    });
    const records = recordsFor(hass.connection);
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1002, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0800");
    await repeat(card, 1);
    await write(card, "#kg-repeatTo", "29.10");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await closeWindow(card);
    expect(records.ledger.entries()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await settled(card);
    expect(records.ledger.entries()).toEqual([]);
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
  });
});

describe("two series of a child that share later days", () => {
  it("are not both sent while the first is not confirmed", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      commands: commands({ "aula_connect/plan/save": outcomes(["unknown", "ok"]) }),
    });
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1002, NEXT_THURSDAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0800");
    await repeat(card, 1);
    await tap(card, "dialog .kg-save");
    await settled(card);
    await closeWindow(card);
    await tap(card, row(1002, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0900");
    await repeat(card, 2);
    expect(texts(card, "#kg-save-note")).toEqual([
      "En anden ændring af Oskars dage er ikke afklaret endnu. Tjek den først, eller ret det, du skrev.",
    ]);
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "plan/save").map((message) => [message.date, message.repeat])).toEqual([
      [NEXT_THURSDAY, "weekly"],
    ]);
  });
});

describe("a repeat chosen over a day not confirmed", () => {
  it("keeps the form, holds Save with the day's Tjek igen, and saves once undone", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      commands: commands({
        "aula_connect/plan/save": outcomes(["unknown", "ok"]),
        "aula_connect/check": checks(["unknown"]),
      }),
    });
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1002, NEXT_THURSDAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0800");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await closeWindow(card);
    await tap(card, row(1002, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0815");
    await repeat(card, 1);
    expect(all(card, 'dialog input[name="kg-repeat"]')).toHaveLength(3);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).toBe("true");
    expect(texts(card, "dialog .kg-held .kg-error")).toEqual([
      "Det kan ikke ses, om Oskars tider torsdag 5. nov. blev gemt.",
    ]);
    await tap(card, "dialog .kg-held .kg-check-held");
    await settled(card);
    expect(await said(hass)).toBe(
      "Det kan stadig ikke ses, om Oskars tider er gemt. Se dagen i Aula, hvis det bliver ved.",
    );
    await repeat(card, 0);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).toBe("false");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "plan/save").map((message) => [message.date, message.repeat])).toEqual([
      [NEXT_THURSDAY, "never"],
      [TODAY, "never"],
    ]);
  });
});

describe("the step that deletes a series", () => {
  it("is held while a change of the series is on its way", async () => {
    let release: (answer: unknown) => void = () => undefined;
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/add": () =>
          new Promise((resolve) => {
            release = resolve;
          }),
        "aula_connect/plan/save": () => new Promise(() => undefined),
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, RUTH);
    await tap(card, "dialog .kg-save");
    await closeWindow(card);
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1001, NEXT_THURSDAY));
    await tap(card, "dialog .kg-scope-open");
    await tap(card, "dialog .kg-delete-open");
    release({ added: true });
    await settled(card);
    await settled(card);
    expect(texts(card, "#kg-delete-note")).toEqual([
      "En anden ændring af Idas dage er på vej. Vent, til den er gjort.",
    ]);
    expect(find(card, "dialog .kg-delete").getAttribute("aria-disabled")).toBe("true");
    await tap(card, "dialog .kg-delete");
    expect(sent(hass, "plan/delete_repeat")).toEqual([]);
  });

  it("offers the Tjek igen of a change of the series not confirmed that came meanwhile", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({ "aula_connect/check": checks(["not_done"]) }),
    });
    const { ledger } = recordsFor(hass.connection);
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1001, NEXT_THURSDAY));
    await tap(card, "dialog .kg-scope-open");
    await tap(card, "dialog .kg-delete-open");
    const elsewhere = { type: "aula_connect/plan/save", child_id: 1001, date: TODAY };
    ledger.settle(
      ledger.begin([
        {
          action: "plan/save",
          entryId: "entry-a",
          childId: 1001,
          touch: { kind: "day", day: TODAY, planId: 11 },
        },
      ]),
      unconfirmed(elsewhere),
    );
    await settled(card);
    expect(texts(card, "#kg-delete-note")).toEqual([
      "En anden ændring af Idas dage er ikke afklaret endnu. Tjek den først.",
    ]);
    expect(texts(card, "dialog .kg-error")).toEqual([
      "Det kan ikke ses, om en ændring af tiderne gik igennem.",
    ]);
    expect(find(card, "dialog .kg-delete").getAttribute("aria-disabled")).toBe("true");
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(await said(hass)).toBe("Ændringen gik ikke igennem og kan laves igen.");
    expect(find(card, "dialog .kg-delete").getAttribute("aria-disabled")).toBe("false");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(sent(hass, "plan/delete_repeat")).toHaveLength(1);
  });
});

describe("a change on its way that only what is written touches", () => {
  it("holds back Save, keeping the form, until it is done", async () => {
    const { card } = await presence({
      config: { children: [1002] },
      commands: commands({ "aula_connect/plan/save": () => new Promise(() => undefined) }),
    });
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1002, NEXT_THURSDAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0800");
    await tap(card, "dialog .kg-save");
    await closeWindow(card);
    await tap(card, row(1002, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0815");
    await repeat(card, 1);
    expect(texts(card, "#kg-save-note")).toEqual([
      "En anden ændring af Oskars dage er på vej. Vent, til den er gjort.",
    ]);
    expect(all(card, "dialog .kg-held")).toHaveLength(0);
  });
});

describe("a name's change not confirmed, on the overview", () => {
  it("is said in the snackbar, which Luk hides", async () => {
    const { card, hass } = await presence({ tag: "aula-connect-overview-card" });
    const { ledger } = recordsFor(hass.connection);
    ledger.settle(
      ledger.begin([{ ...nameChange("entry-a", 1001, "Mormor Grethe"), action: "pickup/delete" }]),
      unconfirmed({
        type: "aula_connect/pickup/delete",
        entry_id: "entry-a",
        pickup_id: 501,
      }),
    );
    await settled(card);
    expect(texts(card, ".kg-snackbar .kg-snack-text")).toEqual([
      "Det kan ikke ses, om Mormor Grethe blev slettet.",
    ]);
    await tap(card, ".kg-snackbar .kg-snack-close");
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
  });
});

describe("Tjek igen of a name's change", () => {
  it("tapped twice before it is drawn reads back once, in either window", async () => {
    for (const opened of ['[data-detail="pickup|Mormor Grethe"]', '[data-detail="pickup-add"]']) {
      const { card, hass } = await presence({
        tab: "pickup",
        config: { children: [1001] },
        commands: commands({
          "aula_connect/pickup/delete": outcomes(["unknown"]),
          "aula_connect/check": () => new Promise(() => undefined),
        }),
      });
      await deleteUnconfirmed(card, "Mormor Grethe");
      await closeWindow(card);
      await tap(card, opened);
      if (opened.includes("add")) await type(card, "dialog .pickup-name", "Mormor Grethe");
      const check = find(card, "dialog .kg-check-held");
      check.click();
      check.click();
      await settled(card);
      expect(sent(hass, "check")).toHaveLength(1);
      unmountAll();
    }
  });
});

describe("a name's add not confirmed in its own window", () => {
  it("is read back there until it is known, then offered again where it was not added", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown", "ok"]),
        "aula_connect/check": checks(["unknown", "not_done"]),
      }),
    });
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", RUTH);
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    await tap(card, "dialog .check-again .kg-check-held");
    await settled(card);
    expect(all(card, "dialog .check-again .kg-check-held")).toHaveLength(1);
    await tap(card, "dialog .check-again .kg-check-held");
    await settled(card);
    expect(texts(card, "dialog .info-line")).toEqual([
      "Faster Ruth blev ikke tilføjet og kan tilføjes igen.",
    ]);
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    expect(sent(hass, "pickup/add")).toHaveLength(2);
    expect(windowText(card)).toContain("Faster Ruth er tilføjet");
  });
});

describe("a listed save of a day read back as done", () => {
  it("is marked done on its row for a while once it is listed no more", async () => {
    let made: FakeHass | undefined;
    const { card } = await presence({
      setup: (hass: FakeHass) => {
        made = hass;
      },
    });
    if (made === undefined) throw new Error("not mounted");
    const records = recordsFor(made.connection);
    records.listing("entry-a", [
      listedChange({
        id: "u-1",
        change: "plan/save",
        arguments: { entry_id: "entry-a", child_id: 1001, date: TODAY, repeat: "never" },
        sent: "2026-10-29T08:00:00+00:00",
        status: "unknown",
      }),
    ]);
    const [entry] = records.ledger.unsettled();
    if (entry === undefined) throw new Error("not held");
    const check = records.ledger.checking(entry.sent);
    records.ledger.checked(check, {
      result: "unknown",
      reads: [{ through: "entry-a", result: "done" }],
    });
    records.listing("entry-a", []);
    await settled(card);
    expect(
      all(card, `${row(1001, TODAY)} .kg-row-mark`).map((mark) => mark.getAttribute("icon")),
    ).toEqual(["mdi:check-circle"]);
  });
});
