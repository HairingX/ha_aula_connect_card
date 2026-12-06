import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import { toggleChild } from "../../src/core/selection.ts";
import { present, type FakeHass } from "../fake-hass.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { IDA_PICKUP, plansOf } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { checks, outcomes } from "./outcome-helpers.ts";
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
      "Det kan ikke ses, om Faster Ruth blev tilføjet. Tjek igen",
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
    expect(snack(card)).toBe("Ikke gemt for Ida i dag. Ikke bekræftet for Oskar i dag");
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
