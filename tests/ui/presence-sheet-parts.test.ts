import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";

import { find, root, settled, tap, texts } from "./family-helpers.ts";
import { infoAnswer, wsError } from "../fake-hass.ts";
import { CONTRACT } from "../contract.ts";
import { all, unmountAll } from "../fixtures/mount.ts";
import { plansOf, used } from "../fixtures/plans.ts";
import {
  choose,
  commands,
  pickName,
  presence,
  row,
  sent,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

/** Lets the focus leave an element for another, as a browser says it. */
async function leave(
  card: Parameters<typeof all>[0],
  from: string,
  to: Element | null,
): Promise<void> {
  find(card, from, undefined, HTMLElement).dispatchEvent(
    new FocusEvent("focusout", { bubbles: true, relatedTarget: to }),
  );
  await settled(card);
}

describe("the times sheet at a glance", () => {
  it("shows both times side by side, how the day ends, and a row for each rarer choice", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog label[for=kg-type]")).toEqual(["Sådan kommer Ida hjem"]);
    expect(find(card, "#kg-times-title", undefined, HTMLElement).className).toBe("sr");
    expect(texts(card, "#kg-times-title")).toEqual(["Tider"]);
    expect(texts(card, "dialog .kg-times .field-label")).toEqual(["Kommer kl.", "Hentes kl."]);
    expect(texts(card, "dialog .kg-times-help")).toEqual(["Åbent 06.30–17.00."]);
    // A name is added by typing it, saved with the times: there is no second way here.
    expect(texts(card, "dialog .kg-who .field-label")).toEqual(["Hvem henter"]);
    expect(all(card, "dialog .kg-add-name")).toHaveLength(0);
    expect(all(card, "dialog .kg-who-hint")).toHaveLength(0);
    expect(all(card, "#kg-comment")).toHaveLength(0);
    expect(texts(card, "dialog .kg-step-row .kg-step-label")).toEqual([
      "Fritidsaktivitet",
      "Bemærkninger",
    ]);
    expect(texts(card, "dialog .kg-step-row .kg-step-value")).toEqual([
      "Ingen",
      "Tager cyklen med",
    ]);
    expect(all(card, "dialog details")).toHaveLength(0);
    await tap(card, "dialog .kg-scope-toggle");
    expect(texts(card, "dialog .kg-step-row .kg-step-label")).toEqual([
      "Gentag",
      "Fritidsaktivitet",
      "Bemærkninger",
    ]);
    expect(texts(card, "dialog .kg-step-row .kg-step-value")[0]).toBe(
      "Hver uge, til torsdag 17. dec.",
    );
  });

  it("asks how the day ends before it offers the time it ends, where the family sets it", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, ".face-choice", "Oskar");
    expect(texts(card, "dialog .kg-times .field-label")).toEqual(["Kommer kl."]);
    expect(texts(card, "dialog .kg-times-help")).toEqual([
      "Åbent 06.30–17.00. Vælg, hvordan dagen slutter, for at sætte tiden for den.",
    ]);
    await choose(card, "Send hjem");
    expect(texts(card, "dialog .kg-times .field-label")).toEqual([
      "Kommer kl.",
      "Sendes hjem kl. kun Ida",
    ]);
    expect(texts(card, "dialog .kg-times-help")).toEqual(["Åbent 06.30–17.00."]);
  });

  it("says nothing of how the day ends where the institution sets its time", async () => {
    const { card } = await presence();
    await tap(card, row(1002, TODAY));
    expect(texts(card, "dialog .kg-times .field-label")).toEqual(["Kommer kl."]);
    expect(texts(card, "dialog .kg-times-help")).toEqual(["Åbent 06.30–17.00."]);
  });

  it("leaves out who collects where the child is not collected, and asks for its two times", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await choose(card, "Selvbestemmer");
    expect(all(card, "#kg-who")).toHaveLength(0);
    expect(all(card, "#kg-selfStart")).toHaveLength(1);
    expect(all(card, "#kg-selfEnd")).toHaveLength(1);
    expect(texts(card, "dialog .kg-changes li")).toEqual([
      "Hjem: Hentes af · 15.30 → Selvbestemmer · Ikke sat",
    ]);
  });
});

describe("a time chosen", () => {
  it("is shown and written as Home Assistant writes a time", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    const exit = find(card, "#kg-exit", undefined, HTMLInputElement);
    expect(exit.type).toBe("text");
    expect(exit.inputMode).toBe("decimal");
    expect(exit.value).toBe("15.30");
    await write(card, "#kg-exit", "1610");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("16.10");
  });

  it("is shown and written in 12 hours where Home Assistant's profile says so", async () => {
    const { card } = await presence({
      language: "en",
      setup: (hass) => {
        hass.locale.time_format = "12";
      },
    });
    await tap(card, row(1001, TODAY));
    const exit = find(card, "#kg-exit", undefined, HTMLInputElement);
    expect(exit.inputMode).toBe("text");
    expect(exit.value.replace(/\s/g, " ")).toBe("3:30 PM");
    await write(card, "#kg-exit", "4:10 pm");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value.replace(/\s/g, " ")).toBe(
      "4:10 PM",
    );
    expect(texts(card, "dialog .kg-changes li").map((text) => text.replace(/\s/g, " "))).toEqual([
      "Home: 3:30 PM → 4:10 PM",
    ]);
  });

  it("in 24 hours where Home Assistant's profile says so, whatever its language", async () => {
    const { card } = await presence({
      language: "en",
      setup: (hass) => {
        hass.locale.time_format = "24";
      },
    });
    await tap(card, row(1001, TODAY));
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("15:30");
  });

  it("keeps what is written while it is written, and says a time it cannot read", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    const exit = find(card, "#kg-exit", undefined, HTMLInputElement);
    exit.value = "16";
    exit.dispatchEvent(new Event("input"));
    await settled(card);
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("16");
    await write(card, "#kg-exit", "kl 4");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("kl 4");
    expect(texts(card, "#kg-exit-error")).toEqual(["Skriv tiden som 14.30."]);
    expect(find(card, "#kg-exit", undefined, HTMLElement).getAttribute("aria-invalid")).toBe(
      "true",
    );
    await write(card, "#kg-exit", "16");
    expect(all(card, "#kg-exit-error")).toHaveLength(0);
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("16.00");
  });

  it("after closing is set to the closing time, which is said", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "18:00");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("17.00");
    expect(find(card, "#kg-exit-notes", undefined, HTMLElement).textContent).toContain(
      "Lukker 17.00, så tiden er sat til 17.00.",
    );
    await write(card, "#kg-entry", "05:00");
    expect(find(card, "#kg-entry", undefined, HTMLInputElement).value).toBe("06.30");
    expect(find(card, "#kg-entry-notes", undefined, HTMLElement).textContent).toContain(
      "Åbner 06.30, så tiden er sat til 06.30.",
    );
  });

  it("is held to the bounds Aula Connect sends with the day, not to the hours it read", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          const days = plans.days as Record<string, unknown>[];
          return {
            ...plans,
            days: days.map((day) =>
              day.date === TODAY ? { ...day, bounds: { earliest: "07:15", latest: "16:15" } } : day,
            ),
          };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "16:45");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("16.15");
    await write(card, "#kg-entry", "07:00");
    expect(find(card, "#kg-entry", undefined, HTMLInputElement).value).toBe("07.15");
  });

  it("for children of two institutions is held to the hours both keep open", async () => {
    for (const [ida, oskar] of [
      [
        ["07:00", "16:30"],
        ["06:30", "17:00"],
      ],
      [
        ["06:30", "17:00"],
        ["07:00", "16:30"],
      ],
    ] as const) {
      const hours = { 1001: ida, 1002: oskar };
      const { card } = await presence({
        commands: commands({
          "aula_connect/plan/subscribe": (message) => {
            const [earliest, latest] = hours[message.child_id === 1001 ? 1001 : 1002];
            const plans = plansOf(message);
            const days = plans.days as Record<string, unknown>[];
            return {
              ...plans,
              days: days.map((day) =>
                day.bounds ? { ...day, bounds: { earliest, latest } } : day,
              ),
            };
          },
        }),
      });
      await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
      await write(card, "#kg-entry", "06:45");
      expect(find(card, "#kg-entry", undefined, HTMLInputElement).value).toBe("07.00");
      await write(card, "#kg-entry", "16:45");
      expect(find(card, "#kg-entry", undefined, HTMLInputElement).value).toBe("16.30");
      unmountAll();
    }
  });

  it("offers the other times used most only on a tap of its ✦, and sets one on a tap", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    const open = find(card, '.kg-suggest-open[data-suggest="exit"]', undefined, HTMLButtonElement);
    expect(open.getAttribute("aria-label")).toBe("Brugt oftest til Hentes kl.");
    expect(open.getAttribute("aria-expanded")).toBe("false");
    expect(all(card, "dialog .kg-suggest")).toHaveLength(0);
    await tap(card, '.kg-suggest-open[data-suggest="exit"]');
    await vi.advanceTimersByTimeAsync(0);
    const opened = find(card, '.kg-suggest-open[data-suggest="exit"]', undefined, HTMLElement);
    expect(opened.getAttribute("aria-expanded")).toBe("true");
    expect(texts(card, "#kg-suggest-exit .kg-suggest-item")).toEqual(["14.00", "16.00"]);
    expect(root(card).activeElement?.textContent.trim()).toBe("14.00");
    await tap(card, "#kg-suggest-exit .kg-suggest-item", "16.00");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("16.00");
    expect(all(card, "dialog .kg-suggest")).toHaveLength(0);
  });

  it("offers no ✦ where nothing else is used", async () => {
    const { card } = await presence();
    await tap(card, row(1002, TODAY));
    expect(all(card, "dialog .kg-suggest-open")).toHaveLength(0);
  });

  it("closes the times used most on a second tap, on Escape, or once the focus leaves the field", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    const button = '.kg-suggest-open[data-suggest="entry"]';
    await tap(card, button);
    expect(texts(card, "#kg-suggest-entry .kg-suggest-item")).toEqual(["07.45"]);
    await tap(card, button);
    expect(all(card, "#kg-suggest-entry")).toHaveLength(0);
    await tap(card, button);
    find(card, "#kg-suggest-entry", undefined, HTMLElement).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Tab", bubbles: true }),
    );
    await settled(card);
    expect(all(card, "#kg-suggest-entry")).toHaveLength(1);
    find(card, "#kg-suggest-entry", undefined, HTMLElement).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    expect(all(card, "#kg-suggest-entry")).toHaveLength(0);
    expect(all(card, "dialog[open]")).toHaveLength(1);
    expect(root(card).activeElement?.getAttribute("data-suggest")).toBe("entry");
    await tap(card, button);
    await leave(card, "#kg-entry", root(card).querySelector(button));
    expect(all(card, "#kg-suggest-entry")).toHaveLength(1);
    await leave(card, "#kg-entry", root(card).querySelector("#kg-exit"));
    expect(all(card, "#kg-suggest-entry")).toHaveLength(0);
    await leave(card, "#kg-entry", null);
    expect(all(card, "#kg-suggest-entry")).toHaveLength(0);
  });

  it("says in its foot what each part changes from and to, only what changed of it", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, '.kg-suggest-open[data-suggest="exit"]');
    await tap(card, "#kg-suggest-exit .kg-suggest-item", "16.00");
    expect(texts(card, "dialog .kg-changes li")).toEqual(["Hjem: 15.30 → 16.00"]);
    await choose(card, "Send hjem");
    expect(texts(card, "dialog .kg-changes li")[0]).toContain("Hjem: ");
  });

  it("says a part emptied as none", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, 'dialog .kg-step-row[data-step="comment"]');
    await write(card, "#kg-comment", "");
    expect(texts(card, "dialog .kg-changes li")).toEqual([
      "Bemærkninger: ”Tager cyklen med” → ingen",
    ]);
  });

  it("limits_come_from_info: shapes who collects by the bound Aula Connect tells", async () => {
    const { card } = await presence({
      info: () => ({ ...infoAnswer(), limits: { ...CONTRACT.limits, exit_with: 40 } }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Hentes af");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).maxLength).toBe(40);
  });

  it("says a time only some of the children have as theirs alone", async () => {
    const { card } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Hentes af");
    await write(card, "#kg-exit", "15:30");
    expect(texts(card, "dialog .kg-changes li")).toEqual([
      "Hjem: Hver sin → Hentes af · 15.30 (kun Ida)",
    ]);
  });

  it("says a part that had nothing by what it becomes alone", async () => {
    const { card } = await presence();
    await tap(card, row(1002, TODAY));
    await choose(card, "Hentes af");
    expect(texts(card, "dialog .kg-changes li")).toEqual(["Hjem: Hentes af"]);
  });
});

describe("who collects", () => {
  it("finds a parent by what they are to the child, and takes them rather than a new name", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    const who = find(card, "#kg-who", undefined, HTMLInputElement);
    who.dispatchEvent(new Event("focus"));
    who.value = "far";
    who.dispatchEvent(new Event("input"));
    await settled(card);
    expect(texts(card, "dialog .kg-option .kg-option-label")).toEqual(["Peter Testesen"]);
    who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await settled(card);
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe("Peter Testesen (Far)");
    expect(texts(card, "dialog .kg-changes li")).toEqual([
      "Henter: Lise Testesen (Mor) → Peter Testesen (Far)",
    ]);
  });

  it("offers and sends a guardian by the text Aula Connect gives of them", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          return {
            ...plans,
            pickup: {
              parents: [
                { name: "Lise Testesen", relation: "Mor", text: "Lise Testesen (Mor i Aula)" },
              ],
              others: [],
            },
          };
        },
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Hentes af");
    const who = find(card, "#kg-who", undefined, HTMLInputElement);
    who.dispatchEvent(new Event("focus"));
    who.value = "Lise";
    who.dispatchEvent(new Event("input"));
    await settled(card);
    await tap(card, "dialog .kg-option", "Mor");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe(
      "Lise Testesen (Mor i Aula)",
    );
  });

  it("offers a guardian once for each relation Aula lists them with, each for its own children", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          return message.child_id === 1002
            ? {
                ...plans,
                pickup: {
                  parents: [{ name: "Lise Testesen", relation: "Bonusmor" }],
                  others: [],
                },
              }
            : plans;
        },
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Hentes af");
    const who = find(card, "#kg-who", undefined, HTMLInputElement);
    who.dispatchEvent(new Event("focus"));
    who.value = "Lise";
    who.dispatchEvent(new Event("input"));
    await settled(card);
    expect(texts(card, "dialog .kg-option")).toEqual([
      "Lise TestesenMor · Kan hente Ida",
      "Lise TestesenBonusmor · Kan hente Oskar",
      "Tilføj ”Lise” som henteansvarlig",
    ]);
    await tap(card, "dialog .kg-option", "Bonusmor");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe(
      "Lise Testesen (Bonusmor)",
    );
  });

  it("says a field left empty for children collected by different people keeps each one's own", async () => {
    const { card } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Hentes af");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe("");
    expect(texts(card, "#kg-who-help")).toEqual([
      "Før: Ida – Lise Testesen (Mor) · Oskar – ingen. Tomt felt: hver beholder sin.",
    ]);
  });

  it("is asked as soon as the child is collected, with the names used most behind its ✦", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe("Lise Testesen (Mor)");
    expect(all(card, "dialog .kg-adorned #kg-who")).toHaveLength(1);
    await tap(card, '.kg-suggest-open[data-suggest="who"]');
    expect(texts(card, "#kg-suggest-who .kg-suggest-item")).toEqual(["Mormor Grethe"]);
    await tap(card, "#kg-suggest-who .kg-suggest-item", "Mormor Grethe");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe("Mormor Grethe");
    expect(all(card, "#kg-suggest-who")).toHaveLength(0);
    await tap(card, '.kg-suggest-open[data-suggest="who"]');
    expect(texts(card, "#kg-suggest-who .kg-suggest-item")).toEqual(["Lise Testesen (Mor)"]);
    await leave(card, "dialog .kg-suggest-scope", null);
    expect(all(card, "#kg-suggest-who")).toHaveLength(0);
  });

  it("offers five of the names used most, however many Aula Connect tells", async () => {
    const names = ["Mormor Grethe", "Farmor Inge", "Nabo Jens", "Moster Bodil", "Onkel Per"];
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          return {
            ...plans,
            often: {
              ...(plans.often as object),
              picked_up_by: used([...names, "Faster Ruth", "Kim Lund"]),
            },
          };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await tap(card, '.kg-suggest-open[data-suggest="who"]');
    expect(texts(card, "#kg-suggest-who .kg-suggest-item")).toEqual(names);
  });

  it("offers the times used most across the children chosen, by how often each was used", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          return {
            ...plans,
            often: {
              ...(plans.often as object),
              entry:
                message.child_id === 1001
                  ? used(["08:00", "07:45", "07:30", "07:15", "07:00", "06:45"])
                  : [{ value: "08:15", count: 30, last_used: "2026-10-28" }],
            },
          };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await tap(card, ".face-choice", "Oskar");
    await tap(card, '.kg-suggest-open[data-suggest="entry"]');
    expect(texts(card, "#kg-suggest-entry .kg-suggest-item")[0]).toBe("08.15");
  });

  it("takes a name used most on a tap that would move the focus, as Safari moves it", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, '.kg-suggest-open[data-suggest="who"]');
    const item = find(card, "#kg-suggest-who .kg-suggest-item", "Mormor Grethe", HTMLElement);
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    item.dispatchEvent(press);
    // Safari focuses no button on a tap: the focus leaves for nothing, unless the press is held.
    if (!press.defaultPrevented) {
      find(card, "dialog .kg-suggest-scope", undefined, HTMLElement).dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: null }),
      );
      await settled(card);
    }
    root(card).querySelector<HTMLElement>("#kg-suggest-who .kg-suggest-item")?.click();
    await settled(card);
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe("Mormor Grethe");
  });

  it("takes a time used most on a tap that would move the focus, as Safari moves it", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, '.kg-suggest-open[data-suggest="exit"]');
    const item = find(card, "#kg-suggest-exit .kg-suggest-item", "14.00", HTMLElement);
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    item.dispatchEvent(press);
    if (!press.defaultPrevented) {
      find(card, "dialog .kg-time-field:has(#kg-exit)", undefined, HTMLElement).dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: null }),
      );
      await settled(card);
    }
    root(card).querySelector<HTMLElement>("#kg-suggest-exit .kg-suggest-item")?.click();
    await settled(card);
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("14.00");
  });

  it("gives the focus back to the field after a name used most is taken, its list left closed", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, '.kg-suggest-open[data-suggest="who"]');
    await vi.advanceTimersByTimeAsync(0);
    await tap(card, "#kg-suggest-who .kg-suggest-item", "Mormor Grethe");
    await vi.advanceTimersByTimeAsync(0);
    await settled(card);
    const who = find(card, "#kg-who", undefined, HTMLInputElement);
    expect(root(card).activeElement).toBe(who);
    expect(who.getAttribute("aria-expanded")).toBe("false");
    expect(find(card, "#kg-who-list", undefined, HTMLElement).hidden).toBe(true);
    who.dispatchEvent(new Event("blur"));
    who.dispatchEvent(new Event("focus"));
    await settled(card);
    expect(who.getAttribute("aria-expanded")).toBe("true");
  });

  it("is sent empty, and Aula Connect's refusal of it is shown at it until a name is chosen", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "x", "plan_field_missing", {
            field: "exit_with",
          });
        },
      }),
    });
    await tap(card, row(1002, TODAY));
    await choose(card, "Hentes af");
    await write(card, "#kg-entry", "09:00");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "plan/save").map((message) => message.exit_with)).toEqual([null]);
    expect(texts(card, "#kg-who-error")).toEqual([
      "Intet blev sendt: angiv hvem der henter barnet eller går hjem med det.",
    ]);
    expect(find(card, "#kg-who", undefined, HTMLInputElement).getAttribute("aria-invalid")).toBe(
      "true",
    );
    await pickName(card, "Mormor Grethe");
    expect(texts(card, "#kg-who-error")).toEqual([]);
  });
});

describe("what was written for a day", () => {
  it("refusal_is_shown_at_its_field_and_nothing_is_checked_before_sending", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "x", "plan_field_missing", { field: "exit" });
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "plan/save").map(({ exit, exit_type }) => [exit_type, exit])).toEqual([
      ["picked_up_by", null],
    ]);
    expect(texts(card, "#kg-exit-error")).toEqual(["Intet blev sendt: angiv tiden, barnet går."]);
  });

  it("says a refusal of the name who collects at that name, though it names no field", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "x", "pickup_name_length", {
            min: "2",
            max: "200",
          });
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:00");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(texts(card, "#kg-who-error")).toHaveLength(1);
  });

  it("says a refusal of how the child goes home at that choice", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "x", "plan_field_missing", {
            field: "exit_type",
          });
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:00");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(find(card, "#kg-type", undefined, HTMLSelectElement).getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(texts(card, "#kg-type-error")).toEqual([
      "Intet blev sendt: angiv hvordan barnet kommer hjem.",
    ]);
  });

  it("counts the times it cannot read past the first, once a save is tried", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-entry", "snart");
    await write(card, "#kg-exit", "senere");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(texts(card, "dialog .kg-summary")[0]).toContain("1 fejl mere.");
    expect(sent(hass, "plan/save")).toEqual([]);
  });
});

describe("a rarer choice", () => {
  it("is a row of a class of its own, not one of Tider's days", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    expect(all(card, "dialog .kg-step-row")).toHaveLength(2);
    expect(all(card, "dialog .kg-row, dialog .kg-rows")).toHaveLength(0);
  });

  it("opens as a step of its own, and goes back by Back, Done or Escape to its row", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, 'dialog .kg-step-row[data-step="spare"]');
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.id).toBe("kg-step-title");
    expect(texts(card, "#kg-step-title")).toEqual(["Fritidsaktivitet"]);
    expect(all(card, "#kg-entry")).toHaveLength(0);
    await tap(card, "dialog .kg-step-done");
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.getAttribute("data-step")).toBe("spare");
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    find(card, "dialog .kg-step", undefined, HTMLElement).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    await settled(card);
    expect(all(card, "dialog .kg-step")).toHaveLength(1);
    find(card, "dialog .kg-step", undefined, HTMLElement).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    expect(all(card, "dialog .kg-step")).toHaveLength(0);
    expect(all(card, "dialog[open]")).toHaveLength(1);
    expect(root(card).activeElement?.getAttribute("data-step")).toBe("repeat");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-step-back");
    expect(all(card, "#kg-entry")).toHaveLength(1);
  });

  it("says on its row what it is, and that it needs a look once Aula Connect refused it", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "x", "plan_field_missing", {
            field: "spare_time.end",
          });
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await tap(card, 'dialog .kg-step-row[data-step="spare"]');
    const tick = find(card, "dialog .kg-spare input", undefined, HTMLInputElement);
    tick.checked = true;
    tick.dispatchEvent(new Event("change"));
    await settled(card);
    await write(card, "#kg-spareStart", "13:00");
    await write(card, "#kg-spareEnd", "14:00");
    await tap(card, "dialog .kg-step-back");
    expect(texts(card, 'dialog .kg-step-row[data-step="spare"] .kg-step-value')).toEqual([
      "13.00–14.00",
    ]);
    expect(all(card, "dialog .kg-step-error")).toHaveLength(0);
    await tap(card, 'dialog .kg-step-row[data-step="spare"]');
    await write(card, "#kg-spareEnd", "");
    await tap(card, "dialog .kg-step-back");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "plan/save").map((message) => message.spare_time)).toEqual([
      { start: "13:00", end: null, comment: null },
    ]);
    await tap(card, 'dialog .kg-step-row[data-step="spare"]');
    expect(texts(card, "#kg-step-title")).toEqual(["Fritidsaktivitet"]);
    expect(texts(card, "dialog .kg-step .kg-error")).toEqual([
      "Intet blev sendt: angiv aktivitetens slutning.",
    ]);
    await tap(card, "dialog .kg-step-back");
    const spare = find(card, 'dialog .kg-step-row[data-step="spare"]', undefined, HTMLElement);
    expect(spare.getAttribute("aria-describedby")).toBe("kg-step-spare-error");
    expect(texts(card, "#kg-step-spare-error")).toEqual(["Skal rettes"]);
    await tap(card, "dialog .kg-scope-toggle");
    expect(all(card, "dialog .kg-step-row[aria-describedby]")).toHaveLength(1);
  });

  it("says a repeat on its row", async () => {
    const { card } = await presence();
    await tap(card, row(1002, TODAY));
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await choose(card, "Hver uge");
    await tap(card, "dialog .kg-step-back");
    expect(texts(card, 'dialog .kg-step-row[data-step="repeat"] .kg-step-value')[0]).toMatch(
      /^Hver uge/,
    );
  });
});

describe("the rows of the rarer choices", () => {
  it("leave only the remarks where the day neither repeats nor has an activity", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => ({
          ...plansOf(message),
          fields: { entry: true, exit: true, spare_time: false },
        }),
      }),
    });
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-step-row .kg-step-label")).toEqual(["Bemærkninger"]);
  });

  it("say each their own where the children's series and activities differ", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf({ ...message, child_id: 1001 });
          const oskar = message.child_id === 1002;
          const days = plans.days as Record<string, unknown>[];
          return {
            ...plans,
            days: days.map((day) =>
              day.plan === null
                ? day
                : {
                    ...day,
                    plan: {
                      ...(day.plan as Record<string, unknown>),
                      spare_time: oskar
                        ? { start: "14:00", end: "15:00", comment: null }
                        : { start: "13:00", end: "14:00", comment: null },
                      ...(oskar ? { repeat: "every_2_weeks" } : {}),
                    },
                  },
            ),
          };
        },
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await tap(card, "dialog .kg-scope-toggle");
    expect(texts(card, "#kg-meta")).toEqual(["Fra torsdag 29. okt., hver sin gentagelse"]);
    expect(texts(card, "dialog .kg-step-row .kg-step-value").slice(0, 2)).toEqual([
      "Hver sin",
      "Hver sin",
    ]);
  });
});

describe("the receipt", () => {
  it("says what was saved, and offers the day again on Ret igen", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(root(card).activeElement?.id).toBe("kg-title");
    expect(all(card, "dialog .kg-receipt-list li")).toHaveLength(1);
    await tap(card, "dialog .kg-again");
    await vi.advanceTimersByTimeAsync(0);
    expect(all(card, "dialog .kg-receipt")).toHaveLength(0);
    expect(all(card, "#kg-entry")).toHaveLength(1);
    expect(root(card).activeElement?.id).toBe("kg-title");
  });
});
