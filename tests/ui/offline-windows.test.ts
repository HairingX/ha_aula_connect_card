import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { wsError, type FakeHass } from "../fake-hass.ts";
import {
  ALBUM,
  ALBUMS,
  EVERY_UNREAD,
  MESSAGE_THREADS,
  notificationItems,
  POSTS,
  REQUESTS,
  THREAD_MESSAGES,
  THREADS,
  todayOf,
  VACATIONS,
} from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, EVERY_CHANGE, packChange, packItem } from "../fixtures/week.ts";
import { root, settled, tap, type } from "./family-helpers.ts";
import { checks, outcomes } from "./outcome-helpers.ts";
import {
  choose,
  commands,
  presence,
  row,
  save,
  TODAY,
  type Commands,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

const PRESENCE = "aula-connect-presence-card";
const PRIMARY = "dialog .window-actions .filled-button";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const EVERY: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages", "event_answers", "clear_notifications"],
}));

function sickToday(child: Child): unknown {
  return {
    ...todayOf(child),
    sick: {
      route: "aula",
      today: child.child_id === OSKAR.child_id,
      since: null,
      wrote_yesterday: false,
    },
  };
}

const ABSENCE: Commands = {
  "aula_connect/vacation_requests": (message) =>
    message.child_id === OSKAR.child_id ? REQUESTS : { requests: [] },
  "aula_connect/vacations": (message) =>
    message.child_id === OSKAR.child_id ? VACATIONS : { vacations: [] },
  "aula_connect/sick/report": () => ({ route: "aula" }),
  "aula_connect/sick/undo": () => ({ route: "aula" }),
  "aula_connect/threads": () => THREADS,
  "aula_connect/message/reply": () => null,
};

/** The sheet of Tider with a save for Ida not confirmed. */
const SHEET_SAVE: Opened = {
  name: "the sheet of Tider, a save not confirmed",
  open: async () => {
    const mounted = await presence({
      commands: commands({
        "aula_connect/plan/save": (message) => {
          if (message.child_id === IDA.child_id) throw wsError("unknown", "No answer");
          return { saved: true };
        },
      }),
    });
    const { card } = mounted;
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "1500");
    await write(card, "#kg-entry", "8");
    await save(card);
    return mounted;
  },
  buttons: ["dialog .kg-check"],
};

/** The sheet of Tider with a series delete not confirmed. */
const SHEET_DELETE: Opened = {
  name: "the sheet of Tider, a series delete not confirmed",
  open: () =>
    opened(
      presence({
        commands: commands({
          "aula_connect/plan/delete_repeat": () => {
            throw wsError("unknown", "No answer");
          },
        }),
      }),
      [row(IDA.child_id, TODAY)],
      ["dialog .kg-scope-open"],
      ["dialog .kg-delete-open"],
      ["dialog .kg-delete"],
    ),
  buttons: ["dialog .kg-check-delete"],
};

/** The sheet of Tider with a series delete not confirmed for each of two children. */
const SHEET_DELETES: Opened = {
  name: "the sheet of Tider, two series deletes not confirmed",
  open: async () => {
    const mounted = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": (message) =>
          plansOf({ ...message, child_id: IDA.child_id }),
        "aula_connect/plan/delete_repeat": () => {
          throw wsError("unknown", "No answer");
        },
      }),
    });
    const { card } = mounted;
    const last = async (selector: string): Promise<void> => {
      const button = all(card, selector).at(-1);
      if (button instanceof HTMLElement) button.click();
      await settled(card);
    };
    await tap(card, row(IDA.child_id, TODAY));
    for (const selector of ["dialog .kg-scope-open", "dialog .kg-delete-open", "dialog .kg-delete"])
      await last(selector);
    await last("dialog .kg-head .detail-close");
    await tap(card, "dialog .kg-for .choice", "Oskar");
    for (const selector of [
      "dialog .kg-scope-open",
      "dialog .kg-delete-open",
      "dialog .kg-delete",
      "dialog .kg-head .detail-close",
    ])
      await last(selector);
    return mounted;
  },
  buttons: ["dialog .kg-check-delete"],
};

/** A window that can send a change: how it is opened, and the buttons in it that send or check. */
interface Opened {
  readonly name: string;
  readonly open: () => Promise<{ card: Card; hass: FakeHass }>;
  readonly buttons: readonly string[];
}

async function opened(
  mounted: Promise<{ card: Card; hass: FakeHass }>,
  ...taps: readonly (readonly [string, string?])[]
): Promise<{ card: Card; hass: FakeHass }> {
  const { card, hass } = await mounted;
  for (const [selector, text] of taps) {
    await tap(card, selector, text);
    await settled(card);
  }
  return { card, hass };
}

const WINDOWS: readonly Opened[] = [
  {
    name: "the window that takes a sick report back",
    open: () =>
      opened(mount(PRESENCE, "thu-1000", { tab: "absence", today: sickToday, commands: ABSENCE }), [
        ".family-row .text-button",
        "Fortryd",
      ]),
    buttons: [PRIMARY],
  },
  {
    name: "the window that takes a sick report back, its change lost",
    open: () =>
      opened(
        mount(PRESENCE, "thu-1000", {
          tab: "absence",
          today: sickToday,
          commands: { ...ABSENCE, "aula_connect/sick/undo": outcomes(["lost"]) },
        }),
        [".family-row .text-button", "Fortryd"],
        [PRIMARY, "Fortryd sygemeldingen"],
      ),
    buttons: ["dialog .check-again button"],
  },
  {
    name: "the window that reports a child sick",
    open: () =>
      opened(
        mount(PRESENCE, "thu-1000", { tab: "absence", today: todayOf, commands: ABSENCE }),
        ['[data-detail="sick"]'],
        ["dialog .face-choice", "Ida"],
      ),
    buttons: [PRIMARY],
  },
  {
    name: "the window that says a child is reported sick",
    open: () =>
      opened(
        mount(PRESENCE, "thu-1000", { tab: "absence", today: todayOf, commands: ABSENCE }),
        ['[data-detail="sick"]'],
        ["dialog .face-choice", "Ida"],
        [PRIMARY],
      ),
    buttons: ["dialog .done-line .text-button"],
  },
  {
    name: "the window that registers a vacation",
    open: () =>
      opened(mount(PRESENCE, "thu-1000", { tab: "absence", today: todayOf, commands: ABSENCE }), [
        '[data-detail="vacation-add"]',
      ]),
    buttons: [PRIMARY],
  },
  {
    name: "the window that deletes a vacation",
    open: () =>
      opened(mount(PRESENCE, "thu-1000", { tab: "absence", today: todayOf, commands: ABSENCE }), [
        '.family-row [data-detail^="vacation|"]',
      ]),
    buttons: ["dialog .filled-button.danger"],
  },
  {
    name: "the window that answers a vacation request",
    open: () =>
      opened(mount(PRESENCE, "thu-1000", { tab: "absence", today: todayOf, commands: ABSENCE }), [
        ".family-row",
        "Juleferie",
      ]),
    buttons: [PRIMARY],
  },
  {
    name: "the window that adds a name who collects",
    open: () => opened(presence({ tab: "pickup" }), ['[data-detail="pickup-add"]']),
    buttons: [PRIMARY],
  },
  {
    name: "the window that deletes a name who collects",
    open: () =>
      opened(
        presence({
          tab: "pickup",
          commands: commands({ "aula_connect/pickup/delete": () => ({ deleted: true }) }),
        }),
        ['[data-detail="pickup|Mormor Grethe"]'],
      ),
    buttons: ["dialog .filled-button.danger"],
  },
  {
    name: "the window that deletes a name who collects, its delete not confirmed",
    open: () =>
      opened(
        presence({
          tab: "pickup",
          config: { children: [IDA.child_id] },
          commands: commands({ "aula_connect/pickup/delete": outcomes(["unknown"]) }),
        }),
        ['[data-detail="pickup|Mormor Grethe"]'],
        ["dialog .filled-button.danger"],
      ),
    buttons: ["dialog .kg-check-held"],
  },
  {
    name: "the overview's window of a child's presence",
    open: () =>
      opened(
        mount("aula-connect-overview-card", "thu-1000", { today: todayOf, commands: ABSENCE }),
        [".presence", "I skole"],
      ),
    buttons: ["dialog .window-actions .filled-button"],
  },
  {
    name: "the window that answers an invitation",
    open: () =>
      opened(
        mount("aula-connect-week-card", "thu-1930-meeting", {
          children: EVERY,
          config: { children: [IDA.child_id] },
        }),
        ['.focus-day [data-block="timetable"] .more'],
        ['.opens[data-detail$="|4712"]'],
        ['[aria-labelledby="answer-choice"] .choice', "Deltager ikke"],
      ),
    buttons: ["dialog .event-act .window-actions .filled-button"],
  },
  {
    name: "the window that books a meeting's time",
    open: () =>
      opened(
        mount("aula-connect-week-card", "thu-1930-meeting", {
          children: EVERY,
          config: { children: [IDA.child_id] },
        }),
        ['.focus-day [data-block="timetable"] .more'],
        ['.opens[data-detail$="|4711"]'],
        ["dialog .event-act .filled-button.tonal", "Skift tidspunkt"],
      ),
    buttons: ["dialog .event-act .window-actions .filled-button"],
  },
  {
    name: "the window that declines a meeting",
    open: () =>
      opened(
        mount("aula-connect-week-card", "thu-1930-meeting", {
          children: EVERY,
          config: { children: [IDA.child_id] },
        }),
        ['.focus-day [data-block="timetable"] .more'],
        ['.opens[data-detail$="|4711"]'],
        ["dialog .event-act .text-button", "Afslå samtalen"],
      ),
    buttons: ["dialog .event-act .filled-button.danger"],
  },
  {
    name: "a thread's window",
    open: () =>
      opened(
        mount("aula-connect-messages-card", "thu-1000", {
          children: EVERY,
          commands: {
            "aula_connect/messages/subscribe": () => MESSAGE_THREADS,
            "aula_connect/thread": () => THREAD_MESSAGES,
          },
        }),
        ['[data-detail="thread|601"]'],
      ),
    buttons: ["dialog .window-actions button"],
  },
  {
    name: "a post's window",
    open: () =>
      opened(
        mount("aula-connect-news-card", "thu-1000", {
          children: EVERY,
          commands: { "aula_connect/posts/subscribe": () => POSTS },
        }),
        ['[data-detail="post|9001"]'],
      ),
    buttons: [PRIMARY],
  },
  {
    name: "an album's window",
    open: () =>
      opened(
        mount("aula-connect-gallery-card", "thu-1000", {
          children: EVERY,
          commands: {
            "aula_connect/albums/subscribe": () => ALBUMS,
            "aula_connect/album": () => ALBUM,
          },
        }),
        ['[data-detail="album|701"]'],
      ),
    buttons: [PRIMARY],
  },
  {
    name: "the window that clears notifications",
    open: async () => {
      history.replaceState(null, "", "/aula/notifikationer?omraade=galleri");
      return opened(
        mount("aula-connect-notifications-card", "thu-1000", {
          children: EVERY,
          commands: {
            "aula_connect/unread/subscribe": () => EVERY_UNREAD,
            "aula_connect/notifications/items": notificationItems,
          },
        }),
        [".notif-clear button"],
      );
    },
    buttons: [PRIMARY],
  },
  {
    name: "the window that changes what is brought",
    open: () =>
      opened(
        mount("aula-connect-overview-card", "thu-1000", {
          week: (child) => ({
            ...scenarioNamed("thu-1000").data(child),
            pack: { "2026-10-29": [packItem("Idrætstaske", { subject: "IDR" })] },
            things: [{ name: "Idrætstaske", icon: "mdi:bag-personal" }],
          }),
        }),
        [".ov-pack .pack-edit"],
      ),
    buttons: [PRIMARY],
  },
  {
    name: "a thing's window, with a change to delete",
    open: () =>
      opened(
        mount("aula-connect-overview-card", "thu-1000", {
          config: { children: [IDA.child_id] },
          week: (child) => ({
            ...scenarioNamed("thu-1000").data(child),
            pack: { "2026-10-29": [packItem("Idrætstaske", { subject: "IDR", changed: true })] },
            changes: [packChange("c1", { from: "2026-10-29", to: "2026-10-29" })],
            things: [],
          }),
        }),
        [".ov-pack button.pack-item"],
      ),
    buttons: ["dialog .pack-delete"],
  },
  {
    name: "the sick window, a message read back as not sent",
    open: () =>
      opened(
        mount(PRESENCE, "thu-1000", {
          tab: "absence",
          config: { vacation: false },
          today: todayOf,
          commands: {
            ...ABSENCE,
            "aula_connect/message/reply": outcomes(["lost"]),
            "aula_connect/check": checks(["not_done"]),
          },
        }),
        ['[data-detail="sick"]'],
        ["dialog .face-choice", "Ida"],
        [PRIMARY, "Meld syg i dag og send besked"],
        ["dialog .check-again button", "Tjek igen"],
      ),
    buttons: [PRIMARY],
  },
  {
    name: "the sick window, its report lost",
    open: () =>
      opened(
        mount(PRESENCE, "thu-1000", {
          tab: "absence",
          config: { vacation: false, sick_write: false },
          today: todayOf,
          commands: { ...ABSENCE, "aula_connect/sick/report": outcomes(["lost"]) },
        }),
        ['[data-detail="sick"]'],
        ["dialog .face-choice", "Ida"],
        [PRIMARY, "Meld syg i dag"],
      ),
    buttons: ["dialog .check-again button"],
  },
  {
    name: "the window that adds a name who collects, its add lost",
    open: async () => {
      const mounted = await presence({
        tab: "pickup",
        config: { children: [IDA.child_id] },
        commands: commands({ "aula_connect/pickup/add": outcomes(["lost"]) }),
      });
      await tap(mounted.card, '[data-detail="pickup-add"]');
      await type(mounted.card, "dialog .pickup-name", "Moster Ane");
      await tap(mounted.card, PRIMARY);
      await settled(mounted.card);
      return mounted;
    },
    buttons: ["dialog .kg-check-held"],
  },
  {
    name: "the window that answers an invitation, its answer lost",
    open: () =>
      opened(
        mount("aula-connect-week-card", "thu-1930-meeting", {
          children: EVERY,
          config: { children: [IDA.child_id] },
          commands: { "aula_connect/event/answer": outcomes(["lost"]) },
        }),
        ['.focus-day [data-block="timetable"] .more'],
        ['.opens[data-detail$="|4712"]'],
        ['[aria-labelledby="answer-choice"] .choice', "Deltager ikke"],
        ["dialog .event-act .window-actions .filled-button"],
      ),
    buttons: ["dialog .check-again button"],
  },
  SHEET_SAVE,
  SHEET_DELETE,
  SHEET_DELETES,
];

/**
 * Opens `window`, takes the connection down, and returns each of its buttons that sends or checks
 * and is not turned off and described by a note in the window.
 */
async function waiting(window: Opened): Promise<string[]> {
  const off: string[] = [];
  const { card, hass } = await window.open();
  hass.connection.connected = false;
  hass.connection.emit("disconnected");
  await settled(card);
  for (const selector of window.buttons) {
    const buttons = all(card, selector);
    if (buttons.length === 0) off.push(`${window.name}: no ${selector}`);
    for (const button of buttons) {
      const note = button.getAttribute("aria-describedby");
      const said = note === null ? null : root(card).getElementById(note);
      if (button.getAttribute("aria-disabled") !== "true" || !said?.closest("dialog"))
        off.push(`${window.name}: ${button.textContent.trim()}`);
    }
  }
  unmountAll();
  history.replaceState(null, "", location.pathname);
  return off;
}

describe("every window that can send a change, the connection down while it is open", () => {
  it("turns each button that sends or checks off, described by a note in the window", async () => {
    const off: string[] = [];
    for (const window of WINDOWS) off.push(...(await waiting(window)));
    expect(off).toEqual([]);
  });
});

/** Opens `window` and returns each id given to more than one element of the card. */
async function twice(window: Opened): Promise<string[]> {
  const { card } = await window.open();
  const ids = [...root(card).querySelectorAll("[id]")].map((element) => element.id);
  unmountAll();
  history.replaceState(null, "", location.pathname);
  return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].map(
    (id) => `${window.name}: ${id}`,
  );
}

describe("every window that can send a change", () => {
  it("gives no id to more than one element, as a note is found by its id", async () => {
    const found: string[] = [];
    for (const window of WINDOWS) found.push(...(await twice(window)));
    expect(found).toEqual([]);
  });
});

describe("Uge with a change of what is brought listed under this week and next", () => {
  it("gives no id to more than one element, the connection down", async () => {
    const lasting = packChange("c-open", { from: "2026-10-29", to: null });
    const { card, hass } = await mount("aula-connect-week-card", "thu-1010", {
      config: { children: [IDA.child_id] },
      week: (child) => ({ ...scenarioNamed("thu-1010").data(child), changes: [lasting] }),
    });
    hass.connection.emit("disconnected");
    await settled(card);
    expect(all(card, ".week-changes")).toHaveLength(2);
    const ids = [...root(card).querySelectorAll("[id]")].map((element) => element.id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });
});

describe("the sheet of Tider, the connection down", () => {
  it("describes each child's Tjek igen of a series delete by a note of its own", async () => {
    const { card } = await SHEET_DELETES.open();
    const notes = all(card, "dialog .kg-check-delete").map((button) =>
      button.getAttribute("aria-describedby"),
    );
    expect(notes).toHaveLength(2);
    expect(new Set(notes).size).toBe(2);
  });

  it("turns Tjek igen of a save not confirmed off, described by why it waits", async () => {
    expect(await waiting(SHEET_SAVE)).toEqual([]);
  });

  it("turns Tjek igen of a series delete not confirmed off, described by why it waits", async () => {
    expect(await waiting(SHEET_DELETE)).toEqual([]);
  });
});
