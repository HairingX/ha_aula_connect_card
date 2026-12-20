import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import {
  formatAddress,
  MARK,
  parseAddress,
  parseWeek,
  sameAddress,
  weekOf,
  writeWeek,
} from "../../src/ui/address.ts";
import {
  ALBUM,
  ALBUMS,
  CONTACT_GROUPS,
  CONTACTS,
  MESSAGE_THREADS,
  OPENING_HOURS,
  POSTS,
  REQUESTS,
  THREAD_MESSAGES,
  todayOf,
  VACATIONS,
} from "../fixtures/family.ts";
import { sendingOffContract, wsError } from "../fake-hass.ts";
import { mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import {
  CHILDREN,
  EVENT_DETAILS,
  EVERY_CHANGE,
  holidayFortnight,
  idOf,
  weekData,
} from "../fixtures/week.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";

const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages"],
}));
const DAYS_ONLY: Child[] = CHILDREN.map((child) => ({ ...child, reads: ["day"], allowed: [] }));

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

const COMMANDS: Commands = {
  "aula_connect/post/subscribe": () => POSTS,
  "aula_connect/post/mark_seen": () => ({ notifications_deleted: 1 }),
  "aula_connect/album/subscribe": () => ALBUMS,
  "aula_connect/album/get": () => ALBUM,
  "aula_connect/thread/subscribe": () => MESSAGE_THREADS,
  "aula_connect/thread/get": () => THREAD_MESSAGES,
  "aula_connect/contact_group/subscribe": () => CONTACT_GROUPS,
  "aula_connect/contact_group/get": () => CONTACTS,
  "aula_connect/vacation_request/list": (message) =>
    message.child_id === 1002 ? REQUESTS : { vacation_requests: [] },
  "aula_connect/vacation/list": (message) =>
    message.child_id === 1002 ? VACATIONS : { vacations: [] },
  "aula_connect/opening_hours/get": () => OPENING_HOURS,
  "aula_connect/child/thread/list": () => ({ threads: [] }),
};

/** Opens the page at `address` before the card is mounted on it. */
function at(address: string): void {
  history.replaceState(null, "", address);
}

function marked(): boolean {
  return (history.state as Record<string, unknown> | null)?.[MARK] === true;
}

function open(card: Card): boolean {
  return card.shadowRoot?.querySelector("dialog") !== null;
}

async function mountOn(
  tag: string,
  options: {
    children?: readonly Child[];
    scenario?: string;
    config?: Record<string, unknown>;
    commands?: Commands;
    today?: MountOptions["today"];
    holdDays?: boolean;
  } = {},
): Promise<Card> {
  const { card } = await mount(`aula-connect-${tag}-card`, options.scenario ?? "thu-1000", {
    children: options.children ?? READING,
    commands: options.commands ?? COMMANDS,
    today: options.today ?? todayOf,
    ...(options.holdDays === undefined ? {} : { holdDays: options.holdDays }),
    ...(options.config ? { config: options.config } : {}),
  });
  await settled(card);
  return card;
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

describe("an address", () => {
  it("names a window by its kind and ids, an event's id being the whole rest", () => {
    expect(parseAddress("post-9001")).toEqual({ kind: "post", ids: ["9001"] });
    expect(parseAddress("event-2026-10-29-0")).toEqual({
      kind: "event",
      ids: ["2026-10-29-0"],
    });
    expect(parseAddress("event-4711")).toEqual({ kind: "event", ids: ["4711"] });
    expect(parseAddress("event-4711-2026-10-30")).toEqual({
      kind: "event",
      ids: ["4711", "2026-10-30"],
    });
    expect(parseAddress("sick")).toEqual({ kind: "sick", ids: [] });
    expect(parseAddress("picture-701-801")).toEqual({ kind: "picture", ids: ["701", "801"] });
    for (const wrong of [null, "", "post", "post-1-2", "sick-1", "nyt-1", "event"]) {
      expect(parseAddress(wrong)).toBeUndefined();
    }
    expect(formatAddress({ kind: "contact", ids: ["61", "41"] })).toBe("contact-61-41");
    expect(sameAddress(parseAddress("thread-1"), parseAddress("thread-1"))).toBe(true);
    expect(sameAddress(undefined, parseAddress("thread-1"))).toBe(false);
  });

  it("names a week by its ISO number, and no week that does not exist", () => {
    expect(weekOf("2026-10-21")).toBe("2026-W43");
    expect(weekOf("2027-01-01")).toBe("2026-W53");
    expect(weekOf("2025-12-29")).toBe("2026-W01");
    expect(parseWeek("2026-W43")).toBe("2026-10-19");
    expect(parseWeek("2026-W53")).toBe("2026-12-28");
    expect(parseWeek("2026-W01")).toBe("2025-12-29");
    for (const wrong of [null, "2025-W53", "2026-W00", "2026-W54", "43", "2026-43"]) {
      expect(parseWeek(wrong)).toBeUndefined();
    }
    at("/aula/week?week=2026-W43");
    writeWeek("2026-10-19");
    expect(history.length).toBeGreaterThan(0);
    expect(location.search).toBe("?week=2026-W43");
  });
});

describe("a window opened by a tap", () => {
  it("adds one step, marked, which the back button closes it by", async () => {
    at("/aula/news");
    const card = await mountOn("news");
    const before = history.length;
    await tap(card, '[data-detail="post|9001"]');
    expect(location.search).toBe("?aula=post-9001");
    expect(history.length).toBe(before + 1);
    expect(marked()).toBe(true);
    history.back();
    await settled(card);
    expect(open(card)).toBe(false);
    expect(location.pathname).toBe("/aula/news");
    expect(location.search).toBe("");
  });

  it("takes exactly its own step away when its X closes it, and stays on the page", async () => {
    at("/aula/news");
    const card = await mountOn("news");
    await tap(card, '[data-detail="post|9001"]');
    const back = vi.spyOn(history, "back");
    await tap(card, "dialog .detail-close");
    expect(back).toHaveBeenCalledTimes(1);
    expect(open(card)).toBe(false);
    expect(location.pathname).toBe("/aula/news");
    expect(location.search).toBe("");
    back.mockRestore();
  });

  it("stays closed by its X until the browser goes back, and asks Aula for nothing again", async () => {
    at("/aula/pictures");
    const opened = vi.fn(() => ({ notifications_deleted: 1 }));
    const { card, hass } = await mount("aula-connect-gallery-card", "thu-1000", {
      children: READING,
      commands: { ...COMMANDS, "aula_connect/album/mark_opened": opened },
      today: todayOf,
    });
    await settled(card);
    await tap(card, '[data-detail="album|701"]');
    const reads = (): number =>
      hass.callWS.mock.calls.filter(([message]) => message.type === "aula_connect/album/get")
        .length;
    const read = reads();
    expect(opened).toHaveBeenCalledTimes(1);
    // A browser fires popstate only after the task that called back(), unlike happy-dom.
    const goBack = history.back.bind(history);
    let arrive = (): void => undefined;
    const back = vi.spyOn(history, "back").mockImplementation(() => {
      arrive = goBack;
    });
    await tap(card, "dialog .detail-close");
    expect(open(card)).toBe(false);
    expect(location.search).toBe("?aula=album-701");
    arrive();
    await settled(card);
    expect(open(card)).toBe(false);
    expect(location.search).toBe("");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(reads()).toBe(read);
    history.pushState(null, "", "/aula/pictures?aula=album-701");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settled(card);
    expect(open(card)).toBe(true);
    back.mockRestore();
  });

  it("closes as its X does after ten minutes without a touch on a wall", async () => {
    at("/aula/news");
    const card = await mountOn("news");
    await tap(card, '[data-detail="post|9001"]');
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(open(card)).toBe(false);
    expect(location.search).toBe("");
    expect(marked()).toBe(false);
  });

  it("keeps its step under a window opened over it, whose X takes both away", async () => {
    at("/aula");
    const card = await mountOn("overview");
    await tap(card, ".presence", "Mødt 07.05");
    expect(location.search).toBe("?aula=presence-1001");
    await tap(card, "dialog .filled-button");
    expect(windowText(card)).toContain("Hvem er syg?");
    expect(location.search).toBe("?aula=presence-1001");
    expect(marked()).toBe(true);
    await tap(card, "dialog .detail-close");
    expect(marked()).toBe(false);
    expect(open(card)).toBe(false);
  });

  it("closes every window when the back button leaves the address of the one under them", async () => {
    at("/aula");
    const card = await mountOn("overview");
    await tap(card, ".presence", "Mødt 07.05");
    await tap(card, "dialog .filled-button");
    expect(windowText(card)).toContain("Hvem er syg?");
    history.back();
    await vi.advanceTimersByTimeAsync(0);
    await settled(card);
    expect(open(card)).toBe(false);
  });

  it("goes back over its marked step when its X closes it after a reload", async () => {
    history.replaceState({ [MARK]: true }, "", "/aula/news?aula=post-9001");
    const card = await mountOn("news");
    expect(open(card)).toBe(true);
    const back = vi.spyOn(history, "back");
    await tap(card, "dialog .detail-close");
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("goes back over its marked step when its X closes it after back and forward", async () => {
    at("/aula/news");
    const card = await mountOn("news");
    await tap(card, '[data-detail="post|9001"]');
    history.back();
    await settled(card);
    expect(open(card)).toBe(false);
    history.forward();
    await settled(card);
    expect(open(card)).toBe(true);
    expect(marked()).toBe(true);
    const back = vi.spyOn(history, "back");
    await tap(card, "dialog .detail-close");
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("is left out of the address by a card that does not own its kind", async () => {
    at("/aula");
    const card = await mountOn("overview", { children: READING });
    const before = history.length;
    await tap(card, '[data-detail="presence|1001"]');
    expect(location.search).toBe("?aula=presence-1001");
    await tap(card, "dialog .detail-close");
    const thread = card.shadowRoot?.querySelector<HTMLButtonElement>(
      '.ov-tile, [data-detail="thread|601"]',
    );
    expect(thread).toBeDefined();
    expect(history.length).toBe(before + 1);
  });
});

describe("a window opened from an address", () => {
  it("adds no step, and its X takes only the address away", async () => {
    at("/aula/news?aula=post-9002");
    const card = await mountOn("news");
    expect(windowText(card)).toContain("Kor for 3.-5. klasse");
    expect(marked()).toBe(false);
    const back = vi.spyOn(history, "back");
    await tap(card, "dialog .detail-close");
    expect(back).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/aula/news");
    expect(location.search).toBe("");
    back.mockRestore();
  });

  it("opens again from the address the forward button brings back", async () => {
    at("/aula/news");
    const card = await mountOn("news");
    history.pushState(null, "", "/aula/news?aula=post-9001");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settled(card);
    expect(windowText(card)).toContain("Juleklip");
  });

  it("says so where it is gone, not shared or of a child not there, and never acts", async () => {
    at("/aula/news?aula=post-1");
    const gone = await mountOn("news");
    expect(texts(gone, "dialog .detail-title")).toEqual(["Ikke fundet"]);
    expect(windowText(gone)).toContain("ikke længere blandt");
    unmountAll();
    at("/aula/messages?aula=thread-601");
    const shared = await mountOn("messages", { children: DAYS_ONLY });
    expect(windowText(shared)).toContain("ikke delt med dig");
    unmountAll();
    at("/aula/week?aula=event-99001");
    const { card: other } = await mount("aula-connect-week-card", "thu-1000", {
      config: { children: [1002] },
      week: (child, start) => {
        const week = weekData(start);
        const [first] = week.events ?? [];
        return child.child_id === 1001 && first
          ? { ...week, events: [...(week.events ?? []), { ...first, id: 99001 }] }
          : week;
      },
    });
    await settled(other);
    expect(windowText(other)).toContain("findes ikke");
    for (const [tag, address] of [
      ["news", "/aula/news?aula=post-9001"],
      ["gallery", "/aula/pictures?aula=album-701"],
    ] as const) {
      unmountAll();
      at(address);
      const off = await mountOn(tag, { children: DAYS_ONLY });
      expect(windowText(off)).toContain("ikke delt med dig");
    }
  });

  it("opens a thread marked sensitive to say it is read in Aula", async () => {
    at("/aula/messages?aula=thread-603");
    const card = await mountOn("messages");
    expect(windowText(card)).toContain("Følsom");
  });

  it("opens an album, and a picture in it, naming each as it is shown", async () => {
    at("/aula/pictures?aula=picture-701-802");
    const card = await mountOn("gallery");
    expect(card.shadowRoot?.querySelector(".viewer")).not.toBeNull();
    await tap(card, '.viewer-button[aria-label="Alle billeder"]');
    expect(location.search).toBe("?aula=album-701");
    unmountAll();
    at("/aula/pictures?aula=picture-701-999");
    const missing = await mountOn("gallery");
    expect(missing.shadowRoot?.querySelector(".viewer")).toBeNull();
    expect(location.search).toBe("?aula=album-701");
    unmountAll();
    at("/aula/pictures?aula=album-x");
    const gone = await mountOn("gallery");
    expect(windowText(gone)).toContain("Ikke fundet");
  });

  it("reads an album's pages until the picture its address names, and no further", async () => {
    const album = vi.fn((message: Record<string, unknown>) => ({
      ...ALBUM,
      media_count: 15,
      more: Number(message.page) < 2,
      media: ALBUM.media.map((media) => ({ ...media, id: media.id + 5 * Number(message.page) })),
    }));
    at("/aula/pictures?aula=picture-701-812");
    const card = await mountOn("gallery", {
      commands: { ...COMMANDS, "aula_connect/album/get": album },
    });
    await settled(card);
    expect(album.mock.calls.map(([message]) => message.page)).toEqual([0, 1, 2]);
    expect(card.shadowRoot?.querySelector(".viewer")).not.toBeNull();
    expect(location.search).toBe("?aula=picture-701-812");
    unmountAll();
    album.mockClear();
    at("/aula/pictures?aula=picture-701-999");
    const missing = await mountOn("gallery", {
      commands: { ...COMMANDS, "aula_connect/album/get": album },
    });
    await settled(missing);
    // Not in the album at all: every page is read once, then its pictures are shown.
    expect(album.mock.calls.map(([message]) => message.page)).toEqual([0, 1, 2]);
    expect(missing.shadowRoot?.querySelector(".viewer")).toBeNull();
    expect(location.search).toBe("?aula=album-701");
  });

  it("reads on from the pages kept for a picture its address names further back", async () => {
    const album = vi.fn((message: Record<string, unknown>) => ({
      ...ALBUM,
      album: { ...ALBUMS.albums[0], id: 706 },
      media_count: 10,
      more: Number(message.page) < 1,
      media: ALBUM.media.map((media) => ({ ...media, id: media.id + 5 * Number(message.page) })),
    }));
    const commands = { ...COMMANDS, "aula_connect/album/get": album };
    at("/aula/pictures?aula=picture-706-802");
    const first = await mountOn("gallery", { commands });
    await settled(first);
    expect(album.mock.calls.map(([message]) => message.page)).toEqual([0]);
    first.remove();
    at("/aula/pictures?aula=picture-706-808");
    const again = await mountOn("gallery", { commands });
    await settled(again);
    expect(album.mock.calls.map(([message]) => message.page)).toEqual([0, 1]);
    expect(again.shadowRoot?.querySelector(".viewer")).not.toBeNull();
    expect(location.search).toBe("?aula=picture-706-808");
  });

  it("opens an album and a picture again from what was read, as when the cards are made anew", async () => {
    const album = vi.fn(() => ({
      ...ALBUM,
      album: { ...ALBUMS.albums[0], id: 705, title: "Høstfest" },
    }));
    const commands = { ...COMMANDS, "aula_connect/album/get": album };
    at("/aula/pictures?aula=picture-705-802");
    const first = await mountOn("gallery", { commands });
    expect(album).toHaveBeenCalledTimes(1);
    const shown = first.shadowRoot?.querySelector("dialog .viewer-media")?.getAttribute("src");
    // Home Assistant makes the dashboard's cards anew, the address naming the picture.
    first.remove();
    const again = await mountOn("gallery", { commands });
    expect(album).toHaveBeenCalledTimes(1);
    expect(again.shadowRoot?.querySelector("dialog .viewer-media")?.getAttribute("src")).toBe(
      shown,
    );
    await tap(again, '.viewer-button[aria-label="Alle billeder"]');
    expect(texts(again, "dialog .detail-title")).toEqual(["Høstfest"]);
    again.remove();
    at("/aula/pictures?aula=picture-705-999");
    const missing = await mountOn("gallery", { commands });
    expect(album).toHaveBeenCalledTimes(1);
    expect(missing.shadowRoot?.querySelector(".viewer")).toBeNull();
    expect(location.search).toBe("?aula=album-705");
  });

  it("opens an album not among the newest by its id, and says so where Aula has none, or the login is not loaded", async () => {
    const older = { ...ALBUM, album: { ...ALBUMS.albums[0], id: 705, title: "Høstfest" } };
    const albums = (message: Record<string, unknown>): unknown => {
      if (message.album_id === 705) return older;
      if (message.album_id === 708) return { ...ALBUM, album: { ...ALBUMS.albums[1], id: 708 } };
      if (message.album_id === 706) throw wsError("not_found", "Not loaded", "entry_not_loaded");
      if (message.album_id === 707) throw wsError("home_assistant_error", "Aula is down");
      return { album: null, media_count: 0, more: false, media: [] };
    };
    at("/aula/pictures?aula=picture-705-802");
    const card = await mountOn("gallery", {
      commands: { ...COMMANDS, "aula_connect/album/get": albums },
    });
    expect(card.shadowRoot?.querySelector(".viewer")).not.toBeNull();
    await tap(card, '.viewer-button[aria-label="Alle billeder"]');
    expect(texts(card, "dialog .detail-title")).toEqual(["Høstfest"]);
    expect(windowText(card)).toContain("Markér som set");
    for (const [id, text] of [
      ["708", "Motionsdag"],
      ["704", "Ikke fundet"],
      ["706", "Aula Connects login er ikke indlæst lige nu"],
      ["707", "Aula kunne ikke læses lige nu"],
    ] as const) {
      unmountAll();
      at(`/aula/pictures?aula=album-${id}`);
      const missing = await mountOn("gallery", {
        commands: { ...COMMANDS, "aula_connect/album/get": albums },
      });
      expect(windowText(missing)).toContain(text);
    }
    // While its first page comes, the window is the gallery's, with grey tiles and no text.
    unmountAll();
    at("/aula/pictures?aula=album-709");
    const coming = await mountOn("gallery", {
      commands: { ...COMMANDS, "aula_connect/album/get": () => new Promise(() => undefined) },
    });
    expect(texts(coming, "dialog .detail-title")).toEqual(["Billeder"]);
    expect(coming.shadowRoot?.querySelectorAll("dialog .gallery-slot").length).toBeGreaterThan(0);
    expect(coming.shadowRoot?.querySelectorAll("dialog .status")).toHaveLength(0);
  });

  it("opens a thread not among the newest by its id, and says so where Aula has none, or the login is not loaded", async () => {
    const thread = (message: Record<string, unknown>): unknown => {
      if (message.thread_id === 607)
        return {
          thread: {
            id: 607,
            subject: "Gammel tråd",
            read: false,
            last_read: null,
            child_ids: [1002],
          },
          messages: THREAD_MESSAGES.messages,
        };
      if (message.thread_id === 608) return { messages: [] };
      if (message.thread_id === 614)
        return {
          thread: { id: 614, subject: "Tom tråd", read: true, last_read: null, child_ids: [1001] },
          messages: [],
        };
      if (message.thread_id === 613)
        return {
          thread: { id: 613, subject: "Ingen børn", read: true, last_read: null, child_ids: [] },
          messages: THREAD_MESSAGES.messages,
        };
      if (message.thread_id === 609) throw wsError("not_supported", "Sensitive");
      if (message.thread_id === 610) throw wsError("home_assistant_error", "Aula is down");
      if (message.thread_id === 612) throw wsError("not_found", "Not loaded", "entry_not_loaded");
      throw wsError("not_found", "No such thread", "thread_not_found");
    };
    const commands = { ...COMMANDS, "aula_connect/thread/get": thread };
    at("/aula/messages?aula=thread-607");
    const card = await mountOn("messages", { commands });
    expect(texts(card, "dialog .detail-title")).toEqual(["Gammel tråd"]);
    expect(windowText(card)).toContain("Oskar");
    expect(texts(card, "dialog .window-actions button")).toContain("Markér som læst");
    unmountAll();
    at("/aula/messages?aula=thread-613");
    const none = await mountOn("messages", { commands });
    expect(texts(none, "dialog .detail-title")).toEqual(["Ingen børn"]);
    expect(windowText(none)).not.toContain("Oskar");
    expect(windowText(none)).not.toContain("Ida");
    unmountAll();
    at("/aula/messages?aula=thread-614");
    const empty = await mountOn("messages", { commands });
    expect(texts(empty, "dialog .detail-title")).toEqual(["Tom tråd"]);
    expect(empty.shadowRoot?.querySelectorAll("dialog .msg-list li:not(.msg-end)")).toHaveLength(0);
    expect(texts(empty, "dialog .window-actions button")).toContain("Markér som ulæst");
    for (const [id, text] of [
      ["609", "Følsom"],
      ["610", "Aula kunne ikke læses lige nu"],
      ["611", "Ikke fundet"],
      ["612", "Aula Connects login er ikke indlæst lige nu"],
      ["x", "Ikke fundet"],
      ["608", "Kunne ikke hente fra Aula"],
    ] as const) {
      unmountAll();
      // A thread Aula Connect sends without itself is outside its API, and could not be read.
      if (id === "608") sendingOffContract();
      at(`/aula/messages?aula=thread-${id}`);
      const other = await mountOn("messages", { commands });
      expect(windowText(other)).toContain(text);
      if (id === "608") expect(windowText(other)).not.toContain("Markér");
    }
  });

  it("opens an event or a lesson of the week the address names", async () => {
    at(`/aula/week?aula=event-903`);
    const event = await mountOn("week", { config: { children: [1001] } });
    expect(windowText(event)).toContain("Loppemarked i skolegården");
    unmountAll();
    at("/aula/week?aula=event-202610290");
    const lesson = await mountOn("week", { config: { children: [1001] } });
    expect(texts(lesson, "dialog .detail-title")).toHaveLength(1);
    expect(windowText(lesson)).not.toContain("Hvem gælder det?");
    await tap(lesson, "dialog .detail-close");
    unmountAll();
    at(`/aula/week?week=2026-W46&aula=event-903`);
    const { card: later } = await mount("aula-connect-week-card", "thu-1000", {
      config: { children: [1001] },
      week: (_child, start) => weekData(start),
    });
    await settled(later);
    expect(windowText(later)).toContain("Loppemarked");
    expect(windowText(later)).toContain("Lørdag 14. november");
    expect(texts(later, ".week-head").join()).toContain("Uge 46");
    unmountAll();
    at("/aula/week?aula=event-nothing");
    const gone = await mountOn("week");
    expect(windowText(gone)).toContain("Ikke fundet");
    unmountAll();
    at(`/aula/week?aula=event-903`);
    const { card: waiting } = await mount("aula-connect-week-card", "thu-1000", {
      week: () => undefined,
    });
    await settled(waiting);
    expect(open(waiting)).toBe(false);
  });

  it("lets the user choose whose lesson it is, where the address names several children's", async () => {
    at("/aula/week?aula=event-202610290");
    const card = await mountOn("week");
    expect(texts(card, "dialog .detail-title")).toEqual(["Hvem gælder det?"]);
    await tap(card, "dialog .news-item", "Oskar");
    expect(windowText(card)).toContain("For Oskar");
    expect(location.search).toBe("?aula=event-202610290");
  });

  it("reads an event by its id alone, for the child Aula lists among the invited", async () => {
    at("/aula/week?aula=event-4711");
    const { card, hass } = await mount("aula-connect-week-card", "thu-1000", {
      children: READING,
      commands: COMMANDS,
    });
    await settled(card);
    expect(hass.callWS).toHaveBeenCalledWith({
      type: "aula_connect/event/get",
      entry_id: "entry-a",
      event_id: 4711,
    });
    expect(windowText(card)).toContain("Skole-hjem-samtaler 3.B");
    expect(windowText(card)).toContain("Jeres tid");
    expect(windowText(card)).not.toContain("For Ida");
  });

  it("reads an event beyond the weeks shown, and lets the user choose among those invited", async () => {
    at("/aula/week?aula=event-5521");
    const meeting = {
      ...EVENT_DETAILS[4711],
      id: 5521,
      start: "2026-12-10T14:00:00+01:00",
      end: "2026-12-10T17:00:00+01:00",
      children: [
        { child_id: 1001, booked: null },
        {
          child_id: 1002,
          booked: {
            start: "2026-12-10T15:00:00+01:00",
            end: "2026-12-10T15:15:00+01:00",
            location: "C3",
          },
        },
      ],
    };
    const { card } = await mount("aula-connect-week-card", "thu-1000", {
      children: READING,
      commands: COMMANDS,
      events: { 5521: meeting },
    });
    await settled(card);
    expect(texts(card, "dialog .detail-title")).toEqual(["Hvem gælder det?"]);
    await tap(card, "dialog .news-item", "Oskar");
    expect(windowText(card)).toContain("For Oskar");
    expect(windowText(card)).toContain("C3");
  });

  it("says where Aula lists none of the children among a meeting's invited, or has no such event", async () => {
    at("/aula/week?aula=event-4711");
    const { card: none } = await mount("aula-connect-week-card", "thu-1000", {
      children: READING,
      commands: COMMANDS,
      events: { 4711: { ...EVENT_DETAILS[4711], children: [] } },
    });
    await settled(none);
    expect(windowText(none)).toContain("Skole-hjem-samtaler 3.B");
    expect(windowText(none)).toContain("Aula viser ingen af jeres børn blandt de inviterede.");
    unmountAll();
    at("/aula/week?aula=event-4712");
    const party = await mountOn("week");
    expect(windowText(party)).toContain("Halloween-fest i SFO");
    expect(windowText(party)).not.toContain("Aula viser ingen af jeres børn");
    unmountAll();
    at("/aula/week?aula=event-4799");
    const gone = await mountOn("week");
    expect(windowText(gone)).toContain("Om begivenheden");
    expect(windowText(gone)).toContain("findes ikke");
  });

  it("names an event opened by a tap on the week by its id", async () => {
    at("/aula/week");
    const card = await mountOn("week", {
      scenario: "thu-1930-meeting",
      config: { children: [1001] },
    });
    await tap(card, '.focus-day [data-block="timetable"] .more');
    await tap(card, '.opens[data-detail$="|4711"]');
    expect(location.search).toBe("?aula=event-4711");
  });

  it("names a lesson or an event opened by a tap on the week by its id", async () => {
    at("/aula/week");
    const card = await mountOn("week", { config: { children: [1001] } });
    await tap(card, '.focus-day [data-block="timetable"] .more');
    await tap(card, '.opens[data-detail$="|2026-10-29T12:10:00+01:00"]');
    expect(location.search).toMatch(/^\?aula=event-20261029\d$/);
    await tap(card, "dialog .detail-close");
    await tap(card, '.nav-step[data-step="1"]');
    expect(location.search).toBe("?week=2026-W45");
  });

  it("opens Fravær's request, sick report and vacation at their first step", async () => {
    at("/aula/presence?aula=request-91");
    const request = await mountOn("presence");
    expect(windowText(request)).toContain("Juleferie");
    unmountAll();
    at("/aula/presence?aula=sick");
    const sick = await mountOn("presence");
    expect(windowText(sick)).toContain("Hvem er syg?");
    expect(sick.shadowRoot?.querySelector("dialog .face-choice[aria-pressed=true]")).toBeNull();
    unmountAll();
    at("/aula/presence?aula=vacation");
    const vacation = await mountOn("presence", { config: { sick: false } });
    expect(windowText(vacation)).toContain("Meld ferie/fri");
    unmountAll();
    at("/aula/presence?aula=request-5");
    const gone = await mountOn("presence", { config: { sick: false } });
    expect(windowText(gone)).toContain("Ikke fundet");
    unmountAll();
    at("/aula/presence?aula=sick");
    const off = await mountOn("presence", { children: DAYS_ONLY, config: { vacation: false } });
    expect(windowText(off)).toContain("ikke delt med dig");
    unmountAll();
    at("/aula/presence?aula=vacation");
    const none = await mountOn("presence", { children: DAYS_ONLY });
    expect(windowText(none)).toContain("ikke delt med dig");
  });

  it("opens the overview's important notes, hours and presence of a child", async () => {
    at("/aula?aula=important-1001");
    const important = await mountOn("overview");
    expect(windowText(important)).toContain("Vigtigt for Ida");
    unmountAll();
    at("/aula?aula=hours-1002");
    const hours = await mountOn("overview");
    expect(texts(hours, "dialog .detail-title")).toEqual(["Åbningstider"]);
    unmountAll();
    at("/aula?aula=presence-1001");
    const presence = await mountOn("overview");
    expect(windowText(presence)).toContain("Ida i dag");
    unmountAll();
    at("/aula?aula=presence-1001");
    const hidden = await mountOn("overview", { config: { children: [1002] } });
    expect(windowText(hidden)).toContain("ikke længere blandt");
    unmountAll();
    at("/aula?aula=important-7");
    const nobody = await mountOn("overview");
    expect(windowText(nobody)).toContain("Barnet er ikke i Aula Connect");
  });

  it("says why the overview's hours or presence cannot open where they could not be had", async () => {
    const refused = (): never => {
      throw wsError("home_assistant_error", "Aula could not be reached");
    };
    at("/aula?aula=hours-1002");
    const hours = await mountOn("overview", {
      commands: { ...COMMANDS, "aula_connect/opening_hours/get": refused },
    });
    expect(windowText(hours)).toContain("Det kunne ikke hentes fra Aula lige nu.");
    unmountAll();
    at("/aula?aula=presence-1001");
    const presence = await mountOn("overview", {
      commands: {
        ...COMMANDS,
        "aula_connect/day/subscribe": () => {
          throw wsError("not_found", "Child not found", "child_not_found");
        },
      },
    });
    expect(windowText(presence)).toContain("Det kunne ikke hentes fra Aula lige nu.");
    unmountAll();
    at("/aula?aula=presence-1001");
    const none = await mountOn("overview", {
      today: (child) => ({ ...todayOf(child), presence: null }),
    });
    expect(windowText(none)).toContain("Institutionen registrerer ikke fremmøde for barnet i dag.");
    unmountAll();
    at("/aula?aula=presence-1001");
    const waiting = await mountOn("overview", { holdDays: true });
    expect(open(waiting)).toBe(false);
  });

  it("opens a contact in its group once the group's guardians have come", async () => {
    at("/aula/contacts?aula=contact-62-51");
    const card = await mountOn("contacts");
    expect(find(card, ".contact-group select", undefined, HTMLSelectElement).value).toBe("62");
    expect(open(card)).toBe(true);
    unmountAll();
    at("/aula/contacts?aula=contact-61-999");
    const gone = await mountOn("contacts");
    expect(windowText(gone)).toContain("Ikke fundet");
    unmountAll();
    at("/aula/contacts?aula=contact-5-51");
    const group = await mountOn("contacts");
    expect(windowText(group)).toContain("Ikke fundet");
    unmountAll();
    at("/aula/contacts?aula=contact-61-51");
    const off = await mountOn("contacts", { children: DAYS_ONLY });
    expect(windowText(off)).toContain("ikke delt med dig");
  });

  it("says a contact's list could not be read, and shows the contact once Opdater reads it", async () => {
    at("/aula/contacts?aula=contact-61-51");
    let up = false;
    const contacts = (): unknown => {
      if (!up) throw wsError("home_assistant_error", "Aula could not be reached");
      return CONTACTS;
    };
    const card = await mountOn("contacts", {
      commands: {
        ...COMMANDS,
        "aula_connect/contact_group/get": contacts,
        "aula_connect/refresh": () => ({}),
      },
    });
    await settled(card);
    expect(windowText(card)).not.toContain("ikke længere");
    expect(texts(card, "dialog .alert")).toHaveLength(1);
    expect(location.search).toBe("?aula=contact-61-51");
    up = true;
    await tap(card, "dialog .refresh-button", "Opdater");
    await settled(card);
    expect(windowText(card)).toContain("Sam Sample");
    expect(location.search).toBe("?aula=contact-61-51");
    unmountAll();
    up = false;
    at("/aula/contacts?aula=contact-61-999");
    const gone = await mountOn("contacts", {
      commands: {
        ...COMMANDS,
        "aula_connect/contact_group/get": contacts,
        "aula_connect/refresh": () => ({}),
      },
    });
    expect(texts(gone, "dialog .alert")).toHaveLength(1);
    up = true;
    await tap(gone, "dialog .refresh-button", "Opdater");
    expect(windowText(gone)).toContain("ikke længere");
    unmountAll();
    up = false;
    at("/aula/contacts?aula=contact-61-x");
    const named = await mountOn("contacts", {
      commands: { ...COMMANDS, "aula_connect/contact_group/get": contacts },
    });
    expect(windowText(named)).toContain("ikke længere");
  });
});

describe("a window opened from an address, once what it shows has come", () => {
  it("waits for what it shows, and is marked read from there as from a tap", async () => {
    at("/aula/news?aula=post-9001");
    const news = await mount("aula-connect-news-card", "thu-1000", {
      children: READING,
      commands: { ...COMMANDS, "aula_connect/post/subscribe": () => undefined },
    });
    await settled(news.card);
    expect(open(news.card)).toBe(false);
    news.hass.connection.last("aula_connect/post/subscribe").callback(POSTS);
    await settled(news.card);
    await tap(news.card, "dialog .window-actions .filled-button", "Markér som læst");
    expect(windowText(news.card)).toContain("Markeret som læst");
    unmountAll();
    at("/aula/messages?aula=thread-601");
    const messages = await mount("aula-connect-messages-card", "thu-1000", {
      children: READING,
      commands: {
        ...COMMANDS,
        "aula_connect/thread/subscribe": () => undefined,
        "aula_connect/thread/mark_read": () => ({ changed: true }),
      },
    });
    await settled(messages.card);
    expect(open(messages.card)).toBe(false);
    messages.hass.connection.last("aula_connect/thread/subscribe").callback(MESSAGE_THREADS);
    await settled(messages.card);
    await tap(messages.card, "dialog .window-actions .filled-button", "Markér som læst");
    expect(windowText(messages.card)).toContain("Markeret som læst");
    unmountAll();
    at("/aula/pictures?aula=album-701");
    const gallery = await mount("aula-connect-gallery-card", "thu-1000", {
      children: READING,
      commands: {
        ...COMMANDS,
        "aula_connect/album/subscribe": () => undefined,
        "aula_connect/album/mark_seen": () => ({ notifications_deleted: 2 }),
      },
    });
    await settled(gallery.card);
    expect(open(gallery.card)).toBe(false);
    gallery.hass.connection.last("aula_connect/album/subscribe").callback(ALBUMS);
    await settled(gallery.card);
    expect(location.search).toBe("?aula=album-701");
    await tap(gallery.card, "dialog .gallery-seen .text-button", "Markér som set");
    expect(windowText(gallery.card)).toContain("Markeret som set");
  });

  it("names nothing of a picture shown once its album's window has closed", async () => {
    let answer: (album: unknown) => void = () => undefined;
    at("/aula/pictures?aula=picture-701-801");
    const { card } = await mount("aula-connect-gallery-card", "thu-1000", {
      children: READING,
      commands: {
        ...COMMANDS,
        "aula_connect/album/get": () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      },
    });
    await settled(card);
    await tap(card, "dialog .detail-close");
    answer(ALBUM);
    await settled(card);
    expect(location.search).toBe("");
  });

  it("opens a picture on a step of its own, which the back button closes before the album", async () => {
    at("/aula/pictures");
    const card = await mountOn("gallery");
    await tap(card, '[data-detail="album|701"]');
    await tap(card, ".gallery-thumb");
    expect(location.search).toBe("?aula=picture-701-801");
    expect(card.shadowRoot?.querySelector(".viewer")).not.toBeNull();
    history.back();
    await settled(card);
    expect(card.shadowRoot?.querySelector(".viewer")).toBeNull();
    expect(open(card)).toBe(true);
    expect(location.search).toBe("?aula=album-701");
    history.forward();
    await settled(card);
    expect(card.shadowRoot?.querySelector(".viewer")).not.toBeNull();
    const back = vi.spyOn(history, "back");
    await tap(card, '.viewer-button[aria-label="Alle billeder"]');
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
    history.back();
    await settled(card);
    expect(card.shadowRoot?.querySelector(".viewer")).toBeNull();
    history.back();
    await settled(card);
    expect(open(card)).toBe(false);
    expect(location.search).toBe("");
  });

  it("closes an album the back button leaves for another of its own address", async () => {
    at("/aula/pictures");
    const card = await mountOn("gallery");
    await tap(card, '[data-detail="album|701"]');
    history.pushState({ [MARK]: true }, "", "/aula/pictures?aula=picture-701-999");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settled(card);
    expect(card.shadowRoot?.querySelector(".viewer")).toBeNull();
    expect(windowText(card)).toContain("Udflugt til skoven");
    history.replaceState({ [MARK]: true }, "", "/aula/pictures?aula=album-702");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settled(card);
    expect(windowText(card)).toContain("Motionsdag");
  });

  it("finds a holiday of a week the address names", async () => {
    at(`/aula/week?week=2026-W42&aula=event-${String(idOf("h42"))}`);
    const { card } = await mount("aula-connect-week-card", "thu-1000", {
      config: { children: [1001] },
      week: (_child, start) => holidayFortnight(start),
    });
    await settled(card);
    expect(windowText(card)).toContain("Efterårsferie");
    unmountAll();
    at("/aula/week?week=2026-W42&aula=event-none");
    const { card: gone } = await mount("aula-connect-week-card", "thu-1000", {
      config: { children: [1001] },
      week: (_child, start) => holidayFortnight(start),
    });
    await settled(gone);
    expect(windowText(gone)).toContain("Ikke fundet");
  });

  it("is followed by no card before it has its configuration", async () => {
    at("/aula/news?aula=post-9001");
    const { hass } = await mount("aula-connect-news-card", "thu-1000", {
      children: READING,
      commands: COMMANDS,
    });
    const bare = document.createElement("aula-connect-news-card") as Card;
    bare.hass = hass;
    document.body.append(bare);
    await settled(bare);
    expect(bare.shadowRoot?.innerHTML).not.toContain("<dialog");
    bare.remove();
  });
});

describe("the week browsed", () => {
  it("is written in place of the address, this week by none, and a wrong one is this week", async () => {
    at("/aula/week");
    const card = await mountOn("week");
    const before = history.length;
    await tap(card, '.nav-step[data-step="1"]');
    expect(location.search).toBe("?week=2026-W45");
    await tap(card, ".nav-today");
    expect(location.search).toBe("");
    expect(history.length).toBe(before);
    unmountAll();
    at("/aula/week?week=2026-W99");
    await mountOn("week");
    expect(location.search).toBe("");
  });

  it("goes back to this week after ten minutes without a touch, on the important page too", async () => {
    at("/aula/important?week=2026-W46");
    const card = await mountOn("important");
    expect(texts(card, ".note-week").join()).toContain("Uge 46");
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(location.search).toBe("");
  });
});

describe("leaving a page", () => {
  it("takes its card's window and week out of the address Home Assistant carries along", async () => {
    at(`/aula/week?week=2026-W46&aula=event-903`);
    const { card } = await mount("aula-connect-week-card", "thu-1000", {
      config: { children: [1001] },
      week: (_child, start) => weekData(start),
    });
    await settled(card);
    expect(open(card)).toBe(true);
    const back = vi.spyOn(history, "back");
    history.pushState({ [MARK]: true }, "", "/aula/important?week=2026-W46&aula=event-903");
    card.remove();
    expect(location.search).toBe("");
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });

  it("leaves a new page's own window and week, which it did not write", async () => {
    at(`/aula/week?week=2026-W46&aula=event-903`);
    const { card } = await mount("aula-connect-week-card", "thu-1000", {
      config: { children: [1001] },
      week: (_child, start) => weekData(start),
    });
    await settled(card);
    history.pushState(null, "", "/aula/messages?week=2026-W47&aula=thread-601");
    card.remove();
    expect(location.search).toBe("?week=2026-W47&aula=thread-601");
    history.pushState(null, "", `/aula/week?aula=event-903`);
    const { card: again } = await mount("aula-connect-week-card", "thu-1000", {
      config: { children: [1001] },
      week: (_child, start) => weekData(start),
    });
    await settled(again);
    await tap(again, '.nav-step[data-step="1"]');
    history.pushState(null, "", "/aula/important?week=2026-W48&aula=event-4711");
    again.remove();
    expect(location.search).toBe("?week=2026-W48&aula=event-4711");
  });

  it("leaves what is another card's, and its own while still on its page", async () => {
    at("/aula/news?aula=thread-601");
    const card = await mountOn("news");
    history.pushState(null, "", "/aula/messages?aula=thread-601");
    card.remove();
    expect(location.search).toBe("?aula=thread-601");
    at("/aula/news?aula=post-9001");
    const again = await mountOn("news");
    again.remove();
    expect(location.search).toBe("?aula=post-9001");
  });
});
