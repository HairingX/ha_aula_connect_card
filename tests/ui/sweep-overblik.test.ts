import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child, WeekData } from "../../src/core/types.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { lostCommand, present, wsError, type FakeHass } from "../fake-hass.ts";
import { listed } from "../fixtures/listed.ts";
import { EVERY_UNREAD, notificationItems, todayOf } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { listing } from "../fixtures/listed.ts";
import { CHILDREN, EVERY_CHANGE, packItem } from "../fixtures/week.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { after, checks, NOT_DONE, outcomes, sentOf, UNKNOWN } from "./outcome-helpers.ts";

const NOTIFICATIONS = "aula-connect-notifications-card";
const SEEING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages"],
  allowed: [...EVERY_CHANGE, "clear_notifications"],
}));

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/unread/subscribe": () => EVERY_UNREAD,
    "aula_connect/notification/list": notificationItems,
    "aula_connect/notification/clear": () => ({ cleared: [{ kind: "pictures", count: 2 }] }),
    "aula_connect/refresh": () => ({}),
    ...overrides,
  };
}

async function mountOn(address: string, more: Commands = {}, language?: string) {
  history.replaceState(null, "", address);
  const mounted = await mount(NOTIFICATIONS, "thu-1000", {
    children: SEEING,
    commands: commands(more),
    ...(language === undefined ? {} : { language }),
  });
  await settled(mounted.card);
  return mounted;
}

/** Views no window should ever show. */
function broken(views: readonly string[]): string[] {
  return views.filter((view) =>
    /undefined|\bnull\b|NaN|\[object|\b(clear|step|after)[A-Z]\w+\b/.test(view),
  );
}

function clean(views: readonly string[]): void {
  expect(flashes(views)).toEqual([]);
  expect(blanks(views)).toEqual([]);
  expect(broken(views)).toEqual([]);
}

function held<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function openGallery(card: Card): Promise<void> {
  await tap(card, ".notif-clear button");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("clearing an area's notifications, through every answer", () => {
  it("records more than one view while it clears, and clears once with no flash", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures");
    await openGallery(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button", "Ryd notifikationer for Galleri");
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    clean(views);
    expect(sentOf(hass, "notification/clear")).toHaveLength(1);
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
  });

  it("says it sends while slow, sends once for a second tap, then says it was cleared", async () => {
    const answer = held<unknown>();
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": () => answer.promise,
    });
    await openGallery(card);
    const frames = recordFrames(card);
    find(card, "dialog .filled-button").click();
    await settled(card);
    const button = find(card, "dialog .filled-button");
    expect(button.disabled).toBe(true);
    expect(button.textContent).toContain("Sender");
    button.click();
    await settled(card);
    expect(sentOf(hass, "notification/clear")).toHaveLength(1);
    answer.resolve({ cleared: [{ kind: "pictures", count: 2 }] });
    await settled(card);
    const views = frames.stop();
    clean(views);
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
    expect(all(card, "dialog .filled-button")).toEqual([]);
  });

  it.each([
    ["home_assistant_error", "Det kunne ikke gøres i Aula lige nu. Prøv igen senere."],
    [
      "not_allowed",
      "Aula Connects indstillinger tillader ikke dette. Slå det til der, og prøv igen.",
    ],
  ])("offers it again after a refusal before it went: %s", async (code, said) => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": () => {
        throw wsError(code, "No");
      },
    });
    await openGallery(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    clean(frames.stop());
    expect(texts(card, "dialog .alert")).toEqual([said]);
    const button = find(card, "dialog .filled-button");
    expect(button.disabled).toBe(false);
    expect(button.textContent).toContain("Ryd notifikationer for Galleri");
    expect(sentOf(hass, "unsettled/check")).toEqual([]);
  });

  it("says a refusal of not_supported in words, never its code", async () => {
    const { card } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": () => {
        throw wsError("not_supported", "Not supported");
      },
    });
    await openGallery(card);
    await tap(card, "dialog .filled-button");
    const said = texts(card, "dialog .alert").join(" ");
    expect(said).not.toBe("");
    expect(said).not.toContain("not_supported");
    expect(find(card, "dialog .filled-button").disabled).toBe(false);
  });

  it("says it was cleared though Aula answered with an error", async () => {
    const { card } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": outcomes(["after"], {
        cleared: [{ kind: "pictures", count: 2 }],
      }),
    });
    await openGallery(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    clean(frames.stop());
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
    expect(texts(card, "dialog .after-error")).toEqual([after("notifikationerne er ryddet")]);
  });

  it("says not done and offers it again, sent once per tap", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": outcomes(["not_done", "ok"], {
        cleared: [{ kind: "pictures", count: 2 }],
      }),
    });
    await openGallery(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    expect(find(card, "dialog .filled-button").disabled).toBe(false);
    await tap(card, "dialog .filled-button");
    clean(frames.stop());
    expect(sentOf(hass, "notification/clear")).toHaveLength(2);
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
  });

  it("holds the change where it cannot be seen, and Tjek igen reads it back without sending", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": outcomes(["unknown"]),
      "aula_connect/unsettled/check": checks(["unknown", "done"]),
    });
    await openGallery(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    clean(frames.stop());
    expect(sentOf(hass, "notification/clear")).toHaveLength(1);
    expect(sentOf(hass, "unsettled/check")).toHaveLength(2);
    expect(windowText(card)).toContain("Notifikationerne for Galleri er ryddet.");
  });

  it("asks what became of the tap after the connection was lost, and holds it", async () => {
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": () => {
        throw lostCommand();
      },
    });
    await openGallery(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    hass.connection.emit("disconnected");
    await settled(card);
    hass.connection.emit("ready");
    await settled(card);
    await vi.advanceTimersByTimeAsync(2_000);
    await settled(card);
    clean(frames.stop());
    expect(sentOf(hass, "notification/clear")).toHaveLength(1);
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
    expect(all(card, "dialog .check-again")).toHaveLength(1);
  });

  it("holds a change refused as the same one not settled, never as a failure", async () => {
    const box: { hass?: FakeHass } = {};
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": () => {
        const connection = present(box.hass).connection;
        connection.unsettled = [
          listed({
            id: "u-own",
            command: "notification/clear",
            about: { from: null, to: null, kind: "pictures" },
          }),
        ];
        connection.listUnsettled();
        return outcomes(["unsettled"])();
      },
    });
    box.hass = hass;
    await openGallery(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    clean(frames.stop());
    expect(texts(card, "dialog .alert.error")).toEqual([]);
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
    expect(sentOf(hass, "notification/clear")).toHaveLength(1);
  });

  it("shows the window fresh when it is opened again after one cleared", async () => {
    const answer = held<unknown>();
    const { card, hass } = await mountOn("/aula/notifications?area=pictures", {
      "aula_connect/notification/clear": () => answer.promise,
    });
    await openGallery(card);
    find(card, "dialog .filled-button").click();
    await settled(card);
    await tap(card, "dialog .detail-close");
    expect(windowText(card)).toBe("");
    answer.resolve({ cleared: [{ kind: "pictures", count: 2 }] });
    await settled(card);
    expect(sentOf(hass, "notification/clear")).toHaveLength(1);
    expect(windowText(card)).toBe("");
  });

  it("clears every part in English with English words alone", async () => {
    const { card } = await mountOn(
      "/aula/notifications",
      {
        "aula_connect/notification/clear": () => ({
          cleared: [
            { kind: "posts", count: 3 },
            { kind: "pictures", count: 2 },
          ],
        }),
      },
      "en",
    );
    await tap(card, ".notif-clear button");
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    const views = frames.stop();
    clean(views);
    for (const view of views) expect(view).not.toMatch(/notifikation|Ryd |Områder|ryddet/);
  });
});

describe("the overview of what is unread while its items come", () => {
  it("shows an area's items after a slow answer with no blank or flash", async () => {
    const answer = held<unknown>();
    const { card } = await mountOn("/aula/notifications", {
      "aula_connect/notification/list": () => answer.promise,
    });
    const frames = recordFrames(card, (each) => texts(each, ".body, ha-card").join(" "));
    await tap(card, ".notif-area", "Kalender");
    answer.resolve(notificationItems({ kind: "calendar" }));
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    expect(broken(views)).toEqual([]);
    expect(texts(card, ".notif-item .news-title")).toEqual(["Skole-hjem-samtaler 3.B"]);
  });
});

const OVERVIEW = "aula-connect-overview-card";
const IDA = 1001;

function tickOptions(tick: Commands): MountOptions {
  return {
    today: todayOf,
    week: (child: Child): WeekData => {
      const data = scenarioNamed("thu-1000").data(child);
      return child.child_id === IDA
        ? { ...data, pack: { "2026-10-29": [{ ...packItem("Madpakke"), packed: false }] } }
        : data;
    },
    commands: tick,
  };
}

function pressed(card: Card, selector: string): string[] {
  return all(card, selector).map((item) => item.getAttribute("aria-pressed") ?? "");
}

function overviewText(card: Card): string {
  return texts(card, ".nx-child").join(" | ");
}

describe("the overview's ticks, through every answer", () => {
  it("ticks a task done while slow, once, and keeps it", async () => {
    const answer = held<unknown>();
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      tickOptions({ "aula_connect/task/tick": () => answer.promise }),
    );
    const frames = recordFrames(card, overviewText);
    await tap(card, ".nx-task-tick");
    expect(sentOf(hass, "task/tick")).toHaveLength(1);
    answer.resolve({});
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    expect(broken(views)).toEqual([]);
    expect(all(card, ".nx-tick-error")).toHaveLength(0);
    expect(sentOf(hass, "task/tick")[0]).toMatchObject({ child_id: IDA, done: true });
  });

  it.each([
    [wsError("not_found", "Task gone", "task_not_found"), "Det kan ikke længere få et flueben."],
    [
      wsError("not_found", "Not loaded", "entry_not_loaded"),
      "Aula Connects login er ikke indlæst lige nu.",
    ],
    [wsError("home_assistant_error", "Boom"), "Fluebenet blev ikke gemt. Prøv igen."],
    [lostCommand(), "Fluebenet blev ikke gemt. Prøv igen."],
  ])("takes a task's failing tick back and says why: %s", async (error, said) => {
    const answer = held<unknown>();
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      tickOptions({ "aula_connect/task/tick": () => answer.promise }),
    );
    const before = all(card, ".nx-task-tick").length;
    const frames = recordFrames(card, overviewText);
    await tap(card, ".nx-task-tick");
    answer.reject(error);
    await settled(card);
    expect(broken(frames.stop())).toEqual([]);
    expect(all(card, ".nx-task-tick")).toHaveLength(before);
    expect(texts(card, ".nx-tick-error").join(" ")).toContain(said);
  });

  it("takes a thing's failing tick back after a slow answer", async () => {
    const answer = held<unknown>();
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      tickOptions({ "aula_connect/pack/tick": () => answer.promise }),
    );
    const start = pressed(card, ".nx-chip-tick");
    await tap(card, ".nx-chip-tick");
    expect(pressed(card, ".nx-chip-tick")).not.toEqual(start);
    answer.reject(wsError("home_assistant_error", "Boom"));
    await settled(card);
    expect(pressed(card, ".nx-chip-tick")).toEqual(start);
    expect(sentOf(hass, "pack/tick")).toHaveLength(1);
    expect(texts(card, ".nx-tick-error")).toEqual(["Fluebenet blev ikke gemt. Prøv igen."]);
  });

  it("says a failing tick in English for an English user", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      ...tickOptions({
        "aula_connect/pack/tick": () => Promise.reject(wsError("home_assistant_error", "Boom")),
      }),
      language: "en",
    });
    await tap(card, ".nx-chip-tick");
    const said = texts(card, ".nx-tick-error").join(" ");
    expect(said).not.toBe("");
    expect(said).not.toMatch(/Fluebenet|Prøv/);
  });
});

describe("Venter på Aula while it reads back", () => {
  it("reads back once per tap while slow, and says what it found", async () => {
    const answer = held<unknown>();
    history.replaceState(null, "", "/aula/aula");
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: SEEING,
      today: todayOf,
      commands: { "aula_connect/unsettled/check": () => answer.promise },
    });
    hass.connection.last("aula_connect/unsettled/subscribe").callback(
      listing({
        id: "u-clear",
        command: "notification/clear",
        about: { from: null, to: null, kind: "pictures" },
      }),
    );
    await settled(card);
    const frames = recordFrames(card, (each) => texts(each, ".aula-pending").join(" "));
    await tap(card, ".aula-pending-check");
    await tap(card, ".aula-pending-check");
    expect(sentOf(hass, "unsettled/check")).toHaveLength(1);
    answer.resolve({ result: "unknown" });
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    expect(broken(views)).toEqual([]);
    expect(texts(card, ".aula-pending .family-sub").join(" ")).toContain(
      "Det kan ikke ses, om den gik igennem.",
    );
  });
});
