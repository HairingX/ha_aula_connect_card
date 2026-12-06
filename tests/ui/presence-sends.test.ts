import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { recordsFor, type PlanRecord } from "../../src/ui/records.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { REQUESTS, todayOf, VACATIONS } from "../fixtures/family.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, settled, tap, texts } from "./family-helpers.ts";
import {
  choose,
  allowing,
  commands,
  presence,
  row,
  save,
  sent,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);

function lost(): Error {
  return Object.assign(new Error("Connection lost"), { error: { code: 3 } });
}

function pickedUpBy(child: Child, who: string): PlanRecord {
  return {
    child,
    entry: child,
    day: TODAY,
    values: { ...valuesOf(null), type: "picked_up_by", who, entry: "08:00", exit: "15:00" },
    scope: undefined,
    status: "notSent",
    sent: undefined,
    pickup: undefined,
    pickupFor: undefined,
    progress: undefined,
    hidden: true,
    checked: undefined,
    lost: false,
    lock: undefined,
  };
}

async function sendHomeForAll(card: Card): Promise<void> {
  await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
  await choose(card, "Send hjem");
  await write(card, "#kg-exit", "1500");
  await write(card, "#kg-entry", "8");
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

function result(card: Card): string {
  return texts(card, "dialog .kg-result > p:first-child").join(" ");
}

function status(hass: FakeHass, child: Child): PlanRecord["status"] | undefined {
  return recordsFor(hass.connection).get(child, TODAY)?.status;
}

describe("a save as the connection drops", () => {
  it("sends no child after it, and says the rest were not sent", async () => {
    const link: { hass?: FakeHass } = {};
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          present(link.hass).connection.emit("disconnected");
          throw lost();
        },
      }),
    });
    link.hass = hass;
    await sendHomeForAll(card);
    await save(card);
    expect(sent(hass, "plan/save").map((message) => message.child_id)).toEqual([1001]);
    expect(status(hass, IDA)).toBe("unknown");
    expect(status(hass, OSKAR)).toBe("notSent");
    expect(recordsFor(hass.connection).get(OSKAR, TODAY)?.sent).toBeUndefined();
    expect(result(card)).toBe(
      "Forbindelsen til Home Assistant blev afbrudt, så det kan ikke ses, om Idas tider i dag blev gemt. " +
        "Ikke gemt for Oskar: forbindelsen til Home Assistant er afbrudt, så Oskars tider blev ikke sendt.",
    );
  });

  it("takes a change refused as the connection was down as not sent", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "1510");
    hass.connection.connected = false;
    await save(card);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(status(hass, IDA)).toBe("notSent");
  });
});

describe("a save Aula Connect found not done", () => {
  it("is offered again on a tap", async () => {
    let code: string | undefined = "not_done";
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          if (code !== undefined) throw wsError(code, "Not done");
          return { saved: true };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "1510");
    await save(card);
    expect(result(card)).toBe("Idas tider er ikke gemt. Aula har dagen, som den var.");
    code = undefined;
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(2);
    expect(all(card, "dialog[open]")).toHaveLength(0);
  });
});

describe("a save Aula Connect refused", () => {
  it("says a day that cannot be planned, as Aula Connect tells it", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("invalid_format", "Not sent: 2026-10-29 cannot be planned (closed)");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "1510");
    const before = sent(hass, "opening_hours").length;
    await save(card);
    expect(result(card)).toBe("Ikke gemt for Ida: Idas institution holder lukket torsdag 29. okt.");
    expect(sent(hass, "opening_hours").length).toBeGreaterThan(before);
    expect(texts(card, "#kg-save-note")).toEqual(["Ret Idas tider for at gemme igen."]);
  });

  it("says a vacation, a day passed and one too far, reading the hours again for none", async () => {
    let reason = "vacation";
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("invalid_format", `Not sent: 2026-10-29 cannot be planned (${reason})`);
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "1510");
    const before = sent(hass, "opening_hours").length;
    await save(card);
    expect(result(card)).toBe(
      "Ikke gemt for Ida: Ida holder ferie eller fri torsdag 29. okt. i Aula.",
    );
    for (const [each, text] of [
      ["past", "Ikke gemt for Ida: torsdag 29. okt. er gået."],
      ["too_far", "Ikke gemt for Ida: torsdag 29. okt. er mere end et år frem."],
      ["weekend", "Ikke gemt for Ida: Aula planlægger ikke weekender."],
    ] as const) {
      reason = each;
      await write(
        card,
        "#kg-exit",
        each === "past" ? "1512" : each === "too_far" ? "1514" : "1516",
      );
      await save(card);
      expect(result(card)).toBe(text);
    }
    expect(sent(hass, "opening_hours").length).toBe(before);
  });

  it("says a time outside the hours, or a refusal it cannot tell", async () => {
    let message = "Not sent: a time is outside the institution's hours, 07:00 to 17:00";
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("invalid_format", message);
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "1510");
    await save(card);
    expect(result(card)).toContain("institution har nu åbent");
    message = "Not sent: Aula tells nothing of how the child comes and goes";
    await write(card, "#kg-exit", "1520");
    await save(card);
    expect(result(card)).toBe("Aula afviste Idas tider. Ret dem, eller prøv i Aula.");
  });

  it("says a time outside the hours as a refusal where the hours are not known", async () => {
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/opening_hours": () => new Promise(() => undefined),
        "aula_connect/plan/save": () => {
          throw wsError(
            "invalid_format",
            "Not sent: a time is outside the institution's hours, 07:00 to 17:00",
          );
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "1510");
    await save(card);
    expect(result(card)).toBe("Aula afviste Idas tider. Ret dem, eller prøv i Aula.");
  });

  it("says a day locked for a reason not kept as a refusal", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    recordsFor(hass.connection).set({
      ...pickedUpBy(IDA, "Mormor Grethe"),
      status: "locked",
      hidden: false,
    });
    await tap(card, row(1001, TODAY));
    expect(result(card)).toBe("Aula afviste Idas tider. Ret dem, eller prøv i Aula.");
  });
});

describe("a name who collects", () => {
  it("is added again where it was never added, though the times were sent without it", async () => {
    let addFails = true;
    let saveFails = true;
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/add": () => {
          if (addFails) throw wsError("home_assistant_error", "Down");
          return { added: true };
        },
        "aula_connect/plan/save": () => {
          if (saveFails) throw wsError("home_assistant_error", "Down");
          return { saved: true };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "1500");
    await save(card);
    addFails = false;
    saveFails = false;
    await choose(card, "Hentes af");
    await pickName(card, "Faster Ruth");
    await save(card);
    expect(sent(hass, "pickup/add")).toHaveLength(2);
    expect(sent(hass, "plan/save").at(-1)).toMatchObject({ exit_with: "Faster Ruth" });
  });

  it("is added once for each entry and name, never empty, and not again where it was added", async () => {
    let failFor: string | undefined = "entry-b";
    const oskar = { ...OSKAR, entry_id: "entry-b" };
    const { card, hass } = await presence({
      children: [IDA, oskar],
      commands: commands({
        "aula_connect/pickup/add": (message) => {
          if (message.entry_id === failFor) throw wsError("home_assistant_error", "Down");
          return { added: true };
        },
      }),
    });
    const records = recordsFor(hass.connection);
    records.set(pickedUpBy(IDA, "Faster Ruth"));
    records.set(pickedUpBy(oskar, "Onkel Bo"));
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await save(card);
    expect(sent(hass, "pickup/add")).toMatchObject([
      { entry_id: "entry-a", child_ids: [1001], name: "Faster Ruth" },
      { entry_id: "entry-b", child_ids: [1002], name: "Onkel Bo" },
    ]);
    expect(sent(hass, "plan/save")).toEqual([]);
    failFor = undefined;
    await save(card);
    expect(sent(hass, "pickup/add").slice(2)).toMatchObject([
      { entry_id: "entry-b", child_ids: [1002], name: "Onkel Bo" },
    ]);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });

  it("is not added again where it was added, though the sheet was closed", async () => {
    let saveFails = true;
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          if (saveFails) throw wsError("home_assistant_error", "Down");
          return { saved: true };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    await tap(card, "dialog .detail-close");
    expect(all(card, "dialog[open]")).toHaveLength(0);
    await tap(card, row(1001, TODAY));
    saveFails = false;
    await save(card);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });

  it("not confirmed is never discarded before it is read back", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/add": () => {
          throw wsError("unknown", "No answer");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    expect(status(hass, IDA)).toBe("pickupUnknown");
    expect(all(card, "dialog .kg-discard-open")).toHaveLength(0);
  });
});

describe("a name who collects as the connection drops", () => {
  it("is not sent after the connection went, nor the times", async () => {
    const link: { hass?: FakeHass } = {};
    const oskar = { ...OSKAR, entry_id: "entry-b" };
    const { card, hass } = await presence({
      children: [IDA, oskar],
      commands: commands({
        "aula_connect/pickup/add": () => {
          present(link.hass).connection.emit("disconnected");
          return { added: true };
        },
      }),
    });
    link.hass = hass;
    const records = recordsFor(hass.connection);
    records.set(pickedUpBy(IDA, "Faster Ruth"));
    records.set(pickedUpBy(oskar, "Onkel Bo"));
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await save(card);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(status(hass, OSKAR)).toBe("pickupNotSent");
    expect(result(card)).toBe(
      "Faster Ruth er tilføjet som henteansvarlig for Ida. " +
        "Onkel Bo blev ikke tilføjet for Oskar: forbindelsen til Home Assistant er afbrudt, så intet blev sendt.",
    );
  });

  it("says whether it may have gone, as the connection was lost or was already down", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/add": () => {
          throw lost();
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    expect(status(hass, IDA)).toBe("pickupUnknown");
    expect(result(card)).toBe(
      "Forbindelsen til Home Assistant blev afbrudt, så det kan ikke ses, om Faster Ruth blev tilføjet for Ida. Ingen tider er sendt.",
    );
    recordsFor(hass.connection).delete(IDA, TODAY);
    await settled(card);
    hass.connection.connected = false;
    await pickName(card, "Faster Ruth");
    await save(card);
    expect(status(hass, IDA)).toBe("pickupNotSent");
    expect(result(card)).toBe(
      "Faster Ruth blev ikke tilføjet for Ida: forbindelsen til Home Assistant er afbrudt, så intet blev sendt.",
    );
    expect(sent(hass, "pickup/add")).toHaveLength(1);
  });
});

async function openDelete(card: Card): Promise<void> {
  await tap(card, row(1001, TODAY));
  await tap(card, "dialog .kg-scope-open");
  await tap(card, "dialog .kg-delete-open");
}

async function closeSheet(card: Card): Promise<void> {
  find(card, "dialog.kg-sheet", undefined, HTMLElement).dispatchEvent(new Event("close"));
  await settled(card);
}

describe("a series delete not confirmed", () => {
  it("is never offered again, after going back or closing the sheet, until it is read back", async () => {
    const results = ["unknown", "not_done"];
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/delete_repeat": () => {
          throw wsError("unknown", "No answer");
        },
        "aula_connect/check": () => ({ result: results.shift() }),
      }),
    });
    await openDelete(card);
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await tap(card, "dialog .detail-close");
    expect(all(card, "dialog .kg-delete-open")).toHaveLength(0);
    expect(texts(card, "dialog .kg-scope .kg-error")).toEqual([
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
    await closeSheet(card);
    await tap(card, row(1001, TODAY));
    expect(all(card, "dialog .kg-delete-open")).toHaveLength(0);
    await tap(card, "dialog .kg-check-delete");
    await settled(card);
    expect(all(card, "dialog .kg-delete-open")).toHaveLength(0);
    await tap(card, "dialog .kg-check-delete");
    await settled(card);
    expect(texts(card, "dialog .kg-scope .kg-error")).toEqual([]);
    expect(all(card, "dialog .kg-delete-open")).toHaveLength(1);
    expect(sent(hass, "check")).toHaveLength(2);
    expect(sent(hass, "plan/delete_repeat")).toHaveLength(1);
  });

  it("keeps how it went past the sheet closed while it was sent", async () => {
    let fail: (error: unknown) => void = () => undefined;
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/delete_repeat": () =>
          new Promise((_resolve, reject) => {
            fail = reject;
          }),
      }),
    });
    await openDelete(card);
    await tap(card, "dialog .kg-delete");
    await closeSheet(card);
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-scope .window-note")).toEqual(["Sletter Idas gentagelse …"]);
    expect(all(card, "dialog .kg-delete-open")).toHaveLength(0);
    await closeSheet(card);
    fail(lost());
    await settled(card);
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-scope .kg-error")).toEqual([
      "Forbindelsen til Home Assistant blev afbrudt, så det kan ikke ses, om Idas gentagelse blev slettet.",
    ]);
    expect(sent(hass, "plan/delete_repeat")).toHaveLength(1);
  });

  it("says it was not deleted where Aula Connect found it not done, or the connection was down", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/delete_repeat": () => {
          throw wsError("not_done", "Not done");
        },
      }),
    });
    await openDelete(card);
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(texts(card, "dialog .kg-error")).toEqual(["Gentagelsen blev ikke slettet."]);
    hass.connection.connected = false;
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(texts(card, "dialog .kg-error")).toEqual([
      "Gentagelsen blev ikke slettet: forbindelsen til Home Assistant er afbrudt, så intet blev sendt.",
    ]);
    expect(sent(hass, "plan/delete_repeat")).toHaveLength(1);
  });

  it("deleted after its step was left closes the sheet all the same", async () => {
    let release: (answer: unknown) => void = () => undefined;
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/delete_repeat": () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      }),
    });
    await openDelete(card);
    await tap(card, "dialog .kg-delete");
    await tap(card, "dialog .detail-close");
    expect(texts(card, "dialog .kg-scope .window-note")).toEqual(["Sletter Idas gentagelse …"]);
    release({ deleted: true });
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(sent(hass, "plan/delete_repeat")).toHaveLength(1);
  });

  it("deleted forgets only the later days of the series", async () => {
    const { card, hass } = await presence();
    const records = recordsFor(hass.connection);
    for (const day of ["2026-11-05", "2026-11-06"])
      records.set({ ...pickedUpBy(IDA, "Mormor Grethe"), day });
    await openDelete(card);
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(records.all(TODAY).map((each) => each.day)).toEqual(["2026-11-06"]);
  });
});

describe("the sheet's sickness", () => {
  it("offers only what the entries allow: a report or a message, and undoing a report sent to Aula", async () => {
    const sickToday = (route: string) => (child: Child) => {
      const day = todayOf(child);
      return { ...day, sick: { route, today: true, since: TODAY, wrote_yesterday: false } };
    };
    const plans = allowing(["presence_plans"]);
    const { card } = await presence({ children: plans, today: sickToday("aula") });
    await tap(card, row(1001, TODAY));
    expect(all(card, "dialog .kg-sick-button")).toHaveLength(0);
    expect(texts(card, "dialog .kg-sick li")).toEqual([
      "IIda · Meldt syg i dag",
      "OOskar · Meldt syg i dag",
    ]);
    const writes = await presence({
      children: allowing(["presence_plans", "messages"]),
      today: sickToday("message"),
    });
    await tap(writes.card, row(1001, TODAY));
    expect(all(writes.card, "dialog .kg-sick-button")).toHaveLength(1);
    expect(all(writes.card, "dialog .kg-sick .text-button")).toHaveLength(0);
  });
});

describe("Fravær and Henteansvarlige while the connection is down", () => {
  it("wait to act in Aula, saying so, and only read", async () => {
    const { card, hass } = await presence({
      tab: "absence",
      today: (child) =>
        child.child_id === 1002
          ? {
              ...todayOf(child),
              sick: { route: "aula", today: true, since: TODAY, wrote_yesterday: false },
            }
          : todayOf(child),
      commands: commands({
        "aula_connect/vacation_requests": (message) =>
          message.child_id === 1002 ? REQUESTS : { requests: [] },
        "aula_connect/vacations": (message) =>
          message.child_id === 1002 ? VACATIONS : { vacations: [] },
      }),
    });
    hass.connection.emit("disconnected");
    await settled(card);
    expect(texts(card, "#wait-connection")).toEqual(["Kan ændres, når forbindelsen er tilbage."]);
    const acting = all(
      card,
      ".absence-actions button, .family-row .text-button, .family-row .icon-button",
    ) as HTMLElement[];
    expect(acting.length).toBeGreaterThan(3);
    for (const button of acting) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("aria-describedby")).toBe("wait-connection");
      button.click();
    }
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    await tap(card, "button.family-row");
    expect(all(card, "dialog[open]")).toHaveLength(1);
    expect(texts(card, "dialog #wait-connection-window")).toEqual([
      "Kan ændres, når forbindelsen er tilbage.",
    ]);
    const send = find(card, "dialog .window-actions .filled-button");
    expect(send.getAttribute("aria-describedby")).toBe("wait-connection-window");
    for (const answer of all(card, "dialog .answer-day .choice:nth-child(2)") as HTMLElement[])
      answer.click();
    await settled(card);
    const ready = find(card, "dialog .window-actions .filled-button", undefined, HTMLButtonElement);
    expect(ready.disabled).toBe(false);
    ready.click();
    await settled(card);
    expect(sent(hass, "vacation_request/answer")).toEqual([]);
  });

  it("waits with sickness alone, and with vacations alone", async () => {
    for (const config of [{ vacation: false }, { sick: false }]) {
      const { card, hass } = await presence({ tab: "absence", config });
      hass.connection.emit("disconnected");
      await settled(card);
      expect(texts(card, "#wait-connection")).toEqual(["Kan ændres, når forbindelsen er tilbage."]);
      const acting = all(card, ".window-actions button") as HTMLElement[];
      expect(acting.length).toBeGreaterThan(0);
      for (const button of acting) {
        expect(button.getAttribute("aria-disabled")).toBe("true");
        expect(button.getAttribute("aria-describedby")).toBe("wait-connection");
        button.click();
      }
      await settled(card);
      expect(all(card, "dialog[open]")).toHaveLength(0);
      hass.connection.emit("ready");
      await settled(card);
      for (const button of all(card, ".window-actions button")) {
        expect(button.hasAttribute("aria-disabled")).toBe(false);
        expect(button.hasAttribute("aria-describedby")).toBe(false);
      }
    }
  });

  it("Henteansvarlige waits too", async () => {
    const { card, hass } = await presence({ tab: "pickup" });
    hass.connection.emit("disconnected");
    await settled(card);
    expect(texts(card, "#wait-connection")).toEqual(["Kan ændres, når forbindelsen er tilbage."]);
    for (const button of all(
      card,
      ".family-row .icon-button, .window-actions .filled-button",
    ) as HTMLElement[]) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
      button.click();
    }
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
  });
});

describe("a window's change as the connection drops", () => {
  it("is not sent, and says so", async () => {
    const { card, hass } = await presence({ tab: "pickup" });
    await tap(card, ".family-row .icon-button");
    hass.connection.emit("disconnected");
    await settled(card);
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete")).toEqual([]);
    expect(texts(card, "dialog .alert, dialog [role='alert']").join(" ")).toContain(
      "Intet blev sendt: forbindelsen til Home Assistant er afbrudt.",
    );
  });
});
