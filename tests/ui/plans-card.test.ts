import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectPickupCard } from "../../src/cards/pickup-card.ts";
import { AulaConnectPlansCard } from "../../src/cards/plans-card.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, selection } from "../../src/core/selection.ts";
import type { Change, Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { GO_HOME_WITH, IDA_PICKUP, plansOf } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { after, checks, NOT_DONE, outcomes, UNKNOWN } from "./outcome-helpers.ts";

const PLANS = "aula-connect-plans-card";
const PICKUP = "aula-connect-pickup-card";
const OVERVIEW = "aula-connect-overview-card";
const [IDA, OSKAR] = CHILDREN as [Child, Child];

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/plans/subscribe": plansOf,
    "aula_connect/plan/save": () => ({ saved: true }),
    "aula_connect/plan/overlap": () => ({ overlap: null }),
    "aula_connect/plan/delete_repeat": () => ({ deleted: true }),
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

async function step(card: Card, selector: string): Promise<void> {
  present(root(card).querySelector<HTMLButtonElement>(selector)).click();
  await vi.advanceTimersByTimeAsync(0);
  await card.updateComplete;
}

function button(card: Card, label: string): HTMLButtonElement {
  return find(card, "dialog button", label);
}

const SAVE = "dialog .window-actions .filled-button";

async function setTime(card: Card, index: number, value: string): Promise<void> {
  const input = present(all(card, 'dialog input[type="time"]')[index]) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event("input"));
  await settled(card);
}
const AHEAD = '.nav-step[data-step="1"]';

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

describe("the Tider card", () => {
  it("shows each child's week, a line a day, a day that may not be planned saying why", async () => {
    const { card, hass } = await mount(PLANS, "thu-1000", { commands: commands() });
    expect(card).toBeInstanceOf(AulaConnectPlansCard);
    expect(new AulaConnectPlansCard().getCardSize()).toBe(8);
    expect(new AulaConnectPickupCard().getCardSize()).toBe(3);
    expect(texts(card, ".block-head")).toEqual(["Tider"]);
    expect(texts(card, ".plan-week")).toEqual(["Uge 44 · 26.–30. okt."]);
    expect(texts(card, ".plan-child")).toEqual(["IIda", "OOskar"]);
    expect(texts(card, ".plan-day").slice(0, 5)).toEqual([
      "Mandag 26. okt. Ingen tider Overstået",
      "Tirsdag 27. okt. Ingen tider Overstået",
      "Onsdag 28. okt. Ingen tider Overstået",
      "Torsdag 29. okt. Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17. dec.",
      "Fredag 30. okt. Kommer 08.15 · Selvbestemmer 14.00–15.00 · Fritidsaktivitet 13.00–14.00",
    ]);
    expect(all(card, "button.plan-day").map((row) => row.getAttribute("data-detail"))).toEqual([
      "plan|1001|2026-10-29",
      "plan|1001|2026-10-30",
      "plan|1002|2026-10-29",
      "plan|1002|2026-10-30",
    ]);
    expect(
      hass.connection.active
        .filter((item) => item.message.type === "aula_connect/plans/subscribe")
        .map((item) => [item.message.child_id, item.message.start, item.message.end]),
    ).toEqual([
      [1001, "2026-10-26", "2026-11-09"],
      [1002, "2026-10-26", "2026-11-09"],
    ]);
    expect(card.getCardSize()).toBeGreaterThan(0);
    expect((card as unknown as AulaConnectPlansCard).getGridOptions().columns).toBe("full");
  });

  it("never begins or ends a line of a day or of a name who may collect with a dot", async () => {
    const plans = await mount(PLANS, "thu-1000", { commands: commands() });
    const pickup = await mount(PICKUP, "thu-1000", { commands: commands() });
    const dotted = [
      ...all(plans.card, "button.plan-day .family-sub"),
      ...all(pickup.card, ".family-row .family-sub"),
    ]
      .map((sub) => sub.textContent)
      .filter((text) => text.includes("·"));
    expect(dotted).toHaveLength(6);
    for (const text of dotted) expect(text).not.toMatch(/ ·|· /u);
  });

  it("browses from this week up to a year ahead, subscribing for the weeks beyond the next apart", async () => {
    const { card, hass } = await mount(PLANS, "thu-1000", {
      commands: commands(),
      config: { children: [1001] },
    });
    const BACK = '.nav-step[data-step="-1"]';
    expect(find(card, BACK).disabled).toBe(true);
    expect(all(card, ".nav-today")).toHaveLength(0);
    await step(card, AHEAD);
    expect(texts(card, ".plan-week")).toEqual(["Uge 45 · 2.–6. nov."]);
    expect(texts(card, ".plan-day")[2]).toBe("Onsdag 4. nov. Ingen tider Lukket");
    await step(card, AHEAD);
    expect(texts(card, ".plan-week")).toEqual(["Uge 46 · 9.–13. nov."]);
    expect(location.search).toBe("?uge=2026-W46");
    expect(
      hass.connection.active
        .filter((item) => item.message.type === "aula_connect/plans/subscribe")
        .map((item) => item.message.start),
    ).toEqual(["2026-10-26", "2026-11-09"]);
    await step(card, ".nav-today");
    expect(texts(card, ".plan-week")).toEqual(["Uge 44 · 26.–30. okt."]);
    unmountAll();
    history.replaceState(null, "", "?uge=2027-W43");
    const { card: far } = await mount(PLANS, "thu-1000", {
      commands: commands(),
      config: { children: [1001] },
    });
    expect(texts(far, ".plan-week")).toEqual(["Uge 43 · 25.–29. okt."]);
    expect(find(far, AHEAD).disabled).toBe(true);
    expect(texts(far, ".plan-day")[4]).toBe("Fredag 29. okt. Ingen tider Mere end et år frem");
    await step(far, AHEAD);
    expect(texts(far, ".plan-week")).toEqual(["Uge 43 · 25.–29. okt."]);
    await step(far, BACK);
    expect(texts(far, ".plan-week")).toEqual(["Uge 42 · 18.–22. okt."]);
  });

  it("goes back to this week after ten minutes without a touch", async () => {
    const { card } = await mount(PLANS, "thu-1000", { commands: commands() });
    await step(card, '.nav-step[data-step="1"]');
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await card.updateComplete;
    expect(texts(card, ".plan-week")).toEqual(["Uge 44 · 26.–30. okt."]);
  });

  it("waits for the plans, and says why Aula Connect would not give them", async () => {
    const { card } = await mount(PLANS, "thu-1000", {
      commands: commands({ "aula_connect/plans/subscribe": () => undefined }),
      config: { children: [1001] },
    });
    expect(all(card, '[role="status"]')).toHaveLength(1);
    unmountAll();
    forget();
    const { card: refused } = await mount(PLANS, "thu-1000", {
      config: { children: [1001] },
      setup: (hass) => {
        hass.connection.feeds = {
          "aula_connect/plans/subscribe": () => {
            throw wsError("not_found", "Child not found");
          },
        };
      },
    });
    expect(all(refused, ".alert")).toHaveLength(1);
  });

  it("keeps the plans that came beside the error of their renewal", async () => {
    const { card, hass } = await mount(PLANS, "thu-1000", {
      commands: commands(),
      config: { children: [1001] },
    });
    hass.connection.feeds = {
      "aula_connect/plans/subscribe": () => {
        throw wsError("home_assistant_error", "Aula is down");
      },
    };
    hass.connection.last("aula_connect/plans/subscribe").callback({ ended: true });
    await settled(card);
    expect(all(card, ".alert")).toHaveLength(1);
    expect(texts(card, ".plan-day")).toHaveLength(5);
  });

  it("offers no day to plan without the right, nor without custody, which it says", async () => {
    const { card } = await mount(PLANS, "thu-1000", {
      commands: commands(),
      children: allowing(["vacations"]),
    });
    expect(all(card, "button.plan-day")).toHaveLength(0);
    expect(all(card, ".window-note")).toHaveLength(0);
    unmountAll();
    forget();
    const { card: noCustody } = await mount(PLANS, "thu-1000", {
      commands: commands({
        "aula_connect/plans/subscribe": (message) => ({ ...plansOf(message), custody: false }),
      }),
      config: { children: [1001] },
    });
    expect(all(noCustody, "button.plan-day")).toHaveLength(0);
    expect(texts(noCustody, ".window-note")).toEqual([
      "Kun en forælder med forældremyndighed kan planlægge tiderne.",
    ]);
  });
});

describe("the window that plans a day", () => {
  async function open(day: string, overrides: Commands = {}, children = CHILDREN) {
    const mounted = await mount(PLANS, "thu-1000", {
      commands: commands(overrides),
      children,
    });
    if (!texts(mounted.card, ".plan-day").some((row) => row.startsWith(day)))
      await step(mounted.card, AHEAD);
    await tap(mounted.card, ".plan-day", day);
    return mounted;
  }

  it("plans a day with no times, its one button naming it, and closes once it is saved", async () => {
    const { card, hass } = await open("Fredag 30. okt.", {}, CHILDREN);
    // Friday's plan is Ida's; Oskar's Friday has none.
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="plan|1002|2026-10-30"]');
    expect(windowText(card)).toContain("Tider for Oskar");
    expect(texts(card, "dialog .field-label")).toEqual([
      "Hentetype",
      "Kommer kl.",
      "Bemærkninger",
      "Gentag",
    ]);
    expect(button(card, "Gem tider for Oskar").disabled).toBe(true);
    expect(windowText(card)).toContain("Vælg, hvordan Oskar kommer hjem.");
    await tap(card, "dialog .choice", "Send hjem");
    await type(card, 'dialog input[type="time"]', "07:45");
    await type(card, "dialog textarea", "Har madpakke med");
    expect(windowText(card)).toContain("16 af 250 tegn");
    await tap(card, SAVE);
    expect(sent(hass, "plan/save")).toEqual([
      {
        type: "aula_connect/plan/save",
        entry_id: "entry-a",
        child_id: 1002,
        date: "2026-10-30",
        exit_type: "send_home",
        entry: "07:45",
        exit: null,
        exit_with: null,
        self_decider_start: null,
        self_decider_end: null,
        comment: "Har madpakke med",
        spare_time: null,
        repeat: "never",
        repeat_to: null,
      },
    ]);
    expect(sent(hass, "plan/overlap")).toEqual([]);
    expect(windowText(card)).toContain("Tiderne er gemt.");
    expect(selection().senders.get(1002)).toBe("entry-a");
    await tap(card, "dialog .filled-button", "Færdig");
    expect(root(card).querySelector("dialog")).toBeNull();
  });

  it("asks a day of a series whether it changes the day alone, and keeps the series' end for it", async () => {
    const { card, hass } = await open("Torsdag 29. okt.");
    expect(windowText(card)).toContain("Torsdag 29. okt. er en del af en gentagelse");
    expect(texts(card, "dialog .field-label")).toEqual([
      "Torsdag 29. okt. er en del af en gentagelse",
    ]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .choice", "Ret kun denne dag");
    expect(texts(card, "dialog .field-label")).not.toContain("Gentag");
    await type(card, 'dialog input[type="time"]:nth-of-type(1)', "08:30");
    await tap(card, SAVE);
    expect(sent(hass, "plan/save")[0]).toMatchObject({
      date: "2026-10-29",
      exit_type: "picked_up_by",
      exit_with: "Lise Testesen (Mor)",
      comment: "Tager cyklen med",
      repeat: "never",
      repeat_to: "2026-12-17",
    });
  });

  it("says before the tap what a repeat changed overwrites, and names the day on its button", async () => {
    const overlap = vi.fn((message: Record<string, unknown>) => ({
      overlap:
        message.repeat_to === null
          ? { start: "2026-11-12", end: null }
          : { start: "2026-10-01", end: "2026-11-26" },
    }));
    const { card, hass } = await open("Torsdag 29. okt.", { "aula_connect/plan/overlap": overlap });
    await tap(card, "dialog .choice", "Ret hele serien fra denne dag");
    expect(windowText(card)).toContain("Gentages ugentligt fra uge 44");
    // The series' own repeat is not asked of again.
    expect(overlap).not.toHaveBeenCalled();
    await tap(card, "dialog .choice", "Hver anden uge");
    expect(windowText(card)).toContain("Gentages i lige uger fra uge 44");
    expect(overlap).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "aula_connect/plan/overlap",
        date: "2026-10-29",
        repeat: "every_2_weeks",
        repeat_to: "2026-12-17",
      }),
    );
    expect(windowText(card)).toContain(
      "Gentagelsen overlapper tider, der er gemt før (1. okt. – 26. nov.). Gemmer du, overskrives de.",
    );
    expect(find(card, SAVE).textContent.trim()).toBe("Gem og overskriv tider fra 29. okt.");
    await type(card, 'dialog input[type="date"]', "");
    expect(windowText(card)).toContain("fra 12. nov. uden slutdato");
    expect(find(card, SAVE).textContent.trim()).toBe("Gem og overskriv tider fra 12. nov.");
    await tap(card, SAVE);
    expect(sent(hass, "plan/save")[0]).toMatchObject({ repeat: "every_2_weeks", repeat_to: null });
  });

  it("holds the button while the overlap is asked, and asks again after it failed", async () => {
    let fail = true;
    let answer: (value: unknown) => void = () => undefined;
    const { card } = await open("Mandag 2. nov.", {
      "aula_connect/plan/overlap": () => {
        if (fail) throw wsError("home_assistant_error", "Aula is down");
        return new Promise((resolve) => {
          answer = resolve;
        });
      },
    });
    await tap(card, "dialog .choice", "Send hjem");
    await tap(card, "dialog .choice", "Hver anden uge");
    expect(windowText(card)).toContain("Gentages i ulige uger fra uge 45");
    expect(windowText(card)).toContain(
      "Kunne ikke se, om gentagelsen overlapper tider, der er gemt før.",
    );
    expect(find(card, SAVE).disabled).toBe(true);
    fail = false;
    await tap(card, "dialog .text-button", "Prøv igen");
    expect(windowText(card)).toContain("Ser efter tider, der er gemt før…");
    expect(find(card, SAVE).disabled).toBe(true);
    answer({ overlap: null });
    await settled(card);
    expect(find(card, SAVE).disabled).toBe(false);
    expect(find(card, SAVE).textContent.trim()).toBe("Gem tider for Ida");
  });

  it("says why it cannot be saved yet, as Aula checks it", async () => {
    const { card } = await open("Mandag 2. nov.");
    await tap(card, "dialog .choice", "Send hjem");
    for (const [index, value, says] of [
      [0, "", "Skriv, hvornår Ida kommer."],
      [0, "17:00", "Kommer skal være før går."],
      [1, "", "Skriv, hvornår Ida går."],
    ] as const) {
      await setTime(card, index, value);
      expect(windowText(card)).toContain(says);
      expect(find(card, SAVE).disabled).toBe(true);
    }
    await tap(card, "dialog .choice", "Selvbestemmer");
    expect(texts(card, "dialog .field-label")).toContain("Fra klokken");
    expect(texts(card, "dialog .field-label")).not.toContain("Går kl.");
    expect(windowText(card)).toContain("Kommer skal være før fra klokken.");
    await setTime(card, 0, "08:00");
    await setTime(card, 2, "14:00");
    expect(windowText(card)).toContain("Til klokken skal være efter fra klokken.");
    await setTime(card, 1, "13:00");
    await tap(card, "dialog .choice", "Skal sendes til fritidsaktivitet");
    expect(windowText(card)).toContain("Aktiviteten skal slutte, efter den begynder.");
    await setTime(card, 3, "12:00");
    await setTime(card, 4, "13:00");
    await type(card, "#plan-spare-comment", "Svømning");
    await tap(card, "dialog .choice", "Hver uge");
    await type(card, 'dialog input[type="date"]', "2026-11-01");
    expect(windowText(card)).toContain("Slutdatoen kan ikke være før dagen.");
    await type(card, 'dialog input[type="date"]', "2026-12-01");
    expect(find(card, SAVE).disabled).toBe(false);
    await tap(card, "dialog .choice", "Skal sendes til fritidsaktivitet");
    await tap(card, "dialog .choice", "Gå hjem med");
    await setTime(card, 1, "16:00");
    expect(windowText(card)).toContain("Vælg, hvem Ida går hjem med.");
    await tap(card, "dialog .choice", "Hentes af");
    expect(windowText(card)).toContain("Vælg, hvem der henter Ida.");
    await type(card, "dialog .plan-name", "A");
    expect(windowText(card)).toContain("Et navn skal have 2 til 100 tegn.");
  });

  it("saves a name typed for who collects the child first, once, and offers the rest again", async () => {
    let fail = true;
    const { card, hass } = await open("Mandag 2. nov.", {
      "aula_connect/plan/save": () => {
        if (fail) throw wsError("home_assistant_error", "Timeout");
        return { saved: true };
      },
    });
    await tap(card, "dialog .choice", "Hentes af");
    expect(texts(card, "dialog .field-label")).toEqual(
      [
        "Hentetype",
        "Kommer kl.",
        "Går kl.",
        "Forældre",
        "Andre",
        "Eller skriv et navn",
        "Bemærkninger",
        "Skal sendes til fritidsaktivitet",
        "Gentag",
      ].filter((label) => label !== "Skal sendes til fritidsaktivitet"),
    );
    await tap(card, "dialog .choice", "Mormor Grethe");
    expect(find(card, "dialog .choice", "Mormor Grethe").getAttribute("aria-pressed")).toBe("true");
    await type(card, "dialog .plan-name", " Moster Ane ");
    expect(find(card, "dialog .choice", "Mormor Grethe").getAttribute("aria-pressed")).toBe(
      "false",
    );
    await tap(card, SAVE);
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu. Prøv igen senere.");
    expect(windowText(card)).toContain("Moster Ane er gemt som henteansvarlig.");
    expect(find(card, "dialog .plan-name", undefined, HTMLInputElement).disabled).toBe(true);
    fail = false;
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add")).toEqual([
      {
        type: "aula_connect/pickup/add",
        entry_id: "entry-a",
        child_ids: [1001],
        name: "Moster Ane",
      },
    ]);
    expect(sent(hass, "plan/save").map((message) => message.exit_with)).toEqual([
      "Moster Ane",
      "Moster Ane",
    ]);
    expect(windowText(card)).toContain("Tiderne er gemt.");
  });

  it("does not save a name typed again where it is listed already", async () => {
    const { card, hass } = await open("Mandag 2. nov.");
    await tap(card, "dialog .choice", "Hentes af");
    await tap(card, "dialog .choice", "Lise Testesen (Mor)");
    await type(card, "dialog .plan-name", "mormor grethe");
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add")).toEqual([]);
    expect(sent(hass, "plan/save")[0]?.exit_with).toBe("mormor grethe");
  });

  it("keeps a name the plan has that is no longer listed", async () => {
    const { card } = await open("Torsdag 29. okt.", {
      "aula_connect/plans/subscribe": (message) => {
        const data = plansOf(message);
        return {
          ...data,
          pickup: { parents: [{ name: "Lise Testesen", relation: "" }], others: [] },
        };
      },
    });
    await tap(card, "dialog .choice", "Ret kun denne dag");
    expect(texts(card, "dialog .choice")).toContain("Lise Testesen (Mor)");
    expect(texts(card, "dialog .choice")).toContain("Lise Testesen");
    expect(texts(card, ".plan-day")).toContain(
      "Torsdag 29. okt. Kommer 08.00 · Hentes 15.30 af Lise Testesen (Mor) · hver uge til 17. dec.",
    );
    // A name chosen of those listed is no other's; with none added, there are no others.
    await tap(card, "dialog .detail-close");
    await step(card, AHEAD);
    await tap(card, ".plan-day", "Mandag 2. nov.");
    await tap(card, "dialog .choice", "Hentes af");
    expect(texts(card, "dialog .field-label")).not.toContain("Andre");
    await tap(card, "dialog .choice", "Lise Testesen");
    await tap(card, SAVE);
    expect(windowText(card)).toContain("Tiderne er gemt.");
  });

  it("asks when the child leaves alone, where the institution lets the family set only that", async () => {
    const { card, hass } = await open("Mandag 2. nov.", {
      "aula_connect/plans/subscribe": (message) => ({
        ...plansOf(message),
        fields: { entry: false, exit: true, spare_time: false },
        pickup: { parents: [], others: [{ id: 501, name: "Mormor Grethe" }] },
      }),
    });
    await tap(card, "dialog .choice", "Hentes af");
    expect(texts(card, "dialog .field-label")).toEqual([
      "Hentetype",
      "Går kl.",
      "Andre",
      "Eller skriv et navn",
      "Bemærkninger",
      "Gentag",
    ]);
    await tap(card, "dialog .choice", "Mormor Grethe");
    await tap(card, SAVE);
    expect(sent(hass, "plan/save")[0]).toMatchObject({ entry: null, exit: "16:00" });
  });

  it("asks whom the child may go home with only once it is chosen, and again after it failed", async () => {
    let answer: (value: unknown) => void = () => undefined;
    let fail = false;
    const list = vi.fn(() => {
      if (fail) throw wsError("home_assistant_error", "Aula is down");
      return new Promise((resolve) => {
        answer = resolve;
      });
    });
    const { card, hass } = await open("Mandag 2. nov.", { "aula_connect/go_home_with": list });
    expect(list).not.toHaveBeenCalled();
    await tap(card, "dialog .choice", "Gå hjem med");
    expect(windowText(card)).toContain("Henter børnene…");
    answer(GO_HOME_WITH);
    await settled(card);
    await tap(card, "dialog .choice", "Alma Jensen (3.B)");
    await tap(card, "dialog .choice", "Viggo Holm");
    await tap(card, SAVE);
    expect(sent(hass, "plan/save")[0]).toMatchObject({
      exit_type: "go_home_with",
      exit: "16:00",
      exit_with: "Viggo Holm",
    });
    expect(list).toHaveBeenCalledOnce();
    await tap(card, "dialog .filled-button", "Færdig");
    fail = true;
    await tap(card, ".plan-day", "Fredag 6. nov.");
    await tap(card, "dialog .choice", "Gå hjem med");
    expect(windowText(card)).toContain("Børnene kunne ikke hentes.");
    fail = false;
    list.mockImplementation(() => Promise.resolve({ children: [] }));
    await tap(card, "dialog .text-button", "Prøv igen");
    expect(windowText(card)).toContain("Aula viser ingen børn at gå hjem med.");
  });

  it("offers whom the plan goes home with though Aula no longer lists the child", async () => {
    const { card } = await open("Torsdag 29. okt.", {
      "aula_connect/plans/subscribe": (message) => {
        const data = plansOf(message);
        const days = (data.days as { plan: unknown }[]).map((item) =>
          item.plan === null
            ? item
            : {
                ...item,
                plan: {
                  ...(item.plan as object),
                  type: "go_home_with",
                  exit_with: "Bo Berg (2.A)",
                },
              },
        );
        return { ...data, days };
      },
    });
    expect(texts(card, ".plan-day")).toContain(
      "Torsdag 29. okt. Kommer 08.00 · Går hjem med Bo Berg (2.A) 15.30 · hver uge til 17. dec.",
    );
    await tap(card, "dialog .choice", "Ret kun denne dag");
    await settled(card);
    expect(texts(card, "dialog .choice")).toContain("Bo Berg (2.A)");
    expect(find(card, "dialog .choice", "Bo Berg (2.A)").getAttribute("aria-pressed")).toBe("true");
  });

  it("deletes a series from the day in a window of its own, offering it again where it failed", async () => {
    let fail = true;
    const { card, hass } = await open("Torsdag 29. okt.", {
      "aula_connect/plan/delete_repeat": () => {
        if (fail) throw wsError("home_assistant_error", "Timeout");
        return { deleted: true };
      },
    });
    await tap(card, "dialog .text-button.danger");
    expect(windowText(card)).toContain("Tiderne for Ida slettes fra 29. okt. til 17. dec.");
    await tap(card, "dialog .filled-button.danger");
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu. Prøv igen senere.");
    fail = false;
    await tap(card, "dialog .filled-button.danger");
    expect(sent(hass, "plan/delete_repeat")).toEqual([
      expect.objectContaining({
        entry_id: "entry-a",
        child_id: 1001,
        plan_id: 11,
        date: "2026-10-29",
      }),
      expect.objectContaining({ plan_id: 11 }),
    ]);
    expect(windowText(card)).toContain("Gentagelsen er slettet.");
    await tap(card, "dialog .filled-button", "Færdig");
    expect(document.activeElement).toBe(card);
  });

  it("says a series with no end is deleted from the day on", async () => {
    const { card } = await open("Torsdag 29. okt.", {
      "aula_connect/plans/subscribe": (message) => {
        const data = plansOf(message);
        const days = (data.days as { plan: unknown }[]).map((item) =>
          item.plan === null
            ? item
            : { ...item, plan: { ...(item.plan as object), repeat_to: null } },
        );
        return { ...data, days };
      },
    });
    await tap(card, "dialog .text-button.danger");
    expect(windowText(card)).toContain("Tiderne for Ida slettes fra 29. okt. og frem.");
  });

  it("asks only the times the institution lets the family set", async () => {
    const { card, hass } = await mount(PLANS, "thu-1000", {
      commands: commands({
        "aula_connect/plans/subscribe": (message) => ({
          ...plansOf(message),
          types: [],
          fields: { entry: false, exit: false, spare_time: false },
        }),
      }),
      config: { children: [1001] },
    });
    await tap(card, ".plan-day", "Fredag 30. okt.");
    expect(texts(card, "dialog .field-label")).toEqual([
      "Fra klokken",
      "Til klokken",
      "Bemærkninger",
      "Gentag",
    ]);
    await tap(card, SAVE);
    expect(sent(hass, "plan/save")[0]).toMatchObject({
      exit_type: "self_decider",
      entry: null,
      exit: null,
      spare_time: null,
    });
  });
});

describe("the lines of a day", () => {
  it("say each kind of going home, and what is not told", async () => {
    const plan = (fields: Record<string, unknown>) => ({
      id: null,
      type: null,
      entry: null,
      exit: null,
      exit_with: null,
      self_decider_start: null,
      self_decider_end: null,
      comment: null,
      spare_time: null,
      repeat: "never",
      repeat_from: null,
      repeat_to: null,
      default_entry: false,
      default_exit: false,
      outside_opening_hours: false,
      ...fields,
    });
    const plans = [
      plan({ type: "picked_up_by", exit_with: "Lise Testesen" }),
      plan({ type: "picked_up_by", exit: "15:00" }),
      plan({
        type: "picked_up_by",
        exit_with: "Peter Testesen (Far)",
        exit: "14:00",
        repeat: "every_2_weeks",
      }),
      plan({ type: "self_decider", outside_opening_hours: true }),
      plan({
        type: "send_home",
        exit: "14:30",
        repeat: "every_2_weeks",
        repeat_from: "2026-11-09",
      }),
    ];
    const { card } = await mount(PLANS, "thu-1000", {
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plans/subscribe": (message) => {
          const data = plansOf(message);
          const days = (data.days as { date: string }[]).map((item, index) => ({
            ...item,
            plan: index >= 5 ? plans[index - 5] : null,
            locked: null,
          }));
          const pickup = { parents: [{ name: "Lise Testesen", relation: "" }], others: [] };
          return {
            ...data,
            days,
            pickup: { ...pickup, parents: [...IDA_PICKUP.parents.slice(1), ...pickup.parents] },
          };
        },
      }),
    });
    await step(card, '.nav-step[data-step="1"]');
    expect(texts(card, ".plan-day .family-sub")).toEqual([
      "Hentes af Lise Testesen",
      "Går 15.00",
      "Hentes 14.00 af Far · i ulige uger",
      "Selvbestemmer · Uden for åbningstiden",
      "Sendes hjem 14.30 · i ulige uger",
    ]);
    const leave = plan({ type: "send_home" });
    unmountAll();
    history.replaceState(null, "", location.pathname);
    const { card: plain } = await mount(PLANS, "thu-1000", {
      config: { children: [1002] },
      commands: commands({
        "aula_connect/plans/subscribe": (message) => {
          const data = plansOf(message);
          const days = (data.days as { date: string }[]).map((item, index) => ({
            ...item,
            plan:
              index === 3
                ? leave
                : index === 4
                  ? plan({ type: "picked_up_by", repeat: "every_2_weeks" })
                  : index === 2
                    ? plan({ exit: "15:00", spare_time: null })
                    : index === 1
                      ? plan({})
                      : plan({ type: "go_home_with" }),
          }));
          return { ...data, days };
        },
      }),
    });
    expect(texts(plain, ".plan-day .family-sub")).toEqual([
      "Gå hjem med",
      "",
      "Går 15.00",
      "Send hjem",
      "Hentes af · i lige uger",
    ]);
  });
});

describe("the Henteansvarlige card", () => {
  it("lists who may collect each child, the parents first, and a name added with its Slet", async () => {
    const { card } = await mount(PICKUP, "thu-1000", { commands: commands() });
    expect(card).toBeInstanceOf(AulaConnectPickupCard);
    expect((card as unknown as AulaConnectPickupCard).getGridOptions().columns).toBe("full");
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
    const { card, hass } = await mount(PICKUP, "thu-1000", {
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
    const { card, hass } = await mount(PICKUP, "thu-1000", {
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
    const { card, hass } = await mount(PICKUP, "thu-1000", {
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
    const { card } = await mount(PICKUP, "thu-1000", {
      commands: commands(),
      children: allowing(["vacations"]),
    });
    expect(all(card, ".icon-button")).toHaveLength(0);
    expect(all(card, ".window-actions")).toHaveLength(0);
    unmountAll();
    forget();
    const { card: waiting } = await mount(PICKUP, "thu-1000", {
      commands: commands({ "aula_connect/plans/subscribe": () => undefined }),
    });
    expect(all(waiting, '[role="status"]')).toHaveLength(1);
    unmountAll();
    forget();
    const { card: none } = await mount(PICKUP, "thu-1000", {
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
    const { card: refused } = await mount(PICKUP, "thu-1000", {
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

describe("the overview's line of the day that matters", () => {
  it("says how the child goes home, with Ret where it may be planned", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: commands(),
    });
    expect(texts(card, ".ov-plan")).toEqual(["Hentes 15.30 af Mor Ret"]);
    await tap(card, ".ov-plan .pack-edit");
    expect(windowText(card)).toContain("Tider for Ida");
    await tap(card, "dialog .choice", "Ret kun denne dag");
    await tap(card, SAVE);
    expect(sent(hass, "plan/save")).toHaveLength(1);
    unmountAll();
    forget();
    const { card: columns } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: commands(),
      children: allowing(["vacations"]),
      setup: () => {
        window.localStorage.setItem("aula-connect-card", JSON.stringify({ look: "columns" }));
        reloadSelection();
      },
    });
    expect(texts(columns, ".ov-plan")).toEqual(["Hentes 15.30 af Mor"]);
  });

  it("says when the child comes where nothing tells how it goes, and nothing without a plan", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/plans/subscribe": (message) => {
          const data = plansOf(message);
          const days = (data.days as { date: string; plan: unknown }[]).map((item) =>
            item.date === "2026-10-29" && item.plan !== null
              ? { ...item, plan: { ...(item.plan as object), type: null, exit: null } }
              : item.date === "2026-10-29"
                ? {
                    ...item,
                    plan: {
                      ...(
                        plansOf({ child_id: 1001, start: "2026-10-29", end: "2026-10-30" })
                          .days as { plan: object }[]
                      )[0]?.plan,
                      type: null,
                      exit: null,
                      entry: null,
                    },
                  }
                : item,
          );
          return { ...data, days };
        },
      }),
    });
    expect(texts(card, ".ov-plan")).toEqual(["Kommer 08.00 Ret"]);
  });
});

describe("a plan or a name Aula answered with an error", () => {
  async function open(day: string, overrides: Commands = {}) {
    const mounted = await mount(PLANS, "thu-1000", { commands: commands(overrides) });
    if (!texts(mounted.card, ".plan-day").some((row) => row.startsWith(day)))
      await step(mounted.card, AHEAD);
    await tap(mounted.card, ".plan-day", day);
    return mounted;
  }

  async function sendHome(card: Card): Promise<void> {
    await tap(card, "dialog .choice", "Send hjem");
    await type(card, 'dialog input[type="time"]', "07:45");
    await tap(card, SAVE);
  }

  it("reads a plan back where it cannot be seen whether it was saved, and saves it again on a tap", async () => {
    const { card, hass } = await open("Mandag 2. nov.", {
      "aula_connect/plan/save": outcomes(["unknown", "after"], { saved: true }),
      "aula_connect/check": checks(["unknown", "not_done"]),
    });
    await sendHome(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, SAVE).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    const [save] = sent(hass, "plan/save") as [Record<string, unknown>];
    expect(sent(hass, "check")).toEqual([
      { ...save, type: "aula_connect/check", change: "plan/save" },
      { ...save, type: "aula_connect/check", change: "plan/save" },
    ]);
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    await tap(card, SAVE);
    expect(sent(hass, "plan/save")).toHaveLength(2);
    expect(windowText(card)).toContain("Tiderne er gemt.");
    expect(texts(card, "dialog .after-error")).toEqual([after("tiderne er gemt")]);
  });

  it("takes a plan found saved on reading back as saved", async () => {
    const { card, hass } = await open("Mandag 2. nov.", {
      "aula_connect/plan/save": outcomes(["unknown"]),
      "aula_connect/check": checks(["done"]),
    });
    await sendHome(card);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "plan/save")).toHaveLength(1);
    expect(windowText(card)).toContain("Tiderne er gemt.");
    expect(texts(card, "dialog .after-error")).toEqual([after("tiderne er gemt")]);
  });

  it("takes a name found saved on reading back as saved, and saves only the plan on the next tap", async () => {
    const { card, hass } = await open("Mandag 2. nov.", {
      "aula_connect/pickup/add": outcomes(["unknown"]),
      "aula_connect/check": checks(["done"]),
    });
    await tap(card, "dialog .choice", "Hentes af");
    await type(card, "dialog .plan-name", "Moster Ane");
    await tap(card, SAVE);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "check")).toEqual([
      {
        type: "aula_connect/check",
        change: "pickup/add",
        entry_id: "entry-a",
        child_ids: [1001],
        name: "Moster Ane",
      },
    ]);
    expect(windowText(card)).toContain("Moster Ane er gemt som henteansvarlig.");
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(windowText(card)).not.toContain("Tiderne er gemt.");
    await tap(card, SAVE);
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(1);
    expect(windowText(card)).toContain("Tiderne er gemt.");
    expect(all(card, "dialog .after-error")).toEqual([]);
  });

  it("reads a series' deletion back, and takes it found done as done", async () => {
    const { card, hass } = await open("Torsdag 29. okt.", {
      "aula_connect/plan/delete_repeat": outcomes(["unknown"]),
      "aula_connect/check": checks(["done"]),
    });
    await tap(card, "dialog .text-button.danger");
    await tap(card, "dialog .filled-button.danger");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .filled-button.danger").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass, "check")).toEqual([
      expect.objectContaining({ change: "plan/delete_repeat", plan_id: 11, date: "2026-10-29" }),
    ]);
    expect(sent(hass, "plan/delete_repeat")).toHaveLength(1);
    expect(windowText(card)).toContain("Gentagelsen er slettet.");
    expect(texts(card, "dialog .after-error")).toEqual([after("gentagelsen er slettet")]);
  });

  it("reads a name added back, and adds it through the rest on a tap", async () => {
    const children = [IDA, { ...OSKAR, entry_id: "entry-b", guardian: "Peter Testesen" }];
    const added = outcomes(["unknown"]);
    const { card, hass } = await mount(PICKUP, "thu-1000", {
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
    const { card, hass } = await mount(PICKUP, "thu-1000", {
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
    const { card, hass } = await mount(PICKUP, "thu-1000", {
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
