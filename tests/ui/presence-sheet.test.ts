import { describe, expect, it, onTestFinished, vi } from "vitest";

import "../../src/index.ts";
import { toggleChild } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { present, wsError } from "../fake-hass.ts";
import { CONTACT_GROUPS, CONTACTS, todayOf } from "../fixtures/family.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, windowText } from "./family-helpers.ts";
import {
  choose,
  commands,
  FRIDAY,
  presence,
  row,
  save,
  sent,
  snack,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

const READING_CONTACTS: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: [...child.reads, "contacts"],
}));

/** Gives the browser a date picker that `showPicker()` opens, for this test alone. */
function withPicker(): ReturnType<typeof vi.fn> {
  const showPicker = vi.fn();
  Object.defineProperty(HTMLInputElement.prototype, "showPicker", {
    value: showPicker,
    configurable: true,
  });
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLInputElement.prototype, "showPicker");
  });
  return showPicker;
}

function who(card: Card): HTMLInputElement {
  return find(card, "#kg-who", undefined, HTMLInputElement);
}

async function key(card: Card, name: string): Promise<void> {
  who(card).dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
  await settled(card);
}

async function search(card: Card, text: string): Promise<void> {
  const input = who(card);
  input.dispatchEvent(new Event("focus"));
  await settled(card);
  input.value = text;
  input.dispatchEvent(new Event("input"));
  await settled(card);
  await settled(card);
}

function options(card: Card): string[] {
  return texts(card, "dialog .kg-option .kg-option-label");
}

async function openStep(card: Card, step: "repeat" | "spare" | "comment"): Promise<void> {
  await tap(card, `dialog .kg-step-row[data-step="${step}"]`);
}

async function back(card: Card): Promise<void> {
  await tap(card, "dialog .kg-step-back");
}

function rowValue(card: Card, step: "repeat" | "spare" | "comment"): string[] {
  return texts(card, `dialog .kg-step-row[data-step="${step}"] .kg-step-value`);
}

describe("who collects", () => {
  it("offers the names saved, filtered as the user types, by the arrow keys and Enter", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    expect(who(card).value).toBe("Lise Testesen (Mor)");
    expect(all(card, "dialog .kg-who-hint")).toHaveLength(0);
    who(card).dispatchEvent(new Event("focus"));
    await settled(card);
    expect(who(card).getAttribute("aria-expanded")).toBe("true");
    expect(options(card)).toEqual(["Lise Testesen", "Peter Testesen", "Mormor Grethe"]);
    expect(texts(card, "dialog .kg-status")).toEqual(["3 forslag."]);
    await search(card, "pe");
    expect(options(card)).toEqual(["Peter Testesen", "Tilføj ”pe” som henteansvarlig"]);
    await key(card, "ArrowDown");
    expect(who(card).getAttribute("aria-activedescendant")).toBe("kg-who-0");
    await key(card, "ArrowUp");
    await key(card, "ArrowUp");
    expect(who(card).getAttribute("aria-activedescendant")).toBe("kg-who-0");
    await key(card, "Enter");
    expect(who(card).value).toBe("Peter Testesen (Far)");
    expect(all(card, "dialog .kg-who-hint")).toHaveLength(0);
    await key(card, "Escape");
    await key(card, "ArrowDown");
    expect(who(card).getAttribute("aria-expanded")).toBe("true");
    await key(card, "Escape");
    expect(who(card).getAttribute("aria-expanded")).toBe("false");
    await key(card, "Tab");
    who(card).dispatchEvent(new Event("focus"));
    await settled(card);
    who(card).dispatchEvent(new Event("blur"));
    await settled(card);
    expect(who(card).getAttribute("aria-expanded")).toBe("false");
    await save(card);
    expect(sent(hass, "plan/save")[0]).toMatchObject({ exit_with: "Peter Testesen (Far)" });
  });

  it("takes a saved name typed out in full, on Enter or as the focus leaves, and only that", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    await search(card, "Mormor Grethe");
    await key(card, "Enter");
    expect(who(card).value).toBe("Mormor Grethe");
    expect(who(card).getAttribute("aria-expanded")).toBe("false");
    await search(card, "peter testesen");
    who(card).dispatchEvent(new Event("blur"));
    await settled(card);
    expect(who(card).value).toBe("Peter Testesen (Far)");
    expect(all(card, "dialog .kg-who-hint")).toHaveLength(0);
    await search(card, "Peter");
    who(card).dispatchEvent(new Event("blur"));
    await settled(card);
    expect(who(card).value).toBe("Peter");
    who(card).dispatchEvent(new Event("focus"));
    await settled(card);
    await key(card, "Escape");
    expect(who(card).value).toBe("Peter Testesen (Far)");
    await save(card);
    expect(sent(hass, "plan/save")[0]).toMatchObject({ exit_with: "Peter Testesen (Far)" });
    expect(sent(hass, "pickup/create")).toEqual([]);
  });

  it("keeps a new name typed but not added, saying so, and saves nothing until it is added or let go", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    await search(card, "Onkel Bo");
    who(card).dispatchEvent(new Event("blur"));
    await settled(card);
    expect(who(card).value).toBe("Onkel Bo");
    expect(who(card).getAttribute("aria-expanded")).toBe("false");
    expect(texts(card, "#kg-who-help")).toEqual([
      "”Onkel Bo” er ikke valgt endnu: vælg Tilføj ”Onkel Bo” på listen, eller ryd feltet.",
    ]);
    expect(texts(card, "#kg-save-note")).toEqual(["Vælg eller ryd navnet i Hvem henter."]);
    await save(card);
    expect(sent(hass, "plan/save")).toEqual([]);
    who(card).dispatchEvent(new Event("focus"));
    await settled(card);
    expect(who(card).value).toBe("Onkel Bo");
    expect(options(card)).toEqual(["Tilføj ”Onkel Bo” som henteansvarlig"]);
    await key(card, "Escape");
    expect(who(card).value).toBe("Lise Testesen (Mor)");
    expect(texts(card, "#kg-save-note")).not.toContain("Vælg eller ryd navnet i Hvem henter.");
  });

  it("keeps the name the arrow keys are on in view", async () => {
    const scrolled = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => undefined);
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    who(card).dispatchEvent(new Event("focus"));
    await settled(card);
    await key(card, "ArrowDown");
    await key(card, "ArrowDown");
    expect(scrolled.mock.contexts.at(-1)).toBe(root(card).querySelector("#kg-who-1"));
    expect(scrolled.mock.calls.at(-1)).toEqual([{ block: "nearest" }]);
  });

  it("is expanded only while it lists a name", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => ({
          ...plansOf(message),
          pickup: { parents: [], others: [] },
        }),
      }),
    });
    await tap(card, row(1001, TODAY));
    who(card).dispatchEvent(new Event("focus"));
    await settled(card);
    expect(all(card, "dialog .kg-option")).toHaveLength(0);
    expect(who(card).getAttribute("aria-expanded")).toBe("false");
  });

  it("searches the contact lists from two letters, and adds a name not saved before saving", async () => {
    const { card, hass } = await presence({
      children: READING_CONTACTS,
      commands: commands({
        "aula_connect/contact_group/subscribe": () => CONTACT_GROUPS,
        "aula_connect/contact_group/get": () => CONTACTS,
      }),
    });
    await tap(card, row(1001, TODAY));
    expect(texts(card, "#kg-who-help")[0]).toContain("kontaktlister");
    await search(card, "s");
    expect(sent(hass, "contact_group/get")).toEqual([]);
    await search(card, "sam");
    expect(options(card)).toEqual(["Sam Sample", "Sam Sample", "Tilføj ”sam” som henteansvarlig"]);
    expect(texts(card, "dialog .kg-option-hint")[0]).toBe("Far til Bo Sample");
    await search(card, "alma");
    expect(texts(card, "dialog .kg-option-hint")[0]).toBe("Alma Hansen");
    await tap(card, "dialog .kg-option", "Kim Hansen");
    expect(who(card).value).toBe("Alma Hansens familie");
    expect(texts(card, "#kg-who-help")).toEqual([
      "Skriv for at søge i klassernes kontaktlister. Ny henteansvarlig: tilføjes i Aula for Ida, når du gemmer.",
    ]);
    await save(card);
    expect(sent(hass, "pickup/create")).toEqual([
      {
        type: "aula_connect/pickup/create",
        entry_id: "entry-a",
        child_ids: [1001],
        name: "Alma Hansens familie",
      },
    ]);
    expect(sent(hass, "plan/save")[0]).toMatchObject({ exit_with: "Alma Hansens familie" });
    expect(snack(card)).toBe("Gemt for Ida i dag.");
  });

  it("says when the contact lists are read, could not be, and reads them again on a tap", async () => {
    let fail = true;
    const { card, hass } = await presence({
      children: READING_CONTACTS,
      commands: commands({
        "aula_connect/contact_group/subscribe": () => CONTACT_GROUPS,
        "aula_connect/contact_group/get": () => {
          if (fail) throw wsError("home_assistant_error", "Down");
          return CONTACTS;
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await search(card, "ulla");
    expect(texts(card, "dialog .kg-status")[0]).toContain("Kontaktlisterne kunne ikke hentes.");
    fail = false;
    await tap(card, "dialog .kg-option", "Prøv igen at hente kontaktlisterne");
    await settled(card);
    expect(sent(hass, "contact_group/get").length).toBeGreaterThan(2);
    expect(texts(card, "dialog .kg-status")[0]).toContain("Ingen henteansvarlige hedder ”ulla”.");
    await key(card, "Enter");
    expect(who(card).value).toBe("ulla");
  });

  it("keeps the saving for the name, and reads it back by its listed change where Aula did not answer", async () => {
    let addCode: string | undefined = "home_assistant_error";
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/pickup/create": () => {
          if (addCode !== undefined)
            throw Object.assign(wsError(addCode, "No"), {
              translation_placeholders: { unsettled_id: "u-own" },
            });
          return { after_error: false };
        },
        "aula_connect/unsettled/check": () => ({ result: "done" }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await search(card, "Faster Ruth");
    await key(card, "Enter");
    expect(texts(card, "dialog .kg-foot .field-help")).toEqual([
      "Tilføjes i Aula for Ida, når du gemmer.",
    ]);
    await save(card);
    expect(texts(card, "dialog .kg-result")[0]).toContain("Faster Ruth");
    expect(sent(hass, "plan/save")).toEqual([]);
    addCode = "outcome_unknown";
    await save(card);
    expect(texts(card, "dialog .kg-result .alert")).toContain(
      "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida. Ingen tider er sendt.",
    );
    addCode = undefined;
    await tap(card, "dialog .kg-result .check-again button", "Tjek igen");
    await settled(card);
    expect(sent(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    await save(card);
    expect(sent(hass, "pickup/create")).toHaveLength(2);
    expect(sent(hass, "plan/save")[0]).toMatchObject({ exit_with: "Faster Ruth" });
  });

  for (const code of ["not_allowed", "invalid_format"])
    it(`says the name's add refused as ${code} as refused, not as Aula out of reach`, async () => {
      const { card, hass } = await presence({
        commands: commands({
          "aula_connect/pickup/create": () => {
            throw wsError(code, "Refused");
          },
        }),
      });
      await tap(card, row(1001, TODAY));
      await search(card, "Faster Ruth");
      await key(card, "Enter");
      await save(card);
      expect(texts(card, "dialog .kg-result .alert")).toEqual([
        "Aula afviste Faster Ruth for Ida, så ingen tider er sendt. Ret navnet, eller prøv i Aula.",
      ]);
      expect(sent(hass, "plan/save")).toEqual([]);
    });
});

describe("a name's add or a series' delete refused with a key Aula Connect words", () => {
  for (const [code, refusal, said] of [
    [
      "home_assistant_error",
      "login_expired",
      "Faster Ruth kunne ikke tilføjes for Ida, så ingen tider er sendt. Login til Aula er udløbet. Log ind igen med MitID i Aula Connect.",
    ],
    [
      "service_validation_error",
      "no_custody",
      "Faster Ruth kunne ikke tilføjes for Ida, så ingen tider er sendt. Kun en forælder med forældremyndighed over barnet kan ændre dette i Aula.",
    ],
    [
      "not_found",
      "entry_not_loaded",
      "Faster Ruth kunne ikke tilføjes for Ida, så ingen tider er sendt. Aula Connects login er ikke indlæst lige nu. Prøv igen, når Aula Connect er startet.",
    ],
  ] as const)
    it(`says the name's add refused as ${refusal} in the key's words`, async () => {
      const { card, hass } = await presence({
        commands: commands({
          "aula_connect/pickup/create": () => {
            throw wsError(code, "Refused", refusal);
          },
        }),
      });
      await tap(card, row(1001, TODAY));
      await search(card, "Faster Ruth");
      await key(card, "Enter");
      await save(card);
      expect(texts(card, "dialog .kg-result .alert")).toEqual([said]);
      expect(sent(hass, "plan/save")).toEqual([]);
    });

  for (const [code, refusal, said] of [
    [
      "home_assistant_error",
      "login_expired",
      "Gentagelsen blev ikke slettet. Login til Aula er udløbet. Log ind igen med MitID i Aula Connect.",
    ],
    [
      "not_found",
      "child_not_found",
      "Gentagelsen blev ikke slettet. Aula Connect har ikke længere dette barn gennem dette login. Genindlæs siden.",
    ],
  ] as const)
    it(`says a delete refused as ${refusal} in the key's words`, async () => {
      const { card } = await presence({
        commands: commands({
          "aula_connect/plan/repeat/delete": () => {
            throw wsError(code, "Refused", refusal);
          },
        }),
      });
      await tap(card, row(1001, TODAY));
      await tap(card, "dialog .kg-scope-toggle");
      await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
      await tap(card, "dialog .kg-delete-open");
      await tap(card, "dialog .kg-delete");
      await settled(card);
      expect(texts(card, "dialog .alert")).toEqual([said]);
    });
});

describe("who collects, for no one saved", () => {
  it("asks for a name, and adds one for the children that have it not", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) =>
          message.child_id === 1002
            ? { ...plansOf(message), pickup: { parents: [], others: [] } }
            : plansOf(message),
      }),
    });
    await tap(card, row(1002, TODAY));
    await choose(card, "Hentes af");
    who(card).dispatchEvent(new Event("focus"));
    await settled(card);
    await key(card, "ArrowDown");
    expect(who(card).getAttribute("aria-activedescendant")).toBeNull();
    await key(card, "Enter");
    const list = find(card, "#kg-who-list", undefined, HTMLElement);
    const press = new Event("mousedown", { cancelable: true });
    list.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    await write(card, "#kg-entry", "08:00");
    await save(card);
    expect(who(card).getAttribute("aria-invalid")).toBe("true");
    expect(texts(card, "#kg-who-error")).toHaveLength(1);
    await tap(card, "dialog .face-choice", "Ida");
    await search(card, "Mormor");
    await tap(card, "dialog .kg-option", "Mormor Grethe");
    expect(texts(card, "#kg-who-help")).toEqual(["Tilføjes for Oskar, når du gemmer."]);
    await save(card);
    expect(sent(hass, "pickup/create")).toMatchObject([
      { child_ids: [1002], name: "Mormor Grethe" },
    ]);
  });
});

describe("going home with another child", () => {
  it("is chosen from the child's own list in Aula", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    await choose(card, "Gå hjem med");
    expect(texts(card, "dialog label[for=kg-with-1001]")).toEqual(["Ida går hjem med"]);
    expect(texts(card, "#kg-with-1001-help")).toEqual(["Fra Idas liste i Aula"]);
    expect(texts(card, "#kg-with-1001 option")).toEqual([
      "Vælg",
      "Alma Jensen (3.B)",
      "Viggo Holm",
    ]);
    const select = find(card, "#kg-with-1001", undefined, HTMLSelectElement);
    select.value = "Viggo Holm";
    select.dispatchEvent(new Event("change"));
    await settled(card);
    await save(card);
    expect(sent(hass, "plan/save")[0]).toMatchObject({
      exit_type: "go_home_with",
      exit_with: "Viggo Holm",
    });
  });

  it("says where the list is empty or could not be read, and reads it again on a tap", async () => {
    let answer: () => unknown = () => {
      throw wsError("home_assistant_error", "Down");
    };
    const { card } = await presence({
      commands: commands({ "aula_connect/go_home_with/list": () => answer() }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Gå hjem med");
    expect(texts(card, "#kg-with-1001-help")).toEqual(["Børnene kunne ikke hentes."]);
    answer = () => ({ children: [] });
    await tap(card, "dialog .kg-field button", "Prøv igen");
    await settled(card);
    expect(texts(card, "#kg-with-1001-help")[0]).toContain("Ida");
    expect(windowText(card)).toContain("Ida");
    expect(find(card, "#kg-with-1001", undefined, HTMLSelectElement).disabled).toBe(true);
    await save(card);
    expect(texts(card, "dialog .kg-summary")[0]).toContain("Ida");
  });

  it("waits for the list", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/go_home_with/list": () => new Promise(() => undefined) }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Gå hjem med");
    expect(texts(card, "#kg-with-1001-help")).toEqual(["Henter Idas liste fra Aula…"]);
  });
});

describe("more about the day", () => {
  it("says of the times, not of the children, what is saved and what repeats", async () => {
    const { card } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    expect(rowValue(card, "repeat")).toEqual(["Kun denne dag"]);
    await openStep(card, "repeat");
    expect(texts(card, "dialog .field-help")).toContain(
      "Gælder kun Oskar. Idas tider gemmes kun for torsdag 29. okt.",
    );
    await tap(card, "dialog .kg-repeat .kg-radio", "Hver uge");
    expect(texts(card, "dialog .field-help")).toContain("Idas tider er uændrede og sendes ikke.");
  });

  it("changes the remarks and the activity, and says what they are", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    expect(rowValue(card, "spare")).toEqual(["Ingen"]);
    expect(all(card, 'dialog .kg-step-row[data-step="repeat"]')).toHaveLength(0);
    expect(all(card, "#kg-comment")).toHaveLength(0);
    expect(rowValue(card, "comment")).toEqual(["Tager cyklen med"]);
    await openStep(card, "comment");
    expect(texts(card, "#kg-step-title")).toEqual(["Bemærkninger"]);
    expect(texts(card, "#kg-comment-help")).toEqual(["16 af 250 tegn"]);
    await tap(card, "dialog .kg-remove");
    expect(texts(card, "#kg-comment-help")).toEqual(["Fjernes for Ida. 0 af 250 tegn"]);
    await write(card, "#kg-comment", "x".repeat(251));
    await save(card);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(texts(card, "#kg-comment-error")).toHaveLength(1);
    expect(find(card, "#kg-comment", undefined, HTMLElement).getAttribute("aria-invalid")).toBe(
      "true",
    );
    await write(card, "#kg-comment", "Hentes tidligt");
    expect(find(card, "#kg-comment", undefined, HTMLElement).getAttribute("aria-invalid")).toBe(
      "false",
    );
    await tap(card, "dialog .kg-step-done");
    expect(rowValue(card, "comment")).toEqual(["Hentes tidligt"]);
    await openStep(card, "spare");
    expect(texts(card, "#kg-step-title")).toEqual(["Fritidsaktivitet"]);
    const spare = find(card, "dialog .kg-spare input", undefined, HTMLInputElement);
    spare.checked = true;
    spare.dispatchEvent(new Event("change"));
    await settled(card);
    await write(card, "#kg-spareStart", "13:00");
    await write(card, "#kg-spareEnd", "14:30");
    await write(card, "#kg-spareComment", "Svømning");
    await tap(card, "dialog .kg-step-done");
    expect(rowValue(card, "spare")).toEqual(["13.00–14.30"]);
    await save(card);
    expect(sent(hass, "plan/save")[0]).toMatchObject({
      comment: "Hentes tidligt",
      spare_time: { start: "13:00", end: "14:30", comment: "Svømning" },
    });
  });

  it("offers the activity only where a child's institution has it", async () => {
    const { card } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await openStep(card, "spare");
    expect(texts(card, "dialog .kg-spare .kg-tag")).toEqual(["kun Ida"]);
    expect(texts(card, "dialog .kg-spare .field-help")[0]).toContain("Oskar");
  });

  it("repeats a day from it, to an end written, picked or none", async () => {
    const showPicker = withPicker();
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/overlap/get": (message) =>
          message.repeat_end === null
            ? { overlap: { start: "2026-11-05", end: null } }
            : { overlap: null },
      }),
    });
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await openStep(card, "repeat");
    expect(texts(card, "dialog .kg-repeat .field-help")[0]).toContain("Ida");
    await choose(card, "Hver uge");
    expect(texts(card, "dialog .kg-repeat .field-help")[1]).toContain("44");
    await write(card, "#kg-repeatTo", "nu");
    expect(texts(card, "#kg-repeatTo-error")).toHaveLength(1);
    await write(card, "#kg-repeatTo", "18.12.2026");
    expect(texts(card, "#kg-repeatTo-help")[0]).toContain("18. dec. 2026");
    expect(texts(card, "#kg-repeatTo-help")[0]).toContain("vælg i kalenderen");
    expect(find(card, "#kg-repeatTo", undefined, HTMLElement).getAttribute("aria-invalid")).toBe(
      "false",
    );
    await write(card, "#kg-repeatTo", "18.13");
    expect(find(card, "#kg-repeatTo", undefined, HTMLElement).getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(texts(card, "#kg-repeatTo-help")).toEqual([
      "Skriv fx 18.12 eller 18.12.2026, eller vælg i kalenderen. Højst et år frem.",
    ]);
    await write(card, "#kg-repeatTo", "18.12.2026");
    const pick = find(card, "dialog .kg-pick");
    expect(pick.getAttribute("aria-label")).toBe("Vælg slutdatoen i kalenderen");
    const picker = find(card, "dialog .kg-picker", undefined, HTMLInputElement);
    expect(picker.tabIndex).toBe(-1);
    await tap(card, "dialog .kg-pick");
    expect(showPicker.mock.contexts).toEqual([picker]);
    picker.value = "2026-12-11";
    picker.dispatchEvent(new Event("change"));
    await settled(card);
    expect(find(card, "#kg-repeatTo", undefined, HTMLInputElement).value).toBe("11.12.2026");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem for Ida hver fredag fra 30. okt."]);
    await tap(card, "dialog .kg-repeat .text-button", "Ingen slutdato");
    await settled(card);
    expect(texts(card, "dialog .kg-warning")[0]).toContain("Ida");
    expect(texts(card, "dialog .kg-save")[0]).toContain("5. nov.");
    await choose(card, "Hver anden uge");
    await settled(card);
    await choose(card, "Aldrig");
    await back(card);
    await write(card, "#kg-entry", "08:30");
    await save(card);
    expect(sent(hass, "plan/overlap/get").length).toBeGreaterThan(0);
    expect(sent(hass, "plan/save")[0]).toMatchObject({ entry: "08:30", repeat: "never" });
  });

  it("forgets an end day that cannot be read with its field gone, and saves without it", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await openStep(card, "repeat");
    await choose(card, "Hver uge");
    await write(card, "#kg-repeatTo", "nu");
    expect(texts(card, "#kg-repeatTo-error")).toEqual(["Skriv datoen som 18.12 eller 18.12.2026."]);
    await choose(card, "Aldrig");
    expect(all(card, "#kg-repeatTo")).toHaveLength(0);
    await choose(card, "Hver uge");
    expect(find(card, "#kg-repeatTo", undefined, HTMLInputElement).value).not.toBe("nu");
    await choose(card, "Aldrig");
    await back(card);
    await write(card, "#kg-entry", "08:30");
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });

  it("names an end day that cannot be read, alone, and Save shows where it is", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await openStep(card, "repeat");
    await choose(card, "Hver uge");
    const end = find(card, "#kg-repeatTo", undefined, HTMLInputElement);
    end.value = "18.13";
    end.dispatchEvent(new Event("input"));
    await settled(card);
    const button = find(card, "dialog .kg-save", undefined, HTMLElement);
    expect(button.getAttribute("aria-disabled")).toBe("false");
    button.focus();
    await tap(card, "dialog .kg-save");
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement).toBe(end);
    expect(texts(card, "#kg-repeatTo-error")).toEqual(["Skriv datoen som 18.12 eller 18.12.2026."]);
    expect(sent(hass, "plan/save")).toEqual([]);
  });

  it("asks the end date written alone where the browser has no date picker", async () => {
    const { card } = await presence();
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await openStep(card, "repeat");
    await choose(card, "Hver uge");
    expect(all(card, "dialog .kg-pick, dialog .kg-picker")).toHaveLength(0);
    expect(texts(card, "#kg-repeatTo-help")[0]).toContain(
      "Skriv fx 18.12 eller 18.12.2026. Højst et år frem.",
    );
  });

  it("waits for the overlap, and asks again where it could not be read", async () => {
    let answer: () => unknown = () => new Promise(() => undefined);
    const { card } = await presence({
      commands: commands({ "aula_connect/plan/overlap/get": () => answer() }),
    });
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await openStep(card, "repeat");
    await choose(card, "Hver uge");
    expect(texts(card, "#kg-save-note")).toEqual(["Venter på svaret om overlap."]);
    answer = () => {
      throw wsError("home_assistant_error", "Down");
    };
    await choose(card, "Hver anden uge");
    await settled(card);
    expect(texts(card, "dialog .kg-foot .kg-error")[0]).toContain("Ida");
    answer = () => ({ overlap: null });
    await tap(card, "dialog .kg-foot .text-button", "Prøv igen");
    await settled(card);
    expect(all(card, "dialog .kg-foot .kg-error")).toHaveLength(0);
  });
});

describe("a repeat", () => {
  it("is changed for the day alone, or the series from it", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    const toggle = (): HTMLElement => find(card, "dialog .kg-scope-toggle", undefined, HTMLElement);
    expect(texts(card, "dialog .kg-scope-toggle")).toEqual(["I dag"]);
    expect(toggle().getAttribute("aria-label")).toBe("I dag: ret hele serien i stedet");
    expect(texts(card, "#kg-meta")).toEqual(["I dag, torsdag 29. oktober"]);
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem i dag"]);
    await tap(card, "dialog .kg-scope-toggle");
    expect(texts(card, "dialog .kg-scope-toggle")).toEqual(["Serien"]);
    expect(toggle().getAttribute("aria-label")).toBe("Serien: ret kun i dag i stedet");
    expect(texts(card, "#kg-meta")).toEqual(["Fra torsdag 29. okt., hver torsdag til 17. dec."]);
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem Idas serie fra torsdag 29. okt."]);
    await tap(card, "dialog .kg-scope-toggle");
    expect(texts(card, "dialog .kg-scope-toggle")).toEqual(["I dag"]);
    expect(all(card, "dialog .kg-scope")).toHaveLength(0);
    await tap(card, "dialog .kg-scope-toggle");
    await write(card, "#kg-exit", "16:00");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem Idas serie fra torsdag 29. okt."]);
    await save(card);
    expect(sent(hass, "plan/save")[0]).toMatchObject({ exit: "16:00", repeat: "weekly" });
  });

  it("names on Save what the children's repeats save, for every child alike or each their own", async () => {
    const { card, hass } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem i dag"]);
    await tap(card, "dialog .kg-scope-toggle");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem fra i dag"]);
    await write(card, "#kg-entry", "07:45");
    await choose(card, "Send hjem");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem for Ida og Oskar fra i dag"]);
    await openStep(card, "repeat");
    await choose(card, "Hver uge");
    await back(card);
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem for Ida og Oskar hver torsdag fra i dag"]);
    await save(card);
    expect(sent(hass, "plan/save").map((message) => message.repeat)).toEqual(["weekly", "weekly"]);
  });

  it("says each child keeps its own end where the children's ends differ and none is written", async () => {
    const { card } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await choose(card, "Hver uge");
    expect(texts(card, "#kg-repeatTo-help")[0]).toBe(
      "Før: Ida – 17. dec. · Oskar – ingen. Tomt felt: hver beholder sin. " +
        "Skriv fx 18.12 eller 18.12.2026. Højst et år frem.",
    );
  });

  it("offers deleting the series as a destructive action, apart from the repeat's choices", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    const open = find(card, "dialog .kg-delete-open", undefined, HTMLElement);
    expect(open.classList.contains("danger")).toBe(true);
    expect(open.querySelector("ha-icon")?.getAttribute("icon")).toBe("mdi:delete-outline");
    expect(open.closest(".kg-repeat")).toBeNull();
  });

  it("is deleted from the day in a step of its own, read back by its listed change where Aula did not answer, its Annullér saying Tilbage meanwhile", async () => {
    const results = ["not_done", "done"];
    let code: string | undefined = "home_assistant_error";
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/repeat/delete": () => {
          if (code === "unknown") throw unknownListed();
          if (code !== undefined) throw wsError(code, "No");
          return { after_error: false };
        },
        "aula_connect/unsettled/check": () => ({ result: results.shift() }),
      }),
    });
    const back = (): string[] =>
      texts(card, "dialog .window-actions:not(.check-again) .text-button");
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    expect(texts(card, "dialog .detail-title")).toEqual(["Slet gentagelse"]);
    await tap(card, "dialog .detail-back");
    expect(texts(card, "dialog .detail-title")).toEqual(["Ret tider"]);
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([
      "Gentagelsen blev ikke slettet: Aula kunne ikke nås, så intet blev sendt.",
    ]);
    expect(back()).toEqual(["Annullér"]);
    code = "unknown";
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(find(card, "dialog .kg-delete").disabled).toBe(true);
    expect(back()).toEqual(["Tilbage"]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual(["Gentagelsen blev ikke slettet."]);
    expect(back()).toEqual(["Annullér"]);
    // Aula Connect lists a change settled only for a minute.
    hass.connection.unsettled.length = 0;
    hass.connection.listUnsettled();
    await settled(card);
    await tap(card, "dialog .window-actions .text-button", "Annullér");
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(windowText(card)).toContain("Idas gentagelse er slettet");
    expect(sent(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
  });

  for (const [code, key, said] of [
    [
      "unsettled",
      undefined,
      "Den samme ændring er sendt før, og det kan endnu ikke ses, om den gik igennem.",
    ],
    [
      "not_sent",
      "not_written",
      "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen.",
    ],
  ] as const)
    it(`says a delete Aula Connect refused as ${key ?? code} as every window does`, async () => {
      const { card } = await presence({
        commands: commands({
          "aula_connect/plan/repeat/delete": () => {
            const error = wsError(code, "Refused") as Error & { translation_key?: string };
            if (key) error.translation_key = key;
            throw error;
          },
        }),
      });
      await tap(card, row(1001, TODAY));
      await tap(card, "dialog .kg-scope-toggle");
      await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
      await tap(card, "dialog .kg-delete-open");
      await tap(card, "dialog .kg-delete");
      await settled(card);
      expect(texts(card, "dialog .alert")).toEqual([said]);
    });

  for (const code of ["not_allowed", "invalid_format"])
    it(`says a delete refused as ${code} as refused, not as Aula out of reach`, async () => {
      const { card } = await presence({
        commands: commands({
          "aula_connect/plan/repeat/delete": () => {
            throw wsError(code, "Refused");
          },
        }),
      });
      await tap(card, row(1001, TODAY));
      await tap(card, "dialog .kg-scope-toggle");
      await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
      await tap(card, "dialog .kg-delete-open");
      await tap(card, "dialog .kg-delete");
      await settled(card);
      expect(texts(card, "dialog .alert")).toEqual([
        "Gentagelsen blev ikke slettet: Aula afviste det. Prøv i Aula.",
      ]);
    });

  it("is deleted at once where Aula takes it", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(sent(hass, "plan/repeat/delete")).toEqual([
      {
        type: "aula_connect/plan/repeat/delete",
        entry_id: "entry-a",
        child_id: 1001,
        plan_id: 11,
        date: TODAY,
      },
    ]);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(texts(card, "dialog .kg-receipt-list li")).toEqual([
      "I Ida Idas gentagelse er slettet fra torsdag 29. okt.",
    ]);
    expect(snack(card)).toBe("Idas gentagelse er slettet fra torsdag 29. okt.");
  });
});

// An answer that cannot tell whether the change went, naming the change Aula Connect lists.
function unknownListed(): Error {
  return Object.assign(wsError("outcome_unknown", "No answer"), {
    translation_placeholders: { unsettled_id: "u-own" },
  });
}

// Focuses a button and taps it, as a keyboard does, and lets the focus go where it is sent.
async function press(card: Card, selector: string): Promise<void> {
  const button = find(card, selector, undefined, HTMLElement);
  button.focus();
  button.click();
  await settled(card);
  await vi.advanceTimersByTimeAsync(0);
}

describe("the sheet's children", () => {
  it("offers a child the bar hides without choosing it, and asks for one", async () => {
    toggleChild(1002, [1001, 1002]);
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-for .field-help")[0]).toContain("Oskar");
    await tap(card, "dialog .face-choice", "Ida");
    expect(texts(card, "#kg-save-note")).toEqual(["Vælg mindst ét barn."]);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(texts(card, 'dialog .face-choice[aria-pressed="true"]')).toEqual(["OOskar"]);
  });

  it("says the save waits for Tjek igen, not to choose a child, while the only child is held", async () => {
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw unknownListed();
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    await save(card);
    await settled(card);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    expect(texts(card, "#kg-save-note")).toEqual(["Tjek det, før der sendes mere herfra."]);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).toBe("true");
  });

  it("asks before closing what was not tried, keeping the others' days", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": (message) => {
          if (message.child_id === 1001) throw wsError("home_assistant_error", "Down");
          return { after_error: false };
        },
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "08:00");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    expect(texts(card, "dialog .kg-result p")[0]).toContain("Gemt for Oskar.");
    await write(card, "#kg-entry", "09:00");
    await tap(card, "dialog .detail-close");
    expect(texts(card, "dialog .kg-confirm .detail-title")).toEqual([
      "Kassér ændringer for Oskar?",
    ]);
    expect(texts(card, "#kg-confirm-text")[0]).toContain("Ida");
    await tap(card, "dialog .kg-discard");
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(snack(card)).toBe("Ikke gemt for Ida i dag");
  });

  it("gives the focus back where it was once the question is answered and the sheet stays", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("home_assistant_error", "Down");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    await save(card);
    await tap(card, "dialog .face-choice", "Oskar");
    await write(card, "#kg-entry", "09:00");
    const close = find(card, "dialog .detail-close", undefined, HTMLElement);
    close.focus();
    close.click();
    await settled(card);
    expect(all(card, "dialog .kg-confirm")).toHaveLength(1);
    await press(card, "dialog .kg-keep");
    expect(root(card).activeElement).toBe(close);
    const discard = find(card, "dialog .kg-discard-open", undefined, HTMLElement);
    discard.focus();
    discard.click();
    await settled(card);
    await press(card, "dialog .kg-discard");
    expect(all(card, "dialog[open]")).toHaveLength(1);
    expect(root(card).activeElement?.id).toBe("kg-title");
  });

  it("gives the focus back to the field written in after Escape asked whether to discard", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    const field = find(card, "#kg-exit", undefined, HTMLInputElement);
    field.focus();
    // Escape closes the dialog first, which moves the focus out of it.
    field.blur();
    find(card, "dialog.kg-sheet", undefined, HTMLElement).dispatchEvent(new Event("close"));
    await settled(card);
    expect(all(card, "dialog .kg-confirm")).toHaveLength(1);
    await press(card, "dialog .kg-keep");
    expect(root(card).activeElement).toBe(field);
  });

  it("saves one child after the other, saying how far it is", async () => {
    const third: Child = {
      ...present(CHILDREN[1]),
      child_id: 1003,
      first_name: "Ane",
      name: "Ane Testesen",
    };
    let release: () => void = () => undefined;
    const { card } = await presence({
      children: [...CHILDREN, third],
      commands: commands({
        "aula_connect/plan/save": (message) =>
          message.child_id === 1002
            ? new Promise((resolve) => {
                release = () => {
                  resolve({ after_error: false });
                };
              })
            : { after_error: false },
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "08:00");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem for 3 børn i dag"]);
    await save(card);
    expect(windowText(card)).toContain("Gemmer for Oskar (2 af 3)");
    release();
    await settled(card);
    await settled(card);
    expect(snack(card)).toBe("Gemt for Ida, Oskar og Ane i dag.");
  });
});

describe("the sheet as it saves", () => {
  it("keeps one view while it saves the children, saying each as it is saved, then what was saved", async () => {
    let release: () => void = () => undefined;
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": (message) =>
          message.child_id === 1002
            ? new Promise((resolve) => {
                release = () => {
                  resolve({ after_error: false });
                };
              })
            : { after_error: false },
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    // Ida's Thursday is in a series: the series is changed from it, as Oskar's day is repeated.
    await tap(card, "dialog .kg-scope-toggle");
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "08:00");
    await openStep(card, "repeat");
    await choose(card, "Hver uge");
    await back(card);
    await save(card);
    expect(all(card, "dialog #kg-entry")).toHaveLength(0);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemmer i Aula"]);
    expect(texts(card, "dialog .kg-receipt-state")).toEqual(["Gemt", "Gemmer"]);
    expect(windowText(card)).toContain("Gemmer for Oskar (2 af 2)");
    release();
    await settled(card);
    await settled(card);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(texts(card, "dialog .kg-receipt-state")).toEqual([]);
    expect(texts(card, "dialog .kg-again")).toEqual(["Ret flere tider"]);
    expect(snack(card)).toBe("Gemt for Ida og Oskar hver torsdag fra i dag.");
  });

  it("is closed while it saves, the saves going on, and says children saved for different days by name", async () => {
    let release: () => void = () => undefined;
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () =>
          new Promise((resolve) => {
            release = () => {
              resolve({ after_error: false });
            };
          }),
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "08:00");
    await openStep(card, "repeat");
    await choose(card, "Hver uge");
    await back(card);
    await save(card);
    expect(snack(card)).toBe("Gemmer stadig for Ida (1 af 2)…");
    await tap(card, "dialog .kg-done");
    expect(root(card).querySelector("dialog")).toBeNull();
    release();
    await settled(card);
    release();
    await settled(card);
    await settled(card);
    expect(snack(card)).toBe("Gemt for Ida og Oskar.");
  });

  it("says a day saved alone by its day, and a series from another day by its date", async () => {
    const { card } = await presence();
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await write(card, "#kg-entry", "08:30");
    await save(card);
    expect(snack(card)).toBe("Gemt for Ida i morgen.");
    await tap(card, "dialog .kg-again");
    await write(card, "#kg-entry", "08:15");
    await openStep(card, "repeat");
    await choose(card, "Hver anden uge");
    await back(card);
    await save(card);
    expect(snack(card)).toBe("Gemt for Ida hver anden fredag fra 30. okt.");
  });
});

describe("the sheet and sickness", () => {
  it("reports a child sick in a window over the sheet, goes back to it by Tilbage, and undoes a report", async () => {
    const { card, hass } = await presence({
      today: (child) => {
        const day = todayOf(child);
        return child.child_id === 1002
          ? {
              ...day,
              sick: { route: "aula", sick_today: true, since: TODAY, wrote_yesterday: false },
            }
          : day;
      },
      commands: commands({ "aula_connect/sick/undo": () => ({ route: "aula" }) }),
    });
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-sick li")).toEqual(["OOskar · Meldt syg i dag Fortryd"]);
    await tap(card, "dialog .kg-sick-button");
    expect(all(card, "dialog dialog")).toHaveLength(1);
    expect(windowText(card)).toContain("Ret tider");
    await tap(card, "dialog dialog .detail-back");
    await settled(card);
    expect(all(card, "dialog dialog")).toHaveLength(0);
    await tap(card, "dialog .kg-sick .text-button");
    expect(all(card, "dialog dialog")).toHaveLength(1);
    await tap(card, "dialog dialog .filled-button");
    await settled(card);
    expect(sent(hass, "sick/undo")).toHaveLength(1);
  });

  it("gives the focus to the sick button when Fortryd is gone with the report taken back", async () => {
    const { card, hass } = await presence({
      today: (child) => {
        const day = todayOf(child);
        return child.child_id === 1002
          ? {
              ...day,
              sick: { route: "aula", sick_today: true, since: TODAY, wrote_yesterday: false },
            }
          : day;
      },
      commands: commands({ "aula_connect/sick/undo": () => ({ route: "aula" }) }),
    });
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-sick .text-button");
    await tap(card, "dialog dialog .filled-button");
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.textContent.trim()).toBe("Færdig");
    for (const item of hass.connection.active) {
      if (item.message.type !== "aula_connect/today/subscribe") continue;
      const child = CHILDREN.find((known) => known.child_id === item.message.child_id);
      if (child) item.callback(todayOf(child));
    }
    await settled(card);
    expect(all(card, "dialog [data-undo]")).toHaveLength(0);
    await tap(card, "dialog dialog .filled-button", "Færdig");
    await vi.advanceTimersByTimeAsync(0);
    expect(all(card, "dialog dialog")).toHaveLength(0);
    expect(root(card).activeElement?.classList.contains("kg-sick-button")).toBe(true);
  });
});

describe("the sheet without a connection", () => {
  it("says it waits, and sends nothing", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    hass.connection.emit("disconnected");
    await settled(card);
    expect(texts(card, "dialog .kg-banner")).toEqual([
      "Forbindelsen til Home Assistant er afbrudt. Det, du har skrevet, bliver.",
    ]);
    expect(texts(card, "#kg-sick-note")).toHaveLength(1);
    await tap(card, "dialog .kg-sick-button");
    expect(all(card, "dialog dialog")).toHaveLength(0);
    await choose(card, "Send hjem");
    await save(card);
    expect(sent(hass, "plan/save")).toEqual([]);
  });
});

describe("the sheet's head", () => {
  it("has its title first and its close button last, as every window has", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    const head = find(card, "dialog .kg-head", undefined, HTMLElement);
    const parts = [...head.children].map((part) => part.className);
    expect(parts.indexOf("detail-titles")).toBe(0);
    expect(parts.at(-1)).toBe("detail-close");
  });

  it("goes back from deleting a series by Tilbage, leading the head", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    const head = find(card, "dialog .kg-head", undefined, HTMLElement);
    expect(head.firstElementChild?.classList.contains("detail-back")).toBe(true);
    expect(all(card, "dialog .kg-head .detail-close")).toHaveLength(0);
  });
});
