import { describe, expect, it, vi } from "vitest";

import {
  addPackChanges,
  deletePackChange,
  setThingIcon,
  fetchChildren,
  NotConnected,
  packErrorText,
  previewPack,
  subscribeWeek,
  updatePackStandard,
} from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import type { CallWS, WeekData } from "../../src/core/types.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { FakeConnection, present, sendingOffContract, wireChild, wsError } from "../fake-hass.ts";

const t = translator("en");
const IDA = present(CHILDREN[0]);
const RANGE = { start: "2026-10-26", end: "2026-11-09" };

const SHOES = {
  name: "Indesko",
  icon: null,
  subject: "IDR",
  contents: [],
  changed: true,
};
const CHANGE = {
  id: "01J",
  children: [1001],
  from: "2026-10-29",
  to: "2026-10-29",
  kind: "replace",
  where: { kind: "subject", name: "IDR" },
  thing: "Indesko",
  replaces: "Sko",
  author: "Lise Testesen",
  created: "2026-10-28T19:00:00+00:00",
  ends: "2026-10-29",
};

function answering(reply: unknown): ReturnType<typeof vi.fn<CallWS>> {
  return vi.fn<CallWS>(() => Promise.resolve(reply as never));
}

describe("what a child brings, as the week sends it", () => {
  it("takes each day's things, but a text, the changes with their icons, the standard's things and those typed before", async () => {
    sendingOffContract();
    const connection = new FakeConnection();
    const callback = vi.fn();
    await subscribeWeek(connection, IDA, RANGE, callback, vi.fn());
    connection.subscriptions[0]?.callback({
      pack: {
        "2026-10-29": [
          {
            name: "Idrætstaske",
            icon: "mdi:bag-personal",
            text: "Pakkes aftenen før.",
            subject: "IDR",
            contents: [{ name: "Håndklæde", icon: null }, { icon: "mdi:x" }, "Voks"],
            changed: false,
          },
          SHOES,
          { icon: "mdi:x" },
        ],
        "2026-10-30": "none",
        later: [],
      },
      changes: [
        CHANGE,
        { ...CHANGE, id: "c2", icon: "mdi:leaf" },
        { ...CHANGE, id: 7 },
        { ...CHANGE, kind: "borrow" },
        null,
      ],
      things: [{ name: "Indesko", icon: "mdi:shoe-sneaker" }, { name: "Sko" }, { icon: "mdi:x" }],
      used: [{ name: "Kastanjer", icon: "mdi:leaf" }, { name: "Kage" }, { icon: "mdi:x" }],
    });
    const week = callback.mock.calls[0]?.[0] as WeekData;
    expect(week.pack["2026-10-29"]?.[0]).not.toHaveProperty("text");
    expect(week).toMatchObject({
      pack: {
        "2026-10-29": [
          {
            name: "Idrætstaske",
            icon: "mdi:bag-personal",
            subject: "IDR",
            contents: [{ name: "Håndklæde", icon: null }],
            changed: false,
          },
          SHOES,
        ],
        "2026-10-30": [],
      },
      changes: [
        { ...CHANGE, icon: null },
        { ...CHANGE, id: "c2", icon: "mdi:leaf" },
      ],
      things: [
        { name: "Indesko", icon: "mdi:shoe-sneaker" },
        { name: "Sko", icon: null },
      ],
      used: [
        { name: "Kastanjer", icon: "mdi:leaf" },
        { name: "Kage", icon: null },
      ],
    });
  });

  it("takes a week from an Aula Connect that sends none of it as nothing to bring", async () => {
    const connection = new FakeConnection();
    const callback = vi.fn();
    await subscribeWeek(connection, IDA, RANGE, callback, vi.fn());
    connection.subscriptions[0]?.callback({});
    expect(callback.mock.calls[0]?.[0]).toMatchObject({
      pack: {},
      changes: [],
      things: [],
      used: [],
    });
  });

  it("fills in what a change lacks: no end, no author, the day itself", async () => {
    sendingOffContract();
    const connection = new FakeConnection();
    const callback = vi.fn();
    await subscribeWeek(connection, IDA, RANGE, callback, vi.fn());
    connection.subscriptions[0]?.callback({
      changes: [
        {
          id: "a",
          children: [1001, "1002"],
          from: "2026-10-29",
          kind: "add",
          where: { kind: "day" },
          thing: "Madpakke",
        },
        { ...CHANGE, where: { kind: "room", name: "x" } },
        { ...CHANGE, from: null },
      ],
    });
    expect(callback.mock.calls[0]?.[0]).toMatchObject({
      changes: [
        {
          id: "a",
          children: [1001],
          from: "2026-10-29",
          to: null,
          kind: "add",
          where: { kind: "day", name: null },
          thing: "Madpakke",
          replaces: null,
          author: null,
          created: "",
          ends: null,
        },
      ],
    });
  });
});

describe("the preview of what changes make of a day", () => {
  const remove = {
    kind: "remove" as const,
    where: { kind: "day" as const, name: null },
    thing: null,
    replaces: "Madpakke",
    icon: null,
  };

  it("is asked for children of one entry, and tells each child's list and the changes idle for it", async () => {
    const callWS = answering({
      children: [
        { child_id: 1001, pack: [{ ...SHOES, packed: false }], idle: [1] },
        { child_id: 1003, pack: [], idle: [] },
      ],
    });
    expect(
      await previewPack(callWS, "entry-a", [1001, 1003], "2026-10-29", [remove], false),
    ).toEqual([
      { child_id: 1001, pack: [{ ...SHOES, packed: false }], idle: [1] },
      { child_id: 1003, pack: [], idle: [] },
    ]);
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/pack/preview",
      entry_id: "entry-a",
      child_ids: [1001, 1003],
      date: "2026-10-29",
      changes: [remove],
      standard: false,
    });
  });

  it("is asked for the changes applied to the standard where they are always", async () => {
    const callWS = answering({ children: [] });
    await previewPack(callWS, "entry-a", [1001], "2026-10-29", [remove], true);
    expect(callWS).toHaveBeenCalledWith(expect.objectContaining({ standard: true }));
  });

  it("reads an answer outside its contract as far as it can, where reading is not strict", async () => {
    sendingOffContract();
    const callWS = answering({
      children: [
        { child_id: 1001, pack: [SHOES, { name: 7 }], idle: [1, 1.5, "0"] },
        { child_id: "1002", pack: [], idle: [] },
        { child_id: 1003 },
        "nonsense",
      ],
    });
    expect(await previewPack(callWS, "entry-a", [1001, 1003], "2026-10-29", [], false)).toEqual([
      { child_id: 1001, pack: [{ ...SHOES, packed: false }], idle: [1] },
      { child_id: 1003, pack: [], idle: [] },
    ]);
    expect(await previewPack(answering(null), "entry-a", [1001], "2026-10-29", [], false)).toEqual(
      [],
    );
  });

  it("refuses an answer outside its contract where reading is strict", async () => {
    const callWS = answering({ children: [{ child_id: 1001, pack: [{ name: 7 }], idle: [] }] });
    await expect(previewPack(callWS, "entry-a", [1001], "2026-10-29", [], false)).rejects.toThrow(
      /outside its API/,
    );
  });
});

describe("the commands that change what is packed", () => {
  it("keep dated changes and the standard's under a tap's key, set a thing's icon, and delete a change", async () => {
    const callWS = answering({});
    const changes = [
      {
        kind: "replace" as const,
        where: { kind: "subject" as const, name: "IDR" },
        thing: "Indesko",
        replaces: "Sko",
        icon: "mdi:shoe-sneaker",
      },
      {
        kind: "remove" as const,
        where: { kind: "day" as const, name: null },
        thing: null,
        replaces: "Madpakke",
        icon: null,
      },
    ];
    await addPackChanges(
      callWS,
      "entry-a",
      [1001, 1002],
      { from: "2026-10-29", to: "2026-11-05" },
      changes,
      "5f0c",
    );
    await addPackChanges(
      callWS,
      "entry-a",
      [1001],
      { from: "2026-10-29", to: null },
      changes,
      "5f0d",
    );
    await updatePackStandard(callWS, "entry-a", [1001, 1002], changes, "5f0e");
    await setThingIcon(callWS, "entry-a", "Kastanjer", "mdi:leaf");
    await setThingIcon(callWS, "entry-a", "Kastanjer", null);
    await deletePackChange(callWS, "entry-a", "01J");
    expect(callWS.mock.calls).toEqual([
      [
        {
          type: "aula_connect/pack/change/create",
          entry_id: "entry-a",
          child_ids: [1001, 1002],
          start: "2026-10-29",
          end: "2026-11-06",
          changes,
          request_key: "5f0c",
        },
      ],
      [
        {
          type: "aula_connect/pack/change/create",
          entry_id: "entry-a",
          child_ids: [1001],
          start: "2026-10-29",
          end: null,
          changes,
          request_key: "5f0d",
        },
      ],
      [
        {
          type: "aula_connect/pack/standard/update",
          entry_id: "entry-a",
          child_ids: [1001, 1002],
          changes,
          request_key: "5f0e",
        },
      ],
      [
        {
          type: "aula_connect/pack/thing/update",
          entry_id: "entry-a",
          thing: "Kastanjer",
          icon: "mdi:leaf",
        },
      ],
      [
        {
          type: "aula_connect/pack/thing/update",
          entry_id: "entry-a",
          thing: "Kastanjer",
          icon: null,
        },
      ],
      [{ type: "aula_connect/pack/change/delete", entry_id: "entry-a", change_id: "01J" }],
    ]);
  });

  it("are allowed where the entry lists the right", async () => {
    const connection = new FakeConnection();
    connection.children = () => ({
      children: [{ ...wireChild(IDA), rights: ["pack_changes", "vacations"] }],
    });
    const [listed] = await fetchChildren(connection);
    expect(listed?.allowed).toEqual(["vacations", "pack_changes"]);
  });

  it("say a change Aula Connect answered as unknown is safe to save, or delete, again", async () => {
    const unknown = vi.fn<CallWS>(() => Promise.reject(wsError("outcome_unknown", "x")));
    const failure = (sent: Promise<void>): Promise<unknown> =>
      sent.then(
        () => null,
        (error: unknown) => error,
      );
    const saved = await failure(
      addPackChanges(
        unknown,
        "entry-a",
        [1001],
        { from: "2026-10-29", to: null },
        [
          {
            kind: "add",
            where: { kind: "day", name: null },
            icon: null,
            thing: "Indesko",
            replaces: null,
          },
        ],
        "5f0c",
      ),
    );
    const deleted = await failure(deletePackChange(unknown, "entry-a", "01J"));
    expect([packErrorText(saved, t), packErrorText(deleted, t)]).toEqual([
      "The answer did not come back. You can safely save again here: the changes are kept only once.",
      "The answer did not come back. You can safely delete again: if it is already deleted, nothing more happens.",
    ]);
  });

  it("say a delete that failed could not be deleted", async () => {
    const failing = vi.fn<CallWS>(() => Promise.reject(wsError("home_assistant_error", "x")));
    const error = await deletePackChange(failing, "entry-a", "01J").then(
      () => null,
      (failure: unknown) => failure,
    );
    expect(packErrorText(error, t)).toBe("Aula Connect could not delete it just now. Try again.");
  });

  it("say nothing was sent where the connection went before the change could be", async () => {
    const down = vi.fn<CallWS>(() => Promise.reject(new NotConnected()));
    const error = await deletePackChange(down, "entry-a", "01J").then(
      () => null,
      (failure: unknown) => failure,
    );
    expect(packErrorText(error, t)).toBe(
      "Nothing was sent: the connection to Home Assistant is down.",
    );
  });

  it("say what went wrong without blaming Aula, which is never asked", () => {
    expect(packErrorText(wsError("unknown_command", "x"), t)).toBe(t("packFailed"));
    expect(packErrorText(wsError("not_allowed", "x"), t)).toBe(
      "Aula Connect's options don't allow this. Turn it on there, and try again.",
    );
    expect(packErrorText(wsError("invalid_format", "ends before"), t)).toBe(
      "Aula Connect could not read it: ends before",
    );
    expect(packErrorText({ code: "invalid_format" }, t)).toBe("Aula Connect could not read it: ");
    expect(packErrorText(wsError("not_found", "x"), t)).toBe(
      "Aula Connect does not know this login or child just now. Reload the page, and try again.",
    );
    expect(packErrorText(new Error("down"), t)).toBe(
      "Aula Connect could not save it just now. Try again.",
    );
  });
});
