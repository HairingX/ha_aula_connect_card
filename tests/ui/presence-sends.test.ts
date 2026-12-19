import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { recordsFor, type PlanRecord } from "../../src/ui/records.ts";
import { lostCommand, present, rejectedWith, wsError, type FakeHass } from "../fake-hass.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { REQUESTS, todayOf, VACATIONS } from "../fixtures/family.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts } from "./family-helpers.ts";
import {
  choose,
  allowing,
  commands,
  pickName,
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

function pickedUpBy(child: Child, who: string): PlanRecord {
  return {
    child,
    entry: child,
    day: TODAY,
    values: { ...valuesOf(null), type: "picked_up_by", who, entry: "08:00", exit: "15:00" },
    scope: undefined,
    status: "notSent",
    progress: undefined,
    hidden: true,
    lost: false,
    lock: undefined,
  };
}

async function sendHomeForAll(card: Card): Promise<void> {
  await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
  await choose(card, "Send hjem");
  await write(card, "#kg-exit", "15:00");
  await write(card, "#kg-entry", "08:00");
}

function result(card: Card): string {
  return texts(card, "dialog .kg-result").join(" | ");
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
          throw lostCommand();
        },
      }),
    });
    link.hass = hass;
    await sendHomeForAll(card);
    await save(card);
    expect(sent(hass, "plan/save").map((message) => message.child_id)).toEqual([1001]);
    expect(status(hass, IDA)).toBe("unsure");
    expect(status(hass, OSKAR)).toBe("notSent");
    expect(result(card)).toBe(
      "Ikke gemt for Oskar: forbindelsen til Home Assistant er afbrudt, så Oskars tider blev ikke sendt. | " +
        "Forbindelsen til Home Assistant blev afbrudt, så det kan ikke ses, om Idas tider i dag blev gemt.",
    );
  });

  it("takes a change refused as the connection was down as not sent", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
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
          return { after_error: false };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    await save(card);
    expect(result(card)).toBe("Idas tider er ikke gemt. Aula har dagen, som den var.");
    code = undefined;
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(2);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
  });
});

describe("a save Aula Connect refused", () => {
  it("says a day that cannot be planned, as Aula Connect tells it", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "Not sent", "plan_day_closed");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    const before = sent(hass, "opening_hours/get").length;
    await save(card);
    expect(result(card)).toBe("Ikke gemt for Ida: Idas institution holder lukket torsdag 29. okt.");
    expect(sent(hass, "opening_hours/get").length).toBeGreaterThan(before);
    expect(texts(card, "#kg-save-note")).toEqual(["Ret Idas tider for at gemme igen."]);
  });

  it("says a vacation, a day passed and one too far, reading the hours again for none", async () => {
    let reason = "vacation";
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "Not sent", `plan_day_${reason}`);
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    const before = sent(hass, "opening_hours/get").length;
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
        each === "past" ? "15:12" : each === "too_far" ? "15:14" : "15:16",
      );
      await save(card);
      expect(result(card)).toBe(text);
    }
    expect(sent(hass, "opening_hours/get").length).toBe(before);
  });

  it("says a time outside the hours, or another refusal by its key", async () => {
    let key = "plan_outside_hours";
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "Not sent", key);
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    await save(card);
    expect(result(card)).toContain("institution har nu åbent");
    key = "invalid_request";
    await write(card, "#kg-exit", "15:20");
    await save(card);
    expect(result(card)).toBe(
      "Ikke gemt for Ida. Intet blev sendt: Aula ville ikke tage imod ændringen, som den er.",
    );
  });

  it("says a time outside the hours as a refusal where the hours are not known", async () => {
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/opening_hours/get": () => new Promise(() => undefined),
        "aula_connect/plan/save": () => {
          throw wsError("service_validation_error", "Not sent", "plan_outside_hours");
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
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

describe("a save refused with a key Aula Connect words", () => {
  for (const [language, code, refusal, said] of [
    [
      "da",
      "service_validation_error",
      "no_custody",
      "Ikke gemt for Ida. Kun en forælder med forældremyndighed over barnet kan ændre dette i Aula.",
    ],
    [
      "en",
      "service_validation_error",
      "no_custody",
      "Not saved for Ida. Only a guardian with custody of the child can change this in Aula.",
    ],
    [
      "da",
      "not_allowed",
      "right_missing",
      "Ikke gemt for Ida. Dette login lader dig ikke planlægge, hvornår børnene kommer og går. Spørg den, det tilhører, eller ændr det, det deler.",
    ],
    [
      "en",
      "not_allowed",
      "right_missing",
      "Not saved for Ida. This login does not let you plan when the children come and go. Ask the person it belongs to, or change what it shares.",
    ],
    [
      "da",
      "home_assistant_error",
      "login_expired",
      "Ikke gemt for Ida. Login til Aula er udløbet. Log ind igen med MitID i Aula Connect.",
    ],
    [
      "en",
      "home_assistant_error",
      "login_expired",
      "Not saved for Ida. The login to Aula has expired. Log in again with MitID in Aula Connect.",
    ],
    [
      "en",
      "not_found",
      "child_not_found",
      "Not saved for Ida. Aula Connect no longer has this child through this login. Reload the page.",
    ],
  ] as const)
    it(`says ${refusal} in its own words, in ${language}`, async () => {
      const { card } = await presence({
        config: { children: [1001] },
        language,
        commands: commands({
          "aula_connect/plan/save": () => {
            throw wsError(
              code,
              "Not sent",
              refusal,
              refusal === "right_missing" ? { right: "presence_plans" } : undefined,
            );
          },
        }),
      });
      await tap(card, row(1001, TODAY));
      await write(card, "#kg-exit", "15:10");
      await save(card);
      expect(result(card)).toBe(said);
    });
});

describe("a name who collects", () => {
  it("is added again where it was never added, though the times were sent without it", async () => {
    let addFails = true;
    let saveFails = true;
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": () => {
          if (addFails) throw wsError("home_assistant_error", "Down");
          return { after_error: false };
        },
        "aula_connect/plan/save": () => {
          if (saveFails) throw wsError("home_assistant_error", "Down");
          return { after_error: false };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    addFails = false;
    saveFails = false;
    await choose(card, "Hentes af");
    await pickName(card, "Faster Ruth");
    await save(card);
    expect(sent(hass, "pickup/create")).toHaveLength(2);
    expect(sent(hass, "plan/save").at(-1)).toMatchObject({ exit_with: "Faster Ruth" });
  });

  it("is added once for each entry and name, never empty, and not again where it was added", async () => {
    let failFor: string | undefined = "entry-b";
    const oskar = { ...OSKAR, entry_id: "entry-b" };
    const { card, hass } = await presence({
      children: [IDA, oskar],
      commands: commands({
        "aula_connect/pickup/create": (message) => {
          if (message.entry_id === failFor) throw wsError("home_assistant_error", "Down");
          return { after_error: false };
        },
      }),
    });
    const records = recordsFor(hass.connection);
    records.set(pickedUpBy(IDA, "Faster Ruth"));
    records.set(pickedUpBy(oskar, "Onkel Bo"));
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await save(card);
    expect(sent(hass, "pickup/create")).toMatchObject([
      { entry_id: "entry-a", child_ids: [1001], name: "Faster Ruth" },
      { entry_id: "entry-b", child_ids: [1002], name: "Onkel Bo" },
    ]);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(result(card)).toContain("Ikke gemt for Ida: Idas tider blev ikke sendt.");
    failFor = undefined;
    await save(card);
    expect(sent(hass, "pickup/create").slice(2)).toMatchObject([
      { entry_id: "entry-b", child_ids: [1002], name: "Onkel Bo" },
    ]);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });
});

describe("a name who collects as the connection drops", () => {
  it("is not sent after the connection went, nor the times", async () => {
    const link: { hass?: FakeHass } = {};
    const oskar = { ...OSKAR, entry_id: "entry-b" };
    const { card, hass } = await presence({
      children: [IDA, oskar],
      commands: commands({
        "aula_connect/pickup/create": () => {
          present(link.hass).connection.emit("disconnected");
          return { after_error: false };
        },
      }),
    });
    link.hass = hass;
    const records = recordsFor(hass.connection);
    records.set(pickedUpBy(IDA, "Faster Ruth"));
    records.set(pickedUpBy(oskar, "Onkel Bo"));
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await save(card);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(recordsFor(hass.connection).get(OSKAR, TODAY)).toMatchObject({
      status: "notSent",
      reason: "stopped",
    });
    expect(status(hass, IDA)).toBe("notSent");
    expect(result(card)).toBe(
      "Faster Ruth er tilføjet som henteansvarlig for Ida. " +
        "Ikke gemt for Ida: forbindelsen til Home Assistant er afbrudt, så Idas tider blev ikke sendt. | " +
        "Onkel Bo blev ikke tilføjet for Oskar: forbindelsen til Home Assistant er afbrudt, så intet blev sendt.",
    );
  });

  it("says whether it may have gone, as the connection was lost or was already down", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": () => {
          throw lostCommand();
        },
        "aula_connect/unsettled/check": () => ({ result: "not_done" }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({
      status: "notSent",
      reason: "stopped",
    });
    expect(result(card)).toBe(
      "Forbindelsen til Home Assistant blev afbrudt, så det kan ikke ses, om Faster Ruth blev tilføjet for Ida. Ingen tider er sendt. Tjek igen",
    );
    await tap(card, "dialog .check-again button");
    await settled(card);
    recordsFor(hass.connection).delete(IDA, TODAY);
    await settled(card);
    hass.connection.connected = false;
    await pickName(card, "Moster Ane");
    await save(card);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({
      status: "notSent",
      reason: "stopped",
    });
    expect(result(card)).toBe(
      "Moster Ane blev ikke tilføjet for Ida: forbindelsen til Home Assistant er afbrudt, så intet blev sendt.",
    );
    expect(sent(hass, "pickup/create")).toHaveLength(1);
  });
});

describe("a name's add whose answer was lost, found done", () => {
  it("is said added once", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": () => {
          throw lostCommand();
        },
        "aula_connect/unsettled/check": () => ({ result: "done" }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(sent(hass, "unsettled/check")).toHaveLength(1);
    expect(result(card).split("Faster Ruth er tilføjet")).toHaveLength(2);
  });
});

describe("the times waiting for a name's add that may have gone", () => {
  async function lostAdd(found: "done" | "not_done") {
    const mounted = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": (message) => {
          if (message.name === "Faster Ruth") throw lostCommand();
          return { after_error: false };
        },
        "aula_connect/unsettled/check": () => ({ result: found }),
      }),
    });
    const { card } = mounted;
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    return mounted;
  }

  it("are not offered while the add is not settled, its Tjek igen shown", async () => {
    const { card, hass } = await lostAdd("not_done");
    expect(texts(card, "dialog .kg-held .check-again button")).toEqual(["Tjek igen"]);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).toBe("true");
    expect(texts(card, "#kg-save-note")).toEqual([
      "Kan gemmes, når det er tjekket, om Faster Ruth blev tilføjet.",
    ]);
    await pickName(card, "Moster Ane");
    await tap(card, "dialog .kg-save");
    await settled(card);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
  });

  it("are offered again with the add once it is found not done", async () => {
    const { card, hass } = await lostAdd("not_done");
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).toBe("false");
    await save(card);
    expect(sent(hass, "pickup/create")).toHaveLength(2);
  });

  it("go alone once the add is found done", async () => {
    const { card, hass } = await lostAdd("done");
    await tap(card, "dialog .check-again button");
    await settled(card);
    await save(card);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });
});

describe("the sheet's sickness", () => {
  it("offers only what the entries allow: a report or a message, and undoing a report sent to Aula", async () => {
    const sickToday = (route: string) => (child: Child) => {
      const day = todayOf(child);
      return { ...day, sick: { route, sick_today: true, since: TODAY, wrote_yesterday: false } };
    };
    const plans = allowing(["presence_plans"]);
    const { card } = await presence({ children: plans, today: sickToday("aula") });
    // Every child sick, the day that matters is the next; today is chosen on the switch.
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1001, TODAY));
    expect(all(card, "dialog .kg-sick-button")).toHaveLength(0);
    expect(texts(card, "dialog .kg-sick li")).toEqual([
      "IIda · Meldt syg i dag",
      "OOskar · Meldt syg i dag",
    ]);
    const writes = await presence({
      children: allowing(["presence_plans", "messages"]),
      today: sickToday("tabulex"),
    });
    await tap(writes.card, ".kg-segment", "I dag");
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
              sick: { route: "aula", sick_today: true, since: TODAY, wrote_yesterday: false },
            }
          : todayOf(child),
      commands: commands({
        "aula_connect/vacation_request/list": (message) =>
          message.child_id === 1002 ? REQUESTS : { vacation_requests: [] },
        "aula_connect/vacation/list": (message) =>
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
  it("is turned off, sends nothing on a tap, and says it waits for the connection", async () => {
    const { card, hass } = await presence({ tab: "pickup" });
    await tap(card, ".family-row .icon-button");
    hass.connection.emit("disconnected");
    await settled(card);
    const button = find(card, "dialog .filled-button.danger");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe("wait-connection-window");
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete")).toEqual([]);
    expect(texts(card, "dialog #wait-connection-window")).toEqual([
      "Kan ændres, når forbindelsen er tilbage.",
    ]);
    expect(texts(card, "dialog .alert, dialog [role='alert']")).toEqual([]);
  });
});

describe("the children's listing lost with the connection, as Home Assistant loses it", () => {
  it("is not said as Aula's error, and is listed again once the connection is back", async () => {
    let lose = true;
    const { card, hass } = await presence({
      setup: (hass) => {
        const answer = present(hass.callWS.getMockImplementation());
        hass.callWS.mockImplementation((message) => {
          if (message.type !== "aula_connect/child/subscribe" || !lose) return answer(message);
          lose = false;
          hass.connection.connected = false;
          return rejectedWith(lostCommand());
        });
      },
    });
    await settled(card);
    expect(root(card).textContent).not.toContain("Kunne ikke hente");
    hass.connection.emit("disconnected");
    await settled(card);
    hass.connection.connected = true;
    hass.connection.emit("ready");
    await settled(card);
    expect(all(card, row(1001, TODAY))).toHaveLength(1);
    expect(root(card).textContent).not.toContain("Kunne ikke hente");
  });
});

describe("Fravær opened while the connection is down", () => {
  it("says so in Danish, and reads again once the connection is back", async () => {
    const { card, hass } = await presence({
      config: { sick: true, vacation: true },
      commands: commands({
        "aula_connect/vacation/list": () => ({ vacations: [] }),
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
      }),
    });
    hass.connection.connected = false;
    hass.connection.emit("disconnected");
    await settled(card);
    await tap(card, "#kg-tab-absence");
    expect(root(card).textContent).toContain(
      "Kunne ikke hente fra Aula: forbindelsen til Home Assistant er afbrudt.",
    );
    expect(root(card).textContent).not.toContain("not connected");
    hass.connection.connected = true;
    hass.connection.emit("ready");
    await settled(card);
    await settled(card);
    expect(root(card).textContent).not.toContain("Kunne ikke hente");
  });
});
