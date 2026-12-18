import { describe, expect, it, vi } from "vitest";

import type { Child, ListedAbout } from "../../src/core/types.ts";
import { listedOpens, listedWords, type Naming } from "../../src/ui/aula-changes.ts";
import {
  concerning,
  covers,
  meetsDays,
  settled,
  Waiting,
  waitingFor,
} from "../../src/ui/waiting.ts";
import { FakeConnection, settle, wsError } from "../fake-hass.ts";
import { CONTRACT } from "../contract.ts";
import { listed, listing } from "../fixtures/listed.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";

const [IDA, OSKAR] = CHILDREN as [Child, Child];
const GROUPS = CONTRACT.groups;
const SUBSCRIBE = "aula_connect/unsettled/subscribe";

describe("the user's list of changes not settled", () => {
  it("is one subscription without an entry, shared by the connection", async () => {
    const connection = new FakeConnection();
    const waiting = waitingFor(connection);
    expect(waitingFor(connection)).toBe(waiting);
    await settle();
    expect(connection.subscriptions.map((each) => each.message)).toEqual([{ type: SUBSCRIBE }]);
    const before = waiting.version;
    connection.last(SUBSCRIBE).callback(listing({ id: "u1", command: "sick/report" }));
    expect(waiting.version).toBeGreaterThan(before);
    expect(waiting.list().map((each) => each.id)).toEqual(["u1"]);
    expect(waiting.get("u1")?.command).toBe("sick/report");
    expect(waiting.get("u2")).toBeUndefined();
  });

  it("is made again once the connection is ready, what the old one sends ignored", async () => {
    const connection = new FakeConnection();
    const waiting = waitingFor(connection);
    await settle();
    const first = connection.last(SUBSCRIBE);
    connection.emit("ready");
    await settle();
    expect(first.unsubscribe).toHaveBeenCalled();
    const second = connection.last(SUBSCRIBE);
    expect(second).not.toBe(first);
    first.callback(listing({ id: "old", command: "sick/report" }));
    expect(waiting.list()).toEqual([]);
    second.callback(listing({ id: "new", command: "sick/report" }));
    expect(waiting.list().map((each) => each.id)).toEqual(["new"]);
  });

  it("stays empty where it is refused", async () => {
    const connection = new FakeConnection();
    connection.refuse = wsError("unknown_command", "Unknown command");
    const waiting = waitingFor(connection);
    await settle();
    expect(waiting.list()).toEqual([]);
  });

  it("is always empty for a card without a connection", () => {
    expect(waitingFor(undefined).list()).toEqual([]);
    expect(waitingFor(undefined)).toBe(waitingFor(undefined));
  });

  it("reads a listed change back by its id, marked read back meanwhile", async () => {
    const waiting = new Waiting();
    const told = vi.fn();
    const stop = waiting.onChange(told);
    let answer: (value: unknown) => void = () => undefined;
    const callWS = vi.fn(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const check = waiting.check(callWS, "u1");
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/unsettled/check",
      unsettled_id: "u1",
    });
    expect(waiting.checking("u1")).toBe(true);
    answer({ result: "done", found: [{ child_id: 1001, status: "done" }] });
    await expect(check).resolves.toEqual({ result: "done", found: { "1001": "done" } });
    expect(waiting.checking("u1")).toBe(false);
    expect(told).toHaveBeenCalledTimes(2);
    stop();
    waiting.take([listed({ id: "u1", command: "sick/report", status: "checking" })]);
    expect(told).toHaveBeenCalledTimes(2);
    expect(waiting.checking("u1")).toBe(true);
  });

  it("tells a change found done or not done as settled", () => {
    expect(settled({ status: "done" })).toBe(true);
    expect(settled({ status: "not_done" })).toBe(true);
    expect(settled({ status: "unknown" })).toBe(false);
  });
});

describe("the listed changes that concern a window", () => {
  const sick = listed({
    id: "sick",
    command: "sick/report",
    children: [IDA.child_id],
    about: { from: "2026-10-29", to: "2026-10-29" },
  });
  const read = listed({
    id: "read",
    command: "thread/mark_read",
    entry_id: "entry-b",
    about: { from: null, to: null, thread_id: 7 },
  });
  const reply = listed({
    id: "reply",
    command: "thread/reply",
    about: { from: null, to: null, thread_id: 7 },
  });
  const plan = listed({ id: "plan", command: "plan/save", children: [IDA.child_id] });
  const odd = listed({ id: "odd", command: "album/mark_opened" });
  const list = [sick, read, reply, plan, odd];

  it("are those of a group Aula Connect puts one of its commands in", () => {
    expect(concerning(list, { commands: ["sick/undo"] }, GROUPS)).toEqual([sick]);
    expect(concerning(list, { commands: ["thread/mark_unread"] }, GROUPS)).toEqual([read, reply]);
    expect(concerning(list, { commands: ["thread/reply"] }, GROUPS)).toEqual([read, reply]);
    expect(concerning(list, { commands: ["album/mark_opened"] }, GROUPS)).toEqual([]);
  });

  it("are those of the same group under the API's names of the change", () => {
    const marked = listed({ id: "marked", command: "thread/mark_read" });
    const seen = listed({ id: "seen", command: "post/mark_seen" });
    const pictures = listed({ id: "pictures", command: "album/mark_seen" });
    const cleared = listed({ id: "cleared", command: "notification/clear" });
    const unmarked = listed({ id: "unmarked", command: "thread/mark_unread" });
    const named = [marked, seen, pictures, cleared, unmarked];
    expect(concerning(named, { commands: ["thread/mark_read"] }, GROUPS)).toEqual([
      marked,
      unmarked,
    ]);
    expect(concerning(named, { commands: ["post/mark_seen"] }, GROUPS)).toEqual([seen]);
    expect(concerning(named, { commands: ["album/mark_seen"] }, GROUPS)).toEqual([pictures]);
    expect(concerning(named, { commands: ["notification/clear"] }, GROUPS)).toEqual([cleared]);
  });

  it("follow the groups Aula Connect tells, not the names of the commands", () => {
    const odd = listed({ id: "odd", command: "sick/report", groups: ["read"] });
    expect(concerning([odd], { commands: ["thread/mark_read"] }, GROUPS)).toEqual([odd]);
    expect(concerning([odd], { commands: ["sick/undo"] }, GROUPS)).toEqual([]);
    expect(concerning([odd], { commands: ["sick/undo"] }, { "sick/undo": ["read"] })).toEqual([
      odd,
    ]);
  });

  it("are none before Aula Connect has told the groups of the window's commands", () => {
    expect(concerning(list, { commands: ["sick/undo"] }, {})).toEqual([]);
  });

  it("are told by the connection's list with the groups it was told", () => {
    const waiting = new Waiting();
    waiting.take(list);
    expect(waiting.concerning({ commands: ["sick/undo"] })).toEqual([]);
    const before = waiting.version;
    waiting.know(GROUPS);
    expect(waiting.version).toBe(before);
    expect(waiting.concerning({ commands: ["sick/undo"] })).toEqual([sick]);
  });

  it("of one of its children, or its login for a login's own", () => {
    expect(
      concerning(list, { commands: ["sick/report"], children: [OSKAR.child_id] }, GROUPS),
    ).toEqual([]);
    expect(
      concerning(list, { commands: ["sick/report"], children: [IDA.child_id] }, GROUPS),
    ).toEqual([sick]);
    expect(
      concerning(list, { commands: ["thread/mark_read"], entryId: "entry-a" }, GROUPS),
    ).toEqual([reply]);
  });

  it("about what it is about", () => {
    const thread = (id: number) => (about: ListedAbout) => about.thread_id === id;
    expect(concerning(list, { commands: ["thread/mark_read"], about: thread(8) }, GROUPS)).toEqual(
      [],
    );
    expect(concerning(list, { commands: ["thread/mark_read"], about: thread(7) }, GROUPS)).toEqual([
      read,
      reply,
    ]);
  });

  it("meet its days where either has none", () => {
    const days = { from: "2026-10-28", to: "2026-10-30" };
    expect(meetsDays(days, "2026-10-30", "2026-11-02")).toBe(true);
    expect(meetsDays(days, "2026-10-31", "2026-11-02")).toBe(false);
    expect(meetsDays({ from: null, to: null }, "2026-10-31", "2026-11-02")).toBe(true);
  });

  it("cover a series' days alone, by how it repeats from its first, to its end", () => {
    const weekly: ListedAbout = { from: "2026-10-26", to: "2026-11-16", repeat: "weekly" };
    expect(
      ["2026-10-26", "2026-10-29", "2026-11-02", "2026-11-09", "2026-11-23"].map((day) =>
        covers(weekly, day),
      ),
    ).toEqual([true, false, true, true, false]);
    const other: ListedAbout = { from: "2026-10-26", to: null, repeat: "every_2_weeks" };
    expect(
      ["2026-10-19", "2026-11-02", "2026-11-09", "2027-03-01"].map((day) => covers(other, day)),
    ).toEqual([false, false, true, true]);
    const once: ListedAbout = { from: "2026-10-26", to: null, repeat: "never" };
    expect(["2026-10-26", "2026-10-27", "2026-11-02"].map((day) => covers(once, day))).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("cover every day from the first to the last where no repeat is told, and every day without days", () => {
    const days: ListedAbout = { from: "2026-10-28", to: "2026-10-30" };
    expect(
      ["2026-10-27", "2026-10-28", "2026-10-29", "2026-10-31"].map((day) => covers(days, day)),
    ).toEqual([false, true, true, false]);
    expect(covers({ from: null, to: null }, "2026-10-29")).toBe(true);
  });
});

describe("a listed change's words", () => {
  const ctx = contextOf(scenarioNamed("thu-1000"));
  const naming: Naming = {
    children: [...CHILDREN, { ...IDA, entry_id: "entry-b", guardian: "" }],
    name: (child) => child.first_name,
  };
  const say = (fields: Parameters<typeof listed>[0]) => listedWords(listed(fields), ctx, naming);
  const of = { children: [IDA.child_id] };
  const days = (from: string, to: string) => ({ from, to });

  it("say a child's day from what is listed", () => {
    expect(
      say({ id: "a", command: "sick/report", ...of, about: days("2026-10-29", "2026-10-29") }),
    ).toBe("Sygemelding af Ida i dag, sendt som Lise Testesen");
    expect(
      say({ id: "a", command: "sick/undo", ...of, about: days("2026-10-28", "2026-10-28") }),
    ).toBe("Tilbagetrækning af sygemeldingen af Ida i går, sendt som Lise Testesen");
    expect(
      say({
        id: "a",
        command: "vacation/create",
        children: [IDA.child_id, OSKAR.child_id, 9999],
        about: days("2026-11-02", "2026-11-04"),
      }),
    ).toContain("Ferie/fri for Ida, Oskar,");
    expect(
      say({ id: "a", command: "vacation/delete", ...of, about: days("2026-11-02", "2026-11-02") }),
    ).toContain("Sletning af ferien/fri for Ida,");
    expect(say({ id: "a", command: "vacation/delete", ...of, entry_id: "entry-b" })).toBe(
      "Sletning af en ferie/fri",
    );
  });

  it("say a title only where it is told", () => {
    const request = { id: "a", command: "vacation_request/answer", ...of };
    expect(say(request)).toBe("Svar på en ferieanmodning for Ida, sendt som Lise Testesen");
    expect(say({ ...request, title: "Efterårsferie" })).toBe(
      "Svar på “Efterårsferie” for Ida, sendt som Lise Testesen",
    );
    expect(say({ id: "a", command: "event/answer" })).toBe(
      "Svar på en invitation, sendt som Lise Testesen",
    );
    expect(say({ id: "a", command: "event/answer", title: "Juletræ" })).toContain(
      "Svar på “Juletræ”",
    );
    expect(say({ id: "a", command: "meeting/book", ...of })).toContain(
      "Tid booket til Ida i en samtale",
    );
    expect(say({ id: "a", command: "meeting/move", ...of, title: "Samtale" })).toContain(
      "Tid flyttet for Ida i “Samtale”",
    );
    expect(say({ id: "a", command: "meeting/decline", ...of })).toContain(
      "En samtale afslået for Ida",
    );
    expect(say({ id: "a", command: "post/mark_seen" })).toContain("Et opslag markeret som set");
    expect(say({ id: "a", command: "album/mark_seen", title: "Tur" })).toContain(
      "“Tur” markeret som set",
    );
    expect(say({ id: "a", command: "album/mark_seen" })).toContain("Et album markeret som set");
  });

  it("say a thread's subject and a reply's text only where they are told", () => {
    expect(say({ id: "a", command: "thread/reply", title: "Tur", text: "Fint" })).toContain(
      "Svar i “Tur”: “Fint”",
    );
    expect(say({ id: "a", command: "thread/reply", text: "Fint" })).toContain(
      "Svar i en tråd: “Fint”",
    );
    expect(say({ id: "a", command: "thread/reply", untold: ["title", "text"] })).toContain(
      "Svar i en tråd",
    );
    expect(say({ id: "a", command: "thread/mark_read", title: "Tur" })).toContain(
      "“Tur” markeret som læst",
    );
    expect(say({ id: "a", command: "thread/mark_unread", title: "Tur" })).toContain(
      "“Tur” markeret som ulæst",
    );
    expect(say({ id: "a", command: "thread/mark_read" })).toContain("En tråd markeret som læst");
    expect(say({ id: "a", command: "thread/mark_unread" })).toContain("En tråd markeret som ulæst");
    expect(say({ id: "a", command: "thread/mark_read", title: "Tur" })).toContain(
      "“Tur” markeret som læst",
    );
    expect(say({ id: "a", command: "thread/mark_unread" })).toContain("En tråd markeret som ulæst");
    expect(say({ id: "a", command: "post/mark_seen" })).toContain("Et opslag markeret som set");
    expect(say({ id: "a", command: "album/mark_seen" })).toContain("Et album markeret som set");
    expect(say({ id: "a", command: "notification/clear", entry_id: "entry-b" })).toBe(
      "Rydning af alle notifikationer",
    );
  });

  it("say the part of Aula notifications are cleared from, and leave the guardian unsaid where none", () => {
    expect(
      say({
        id: "a",
        command: "notification/clear",
        about: { from: null, to: null, kind: "posts" },
      }),
    ).toBe("Rydning af notifikationerne fra Overblik, sendt som Lise Testesen");
    expect(say({ id: "a", command: "notification/clear", entry_id: "entry-b" })).toBe(
      "Rydning af alle notifikationer",
    );
  });

  it("say today for a change of a child's day told no days", () => {
    expect(say({ id: "a", command: "sick/report", ...of, entry_id: "entry-z" })).toBe(
      "Sygemelding af Ida i dag",
    );
    expect(say({ id: "a", command: "vacation/create", ...of, entry_id: "entry-z" })).toContain(
      "Ferie/fri for Ida,",
    );
  });

  it("are none for a change the cards have no words for", () => {
    expect(say({ id: "a", command: "album/mark_opened" })).toBeUndefined();
  });
});

describe("where a listed change's window is opened", () => {
  const at = (command: string, about: Partial<ListedAbout> = {}) =>
    listedOpens(listed({ id: "a", command, about: { from: null, to: null, ...about } }));

  it("is its page, and its window where what it is about has one", () => {
    expect(at("thread/reply", { thread_id: 501 })?.address).toEqual({
      kind: "thread",
      ids: ["501"],
    });
    expect(at("vacation_request/answer", { request_id: 5 })?.address).toEqual({
      kind: "request",
      ids: ["5"],
    });
    expect(at("vacation_request/answer")?.address?.ids).toEqual([]);
    expect(at("event/answer", { event_id: 3, occurrence: "2026-11-02" })?.address).toEqual({
      kind: "event",
      ids: ["3", "2026-11-02"],
    });
    expect(at("meeting/book", { event_id: 3 })?.address?.ids).toEqual(["3"]);
    expect(at("meeting/move")?.page).toBe("week");
    expect(at("meeting/decline")?.page).toBe("week");
    expect(at("thread/mark_read")?.page).toBe("messages");
    expect(at("thread/mark_unread")?.page).toBe("messages");
    expect(at("thread/mark_read", { thread_id: 7 })?.address).toEqual({
      kind: "thread",
      ids: ["7"],
    });
    expect(at("post/mark_seen", { post_id: 2 })?.address).toEqual({ kind: "post", ids: ["2"] });
    expect(at("album/mark_seen", { album_id: 4 })?.address).toEqual({ kind: "album", ids: ["4"] });
    expect(at("notification/clear", { kind: "pictures" })).toEqual({
      page: "notifications",
      query: "area=pictures",
    });
    expect(at("notification/clear")).toEqual({ page: "notifications" });
  });

  it("is Coming and going for a change of a child's day, which names no window of its own", () => {
    for (const command of [
      "sick/report",
      "sick/undo",
      "vacation/create",
      "vacation/delete",
      "plan/save",
      "plan/repeat/delete",
      "pickup/create",
      "pickup/delete",
    ])
      expect(at(command)).toEqual({ page: "absence" });
  });

  it("follows the groups Aula Connect tells, not the name of the command", () => {
    const opens = (groups: readonly string[], about: Partial<ListedAbout> = {}) =>
      listedOpens(
        listed({
          id: "a",
          command: "new/command",
          groups,
          about: { from: null, to: null, ...about },
        }),
      );
    expect(opens(["reply"], { thread_id: 7 })).toEqual({
      page: "messages",
      address: { kind: "thread", ids: ["7"] },
    });
    expect(opens(["unknown", "post"], { post_id: 2 })?.page).toBe("news");
    expect(opens(["unknown"])).toBeUndefined();
    expect(opens([])).toBeUndefined();
    expect(at("sick/report")).toEqual({ page: "absence" });
  });
});
