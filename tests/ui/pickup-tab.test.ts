import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, selection } from "../../src/core/selection.ts";
import type { Change, Child } from "../../src/core/types.ts";
import { wsError, type FakeHass } from "../fake-hass.ts";
import { all, mount, unmountAll, type MountOptions } from "../fixtures/mount.ts";
import { GO_HOME_WITH, plansOf } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { after, checks, LOST, NOT_DONE, outcomes, UNKNOWN } from "./outcome-helpers.ts";
import { choose, FRIDAY, row, write } from "./presence-helpers.ts";

const PRESENCE = "aula-connect-presence-card";
const [IDA, OSKAR] = CHILDREN as [Child, Child];

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/plans/subscribe": plansOf,
    "aula_connect/pickup/add": () => ({ added: true }),
    "aula_connect/pickup/delete": () => ({ deleted: true }),
    "aula_connect/go_home_with": () => GO_HOME_WITH,
    ...overrides,
  };
}

function sent(hass: FakeHass, kind: string): Record<string, unknown>[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

function allowing(allowed: readonly Change[], children = CHILDREN): Child[] {
  return children.map((child) => ({ ...child, allowed }));
}

// Henteansvarlige is Komme/gå's third tab.
function mountPickup(scenario: string, options: MountOptions = {}): ReturnType<typeof mount> {
  return mount(PRESENCE, scenario, { ...options, tab: "pickup" });
}

const SAVE = "dialog .window-actions .filled-button";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(async () => {
  unmountAll();
  forget();
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", location.pathname);
  vi.useRealTimers();
  vi.restoreAllMocks();
  await new Promise((resolve) => setImmediate(resolve));
});

describe("Henteansvarlige", () => {
  it("lists who may collect each child, the parents first, and a name added with its Slet", async () => {
    const { card } = await mountPickup("thu-1000", { commands: commands() });
    expect(texts(card, ".family-head")).toEqual(["Forældre", "Andre"]);
    expect(texts(card, ".family-row .family-title")).toEqual([
      "Lise Testesen",
      "Peter Testesen",
      "Mormor Grethe",
      "Nabo Hans",
    ]);
    expect(texts(card, ".family-row .family-sub")).toEqual([
      "Mor · Ida og Oskar",
      "Far · Ida og Oskar",
      "Andre · Ida og Oskar",
      "Andre · Oskar",
    ]);
    expect(
      all(card, ".family-row .icon-button").map((item) => item.getAttribute("aria-label")),
    ).toEqual(["Slet henteansvarlig: Mormor Grethe", "Slet henteansvarlig: Nabo Hans"]);
    expect(texts(card, ".window-actions .filled-button")).toEqual(["Tilføj henteansvarlig"]);
  });

  it("adds a name for the children chosen, through each entry once, offering the rest again", async () => {
    let fail = false;
    const children = [IDA, { ...OSKAR, entry_id: "entry-b", guardian: "Peter Testesen" }];
    const { card, hass } = await mountPickup("thu-1000", {
      children,
      commands: commands({
        "aula_connect/pickup/add": (message) => {
          if (fail && message.entry_id === "entry-b") throw wsError("home_assistant_error", "x");
          return { added: true };
        },
      }),
    });
    await tap(card, ".window-actions .filled-button");
    expect(windowText(card)).toContain("Tilføj henteansvarlig");
    const add = (): HTMLButtonElement => find(card, SAVE);
    expect(add().disabled).toBe(true);
    await type(card, "dialog .pickup-name", "A");
    expect(windowText(card)).toContain("Et navn skal have 2 til 100 tegn.");
    expect(add().disabled).toBe(true);
    await type(card, "dialog .pickup-name", " Moster Ane ");
    expect(add().disabled).toBe(false);
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, "dialog .face-choice", "Ida");
    expect(add().disabled).toBe(true);
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .face-choice", "Oskar");
    fail = true;
    await tap(card, SAVE);
    expect(windowText(card)).toContain("Tilføjet for Ida.");
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu. Prøv igen senere.");
    expect(find(card, "dialog .face-choice", "Ida").disabled).toBe(true);
    fail = false;
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add")).toEqual([
      {
        type: "aula_connect/pickup/add",
        entry_id: "entry-a",
        child_ids: [1001],
        name: "Moster Ane",
      },
      {
        type: "aula_connect/pickup/add",
        entry_id: "entry-b",
        child_ids: [1002],
        name: "Moster Ane",
      },
      {
        type: "aula_connect/pickup/add",
        entry_id: "entry-b",
        child_ids: [1002],
        name: "Moster Ane",
      },
    ]);
    expect(windowText(card)).toContain("Moster Ane er tilføjet.");
    expect(selection().senders.get(1002)).toBe("entry-b");
  });

  it("adds a name for the one child without asking whom for", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands(),
      config: { children: [1001] },
    });
    await tap(card, ".window-actions .filled-button");
    expect(all(card, "dialog .face-choice")).toHaveLength(0);
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
  });

  it("deletes a name for the children chosen, each of its ids once, offering the rest again", async () => {
    let fail = true;
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/delete": (message) => {
          if (fail && message.pickup_id === 601) throw wsError("home_assistant_error", "x");
          return { deleted: true };
        },
      }),
    });
    await tap(card, ".family-row .icon-button");
    expect(windowText(card)).toContain(
      "Mormor Grethe kan ikke længere vælges til at hente Ida og Oskar.",
    );
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .face-choice", "Oskar");
    expect(windowText(card)).not.toContain("kan ikke længere");
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, SAVE);
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu. Prøv igen senere.");
    fail = false;
    await tap(card, SAVE);
    expect(sent(hass, "pickup/delete")).toEqual([
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 501 },
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 601 },
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 601 },
    ]);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
    await tap(card, "dialog .detail-close");
    await tap(card, ".family-row .icon-button", undefined);
    await tap(card, "dialog .detail-close");
    const [, nabo] = all(card, ".family-row .icon-button") as HTMLButtonElement[];
    nabo?.click();
    await settled(card);
    expect(all(card, "dialog .face-choice")).toHaveLength(0);
  });

  it("changes nothing without the right or custody, waits for the names, and says why it has none", async () => {
    const { card } = await mountPickup("thu-1000", {
      commands: commands(),
      children: allowing(["vacations"]),
    });
    expect(all(card, ".icon-button")).toHaveLength(0);
    expect(all(card, ".window-actions")).toHaveLength(0);
    unmountAll();
    forget();
    const { card: waiting } = await mountPickup("thu-1000", {
      commands: commands({ "aula_connect/plans/subscribe": () => undefined }),
    });
    expect(all(waiting, '[role="status"]')).toHaveLength(1);
    unmountAll();
    forget();
    const { card: none } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/plans/subscribe": (message) => ({
          ...plansOf(message),
          custody: false,
          pickup: { parents: [], others: [] },
        }),
      }),
    });
    expect(texts(none, ".empty-line")).toEqual(["Ingen andre er tilføjet."]);
    expect(texts(none, ".family-head")).toEqual(["Andre"]);
    expect(all(none, ".window-actions")).toHaveLength(0);
    unmountAll();
    forget();
    const { card: refused } = await mountPickup("thu-1000", {
      setup: (hass) => {
        hass.connection.feeds = {
          "aula_connect/plans/subscribe": () => {
            throw wsError("not_found", "Child not found");
          },
        };
      },
    });
    expect(all(refused, ".alert")).toHaveLength(2);
    expect(texts(refused, ".empty-line")).toEqual(["Ingen andre er tilføjet."]);
  });
});

describe("a name whose answer a lost connection kept away", () => {
  it("reads a name added back, never adding it again on a tap", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/add": outcomes(["lost"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    expect(windowText(card)).toContain("Moster Ane er tilføjet.");
  });

  it("reads a name deleted back, never deleting it again on a tap, saying whom it was deleted for", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["lost"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
    // Oskar keeps the name: it is deleted for Ida alone.
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(windowText(card)).not.toContain("Mormor Grethe er slettet");
  });
});

describe("a name not confirmed added", () => {
  it("is not added again from a window opened anew before it is read back, and is again once found not added", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown", "ok"]),
        "aula_connect/check": checks(["unknown", "not_done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .detail-close");
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "moster ane");
    expect(texts(card, "dialog .kg-error")).toEqual([
      "Det kan ikke ses, om Moster Ane blev tilføjet.",
    ]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .kg-check-held");
    await settled(card);
    expect(all(card, "dialog .kg-check-held")).toHaveLength(0);
    expect(windowText(card)).toContain("Moster Ane blev ikke tilføjet og kan tilføjes igen.");
    expect(find(card, SAVE).disabled).toBe(false);
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add")).toHaveLength(2);
    expect(windowText(card)).toContain("moster ane er tilføjet.");
  });

  it("is held in a day's sheet once its add from here could not be confirmed", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/add": outcomes(["lost"]) }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    await tap(card, "dialog .detail-close");
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, FRIDAY));
    await choose(card, "Hentes af");
    const who = find(card, "#kg-who", undefined, HTMLInputElement);
    who.dispatchEvent(new Event("focus"));
    who.value = "Moster Ane";
    who.dispatchEvent(new Event("input"));
    await settled(card);
    who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await settled(card);
    await write(card, "#kg-exit", "1500");
    expect(texts(card, "#kg-save-note")).toEqual([
      "Det kan ikke ses, om Moster Ane blev tilføjet. Tjek først, før Moster Ane tilføjes igen.",
    ]);
    await tap(card, "dialog .kg-save");
    expect(sent(hass, "pickup/add")).toHaveLength(1);
  });
});

async function pickInSheet(card: Awaited<ReturnType<typeof mount>>["card"], name: string) {
  const who = find(card, "#kg-who", undefined, HTMLInputElement);
  who.dispatchEvent(new Event("focus"));
  who.value = name;
  who.dispatchEvent(new Event("input"));
  await settled(card);
  const offered = all(card, "dialog .kg-option").find(
    (option) => option.querySelector(".kg-option-label")?.textContent.trim() === name,
  );
  if (offered instanceof HTMLElement) offered.click();
  else who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settled(card);
}

describe("a name in Komme/gå's ledger", () => {
  it("not confirmed for one child is held after an add of it for a sibling of the same entry", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
    });
    const open = async (only: string): Promise<void> => {
      await tap(card, ".window-actions .filled-button");
      await tap(card, "dialog .face-choice", only);
      await type(card, "dialog .pickup-name", "Moster Ane");
    };
    await open("Oskar");
    await tap(card, SAVE);
    await tap(card, "dialog .detail-close");
    await open("Ida");
    expect(find(card, SAVE).disabled).toBe(false);
    await tap(card, SAVE);
    await tap(card, "dialog .detail-close");
    await open("Oskar");
    expect(texts(card, "dialog .kg-error")).toEqual([
      "Det kan ikke ses, om Moster Ane blev tilføjet.",
    ]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add").map((message) => message.child_ids)).toEqual([[1001], [1002]]);
  });

  it("added here is not added again from a day's sheet", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      config: { children: [1001] },
      commands: commands(),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    await tap(card, "dialog .window-actions .filled-button");
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, FRIDAY));
    await choose(card, "Hentes af");
    await pickInSheet(card, "Moster Ane");
    await write(card, "#kg-exit", "1500");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });

  it("not confirmed keeps the name and the children as sent, and reads back the name sent", async () => {
    const { card } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/add": outcomes(["unknown"]),
        "aula_connect/check": checks(["done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .pickup-name", undefined, HTMLInputElement).disabled).toBe(true);
    expect(find(card, "dialog .face-choice", "Oskar").disabled).toBe(true);
    await type(card, "dialog .pickup-name", "Moster Bo");
    expect(find(card, "dialog .pickup-name", undefined, HTMLInputElement).value).toBe("Moster Ane");
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    expect(windowText(card)).toContain("Moster Ane er tilføjet.");
    expect(windowText(card)).not.toContain("Moster Bo");
  });
});

describe("a name Aula answered with an error", () => {
  it("reads a name added back, and adds it through the rest on a tap", async () => {
    const children = [IDA, { ...OSKAR, entry_id: "entry-b", guardian: "Peter Testesen" }];
    const added = outcomes(["unknown"]);
    const { card, hass } = await mountPickup("thu-1000", {
      children,
      commands: commands({
        "aula_connect/pickup/add": (message) =>
          message.entry_id === "entry-a" ? added() : { added: true, after_error: true },
        "aula_connect/check": checks(["done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(windowText(card)).toContain("Tilføjet for Ida.");
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add").map((message) => message.entry_id)).toEqual([
      "entry-a",
      "entry-b",
    ]);
    expect(windowText(card)).toContain("Moster Ane er tilføjet.");
    expect(texts(card, "dialog .after-error")).toEqual([after("Moster Ane er tilføjet")]);
  });

  it("says a name was deleted though Aula answered with an error", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({ "aula_connect/pickup/delete": outcomes(["after"], { deleted: true }) }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, SAVE);
    expect(sent(hass, "pickup/delete")).toEqual([
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 501 },
    ]);
    expect(texts(card, "dialog .after-error")).toEqual([after("Mormor Grethe er slettet")]);
  });

  it("reads a name deleted back, and takes it found deleted for every child as deleted", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/delete": (message) =>
          message.pickup_id === 601 ? outcomes(["unknown"])() : { deleted: true },
        "aula_connect/check": checks(["not_done", "done"]),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "check")).toEqual([
      {
        type: "aula_connect/check",
        change: "pickup/delete",
        entry_id: "entry-a",
        pickup_id: 601,
      },
      {
        type: "aula_connect/check",
        change: "pickup/delete",
        entry_id: "entry-a",
        pickup_id: 601,
      },
    ]);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([
      501, 601, 601,
    ]);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
    expect(texts(card, "dialog .after-error")).toEqual([after("Mormor Grethe er slettet")]);
  });
});
