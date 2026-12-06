import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import {
  clearChange,
  sickChange,
  sickMessageChange,
  threadReplyChange,
  vacationAddChange,
} from "../../src/ui/aula-changes.ts";
import { FOUND_MS, type AulaChange } from "../../src/ui/ledger.ts";
import { recordsFor } from "../../src/ui/records.ts";
import type { FakeHass } from "../fake-hass.ts";
import { MESSAGE_THREADS, THREAD_MESSAGES, THREADS, todayOf } from "../fixtures/family.ts";
import { all, mount, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import { checks, sentOf, unconfirmed } from "./outcome-helpers.ts";
import { usePresenceTests } from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const ROW = ".aula-pending .family-row";
const CHECK = "dialog .check-again button";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages", "clear_notifications"],
}));
const SICK = sickChange("sick/report", IDA, "2026-10-29", "Ida");
const VACATION = vacationAddChange(IDA, [IDA.child_id], {
  start: "2026-11-02",
  end: "2026-11-04",
  comment: "Vi er i sommerhus",
  names: "Ida",
});
const REPLY = threadReplyChange(
  IDA,
  { id: 601, subject: "Tur til skoven fredag" },
  "Tak, vi husker det.",
);

function day(child: Child): Record<string, unknown> {
  return {
    ...todayOf(child),
    sick: { route: "aula", today: false, since: null, wrote_yesterday: false },
  };
}

/** Mounts the overview on the dashboard's first page, `held` sent and not seen to go through. */
function overview(
  held: readonly AulaChange[],
  check: () => unknown = checks(["unknown"]),
  children: readonly Child[] = READING,
) {
  history.replaceState(null, "", "/aula/aula");
  return mount(OVERVIEW, "thu-1000", {
    children: [...children],
    today: day,
    commands: {
      "aula_connect/check": check,
      "aula_connect/threads": () => THREADS,
      "aula_connect/vacation_requests": () => ({ requests: [] }),
      "aula_connect/vacations": () => ({ vacations: [] }),
      "aula_connect/messages/subscribe": () => MESSAGE_THREADS,
      "aula_connect/thread": () => THREAD_MESSAGES,
    },
    setup: (hass) => {
      const { aula } = recordsFor(hass.connection);
      for (const change of held) aula.settle(aula.begin([change]), unconfirmed(change.message));
    },
  });
}

/** Mounts the card of the page the address names, on the same connection. */
async function pageOf(hass: FakeHass, tag: string): Promise<Card> {
  const card = document.createElement(tag) as Card;
  card.setConfig({ type: `custom:${tag}` });
  card.hass = hass;
  document.body.append(card);
  await settled(card);
  return card;
}

describe("the overview's list of the changes in Aula not seen to go through", () => {
  it("lists each in its own words, and nothing where there is none", async () => {
    const { card } = await overview([SICK, REPLY, clearChange(IDA, "pictures")]);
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
    const { card: empty } = await overview([]);
    expect(all(empty, ".aula-pending")).toEqual([]);
  });

  it("reads a change back on Tjek igen, sending nothing, says it found it done, and lets it go", async () => {
    const { card, hass } = await overview([SICK], checks(["done"]));
    await tap(card, ".aula-pending-check");
    expect(sentOf(hass, "check")).toMatchObject([
      { change: "sick/report", entry_id: IDA.entry_id, child_id: IDA.child_id },
    ]);
    expect(sentOf(hass, "sick/report")).toEqual([]);
    expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Ændringen gik igennem."]);
    expect(all(card, ".aula-pending-check")).toEqual([]);
    await vi.advanceTimersByTimeAsync(FOUND_MS);
    await settled(card);
    expect(all(card, ".aula-pending")).toEqual([]);
  });

  it("says a change is being read back, its Tjek igen off meanwhile", async () => {
    const { card } = await overview([SICK], () => new Promise(() => undefined));
    await tap(card, ".aula-pending-check");
    expect(texts(card, `${ROW} .family-sub`)).toEqual(["Tjekker…"]);
    expect(find(card, ".aula-pending-check").disabled).toBe(true);
  });

  it("opens the sick window on Fravær for the child and the guardian it was sent as", async () => {
    const peter = { ...IDA, entry_id: "entry-b", guardian: "Peter Testesen" };
    const { card, hass } = await overview(
      [sickChange("sick/report", peter, "2026-10-29", "Ida")],
      checks(["unknown"]),
      [
        ...READING,
        ...READING.map((child) => ({
          ...child,
          entry_id: peter.entry_id,
          guardian: peter.guardian,
        })),
      ],
    );
    await tap(card, `${ROW} .family-open`);
    expect(`${location.pathname}${location.search}`).toBe("/aula/fravaer?aula=sygemeld");
    const presence = await pageOf(hass, "aula-connect-presence-card");
    expect(texts(presence, "dialog .face-choice[aria-pressed=true]")).toEqual(["IIda"]);
    expect(texts(presence, CHECK)).toEqual(["Tjek igen"]);
    expect(texts(presence, "dialog .choice[aria-pressed=true]:not(.face-choice)")).toEqual([
      "Peter Testesen",
    ]);
  });

  it("opens the sick window filled with the message sent about the child", async () => {
    const { card, hass } = await overview([sickMessageChange(IDA, 501, "Ida har feber.", "Ida")]);
    await tap(card, `${ROW} .family-open`);
    const presence = await pageOf(hass, "aula-connect-presence-card");
    expect(find(presence, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ida har feber.",
    );
    expect(texts(presence, "dialog .face-choice[aria-pressed=true]")).toEqual(["IIda"]);
    expect(texts(presence, CHECK)).toEqual(["Tjek igen"]);
  });

  it("opens the vacation window filled with the children, the days and the comment sent", async () => {
    const { card, hass } = await overview([VACATION]);
    await tap(card, `${ROW} .family-open`);
    expect(`${location.pathname}${location.search}`).toBe("/aula/fravaer?aula=ferie");
    const presence = await pageOf(hass, "aula-connect-presence-card");
    const values = all(presence, "dialog input, dialog textarea").map((input) =>
      input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement ? input.value : "",
    );
    expect(values).toEqual(
      expect.arrayContaining(["2026-11-02", "2026-11-04", "Vi er i sommerhus"]),
    );
    expect(texts(presence, "dialog .face-choice[aria-pressed=true]")).toEqual(["IIda"]);
    expect(texts(presence, CHECK)).toEqual(["Tjek igen"]);
  });

  it("opens the thread's window filled with the reply sent", async () => {
    const { card, hass } = await overview([REPLY]);
    await tap(card, `${ROW} .family-open`);
    expect(location.pathname).toBe("/aula/beskeder");
    const messages = await pageOf(hass, "aula-connect-messages-card");
    const input = find(messages, "dialog .msg-input", undefined, HTMLTextAreaElement);
    expect(input.value).toBe("Tak, vi husker det.");
    expect(texts(messages, CHECK)).toEqual(["Tjek igen"]);
  });

  it("opens Fravær for a sick report taken back, which has no window of its own", async () => {
    const { card } = await overview([sickChange("sick/undo", IDA, "2026-10-29", "Ida")]);
    await tap(card, `${ROW} .family-open`);
    expect(`${location.pathname}${location.search}`).toBe("/aula/fravaer");
  });

  it("opens the sick window for a message held without its thread, the thread chosen anew", async () => {
    const held = sickMessageChange(IDA, 501, "Ida har feber.", "Ida");
    const { type, entry_id, child_id, text } = held.message;
    const { card, hass } = await overview([
      { ...held, message: { type, entry_id, child_id, text } },
    ]);
    await tap(card, `${ROW} .family-open`);
    const presence = await pageOf(hass, "aula-connect-presence-card");
    expect(find(presence, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ida har feber.",
    );
  });

  it("opens the notifications' page at the part of Aula cleared", async () => {
    const { card } = await overview([clearChange(IDA, "pictures")]);
    await tap(card, `${ROW} .family-open`);
    expect(`${location.pathname}${location.search}`).toBe("/aula/notifikationer?omraade=galleri");
  });

  it("lists a change whose page the dashboard leaves out, with no way to open it", async () => {
    history.replaceState(null, "", "/aula/aula");
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      today: day,
      config: { paths: { messages: false } },
      setup: (hass) => {
        const { aula } = recordsFor(hass.connection);
        aula.settle(aula.begin([REPLY]), unconfirmed(REPLY.message));
      },
    });
    expect(all(card, `${ROW} .family-open`)).toEqual([]);
    expect(texts(card, `${ROW} .family-title`)).toHaveLength(1);
  });

  it("leaves out a change on its way", async () => {
    const { card, hass } = await overview([]);
    recordsFor(hass.connection).aula.begin([sickChange("sick/report", OSKAR, "2026-10-29", "")]);
    await settled(card);
    expect(all(card, ".aula-pending")).toEqual([]);
  });
});

describe("what the overview's Tjek igen finds, and whom the list is for", () => {
  it("says a change found not done, rather than only letting it go", async () => {
    const { card, hass } = await overview([VACATION], checks(["not_done"]));
    await tap(card, ".aula-pending-check");
    expect(sentOf(hass, "check")).toHaveLength(1);
    expect(texts(card, `${ROW} .family-sub`)).toEqual([
      "Ændringen gik ikke igennem og kan laves igen.",
    ]);
    expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
  });

  it("says what it found of one change in its place, among the others still held", async () => {
    const { card } = await overview([SICK, VACATION], checks(["done"]));
    await tap(card, ".aula-pending-check");
    expect(texts(card, `${ROW} .family-sub`)).toEqual([
      "Ændringen gik igennem.",
      "Det kan ikke ses, om den gik igennem.",
    ]);
  });

  it("says a change still cannot be seen, and keeps its Tjek igen", async () => {
    const { card } = await overview([VACATION], checks(["unknown"]));
    await tap(card, ".aula-pending-check");
    expect(texts(card, `${ROW} .family-sub`)).toEqual([
      "Det kan stadig ikke ses, om ændringen gik igennem.",
    ]);
    expect(texts(card, ".aula-pending-check")).toEqual(["Tjek igen"]);
  });

  it("does not offer a vacation found done to be registered again, held as another guardian and opened from the list", async () => {
    const peter = { ...IDA, entry_id: "entry-b", guardian: "Peter Testesen" };
    const held = vacationAddChange(peter, [IDA.child_id], {
      start: "2026-11-02",
      end: "2026-11-04",
      comment: "Vi er i sommerhus",
      names: "Ida",
    });
    const both = [
      ...READING,
      ...READING.map((child) => ({ ...child, entry_id: peter.entry_id, guardian: peter.guardian })),
    ];
    const { card, hass } = await overview([held], checks(["done"]), both);
    await tap(card, `${ROW} .family-open`);
    const presence = await pageOf(hass, "aula-connect-presence-card");
    await tap(presence, CHECK);
    expect(windowText(presence)).toContain("Ferien er meldt");
    expect(sentOf(hass, "vacation/add")).toEqual([]);
  });

  it("forgets a sick report once the day it is for is gone, as nothing can be changed of it", async () => {
    const { card, hass } = await overview([sickChange("sick/report", IDA, "2026-10-28", "Ida")]);
    expect(all(card, ".aula-pending")).toEqual([]);
    expect(recordsFor(hass.connection).aula.entries()).toEqual([]);
  });

  it("renders, offline, the note its Tjek igen points to", async () => {
    const { card, hass } = await overview([VACATION]);
    hass.connection.emit("disconnected");
    await settled(card);
    const button = find(card, ".aula-pending-check");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const id = button.getAttribute("aria-describedby") ?? "";
    expect(card.shadowRoot?.getElementById(id)?.textContent).toContain("forbindelsen");
  });

  it("does not quote a reply, nor name its thread, to a user who may no longer read the messages", async () => {
    const reading = READING.map((child) => ({
      ...child,
      reads: child.reads.filter((read) => read !== "messages"),
    }));
    const { card } = await overview([REPLY], checks(["unknown"]), reading);
    expect(texts(card, `${ROW} .family-title`)).toEqual([
      "Svar i en tråd, sendt som Lise Testesen",
    ]);
  });

  it("lists only the changes the user may make now", async () => {
    const reading = READING.map((child) => ({
      ...child,
      allowed: child.allowed.filter((right) => right !== "messages"),
    }));
    const { card } = await overview([REPLY, VACATION], checks(["unknown"]), reading);
    expect(texts(card, `${ROW} .family-title`)).toEqual([
      "Ferie/fri for Ida, 2.–4. november, sendt som Lise Testesen",
    ]);
  });

  it("does not offer a reply found sent again, sent in a thread read further back and opened among the newest", async () => {
    const reply = threadReplyChange(
      IDA,
      { id: 601, subject: "Tur til skoven fredag", page: 2 },
      "Tak, vi husker det.",
    );
    const { card, hass } = await overview([reply], checks(["done"]));
    await tap(card, `${ROW} .family-open`);
    const messages = await pageOf(hass, "aula-connect-messages-card");
    await tap(messages, CHECK);
    expect(windowText(messages)).toContain("sendt til alle");
    expect(sentOf(hass, "thread/reply")).toEqual([]);
  });

  it("does not fill a message found sent into the next sick window, opened where Fravær could not show it", async () => {
    const held = sickMessageChange(IDA, 501, "Ida har feber.", "Ida");
    const { card, hass } = await overview([held], checks(["done"]));
    await tap(card, `${ROW} .family-open`);
    expect(`${location.pathname}${location.search}`).toBe("/aula/fravaer?aula=sygemeld");
    const fravaer = document.createElement("aula-connect-presence-card") as Card;
    fravaer.setConfig({ type: "custom:aula-connect-presence-card", sick: false });
    fravaer.hass = hass;
    document.body.append(fravaer);
    await settled(fravaer);
    expect(all(fravaer, "dialog textarea")).toEqual([]);
    fravaer.remove();
    history.replaceState(null, "", "/aula/aula");
    await tap(card, ".aula-pending-check");
    await tap(card, ".presence");
    await tap(card, "dialog .filled-button", "Meld syg");
    const area = all(card, "dialog textarea")[0] as HTMLTextAreaElement | undefined;
    expect(area?.value ?? "").not.toBe("Ida har feber.");
  });
});
