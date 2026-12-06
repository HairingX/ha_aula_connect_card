import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { threadMarkChange } from "../../src/ui/aula-changes.ts";
import { recordsFor } from "../../src/ui/records.ts";
import type { FakeHass } from "../fake-hass.ts";
import {
  EVERY_UNREAD,
  MESSAGE_THREADS,
  notificationItems,
  SECOND_ENTRY,
  THREAD_MESSAGES,
  THREADS,
  todayOf,
} from "../fixtures/family.ts";
import { all, mount, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { find, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { checks, outcomes, sentOf, unconfirmed } from "./outcome-helpers.ts";
import { usePresenceTests } from "./presence-helpers.ts";

usePresenceTests();

const PRESENCE = "aula-connect-presence-card";
const PRIMARY = "dialog .window-actions .filled-button";
const CHECK = "dialog .check-again button";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages", "clear_notifications"],
}));
const SICK_THREADS = {
  ...THREADS,
  threads: [{ ...THREADS.threads[0], thread_id: 601 }],
  remembered: 601,
};

/** Each child's day, its sick report as `sick` says. */
function day(sick: Record<string, unknown> = {}) {
  return (child: Child): Record<string, unknown> => ({
    ...todayOf(child),
    sick: { route: "aula", today: false, since: null, wrote_yesterday: false, ...sick },
  });
}

/** Mounts another card on the same connection, as another page of the dashboard. */
async function beside(hass: FakeHass, tag: string, config: Record<string, unknown> = {}) {
  const card = document.createElement(tag) as Card;
  card.setConfig({ type: `custom:${tag}`, ...config });
  card.hass = hass;
  document.body.append(card);
  await settled(card);
  return card;
}

async function pushDay(card: Card, hass: FakeHass, child: Child, sick: Record<string, unknown>) {
  for (const sub of hass.connection.subscriptions)
    if (
      sub.message.type === "aula_connect/today/subscribe" &&
      sub.message.child_id === child.child_id
    )
      sub.callback(day(sick)(child));
  await settled(card);
}

function tapIfOn(card: Card, selector: string, text?: string): Promise<void> {
  const button = find(card, selector, text);
  if (!button.disabled) button.click();
  return settled(card);
}

describe("a window holds a change that may have gone through any of its senders", () => {
  it("holds a sick report lost on the connection when another guardian is chosen to send it", async () => {
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      config: { vacation: false, sick_write: false },
      children: [...CHILDREN, ...SECOND_ENTRY],
      today: day(),
      commands: {
        "aula_connect/sick/report": outcomes(["lost", "ok"]),
        "aula_connect/threads": () => THREADS,
        "aula_connect/check": checks(["unknown"]),
      },
    });
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .choice:not(.face-choice)", "Peter");
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    expect(windowText(card)).toContain("Sygemelding af Ida i dag, sendt som Lise Testesen");
    await tapIfOn(card, PRIMARY);
    expect(sentOf(hass, "sick/report").map((sent) => sent.entry_id)).toEqual(["entry-a"]);
  });

  it("holds a vacation lost on the connection when its days are changed to overlap it", async () => {
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      config: { sick: false },
      commands: {
        "aula_connect/vacation_requests": () => ({ requests: [] }),
        "aula_connect/vacations": () => ({ vacations: [] }),
        "aula_connect/vacation/add": outcomes(["lost", "ok"]),
        "aula_connect/check": checks(["unknown"]),
      },
    });
    await tap(card, '[data-detail="vacation-add"]');
    await type(card, "dialog .date-field:nth-child(1) input", "2026-11-02");
    await type(card, "dialog .date-field:nth-child(2) input", "2026-11-04");
    await tap(card, PRIMARY, "Meld ferie/fri");
    await type(card, "dialog .date-field:nth-child(2) input", "2026-11-05");
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    expect(
      find(card, "dialog .date-field:nth-child(2) input", undefined, HTMLInputElement).disabled,
    ).toBe(false);
    await tapIfOn(card, PRIMARY, "Meld ferie/fri");
    expect(sentOf(hass, "vacation/add").map((sent) => [sent.start, sent.end])).toEqual([
      ["2026-11-02", "2026-11-04"],
    ]);
  });

  it("keeps a window whose vacation may have gone open after ten minutes without a touch, with its Tjek igen", async () => {
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      config: { sick: false },
      commands: {
        "aula_connect/vacation_requests": () => ({ requests: [] }),
        "aula_connect/vacations": () => ({ vacations: [] }),
        "aula_connect/vacation/add": outcomes(["lost"]),
        "aula_connect/check": checks(["unknown"]),
      },
    });
    await tap(card, '[data-detail="vacation-add"]');
    await type(card, "dialog .date-field:nth-child(1) input", "2026-11-02");
    await tap(card, PRIMARY, "Meld ferie/fri");
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(windowText(card)).toContain("Meld ferie/fri");
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    expect(sentOf(hass, "vacation/add")).toHaveLength(1);
  });
});

describe("a change found done settles only the window that sent it", () => {
  it("does not say a reply was sent in Beskeder for a sick message that may have gone to the thread", async () => {
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      children: READING,
      config: { vacation: false },
      today: day(),
      commands: {
        "aula_connect/sick/report": () => ({ route: "aula" }),
        "aula_connect/threads": () => SICK_THREADS,
        "aula_connect/message/reply": outcomes(["unknown"]),
        "aula_connect/messages/subscribe": () => MESSAGE_THREADS,
        "aula_connect/thread": () => THREAD_MESSAGES,
        "aula_connect/check": checks(["done"]),
      },
    });
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    const messages = await beside(hass, "aula-connect-messages-card");
    await tap(messages, '[data-detail="thread|601"]');
    expect(texts(messages, CHECK)).toEqual([]);
    expect(windowText(messages)).not.toContain("sendt til alle");
    expect(find(messages, "dialog .msg-input", undefined, HTMLTextAreaElement).disabled).toBe(
      false,
    );
  });

  it("does not say the sick message went for a reply in Beskeder found done", async () => {
    const { card: messages, hass } = await mount("aula-connect-messages-card", "thu-1000", {
      children: READING,
      today: day(),
      commands: {
        "aula_connect/threads": () => SICK_THREADS,
        "aula_connect/messages/subscribe": () => MESSAGE_THREADS,
        "aula_connect/thread": () => THREAD_MESSAGES,
        "aula_connect/thread/reply": outcomes(["lost"]),
        "aula_connect/check": checks(["done"]),
      },
    });
    await tap(messages, '[data-detail="thread|601"]');
    await type(messages, "dialog .msg-input", "Tak, vi husker det.");
    await tap(messages, "dialog .window-actions .filled-button", "Send svar til alle");
    await tap(messages, "dialog .detail-close");
    const card = await beside(hass, PRESENCE, { vacation: false });
    await tap(card, "#kg-tab-absence");
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    expect(texts(card, CHECK)).toEqual([]);
    expect(windowText(card)).not.toMatch(/meldt syg|sendt/);
    expect(sentOf(hass, "sick/report")).toEqual([]);
    expect(sentOf(hass, "message/reply")).toEqual([]);
  });

  it("blocks clearing every notification while clearing the pictures' may have gone, and says only what was found", async () => {
    history.replaceState(null, "", "/aula/notifikationer?omraade=galleri");
    const { card, hass } = await mount("aula-connect-notifications-card", "thu-1000", {
      children: READING,
      commands: {
        "aula_connect/unread/subscribe": () => EVERY_UNREAD,
        "aula_connect/notifications/items": notificationItems,
        "aula_connect/notifications/clear": outcomes(["lost"]),
        "aula_connect/check": checks(["done"]),
      },
    });
    await tap(card, ".notif-clear button");
    await tap(card, PRIMARY);
    await tap(card, "dialog .detail-close");
    history.replaceState(null, "", "/aula/notifikationer");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settled(card);
    await tap(card, '[data-detail="clear|all"]');
    expect(windowText(card)).toContain("Galleri");
    expect(find(card, PRIMARY).disabled).toBe(true);
    await tap(card, CHECK);
    expect(windowText(card)).not.toMatch(/ryddet/);
    expect(sentOf(hass, "notifications/clear").map((sent) => sent.kind ?? "all")).toEqual([
      "pictures",
    ]);
  });

  it("does not say a thread was marked unread for its read mark found done", async () => {
    let read = false;
    const threadsNow = () => ({
      ...MESSAGE_THREADS,
      threads: MESSAGE_THREADS.threads.map((thread) =>
        thread.id === 601 ? { ...thread, read } : thread,
      ),
    });
    const { card, hass } = await mount("aula-connect-messages-card", "thu-1000", {
      children: READING,
      commands: {
        "aula_connect/messages/subscribe": () => threadsNow(),
        "aula_connect/thread": () => ({
          ...THREAD_MESSAGES,
          thread: { ...THREAD_MESSAGES.thread, read },
        }),
        "aula_connect/thread/read": () => {
          read = true;
          return outcomes(["lost"])();
        },
        "aula_connect/thread/unread": () => ({ marked: true }),
        "aula_connect/check": checks(["done"]),
      },
    });
    await tap(card, '[data-detail="thread|601"]');
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await tap(card, "dialog .detail-close");
    for (const sub of hass.connection.subscriptions)
      if (sub.message.type === "aula_connect/messages/subscribe") sub.callback(threadsNow());
    await settled(card);
    await tap(card, '[data-detail="thread|601"]');
    expect(windowText(card)).toContain("“Tur til skoven fredag” markeret som læst");
    expect(find(card, "dialog .window-actions .filled-button", "Markér som ulæst").disabled).toBe(
      true,
    );
    await tap(card, CHECK);
    expect(windowText(card)).not.toMatch(/markeret som ulæst/i);
    expect(sentOf(hass, "thread/unread")).toEqual([]);
    expect(sentOf(hass, "check").map((sent) => sent.change)).toEqual(["thread/read"]);
  });

  it("does not say a vacation registered for a child it was never sent for", async () => {
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      config: { sick: false },
      children: [IDA, { ...OSKAR, entry_id: "entry-b", guardian: "Peter Testesen" }],
      commands: {
        "aula_connect/vacation_requests": () => ({ requests: [] }),
        "aula_connect/vacations": () => ({ vacations: [] }),
        "aula_connect/vacation/add": outcomes(["lost", "ok"]),
        "aula_connect/check": checks(["done"]),
      },
    });
    await tap(card, '[data-detail="vacation-add"]');
    await type(card, "dialog .date-field:nth-child(1) input", "2026-11-02");
    await tap(card, PRIMARY, "Meld ferie/fri");
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="vacation-add"]');
    await type(card, "dialog .date-field:nth-child(1) input", "2026-11-02");
    await tap(card, CHECK);
    expect(windowText(card)).not.toMatch(/meldt/);
    expect(find(card, PRIMARY, "Meld ferie/fri").disabled).toBe(false);
    expect(sentOf(hass, "vacation/add").map((sent) => sent.entry_id)).toEqual(["entry-a"]);
  });

  it("does not say a sick report taken back for the report found done", async () => {
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      config: { sick_write: false },
      today: day(),
      commands: {
        "aula_connect/sick/report": outcomes(["lost"]),
        "aula_connect/vacation_requests": () => ({ requests: [] }),
        "aula_connect/vacations": () => ({ vacations: [] }),
        "aula_connect/sick/undo": () => ({ route: "aula" }),
        "aula_connect/threads": () => THREADS,
        "aula_connect/check": checks(["done"]),
      },
    });
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .detail-close");
    await pushDay(card, hass, IDA, { today: true });
    await tap(card, ".family-row .text-button", "Fortryd");
    expect(windowText(card)).toContain(
      "Det kan ikke ses, om dette gik igennem: Sygemelding af Ida",
    );
    await tap(card, CHECK);
    expect(windowText(card)).not.toMatch(/taget tilbage|fortrudt/i);
    expect(sentOf(hass, "sick/undo")).toEqual([]);
  });
});

describe("a reply that may have gone holds back only the same text in its thread", () => {
  it("sends another reply in the thread while the first cannot be read back", async () => {
    const { card, hass } = await mount("aula-connect-messages-card", "thu-1000", {
      children: READING,
      commands: {
        "aula_connect/messages/subscribe": () => MESSAGE_THREADS,
        "aula_connect/thread": () => THREAD_MESSAGES,
        "aula_connect/thread/reply": outcomes(["lost", "ok"]),
        "aula_connect/check": checks(["unknown"]),
      },
    });
    await tap(card, '[data-detail="thread|601"]');
    await type(card, "dialog .msg-input", "Tak, vi husker det.");
    await tap(card, "dialog .window-actions .filled-button", "Send svar til alle");
    await tap(card, CHECK);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="thread|601"]');
    await type(card, "dialog .msg-input", "Og hun har regntøj med i morgen.");
    await tapIfOn(card, "dialog .window-actions .filled-button", "Send svar til alle");
    expect(sentOf(hass, "thread/reply").map((sent) => sent.text)).toEqual([
      "Tak, vi husker det.",
      "Og hun har regntøj med i morgen.",
    ]);
  });
});

describe("a thread's window not yet told whether the thread is read", () => {
  it("says a read mark that may have gone in the thread, and offers no mark meanwhile", async () => {
    history.replaceState(null, "", "/aula/beskeder?aula=traad-999");
    const { card } = await mount("aula-connect-messages-card", "thu-1000", {
      children: READING,
      commands: {
        "aula_connect/messages/subscribe": () => MESSAGE_THREADS,
        "aula_connect/thread": () => ({ ...THREAD_MESSAGES, thread: null }),
      },
      setup: (hass) => {
        const { aula } = recordsFor(hass.connection);
        const change = threadMarkChange("thread/read", IDA, { id: 999, subject: "Gammel tråd" });
        aula.settle(aula.begin([change]), unconfirmed(change.message));
      },
    });
    expect(windowText(card)).toContain("“Gammel tråd” markeret som læst, sendt som Lise Testesen");
    expect(texts(card, CHECK)).toEqual(["Tjek igen"]);
    expect(all(card, "dialog .window-actions .filled-button.tonal")).toEqual([]);
  });

  it("says a mark on its way in the thread, then one being read back, its Tjek igen off", async () => {
    history.replaceState(null, "", "/aula/beskeder?aula=traad-999");
    const change = threadMarkChange("thread/read", IDA, { id: 999, subject: "Gammel tråd" });
    const { card, hass } = await mount("aula-connect-messages-card", "thu-1000", {
      children: READING,
      commands: {
        "aula_connect/messages/subscribe": () => MESSAGE_THREADS,
        "aula_connect/thread": () => ({ ...THREAD_MESSAGES, thread: null }),
        "aula_connect/check": () => new Promise(() => undefined),
      },
    });
    const { aula } = recordsFor(hass.connection);
    const sending = aula.begin([change]);
    await settled(card);
    expect(windowText(card)).toContain("På vej til Aula: “Gammel tråd” markeret som læst");
    expect(texts(card, CHECK)).toEqual([]);
    aula.settle(sending, unconfirmed(change.message));
    await settled(card);
    await tap(card, CHECK);
    expect(texts(card, CHECK)).toEqual(["Tjekker…"]);
    expect(find(card, CHECK).disabled).toBe(true);
  });
});
