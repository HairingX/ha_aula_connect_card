import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child, ListedStatus } from "../../src/core/types.ts";
import { addressOf } from "../../src/ui/aula-pending.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { sendingOffContract, type FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { listed, listing, type ListedFields } from "../fixtures/listed.ts";
import { all, mount, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { settled, tap, texts } from "./family-helpers.ts";
import { checks, sentOf } from "./outcome-helpers.ts";
import { usePresenceTests } from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const ROW = ".aula-pending .family-row";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages", "clear_notifications"],
}));
const SICK: ListedFields = {
  id: "u-sick",
  command: "sick/report",
  children: [IDA.child_id],
  about: { from: "2026-10-29", to: "2026-10-29" },
};
const REPLY: ListedFields = {
  id: "u-reply",
  command: "thread/reply",
  title: "Tur til skoven fredag",
  text: "Tak, vi husker det.",
  about: { from: null, to: null, thread_id: 601 },
};
const CLEAR: ListedFields = {
  id: "u-clear",
  command: "notification/clear",
  about: { from: null, to: null, kind: "pictures" },
};

function day(child: Child): Record<string, unknown> {
  return {
    ...todayOf(child),
    sick: { route: "aula", sick_today: false, since: null, wrote_yesterday: false },
  };
}

/** Mounts the overview on the dashboard's first page, with `config` of the dashboard. */
function overview(
  check: () => unknown = checks(["unknown"]),
  config: Record<string, unknown> = {},
) {
  history.replaceState(null, "", "/aula/aula");
  return mount(OVERVIEW, "thu-1000", {
    children: READING,
    today: day,
    config,
    commands: { "aula_connect/unsettled/check": check },
  });
}

/** Sends what Aula Connect lists as not settled to the user's subscription. */
async function list(card: Card, hass: FakeHass, ...changes: ListedFields[]): Promise<void> {
  hass.connection.last("aula_connect/unsettled/subscribe").callback(listing(...changes));
  await settled(card);
}

describe("the overview's list of the changes in Aula not seen to go through", () => {
  it("opens no page for a change none shows", () => {
    const paths = {
      important: null,
      week: null,
      absence: null,
      news: null,
      gallery: null,
      messages: null,
      contacts: null,
      notifications: null,
    };
    expect(
      addressOf(listed({ id: "u-opened", command: "album/mark_opened" }), paths),
    ).toBeUndefined();
    expect(
      addressOf(listed({ id: "u-clear", command: "notification/clear" }), {
        ...paths,
        notifications: "/aula/notifications",
      }),
    ).toBe("/aula/notifications");
  });

  it("says a day other than today or yesterday by its date, and a long text cut", async () => {
    const { card, hass } = await overview();
    await list(
      card,
      hass,
      { ...SICK, about: { from: "2026-10-26", to: "2026-10-26" } },
      { ...REPLY, text: "Tak, vi husker det, og vi tager også madpakke og regntøj med." },
    );
    expect(texts(card, `${ROW} .family-title`)).toEqual([
      "Sygemelding af Ida den 26. oktober, sendt som Lise Testesen",
      "Svar i “Tur til skoven fredag”: “Tak, vi husker det, og vi tager også ma…”, sendt som Lise Testesen",
    ]);
  });

  it("lists each in its own words, and nothing where there is none", async () => {
    const { card, hass } = await overview();
    expect(all(card, ".aula-pending")).toEqual([]);
    await list(card, hass, SICK, REPLY, CLEAR);
    expect(texts(card, ".aula-pending .block-head")).toEqual(["Venter på Aula"]);
    expect(texts(card, `${ROW} .family-title`)).toEqual([
      "Sygemelding af Ida i dag, sendt som Lise Testesen",
      "Svar i “Tur til skoven fredag”: “Tak, vi husker det.”, sendt som Lise Testesen",
      "Rydning af notifikationerne fra Galleri, sendt som Lise Testesen",
    ]);
    expect(texts(card, `${ROW} .family-sub`)).toEqual([
      "Det kan ikke ses, om den gik igennem.",
      "Det kan ikke ses, om den gik igennem.",
      "Det kan ikke ses, om den gik igennem.",
    ]);
  });

  it("leaves out a change on its way, and one with no words", async () => {
    const { card, hass } = await overview();
    await list(
      card,
      hass,
      { ...SICK, status: "sending" },
      { id: "u-opened", command: "album/mark_opened" },
    );
    expect(all(card, ".aula-pending")).toEqual([]);
  });

  it("lists Komme/gå's times and names in their own words, each opening Komme/gå", async () => {
    const { card, hass } = await overview();
    const plan = { command: "plan/save", children: [IDA.child_id] } as const;
    await list(
      card,
      hass,
      { ...plan, id: "u-day", about: { from: "2026-10-30", to: "2026-10-30" } },
      { ...plan, id: "u-open", about: { from: "2026-11-05", to: null } },
      { ...plan, id: "u-to", about: { from: "2026-11-05", to: "2026-11-26" } },
      { ...plan, id: "u-unsaid", about: { from: null, to: null } },
      {
        id: "u-delete",
        command: "plan/repeat/delete",
        children: [IDA.child_id],
        about: { from: "2026-11-05", to: null },
      },
      { id: "u-delete-unsaid", command: "plan/repeat/delete", children: [IDA.child_id] },
      {
        id: "u-add",
        command: "pickup/create",
        children: [IDA.child_id, OSKAR.child_id],
        title: "Mormor",
      },
      { id: "u-add-unsaid", command: "pickup/create", children: [IDA.child_id] },
      { id: "u-del", command: "pickup/delete", children: [IDA.child_id], title: "Mormor" },
      { id: "u-del-unsaid", command: "pickup/delete", children: [IDA.child_id] },
    );
    expect(texts(card, `${ROW} .family-title`)).toEqual([
      "Tider for Ida den 30. oktober, sendt som Lise Testesen",
      "Gentagelse for Ida fra 5. november, sendt som Lise Testesen",
      "Gentagelse for Ida, 5.–26. november, sendt som Lise Testesen",
      "Sletning af gentagelsen for Ida fra 5. november, sendt som Lise Testesen",
      "Mormor tilføjet som henteansvarlig for Ida, Oskar, sendt som Lise Testesen",
      "En henteansvarlig tilføjet for Ida, sendt som Lise Testesen",
      "Mormor slettet som henteansvarlig for Ida, sendt som Lise Testesen",
      "En henteansvarlig slettet for Ida, sendt som Lise Testesen",
    ]);
    await tap(card, `${ROW} .family-open`);
    expect(location.pathname).toBe("/aula/presence");
  });

  it("reads a change back on Tjek igen by its id, sending nothing, and says what it found", async () => {
    const { card, hass } = await overview(checks(["done"]));
    await list(card, hass, SICK);
    await tap(card, ".aula-pending-check");
    expect(sentOf(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-sick" },
    ]);
    expect(sentOf(hass, "sick/report")).toEqual([]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(recordsFor(hass.connection).region.textContent).toBe(
      "Sygemelding af Ida i dag, sendt som Lise Testesen. Ændringen gik igennem.",
    );
  });

  it("says a change Aula Connect found done or not done while it lists it, with no Tjek igen", async () => {
    const { card, hass } = await overview();
    await list(card, hass, { ...SICK, status: "done" }, { ...CLEAR, status: "not_done" });
    expect(texts(card, `${ROW} .family-sub`)).toEqual([
      "Ændringen gik igennem.",
      "Ændringen gik ikke igennem og kan laves igen.",
    ]);
    expect(all(card, ".aula-pending-check")).toEqual([]);
    await list(card, hass);
    expect(all(card, ".aula-pending")).toEqual([]);
  });

  it("says what was found of each child of a change read back in part", async () => {
    const { card, hass } = await overview();
    await list(card, hass, {
      id: "u-vacation",
      command: "vacation/create",
      children: [IDA.child_id, OSKAR.child_id],
      about: { from: "2026-11-02", to: "2026-11-04" },
      found: { [String(IDA.child_id)]: "done", [String(OSKAR.child_id)]: "not_done" },
    });
    expect(texts(card, `${ROW} .family-sub`)).toEqual([
      "Fundet gennemført for Ida. Fundet ikke gennemført for Oskar.",
    ]);
  });

  it("keeps a change whose status the cards do not know, unsure, with Tjek igen", async () => {
    const { card, hass } = await overview();
    sendingOffContract();
    await list(card, hass, { ...SICK, status: "queued" as ListedStatus });
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Det kan ikke ses, om den gik igennem."]);
    expect(all(card, ".aula-pending-check:not([disabled])")).toHaveLength(1);
  });

  it("says a change being read back as such, its Tjek igen off", async () => {
    const { card, hass } = await overview();
    await list(card, hass, { ...SICK, status: "checking" });
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Tjekker…"]);
    expect(all(card, ".aula-pending-check[disabled]")).toHaveLength(1);
  });

  it("opens the notifications' page at the part of Aula cleared", async () => {
    const { card, hass } = await overview();
    await list(card, hass, CLEAR);
    await tap(card, `${ROW} .family-open`);
    expect(`${location.pathname}${location.search}`).toBe("/aula/notifications?area=pictures");
  });

  it("opens a thread's window on the messages' page", async () => {
    const { card, hass } = await overview();
    await list(card, hass, REPLY);
    await tap(card, `${ROW} .family-open`);
    expect(`${location.pathname}${location.search}`).toBe("/aula/messages?aula=thread-601");
  });

  it("lists a change whose page the dashboard leaves out, with no way to open it", async () => {
    const { card, hass } = await overview(checks(["unknown"]), { paths: { messages: false } });
    await list(card, hass, REPLY, {
      id: "u-other",
      command: "thread/reply",
      about: { from: null, to: null },
    });
    expect(all(card, `${ROW} .family-open`)).toEqual([]);
    expect(texts(card, `${ROW} .family-title`)).toHaveLength(2);
  });
});
