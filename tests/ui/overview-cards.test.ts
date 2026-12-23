import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectChildrenCard } from "../../src/cards/children-card.ts";
import { AulaConnectImportantCard } from "../../src/cards/important-card.ts";
import { AulaConnectNewsCard } from "../../src/cards/news-card.ts";
import { AulaConnectOverviewCard } from "../../src/cards/overview-card.ts";
import { AulaConnectPresenceCard } from "../../src/cards/presence-card.ts";
import { AulaConnectGalleryCard } from "../../src/cards/gallery-card.ts";
import { AulaConnectMessagesCard } from "../../src/cards/messages-card.ts";
import { AulaConnectContactsCard } from "../../src/cards/contacts-card.ts";
import { AulaConnectNotificationsCard } from "../../src/cards/notifications-card.ts";
import { NotConnected } from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, selection, setLook } from "../../src/core/selection.ts";
import type { CalendarEvent, Change, Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { subjectNamer } from "../../src/model/subjects.ts";
import { childrenBarView } from "../../src/ui/children-bar.ts";
import { LOAD_RETRY_MS } from "../../src/ui/loads.ts";
import { subjectIcon } from "../../src/ui/overview.ts";
import { whenText } from "../../src/ui/primitives.ts";
import { viewContext } from "../../src/core/context.ts";
import { fakeHass, present, wsError } from "../fake-hass.ts";
import { goneHomeOf, OPENING_HOURS, REQUESTS, STATES, todayOf } from "../fixtures/family.ts";
import { all, mount, text, unmountAll, type Card } from "../fixtures/mount.ts";
import { presence, type TodayTold } from "../fixtures/days.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { snapshotOf } from "../fixtures/snapshot.ts";
import { allDay, CHILDREN, local, plusDays, weekData, weekPlans } from "../fixtures/week.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import { sentOf } from "./outcome-helpers.ts";

const BAR = "aula-connect-children-card";
const OVERVIEW = "aula-connect-overview-card";

function sickToday(child: Child): Record<string, unknown> {
  const day = todayOf(child);
  return { ...day, sick: { route: "aula", sick_today: true, since: null, wrote_yesterday: false } };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/aula");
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

describe("the children's bar", () => {
  it("shows each child's picture, or its initial without one, and the looks", async () => {
    const { card } = await mount(BAR, "thu-1000", { states: STATES });
    expect(all(card, ".kid-face img.face")).toHaveLength(2);
    expect(texts(card, ".kid-label")).toEqual(["Ida", "Oskar"]);
    expect(all(card, ".kid-face").map((face) => face.getAttribute("aria-pressed"))).toEqual([
      "true",
      "true",
    ]);
    expect(texts(card, ".look")).toEqual(["Rækker", "Kolonner", "Tavle"]);
    const { card: plain } = await mount(BAR, "thu-1000", { config: { look_switch: false } });
    expect(texts(plain, ".face.initial")).toEqual(["I", "O"]);
    expect(all(plain, ".looks")).toEqual([]);
  });

  it("hides a child on every card, but never the last one", async () => {
    const { card } = await mount(BAR, "thu-1000");
    const { card: overview } = await mount(OVERVIEW, "thu-1000");
    await tap(card, ".kid-face", "Ida");
    await settled(overview);
    expect(selection().hidden).toEqual([1001]);
    expect(texts(overview, ".ov-name")).toEqual(["Oskar"]);
    expect(find(card, ".kid-face", "Ida").getAttribute("aria-pressed")).toBe("false");
    await tap(card, ".kid-face", "Oskar");
    expect(selection().hidden).toEqual([1001]);
    const { card: idaOnly } = await mount(OVERVIEW, "thu-1000", { config: { children: [1001] } });
    expect(text(idaOnly)).toBe("Alle kortets børn er slået fra i børnebjælken.");
  });

  it("switches the overview's look, whatever the overview's configuration says", async () => {
    const { card } = await mount(BAR, "thu-1000");
    const { card: overview } = await mount(OVERVIEW, "thu-1000", { config: { look: "columns" } });
    await tap(card, ".look", "Tavle");
    await settled(overview);
    expect(find(card, ".look", "Tavle").getAttribute("aria-pressed")).toBe("true");
    expect(all(overview, ".overview.look-board")).toHaveLength(1);
  });

  it("names and pictures a child by the person standing in for it", async () => {
    const { card } = await mount(BAR, "thu-1000", {
      states: STATES,
      config: { people: [{ child: 1001, person: "person.lille_ida" }] },
    });
    const { card: overview } = await mount(OVERVIEW, "thu-1000", { states: STATES });
    expect(texts(card, ".kid-label")).toEqual(["Lille Ida", "Oskar"]);
    expect(texts(overview, ".ov-name")).toEqual(["Lille Ida", "Oskar"]);
    expect(find(card, ".kid-face img", undefined, HTMLElement).getAttribute("src")).toBe(
      STATES["person.lille_ida"]?.attributes.entity_picture,
    );
  });

  it("takes the child's own name and picture where the person has none", async () => {
    const states = {
      ...STATES,
      "person.lille_ida": { state: "home", attributes: { friendly_name: " " } },
    };
    const { card } = await mount(BAR, "thu-1000", {
      states,
      config: { people: [{ child: 1001, person: "person.lille_ida" }] },
    });
    expect(texts(card, ".kid-label")).toEqual(["Ida", "Oskar"]);
    expect(find(card, ".kid-face img", undefined, HTMLElement).getAttribute("src")).toBe(
      STATES["image.ida_testesen"]?.attributes.entity_picture,
    );
  });

  it("shows the initial of a child without a picture", async () => {
    const { card, hass } = await mount(BAR, "thu-1000", {
      states: STATES,
      children: CHILDREN.map((child) =>
        child.child_id === 1002 ? { ...child, picture_entity: null } : child,
      ),
    });
    expect(all(card, "img.face")).toHaveLength(1);
    expect(texts(card, ".face.initial")).toEqual(["O"]);
    card.hass = { ...hass };
    await settled(card);
    expect(texts(card, ".face.initial")).toEqual(["O"]);
  });

  it("shows a picture once Home Assistant has it", async () => {
    const { card, hass } = await mount(BAR, "thu-1000");
    expect(all(card, "img.face")).toEqual([]);
    card.hass = { ...hass, states: STATES };
    await settled(card);
    expect(all(card, "img.face")).toHaveLength(2);
  });

  it("keeps the children chosen and the look after a while, whatever the configuration says", async () => {
    const { card } = await mount(BAR, "thu-1000", { config: { size: "large" } });
    await tap(card, ".kid-face", "Ida");
    await tap(card, ".look", "Tavle");
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    expect(selection()).toMatchObject({ hidden: [1001], look: "board" });
  });
});

describe("the children's bar's view", () => {
  it("has nobody before the children are listed", () => {
    const snapshot = snapshotOf(scenarioNamed("thu-1000"));
    expect(
      childrenBarView(
        { ...snapshot, children: { list: undefined, error: undefined, refreshing: true } },
        [],
      ),
    ).toEqual({ children: [], missing: [], size: 2 });
  });
});

describe("the cards in a sections view", () => {
  it("say their size, and have no editor and no stub of their own", () => {
    for (const [element, grid, tag] of [
      [
        AulaConnectChildrenCard,
        { columns: "full", rows: "auto", min_columns: 6, min_rows: 1 },
        BAR,
      ],
      [
        AulaConnectOverviewCard,
        { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 },
        OVERVIEW,
      ],
      [
        AulaConnectImportantCard,
        { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 },
        "aula-connect-important-card",
      ],
      [
        AulaConnectPresenceCard,
        { columns: "full", rows: "auto", min_columns: 4, min_rows: 3 },
        "aula-connect-presence-card",
      ],
      [
        AulaConnectMessagesCard,
        { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 },
        "aula-connect-messages-card",
      ],
      [
        AulaConnectGalleryCard,
        { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 },
        "aula-connect-gallery-card",
      ],
      [
        AulaConnectContactsCard,
        { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 },
        "aula-connect-contacts-card",
      ],
      [
        AulaConnectNewsCard,
        { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 },
        "aula-connect-news-card",
      ],
      [
        AulaConnectNotificationsCard,
        { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 },
        "aula-connect-notifications-card",
      ],
    ] as const) {
      expect(new element().getGridOptions()).toEqual(grid);
      for (const key of ["getConfigForm", "getConfigElement", "getStubConfig"])
        expect(key in element, `${tag}.${key}`).toBe(false);
    }
  });

  it("say their height before their data has come", () => {
    expect(new AulaConnectChildrenCard().getCardSize()).toBe(2);
    expect(new AulaConnectOverviewCard().getCardSize()).toBe(10);
    expect(new AulaConnectImportantCard().getCardSize()).toBe(6);
    expect(new AulaConnectPresenceCard().getCardSize()).toBe(8);
    expect(new AulaConnectGalleryCard().getCardSize()).toBe(4);
    expect(new AulaConnectMessagesCard().getCardSize()).toBe(4);
    expect(new AulaConnectContactsCard().getCardSize()).toBe(4);
    expect(new AulaConnectNewsCard().getCardSize()).toBe(4);
    expect(new AulaConnectNotificationsCard().getCardSize()).toBe(4);
  });

  it("send nothing without Home Assistant", async () => {
    await expect(new AulaConnectPresenceCard().callWS({ type: "x" })).rejects.toThrow(
      "Home Assistant is not connected",
    );
  });

  it("send nothing while the connection is down, neither now nor at the reconnect", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", { today: todayOf });
    hass.connection.emit("disconnected");
    const calls = hass.callWS.mock.calls.length;
    const refused = (card as unknown as AulaConnectOverviewCard).callWS({
      type: "aula_connect/sick/report",
    });
    await expect(refused).rejects.toBeInstanceOf(NotConnected);
    await expect(refused).rejects.toMatchObject({ error: { code: 3 } });
    hass.connection.emit("ready");
    await settled(card);
    expect(
      hass.callWS.mock.calls
        .slice(calls)
        .filter(([message]) => message.type === "aula_connect/sick/report"),
    ).toEqual([]);
  });
});

describe("the overview", () => {
  it("shows each child's day and presence, and what is coming", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      states: STATES,
      config: { tabs: false },
    });
    expect(texts(card, ".ov-title")).toEqual(["I dag torsdag 29. oktober"]);
    expect(texts(card, ".ov-name")).toEqual(["Ida", "Oskar"]);
    expect(texts(card, ".presence")).toEqual(["Mødt 07.05", "Ikke tjekket ind"]);
    expect(texts(card, ".ov-big")).toEqual(["Mor henter 15.30", "Kommer 07.45"]);
    expect(texts(card, ".ov-small")).toEqual([
      "skole 08.00–12.55",
      "går 14.30 · skole 08.00–14.30",
    ]);
    expect(texts(card, ".ov-tile")).toEqual([
      "8 Vigtigt",
      "Uge",
      "Komme/gå",
      "Nyheder",
      "Billeder",
    ]);
    expect(texts(card, ".ov-coming-text")).toEqual([
      "Skolefoto",
      "Alma har fødselsdag",
      "Loppemarked i skolegården",
      "Forældremøde 3.B",
      "Karla har fødselsdag",
    ]);
    expect(card.getCardSize()).toBe(17);
  });

  it("keeps today while a child's day goes on, and moves on as the institution closes", async () => {
    const { card } = await mount(OVERVIEW, "thu-1530", {
      today: todayOf,
      commands: { "aula_connect/opening_hours/get": () => OPENING_HOURS },
    });
    expect(texts(card, ".ov-title")).toEqual(["I dag torsdag 29. oktober"]);
    // Until 16:59 Ida is still in after-school care; it closes at 17:00.
    await vi.advanceTimersByTimeAsync(89 * 60_000);
    await card.updateComplete;
    expect(texts(card, ".ov-title")).toEqual(["I dag torsdag 29. oktober"]);
    await vi.advanceTimersByTimeAsync(60_050);
    await card.updateComplete;
    expect(texts(card, ".ov-title")).toEqual(["I morgen fredag 30. oktober"]);
  });

  it("lets the week beside it fold today, with when school ends, once the children's day is over", async () => {
    const { card: shown, hass } = await mount(OVERVIEW, "thu-1000", { today: sickToday });
    expect(texts(shown, ".ov-title")).toEqual(["I morgen fredag 30. oktober"]);
    const week = document.createElement("aula-connect-week-card") as Card;
    week.setConfig({ type: "custom:aula-connect-week-card", children: [1001] });
    week.hass = hass;
    document.body.append(week);
    await settled(week);
    expect(texts(week, ".today-row")[0]).toContain("fri kl. 12.55");
    week.remove();
  });

  it("marks the presence as today's beside tomorrow, and a child reported sick", async () => {
    const { card } = await mount(OVERVIEW, "thu-1530", {
      today: (child) => (child.child_id === 1001 ? goneHomeOf(child) : sickToday(child)),
    });
    expect(texts(card, ".ov-title")).toEqual(["I morgen fredag 30. oktober"]);
    expect(texts(card, ".presence")).toEqual(["I dag: Gået 15.10", "I dag: Syg"]);
    expect(texts(card, ".ov-head .label.warning")).toEqual(["Meldt syg i dag"]);
  });

  it("opens a child's important notes from their address, and goes from them to the Important page", async () => {
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card } = await mount(OVERVIEW, "thu-1000", { today: todayOf });
    expect(windowText(card)).toContain("Vigtigt for Ida");
    expect(windowText(card)).toContain("Fra i dag og frem");
    expect(windowText(card)).toContain("I dag · 29. okt.");
    expect(windowText(card)).toContain("Lektie til i dag: Læsebogen s. 38+39");
    const heard = vi.fn();
    window.addEventListener("location-changed", heard);
    await tap(card, "dialog .filled-button");
    window.removeEventListener("location-changed", heard);
    expect(location.pathname).toBe("/aula/important");
    expect(heard).toHaveBeenCalledOnce();
    expect(windowText(card)).toBe("");
  });

  it("starts the flag's line in the window at the first day the overview counts, among all from today on", async () => {
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card } = await mount(OVERVIEW, "thu-1530", { today: goneHomeOf });
    expect(windowText(card)).toContain("Fra i dag og frem");
    expect(texts(card, "dialog .due-head").slice(0, 2)).toEqual([
      "I dag · 29. okt.",
      "I morgen · 30. okt.",
    ]);
    expect(texts(card, "dialog .due-day.is-first .due-head")).toEqual(["I morgen · 30. okt."]);
    expect(all(card, "dialog .due-node")).toHaveLength(1);
    expect(all(card, "dialog .due-dot").length).toBeGreaterThan(1);
    expect(all(card, "dialog [data-opens-at]")).toHaveLength(1);
    expect(texts(card, "dialog .week-break")).toEqual(["Uge 45"]);
    expect(
      find(card, "dialog .week-break", undefined, HTMLElement).nextElementSibling?.textContent,
    ).toContain("Mandag · 2.\u00a0nov.");
  });

  it("lists a day's important notes in the window in the order of its timetable, as the week does", async () => {
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card } = await mount(OVERVIEW, "thu-1000", { today: todayOf });
    const tomorrow = all(card, "dialog .due-day").find((day) =>
      day.textContent.includes("30.\u00a0okt."),
    );
    expect(
      [...(tomorrow?.querySelectorAll(".subject") ?? [])].map((el) => el.textContent.trim()),
    ).toEqual(["Matematik", "Dansk"]);
  });

  it("greys the flag in the window where what is important is first due after the day shown", async () => {
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      week: (_child, start) => {
        const data = weekData(start);
        return { ...data, tasks: (data.tasks ?? []).filter((task) => task.date !== "2026-10-29") };
      },
    });
    expect(all(card, "dialog .due-day.is-first.is-later")).toHaveLength(1);
  });

  it("opens the window at the first day marked, under its head, unless it comes first", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const top = this.matches("[data-opens-at]") ? 300 : 0;
      const bottom = this.matches(".detail-head") ? 80 : 0;
      return {
        top,
        bottom,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: top,
        toJSON: () => ({}),
      };
    });
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card } = await mount(OVERVIEW, "thu-1530", { today: goneHomeOf });
    expect(find(card, "dialog", undefined, HTMLDialogElement).scrollTop).toBe(220);
    unmountAll();
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card: morning } = await mount(OVERVIEW, "thu-1000", { today: todayOf });
    expect(find(morning, "dialog", undefined, HTMLDialogElement).scrollTop).toBe(0);
    vi.restoreAllMocks();
  });

  it("opens a child's presence, with its times and reporting it sick", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: {
        "aula_connect/sick/report": () => ({ route: "aula" }),
        "aula_connect/child/thread/list": () => ({ threads: [], remembered: null }),
      },
    });
    await tap(card, ".presence", "Mødt 07.05");
    expect(windowText(card)).toContain("Ida i dag");
    expect(windowText(card)).toContain("Nu Mødt 07.05");
    expect(windowText(card)).toContain("Planlagt 07.00–15.30");
    expect(windowText(card)).toContain("I dag kom 07.05");
    expect(windowText(card)).toContain("Hentes af Mor");
    expect(windowText(card)).toContain("Skema 08.00–12.55");
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .face-choice span:not(.face)")).toEqual(["Ida"]);
    expect(find(card, "dialog .window-actions .filled-button").disabled).toBe(true);
    await tap(card, "dialog .face-choice", "Ida");
    expect(windowText(card)).toContain("Ida meldes syg i dag");
    await tap(card, "dialog .window-actions .filled-button", "Meld syg i dag");
    expect(hass.callWS).toHaveBeenCalledWith({
      type: "aula_connect/sick/report",
      entry_id: "entry-a",
      child_id: 1001,
    });
  });

  it("opens the message from the presence of a child reported sick", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: sickToday,
      commands: { "aula_connect/child/thread/list": () => ({ threads: [], remembered: null }) },
    });
    await tap(card, ".presence", "Syg");
    expect(windowText(card)).toContain("Nu Syg");
    await tap(card, "dialog .filled-button", "Skriv en besked");
    await tap(card, "dialog .face-choice", "Ida");
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).toContain("Ingen tråd om Ida at skrive i");
  });

  it("opens an event coming, and goes to the pages", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", { config: { tabs: false } });
    await tap(card, ".ov-coming-row .opens", "Skolefoto");
    expect(windowText(card)).toContain("Skolefoto");
    await tap(card, ".detail-close");
    await tap(card, ".ov-tile:nth-child(2)");
    expect(location.pathname).toBe("/aula/week");
  });

  it("lists each time of a repeating event coming, and opens each for its own time", async () => {
    const party = (day: string): CalendarEvent => ({
      id: 4712,
      start: local(day, "15:00"),
      end: local(day, "17:00"),
      all_day: false,
      title: "Halloween-fest i SFO",
      type: "event",
      location: null,
      occurrence: day,
    });
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      week: (child) => {
        const data = scenarioNamed("thu-1000").data(child);
        return child.child_id === 1001
          ? { ...data, events: [...(data.events ?? []), party("2026-10-30"), party("2026-11-02")] }
          : data;
      },
    });
    const opens = all(card, ".ov-coming-row .opens").filter((button) =>
      button.textContent.includes("Halloween-fest i SFO"),
    );
    expect(opens).toHaveLength(2);
    for (const button of opens) {
      (button as HTMLButtonElement).click();
      await settled(card);
      await tap(card, ".detail-close");
    }
    expect(sentOf(hass, "event/get").map((message) => message.occurrence)).toEqual([
      "2026-10-30",
      "2026-11-02",
    ]);
  });

  it("says on the board from when to when, and opens a subject's first lesson from its tile", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", { today: todayOf });
    expect(texts(card, ".ov-big")).toEqual(["Mor henter 15.30", "Kommer 07.45"]);
    expect(all(card, ".ov-clock")).toEqual([]);
    expect(texts(card, ".presence")).toEqual(["Mødt 07.05", "Ikke tjekket ind"]);
    expect(texts(card, "button.board-subject")).toEqual([
      "Idræt",
      "Dansk",
      "Engelsk",
      "Matematik",
      "Tysk",
      "Geografi",
      "Klassens tid",
    ]);
    await tap(card, "button.board-subject", "Dansk");
    expect(windowText(card)).toContain("Dansk");
    expect(windowText(card)).toContain("10.05");
  });

  it("shows a child's school hours on a clock where asked, which a tap shows large", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: (child) => (child.child_id === 1001 ? todayOf(child) : sickToday(child)),
      config: { board: { clock: "analog" } },
    });
    expect(all(card, "button.ov-clock").map((clock) => clock.getAttribute("aria-label"))).toEqual([
      "Skole 08.00–\u206012.55; klokken er 10.00",
    ]);
    expect(all(card, ".ov-clock .clock-hour")).toHaveLength(12);
    expect(all(card, ".ov-clock .clock-dot.home")).toHaveLength(1);
    expect(texts(card, ".presence")).toEqual(["Mødt 07.05", "Syg"]);
    expect(texts(card, ".ov-big")).toEqual(["Mor henter 15.30", "08.00–14.30"]);
    await tap(card, "button.ov-clock");
    expect(texts(card, "dialog .clock-zoom-hours")).toEqual(["08.00–12.55"]);
    expect(all(card, "dialog .clock-zoom .clock-hour")).toHaveLength(12);
    await tap(card, "dialog .clock-zoom");
    expect(windowText(card)).toBe("");
  });

  it("shows the clock without a presence, and the vacation instead of it", async () => {
    setLook("board");
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: { board: { clock: "analog" } },
      commands: {
        "aula_connect/vacation/list": (message) =>
          message.child_id === 1002
            ? {
                vacations: [
                  { id: 1, start: "2026-10-29", end: "2026-10-31", comment: "", editable: true },
                ],
              }
            : { vacations: [] },
      },
    });
    expect(all(card, "button.ov-clock")).toHaveLength(1);
    expect(texts(card, ".nx-away")).toEqual(["Fri i dag Ferie/fri til fre. 30. okt."]);
  });

  it("opens a lesson or an event from a child's day bar", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", { today: todayOf });
    const items = all(card, ".ov-bar button.bar-item");
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]?.getAttribute("aria-label")).toBe("Idræt 08.00–09.30");
    await tap(card, ".ov-bar button.bar-item");
    expect(windowText(card)).toContain("Idræt");
    const { card: evening } = await mount(OVERVIEW, "thu-1930");
    await tap(evening, ".ov-bar button.bar-item.ev", "Skolefoto");
    expect(windowText(evening)).toContain("Skolefoto");
  });
});

/** A fortnight from `monday` with no lessons, and the week plan and the events as asked. */
function bare(monday: string, plan: boolean, events = false): Record<string, unknown> {
  const data = weekData(monday);
  return {
    ...data,
    lessons: [],
    weeks: weekPlans(monday, plusDays(monday, 14), plan ? "published" : "none"),
    tasks: plan ? data.tasks : [],
    events: events ? data.events : [],
    birthdays: [],
  };
}

describe("the overview's other days", () => {
  it("names a day shared further on by its weekday, and gives each child its own day otherwise", async () => {
    const { card } = await mount(OVERVIEW, "holiday", { today: todayOf });
    expect(texts(card, ".ov-title")).toEqual(["Mandag 19. oktober"]);
    expect(texts(card, ".ov-coming-day")[0]).toBe("I dag 14. okt.");
    expect(texts(card, ".ov-coming-row .sr")[0]).toBe("Ida og Oskar");
    const { card: apart } = await mount(OVERVIEW, "empty-tue");
    expect(texts(apart, ".ov-title")).toEqual([]);
    expect(texts(apart, ".ov-small .is-day")).toEqual([
      "Onsdag 28. oktober",
      "Tirsdag 27. oktober",
    ]);
  });

  it("says when a day has no timetable", async () => {
    const { card: none } = await mount(OVERVIEW, "thu-1000", {
      week: (_child, start) => bare(start, true, true),
    });
    expect(texts(none, ".ov-small")).toEqual(["Intet skema", "Intet skema"]);
    expect(all(none, ".ov-bar")).toEqual([]);
    expect(all(none, ".ov-big")).toEqual([]);
  });

  it("says when a child has no school days, where none is told to be in a break", async () => {
    const holiday = (start: string): Record<string, unknown> => ({
      ...bare(start, false),
      events: [
        allDay(Number(start.replace(/-/g, "")), "Ferie", "holiday", start, plusDays(start, 13)),
      ],
    });
    const { card } = await mount(OVERVIEW, "thu-1000", {
      week: (child, start) => (child.child_id === 1001 ? holiday(start) : bare(start, false)),
      noRuns: true,
    });
    expect(texts(card, ".ov-row .empty")).toEqual(["Ingen skoledage"]);
    expect(texts(card, ".nx-away")).toEqual([]);
  });

  it("says when there is nothing in the calendar", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      week: (_child, start) => bare(start, false),
      today: todayOf,
      commands: {
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/list": () => ({ vacations: [] }),
        "aula_connect/opening_hours/get": () => ({ closed_days: [], days: [] }),
      },
    });
    expect(texts(card, ".ov-coming .empty")).toEqual(["Intet i kalenderen"]);
    expect(all(card, ".ov-coming .ov-band-note")).toEqual([]);
    expect(all(card, ".ov-important")).toEqual([]);
  });

  it("says the vacations or closed days could not be read, not that nothing is coming, and asks again", async () => {
    let failing = true;
    const refused = (answer: unknown) => () => {
      if (failing) throw wsError("home_assistant_error", "Aula is down");
      return answer;
    };
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      week: (_child, start) => bare(start, false),
      today: todayOf,
      commands: {
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/list": refused({ vacations: [] }),
        "aula_connect/opening_hours/get": () => ({ closed_days: [], days: [] }),
      },
    });
    const asked = (): number =>
      hass.callWS.mock.calls.filter(([message]) => message.type === "aula_connect/vacation/list")
        .length;
    expect(texts(card, ".ov-coming .ov-band-note")).toEqual([
      "Ferien eller lukkedagene kunne ikke hentes",
    ]);
    expect(all(card, ".ov-coming .empty")).toEqual([]);
    const before = asked();
    await vi.advanceTimersByTimeAsync(60_000);
    await settled(card);
    expect(asked()).toBe(before);
    failing = false;
    await vi.advanceTimersByTimeAsync(LOAD_RETRY_MS);
    await settled(card);
    expect(asked()).toBeGreaterThan(before);
    expect(texts(card, ".ov-coming .empty")).toEqual(["Intet i kalenderen"]);
    expect(all(card, ".ov-coming .ov-band-note")).toEqual([]);
  });

  it("asks again what failed once the connection is back", async () => {
    let failing = true;
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      week: (_child, start) => bare(start, false),
      today: todayOf,
      commands: {
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/list": () => ({ vacations: [] }),
        "aula_connect/opening_hours/get": () => {
          if (failing) throw wsError("home_assistant_error", "Aula is down");
          return { closed_days: [], days: [] };
        },
      },
    });
    expect(texts(card, ".ov-coming .ov-band-note")).toEqual([
      "Ferien eller lukkedagene kunne ikke hentes",
    ]);
    failing = false;
    hass.connection.emit("ready");
    await settled(card);
    expect(all(card, ".ov-coming .ov-band-note")).toEqual([]);
    const listening = (): (() => void)[] => [...(hass.connection.listeners.get("ready") ?? [])];
    const before = listening();
    card.remove();
    // The card's own listener goes; the store's stay for the other cards.
    expect(before.filter((listener) => !listening().includes(listener))).toHaveLength(1);
    expect(listening()).toHaveLength(before.length - 1);
  });

  it("waits for a child's data in every look", async () => {
    for (const look of ["rows", "columns", "board"] as const) {
      setLook(look);
      const { card } = await mount(OVERVIEW, "thu-1000", {
        week: (child, start) => (child.child_id === 1001 ? weekData(start) : undefined),
      });
      expect(texts(card, ".ov-name")).toEqual(["Ida", "Oskar"]);
      expect(text(card)).toContain("Henter");
      unmountAll();
    }
  });

  it("shows important notes without a subject or a text in their window, and one a week ahead by its date", async () => {
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card } = await mount(OVERVIEW, "empty-tue", {
      week: (child, start) => {
        const data = weekData(start);
        return child.child_id === 1001
          ? {
              ...data,
              tasks: [
                ...(data.tasks ?? []),
                { ...(data.tasks ?? [])[0], id: "x1", subject: "", title: "Madpakke", content: "" },
              ],
            }
          : data;
      },
    });
    expect(windowText(card)).toContain("Mandag · 2. nov.");
    expect(windowText(card)).toContain("Madpakke");
  });

  it("says a day a week or more back by its date, and ahead by its weekday and date", () => {
    const ctx = viewContext(fakeHass(), new Date("2026-10-29T08:00:00Z"), "Europe/Copenhagen");
    expect(whenText("2026-11-02", ctx)).toBe("mandag");
    expect(whenText("2026-11-05", ctx)).toBe("torsdag 5.\u00a0nov.");
    expect(whenText("2026-10-22", ctx)).toBe("22.\u00a0okt.");
  });

  it("names an unknown subject's tile by a book", () => {
    const namer = subjectNamer([]);
    expect(subjectIcon(namer("Kinesisk"))).toBe("mdi:book-outline");
    expect(subjectIcon(namer("Dansk"))).toBe("mdi:book-open-variant");
  });
});

describe("a child's presence window", () => {
  it("shows the times there are, and how the child is reported sick", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: (child) =>
        child.child_id === 1001
          ? {
              presence: { status: "checked_out", check_out: "14:10", planned_exit: "15:00" },
              sick: { route: "tabulex" },
            }
          : {
              presence: { status: "not_present", planned_entry: "07:45" },
              sick: { route: "none" },
            },
    });
    await tap(card, ".presence", "Gået 14.10");
    expect(windowText(card)).toContain("Planlagt 15.00");
    expect(windowText(card)).toContain("I dag gik 14.10");
    expect(windowText(card)).not.toContain("Hentes af");
    expect(texts(card, "dialog .filled-button")).toContain("Meld syg");
    await tap(card, ".detail-close");
    await tap(card, ".presence", "Ikke tjekket ind");
    expect(windowText(card)).toContain("Planlagt 07.45");
    expect(windowText(card)).not.toContain("I dag kom");
    expect(windowText(card)).toContain("Oskar kan ikke meldes syg herfra. Meld syg i Aula.");
  });

  it("offers reporting sick and writing only where Aula Connect's options allow them", async () => {
    const only = (allowed: readonly Change[]): Child[] =>
      CHILDREN.map((child) => ({ ...child, allowed }));
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: only(["messages"]),
      today: todayOf,
    });
    await tap(card, ".presence", "Mødt 07.05");
    expect(all(card, "dialog .window-actions button")).toEqual([]);
    expect(all(card, "dialog .off")).toEqual([]);
    unmountAll();
    const { card: sick } = await mount(OVERVIEW, "thu-1000", {
      children: only(["sick_reports"]),
      today: sickToday,
    });
    await tap(sick, ".presence", "Syg");
    expect(all(sick, "dialog .window-actions button")).toEqual([]);
    expect(all(sick, "dialog .off")).toEqual([]);
  });

  it("shows a child reported sick without times, on a day without school", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      week: (_child, start) => bare(start, false),
      today: () => ({ presence: null, sick: { route: "aula", sick_today: true } }),
    });
    await tap(card, ".presence");
    expect(windowText(card)).not.toContain("Tider");
    expect(windowText(card)).toContain("Nu Syg");
  });
});

describe("Fravær on the overview", () => {
  const pending = (child: Child): Record<string, unknown> => ({
    ...todayOf(child),
    vacation_requests_pending: 1,
  });
  const quiet = {
    "aula_connect/vacation/list": () => ({ vacations: [] }),
    "aula_connect/opening_hours/get": () => ({ closed_days: [], days: [] }),
  };

  it("shows a request awaiting an answer once for both children, and answers it for both", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      today: pending,
      commands: {
        ...quiet,
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": () => null,
      },
    });
    expect(texts(card, ".ov-band .family-title")).toEqual(["Juleferie"]);
    expect(all(card, ".ov-band .face")).toHaveLength(2);
    expect(texts(card, ".ov-tile")).toContain("1 Komme/gå");
    await tap(card, ".ov-band .family-row", "Juleferie");
    expect(windowText(card)).toContain("Ida og Oskar");
    for (const row of [1, 2, 3]) {
      present(
        all(card, `dialog .answer-day:nth-child(${String(row)}) .choice`)[1] as
          HTMLButtonElement | undefined,
      ).click();
      await settled(card);
    }
    const asked = hass.callWS.mock.calls.length;
    await tap(card, "dialog .filled-button", "Send svar");
    const sent = hass.callWS.mock.calls
      .map(([message]) => message)
      .filter((message) => message.type === "aula_connect/vacation_request/answer");
    expect(sent.map((message) => message.child_id)).toEqual([1001, 1002]);
    expect(hass.callWS.mock.calls.length).toBeGreaterThan(asked + 2);
  });

  it("shows two requests, and a way to Fravær for the rest", async () => {
    const request = present(REQUESTS.vacation_requests[0]);
    const three = {
      vacation_requests: ["Juleferie", "Vinterferie", "Påskeferie"].map((title, index) => ({
        ...request,
        id: 100 + index,
        title,
      })),
    };
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: pending,
      commands: { ...quiet, "aula_connect/vacation_request/list": () => three },
    });
    expect(texts(card, ".ov-band .family-title")).toEqual(["Juleferie", "Påskeferie"]);
    await tap(card, ".ov-band-more", "+ 1 mere");
    expect(location.pathname).toBe("/aula/presence");
  });

  it("says the requests awaiting an answer could not be read, and nothing where none awaits", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: pending,
      commands: {
        ...quiet,
        "aula_connect/vacation_request/list": () => {
          throw wsError("home_assistant_error", "Aula is down");
        },
      },
    });
    expect(texts(card, ".ov-band-note")).toEqual(["Ferieanmodningerne kunne ikke hentes"]);
    expect(all(card, ".ov-band")).toEqual([]);
    unmountAll();
    const { card: none } = await mount(OVERVIEW, "thu-1000", {
      today: (child) => ({ ...todayOf(child), vacation_requests_pending: 0 }),
      commands: quiet,
    });
    expect(all(none, ".ov-band, .ov-band-note")).toEqual([]);
  });

  it("says nothing of the requests where how many await an answer could not be read", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: (child) => ({ ...todayOf(child), vacation_requests_pending: null }),
      commands: {
        ...quiet,
        "aula_connect/vacation_request/list": () => {
          throw wsError("home_assistant_error", "Aula is down");
        },
      },
    });
    expect(all(card, ".ov-band, .ov-band-note")).toEqual([]);
  });

  it("shows a vacation on the child's chip, and one coming in Det sker", async () => {
    const vacation = (id: number, start: string, end: string) => ({
      id,
      start,
      end,
      comment: "",
      editable: true,
    });
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: todayOf,
      commands: {
        "aula_connect/vacation/list": (message) =>
          message.child_id === 1002
            ? {
                vacations: [
                  vacation(1, "2026-10-28", "2026-10-30"),
                  vacation(2, "2026-10-29", "2026-10-31"),
                  vacation(3, "2026-11-02", "2026-11-05"),
                  vacation(4, "2026-11-03", "2026-11-04"),
                ],
              }
            : { vacations: [vacation(5, "2026-10-29", "2026-10-30")] },
      },
    });
    expect(texts(card, ".presence")).toEqual(["Ferie/fri i dag", "Ferie/fri til fre. 30. okt."]);
    expect(texts(card, ".ov-coming-text")).toContain("Ferie/fri til ons. 4. nov.");
    expect(texts(card, ".ov-coming-text")).toContain("Ferie/fri");
  });

  it("asks about a child sick the school day before, until it is checked in or the day is over", async () => {
    // Ida came in this morning; Oskar's institution registers no presence.
    const yesterday = (child: Child): TodayTold => ({
      ...todayOf(child),
      ...(child.child_id === 1002 ? { presence: null } : {}),
      sick: { route: "aula", sick_today: false, since: "2026-10-28", wrote_yesterday: false },
    });
    const { card } = await mount(OVERVIEW, "thu-1000", { today: yesterday, commands: quiet });
    expect(texts(card, ".presence")).toEqual(["Mødt 07.05", "Syg i går – stadig syg?"]);
    await tap(card, ".presence.ask");
    expect(texts(card, "dialog .filled-button")).toEqual(["Meld syg"]);
    unmountAll();
    // Ida gone home and Oskar's lessons over, the day is over.
    const { card: switched } = await mount(OVERVIEW, "thu-1530", {
      today: (child) => ({
        ...yesterday(child),
        ...(child.child_id === 1001 ? { presence: goneHomeOf(child).presence } : {}),
      }),
      commands: quiet,
    });
    expect(all(switched, ".presence.ask")).toEqual([]);
  });

  it("asks on a Monday about a child sick on the Friday before, read from the days before today", async () => {
    const { card, hass } = await mount(OVERVIEW, "empty-tue", {
      clock: local("2026-10-26", "10:00"),
      today: () => ({ presence: { status: "not_present" } }),
      day: (_child, date) =>
        date === "2026-10-23"
          ? { kind: "school", presence: presence("sick", { since: "2026-10-23" }) }
          : undefined,
      commands: quiet,
    });
    expect(texts(card, ".presence")).toEqual([
      "Syg i går – stadig syg?",
      "Syg i går – stadig syg?",
    ]);
    const earlier = hass.connection.subscriptions.filter(
      (item) =>
        item.message.type === "aula_connect/day/subscribe" && item.message.end === "2026-10-26",
    );
    expect(earlier.map((item) => item.message.start)).toEqual(["2026-10-05", "2026-10-05"]);
  });

  it("shows a child answered not to come today as on a vacation, as the vacations list it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: (child) => ({ ...todayOf(child), vacation_requests_pending: 0 }),
      commands: {
        ...quiet,
        "aula_connect/vacation/list": () => ({
          vacations: [
            {
              source: "request",
              vacation_id: null,
              vacation_request_id: 31,
              start: "2026-10-29",
              end: "2026-10-30",
              title: "Efterårsferie",
              comment: null,
              editable: false,
            },
          ],
        }),
      },
    });
    expect(texts(card, ".presence")).toEqual(["Ferie/fri i dag", "Ferie/fri i dag"]);
  });

  it("shows a child reported sick as sick, though on a vacation", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      today: sickToday,
      commands: {
        "aula_connect/vacation/list": () => ({
          vacations: [
            { id: 1, start: "2026-10-29", end: "2026-10-31", comment: "", editable: true },
          ],
        }),
      },
    });
    expect(texts(card, ".presence")).toEqual(["I dag: Syg", "I dag: Syg"]);
  });

  it("leaves out the tiles set to false, and the window's way to the Important page", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: {
        tabs: false,
        paths: {
          important: false,
          absence: false,
          news: false,
          gallery: false,
        },
      },
    });
    expect(texts(card, ".ov-tile")).toEqual(["Uge"]);
    unmountAll();
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card: important } = await mount(OVERVIEW, "thu-1000", {
      config: { paths: { important: false } },
    });
    expect(windowText(important)).toContain("Vigtigt for Ida");
    expect(all(important, "dialog .window-actions")).toEqual([]);
    unmountAll();
    const { card: bare } = await mount(OVERVIEW, "thu-1000", {
      config: {
        tabs: false,
        paths: {
          important: false,
          week: false,
          absence: false,
          news: false,
          gallery: false,
        },
      },
    });
    expect(all(bare, ".ov-nav")).toEqual([]);
  });

  it("leaves its tiles to Home Assistant's tabs, and keeps what waits for the family", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000");
    expect(all(card, ".ov-nav")).toEqual([]);
    expect(all(card, ".ov-tile")).toEqual([]);
    expect(card.shadowRoot?.textContent).toContain("Mangler jer");
  });
});
