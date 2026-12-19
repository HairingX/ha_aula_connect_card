import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectPresenceCard } from "../../src/cards/presence-card.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import { recordsFor, SAY_MS } from "../../src/ui/records.ts";
import type { Change, Child } from "../../src/core/types.ts";
import { wsError, type FakeHass } from "../fake-hass.ts";
import { withRequestsListed } from "../fixtures/days.ts";
import { REQUESTS, todayOf, VACATIONS } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, windowText } from "./family-helpers.ts";
import { after, checks, LOST, NOT_DONE, outcomes, UNKNOWN } from "./outcome-helpers.ts";

const PRESENCE = "aula-connect-presence-card";

function mountAbsence(scenario: string, options: MountOptions = {}): ReturnType<typeof mount> {
  return mount(PRESENCE, scenario, {
    ...options,
    tab: "absence",
    config: { ...options.config },
  });
}
const [, OSKAR] = CHILDREN as [Child, Child];

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

/** Oskar's requests and vacations; Ida has none. */
function commands(overrides: Commands = {}): Commands {
  return withRequestsListed({
    "aula_connect/vacation_request/list": (message) =>
      message.child_id === OSKAR.child_id ? REQUESTS : { vacation_requests: [] },
    "aula_connect/vacation/list": (message) =>
      message.child_id === OSKAR.child_id ? VACATIONS : { vacations: [] },
    "aula_connect/sick/undo": () => ({ route: "aula" }),
    "aula_connect/vacation_request/answer": () => null,
    "aula_connect/vacation/delete": () => null,
    ...overrides,
  });
}

/** Each child's day, Oskar reported sick today as `sick` says. */
function sickOskar(sick: Record<string, unknown> = {}) {
  return (child: Child): Record<string, unknown> => ({
    ...todayOf(child),
    sick: {
      route: "aula",
      sick_today: child.child_id === OSKAR.child_id,
      since: null,
      wrote_yesterday: false,
      ...sick,
    },
  });
}

function allowing(allowed: readonly Change[]): Child[] {
  return CHILDREN.map((child) => ({ ...child, allowed }));
}

function sent(calls: readonly (readonly unknown[])[], kind: string): unknown[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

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
  vi.useRealTimers();
  vi.restoreAllMocks();
  await new Promise((resolve) => setImmediate(resolve));
});

describe("the Fravær card", () => {
  it("has the two ways in, the requests awaiting an answer, who is away, and those answered", async () => {
    const { card } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands(),
    });
    expect(card).toBeInstanceOf(AulaConnectPresenceCard);
    expect(texts(card, ".absence-actions button")).toEqual(["Meld syg", "Meld ferie/fri"]);
    expect(texts(card, ".family-head")).toEqual(["Mangler svar", "I dag og frem"]);
    expect(texts(card, ".family-title")).toEqual([
      "Juleferie",
      "Oskar er meldt syg i dag",
      "29.–30. oktober",
      "21.–23. december",
      "16. februar",
      "Ferien: 15.–16. feb.",
    ]);
    expect(texts(card, ".family-row .label.warning")).toEqual(["Svar"]);
    expect(texts(card, ".family-row .text-button")).toEqual(["Fortryd"]);
    expect(texts(card, ".family-fold summary")).toEqual(["Besvarede (1)"]);
    expect(all(card, ".off")).toEqual([]);
  });

  it("opens the sick window with every child and none chosen, and the vacation window", async () => {
    const { card } = await mountAbsence("thu-1000", { today: todayOf, commands: commands() });
    await tap(card, '.absence-actions [data-detail="sick"]');
    expect(texts(card, "dialog .face-choice span:not(.face)")).toEqual(["Ida", "Oskar"]);
    expect(all(card, 'dialog .face-choice[aria-pressed="true"]')).toEqual([]);
    await tap(card, "dialog .text-button", "Annullér");
    await tap(card, '.absence-actions [data-detail="vacation-add"]');
    expect(windowText(card)).toContain("Meld ferie/fri");
  });

  it("says since when a child has been ill, and offers no taking back that cannot be done", async () => {
    const { card } = await mountAbsence("thu-1000", {
      today: sickOskar({ route: "tabulex", since: "2026-10-27" }),
      commands: commands(),
    });
    expect(texts(card, ".family-sub")).toContain("Syg siden tirsdag 27. oktober");
    expect(all(card, ".family-row .text-button")).toEqual([]);
    expect(texts(card, ".family-row .label.warning")).toContain("Meldt syg i dag");
  });

  describe("still_sick_reads_since_and_asks_no_earlier_range", () => {
    it("says since when a child has been ill from its since alone, before every date it holds", async () => {
      const { card, hass } = await mountAbsence("thu-1000", {
        today: sickOskar({ since: "2026-10-12" }),
        commands: commands(),
      });
      expect(texts(card, ".family-sub")).toContain("Syg siden mandag 12. oktober");
      const starts = hass.connection.subscriptions
        .filter((item) => item.message.type === "aula_connect/day/subscribe")
        .map((item) => String(item.message.start));
      expect(starts.length).toBeGreaterThan(0);
      expect(starts.every((start) => start >= "2026-10-26")).toBe(true);
    });
  });

  it("takes a report back in a window of its own, with one tap", async () => {
    const { card, hass } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands(),
    });
    await tap(card, ".family-row .text-button", "Fortryd");
    expect(windowText(card)).toContain("Oskar er meldt syg i dag");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toEqual([]);
    await tap(card, "dialog .filled-button", "Fortryd sygemeldingen");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toEqual([
      { type: "aula_connect/sick/undo", entry_id: "entry-a", child_id: OSKAR.child_id },
    ]);
    expect(texts(card, "dialog .done-line")).toEqual(["Sygemeldingen er taget tilbage"]);
    await tap(card, "dialog .filled-button", "Færdig");
    expect(windowText(card)).toBe("");
  });

  it("leaves Komme/gå's live region on the page after Meld syg has closed", async () => {
    const { card, hass } = await mountAbsence("thu-1000", { commands: commands() });
    const records = recordsFor(hass.connection);
    await tap(card, '.absence-actions [data-detail="sick"]');
    expect(records.region.closest("dialog")).not.toBeNull();
    await tap(card, "dialog .detail-close");
    expect(windowText(card)).toBe("");
    records.say("Gemt");
    await vi.advanceTimersByTimeAsync(SAY_MS);
    expect(records.region.isConnected).toBe(true);
    expect(records.region.textContent).toBe("Gemt");
  });

  it("gives the focus to the button that closes the window once the report is taken back", async () => {
    const { card } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands(),
    });
    await tap(card, ".family-row .text-button", "Fortryd");
    find(card, "dialog .filled-button", "Fortryd sygemeldingen").click();
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    const close = find(card, "dialog .filled-button", "Færdig");
    expect(root(card).activeElement).toBe(close);
    find(card, "dialog .detail-close", undefined, HTMLElement).focus();
    if (card instanceof AulaConnectPresenceCard) card.requestUpdate();
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.classList.contains("detail-close")).toBe(true);
  });

  it("says why a report could not be taken back, and offers it again", async () => {
    const { card, hass } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands({
        "aula_connect/sick/undo": () => {
          throw wsError("home_assistant_error", "Aula is down");
        },
      }),
    });
    await tap(card, ".family-row .text-button", "Fortryd");
    await tap(card, "dialog .filled-button", "Fortryd sygemeldingen");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([
      "Det kunne ikke gøres i Aula lige nu. Prøv igen senere.",
    ]);
    expect(find(card, "dialog .filled-button", "Fortryd sygemeldingen").disabled).toBe(false);
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
  });

  it("reads a report's taking back again where it cannot be seen whether it went", async () => {
    const { card, hass } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands({
        "aula_connect/sick/undo": outcomes(["unknown", "after"]),
        "aula_connect/unsettled/check": checks(["unknown", "not_done"]),
      }),
    });
    await tap(card, ".family-row .text-button", "Fortryd");
    await tap(card, "dialog .filled-button", "Fortryd sygemeldingen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .filled-button", "Fortryd sygemeldingen").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock.calls, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    expect(all(card, "dialog .check-again")).toEqual([]);
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
    await tap(card, "dialog .filled-button", "Fortryd sygemeldingen");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(2);
    expect(texts(card, "dialog .done-line")).toEqual(["Sygemeldingen er taget tilbage"]);
    expect(texts(card, "dialog .after-error")).toEqual([after("sygemeldingen er taget tilbage")]);
  });

  it("takes a report's taking back found done on reading back as done", async () => {
    const { card, hass } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands({
        "aula_connect/sick/undo": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".family-row .text-button", "Fortryd");
    await tap(card, "dialog .filled-button", "Fortryd sygemeldingen");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
    expect(texts(card, "dialog .done-line")).toEqual(["Sygemeldingen er taget tilbage"]);
    expect(texts(card, "dialog .after-error")).toEqual([after("sygemeldingen er taget tilbage")]);
    expect(texts(card, "dialog .alert")).toEqual([]);
  });

  it("says when nobody is away, and while the vacations come", async () => {
    const { card } = await mountAbsence("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/list": () => ({ vacations: [] }),
      }),
    });
    expect(texts(card, ".family-head")).toEqual(["I dag og frem"]);
    expect(texts(card, ".empty-line")).toEqual(["Intet fravær forude"]);
    expect(all(card, ".family-fold")).toEqual([]);
    unmountAll();
    const { card: waiting } = await mountAbsence("thu-1000", {
      today: todayOf,
      commands: commands({ "aula_connect/vacation/list": () => new Promise(() => undefined) }),
    });
    expect(all(waiting, ".status")).toHaveLength(1);
  });

  it("says once why the vacations and the requests cannot be had", async () => {
    const down = () => {
      throw wsError("home_assistant_error", "Aula is down");
    };
    const { card } = await mountAbsence("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": down,
        "aula_connect/vacation/list": down,
      }),
    });
    await settled(card);
    expect(all(card, ".alert")).toHaveLength(1);
  });

  it("offers no way in that the options turn off", async () => {
    const { card } = await mountAbsence("thu-1000", {
      children: allowing([]),
      today: todayOf,
      commands: commands(),
    });
    expect(all(card, ".absence-actions button")).toEqual([]);
    expect(all(card, ".off")).toEqual([]);
    unmountAll();
    const { card: writes } = await mountAbsence("thu-1000", {
      children: allowing(["messages"]),
      today: todayOf,
      commands: commands(),
    });
    expect(texts(writes, ".absence-actions button")).toEqual(["Meld syg"]);
  });

  it("reads the vacations again once one is deleted, and the requests once one is answered", async () => {
    const { card, hass } = await mountAbsence("thu-1000", {
      today: todayOf,
      commands: commands(),
    });
    const asked = (kind: string) => sent(hass.callWS.mock.calls, kind).length;
    const vacations = asked("vacation/list");
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .filled-button", "Slet");
    await settled(card);
    expect(sent(hass.callWS.mock.calls, "vacation/delete")).toHaveLength(1);
    expect(asked("vacation/list")).toBeGreaterThan(vacations);
    await tap(card, "dialog .filled-button", "Færdig");
    const requests = asked("vacation_request/list");
    await tap(card, ".family-row", "Juleferie");
    for (const day of root(card).querySelectorAll<HTMLButtonElement>(
      "dialog .answer-day .choice:nth-child(2)",
    ))
      day.click();
    await settled(card);
    await tap(card, "dialog .filled-button", "Send svar");
    await settled(card);
    expect(sent(hass.callWS.mock.calls, "vacation_request/answer")).toHaveLength(1);
    expect(asked("vacation_request/list")).toBeGreaterThan(requests);
  });
});

describe("Fravær's windows, the connection going down while they are open", () => {
  async function offline(card: Card, hass: FakeHass): Promise<void> {
    hass.connection.connected = false;
    hass.connection.emit("disconnected");
    await settled(card);
  }

  it("turn off the button that takes a sick report back, say why, and send nothing on a tap", async () => {
    const { card, hass } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands(),
    });
    await tap(card, ".family-row .text-button", "Fortryd");
    await offline(card, hass);
    const button = find(card, "dialog .filled-button", "Fortryd sygemeldingen");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe("wait-connection-window");
    expect(windowText(card)).toContain("Kan ændres, når forbindelsen er tilbage.");
    button.click();
    await settled(card);
    expect(
      hass.callWS.mock.calls.filter(([message]) => message.type === "aula_connect/sick/undo"),
    ).toEqual([]);
  });

  it("turn off the button that deletes a vacation, say why, and send nothing on a tap", async () => {
    const { card, hass } = await mountAbsence("thu-1000", { today: todayOf, commands: commands() });
    await tap(card, '.family-row [data-detail^="vacation|"]');
    await offline(card, hass);
    const button = find(card, "dialog .filled-button.danger");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe("wait-connection-window");
    button.click();
    await settled(card);
    expect(
      hass.callWS.mock.calls.filter(([message]) => message.type === "aula_connect/vacation/delete"),
    ).toEqual([]);
  });
});

describe("a sick report taken back, its answer lost with the connection", () => {
  it("says, once read back as not to be read, that Aula cannot be read now", async () => {
    const { card } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands({
        "aula_connect/sick/undo": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["unknown"]),
      }),
    });
    await tap(card, ".family-row .text-button", "Fortryd");
    await tap(card, "dialog .filled-button", "Fortryd sygemeldingen");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
  });

  it("turns Tjek igen off while the connection is down, saying it can be checked then", async () => {
    const { card, hass } = await mountAbsence("thu-1000", {
      today: sickOskar(),
      commands: commands({
        "aula_connect/sick/undo": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".family-row .text-button", "Fortryd");
    await tap(card, "dialog .filled-button", "Fortryd sygemeldingen");
    await settled(card);
    hass.connection.connected = false;
    hass.connection.emit("disconnected");
    await settled(card);
    const check = find(card, "dialog .check-again button");
    expect(check.getAttribute("aria-disabled")).toBe("true");
    expect(check.getAttribute("aria-describedby")).toBe("wait-connection-window");
    expect(windowText(card)).toContain("Kan tjekkes, når forbindelsen er tilbage.");
    check.click();
    await settled(card);
    expect(
      hass.callWS.mock.calls.filter(([message]) => message.type === "aula_connect/unsettled/check"),
    ).toEqual([]);
  });
});
