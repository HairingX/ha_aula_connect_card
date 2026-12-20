import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, selection } from "../../src/core/selection.ts";
import type { Change, Child, ListedChange } from "../../src/core/types.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { all, mount, unmountAll, type MountOptions } from "../fixtures/mount.ts";
import { listed } from "../fixtures/listed.ts";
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
    "aula_connect/plan/subscribe": plansOf,
    "aula_connect/pickup/create": () => ({ after_error: false }),
    "aula_connect/pickup/delete": () => ({ after_error: false }),
    "aula_connect/go_home_with/list": () => GO_HOME_WITH,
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

// Pickup people is Coming and going's third tab.
function mountPickup(scenario: string, options: MountOptions = {}): ReturnType<typeof mount> {
  return mount(PRESENCE, scenario, { ...options, tab: "pickup" });
}

const SAVE = "dialog .window-actions .filled-button";
const CLOSE = "dialog .window-actions:not(.check-again) .text-button";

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

  it("adds a name for the children chosen, through each entry once, offering the rest again, closed by Luk once added for some", async () => {
    let fail = false;
    const children = [IDA, { ...OSKAR, entry_id: "entry-b", guardian: "Peter Testesen" }];
    const { card, hass } = await mountPickup("thu-1000", {
      children,
      commands: commands({
        "aula_connect/pickup/create": (message) => {
          if (fail && message.entry_id === "entry-b") throw wsError("home_assistant_error", "x");
          return { after_error: false };
        },
      }),
    });
    await tap(card, ".window-actions .filled-button");
    expect(windowText(card)).toContain("Tilføj henteansvarlig");
    const add = (): HTMLButtonElement => find(card, SAVE);
    expect(add().disabled).toBe(true);
    await type(card, "dialog .pickup-name", " Moster Ane ");
    expect(add().disabled).toBe(false);
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, "dialog .face-choice", "Ida");
    expect(add().disabled).toBe(true);
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .face-choice", "Oskar");
    fail = true;
    expect(texts(card, CLOSE)).toEqual(["Annullér"]);
    await tap(card, SAVE);
    expect(windowText(card)).toContain("Tilføjet for Ida.");
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu. Prøv igen senere.");
    expect(find(card, "dialog .face-choice", "Ida").disabled).toBe(true);
    fail = false;
    await tap(card, SAVE);
    expect(sent(hass, "pickup/create")).toEqual([
      {
        type: "aula_connect/pickup/create",
        entry_id: "entry-a",
        child_ids: [1001],
        name: "Moster Ane",
      },
      {
        type: "aula_connect/pickup/create",
        entry_id: "entry-b",
        child_ids: [1002],
        name: "Moster Ane",
      },
      {
        type: "aula_connect/pickup/create",
        entry_id: "entry-b",
        child_ids: [1002],
        name: "Moster Ane",
      },
    ]);
    expect(windowText(card)).toContain("Moster Ane er tilføjet.");
    expect(selection().senders.get(1002)).toBe("entry-b");
  });

  it("sends a name as typed, and says Aula Connect's refusal of its length", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/create": () => {
          throw wsError("service_validation_error", "x", "pickup_name_length", {
            min: "2",
            max: "100",
          });
        },
      }),
      config: { children: [1001] },
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "A");
    expect(find(card, SAVE).disabled).toBe(false);
    await tap(card, SAVE);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(windowText(card)).toContain("Intet blev sendt: et navn skal have 2 til 100 tegn.");
    expect(find(card, SAVE).disabled).toBe(false);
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
    expect(sent(hass, "pickup/create")).toHaveLength(1);
  });

  it("deletes a name for the children chosen, each of its ids once, offering the rest again, closed by Luk once deleted for some", async () => {
    let fail = true;
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/delete": (message) => {
          if (fail && message.pickup_id === 601) throw wsError("home_assistant_error", "x");
          return { after_error: false };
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
    expect(texts(card, CLOSE)).toEqual(["Annullér"]);
    await tap(card, SAVE);
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu. Prøv igen senere.");
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    fail = false;
    await tap(card, SAVE);
    expect(sent(hass, "pickup/delete")).toEqual([
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 501 },
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 601 },
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 601 },
    ]);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
    await tap(card, "dialog .detail-close");
    await tap(card, ".family-row .icon-button");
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
      commands: commands({ "aula_connect/plan/subscribe": () => undefined }),
    });
    expect(all(waiting, '[role="status"]')).toHaveLength(1);
    unmountAll();
    forget();
    const { card: none } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/plan/subscribe": (message) => ({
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
          "aula_connect/plan/subscribe": () => {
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
  it("reads a name added back, never adding it again on a tap, closed by Luk meanwhile", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/create": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(windowText(card)).toContain("Moster Ane er tilføjet.");
  });

  it("reads a name deleted back, never deleting it again on a tap, saying whom it was deleted for, closed by Luk meanwhile", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
    // Oskar keeps the name: it is deleted for Ida alone.
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(windowText(card)).not.toContain("Mormor Grethe er slettet");
  });
});

describe("a name not confirmed added", () => {
  it("is shown as Aula Connect lists it in a window opened anew, read back there, and offered again once found not added", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": outcomes(["unknown", "ok"]),
        "aula_connect/unsettled/check": checks(["not_done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .detail-close");
    expect(texts(card, ".pickup-held .check-again button")).toEqual(["Tjek igen"]);
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "moster ane");
    expect(windowText(card)).toContain("Moster Ane");
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    expect(sent(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(all(card, "dialog .check-again button")).toHaveLength(0);
    await tap(card, SAVE);
    expect(sent(hass, "pickup/create")).toHaveLength(2);
    expect(windowText(card)).toContain("moster ane er tilføjet.");
  });

  it("is shown in a day's sheet once its add from here could not be confirmed", async () => {
    const { card } = await mountPickup("thu-1000", {
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/create": outcomes(["lost"]) }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    await tap(card, "dialog .detail-close");
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, FRIDAY));
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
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

describe("a name's add", () => {
  it("added here and listed by the plans is not added again from a day's sheet", async () => {
    let added = false;
    const plans: Commands[string] = (message) => {
      const found = plansOf(message) as { pickup: { others: unknown[] } };
      return added
        ? {
            ...found,
            pickup: {
              ...found.pickup,
              others: [...found.pickup.others, { id: 900, name: "Moster Ane" }],
            },
          }
        : found;
    };
    const { card, hass } = await mountPickup("thu-1000", {
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/subscribe": plans,
        "aula_connect/pickup/create": () => {
          added = true;
          return { after_error: false };
        },
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    await tap(card, "dialog .window-actions .filled-button");
    for (const subscription of hass.connection.subscriptions)
      if (subscription.message.type === "aula_connect/plan/subscribe")
        subscription.callback(plans(subscription.message));
    await settled(card);
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, FRIDAY));
    await choose(card, "Hentes af");
    await pickInSheet(card, "Moster Ane");
    await write(card, "#kg-exit", "15:00");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });

  it("not confirmed keeps the name and the children as sent, and reads back the name sent", async () => {
    const { card } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/create": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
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
        "aula_connect/pickup/create": (message) =>
          message.entry_id === "entry-a" ? added() : { after_error: true },
        "aula_connect/unsettled/check": checks(["done"]),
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
    expect(sent(hass, "pickup/create").map((message) => message.entry_id)).toEqual([
      "entry-a",
      "entry-b",
    ]);
    expect(windowText(card)).toContain("Moster Ane er tilføjet.");
    expect(texts(card, "dialog .after-error")).toEqual([after("Moster Ane er tilføjet")]);
  });

  it("says a name was deleted though Aula answered with an error", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["after"], { after_error: false }),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, SAVE);
    expect(sent(hass, "pickup/delete")).toEqual([
      { type: "aula_connect/pickup/delete", entry_id: "entry-a", pickup_id: 501 },
    ]);
    expect(texts(card, "dialog .after-error")).toEqual([after("Mormor Grethe er slettet")]);
  });

  it("reads a name deleted back by its listed change, and takes it found deleted for every child as deleted", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/delete": (message) =>
          message.pickup_id === 601 ? outcomes(["unknown"])() : { after_error: false },
        "aula_connect/unsettled/check": checks(["not_done", "done"]),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    // Aula Connect lists a change settled only for a minute.
    hass.connection.unsettled.length = 0;
    hass.connection.listUnsettled();
    await settled(card);
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([
      501, 601, 601,
    ]);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
  });
});

const FORGOTTEN =
  "Det er for længe siden, så vi kan ikke længere se, om det gik igennem. Se efter i Aula, før du sender det igen.";

describe("a name's change Aula Connect has forgotten", () => {
  it("is offered again in the window that adds it, saying to look in Aula first", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      commands: commands({
        "aula_connect/pickup/create": outcomes(["lost", "ok"]),
        "aula_connect/request/get": () => ({ status: "forgotten" }),
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([FORGOTTEN]);
    expect(all(card, "dialog .check-again button")).toHaveLength(0);
    expect(find(card, SAVE).disabled).toBe(false);
    await tap(card, SAVE);
    expect(sent(hass, "pickup/create")).toHaveLength(2);
    expect(windowText(card)).toContain("Moster Ane er tilføjet.");
  });

  it("is offered again in the window that deletes it, saying to look in Aula first", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["lost"]),
        "aula_connect/request/get": () => ({ status: "forgotten" }),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, SAVE);
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([FORGOTTEN]);
    expect(find(card, SAVE).disabled).toBe(false);
    expect(sent(hass, "request/get")).toEqual([
      expect.objectContaining({
        type: "aula_connect/request/get",
        age: expect.any(Number) as unknown,
      }),
    ]);
  });
});

/** A plan of Ida's today Aula Connect lists while it is not settled, as one naming who collects. */
function listPlan(hass: FakeHass, fields: Partial<ListedChange> = {}): void {
  hass.connection.unsettled.push(
    listed({
      id: "u-plan",
      command: "plan/save",
      children: [IDA.child_id],
      about: { from: "2026-10-29", to: "2026-10-29", repeat: "never" },
      ...fields,
    }),
  );
  hass.connection.listUnsettled();
}

describe("a plan of a child's not settled, which may name who collects it", () => {
  it("is shown in the windows that add and delete a name for the child, not among the names", async () => {
    const { card, hass } = await mountPickup("thu-1000", { commands: commands() });
    listPlan(hass);
    await settled(card);
    expect(all(card, ".pickup-held")).toHaveLength(0);
    await tap(card, ".window-actions .filled-button");
    expect(windowText(card)).toContain("Tider for Ida i dag");
    await tap(card, "dialog .detail-close");
    await tap(card, ".family-row .icon-button", undefined);
    expect(windowText(card)).toContain("Tider for Ida i dag");
  });

  it("holds a name's add it clashes with, and offers it again once it is settled", async () => {
    const { card, hass } = await mountPickup("thu-1000", {
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": () => {
          throw Object.assign(wsError("unsettled", "Another change is not settled"), {
            translation_placeholders: { unsettled_id: "u-plan", same: "false" },
          });
        },
      }),
    });
    listPlan(hass);
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    await tap(card, SAVE);
    expect(all(card, 'dialog .alert.error[role="alert"]')).toEqual([]);
    expect(windowText(card)).toContain("Tider for Ida i dag");
    expect(find(card, SAVE).disabled).toBe(true);
    hass.connection.unsettled[0] = { ...present(hass.connection.unsettled[0]), status: "done" };
    hass.connection.listUnsettled();
    await settled(card);
    expect(find(card, SAVE).disabled).toBe(false);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
  });
});
