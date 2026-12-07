import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { UnsettledChange } from "../../src/core/types.ts";
import { toggleChild } from "../../src/core/selection.ts";
import { changeKey, recordsFor, SAY_MS, shownRecord } from "../../src/ui/records.ts";
import { lostCommand, present, rejectedWith, wsError, type FakeHass } from "../fake-hass.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { IDA_PICKUP, OSKAR_PICKUP, plansOf, THURSDAYS } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { checks, LOST, NOT_DONE_UNANSWERED, outcomes, UNKNOWN } from "./outcome-helpers.ts";
import {
  choose,
  commands,
  presence,
  row,
  FRIDAY,
  sent,
  snack,
  TODAY,
  usePresenceTests,
  write,
  type Commands,
} from "./presence-helpers.ts";
import { listedChange } from "../fixtures/unsettled.ts";

usePresenceTests();

const RUTH = "Faster Ruth";

async function closeWindow(card: Card): Promise<void> {
  find(card, "dialog", undefined, HTMLElement).dispatchEvent(new Event("close"));
  await settled(card);
}

async function addName(card: Card, name: string): Promise<void> {
  await tap(card, '[data-detail="pickup-add"]');
  await type(card, "dialog .pickup-name", name);
  await tap(card, "dialog .window-actions .filled-button");
  await settled(card);
}

/** Ida's plans listing `others()` as the names the family added, sent again by `push`. */
function idaListing(others: () => { id: number; name: string }[]): {
  plans: Commands[string];
  push: (hass: FakeHass) => void;
} {
  const plans: Commands[string] = (message) => {
    const found = plansOf(message);
    return message.child_id === 1001
      ? { ...found, pickup: { ...IDA_PICKUP, others: others() } }
      : found;
  };
  return {
    plans,
    push: (hass) => {
      for (const subscription of hass.connection.subscriptions)
        if (subscription.message.type === "aula_connect/plans/subscribe")
          subscription.callback(plans(subscription.message));
    },
  };
}

async function pickName(card: Card, name: string): Promise<void> {
  const who = find(card, "#kg-who", undefined, HTMLInputElement);
  who.dispatchEvent(new Event("focus"));
  who.value = name;
  who.dispatchEvent(new Event("input"));
  await settled(card);
  // A name offered is chosen from the list; a new one is taken as it is written.
  const offered = all(card, "dialog .kg-option").find(
    (option) => option.querySelector(".kg-option-label")?.textContent.trim() === name,
  );
  if (offered instanceof HTMLElement) offered.click();
  else who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settled(card);
}

describe("a name added, listed by the plans, then deleted in Aula", () => {
  async function listedThenGone(): Promise<{ card: Card; hass: FakeHass }> {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/plans/subscribe": listing.plans }),
    });
    await addName(card, RUTH);
    await closeWindow(card);
    others = [...IDA_PICKUP.others, { id: 777, name: RUTH }];
    listing.push(hass);
    await settled(card);
    others = IDA_PICKUP.others;
    listing.push(hass);
    await settled(card);
    return { card, hass };
  }

  it("is sent again when it is added again", async () => {
    const { card, hass } = await listedThenGone();
    await addName(card, RUTH);
    expect(windowText(card)).toContain(`${RUTH} er tilføjet.`);
    expect(sent(hass, "pickup/add")).toHaveLength(2);
  });

  it("is added again before the times naming it are saved", async () => {
    const { card, hass } = await listedThenGone();
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, TODAY));
    await pickName(card, RUTH);
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    expect(sent(hass, "pickup/add")).toHaveLength(2);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });
});

describe("a name deleted, no longer listed, then added again in Aula", () => {
  it("can be deleted again, by its new id", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/delete": () => ({ deleted: true }),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    // Tider is shown meanwhile: the plans are followed all the same.
    await tap(card, "#kg-tab-times");
    others = [];
    listing.push(hass);
    await settled(card);
    others = [{ id: 909, name: "Mormor Grethe" }];
    listing.push(hass);
    await settled(card);
    await tap(card, "#kg-tab-pickup");
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501, 909]);
  });
});

describe("a name added from the sheet, not confirmed", () => {
  for (const [language, said] of [
    ["da", "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida. Ingen tider er sendt."],
    ["en", "It cannot be seen whether Faster Ruth was added for Ida. No times are sent."],
  ] as const)
    it(`is said as the name's add, not as the child's times (${language})`, async () => {
      const { card } = await presence({
        language,
        config: { children: [1001, 1002] },
        commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
      });
      await tap(card, row(1001, TODAY));
      await pickName(card, RUTH);
      await tap(card, "dialog .kg-save");
      await settled(card);
      await settled(card);
      await closeWindow(card);
      expect(snack(card)).toBe(said);
      await tap(card, "#kg-tab-pickup");
      await tap(card, '[data-detail="pickup-add"]');
      await type(card, "dialog .pickup-name", RUTH);
      expect(texts(card, "dialog .kg-error")).toEqual([said]);
    });
});

describe("a name not confirmed for a child the children's bar hides", () => {
  it("keeps its Tjek igen on Henteansvarlige after Luk", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001, 1002] },
      children: [present(CHILDREN[0]), { ...present(CHILDREN[1]), entry_id: "entry-b" }],
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await tap(card, '[data-detail="pickup-add"]');
    // Ida is chosen from the start: only Oskar is left.
    const [ida] = all(card, "dialog .face-choice");
    if (!(ida instanceof HTMLElement)) throw new Error("no face to choose");
    ida.click();
    await settled(card);
    await type(card, "dialog .pickup-name", RUTH);
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    await closeWindow(card);
    toggleChild(1002, [1001, 1002]);
    await settled(card);
    await tap(card, ".kg-snack-close");
    await settled(card);
    expect(texts(card, ".pickup-held .kg-error")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet.",
    ]);
    await tap(card, ".pickup-held .kg-check-held");
    await settled(card);
    expect(sent(hass, "check")).toEqual([
      expect.objectContaining({ change: "pickup/add", entry_id: "entry-b", child_ids: [1002] }),
    ]);
    expect(root(card).querySelector(".pickup-held")).toBeNull();
  });
});

describe("a plan naming a name whose delete is not settled or found done", () => {
  async function deleteGrethe(card: Card): Promise<void> {
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
  }

  async function nameGrethe(card: Card): Promise<void> {
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, TODAY));
    await pickName(card, "Mormor Grethe");
  }

  it("is held behind the delete's Tjek igen while it is not confirmed", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": outcomes(["unknown"]) }),
    });
    await deleteGrethe(card);
    await closeWindow(card);
    await nameGrethe(card);
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "plan/save")).toHaveLength(0);
    expect(texts(card, "dialog .kg-held .kg-error")).toEqual([
      "Det kan ikke ses, om Mormor Grethe blev slettet.",
    ]);
  });

  it("adds the name first once the delete is found done, though the plans still list it", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await deleteGrethe(card);
    await tap(card, "dialog button", "Tjek igen");
    await settled(card);
    await closeWindow(card);
    await nameGrethe(card);
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    expect(sent(hass, "pickup/add")).toEqual([
      expect.objectContaining({ entry_id: "entry-a", child_ids: [1001], name: "Mormor Grethe" }),
    ]);
    expect(sent(hass, "plan/save")).toEqual([
      expect.objectContaining({ exit_with: "Mormor Grethe" }),
    ]);
  });
});

describe("a name deleted, then added again from a day's sheet while the plans still list it", () => {
  for (const how of ["done at once", "found done by Tjek igen"] as const)
    it(`is added once, and not again for the next day it names (${how})`, async () => {
      const { card, hass } = await presence({
        tab: "pickup",
        config: { children: [1001] },
        commands: commands({
          "aula_connect/pickup/delete":
            how === "done at once" ? () => ({ deleted: true }) : outcomes(["unknown"]),
          "aula_connect/check": checks(["done"]),
        }),
      });
      await tap(card, '[data-detail="pickup|Mormor Grethe"]');
      await tap(card, "dialog .filled-button.danger");
      await settled(card);
      if (how !== "done at once") {
        await tap(card, "dialog button", "Tjek igen");
        await settled(card);
      }
      await closeWindow(card);
      await tap(card, "#kg-tab-times");
      for (const [day, exit] of [
        [TODAY, "1530"],
        [FRIDAY, "1545"],
      ] as const) {
        await tap(card, row(1001, day));
        await choose(card, "Hentes af");
        await pickName(card, "Mormor Grethe");
        await write(card, "#kg-exit", exit);
        await tap(card, "dialog .kg-save");
        await settled(card);
        await settled(card);
        expect(root(card).querySelector("dialog.kg-sheet")).toBeNull();
      }
      expect(sent(hass, "pickup/add")).toHaveLength(1);
      expect(sent(hass, "plan/save")).toHaveLength(2);
    });
});

describe("a name's add Aula Connect refused before sending it", () => {
  for (const [outcome, said] of [
    ["unsettled", "Den samme ændring er sendt før, og det kan endnu ikke ses, om den gik igennem."],
    ["not_written", "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen."],
  ] as const)
    it(`says it as every window does where it is ${outcome}, sending no times`, async () => {
      const { card, hass } = await presence({
        commands: commands({ "aula_connect/pickup/add": outcomes([outcome]) }),
      });
      await tap(card, ".kg-segment", "I dag");
      await tap(card, ".kg-edit-all");
      await choose(card, "Hentes af");
      await pickName(card, RUTH);
      await write(card, "#kg-exit", "1500");
      await write(card, "#kg-entry", "0800");
      await tap(card, "dialog .kg-save");
      await settled(card);
      await vi.advanceTimersByTimeAsync(SAY_MS);
      expect(windowText(card)).toContain(said);
      expect(sent(hass, "plan/save")).toEqual([]);
    });
});

describe("one name added for two siblings, not confirmed", () => {
  it("found added by Tjek igen leaves each child's times not saved, said for both", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await tap(card, ".kg-segment", "I dag");
    await tap(card, ".kg-edit-all");
    await choose(card, "Hentes af");
    await pickName(card, RUTH);
    await write(card, "#kg-exit", "1500");
    await write(card, "#kg-entry", "0800");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    await closeWindow(card);
    await tap(card, ".kg-snack-check");
    await settled(card);
    await settled(card);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(snack(card)).toBe("Ikke gemt for Ida i dag og Oskar i dag");
  });

  for (const [language, today, collected, said] of [
    [
      "da",
      "I dag",
      "Hentes af",
      "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida og Oskar. Ingen tider er sendt.",
    ],
    [
      "en",
      "Today",
      "Collected by",
      "It cannot be seen whether Faster Ruth was added for Ida and Oskar. No times are sent.",
    ],
  ] as const)
    it(`is said and counted once (${language})`, async () => {
      const { card } = await presence({
        language,
        commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
      });
      await tap(card, ".kg-segment", today);
      await tap(card, ".kg-edit-all");
      await choose(card, collected);
      await pickName(card, RUTH);
      await write(card, "#kg-exit", "1500");
      await write(card, "#kg-entry", "0800");
      await tap(card, "dialog .kg-save");
      await settled(card);
      await settled(card);
      await closeWindow(card);
      expect(snack(card)).toBe(said);
      await tap(card, "#kg-tab-pickup");
      await tap(card, '[data-detail="pickup-add"]');
      await type(card, "dialog .pickup-name", RUTH);
      expect(texts(card, "dialog .kg-error")).toEqual([said]);
    });
});

/** Saves today's times of every child, collected by `name`, a name to add first. */
async function saveNamed(card: Card, name: string, fields: readonly string[]): Promise<void> {
  await tap(card, ".kg-segment", "I dag");
  await tap(card, ".kg-edit-all");
  await choose(card, "Hentes af");
  await pickName(card, name);
  for (const field of fields) await write(card, `#kg-${field}`, field === "exit" ? "1500" : "0800");
  await tap(card, "dialog .kg-save");
  await settled(card);
  await settled(card);
  await closeWindow(card);
}

describe("a name Aula did not add, after it was sent from the sheet", () => {
  for (const how of ["answered", "found by Tjek igen"] as const)
    it(`is said as not added, not as Aula not reached (${how})`, async () => {
      const { card } = await presence({
        config: { children: [1002] },
        commands: commands({
          "aula_connect/pickup/add": outcomes([how === "answered" ? "not_done" : "unknown"]),
          "aula_connect/check": checks(["not_done"]),
        }),
      });
      await saveNamed(card, RUTH, ["entry"]);
      if (how !== "answered") {
        await tap(card, ".kg-snack-check");
        await settled(card);
      }
      expect(snack(card)).toBe("Faster Ruth blev ikke tilføjet for Oskar. Ingen tider er sendt.");
    });
});

describe("a name found not added, then added from Henteansvarlige without an answer", () => {
  it("keeps that add's Tjek igen, which reads it back, and then says the times only not sent", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown", "unknown"]),
        "aula_connect/check": checks(["not_done", "done"]),
      }),
    });
    await saveNamed(card, RUTH, ["exit", "entry"]);
    await tap(card, ".kg-snack-check");
    await settled(card);
    await tap(card, "#kg-tab-pickup");
    await addName(card, RUTH);
    await closeWindow(card);
    expect(texts(card, ".pickup-held")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet. Tjek igen " +
        "Faster Ruth blev ikke tilføjet for Ida og Oskar. Ingen tider er sendt.",
    ]);
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", RUTH);
    await tap(card, "dialog button", "Tjek igen");
    await settled(card);
    expect(sent(hass, "check")).toHaveLength(2);
    expect(windowText(card)).toContain("Faster Ruth er tilføjet.");
    await closeWindow(card);
    expect(snack(card)).toBe("Ikke gemt for Ida i dag og Oskar i dag");
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Ikke gemt for Ida: Faster Ruth er tilføjet, men Idas tider er ikke sendt endnu. " +
        "Ikke gemt for Oskar: Faster Ruth er tilføjet, men Oskars tider er ikke sendt endnu.",
    ]);
  });
});

describe("a name both siblings need, not added", () => {
  it("is said once in the sheet, for both", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/pickup/add": outcomes(["not_done"]) }),
    });
    await saveNamed(card, RUTH, ["exit", "entry"]);
    await tap(card, ".kg-edit-all");
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Faster Ruth blev ikke tilføjet for Ida og Oskar. Ingen tider er sendt.",
    ]);
  });
});

describe("a name one sibling has and the other lacks, not added", () => {
  it("holds back only the times of the child that needed it, and says it added once added", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/pickup/add": outcomes(["not_done", "ok"]) }),
    });
    await saveNamed(card, "Nabo Hans", ["exit", "entry"]);
    await tap(card, ".kg-edit-all");
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Nabo Hans blev ikke tilføjet for Ida. Ingen tider er sendt. " +
        "Ikke gemt for Oskar: Oskars tider blev ikke sendt.",
    ]);
    await closeWindow(card);
    await tap(card, "#kg-tab-pickup");
    await addName(card, "Nabo Hans");
    await closeWindow(card);
    await tap(card, "#kg-tab-times");
    await tap(card, ".kg-edit-all");
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Ikke gemt for Ida: Nabo Hans er tilføjet, men Idas tider er ikke sendt endnu. " +
        "Ikke gemt for Oskar: Oskars tider blev ikke sendt.",
    ]);
  });
});

describe("a name not added, then listed by the plans", () => {
  it("is no longer said not added, as the child has it", async () => {
    let others = [...IDA_PICKUP.others];
    const { plans, push } = idaListing(() => others);
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": plans,
        "aula_connect/pickup/add": outcomes(["not_done"]),
      }),
    });
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1001, TODAY));
    await choose(card, "Hentes af");
    await pickName(card, RUTH);
    await write(card, "#kg-exit", "1500");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    await closeWindow(card);
    others = [...others, { id: 777, name: RUTH }];
    push(hass);
    await settled(card);
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Ikke gemt for Ida: Faster Ruth er tilføjet, men Idas tider er ikke sendt endnu.",
    ]);
  });
});

/** Saves a child's times today from its row, collected by `name`. */
async function saveFor(
  card: Card,
  child: number,
  name: string,
  collected = "Hentes af",
): Promise<void> {
  await tap(card, row(child, TODAY));
  await choose(card, collected);
  await pickName(card, name);
  // Whether a child's day asks for a time to be collected depends on its plan.
  if (root(card).querySelector("dialog #kg-exit")) await write(card, "#kg-exit", "1500");
  await write(card, "#kg-entry", "0800");
  await tap(card, "dialog .kg-save");
  await settled(card);
  await settled(card);
  await closeWindow(card);
}

describe("names not added, from two saves of the same day", () => {
  it("says an add not confirmed apart from one not done, with its own Tjek igen", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/pickup/add": outcomes(["not_done", "unknown"]) }),
    });
    await tap(card, ".kg-segment", "I dag");
    await saveFor(card, 1001, RUTH);
    await saveFor(card, 1002, RUTH);
    expect(snack(card)).toBe(
      "Det kan ikke ses, om Faster Ruth blev tilføjet for Oskar. Ingen tider er sendt. " +
        "Faster Ruth blev ikke tilføjet for Ida. Ingen tider er sendt.",
    );
    expect(all(card, ".kg-snack-check")).toHaveLength(1);
  });

  it("says each add not done in the sheet", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/pickup/add": outcomes(["not_done", "not_done"]) }),
    });
    await tap(card, ".kg-segment", "I dag");
    await saveFor(card, 1001, RUTH);
    await saveFor(card, 1002, "Moster Ane");
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Faster Ruth blev ikke tilføjet for Ida. Ingen tider er sendt. " +
        "Moster Ane blev ikke tilføjet for Oskar. Ingen tider er sendt.",
    ]);
  });
});

describe("a name the child had, then lost again", () => {
  const RUTH_LISTED = { id: 777, name: RUTH };

  it("holds the times back again once the plans no longer list it", async () => {
    let others = [...IDA_PICKUP.others];
    const { plans, push } = idaListing(() => others);
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": plans,
        "aula_connect/pickup/add": outcomes(["not_done"]),
      }),
    });
    await tap(card, ".kg-segment", "I dag");
    await saveFor(card, 1001, RUTH);
    others = [...IDA_PICKUP.others, RUTH_LISTED];
    push(hass);
    await settled(card);
    expect(snack(card)).toBe("Ikke gemt for Ida i dag");
    others = [...IDA_PICKUP.others];
    push(hass);
    await settled(card);
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Faster Ruth blev ikke tilføjet for Ida. Ingen tider er sendt.",
    ]);
  });

  it("holds the times back again once it is deleted in Henteansvarlige", async () => {
    let others = [...IDA_PICKUP.others];
    const { plans, push } = idaListing(() => others);
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": plans,
        "aula_connect/pickup/add": outcomes(["not_done"]),
        "aula_connect/pickup/delete": () => ({ deleted: true }),
      }),
    });
    await tap(card, ".kg-segment", "I dag");
    await saveFor(card, 1001, RUTH);
    others = [...IDA_PICKUP.others, RUTH_LISTED];
    push(hass);
    await settled(card);
    await tap(card, "#kg-tab-pickup");
    await tap(card, `[data-detail="pickup|${RUTH}"]`);
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Faster Ruth blev ikke tilføjet for Ida. Ingen tider er sendt.",
    ]);
  });

  for (const [language, today, collected, said] of [
    [
      "da",
      "I dag",
      "Hentes af",
      "Faster Ruth er ikke henteansvarlig for Ida. Ingen tider er sendt.",
    ],
    ["en", "Today", "Collected by", "Faster Ruth does not collect Ida. No times were sent."],
  ] as const)
    it(`found added, then deleted, is said no longer to collect the child (${language})`, async () => {
      let others = [...IDA_PICKUP.others];
      const { plans, push } = idaListing(() => others);
      const { card, hass } = await presence({
        language,
        config: { children: [1001] },
        commands: commands({
          "aula_connect/plans/subscribe": plans,
          "aula_connect/pickup/add": outcomes(["unknown"]),
          "aula_connect/check": checks(["done"]),
          "aula_connect/pickup/delete": () => ({ deleted: true }),
        }),
      });
      await tap(card, ".kg-segment", today);
      await saveFor(card, 1001, RUTH, collected);
      await tap(card, ".kg-snack-check");
      await settled(card);
      others = [...IDA_PICKUP.others, RUTH_LISTED];
      push(hass);
      await settled(card);
      await tap(card, "#kg-tab-pickup");
      await tap(card, `[data-detail="pickup|${RUTH}"]`);
      await tap(card, "dialog .filled-button.danger");
      await settled(card);
      await closeWindow(card);
      expect(snack(card)).toBe(said);
    });
});

/** Both children's plans, listing `RUTH` for those `listed()` names, sent again by `push`. */
function siblingsListing(listed: () => readonly number[]): {
  plans: Commands[string];
  push: (hass: FakeHass) => void;
} {
  const plans: Commands[string] = (message) => {
    const found = plansOf(message);
    const child = Number(message.child_id);
    if (!listed().includes(child)) return found;
    const pickup = child === 1001 ? IDA_PICKUP : OSKAR_PICKUP;
    return {
      ...found,
      pickup: {
        ...pickup,
        others: [...pickup.others, { id: child === 1001 ? 777 : 778, name: RUTH }],
      },
    };
  };
  return {
    plans,
    push: (hass) => {
      for (const subscription of hass.connection.subscriptions)
        if (subscription.message.type === "aula_connect/plans/subscribe")
          subscription.callback(plans(subscription.message));
    },
  };
}

/** Opens Ida's day today and adds Oskar to it, the window left open. */
async function openForBoth(card: Card): Promise<void> {
  await tap(card, ".kg-segment", "I dag");
  await tap(card, row(1001, TODAY));
  await tap(card, "dialog .kg-for .face-choice", "Oskar");
}

/** Saves the open window collected by `RUTH`, its results left in sight. */
async function saveUnclosed(card: Card): Promise<void> {
  await choose(card, "Hentes af");
  await pickName(card, RUTH);
  if (root(card).querySelector("dialog #kg-exit")) await write(card, "#kg-exit", "1500");
  if (root(card).querySelector("dialog #kg-entry")) await write(card, "#kg-entry", "0800");
  await tap(card, "dialog .kg-save");
  await settled(card);
  await settled(card);
}

/** Saves the open window collected by `RUTH`, and closes it. */
async function saveRuth(card: Card): Promise<void> {
  await saveUnclosed(card);
  await closeWindow(card);
}

/** Chooses a child's whole series in the open window, rather than the one day. */
async function wholeSeries(card: Card, child: number): Promise<void> {
  const open = root(card).querySelector(`dialog .kg-scope-open[data-scope="${String(child)}"]`);
  if (open instanceof HTMLElement) {
    open.click();
    await settled(card);
  }
  const radio = all(card, `dialog input[name="kg-scope-${String(child)}"]`)[1];
  if (!(radio instanceof HTMLInputElement))
    throw new Error(`no series to choose for ${String(child)}`);
  radio.checked = true;
  radio.dispatchEvent(new Event("change"));
  await settled(card);
}

describe("one name added for two siblings, then listed for one of them alone", () => {
  it("names only the child still lacking it, after an add not done", async () => {
    let listed: number[] = [];
    const listing = siblingsListing(() => listed);
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": outcomes(["not_done"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    listed = [1001];
    listing.push(hass);
    await settled(card);
    expect(snack(card)).toBe(
      "Ikke gemt for Ida i dag. Faster Ruth blev ikke tilføjet for Oskar. Ingen tider er sendt.",
    );
    await tap(card, row(1002, TODAY));
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Ikke gemt for Ida: Faster Ruth er tilføjet, men Idas tider er ikke sendt endnu. " +
        "Faster Ruth blev ikke tilføjet for Oskar. Ingen tider er sendt.",
    ]);
  });

  it("names only the child it was deleted for, after an add found done", async () => {
    let listed: number[] = [];
    const listing = siblingsListing(() => listed);
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    await tap(card, ".kg-snack-check");
    await settled(card);
    listed = [1001, 1002];
    listing.push(hass);
    await settled(card);
    listed = [1001];
    listing.push(hass);
    await settled(card);
    expect(snack(card)).toBe(
      "Ikke gemt for Ida i dag. Faster Ruth er ikke henteansvarlig for Oskar. Ingen tider er sendt.",
    );
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result").join(" ")).toContain(
      "Faster Ruth er ikke henteansvarlig for Oskar.",
    );
  });
});

describe("a name not confirmed for two siblings, then another day not saved", () => {
  it("still says the name's add for both, beside the day", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/plan/save": outcomes(["not_done"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    await tap(card, row(1001, FRIDAY));
    await write(card, "#kg-entry", "0900");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    await closeWindow(card);
    expect(snack(card)).toBe(
      "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida og Oskar. Ingen tider er sendt. " +
        "Ikke gemt for Ida fredag",
    );
  });
});

describe("one name not added for two siblings' series of different repeats", () => {
  /** Oskar sent home every other Thursday from 15 October. */
  const plans: Commands[string] = (message) => {
    const found = plansOf(message);
    if (message.child_id !== 1002) return found;
    const days = found.days as { date: string }[];
    return {
      ...found,
      days: days.map((day) => {
        const since = (Date.parse(day.date) - Date.parse("2026-10-15")) / 86_400_000;
        return since >= 0 && since % 14 === 0
          ? {
              ...day,
              plan: {
                ...THURSDAYS,
                id: 21,
                type: "send_home",
                repeat: "every_2_weeks",
                repeat_from: "2026-10-15",
                repeat_to: null,
              },
            }
          : day;
      }),
    };
  };

  it("is still said as one change after midnight", async () => {
    const { card } = await presence({
      clock: "2026-10-29T23:40:00+01:00",
      commands: commands({
        "aula_connect/plans/subscribe": plans,
        "aula_connect/pickup/add": outcomes(["not_done"]),
      }),
    });
    await openForBoth(card);
    await wholeSeries(card, 1001);
    await wholeSeries(card, 1002);
    await saveRuth(card);
    const said = "Faster Ruth blev ikke tilføjet for Ida og Oskar. Ingen tider er sendt.";
    expect(snack(card)).toBe(said);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await settled(card);
    expect(snack(card)).toBe(said);
  });
});

describe("two adds of one name for one child, both not done, on one day after midnight", () => {
  it("stay two changes, said once where they say the same", async () => {
    const { card, hass } = await presence({
      clock: "2026-10-29T23:40:00+01:00",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/add": outcomes(["not_done", "not_done"]) }),
    });
    const records = recordsFor(hass.connection);
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1001, TODAY));
    await wholeSeries(card, 1001);
    await saveRuth(card);
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, "2026-11-05"));
    await saveRuth(card);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await settled(card);
    expect(sent(hass, "pickup/add")).toHaveLength(2);
    const items = records.pending("2026-10-30");
    expect(items.map((item) => [item.day, shownRecord(item)?.touch?.kind])).toEqual([
      ["2026-11-05", "day"],
      ["2026-11-05", "series"],
    ]);
    expect(new Set(items.map(changeKey)).size).toBe(2);
    expect(records.ledger.unsettled()).toEqual([]);
    const once = "Faster Ruth blev ikke tilføjet for Ida. Ingen tider er sendt.";
    expect(snack(card)).toBe(once);
    await tap(card, row(1001, "2026-11-05"));
    expect(texts(card, "dialog .kg-result")).toEqual([once]);
  });
});

describe("one name not added for two siblings, one sibling's day then locked", () => {
  it("is said on the locked row for both children, each named once", async () => {
    let locked = false;
    const plans: Commands[string] = (message) => {
      const found = plansOf(message);
      if (!locked || message.child_id !== 1001) return found;
      const days = found.days as { date: string }[];
      return {
        ...found,
        days: days.map((day) => (day.date === TODAY ? { ...day, locked: "vacation" } : day)),
      };
    };
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": plans,
        "aula_connect/pickup/add": outcomes(["not_done"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    locked = true;
    for (const subscription of hass.connection.subscriptions)
      if (subscription.message.type === "aula_connect/plans/subscribe")
        subscription.callback(plans(subscription.message));
    await settled(card);
    expect(texts(card, `${row(1001, TODAY)} .kg-row-note`)).toEqual([
      "Faster Ruth blev ikke tilføjet for Ida og Oskar. Ingen tider er sendt.",
    ]);
  });
});

describe("one name not confirmed for two siblings, read back", () => {
  const said =
    "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida og Oskar. Ingen tider er sendt.";

  it("is said as the name's add while it is read back", async () => {
    let answer: (result: unknown) => void = () => undefined;
    const { card } = await presence({
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      }),
    });
    await openForBoth(card);
    await saveUnclosed(card);
    await tap(card, "dialog .kg-check");
    expect(find(card, "dialog .kg-result p", undefined, HTMLElement).textContent.trim()).toBe(said);
    await closeWindow(card);
    expect(snack(card)).toBe(said);
    answer({ result: "unknown" });
    await settled(card);
  });

  it("says that Tjek igen reads the pickup people of both children", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
    });
    await openForBoth(card);
    await saveUnclosed(card);
    expect(texts(card, "dialog .kg-result .field-help")).toEqual([
      "Tjek igen læser kun Ida og Oskars henteansvarlige i Aula og sender intet.",
    ]);
  });
});

/** The accessible name of `selector`, with the word joiners and no-break spaces made plain. */
function labelOf(card: Card, selector: string): string {
  return (find(card, selector).getAttribute("aria-label") ?? "")
    .replace(/\u2060/g, "")
    .replace(/\u00a0/g, " ");
}

/** Pushes the plans `plans` makes to every plans subscription. */
async function pushPlans(card: Card, hass: FakeHass, plans: Commands[string]): Promise<void> {
  for (const subscription of hass.connection.subscriptions)
    if (subscription.message.type === "aula_connect/plans/subscribe")
      subscription.callback(plans(subscription.message));
  await settled(card);
}

/** A check of a change that answers only once `answer` is called. */
function slowCheck(): { command: Commands[string]; answer: (result: string) => void } {
  let answer: (result: string) => void = () => undefined;
  return {
    command: () =>
      new Promise((resolve) => {
        answer = (result) => {
          resolve({ result });
        };
      }),
    answer: (result) => {
      answer(result);
    },
  };
}

describe("one name's add not confirmed for two siblings, on every surface", () => {
  const said =
    "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida og Oskar. Ingen tider er sendt.";

  it("is said on a row as the add, and read back by a tap that says the pickup people are read", async () => {
    const check = slowCheck();
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": check.command,
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    expect(texts(card, `${row(1002, TODAY)} .kg-row-note`)).toEqual([said]);
    expect(labelOf(card, row(1002, TODAY))).toBe(
      `Oskar: I Aula nu: Ingen tider. Ikke gemt: Kommer 08.00 · Hentes af Faster Ruth. ${said} – tryk for at tjekke`,
    );
    await tap(card, row(1002, TODAY));
    expect(sent(hass, "check")).toEqual([
      {
        type: "aula_connect/check",
        change: "pickup/add",
        entry_id: "entry-a",
        child_ids: [1001, 1002],
        name: RUTH,
      },
    ]);
    expect(texts(card, `${row(1002, TODAY)} .kg-hint`)).toEqual([
      "Tjekker henteansvarlige i Aula…",
    ]);
    expect(labelOf(card, row(1002, TODAY))).toBe(
      `Oskar: I Aula nu: Ingen tider. Ikke gemt: Kommer 08.00 · Hentes af Faster Ruth. ${said} – tjekker`,
    );
    check.answer("unknown");
    await settled(card);
  });

  it("is said on a locked row as checked while it is read back, with no tap offered", async () => {
    let locked = false;
    const plans: Commands[string] = (message) => {
      const found = plansOf(message);
      if (!locked || message.child_id !== 1001) return found;
      const days = found.days as { date: string }[];
      return {
        ...found,
        days: days.map((day) => (day.date === TODAY ? { ...day, locked: "vacation" } : day)),
      };
    };
    const check = slowCheck();
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": plans,
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": check.command,
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    locked = true;
    await pushPlans(card, hass, plans);
    expect(labelOf(card, row(1001, TODAY))).toBe(`Ida: Ferie/fri. ${said} – tryk for at tjekke`);
    await tap(card, ".kg-snack-check");
    expect(labelOf(card, row(1001, TODAY))).toBe(`Ida: Ferie/fri. ${said} – tjekker`);
    check.answer("unknown");
    await settled(card);
  });

  it("has a line on Henteansvarlige with its Tjek igen, though it was sent from a day's window", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": checks(["unknown"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    await tap(card, "#kg-tab-pickup");
    expect(texts(card, ".pickup-held")).toEqual([`${said} Tjek igen`]);
    await tap(card, ".pickup-held button", "Tjek igen");
    await settled(card);
    expect(sent(hass, "check")).toEqual([
      {
        type: "aula_connect/check",
        change: "pickup/add",
        entry_id: "entry-a",
        child_ids: [1001, 1002],
        name: RUTH,
      },
    ]);
  });

  it("names both children once a day has passed and one child's series has moved on", async () => {
    const { card } = await presence({
      clock: "2026-10-29T23:50:00+01:00",
      commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
    });
    await openForBoth(card);
    await wholeSeries(card, 1001);
    await saveRuth(card);
    expect(snack(card)).toBe(said);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await settled(card);
    expect(snack(card)).toBe(said);
  });
});

describe("one name's add not confirmed for a child, in the overview", () => {
  it("is said as the add, not as times that may have been saved", async () => {
    const { card } = await presence({
      tag: "aula-connect-overview-card",
      commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
    });
    await tap(card, ".ov-plan .pack-edit");
    await choose(card, "Hentes af");
    await pickName(card, RUTH);
    await write(card, "#kg-exit", "1500");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    await closeWindow(card);
    const said = "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida. Ingen tider er sendt.";
    expect(texts(card, ".ov-plan .kg-written").at(-1)).toBe(said);
    expect(labelOf(card, ".ov-plan .pack-edit")).toBe(
      `Ida, i dag: I Aula nu: Hentes 15.30 af Mor. Ikke gemt: Hentes 15.00 af Faster Ruth. ${said} – tjek igen`,
    );
  });
});

describe("one name not added for two siblings, one sibling's times then written otherwise", () => {
  it("no longer holds that sibling's times, nor names that sibling", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/pickup/add": outcomes(["not_done"]) }),
    });
    await openForBoth(card);
    await saveRuth(card);
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "1500");
    await closeWindow(card);
    expect(snack(card)).toBe(
      "Faster Ruth blev ikke tilføjet for Oskar. Ingen tider er sendt. Ikke gemt for Ida i dag",
    );
  });

  it("names the children in the bar's order, whichever window was opened since", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/pickup/add": outcomes(["not_done"]) }),
    });
    await openForBoth(card);
    await saveRuth(card);
    const said = "Faster Ruth blev ikke tilføjet for Ida og Oskar. Ingen tider er sendt.";
    expect(snack(card)).toBe(said);
    await tap(card, row(1001, TODAY));
    await closeWindow(card);
    expect(snack(card)).toBe(said);
  });
});

describe("one name's add not confirmed for two siblings, then listed by the plans", () => {
  it("is settled as added for both, sending nothing, and lets their times be saved", async () => {
    let listed: number[] = [];
    const listing = siblingsListing(() => listed);
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": outcomes(["unknown"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    listed = [1001, 1002];
    listing.push(hass);
    await settled(card);
    expect(snack(card)).toBe("Ikke gemt for Ida i dag og Oskar i dag");
    expect(sent(hass, "check")).toEqual([]);
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Ikke gemt for Ida: Faster Ruth er tilføjet, men Idas tider er ikke sendt endnu. " +
        "Ikke gemt for Oskar: Faster Ruth er tilføjet, men Oskars tider er ikke sendt endnu.",
    ]);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).not.toBe("true");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });

  it("stays not confirmed for both while the plans list it for one, and holds a delete of it there", async () => {
    let listed: number[] = [];
    const listing = siblingsListing(() => listed);
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": outcomes(["unknown"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    listed = [1001];
    listing.push(hass);
    await settled(card);
    const said =
      "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida og Oskar. Ingen tider er sendt.";
    expect(snack(card)).toBe(said);
    for (const child of [1001, 1002])
      expect(texts(card, `${row(child, TODAY)} .kg-row-note`)).toEqual([said]);
    await tap(card, "#kg-tab-pickup");
    await tap(card, '[data-detail="pickup|Faster Ruth"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete")).toEqual([]);
    expect(windowText(card)).toContain(said);
  });
});

describe("a delete of a name not confirmed, and a day written to be collected by that name", () => {
  it("says why Save waits as a delete", async () => {
    const { card } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": outcomes(["unknown"]) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, TODAY));
    await pickName(card, "Mormor Grethe");
    expect(texts(card, "dialog #kg-save-note")).toEqual([
      "Det kan ikke ses, om Mormor Grethe blev slettet. Tjek først.",
    ]);
  });
});

describe("a name's add not confirmed, read back from another day's window", () => {
  it("says to wait for the reading while it reads, not to check first", async () => {
    const check = slowCheck();
    const { card } = await presence({
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": check.command,
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await choose(card, "Hentes af");
    await pickName(card, RUTH);
    await write(card, "#kg-exit", "1500");
    expect(texts(card, "dialog #kg-save-note")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet. Tjek først, før Faster Ruth tilføjes igen.",
    ]);
    await tap(card, "dialog .kg-check-held");
    expect(texts(card, "dialog #kg-save-note")).toEqual([
      "En ændring af Faster Ruth tjekkes i Aula. Vent, til den er tjekket.",
    ]);
    check.answer("unknown");
    await settled(card);
  });
});

describe("a name's add not confirmed whose days are gone, found added", () => {
  it("says the name added, not that Save sends times nothing holds", async () => {
    const { card, hass } = await presence({
      clock: "2026-10-29T23:50:00+01:00",
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await settled(card);
    await tap(card, ".kg-snack-check");
    await settled(card);
    await vi.advanceTimersByTimeAsync(SAY_MS);
    expect(recordsFor(hass.connection).region.textContent).toBe("Faster Ruth er tilføjet.");
  });
});

describe("one name's add done in Aula for two siblings, not confirmed, listed for one", () => {
  it("is not deleted for that one meanwhile, and is never sent again", async () => {
    let listed: number[] = [];
    let deleted = false;
    const listing = siblingsListing(() => listed);
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/pickup/delete": () => {
          deleted = true;
          return { deleted: true };
        },
        "aula_connect/check": () => ({ result: deleted ? "not_done" : "done" }),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    listed = [1001];
    listing.push(hass);
    await settled(card);
    await tap(card, "#kg-tab-pickup");
    await tap(card, '[data-detail="pickup|Faster Ruth"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    await tap(card, ".pickup-held .kg-check-held");
    await settled(card);
    await tap(card, "#kg-tab-times");
    await tap(card, row(1002, TODAY));
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    expect(sent(hass, "pickup/delete")).toEqual([]);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });
});

describe("a name's change not confirmed from Henteansvarlige, then shown done by the plans", () => {
  it("is settled for an add once the plans list the name", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": outcomes(["unknown"]),
      }),
    });
    await addName(card, RUTH);
    await closeWindow(card);
    expect(texts(card, ".pickup-held")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet. Tjek igen",
    ]);
    others = [...IDA_PICKUP.others, { id: 777, name: RUTH }];
    listing.push(hass);
    await settled(card);
    expect(all(card, ".pickup-held")).toHaveLength(0);
    expect(snack(card)).toBe("");
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, TODAY));
    await pickName(card, RUTH);
    expect(texts(card, "dialog #kg-save-note")).toEqual([]);
  });

  it("is settled for a delete once the plans no longer list its id", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/delete": outcomes(["unknown"]),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    expect(texts(card, ".pickup-held")).toEqual([
      "Det kan ikke ses, om Mormor Grethe blev slettet. Tjek igen",
    ]);
    others = [];
    listing.push(hass);
    await settled(card);
    expect(all(card, ".pickup-held")).toHaveLength(0);
    expect(snack(card)).toBe("");
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, TODAY));
    await pickName(card, "Mormor Grethe");
    expect(texts(card, "dialog #kg-save-note")).toEqual([]);
  });
});

describe("one name's add not confirmed, listed by the plans while it is read back", () => {
  for (const result of ["unknown", "not_done", "done"])
    it(`is said added, whatever the late answer (${result})`, async () => {
      let listed: number[] = [];
      const listing = siblingsListing(() => listed);
      const check = slowCheck();
      const { card, hass } = await presence({
        commands: commands({
          "aula_connect/plans/subscribe": listing.plans,
          "aula_connect/pickup/add": outcomes(["unknown"]),
          "aula_connect/check": check.command,
        }),
      });
      await openForBoth(card);
      await saveRuth(card);
      await tap(card, ".kg-snack-check");
      listed = [1001, 1002];
      listing.push(hass);
      await settled(card);
      check.answer(result);
      await settled(card);
      await vi.advanceTimersByTimeAsync(SAY_MS);
      expect(recordsFor(hass.connection).region.textContent).toBe(
        "Faster Ruth er tilføjet. Gem sender tiderne.",
      );
      expect(snack(card)).toBe("Ikke gemt for Ida i dag og Oskar i dag");
    });
});

describe("one name's add for two siblings, listed by the plans while it is on its way, then not confirmed", () => {
  it("is settled as added, and the times naming it are saved", async () => {
    let listed: number[] = [];
    const listing = siblingsListing(() => listed);
    let answer: () => void = () => undefined;
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": () =>
          new Promise((_, reject) => {
            answer = () => {
              reject(wsError("unknown", "Aula could not be read back"));
            };
          }),
      }),
    });
    await openForBoth(card);
    await saveUnclosed(card);
    listed = [1001, 1002];
    listing.push(hass);
    await settled(card);
    answer();
    await settled(card);
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    const records = recordsFor(hass.connection);
    expect(records.ledger.entries()).toEqual([]);
    expect(records.pending(TODAY)).toEqual([]);
    expect(snack(card)).toBe("Gemt for Ida og Oskar i dag.");
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });
});

describe("Henteansvarlige's window, left open while the plans settle its change not confirmed", () => {
  it("says an add added once the plans list the name", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": outcomes(["unknown"]),
      }),
    });
    await addName(card, RUTH);
    expect(windowText(card)).toContain("kan ikke se");
    others = [...IDA_PICKUP.others, { id: 777, name: RUTH }];
    listing.push(hass);
    await settled(card);
    expect(windowText(card)).toContain(`${RUTH} er tilføjet.`);
    expect(windowText(card)).not.toContain("kan ikke se");
  });

  it("offers an add's Tjek igen only while connected", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
    });
    await addName(card, RUTH);
    hass.connection.connected = false;
    hass.connection.emit("disconnected");
    await settled(card);
    await tap(card, "dialog button", "Tjek igen");
    expect(find(card, "dialog .kg-check-held").getAttribute("aria-disabled")).toBe("true");
    expect(sent(hass, "check")).toEqual([]);
  });

  it("says a delete deleted once the plans no longer list its id", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/delete": outcomes(["unknown"]),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(windowText(card)).toContain("kan ikke se");
    others = [];
    listing.push(hass);
    await settled(card);
    expect(windowText(card)).not.toContain("kan ikke se");
  });

  it("lets the rest of a delete for two siblings be sent once the plans settle the first", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/delete": outcomes(["unknown", "ok"]),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    others = [];
    listing.push(hass);
    await settled(card);
    expect(windowText(card)).not.toContain("kan ikke se");
    const button = find(card, "dialog .filled-button.danger", undefined, HTMLButtonElement);
    expect(button.disabled).toBe(false);
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501, 601]);
  });
});

describe("a name's add from a day's sheet not confirmed, found not added by Tjek igen", () => {
  it("lets the day be opened again, with Gem offered to add it again", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": checks(["not_done"]),
      }),
    });
    await openForBoth(card);
    await saveRuth(card);
    await tap(card, ".kg-snack-check");
    await settled(card);
    await settled(card);
    expect(find(card, row(1001, TODAY)).getAttribute("aria-disabled")).toBe("false");
    await tap(card, row(1001, TODAY));
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).not.toBe("true");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    expect(sent(hass, "pickup/add")).toHaveLength(2);
  });
});

describe("a name's add from a day's sheet not confirmed, listed by the plans, then deleted", () => {
  it("leaves the child's day open to change", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": listing.plans,
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/pickup/delete": () => ({ deleted: true }),
      }),
    });
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1001, TODAY));
    await saveRuth(card);
    others = [...IDA_PICKUP.others, { id: 777, name: RUTH }];
    listing.push(hass);
    await settled(card);
    await tap(card, "#kg-tab-pickup");
    await tap(card, `[data-detail="pickup|${RUTH}"]`);
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    others = IDA_PICKUP.others;
    listing.push(hass);
    await settled(card);
    await tap(card, "#kg-tab-times");
    expect(find(card, row(1001, TODAY)).getAttribute("aria-disabled")).toBe("false");
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
  });
});

describe("Henteansvarlige's delete window, its delete not confirmed, without a connection", () => {
  it("turns its Tjek igen off and says the change waits for the connection", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": outcomes(["unknown"]) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    hass.connection.connected = false;
    hass.connection.emit("disconnected");
    await settled(card);
    await tap(card, "dialog button", "Tjek igen");
    expect(find(card, "dialog .kg-check-held").getAttribute("aria-disabled")).toBe("true");
    expect(windowText(card)).toContain("Kan tjekkes, når forbindelsen er tilbage.");
    expect(sent(hass, "check")).toEqual([]);
  });
});

/** Plans listing `name` for `child` under the id `id`, as after Aula deleted it and added it anew. */
function renamed(child: number, id: number): Commands[string] {
  return (message) => {
    const found = plansOf(message);
    if (message.child_id !== child) return found;
    const pickup = child === 1001 ? IDA_PICKUP : OSKAR_PICKUP;
    return {
      ...found,
      pickup: {
        ...pickup,
        others: pickup.others.map((other) =>
          other.name === "Mormor Grethe" ? { ...other, id } : other,
        ),
      },
    };
  };
}

describe("Henteansvarlige's delete window, open as the plans list the name under another id", () => {
  it("still offers the name, and deletes it by its new id", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": () => ({ deleted: true }) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await pushPlans(card, hass, renamed(1001, 555));
    expect(windowText(card)).not.toContain("er slettet");
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([555]);
  });

  it("deletes it for every child chosen, each by its id now", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({ "aula_connect/pickup/delete": () => ({ deleted: true }) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await pushPlans(card, hass, renamed(1002, 650));
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501, 650]);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
  });
});

describe("Henteansvarlige's windows while the connection is down", () => {
  it("turn Tilføj off, send nothing on a tap, and offer it again once the connection is back", async () => {
    const { card, hass } = await presence({ tab: "pickup" });
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", RUTH);
    hass.connection.connected = false;
    hass.connection.emit("disconnected");
    await settled(card);
    const button = find(card, "dialog .window-actions .filled-button");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe("wait-connection-window");
    await tap(card, "dialog .window-actions .filled-button");
    expect(sent(hass, "pickup/add")).toEqual([]);
    hass.connection.connected = true;
    hass.connection.emit("ready");
    await settled(card);
    expect(find(card, "dialog .window-actions .filled-button").hasAttribute("aria-disabled")).toBe(
      false,
    );
    expect(windowText(card)).not.toContain("forbindelsen");
  });

  it("clear a refusal for the connection once it is back", async () => {
    const { card, hass } = await presence({ tab: "pickup", config: { children: [1001] } });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    // The connection drops as the tap is made: the card refuses to send it.
    hass.connection.connected = false;
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(windowText(card)).toContain("Intet blev sendt");
    hass.connection.emit("disconnected");
    await settled(card);
    hass.connection.connected = true;
    hass.connection.emit("ready");
    await settled(card);
    expect(windowText(card)).not.toContain("Intet blev sendt");
    expect(sent(hass, "pickup/delete")).toEqual([]);
  });
});

describe("Henteansvarlige's add lost with the connection, as Home Assistant loses it", () => {
  it("is read back once the connection is back, and said added, not answered with an error", async () => {
    let lose: () => void = () => undefined;
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/pickup/add": () =>
          new Promise((resolve) => {
            lose = () => {
              resolve(rejectedWith(lostCommand()));
            };
          }),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await addName(card, RUTH);
    hass.connection.connected = false;
    lose();
    hass.connection.emit("disconnected");
    await settled(card);
    expect(windowText(card)).toContain("Kan tjekkes, når forbindelsen er tilbage.");
    hass.connection.connected = true;
    hass.connection.emit("ready");
    await settled(card);
    await tap(card, "dialog button", "Tjek igen");
    await settled(card);
    expect(windowText(card)).toContain(`${RUTH} er tilføjet.`);
    expect(windowText(card)).not.toContain("Aula svarede med en fejl");
    expect(sent(hass, "pickup/add")).toHaveLength(1);
  });
});

describe("Henteansvarlige's delete window, the name added again before the plans list it", () => {
  it("does not say it is deleted, keeps Slet off until Aula lists it, then deletes it by its id", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": () => ({ deleted: true }) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    await addName(card, "Mormor Grethe");
    await closeWindow(card);
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    expect(windowText(card)).not.toContain("er slettet");
    expect(windowText(card)).toContain("Mormor Grethe kan slettes, når Aula viser navnet.");
    expect(find(card, "dialog .filled-button.danger").disabled).toBe(true);
    await tap(card, "dialog .filled-button.danger");
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
    await pushPlans(card, hass, renamed(1001, 950));
    expect(windowText(card)).not.toContain("når Aula viser navnet");
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501, 950]);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
  });
});

describe("Henteansvarlige's delete window, the plans listing the name under another id while its delete is on its way", () => {
  it("does not say it is deleted, and offers the name again by its new id", async () => {
    let answer: () => void = () => undefined;
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": () =>
          new Promise((resolve) => {
            answer = () => {
              resolve({ deleted: true });
            };
          }),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await pushPlans(card, hass, renamed(1001, 777));
    answer();
    await settled(card);
    await settled(card);
    expect(windowText(card)).not.toContain("er slettet");
    expect(windowText(card)).toContain("Mormor Grethe kan ikke længere vælges til at hente Ida.");
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501, 777]);
    answer();
    await settled(card);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
  });
});

describe("Henteansvarlige's delete for two children, the connection going after the first", () => {
  it("says it is deleted for the first, names only the other as left, and keeps the children chosen", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/pickup/delete": () => {
          hass.connection.connected = false;
          return { deleted: true };
        },
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501]);
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(windowText(card)).toContain("Mormor Grethe kan ikke længere vælges til at hente Oskar.");
    expect(find(card, "dialog .face-choice", "Ida").disabled).toBe(true);
    expect(find(card, "dialog .face-choice", "Oskar").disabled).toBe(true);
  });
});

describe("Henteansvarlige's changes lost with the connection, read back as not to be read", () => {
  it("says of a delete that Aula cannot be read now, and once found deleted, not that Aula answered with an error", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": () => rejectedWith(lostCommand()),
        "aula_connect/check": checks(["unknown", "done"]),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(windowText(card)).toContain(LOST);
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(windowText(card)).toContain(UNKNOWN);
    expect(windowText(card)).not.toContain(LOST);
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
    expect(windowText(card)).not.toContain("Aula svarede med en fejl");
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
  });

  it("says of an add that Aula cannot be read now", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/pickup/add": () => rejectedWith(lostCommand()),
        "aula_connect/check": checks(["unknown"]),
      }),
    });
    await addName(card, RUTH);
    expect(windowText(card)).toContain(LOST);
    await tap(card, "dialog button", "Tjek igen");
    await settled(card);
    expect(windowText(card)).toContain(UNKNOWN);
    expect(windowText(card)).not.toContain(LOST);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
  });
});

describe("Henteansvarlige's delete window, done for Ida and not for Oskar", () => {
  async function deleteFailingForOskar(error: unknown): Promise<Card> {
    const { card } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/pickup/delete": (message) => {
          if (message.pickup_id === 601) throw error;
          return { deleted: true };
        },
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    return card;
  }

  it("keeps Oskar chosen where his was refused, and does not say the name is deleted", async () => {
    const card = await deleteFailingForOskar(wsError("not_allowed", "Not allowed"));
    expect(find(card, "dialog .face-choice", "Oskar").disabled).toBe(true);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(windowText(card)).not.toContain("Mormor Grethe er slettet");
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(windowText(card)).toContain("Mormor Grethe kan ikke længere vælges til at hente Oskar.");
  });

  it("keeps Oskar chosen, with his Tjek igen, where it cannot be seen whether his went", async () => {
    const card = await deleteFailingForOskar(wsError("unknown", "No answer"));
    await tap(card, "dialog .face-choice", "Oskar");
    expect(windowText(card)).not.toContain("Mormor Grethe er slettet");
    expect(texts(card, "dialog .kg-check-held")).toEqual(["Tjek igen"]);
  });
});

describe("Henteansvarlige's delete window, Ida's name dropped by the plans while it is open", () => {
  it("does not say the name is deleted once Oskar, who still has it, is taken off", async () => {
    const listing = idaListing(() => []);
    const { card, hass } = await presence({ tab: "pickup" });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    listing.push(hass);
    await settled(card);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(windowText(card)).not.toContain("Mormor Grethe er slettet");
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(sent(hass, "pickup/delete")).toEqual([]);
  });
});

describe("Henteansvarlige's delete window turning finished", () => {
  it("gives the focus to Færdig once the delete is done", async () => {
    const { card } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": () => ({ deleted: true }) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    find(card, "dialog .filled-button.danger").focus();
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    vi.advanceTimersByTime(10);
    expect(root(card).activeElement).toBe(find(card, "dialog .filled-button", "Færdig"));
  });

  it("gives the focus to Færdig once the plans no longer list the name", async () => {
    const { card, hass } = await presence({ tab: "pickup", config: { children: [1001] } });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    find(card, "dialog .filled-button.danger").focus();
    idaListing(() => []).push(hass);
    await settled(card);
    vi.advanceTimersByTime(10);
    expect(root(card).activeElement).toBe(find(card, "dialog .filled-button", "Færdig"));
  });
});

describe("Henteansvarlige's delete lost with the connection, read back as not done", () => {
  it("says it was not done, not that Aula answered with an error", async () => {
    const { card } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["lost"]),
        "aula_connect/check": checks(["not_done"]),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(windowText(card)).toContain(NOT_DONE_UNANSWERED);
    expect(windowText(card)).not.toContain("Aula svarede med en fejl");
  });
});

describe("a listed add of a name, found done by Tjek igen on Henteansvarlige", () => {
  const UNSETTLED = "aula_connect/unsettled/subscribe";
  const [IDA] = CHILDREN;
  const ADD: UnsettledChange = listedChange({
    id: "u-11",
    change: "pickup/add",
    arguments: { entry_id: IDA?.entry_id, child_ids: [IDA?.child_id], name: RUTH },
    sent: "2026-10-29T08:00:00+00:00",
    status: "unknown",
  });

  it("is not offered again, though the list drops it before the answer", async () => {
    let listed: FakeHass | undefined;
    const drop = (): void => {
      for (const sub of listed?.connection.subscriptions ?? [])
        if (sub.message.type === UNSETTLED) sub.callback({ changes: [] });
    };
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [IDA?.child_id] },
      commands: commands({
        // Aula Connect settles a whole check before it answers.
        "aula_connect/check": () => {
          drop();
          return { result: "done" };
        },
      }),
      setup: (made: FakeHass) => {
        listed = made;
        made.connection.feeds = {
          ...made.connection.feeds,
          [UNSETTLED]: () => ({ changes: [ADD] }),
        };
      },
    });
    await tap(card, ".pickup-held .kg-check-held");
    await addName(card, RUTH);
    expect(sent(hass, "pickup/add")).toEqual([]);
  });
});
