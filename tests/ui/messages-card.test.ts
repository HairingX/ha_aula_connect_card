import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectMessagesCard } from "../../src/cards/messages-card.ts";
import {
  threadsOf,
  fetchThread,
  markThreadRead,
  markThreadUnread,
  replyAll,
} from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child, MessageThread, ThreadMessage } from "../../src/core/types.ts";
import { messagesView } from "../../src/model/messages.ts";
import { firstUnread } from "../../src/ui/messages.ts";
import { present, sendingOffContract, wsError } from "../fake-hass.ts";
import {
  MESSAGE_THREADS,
  SECOND_ENTRY,
  THREAD_MESSAGES,
  UNREAD as UNREAD_ITEMS,
  attachedOf,
  fileAt,
} from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE, seeingUnread } from "../fixtures/week.ts";
import { find, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { after, checks, NOT_DONE, outcomes, UNKNOWN } from "./outcome-helpers.ts";

const MESSAGES = "aula-connect-messages-card";
const OVERVIEW = "aula-connect-overview-card";
const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: [...child.reads, "messages"],
  allowed: [...EVERY_CHANGE, "read_messages"],
}));
// A login the user may read only the children's days through.
const UNREAD: Child[] = CHILDREN.map((child) => ({ ...child, reads: ["day"] }));
const IDA = present(READING[0]);
const OSKAR = present(READING[1]);
const LISTED = threadsOf(MESSAGE_THREADS);

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/thread/subscribe": () => MESSAGE_THREADS,
    "aula_connect/thread/get": () => THREAD_MESSAGES,
    "aula_connect/thread/mark_read": () => ({ changed: true }),
    "aula_connect/thread/mark_unread": () => ({ changed: true }),
    "aula_connect/thread/reply": () => ({ read: true }),
    ...overrides,
  };
}

function asked(calls: readonly (readonly unknown[])[], kind: string): Record<string, unknown>[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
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

describe("the messages", () => {
  it("lists the threads, the newest first, the unread and the sensitive marked", async () => {
    const { card } = await mount(MESSAGES, "thu-1000", { children: READING, commands: commands() });
    expect(card).toBeInstanceOf(AulaConnectMessagesCard);
    expect(texts(card, ".news-when")).toEqual(["I dag", "Tirsdag", "20. okt."]);
    expect(texts(card, ".news-title")).toEqual([
      "Tur til skoven fredag Ulæst",
      "Forældremøde 3.B",
      "Samtale Følsom",
    ]);
    expect(texts(card, ".news-excerpt")).toEqual([
      "Husk gummistøvler og madpakke.",
      "Tak for i aftes.",
    ]);
    expect(texts(card, ".news-by > span:not(.ov-minis)")).toEqual([
      "Ida · Karen Lund",
      "Ida og Oskar",
      "Oskar · Bo Holm",
    ]);
    expect(all(card, ".news-item.is-unread")).toHaveLength(1);
  });

  it("reads no thread where the user may read no login's messages, saying they are turned off", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: UNREAD,
      commands: commands(),
    });
    expect(texts(card, ".off")).toEqual([
      "Aula Connects indstillinger giver dig ikke lov at læse beskederne.",
    ]);
    expect(asked(hass.callWS.mock.calls, "messages")).toEqual([]);
  });

  it("names no one under a thread with one child shown and no employee, and says when there are none", async () => {
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: [IDA],
      commands: commands({
        "aula_connect/thread/subscribe": () => ({
          threads: [
            { ...MESSAGE_THREADS.threads[1], child_ids: [IDA.child_id] },
            MESSAGE_THREADS.threads[0],
          ],
          more: false,
        }),
      }),
    });
    expect(texts(card, ".news-by")).toEqual(["Karen Lund"]);
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    expect(texts(card, "dialog .detail-meta")).toEqual(["Karen Lund"]);
    unmountAll();
    const { card: none } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/subscribe": () => ({ threads: [], more: false }),
      }),
    });
    expect(texts(none, ".empty")).toEqual(["Ingen beskeder"]);
  });

  it("says while the threads come, and why they could not be read", async () => {
    const { card: waiting } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/subscribe": () => undefined }),
    });
    expect(all(waiting, ".status")).toHaveLength(1);
    unmountAll();
    const { card: broken } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/subscribe": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      }),
    });
    await settled(broken);
    expect(all(broken, ".alert")).toHaveLength(1);
  });

  it("counts the unread threads on the overview's tile, only where reading them is allowed", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      children: seeingUnread(READING),
      commands: commands({ "aula_connect/unread/subscribe": () => UNREAD_ITEMS }),
    });
    expect(texts(card, ".ov-tile")).toContain("1 Beskeder");
    unmountAll();
    const { card: off } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      children: UNREAD,
      commands: commands(),
    });
    expect(texts(off, ".ov-tile")).not.toContain("Beskeder");
    unmountAll();
    const { card: left, hass } = await mount(OVERVIEW, "thu-1000", {
      children: READING,
      config: { tabs: false, paths: { messages: false } },
      commands: commands(),
    });
    expect(texts(left, ".ov-tile").join()).not.toContain("Beskeder");
    expect(
      hass.connection.subscriptions.filter(
        ({ message }) => message.type === "aula_connect/thread/subscribe",
      ),
    ).toEqual([]);
  });
});

describe("a thread's window", () => {
  it("shows the messages as a conversation, naming whoever wrote, and marks it read on a tap", async () => {
    const threads = vi.fn(() => MESSAGE_THREADS);
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: [...READING, ...SECOND_ENTRY.map((child) => ({ ...child, allowed: [] }))],
      commands: commands({ "aula_connect/thread/subscribe": threads }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/get")).toEqual([
      { type: "aula_connect/thread/get", entry_id: IDA.entry_id, thread_id: 601 },
    ]);
    expect(texts(card, "dialog .msg-from")).toEqual(["Dig", "Mette Jensen", "Karen Lund"]);
    expect(texts(card, "dialog .msg-text")).toEqual([
      "Vi glæder os.",
      "Skal de have regntøj med?",
      "Husk gummistøvler og madpakke.",
    ]);
    expect(texts(card, "dialog .msg-note")).toEqual(["Modtagerne blev ændret · I går 12.00"]);
    expect(all(card, "dialog .msg.is-own")).toHaveLength(1);
    expect(asked(hass.callWS.mock.calls, "thread/mark_read")).toEqual([]);
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/mark_read")).toEqual([
      { type: "aula_connect/thread/mark_read", entry_id: IDA.entry_id, thread_id: 601 },
    ]);
    expect(windowText(card)).toContain("Markeret som læst");
  });

  it("opens at the newest message once it is on the page, and again once a reply has come back", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      // Only what is on the page has a place on it.
      const top = this.isConnected && this.matches(".msg-end") ? 500 : 0;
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
    const reply = {
      id: "m5",
      kind: "message",
      time: "2026-10-29T10:00:00+01:00",
      html: "<p>Ja.</p>",
      from: { name: "Ida Hansen", role: "guardian", own: true },
      attachments: [],
    };
    let replied = false;
    const answers = {
      ...commands(),
      "aula_connect/thread/get": () =>
        replied
          ? { ...THREAD_MESSAGES, messages: [reply, ...THREAD_MESSAGES.messages] }
          : THREAD_MESSAGES,
      "aula_connect/thread/reply": () => {
        replied = true;
        return { read: true };
      },
    };
    const { card } = await mount(MESSAGES, "thu-1000", { children: READING, commands: answers });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    const dialog = find(card, "dialog", undefined, HTMLDialogElement);
    expect(dialog.scrollTop).toBe(420);
    await type(card, "dialog textarea", "Ja.");
    expect(dialog.scrollTop).toBe(420);
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    expect(dialog.scrollTop).toBe(840);
    vi.restoreAllMocks();
  });

  it("opens at a line saying where the unread messages start, as Aula marks them", async () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const top = this.isConnected && this.matches(".msg-unread-from") ? 300 : 0;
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
    const answer = { ...THREAD_MESSAGES, thread: { ...THREAD_MESSAGES.thread, last_read: "m2" } };
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/get": () => answer }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    const list = all(card, "dialog .msg-list > li").map((item) =>
      item.matches(".msg-unread-from")
        ? "Ulæst"
        : (item.querySelector(".msg-text")?.textContent.trim() ?? ""),
    );
    expect(list.filter(Boolean)).toEqual([
      "Vi glæder os.",
      "Ulæst",
      "Skal de have regntøj med?",
      "Husk gummistøvler og madpakke.",
    ]);
    expect(find(card, "dialog", undefined, HTMLDialogElement).scrollTop).toBe(220);
    vi.restoreAllMocks();
  });

  it("draws the line above the oldest message Aula Connect says is unread, and none where none is", () => {
    const page = { thread: { id: 1, subject: "", read: false, children: [] }, messages: [] };
    const messages = (unread: string[]): ThreadMessage[] =>
      ["m3", "m2", "m1"].map((id) => ({
        id,
        kind: "message" as const,
        time: "",
        html: "",
        from: { name: null, role: "", own: false },
        attachments: [],
        unread: unread.includes(id),
      }));
    expect(firstUnread({ ...page, messages: messages(["m3"]) })).toBe("m3");
    expect(firstUnread({ ...page, messages: messages(["m3", "m2", "m1"]) })).toBe("m1");
    expect(firstUnread({ ...page, messages: messages([]) })).toBeUndefined();
  });

  it("lists what is attached to a message, opening what Aula has available, a document in Aula", async () => {
    const attached = [
      attachedOf({ name: "Forældrebrev.pdf", format: "pdf", file: fileAt("b1") }),
      attachedOf({ name: "Tur.jpg", kind: "media", format: "picture", file: fileAt("b2") }),
      attachedOf({ name: "Plan", kind: "link", url: "https://drive.example/plan" }),
      attachedOf({ name: "Skema.docx", file: fileAt("b3") }),
      attachedOf({ name: "Video.mp4", format: "video" }),
      attachedOf({ name: "Referat", kind: "document" }),
      attachedOf({ name: "Skript", kind: "link", url: "javascript:alert(1)" }),
      attachedOf({ name: "Data", url: "data:text/html,<p>x</p>" }),
    ];
    const [newest, ...older] = THREAD_MESSAGES.messages;
    const answer = {
      ...THREAD_MESSAGES,
      messages: [{ ...newest, attachments: attached }, ...older],
    };
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/get": () => answer }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    expect(texts(card, "dialog .msg-files li")).toEqual([
      "",
      "Forældrebrev.pdf",
      "Plan",
      "Skema.docx",
      "Video.mp4",
      "Referat Åbnes i Aula",
      "Skript",
      "Data",
    ]);
    expect(all(card, "dialog .msg-files a").map((anchor) => anchor.getAttribute("href"))).toEqual([
      fileAt("b1"),
      "https://drive.example/plan",
      fileAt("b3"),
    ]);
    expect(
      all(card, "dialog .msg-files ha-icon").map((shown) => shown.getAttribute("icon")),
    ).toEqual([
      "mdi:file-pdf-box",
      "mdi:download",
      "mdi:link-variant",
      "mdi:file-outline",
      "mdi:download",
      "mdi:video-outline",
      "mdi:file-document-outline",
      "mdi:link-variant",
      "mdi:file-outline",
    ]);
    expect(all(card, "dialog .msg")[2]?.querySelector(".msg-files")).not.toBeNull();
    expect(all(card, "dialog .msg-files")).toHaveLength(1);
  });

  it("shows a message with its bold, lists and links", async () => {
    const [newest, ...older] = THREAD_MESSAGES.messages;
    const html =
      '<p><strong>Husk</strong> <a href="https://example.com/liste">listen</a></p><ul><li>Støvler</li></ul><ol start="4"><li>Fjerde</li></ol>';
    const answer = { ...THREAD_MESSAGES, messages: [{ ...newest, html }, ...older] };
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/get": () => answer }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    expect(texts(card, "dialog .msg-text strong")).toEqual(["Husk"]);
    expect(all(card, "dialog .msg-text a").map((a) => a.getAttribute("href"))).toEqual([
      "https://example.com/liste",
    ]);
    expect(texts(card, "dialog .msg-text li")).toEqual(["Støvler", "Fjerde"]);
    expect(
      find(card, "dialog .msg-text ol", undefined, HTMLOListElement).getAttribute("start"),
    ).toBe("4");
  });

  it("marks a read thread unread on a tap, as Aula's one button does", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    await tap(card, '[data-detail="thread|602"]');
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/mark_unread")).toEqual([]);
    await tap(card, "dialog .window-actions .filled-button", "Markér som ulæst");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/mark_unread")).toEqual([
      { type: "aula_connect/thread/mark_unread", entry_id: IDA.entry_id, thread_id: 602 },
    ]);
    expect(windowText(card)).toContain("Markeret som ulæst");
    expect(texts(card, "dialog .window-actions button")).toEqual(["Send svar til alle"]);
    await expect(markThreadUnread(() => Promise.resolve(null), "entry-a", 1)).resolves.toEqual({
      marked: false,
      afterError: false,
    });
  });

  it("names whoever wrote by their role where Aula Connect gives no name", async () => {
    sendingOffContract();
    const roles = ["child", "employee", "", "other"].map((role, index) => ({
      id: `r${String(index)}`,
      kind: index === 3 ? "message_deleted" : "message",
      time: index === 2 ? "soon" : "2026-10-28T11:00:00+01:00",
      html: "<p>Hej</p>",
      from: { name: null, role, own: false },
    }));
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/get": () => ({ thread: THREAD_MESSAGES.thread, messages: roles }),
      }),
    });
    await tap(card, '[data-detail="thread|602"]');
    await settled(card);
    expect(texts(card, "dialog .msg-from")).toEqual(["Nogen", "En medarbejder", "En elev"]);
    expect(texts(card, "dialog .msg-note")).toEqual(["En besked blev slettet · I går 11.00"]);
    expect(texts(card, "dialog .msg-time")).toContain("");
    expect(texts(card, "dialog .window-actions button")).toEqual([
      "Markér som ulæst",
      "Send svar til alle",
    ]);
  });

  it("shows a message of a kind it does not know as written, with its text and sender, never as a change of recipients", async () => {
    const [newest, ...rest] = THREAD_MESSAGES.messages;
    const answer = {
      ...THREAD_MESSAGES,
      messages: [{ ...newest, kind: "unknown" }, ...rest],
    };
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/get": () => answer }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    expect(texts(card, "dialog .msg-text")).toContain("Husk gummistøvler og madpakke.");
    expect(texts(card, "dialog .msg-from")).toContain("Karen Lund");
    expect(texts(card, "dialog .msg-note")).toEqual(["Modtagerne blev ændret · I går 12.00"]);
  });

  it("reads nothing of a thread marked sensitive, saying to read it in Aula", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    await tap(card, '[data-detail="thread|603"]');
    await settled(card);
    expect(windowText(card)).toContain("Beskeden er markeret følsom. Læs den i Aula.");
    expect(texts(card, "dialog .detail-labels .label")).toEqual(["Følsom"]);
    expect(asked(hass.callWS.mock.calls, "thread/get")).toEqual([]);
    expect(all(card, "dialog .window-actions")).toEqual([]);
  });

  it("says to read a listed thread in Aula where Aula Connect answers it is sensitive, offering nothing", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/get": () => {
          throw wsError("not_supported", "Sensitive");
        },
      }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    expect(windowText(card)).toContain("Beskeden er markeret følsom. Læs den i Aula.");
    expect(windowText(card)).not.toContain("Kunne ikke hente fra Aula");
    expect(texts(card, "dialog .detail-labels .label")).toEqual(["Følsom"]);
    expect(all(card, "dialog textarea")).toEqual([]);
    expect(all(card, "dialog .window-actions")).toEqual([]);
    expect(asked(hass.callWS.mock.calls, "thread/get")).toHaveLength(1);
  });

  it("keeps the messages shown where reading the thread again after a reply fails", async () => {
    let reads = 0;
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/get": () => {
          reads += 1;
          if (reads > 1) throw wsError("home_assistant_error", "Aula could not be reached");
          return THREAD_MESSAGES;
        },
      }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    await type(card, "dialog textarea", "Ja.");
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/get")).toHaveLength(2);
    expect(windowText(card)).toContain("Svaret er sendt til alle i tråden");
    expect(all(card, "dialog .alert")).toEqual([]);
    expect(texts(card, "dialog .msg-text")).toEqual([
      "Vi glæder os.",
      "Skal de have regntøj med?",
      "Husk gummistøvler og madpakke.",
    ]);
  });

  it("says while the messages come, why they could not be read, and why marking failed", async () => {
    const { card: waiting } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/get": () => new Promise(() => undefined) }),
    });
    await tap(waiting, '[data-detail="thread|601"]');
    expect(all(waiting, "dialog .status")).toHaveLength(1);
    unmountAll();
    const down = () => {
      throw wsError("home_assistant_error", "Aula could not be reached");
    };
    const { card: broken } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/get": down }),
    });
    await tap(broken, '[data-detail="thread|601"]');
    await settled(broken);
    expect(all(broken, "dialog .alert")).toHaveLength(1);
    unmountAll();
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/mark_read": down }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await settled(card);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(find(card, "dialog .window-actions button", "Markér som læst").disabled).toBe(false);
  });

  it("says a thread Aula no longer has, where it is marked read, without advice to reply", async () => {
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/mark_read": () => {
          throw wsError("not_found", "No such thread", "thread_not_found");
        },
      }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([
      "Aula har ikke længere denne tråd for barnet. Siden viser det, der gælder nu.",
    ]);
  });

  it("replies to everyone in the thread once, only with something written, and offers another", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    const input = find(card, "dialog textarea", undefined, HTMLTextAreaElement);
    expect(input.getAttribute("aria-label")).toBe("Svar til alle i tråden");
    expect(input.placeholder).toBe("Skriv til alle i tråden…");
    const send = () => find(card, "dialog .window-actions button", "Send svar til alle");
    expect(texts(card, "dialog .window-actions button")).toEqual([
      "Markér som læst",
      "Send svar til alle",
    ]);
    expect(send().disabled).toBe(true);
    await type(card, "dialog textarea", "  ");
    expect(send().disabled).toBe(true);
    await type(card, "dialog textarea", " Ja, regntøj. ");
    expect(asked(hass.callWS.mock.calls, "thread/reply")).toEqual([]);
    const reads = asked(hass.callWS.mock.calls, "thread/get").length;
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/reply")).toEqual([
      {
        type: "aula_connect/thread/reply",
        entry_id: IDA.entry_id,
        thread_id: 601,
        text: "Ja, regntøj.",
      },
    ]);
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
    expect(texts(card, "dialog .window-actions button")).toEqual([
      "Markér som ulæst",
      "Skriv et svar mere",
    ]);
    expect(all(card, "dialog textarea")).toEqual([]);
    expect(asked(hass.callWS.mock.calls, "thread/get").length).toBeGreaterThan(reads);
    await tap(card, "dialog .text-button", "Skriv et svar mere");
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe("");
    expect(asked(hass.callWS.mock.calls, "thread/reply")).toHaveLength(1);
  });

  it("still offers marking read where the reply left the thread unread", async () => {
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({ "aula_connect/thread/reply": () => ({ read: false }) }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    await type(card, "dialog textarea", "Ja.");
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    expect(texts(card, "dialog .window-actions button")).toEqual([
      "Markér som læst",
      "Skriv et svar mere",
    ]);
  });

  it("says why a reply failed, keeping what was written to send again", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/reply": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      }),
    });
    await tap(card, '[data-detail="thread|602"]');
    await settled(card);
    await type(card, "dialog textarea", "Tak.");
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe("Tak.");
    expect(find(card, "dialog .window-actions button", "Send svar til alle").disabled).toBe(false);
    expect(asked(hass.callWS.mock.calls, "thread/reply")).toHaveLength(1);
  });

  it("offers no reply where the login does not allow replying, only marking it unread", async () => {
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING.map((child) => ({ ...child, allowed: ["read_messages"] })),
      commands: commands(),
    });
    await tap(card, '[data-detail="thread|602"]');
    await settled(card);
    expect(all(card, "dialog .off")).toEqual([]);
    expect(all(card, "dialog textarea")).toEqual([]);
    expect(texts(card, "dialog .window-actions button")).toEqual(["Markér som ulæst"]);
    unmountAll();
    const { card: none } = await mount(MESSAGES, "thu-1000", {
      children: READING.map((child) => ({ ...child, allowed: [] })),
      commands: commands(),
    });
    await tap(none, '[data-detail="thread|602"]');
    await settled(none);
    expect(all(none, "dialog .window-actions")).toEqual([]);
  });
});

describe("the messages as the card reads them", () => {
  it("lists a thread only for the children it names, and none that names no child", () => {
    const [first] = LISTED as [MessageThread];
    const view = messagesView(
      [
        {
          entry: IDA,
          data: [
            { ...first, id: 1, children: [] },
            { ...first, id: 2, children: [OSKAR.child_id] },
          ],
          error: undefined,
          loading: false,
        },
      ],
      "Europe/Copenhagen",
      [IDA, OSKAR],
    );
    expect(view.items.map((item) => [item.thread.id, item.children])).toEqual([[2, [OSKAR]]]);
  });

  it("shows a thread two logins share once, unread where either has not read it", () => {
    const [first] = LISTED as [MessageThread];
    const view = messagesView(
      [
        { entry: IDA, data: [{ ...first, read: true }], error: undefined, loading: false },
        {
          entry: present(SECOND_ENTRY[0]),
          data: [first, { ...first, id: 9, time: "later" }],
          error: undefined,
          loading: false,
        },
        { entry: OSKAR, data: undefined, error: new Error("down"), loading: false },
      ],
      "Europe/Copenhagen",
      [IDA, OSKAR],
    );
    expect(view.items.map((item) => [item.thread.id, item.unread, item.entry])).toEqual([
      [601, true, IDA],
    ]);
    expect(view.unread).toBe(1);
    expect(view.errors).toHaveLength(1);
  });

  it("keeps each login's threads in Aula's order, and weaves two logins' together by time", () => {
    const [first] = LISTED as [MessageThread];
    const at = (id: number, time: string) => ({ ...first, id, time, children: [IDA.child_id] });
    const view = messagesView(
      [
        {
          entry: IDA,
          data: [at(1, "2026-10-20T08:00:00Z"), at(2, "2026-10-28T08:00:00Z")],
          error: undefined,
          loading: false,
        },
        {
          entry: present(SECOND_ENTRY[0]),
          data: [at(3, "2026-10-29T08:00:00Z"), at(4, "2026-10-19T08:00:00Z")],
          error: undefined,
          loading: false,
        },
      ],
      "Europe/Copenhagen",
      [IDA, OSKAR],
    );
    expect(view.items.map((item) => item.thread.id)).toEqual([3, 1, 2, 4]);
  });

  it("takes a thread and a message only with an id and a time, and their fields only with their types", async () => {
    sendingOffContract();
    expect(
      threadsOf({
        threads: [
          { id: 1, time: "2026-10-29T08:00:00+01:00", subject: 7, child_ids: [1001, "x"] },
          { id: 2 },
        ],
      }),
    ).toEqual([
      {
        id: 1,
        subject: "",
        time: "2026-10-29T08:00:00+01:00",
        text: null,
        read: true,
        sensitive: false,
        children: [1001],
        from: null,
      },
    ]);
    expect(threadsOf(null)).toEqual([]);
    await expect(
      fetchThread(
        () =>
          Promise.resolve({
            thread: { id: 1, read: true, child_ids: [] },
            messages: [
              {
                id: "a",
                time: "2026-10-29T08:00:00+01:00",
                attachments: [
                  { name: "Brev.pdf", url: "" },
                  { kind: "file" },
                  { name: "Plan", kind: "link", url: "https://drive.example/plan" },
                ],
              },
              { id: 3, time: "x" },
            ],
          }),
        "entry-a",
        1,
      ),
    ).resolves.toEqual({
      thread: { id: 1, subject: "", read: true, children: [] },
      messages: [
        {
          id: "a",
          kind: "unknown",
          time: "2026-10-29T08:00:00+01:00",
          html: "",
          from: { name: null, role: "", own: false },
          attachments: [
            {
              name: "Brev.pdf",
              kind: "file",
              format: "unknown",
              file: null,
              preview: null,
              url: null,
            },
            {
              name: "Plan",
              kind: "link",
              format: "unknown",
              file: null,
              preview: null,
              url: "https://drive.example/plan",
            },
          ],
          unread: false,
        },
      ],
    });
    await expect(
      fetchThread(
        () =>
          Promise.resolve({
            thread: { id: 7, read: false, last_read: "m2", child_ids: [1001, "x"] },
          }),
        "entry-a",
        7,
      ),
    ).resolves.toEqual({
      thread: { id: 7, subject: "", read: false, children: [1001] },
      messages: [],
    });
    await expect(
      fetchThread(() => Promise.resolve({ thread: { id: "7" } }), "entry-a", 7),
    ).rejects.toThrow("a thread it cannot have");
    await expect(fetchThread(() => Promise.resolve(null), "entry-a", 7)).rejects.toThrow(
      "a thread it cannot have",
    );
    await expect(
      markThreadRead(() => Promise.resolve({ changed: true }), "entry-a", 1),
    ).resolves.toEqual({ marked: true, afterError: false });
    await expect(markThreadRead(() => Promise.resolve(null), "entry-a", 1)).resolves.toEqual({
      marked: false,
      afterError: false,
    });
    await expect(replyAll(() => Promise.resolve(null), "entry-a", 1, "Hej")).resolves.toEqual({
      read: false,
      afterError: false,
    });
    await expect(
      replyAll(() => Promise.resolve({ read: true, after_error: true }), "entry-a", 1, "Hej"),
    ).resolves.toEqual({ read: true, afterError: true });
  });
});

describe("a reply or a read mark Aula answered with an error", () => {
  async function reply(overrides: Commands) {
    const mounted = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands(overrides),
    });
    await tap(mounted.card, '[data-detail="thread|601"]');
    await settled(mounted.card);
    await type(mounted.card, "dialog textarea", "Ja, regntøj.");
    await tap(mounted.card, "dialog .window-actions button", "Send svar til alle");
    await settled(mounted.card);
    return mounted;
  }

  it("does not mark a thread unread while a reply, which marks it read, is on its way", async () => {
    const readThreads = {
      ...MESSAGE_THREADS,
      threads: MESSAGE_THREADS.threads.map((thread) => ({ ...thread, read: true })),
    };
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/subscribe": () => readThreads,
        "aula_connect/thread/get": () => ({
          ...THREAD_MESSAGES,
          thread: { ...THREAD_MESSAGES.thread, read: true },
        }),
        "aula_connect/thread/reply": () => new Promise(() => undefined),
      }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await type(card, "dialog textarea", "Ja, regntøj.");
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    for (const button of all(card, "dialog button"))
      if (
        button instanceof HTMLButtonElement &&
        !button.disabled &&
        button.textContent.includes("Markér som ulæst")
      )
        button.click();
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/mark_unread")).toEqual([]);
    expect(asked(hass.callWS.mock.calls, "thread/reply")).toHaveLength(1);
  });

  it("reads a reply back where it cannot be seen whether it went, and sends it again on a tap", async () => {
    const { card, hass } = await reply({
      "aula_connect/thread/reply": outcomes(["unknown", "after"], { read: true }),
      "aula_connect/unsettled/check": checks(["unknown", "not_done"]),
    });
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .window-actions button", "Send svar til alle").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(asked(hass.callWS.mock.calls, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    await tap(card, "dialog .window-actions button", "Send svar til alle");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/reply")).toHaveLength(2);
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
    expect(texts(card, "dialog .after-error")).toEqual([after("beskeden er sendt")]);
  });

  it("takes a reply found sent on reading back as sent", async () => {
    const { card, hass } = await reply({
      "aula_connect/thread/reply": outcomes(["unknown"]),
      "aula_connect/unsettled/check": checks(["done"]),
    });
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "thread/reply")).toHaveLength(1);
    expect(texts(card, "dialog .done-line")).toEqual(["Svaret er sendt til alle i tråden"]);
    expect(texts(card, "dialog .after-error")).toEqual([after("beskeden er sendt")]);
    expect(all(card, "dialog textarea")).toEqual([]);
  });

  it("takes a thread found marked read on reading back as read", async () => {
    const { card, hass } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/mark_read": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, '[data-detail="thread|601"]');
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .window-actions button", "Markér som læst").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(asked(hass.callWS.mock.calls, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(windowText(card)).toContain("Markeret som læst");
    expect(texts(card, "dialog .after-error")).toEqual([after("tråden er markeret som læst")]);
    expect(asked(hass.callWS.mock.calls, "thread/mark_read")).toHaveLength(1);
  });

  it("says a thread was marked unread though Aula answered with an error", async () => {
    const { card } = await mount(MESSAGES, "thu-1000", {
      children: READING,
      commands: commands({
        "aula_connect/thread/mark_unread": outcomes(["after"], { changed: true }),
      }),
    });
    await tap(card, '[data-detail="thread|602"]');
    await settled(card);
    await tap(card, "dialog .window-actions .filled-button", "Markér som ulæst");
    expect(windowText(card)).toContain("Markeret som ulæst");
    expect(texts(card, "dialog .after-error")).toEqual([after("tråden er markeret som ulæst")]);
  });
});
