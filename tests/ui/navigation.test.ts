import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { setLook } from "../../src/core/selection.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { OPENING_HOURS, todayOf } from "../fixtures/family.ts";
import { plansOf } from "../fixtures/plans.ts";
import { all, mount, type Card } from "../fixtures/mount.ts";
import { allDay, EVERY_CHANGE, local, plusDays, weekData } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type } from "./family-helpers.ts";
import {
  allowing,
  choose,
  commands,
  presence,
  sent,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";

// What changes something in Aula, or in what Aula Connect keeps: never sent by a tap that opens.
const CHANGES =
  /\/(save|add|delete|delete_repeat|report|undo|reply|answer|book|move|decline|seen|read|unread|clear|opened|shown)$/;

function changes(hass: FakeHass): unknown[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => CHANGES.test(String(message.type)));
}

function overview(options: Parameters<typeof presence>[0] = {}): ReturnType<typeof presence> {
  return presence({ ...options, tag: OVERVIEW });
}

// The window on top: the last dialog the card shows, as one over the sheet stands inside it.
function top(card: Card): HTMLDialogElement {
  return present(all(card, "dialog").at(-1)) as HTMLDialogElement;
}

function topText(card: Card): string {
  return top(card).textContent.replace(/⁠/g, "").replace(/\s+/g, " ").trim();
}

function titles(card: Card): string[] {
  return texts(card, "dialog .detail-title");
}

function label(card: Card, selector: string): string | null | undefined {
  return find(card, selector)
    .getAttribute("aria-label")
    ?.replace(/⁠/g, "")
    .replace(/\u00a0/g, " ");
}

function focused(card: Card): Element | null {
  return root(card).activeElement;
}

// Today locked for Ida, as Aula locks a day the institution is closed.
function lockedToday(lock: string | null, custody = true) {
  return commands({
    "aula_connect/plans/subscribe": (message) => {
      const plans = plansOf(message);
      const days = plans.days as Record<string, unknown>[];
      return {
        ...plans,
        custody,
        days: days.map((day) => (day.date === TODAY ? { ...day, locked: lock } : day)),
      };
    },
  });
}

describe("the overview's child", () => {
  it("opens the child's window from its name, with its times of the day shown and what can be done", async () => {
    const { card, hass } = await overview();
    expect(label(card, '[data-detail="child|1001"]')).toBe("Ida i dag");
    await tap(card, '[data-detail="child|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(topText(card)).toContain("Tider i dag Hentes 15.30 af Mor");
    // What changes the day stands by the day; only what keeps the child away is at the foot.
    expect(texts(card, "dialog .child-day button")).toEqual(["Ret tider", "Åbningstider"]);
    expect(texts(card, "dialog .window-actions button")).toEqual(["Meld ferie/fri", "Meld syg"]);
    expect(
      all(card, "dialog .child-day button, dialog .window-actions button").map(
        (button) => button.querySelector("ha-icon")?.getAttribute("icon") ?? null,
      ),
    ).toEqual(["mdi:pencil-outline", "mdi:clock-outline", "mdi:island", "mdi:thermometer"]);
    expect(all(card, '[data-detail^="child-pickup|"]')).toEqual([]);
    expect(location.search).toBe("?aula=presence-1001");
    await vi.advanceTimersByTimeAsync(0);
    expect(changes(hass)).toEqual([]);
  });

  it("tells the presence now and the day's times once each, not again in rows of their own", async () => {
    const { card } = await overview();
    await tap(card, '[data-detail="child|1001"]');
    expect(topText(card).match(/07\.05/g)).toHaveLength(1);
    expect(topText(card)).not.toContain("Planlagt");
    expect(topText(card)).not.toContain("Hentes af");
  });

  it("names the day the overview shows, not today, where it shows another day", async () => {
    const { card } = await overview({ clock: local("2026-10-29", "19:30") });
    expect(label(card, '[data-detail="child|1001"]')).toBe("Ida i morgen");
    await tap(card, '[data-detail="child|1001"]');
    expect(titles(card)).toEqual(["Ida i morgen"]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["Komme/gå · fredag 30. oktober"]);
    expect(topText(card)).not.toContain("Tider i dag");
    expect(topText(card)).toContain("Tider i morgen");
    // A sick report is for today, which is over: it is not offered for the day after.
    expect(texts(card, "dialog .window-actions button")).toEqual(["Meld ferie/fri"]);
  });

  it("opens the child's window from its sick mark", async () => {
    const { card } = await overview({
      today: (child) => ({
        ...todayOf(child),
        sick: { route: "aula", today: true, since: TODAY, wrote_yesterday: false },
      }),
    });
    await tap(card, '[data-detail="sick|1002"]');
    // Not coming today, its day shown is the next; the window tells what it is now too.
    expect(titles(card)).toEqual(["Oskar i morgen"]);
    expect(topText(card)).toContain("Nu Syg");
    expect(texts(card, "dialog .window-actions button").at(-1)).toBe("Skriv en besked");
  });

  it("leaves out what the child's logins do not allow, and says nothing of it", async () => {
    const { card } = await overview({ children: allowing([]) });
    await tap(card, '[data-detail="child|1001"]');
    expect(texts(card, "dialog .window-actions button")).toEqual([]);
    expect(texts(card, "dialog .child-day button")).toEqual(["Åbningstider"]);
    expect(topText(card)).toContain("Tider i dag Hentes 15.30 af Mor");
    expect(topText(card)).not.toContain("Kan ikke planlægges");
  });

  it("says the institution registers no presence where it registers none", async () => {
    const { card } = await overview({
      today: (child) => ({ ...todayOf(child), presence: null }),
    });
    await tap(card, '[data-detail="child|1001"]');
    expect(topText(card)).toContain("Institutionen registrerer ikke fremmøde for barnet i dag.");
  });

  it("opens the child's window from its vacation, which it shows in place of the presence", async () => {
    const { card, hass } = await overview({
      commands: commands({
        "aula_connect/vacations": (message) => ({
          vacations:
            message.child_id === 1001
              ? [{ id: 1, start: TODAY, end: "2026-10-30", comment: "", editable: true }]
              : [],
        }),
      }),
    });
    expect(label(card, '[data-detail="presence|1001"]')).toBe(
      "Ferie/fri til fre. 30. okt. – åbn Ida i dag",
    );
    await tap(card, '[data-detail="presence|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(topText(card)).toContain("Ferie/fri til fre. 30. okt.");
    expect(changes(hass)).toEqual([]);
  });

  it("says nothing of a presence not registered while the child is on a vacation", async () => {
    const { card } = await overview({
      today: (child) => ({ ...todayOf(child), presence: null }),
      commands: commands({
        "aula_connect/vacations": (message) => ({
          vacations:
            message.child_id === 1001
              ? [{ id: 1, start: TODAY, end: TODAY, comment: "", editable: true }]
              : [],
        }),
      }),
    });
    await tap(card, '[data-detail="presence|1001"]');
    expect(topText(card)).toContain("Ferie/fri i dag");
    expect(topText(card)).not.toContain("registrerer ikke fremmøde");
  });

  it("shows no times and offers no Ret tider without a school day ahead", async () => {
    const holiday = (start: string): Record<string, unknown> => ({
      ...weekData(start),
      lessons: [],
      birthdays: [],
      events: [allDay("h", "Ferie", "holiday", start, plusDays(start, 13))],
    });
    const { card } = await overview({
      week: (child, start) => (child.child_id === 1001 ? holiday(start) : weekData(start)),
    });
    await tap(card, '[data-detail="child|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(topText(card)).not.toContain("Tider i dag");
    expect(all(card, '[data-detail^="child-plan|"]')).toHaveLength(0);
  });

  it("shows no times of the day where Aula Connect sends none", async () => {
    const { card } = await overview({
      commands: commands({
        "aula_connect/plans/subscribe": () => {
          throw wsError("unknown_command", "Unknown command.");
        },
      }),
    });
    await tap(card, '[data-detail="child|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(topText(card)).not.toContain("Tider i dag");
    expect(all(card, '[data-detail^="child-plan|"]')).toHaveLength(0);
  });

  it("keeps showing the child it was opened on once the children's bar hides it", async () => {
    const { card } = await overview();
    await tap(card, '[data-detail="child|1001"]');
    const { card: bar } = await mount("aula-connect-children-card", "thu-1000");
    await tap(bar, ".kid-face", "Ida");
    await settled(card);
    expect(texts(card, ".ov-name")).toEqual(["Oskar"]);
    expect(titles(card)).toEqual(["Ida i dag"]);
  });
});

describe("the overview's times", () => {
  it("open Tider's sheet for the child and today from the time the day waits for", async () => {
    const { card, hass } = await overview();
    expect(label(card, '[data-detail="big|1001"]')).toBe("Mor henter 15.30 – ret Idas tider");
    await tap(card, '[data-detail="big|1001"]');
    expect(texts(card, "dialog #kg-title")).toEqual(["Ret tider"]);
    expect(texts(card, "dialog .kg-head .detail-meta")[0]).toContain("29. oktober");
    expect(texts(card, 'dialog .face-choice[aria-pressed="true"]')).toEqual(["IIda"]);
    expect(all(card, "dialog .detail-back")).toHaveLength(0);
    await tap(card, "dialog .detail-close");
    expect(focused(card)?.getAttribute("data-detail")).toBe("big|1001");
    expect(all(card, '[data-detail^="times|"]')).toEqual([]);
    expect(changes(hass)).toEqual([]);
  });

  it("open the child's window from its presence and from the line under the time", async () => {
    const { card } = await overview();
    expect(label(card, '[data-detail="presence|1001"]')).toBe("Mødt 07.05 – åbn Ida i dag");
    await tap(card, '[data-detail="presence|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
    await tap(card, "dialog .detail-close");
    const small = find(card, '[data-detail="small|1001"]');
    expect(small.getAttribute("title")).toBe("skole 08.00–\u206012.55 · åbent til 17.00");
    await tap(card, '[data-detail="small|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
  });

  it("open the child's window where the day is locked, which says why in Tider's words", async () => {
    const { card } = await overview({ commands: lockedToday("past") });
    expect(label(card, '[data-detail="big|1001"]')).toBe("Mor henter 15.30 – åbn Ida i dag");
    await tap(card, '[data-detail="big|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(topText(card)).toContain("Overstået. Kan ikke planlægges.");
    expect(texts(card, "dialog .window-actions button")).not.toContain("Ret tider");
  });

  it("open the child's window from the time of a locked day in the columns look too", async () => {
    setLook("columns");
    const { card } = await overview({ commands: lockedToday("past") });
    await tap(card, '[data-detail="big|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(topText(card)).toContain("Overstået. Kan ikke planlægges.");
  });

  it("open the child's window where the guardian may not plan for the child", async () => {
    const { card } = await overview({ commands: lockedToday(null, false) });
    await tap(card, '[data-detail="presence|1001"]');
    expect(topText(card)).toContain("Kun en forælder med forældremyndighed kan planlægge tiderne.");
  });

  it("open the child's window while the connection is down, and the sheet once it is back", async () => {
    const { card, hass } = await overview();
    hass.connection.emit("disconnected");
    await settled(card);
    await tap(card, '[data-detail="presence|1001"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
    const edit = find(card, '[data-detail="child-plan|1001|2026-10-29"]');
    expect(edit.getAttribute("aria-disabled")).toBe("true");
    await tap(card, '[data-detail="child-plan|1001|2026-10-29"]');
    expect(titles(card)).toEqual(["Ida i dag"]);
  });

  it("show nothing planned where Aula's planned time was only its default", async () => {
    const { card } = await overview({
      today: (child) => {
        const day = todayOf(child);
        const shown = day.presence as Record<string, unknown>;
        return { ...day, presence: { ...shown, planned_in: null, planned_out: null } };
      },
    });
    expect(texts(card, ".presence")).toEqual(["Mødt 07.05"]);
    await tap(card, '[data-detail="child|1002"]');
    expect(topText(card)).not.toContain("Planlagt");
    expect(topText(card)).not.toContain("Kommer");
  });
});

describe("the overview's hours", () => {
  it("open the institution's hours from the child's window, the day marked", async () => {
    const { card } = await overview();
    await tap(card, '[data-detail="small|1001"]');
    await tap(card, '[data-detail="child-hours|1001"]');
    expect(titles(card)).toEqual(["Åbningstider"]);
    expect(texts(card, 'dialog [aria-current="date"] .hours-when')).toEqual(["Man–Tors"]);
  });

  it("open the institution's hours from the school hours where they are the time shown", async () => {
    // With neither a plan nor Aula's day, nothing is waited for at a time.
    const { card } = await overview({
      today: (child) => ({ ...todayOf(child), presence: null }),
      commands: commands({
        "aula_connect/plans/subscribe": () => {
          throw wsError("unknown_command", "Unknown command.");
        },
      }),
    });
    expect(label(card, '[data-detail="school|1001"]')).toBe("08.00–12.55 – åbningstider");
    await tap(card, '[data-detail="school|1001"]');
    expect(titles(card)).toEqual(["Åbningstider"]);
    await tap(card, "dialog .detail-close");
    expect(focused(card)?.getAttribute("data-detail")).toBe("school|1001");
  });

  it("open the institution's hours from a closed day coming, that day marked", async () => {
    const closures = {
      ...OPENING_HOURS,
      closed_days: [{ name: "Planlægningsdag", start: "2026-11-02", end: "2026-11-02" }],
      days: OPENING_HOURS.days.map((day) =>
        day.date === "2026-11-02" ? { ...day, closed: true, open: null, close: null } : day,
      ),
    };
    const { card, hass } = await overview({
      commands: commands({ "aula_connect/opening_hours": () => closures }),
    });
    await tap(card, '.ov-coming-row [data-detail="closed|1001|2026-11-02"]');
    expect(titles(card)).toEqual(["Åbningstider"]);
    expect(texts(card, 'dialog [aria-current="date"] .hours-when')).toEqual(["Man"]);
    await tap(card, "dialog .detail-close");
    expect(focused(card)?.getAttribute("data-detail")).toBe("closed|1001|2026-11-02");
    expect(changes(hass)).toEqual([]);
  });

  it("are plain text where the institution's hours could not be had", async () => {
    const { card } = await overview({
      commands: commands({
        "aula_connect/opening_hours": (message) => {
          if (message.child_id === 1001) throw new Error("down");
          return OPENING_HOURS;
        },
      }),
    });
    expect(texts(card, ".ov-small")).toEqual([
      "skole 08.00–12.55",
      "går 14.30 · skole 08.00–14.30 · åbent til 17.00",
    ]);
    await tap(card, '[data-detail="small|1001"]');
    expect(all(card, '[data-detail^="child-hours|"]')).toEqual([]);
  });
});

describe("the overview's events of the whole day", () => {
  it("open their windows", async () => {
    // At 19:30 the institution has closed: Friday is the day shown.
    const { card } = await overview({ clock: local("2026-10-29", "19:30") });
    expect(texts(card, ".facts .fact-open")).toEqual(["Skolefoto", "Skolefoto"]);
    await tap(card, '[data-detail="fact|1001|e1"]');
    expect(titles(card)).toEqual(["Skolefoto"]);
    await tap(card, "dialog .detail-close");
    expect(focused(card)?.getAttribute("data-detail")).toBe("fact|1001|e1");
  });
});

describe("the week's holidays", () => {
  it("open their windows from their rows, as every other event does", async () => {
    const { card } = await mount("aula-connect-week-card", "before-holiday", {
      config: { children: [1001] },
    });
    await tap(card, '.holiday-row [data-detail="holiday|1001|h42"]');
    expect(titles(card)).toEqual(["Efterårsferie"]);
    await tap(card, "dialog .detail-close");
    expect(focused(card)?.getAttribute("data-detail")).toBe("holiday|1001|h42");
  });
});

describe("windows opened from the child's window", () => {
  it("go back one window only on a double tap of Tilbage", async () => {
    const { card } = await overview();
    await tap(card, '[data-detail="child|1001"]');
    await tap(card, '[data-detail="child-vacation|1001"]');
    const back = find(card, "dialog .detail-back");
    back.click();
    back.click();
    await settled(card);
    expect(titles(card)).toEqual(["Ida i dag"]);
  });

  it("open Tider's sheet over it, which Tilbage leaves for the child's window and X closes with it", async () => {
    const { card, hass } = await overview();
    await tap(card, '[data-detail="child|1001"]');
    await tap(card, '[data-detail="child-plan|1001|2026-10-29"]');
    expect(texts(card, "dialog #kg-title")).toEqual(["Ret tider"]);
    expect(focused(card)?.id).toBe("kg-title");
    expect(location.search).toBe("?aula=presence-1001");
    await tap(card, "dialog .kg-head .detail-back");
    await vi.advanceTimersByTimeAsync(0);
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(focused(card)?.getAttribute("data-detail")).toBe("child-plan|1001|2026-10-29");
    await tap(card, '[data-detail="child-plan|1001|2026-10-29"]');
    await tap(card, "dialog .kg-head .detail-close");
    await vi.advanceTimersByTimeAsync(0);
    expect(all(card, "dialog")).toHaveLength(0);
    expect(focused(card)?.getAttribute("data-detail")).toBe("child|1001");
    expect(location.search).toBe("");
    expect(changes(hass)).toEqual([]);
  });

  it("asks before Tilbage leaves what was written in the sheet, and goes back once answered", async () => {
    const { card } = await overview();
    await tap(card, '[data-detail="child|1001"]');
    await tap(card, '[data-detail="child-plan|1001|2026-10-29"]');
    await choose(card, "Send hjem");
    await tap(card, "dialog .kg-head .detail-back");
    expect(all(card, "dialog .kg-confirm")).toHaveLength(1);
    await tap(card, "dialog .kg-discard");
    expect(titles(card)).toEqual(["Ida i dag"]);
  });

  it("closes every window once the question X asked is answered", async () => {
    const { card } = await overview();
    await tap(card, '[data-detail="child|1001"]');
    await tap(card, '[data-detail="child-plan|1001|2026-10-29"]');
    await choose(card, "Send hjem");
    await tap(card, "dialog .kg-head .detail-close");
    await tap(card, "dialog .kg-keep");
    expect(texts(card, "dialog #kg-title")).toEqual(["Ret tider"]);
    await tap(card, "dialog .kg-head .detail-close");
    await tap(card, "dialog .kg-discard");
    expect(all(card, "dialog")).toHaveLength(0);
  });

  it("open the window that registers a vacation, which goes back by Tilbage", async () => {
    const { card, hass } = await overview();
    await tap(card, '[data-detail="child|1001"]');
    await tap(card, '[data-detail="child-vacation|1001"]');
    expect(titles(card)).toEqual(["Meld ferie/fri"]);
    await tap(card, "dialog .detail-back");
    await vi.advanceTimersByTimeAsync(0);
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(focused(card)?.getAttribute("data-detail")).toBe("child-vacation|1001");
    await tap(card, '[data-detail="child-vacation|1001"]');
    expect(titles(card)).toEqual(["Meld ferie/fri"]);
    expect(all(card, "dialog .face-choice")).toHaveLength(0);
    expect(topText(card)).not.toContain("Oskar");
    await tap(card, "dialog .detail-close");
    expect(all(card, "dialog")).toHaveLength(0);
    expect(changes(hass)).toEqual([]);
  });

  it("open the sick window, whose report offers the times of the coming days, and goes back to it", async () => {
    const { card, hass } = await overview({
      commands: commands({
        "aula_connect/sick/report": () => ({ route: "aula" }),
        "aula_connect/sick/check": () => ({
          route: "aula",
          child_found: true,
          same_institution: true,
          sick_today: false,
          would_send: true,
        }),
        "aula_connect/threads": () => ({ threads: [] }),
      }),
    });
    await tap(card, '[data-detail="child|1001"]');
    await tap(card, '[data-detail="child-sick|1001"]');
    expect(titles(card)).toEqual(["Meld syg"]);
    expect(changes(hass)).toEqual([]);
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .window-actions .filled-button", "Meld syg i dag");
    expect(sent(hass, "sick/report")).toHaveLength(1);
    await tap(card, '[data-detail="sick-times|1001"]');
    expect(texts(card, "dialog #kg-title")).toEqual(["Ret tider"]);
    expect(texts(card, "dialog .kg-head .detail-meta")[0]).toContain("30. oktober");
    await tap(card, "dialog .kg-head .detail-back");
    expect(topText(card)).toContain("Ida er meldt syg i dag");
    await tap(card, "dialog .detail-back");
    expect(titles(card)).toEqual(["Ida i dag"]);
    expect(sent(hass, "plan/save")).toEqual([]);
  });
});

describe("Coming and going's absence", () => {
  it("open the sick window, whose report offers the times of the coming days, and goes back to it", async () => {
    const { card, hass } = await presence({
      tab: "absence",
      commands: commands({
        "aula_connect/sick/report": () => ({ route: "aula" }),
        "aula_connect/sick/check": () => ({
          route: "aula",
          child_found: true,
          same_institution: true,
          sick_today: false,
          would_send: true,
        }),
        "aula_connect/threads": () => ({ threads: [] }),
        "aula_connect/vacations": () => ({ vacations: [] }),
        "aula_connect/vacation_requests": () => ({ requests: [] }),
      }),
    });
    await tap(card, '.absence-actions [data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .window-actions .filled-button", "Meld syg i dag");
    expect(sent(hass, "sick/report")).toHaveLength(1);
    await tap(card, '[data-detail="sick-times|1001"]');
    expect(texts(card, "dialog #kg-title")).toEqual(["Ret tider"]);
    expect(texts(card, "dialog .kg-head .detail-meta")[0]).toContain("30. oktober");
    await tap(card, "dialog .kg-head .detail-back");
    expect(topText(card)).toContain("Ida er meldt syg i dag");
    await tap(card, "dialog .detail-close");
    expect(all(card, "dialog")).toHaveLength(0);
    expect(sent(hass, "plan/save")).toEqual([]);
  });
});

describe("Tider's sheet", () => {
  it("opens the window that adds a name, whose name is offered on return and chosen only by a tap", async () => {
    const { card, hass } = await overview();
    await tap(card, '[data-detail="big|1001"]');
    await choose(card, "Hentes af");
    await write(card, "#kg-exit", "15:00");
    const who = find(card, "#kg-who", undefined, HTMLInputElement).value;
    expect(texts(card, "dialog .kg-option-label")).not.toContain("Moster Ane");
    await tap(card, "dialog .kg-add-name");
    expect(texts(card, "dialog dialog .detail-title")).toEqual(["Tilføj henteansvarlig"]);
    await type(card, "dialog dialog .pickup-name", "Moster Ane");
    await tap(card, "dialog dialog .window-actions .filled-button");
    expect(sent(hass, "pickup/add")).toHaveLength(1);
    await tap(card, "dialog dialog .detail-back");
    await vi.advanceTimersByTimeAsync(0);
    expect(all(card, "dialog dialog")).toHaveLength(0);
    expect(focused(card)?.getAttribute("data-detail")).toBe("kg-pickup");
    expect(texts(card, "dialog .kg-option-label")).toContain("Moster Ane");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe(who);
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("15.00");
    expect(sent(hass, "plan/save")).toEqual([]);
  });

  it("closes with every window from the X of a window over it", async () => {
    const { card } = await overview();
    await tap(card, '[data-detail="big|1001"]');
    await choose(card, "Hentes af");
    await tap(card, "dialog .kg-add-name");
    await tap(card, "dialog dialog .detail-close");
    expect(all(card, "dialog")).toHaveLength(0);
  });

  it("offers no name to add without the right to change who collects", async () => {
    const { card } = await overview({
      children: allowing(EVERY_CHANGE.filter((change) => change !== "presence_plans")),
    });
    await tap(card, '[data-detail="child|1001"]');
    expect(texts(card, "dialog .window-actions button")).not.toContain("Ret tider");
    expect(texts(card, "dialog .window-actions button")).not.toContain("Tilføj henteansvarlig");
  });

  it("waits for the connection before it opens the window that adds a name", async () => {
    const { card, hass } = await overview();
    await tap(card, '[data-detail="big|1001"]');
    await choose(card, "Hentes af");
    hass.connection.emit("disconnected");
    await settled(card);
    expect(find(card, "dialog .kg-add-name").getAttribute("aria-disabled")).toBe("true");
    await tap(card, "dialog .kg-add-name");
    expect(all(card, "dialog dialog")).toHaveLength(0);
  });
});
