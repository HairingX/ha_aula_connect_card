import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child, UnsettledChange } from "../../src/core/types.ts";
import { Ledger } from "../../src/ui/ledger.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { wsError, type FakeHass } from "../fake-hass.ts";
import { todayOf, VACATIONS } from "../fixtures/family.ts";
import { mount, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { find, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { checks, outcomes, sentOf } from "./outcome-helpers.ts";
import { commands, presence, usePresenceTests } from "./presence-helpers.ts";
import { listedChange } from "../fixtures/unsettled.ts";

usePresenceTests();

const PRESENCE = "aula-connect-presence-card";
const OVERVIEW = "aula-connect-overview-card";
const ROW = ".aula-pending .family-row";
const PRIMARY = "dialog .window-actions .filled-button";
const CHECK = "dialog .check-again button";
const UNSETTLED = "aula_connect/unsettled/subscribe";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const EVERY: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages", "event_answers", "clear_notifications"],
}));

/** Ida's sick report today, as Aula Connect lists it sent from another device. */
const SICK: UnsettledChange = listedChange({
  id: "u-7",
  change: "sick/report",
  arguments: { entry_id: IDA.entry_id, child_id: IDA.child_id },
  sent: "2026-10-29T08:00:00+00:00",
  status: "unknown",
});

function notSick(child: Child): Record<string, unknown> {
  return {
    ...todayOf(child),
    sick: { route: "aula", today: false, since: null, wrote_yesterday: false },
  };
}

/** Answers the subscription of the changes not settled with `listed`, or refuses it with `error`. */
function listing(listed: readonly UnsettledChange[] | Error) {
  return (hass: FakeHass): void => {
    hass.connection.feeds = {
      ...hass.connection.feeds,
      [UNSETTLED]: () => {
        if (listed instanceof Error) throw listed;
        return { changes: listed };
      },
    };
  };
}

function overview(found: "done" | "not_done" | "unknown", listed = [SICK]) {
  history.replaceState(null, "", "/aula/aula");
  return mount(OVERVIEW, "thu-1000", {
    children: EVERY,
    today: notSick,
    commands: { "aula_connect/check": checks([found]) },
    setup: listing(listed),
  });
}

function fravaer(
  more: Record<string, (message: Record<string, unknown>) => unknown>,
  setup = listing([]),
) {
  return mount(PRESENCE, "thu-1000", {
    tab: "absence",
    config: { sick_write: false },
    children: EVERY,
    today: notSick,
    commands: { "aula_connect/check": checks(["unknown"]), ...more },
    setup,
  });
}

/** Mounts the card of `tag` on the connection of `hass`, at the page the address names. */
async function pageOf(hass: FakeHass, tag: string, config: Record<string, unknown> = {}) {
  const card = document.createElement(tag) as Card;
  card.setConfig({ type: `custom:${tag}`, ...config });
  card.hass = hass;
  document.body.append(card);
  await settled(card);
  return card;
}

async function pushListed(card: Card, hass: FakeHass, listed: readonly UnsettledChange[]) {
  for (const sub of hass.connection.subscriptions)
    if (sub.message.type === UNSETTLED) sub.callback({ changes: listed });
  await settled(card);
}

describe("the changes Aula Connect lists as not settled", () => {
  it("are listed on the overview after a reload, read back by their id through the entry listing them", async () => {
    const { card, hass } = await overview("done");
    expect(texts(card, `${ROW} .family-title`)).toEqual([
      "Sygemelding af Ida i dag, sendt som Lise Testesen",
    ]);
    await tap(card, ".aula-pending-check");
    expect(sentOf(hass, "check")).toEqual([
      { type: "aula_connect/check", entry_id: IDA.entry_id, unsettled_id: "u-7" },
    ]);
    // Aula Connect's list decides when it is settled: a login with some of its children reads
    // back only theirs.
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Fundet gennemført for Ida."]);
    expect(texts(card, ".aula-pending-check")).toEqual(["Tjek igen"]);
    await pushListed(card, hass, []);
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Ændringen gik igennem."]);
    expect(texts(card, ".aula-pending-check")).toEqual([]);
  });

  it("say what was found once the list drops it, however long after the check", async () => {
    const { card, hass } = await overview("done");
    await tap(card, ".aula-pending-check");
    // The rest is read back from another login's phone a minute later.
    await vi.advanceTimersByTimeAsync(60_000);
    await pushListed(card, hass, []);
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Ændringen gik igennem."]);
  });

  it("hold one read back from here while Aula Connect still lists it, saying what was found for the login's children", async () => {
    const { card, hass } = await overview("not_done");
    await tap(card, ".aula-pending-check");
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Fundet ikke gennemført for Ida."]);
    await tap(card, `${ROW} .family-open`);
    const page = await pageOf(hass, PRESENCE, { sick_write: false });
    await tap(page, "dialog .face-choice", "Ida");
    expect(windowText(page)).toContain("Fundet ikke gennemført for Ida.");
    expect(texts(page, CHECK)).toEqual(["Tjek igen"]);
    expect(find(page, PRIMARY, "Meld syg i dag").disabled).toBe(true);
  });

  it("say one read back from here is read back, never offered again, until its answer comes", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: EVERY,
      today: notSick,
      // The read back takes its time.
      commands: { "aula_connect/check": () => new Promise(() => undefined) },
      setup: listing([SICK]),
    });
    await tap(card, ".aula-pending-check");
    await pushListed(card, hass, [SICK]);
    expect(sentOf(hass, "check")).toHaveLength(1);
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Tjekker…"]);
    expect(find(card, ".aula-pending-check").disabled).toBe(true);
  });

  it("leave a window opened after the overview found one done showing it done", async () => {
    const { card, hass } = await overview("done");
    await tap(card, ".aula-pending-check");
    await pushListed(card, hass, []);
    await tap(card, `${ROW} .family-open`);
    const page = await pageOf(hass, PRESENCE, { sick_write: false });
    await tap(page, "dialog .face-choice", "Ida");
    expect(windowText(page)).toContain("Ida er meldt syg i dag");
    expect(texts(page, CHECK)).toEqual([]);
    expect(sentOf(hass, "sick/report")).toEqual([]);
  });

  it("leave a window opened after the overview found one not done offering it again", async () => {
    const { card, hass } = await overview("not_done");
    await tap(card, ".aula-pending-check");
    await pushListed(card, hass, []);
    await tap(card, `${ROW} .family-open`);
    const page = await pageOf(hass, PRESENCE, { sick_write: false });
    await tap(page, "dialog .face-choice", "Ida");
    expect(texts(page, CHECK)).toEqual([]);
    expect(find(page, PRIMARY, "Meld syg i dag").disabled).toBe(false);
  });

  it("leave a window opened after the overview still could not see one holding it", async () => {
    const { card, hass } = await overview("unknown");
    await tap(card, ".aula-pending-check");
    await tap(card, `${ROW} .family-open`);
    const page = await pageOf(hass, PRESENCE, { sick_write: false });
    await tap(page, "dialog .face-choice", "Ida");
    expect(texts(page, CHECK)).toEqual(["Tjek igen"]);
    expect(find(page, PRIMARY, "Meld syg i dag").disabled).toBe(true);
  });

  it("leave a window offering one Aula Connect settled since the overview could not see it", async () => {
    const { card, hass } = await overview("unknown");
    await tap(card, ".aula-pending-check");
    await pushListed(card, hass, []);
    history.replaceState(null, "", "/aula/fravaer?aula=sygemeld");
    const page = await pageOf(hass, PRESENCE, { sick_write: false });
    await tap(page, "dialog .face-choice", "Ida");
    expect(texts(page, CHECK)).toEqual([]);
    await tap(page, PRIMARY, "Meld syg i dag");
    expect(sentOf(hass, "sick/report")).toHaveLength(1);
  });

  it("hold back a vacation for the days of a listed delete, as after a reload", async () => {
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      config: { sick: false },
      children: EVERY,
      today: todayOf,
      commands: {
        "aula_connect/vacation_requests": () => ({ requests: [] }),
        "aula_connect/vacations": (message) =>
          message.child_id === OSKAR.child_id ? VACATIONS : { vacations: [] },
        "aula_connect/vacation/add": () => null,
      },
      setup: listing([
        listedChange({
          id: "u-del",
          change: "vacation/delete",
          arguments: { entry_id: OSKAR.entry_id, vacation_id: 71 },
          children: [OSKAR.child_id],
          sent: "2026-10-29T08:00:00+00:00",
          status: "unknown",
        }),
      ]),
    });
    await tap(card, '[data-detail="vacation-add"]');
    await type(card, 'dialog input[type="date"]', "2026-12-22");
    expect(find(card, PRIMARY, "Meld ferie/fri").disabled).toBe(true);
    expect(sentOf(hass, "vacation/add")).toEqual([]);
  });

  it("are not listed for a child the user is not listed", async () => {
    const { card } = await overview("unknown", [
      { ...SICK, arguments: { entry_id: IDA.entry_id, child_id: 9999 } },
    ]);
    expect(texts(card, ROW)).toEqual([]);
  });

  it("hold a change this tab sends once while it is on its way, though Aula Connect lists it too", async () => {
    const { card, hass } = await fravaer({
      "aula_connect/sick/report": () => new Promise(() => undefined),
    });
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await pushListed(card, hass, [{ ...SICK, status: "sending" }]);
    const { aula } = recordsFor(hass.connection);
    expect(aula.entries().map((entry) => [entry.status, entry.unsettledId])).toEqual([
      ["sending", undefined],
    ]);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    expect(find(card, PRIMARY, "Meld syg i dag").disabled).toBe(true);
  });

  it("hold a change refused as the same is not settled, read back by the id listed", async () => {
    const { card, hass } = await fravaer({ "aula_connect/sick/report": outcomes(["unsettled"]) });
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await pushListed(card, hass, [SICK]);
    await tap(card, CHECK);
    expect(sentOf(hass, "check")).toEqual([
      { type: "aula_connect/check", entry_id: IDA.entry_id, unsettled_id: "u-7" },
    ]);
    expect(sentOf(hass, "sick/report")).toHaveLength(1);
  });

  it("hold nothing of a change whose login was gone as it was made ready, and offer it again", async () => {
    let at = 0;
    const { card, hass } = await fravaer({
      "aula_connect/sick/report": () => {
        at += 1;
        if (at === 1) throw wsError("not_found", "The Aula Connect entry is not loaded");
        return null;
      },
    });
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
    expect(texts(card, CHECK)).toEqual([]);
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(sentOf(hass, "sick/report")).toHaveLength(2);
  });

  it("are left to the card's own memory by an Aula Connect that lists none", async () => {
    const { card, hass } = await fravaer(
      { "aula_connect/sick/report": outcomes(["lost"]) },
      listing(wsError("unknown_command", "Unknown command.")),
    );
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, CHECK);
    expect(sentOf(hass, "check")).toEqual([
      {
        type: "aula_connect/check",
        change: "sick/report",
        entry_id: IDA.entry_id,
        child_id: IDA.child_id,
      },
    ]);
    expect(sentOf(hass, "sick/report")).toHaveLength(1);
  });

  it("hold a name who collects on Henteansvarlige, read back by its id", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [IDA.child_id] },
      commands: commands({ "aula_connect/check": checks(["unknown"]) }),
      setup: listing([
        {
          ...SICK,
          id: "u-9",
          change: "pickup/add",
          arguments: { entry_id: IDA.entry_id, child_ids: [IDA.child_id], name: "Faster Ruth" },
        },
      ]),
    });
    expect(texts(card, ".pickup-held .kg-error")).toEqual([
      "Det kan ikke ses, om Faster Ruth blev tilføjet.",
    ]);
    await tap(card, ".pickup-held .kg-check-held");
    expect(sentOf(hass, "check")).toEqual([
      { type: "aula_connect/check", entry_id: IDA.entry_id, unsettled_id: "u-9" },
    ]);
  });

  it("hold a name who collects read back here while Aula Connect still lists it, saying what was found for the login's children", async () => {
    const add: UnsettledChange = {
      ...SICK,
      id: "u-9",
      change: "pickup/add",
      arguments: { entry_id: IDA.entry_id, child_ids: [IDA.child_id], name: "Faster Ruth" },
    };
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [IDA.child_id] },
      commands: commands({ "aula_connect/check": checks(["not_done"]) }),
      setup: listing([add]),
    });
    await tap(card, ".pickup-held .kg-check-held");
    expect(texts(card, ".pickup-held .kg-error")).toEqual([
      "Fundet ikke gennemført for Ida. Det kan ikke ses, om Faster Ruth blev tilføjet.",
    ]);
    // Dropped, what was found is said for a moment.
    await pushListed(card, hass, []);
    expect(texts(card, ".pickup-held .kg-error")).toEqual([
      "Faster Ruth blev ikke tilføjet og kan tilføjes igen.",
    ]);
  });

  it.each([
    ["not_done", "Ændringen gik ikke igennem og kan laves igen.", "mdi:alert-circle"],
    ["done", "Ændringen gik igennem.", "mdi:check-circle"],
  ] as const)(
    "say on Tider and in the snackbar what was found of a day once the list drops it: %s",
    async (result, said, mark) => {
      const save = listedChange({
        ...SICK,
        id: "u-11",
        change: "plan/save",
        arguments: {
          entry_id: IDA.entry_id,
          child_id: IDA.child_id,
          date: "2026-10-29",
          exit_type: "picked_up_by",
          entry: "08:00",
          exit: "15:10",
          exit_with: "Mormor Grethe",
          self_decider_start: null,
          self_decider_end: null,
          comment: "",
          spare_time: null,
          repeat: "never",
          repeat_to: null,
        },
      });
      const { card, hass } = await presence({
        config: { children: [IDA.child_id] },
        commands: commands({ "aula_connect/check": checks([result]) }),
        setup: listing([save]),
      });
      await tap(card, ".kg-snack-check");
      await pushListed(card, hass, []);
      const row = '[data-row="1001|2026-10-29"]';
      expect(texts(card, ".kg-snack-text")).toEqual([said]);
      expect(find(card, row).getAttribute("aria-label")).toContain(said);
      expect(find(card, `${row} .kg-row-mark`, undefined, HTMLElement).getAttribute("icon")).toBe(
        mark,
      );
    },
  );

  it("say what every ledger found, each read where its changes are shown", async () => {
    const read = new Set<unknown>();
    const said = vi.spyOn(Ledger.prototype, "said");
    said.mockImplementation(function (this: Ledger) {
      read.add(this);
      return [];
    });
    try {
      const { hass } = await presence({ config: { children: [IDA.child_id] } });
      await pageOf(hass, OVERVIEW);
      const records = recordsFor(hass.connection);
      const ledgers = Object.values(records).filter((each) => each instanceof Ledger);
      expect(ledgers).toHaveLength(2);
      expect(ledgers.filter((each) => !read.has(each))).toEqual([]);
    } finally {
      said.mockRestore();
    }
  });

  it("hold a name deleted on Henteansvarlige, named by the list of who collects", async () => {
    const { card } = await presence({
      tab: "pickup",
      config: { children: [IDA.child_id] },
      setup: listing([
        {
          ...SICK,
          id: "u-10",
          change: "pickup/delete",
          arguments: { entry_id: IDA.entry_id, pickup_id: 501 },
        },
      ]),
    });
    expect(texts(card, ".pickup-held .kg-error")).toEqual([
      "Det kan ikke ses, om Mormor Grethe blev slettet.",
    ]);
  });
});
