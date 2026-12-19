import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { recordsFor, SAY_MS, type PlanRecord } from "../../src/ui/records.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { CONTACT_GROUPS, CONTACTS, todayOf } from "../fixtures/family.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { plansOf, THURSDAYS } from "../fixtures/plans.ts";
import { listed } from "../fixtures/listed.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts } from "./family-helpers.ts";
import {
  choose,
  commands,
  FRIDAY,
  pickName,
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

const IDA = present(CHILDREN[0]);

function record(child: Child, day: string, changes: Partial<PlanRecord> = {}): PlanRecord {
  return {
    child,
    entry: child,
    day,
    values: { ...valuesOf(null), type: "send_home", exit: "15:00" },
    scope: undefined,
    status: "notSent",
    progress: undefined,
    hidden: false,
    lost: false,
    lock: undefined,
    ...changes,
  };
}

function oskar(changes: Record<string, unknown>): (message: Record<string, unknown>) => unknown {
  return (message) =>
    message.child_id === 1002 ? { ...plansOf(message), ...changes } : plansOf(message);
}

async function offline(card: Card, hass: FakeHass): Promise<void> {
  hass.connection.emit("disconnected");
  await settled(card);
}

async function online(card: Card, hass: FakeHass): Promise<void> {
  hass.connection.emit("ready");
  await settled(card);
}

// An answer that cannot tell whether the change went, naming the change Aula Connect lists.
function unknownListed(): Error {
  return Object.assign(wsError("outcome_unknown", "No answer"), {
    translation_placeholders: { unsettled_id: "u-own" },
  });
}

async function openDelete(card: Card): Promise<void> {
  await tap(card, row(1001, TODAY));
  await tap(card, "dialog .kg-scope-toggle");
  await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
  await tap(card, "dialog .kg-delete-open");
}

describe("deleting a repeat", () => {
  it("waits for the connection, is sent once, and forgets the days it covers", async () => {
    let release: (answer: unknown) => void = () => undefined;
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/repeat/delete": () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      }),
    });
    const records = recordsFor(hass.connection);
    records.set(record(IDA, "2026-11-05", { hidden: true }));
    records.set(record(present(CHILDREN[1]), "2026-11-05", { hidden: true }));
    await openDelete(card);
    await offline(card, hass);
    expect(texts(card, "#kg-delete-note")).toEqual(["Kan slettes, når forbindelsen er tilbage."]);
    expect(find(card, "dialog .kg-delete").getAttribute("aria-describedby")).toBe("kg-delete-note");
    await tap(card, "dialog .kg-delete");
    expect(sent(hass, "plan/repeat/delete")).toHaveLength(0);
    await online(card, hass);
    await tap(card, "dialog .kg-delete");
    expect(find(card, "dialog .kg-delete").disabled).toBe(true);
    expect(texts(card, "dialog .window-note")).toContain("Sletter Idas gentagelse …");
    expect(sent(hass, "plan/repeat/delete")).toHaveLength(1);
    release({ after_error: true });
    await settled(card);
    await settled(card);
    expect(snack(card)).toBe(
      "Idas gentagelse er slettet fra torsdag 29. okt. Aula svarede med en fejl, men gentagelsen er slettet.",
    );
    expect(records.all(TODAY).map((each) => each.child.first_name)).toEqual(["Oskar"]);
  });

  it("is read back only while connected, and stays unsure while Aula cannot tell", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/repeat/delete": () => {
          throw unknownListed();
        },
        "aula_connect/unsettled/check": () => ({ result: "unknown" }),
      }),
    });
    await openDelete(card);
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await offline(card, hass);
    expect(find(card, "dialog .check-again button").getAttribute("aria-disabled")).toBe("true");
    await tap(card, "dialog .check-again button");
    expect(sent(hass, "unsettled/check")).toHaveLength(0);
    await online(card, hass);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(sent(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(texts(card, "dialog .alert")).toEqual([
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
  });

  it("is deleted after the sheet was closed, leaving it closed", async () => {
    let release: (answer: unknown) => void = () => undefined;
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/repeat/delete": () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      }),
    });
    await openDelete(card);
    await tap(card, "dialog .kg-delete");
    find(card, "dialog.kg-sheet", undefined, HTMLElement).dispatchEvent(new Event("close"));
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    release({ after_error: false });
    await settled(card);
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(snack(card)).toBe("Idas gentagelse er slettet fra torsdag 29. okt.");
    expect(sent(hass, "plan/repeat/delete")).toHaveLength(1);
  });
});

describe("the live region", () => {
  it("is on the page from the first render, says a save, and stays once the sheet is gone", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    const region = recordsFor(hass.connection).region;
    expect(region.isConnected).toBe(true);
    await tap(card, row(1001, TODAY));
    expect(region.closest("dialog.kg-sheet")).not.toBeNull();
    await write(card, "#kg-exit", "15:10");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(region.textContent).not.toBe("Gemt for Ida i dag.");
    await vi.advanceTimersByTimeAsync(SAY_MS);
    expect(region.textContent).toBe("Gemt for Ida i dag.");
    await tap(card, "dialog .kg-done");
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(region.parentElement).toBe(document.body);
  });
});

describe("the live region after a save that failed", () => {
  async function saveBoth(answers: Record<number, () => unknown>): Promise<string> {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": (message) =>
          answers[Number(message.child_id)]?.() ?? { after_error: false },
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await write(card, "#kg-entry", "08:00");
    await save(card);
    await vi.advanceTimersByTimeAsync(SAY_MS);
    return recordsFor(hass.connection).region.textContent;
  }

  const unknown = (): never => {
    throw wsError("outcome_unknown", "No answer");
  };
  const notDone = (): never => {
    throw wsError("not_done", "Not done");
  };

  it("says a day not confirmed apart from one not saved, and one saved too", async () => {
    expect(await saveBoth({ 1001: unknown, 1002: unknown })).toBe(
      "Ikke bekræftet for Ida og Oskar i dag.",
    );
    expect(await saveBoth({ 1001: unknown, 1002: notDone })).toBe(
      "Ikke gemt for Oskar i dag. Ikke bekræftet for Ida i dag.",
    );
    expect(await saveBoth({ 1001: unknown })).toBe(
      "Gemt for Oskar i dag. Ikke bekræftet for Ida i dag.",
    );
  });
});

describe("closing the sheet", () => {
  it("keeps what was written for a day not saved where the card takes the sheet away", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("home_assistant_error", "Down");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    await save(card);
    await write(card, "#kg-exit", "15:20");
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(recordsFor(hass.connection).get(IDA, TODAY)?.values.exit).toBe("15:20");
  });

  it("by a tap beside it, by its close event, or not while a window is over it", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    const sheet = find(card, "dialog.kg-sheet", undefined, HTMLElement);
    sheet.querySelector(".kg-body")?.dispatchEvent(new Event("close", { bubbles: true }));
    sheet.querySelector(".kg-body")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(1);
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    sheet.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settled(card);
    expect(all(card, "dialog .kg-confirm")).toHaveLength(1);
    sheet.dispatchEvent(new Event("close"));
    await settled(card);
    expect(all(card, "dialog .kg-confirm")).toHaveLength(1);
    await tap(card, "dialog .kg-keep");
    sheet.dispatchEvent(new Event("close"));
    await settled(card);
    expect(all(card, "dialog .kg-confirm")).toHaveLength(1);
    await tap(card, "dialog .kg-confirm .kg-discard");
    expect(all(card, "dialog[open]")).toHaveLength(0);
  });

  it("keeps the days not saved while a save goes on", async () => {
    let release: (answer: unknown) => void = () => undefined;
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    find(card, "dialog.kg-sheet", undefined, HTMLElement).dispatchEvent(new Event("close"));
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    release({ after_error: false });
    await settled(card);
    await settled(card);
    expect(snack(card)).toBe("Gemt for Ida i dag.");
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });

  it("stays open with the child still chosen once another's change is discarded", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": (message) => {
          if (message.child_id === 1001) throw wsError("not_allowed", "No");
          return { after_error: false };
        },
      }),
    });
    recordsFor(hass.connection).set(record(present(CHILDREN[1]), TODAY, { status: "refused" }));
    await settled(card);
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    expect(texts(card, 'dialog .face-choice[aria-pressed="true"]')).toEqual(["IIda", "OOskar"]);
    await tap(card, "dialog .kg-discard-open");
    await tap(card, "dialog .kg-confirm .kg-discard");
    expect(all(card, "dialog[open]")).toHaveLength(1);
    expect(texts(card, 'dialog .face-choice[aria-pressed="true"]')).toEqual(["IIda"]);
  });
});

describe("a child with another change listed on the day", () => {
  it("is chosen for all, as its own sheet chooses it, Aula Connect holding a save that clashes", async () => {
    const { card, hass } = await presence();
    hass.connection.unsettled.push(
      listed({
        id: "u-oskar",
        command: "plan/save",
        children: [1002],
        about: { from: TODAY, to: TODAY },
      }),
    );
    hass.connection.listUnsettled();
    await settled(card);
    expect(texts(card, ".kg-tider > .kg-edit .kg-edit-all")).toEqual(["Ret for alle i dag"]);
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    expect(texts(card, 'dialog .face-choice[aria-pressed="true"]')).toEqual(["IIda", "OOskar"]);
    expect(find(card, "dialog .face-choice", "Oskar", HTMLButtonElement).disabled).toBe(false);
  });
});

describe("the sheet's checks", () => {
  it("closes once the day it opened for is found saved, and marks a child saved meanwhile", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": (message) => {
          throw message.child_id === 1001 ? unknownListed() : wsError("not_allowed", "No");
        },
        "aula_connect/unsettled/check": () => ({ result: "done" }),
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "08:00");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await offline(card, hass);
    expect(find(card, "dialog .check-again button").getAttribute("aria-disabled")).toBe("true");
    await tap(card, "dialog .check-again button");
    expect(sent(hass, "unsettled/check")).toHaveLength(0);
    await online(card, hass);
    await tap(card, "dialog .check-again button");
    await settled(card);
    await tap(card, "dialog .face-choice", "Ida");
    expect(texts(card, "dialog .kg-mark")).toEqual(["Gemt"]);
    expect(all(card, "dialog[open]")).toHaveLength(1);
  });

  it("says once, for every child, a name whose add may have gone", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/pickup/create": () => {
          throw unknownListed();
        },
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Hentes af");
    const who = find(card, "#kg-who", undefined, HTMLInputElement);
    who.dispatchEvent(new Event("focus"));
    who.value = "Faster Ruth";
    who.dispatchEvent(new Event("input"));
    await settled(card);
    who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await settled(card);
    await write(card, "#kg-entry", "08:00");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    expect(texts(card, "dialog .kg-result .alert")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet for Ida og Oskar. Ingen tider er sendt.",
    ]);
  });

  it("says a day still not known after a check, and that it is saved once found so", async () => {
    const results = ["unknown", "done"];
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw unknownListed();
        },
        "aula_connect/unsettled/check": () => ({ result: results.shift() }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(texts(card, "dialog .kg-result .alert")).toEqual([
      "Aula svarede ikke for Ida, så det kan ikke ses, om Idas tider i dag blev gemt.",
    ]);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(snack(card)).toBe("Gemt for Ida i dag. Aula svarede med en fejl, men tiderne er gemt.");
  });

  it("says a day refused where the hours are not known, and that Aula still cannot tell", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/opening_hours/get": () => {
          throw wsError("home_assistant_error", "Down");
        },
        "aula_connect/plan/save": () => {
          throw wsError("invalid_format", "Outside");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    expect(texts(card, "dialog .kg-result p")).toEqual([
      "Aula afviste Idas tider. Ret dem, eller prøv i Aula.",
    ]);
  });
});

describe("the sheet's fields", () => {
  it("say where an institution sets a time itself, and a way home not in the child's list", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": oskar({
          fields: { entry: false, exit: true, spare_time: false },
          types: [],
        }),
      }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    expect(texts(card, "dialog .kg-field .field-help").join(" ")).toContain(
      "Oskars institution sætter selv, hvornår barnet kommer.",
    );
    await tap(card, "dialog .face-choice", "Ida");
    expect(all(card, "dialog #kg-type")).toHaveLength(0);
  });

  it("saves only what was changed, each child keeping its own of what was not", async () => {
    const oskars = (message: Record<string, unknown>): Record<string, unknown> => {
      const found = plansOf(message) as { days: { date: string; plan: unknown }[] };
      if (message.child_id !== 1002) return found;
      const plan = { ...THURSDAYS, id: 21, exit_with: "Mormor Grethe", repeat: "never" };
      return {
        ...found,
        days: found.days.map((day) => (day.date === "2026-10-29" ? { ...day, plan } : day)),
      };
    };
    const { card, hass } = await presence({
      commands: commands({ "aula_connect/plan/subscribe": oskars }),
    });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe("");
    await write(card, "#kg-entry", "07:45");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(
      sent(hass, "plan/save").map((message) => [
        message.child_id,
        message.entry,
        message.exit_with,
      ]),
    ).toEqual([
      [1001, "07:45", "Lise Testesen (Mor)"],
      [1002, "07:45", "Mormor Grethe"],
    ]);
  });

  it("keeps a mixed time where it is emptied, asks how a child goes home, and counts the errors", async () => {
    const { card, hass } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await write(card, "#kg-entry", "");
    await tap(card, "dialog .face-choice", "Ida");
    await write(card, "#kg-entry", "08:00");
    await tap(card, "dialog .kg-save");
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.id).toBe("kg-type");
    await tap(card, "dialog .face-choice", "Ida");
    await write(card, "#kg-entry", "18:00");
    expect(texts(card, "dialog .kg-summary")[0]).toContain("fejl mere");
    expect(sent(hass, "plan/save")).toHaveLength(0);
  });

  it("says a series in odd weeks, an overlap with its end, and a family of one", async () => {
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/overlap/get": () => ({ overlap: { start: FRIDAY, end: "2026-11-28" } }),
      }),
    });
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem i morgen"]);
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await choose(card, "Hver anden uge");
    await settled(card);
    expect(texts(card, "dialog .kg-repeat .field-help")[1]).toBe(
      "Gentages i lige uger fra uge 44.",
    );
    expect(texts(card, "dialog .kg-warning")[0]).toBe(
      "Gentagelsen overlapper tider, der allerede er gemt for Ida, fra fredag 30. okt. til fredag 27. nov. Gemmer du, overskrives de.",
    );
  });

  it("asks the overlap again only while connected", async () => {
    let answer: () => unknown = () => {
      throw wsError("home_assistant_error", "Down");
    };
    const { card, hass } = await presence({
      commands: commands({ "aula_connect/plan/overlap/get": () => answer() }),
    });
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await choose(card, "Hver uge");
    await settled(card);
    await offline(card, hass);
    answer = () => ({ overlap: null });
    await tap(card, "dialog .kg-foot .text-button", "Prøv igen");
    await settled(card);
    expect(all(card, "dialog .kg-foot .kg-error")).toHaveLength(1);
  });
});

describe("the sheet's children who may not be planned", () => {
  it("are offered with why: a vacation, no custody, plans not come", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/plan/subscribe": oskar({ custody: false }) }),
    });
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .face-choice")).toEqual([
      "IIda",
      "OOskar · Ingen forældremyndighed",
    ]);
  });

  it("say a lock of the day", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const data = plansOf(message) as { days: { date: string; locked: unknown }[] };
          return message.child_id === 1002
            ? {
                ...data,
                days: data.days.map((day) =>
                  day.date === TODAY ? { ...day, locked: "vacation" } : day,
                ),
              }
            : data;
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .face-choice")[1]).toBe("OOskar · Ferie/fri");
  });

  it("wait in the overview's sheet for plans not come", async () => {
    const { card } = await presence({
      tag: "aula-connect-overview-card",
      commands: commands({
        "aula_connect/plan/subscribe": (message) =>
          message.child_id === 1002 ? undefined : plansOf(message),
      }),
    });
    await tap(card, '[data-detail="big|1001"]');
    expect(texts(card, "dialog .window-note")).toContain("Henter tider fra Aula…");
  });
});

describe("windows over the sheet", () => {
  it("open one at a time, an older one closing none, go back to the sheet by Tilbage, and wait for the connection", async () => {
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
    });
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-sick .text-button");
    const cancel = find(card, "dialog dialog .text-button", "Annullér", HTMLElement);
    await tap(card, "dialog .kg-sick-button");
    cancel.click();
    await settled(card);
    expect(all(card, "dialog dialog")).toHaveLength(1);
    await tap(card, "dialog dialog .detail-back");
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.classList.contains("kg-sick-button")).toBe(true);
    await tap(card, "dialog .kg-sick-button");
    await tap(card, "dialog .kg-sick .text-button");
    expect(texts(card, "dialog dialog .detail-title")).toEqual(["Fortryd sygemeldingen"]);
    await tap(card, "dialog dialog .detail-back");
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.textContent.trim()).toBe("Fortryd");
    await offline(card, hass);
    await tap(card, "dialog .kg-sick .text-button");
    expect(all(card, "dialog dialog")).toHaveLength(0);
  });
});

describe("the sheet's saves", () => {
  it("forget the days a repeat saved covers, and say Aula answered with an error", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => ({ after_error: true }),
      }),
    });
    const records = recordsFor(hass.connection);
    records.set(record(IDA, "2026-11-06", { hidden: true }));
    records.set(record(IDA, "2026-11-05", { hidden: true }));
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await choose(card, "Hver uge");
    await settled(card);
    await save(card);
    expect(snack(card)).toBe(
      "Gemt for Ida hver fredag fra 30. okt. Aula svarede med en fejl, men tiderne er gemt.",
    );
    expect(records.all(TODAY).map((each) => each.day)).toEqual(["2026-11-05"]);
  });

  it("say a new name Aula answered with an error is added all the same", async () => {
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": () => ({ after_error: true }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Hentes af");
    await pickName(card, "Faster Ruth");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await settled(card);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(texts(card, "dialog .kg-receipt .window-note")).toEqual([
      "Aula svarede med en fejl, men Faster Ruth er tilføjet.",
    ]);
    expect(snack(card)).toBe(
      "Gemt for Ida i dag. Aula svarede med en fejl, men Faster Ruth er tilføjet.",
    );
  });

  it("say a new name Aula answered with an error is added, though the times then fail", async () => {
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": () => ({ after_error: true }),
        "aula_connect/plan/save": () => {
          throw wsError("home_assistant_error", "Down");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Hentes af");
    await pickName(card, "Faster Ruth");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await settled(card);
    expect(texts(card, "dialog .kg-result p").join(" ")).toContain(
      "Aula svarede med en fejl, men Faster Ruth er tilføjet.",
    );
  });

  it("keep the name added where the times then fail, and offer saving again", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("home_assistant_error", "Down");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    const who = find(card, "#kg-who", undefined, HTMLInputElement);
    who.dispatchEvent(new Event("focus"));
    who.value = "Faster Ruth";
    who.dispatchEvent(new Event("input"));
    await settled(card);
    who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await settled(card);
    await save(card);
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem igen i dag"]);
    await save(card);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });

  it("offer a way home with another child not in the child's list as it is", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const data = plansOf(message) as { days: { date: string; plan: unknown }[] };
          return message.child_id === 1001
            ? {
                ...data,
                days: data.days.map((day) =>
                  day.date === FRIDAY
                    ? {
                        ...day,
                        plan: {
                          ...(day.plan as object),
                          exit_type: "go_home_with",
                          exit_with: "Kim Lund",
                        },
                      }
                    : day,
                ),
              }
            : data;
        },
      }),
    });
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await settled(card);
    expect(texts(card, "dialog #kg-with-1001 option")[1]).toBe("Kim Lund");
  });

  it("say a series in odd weeks", async () => {
    const { card } = await presence();
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1001, "2026-11-03"));
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await choose(card, "Hver anden uge");
    expect(texts(card, "dialog .kg-repeat .field-help")[1]).toBe(
      "Gentages i ulige uger fra uge 45.",
    );
  });
});

describe("the sheets of other pages", () => {
  it("offer no sick report where Komme/gå has it turned off", async () => {
    const { card } = await presence({ config: { sick: false } });
    await tap(card, row(1001, TODAY));
    expect(all(card, "dialog .kg-sick-button")).toHaveLength(0);
  });

  it("search the contact lists from the overview, and read them again on a tap", async () => {
    let fail = true;
    const { card, hass } = await presence({
      tag: "aula-connect-overview-card",
      children: CHILDREN.map((child) => ({ ...child, reads: [...child.reads, "contacts"] })),
      commands: commands({
        "aula_connect/contact_group/subscribe": () => {
          if (fail) throw wsError("home_assistant_error", "Down");
          return CONTACT_GROUPS;
        },
        "aula_connect/contact_group/get": () => CONTACTS,
      }),
    });
    await tap(card, '[data-detail="big|1001"]');
    const who = find(card, "#kg-who", undefined, HTMLInputElement);
    who.dispatchEvent(new Event("focus"));
    who.value = "sam";
    who.dispatchEvent(new Event("input"));
    await settled(card);
    await settled(card);
    fail = false;
    await tap(card, "dialog .kg-option", "Prøv igen");
    await settled(card);
    expect(sent(hass, "contact_group/get").length).toBeGreaterThan(0);
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .detail-back");
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.classList.contains("kg-delete-open")).toBe(true);
  });
});

describe("an error of the sheet", () => {
  function spoken(card: Card, element: Element | null | undefined): string[] {
    const ids = (element?.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
    return ids.flatMap((id) => {
      const found = root(card).querySelector(`#${id}`);
      return found ? [found.textContent.trim()] : [];
    });
  }

  it("is spoken with the field focus moves to", async () => {
    const { card } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await write(card, "#kg-entry", "");
    await tap(card, "dialog .face-choice", "Ida");
    await write(card, "#kg-entry", "08:00");
    await tap(card, "dialog .kg-save");
    await vi.advanceTimersByTimeAsync(0);
    const type = root(card).activeElement;
    expect(type?.id).toBe("kg-type");
    expect(spoken(card, type)).toEqual(texts(card, "#kg-type-error"));
    expect(spoken(card, type)).toHaveLength(1);
  });

  it("is spoken with the children chosen and the activity's remark", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-entry", "08:00");
    await tap(card, 'dialog .kg-step-row[data-step="spare"]');
    const spare = find(card, "dialog .kg-spare input", undefined, HTMLInputElement);
    spare.checked = true;
    spare.dispatchEvent(new Event("change"));
    await settled(card);
    await write(card, "#kg-spareStart", "13:00");
    await write(card, "#kg-spareEnd", "14:00");
    await write(card, "#kg-spareComment", "x".repeat(251));
    await tap(card, "dialog .kg-save");
    const remark = spoken(card, root(card).querySelector("#kg-spareComment"));
    expect(remark).toEqual(["1 tegn for meget."]);
    expect(
      find(card, "#kg-spareComment", undefined, HTMLElement).getAttribute("aria-invalid"),
    ).toBe("true");
    await tap(card, "dialog .kg-step-back");
    await tap(card, "dialog .face-choice", "Ida");
    expect(spoken(card, root(card).querySelector("#kg-for"))).toEqual(["Vælg mindst ét barn."]);
  });
});
