import { describe, expect, it, vi } from "vitest";

import {
  askRequest,
  ChangeFailed,
  checkListed,
  listedOf,
  newRequest,
  newTap,
  withRequest,
} from "../../src/core/api.ts";
import { wsError } from "../fake-hass.ts";

// An error as Home Assistant's websocket sends one with Aula Connect's placeholders.
function named(code: string, placeholders: Record<string, unknown>): Error {
  return Object.assign(wsError(code, "No"), { translation_placeholders: placeholders });
}

describe("a tap's request key", () => {
  it("is sent with every command of the tap, and is new for each tap", async () => {
    const callWS = vi.fn(() => Promise.resolve({ ok: true }));
    const keyed = withRequest(callWS, "tap-1");
    await expect(keyed({ type: "aula_connect/sick/report", child_id: 1001 })).resolves.toEqual({
      ok: true,
    });
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/sick/report",
      child_id: 1001,
      request: "tap-1",
    });
    const keys = new Set([newRequest(), newRequest(), newRequest()]);
    expect(keys.size).toBe(3);
    for (const key of keys) expect(key.length).toBeLessThanOrEqual(64);
  });
});

describe("the listed change a failed change names", () => {
  it("is its own where it went without telling, and the one that held it back where refused", () => {
    const sent = { type: "aula_connect/sick/report" };
    expect(new ChangeFailed(named("unknown", { unsettled_id: "u1" }), sent).held).toEqual({
      id: "u1",
      same: true,
    });
    expect(
      new ChangeFailed(named("unsettled", { unsettled_id: "u2", same: "false" }), sent).held,
    ).toEqual({ id: "u2", same: false });
    expect(
      new ChangeFailed(named("unsettled", { unsettled_id: "u3", same: "true" }), sent).held,
    ).toEqual({ id: "u3", same: true });
    expect(new ChangeFailed(named("unknown", {}), sent).held).toBeUndefined();
    expect(new ChangeFailed(named("not_done", { unsettled_id: "u4" }), sent).held).toBeUndefined();
    expect(new ChangeFailed(wsError("unknown", "No"), sent).held).toBeUndefined();
    expect(new ChangeFailed(null, sent).held).toBeUndefined();
  });
});

describe("reading back a listed change", () => {
  it("asks by its id alone, and answers what was found of each of the user's children", async () => {
    const callWS = vi.fn(() =>
      Promise.resolve({ result: "unknown", found: { "1001": "done", "1002": "maybe", x: 3 } }),
    );
    await expect(checkListed(callWS, "u1")).resolves.toEqual({
      result: "unknown",
      found: { "1001": "done" },
    });
    expect(callWS).toHaveBeenCalledWith({ type: "aula_connect/check", unsettled_id: "u1" });
    await expect(
      checkListed(() => Promise.resolve({ result: "not_done", found: { "7": "not_done" } }), "u1"),
    ).resolves.toEqual({ result: "not_done", found: { "7": "not_done" } });
    await expect(checkListed(() => Promise.resolve({ result: "done" }), "u1")).resolves.toEqual({
      result: "done",
      found: {},
    });
  });

  it("tells nothing where the change is still on its way, is listed no more, or the read fails", async () => {
    await expect(
      checkListed(() => Promise.resolve({ result: "sending", found: {} }), "u1"),
    ).resolves.toEqual({ result: "unknown", found: {} });
    await expect(
      checkListed(() => Promise.reject(wsError("not_found", "No")), "u1"),
    ).resolves.toEqual({ result: "unknown", found: {} });
    await expect(checkListed(() => Promise.resolve(null), "u1")).resolves.toEqual({
      result: "unknown",
      found: {},
    });
  });
});

/** A tap made now, under the key `key`. */
const TAP = { key: "t", at: Date.now() };

describe("what became of a tap", () => {
  it("is asked by its key, and told as Aula Connect keeps it", async () => {
    const callWS = vi.fn(() => Promise.resolve({ status: "preparing" }));
    await expect(askRequest(callWS, { key: "tap-1", at: Date.now() })).resolves.toEqual({
      status: "preparing",
    });
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/request",
      request: "tap-1",
      age: expect.any(Number) as unknown,
    });
    const answering = (answer: unknown) => () => Promise.resolve(answer);
    await expect(
      askRequest(answering({ status: "done", result: { marked: 2 } }), TAP),
    ).resolves.toEqual({ status: "done", result: { marked: 2 } });
    await expect(askRequest(answering({ status: "done" }), TAP)).resolves.toEqual({
      status: "done",
      result: {},
    });
    const error = { code: "not_found", message: "No", translation_key: "x" };
    await expect(askRequest(answering({ status: "failed", error }), TAP)).resolves.toEqual({
      status: "failed",
      error,
    });
    await expect(askRequest(answering({ status: "failed" }), TAP)).resolves.toEqual({
      status: "failed",
      error: {},
    });
  });

  it("follows a refusal to the listed change, with its status or what it was settled as", async () => {
    const answering = (answer: unknown) => () => Promise.resolve(answer);
    await expect(
      askRequest(
        answering({ status: "unsettled", unsettled_id: "u1", same: true, change: "unknown" }),
        TAP,
      ),
    ).resolves.toEqual({ status: "unsettled", held: { id: "u1", same: true }, change: "unknown" });
    await expect(
      askRequest(
        answering({ status: "unsettled", unsettled_id: "u2", same: false, change: "done" }),
        TAP,
      ),
    ).resolves.toEqual({ status: "unsettled", held: { id: "u2", same: false }, change: "done" });
    await expect(
      askRequest(answering({ status: "unsettled", unsettled_id: "u3", change: null }), TAP),
    ).resolves.toEqual({ status: "unsettled", held: { id: "u3", same: true }, change: null });
    await expect(
      askRequest(answering({ status: "unsettled", same: true, change: "done" }), TAP),
    ).resolves.toEqual({ status: "unknown" });
  });

  it("tells how long ago the tap was made by the wall clock, never less than nothing", async () => {
    vi.useFakeTimers();
    try {
      const asked: unknown[] = [];
      const callWS = (message: unknown): Promise<unknown> => {
        asked.push(message);
        return Promise.resolve({ status: "preparing" });
      };
      const tap = newTap();
      vi.setSystemTime(tap.at + 90_500);
      await askRequest(callWS, tap);
      vi.setSystemTime(tap.at - 5_000);
      await askRequest(callWS, tap);
      expect(asked).toEqual([
        { type: "aula_connect/request", request: tap.key, age: 90.5 },
        { type: "aula_connect/request", request: tap.key, age: 0 },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is too old to tell where Aula Connect has forgotten it", async () => {
    await expect(askRequest(() => Promise.resolve({ status: "forgotten" }), TAP)).resolves.toEqual({
      status: "forgotten",
    });
  });

  it("is never seen where nothing is kept of it, and fails as the connection does", async () => {
    await expect(askRequest(() => Promise.resolve({ status: "unknown" }), TAP)).resolves.toEqual({
      status: "unknown",
    });
    await expect(askRequest(() => Promise.resolve(null), TAP)).resolves.toEqual({
      status: "unknown",
    });
    const lost = wsError("3", "Connection lost");
    await expect(askRequest(() => Promise.reject(lost), TAP)).rejects.toBe(lost);
  });
});

describe("the user's listed changes", () => {
  const change = {
    id: "u1",
    command: "vacation/add",
    entry_id: "entry-a",
    status: "unknown",
    sent: "2026-11-02T08:00:00+01:00",
    about: { from: "2026-11-09", to: "2026-11-13" },
    same: "abc",
    children: [1001, "x", 1002],
    found: { "1001": "done" },
    title: null,
    comment: "Til bedsteforældre",
    text: null,
    untold: ["text", 3],
  };

  it("are taken with the fields the cards read, the oldest first", () => {
    expect(listedOf({ changes: [change] })).toEqual([
      {
        id: "u1",
        command: "vacation/add",
        entry_id: "entry-a",
        status: "unknown",
        sent: "2026-11-02T08:00:00+01:00",
        about: {
          from: "2026-11-09",
          to: "2026-11-13",
          event_id: null,
          occurrence: null,
          thread_id: null,
          post_id: null,
          album_id: null,
          media_id: null,
          request_id: null,
          kind: null,
          repeat: null,
        },
        same: "abc",
        children: [1001, 1002],
        found: { "1001": "done" },
        title: null,
        comment: "Til bedsteforældre",
        text: null,
        untold: ["text"],
      },
    ]);
  });

  it("tell what they are about, and leave out one that cannot be shown", () => {
    const [thread, bare] = listedOf({
      changes: [
        {
          ...change,
          command: "thread/read",
          status: "done",
          about: {
            from: null,
            to: null,
            thread_id: 42,
            kind: "messages",
            occurrence: "2026-11-03",
          },
          title: "Tur i skoven",
        },
        { id: "u2", command: "post/seen", status: "sending", sent: "2026-11-02T09:00:00Z" },
        { ...change, id: 7 },
        { ...change, status: "settled" },
        { ...change, command: null },
        { ...change, sent: null },
      ],
    });
    expect(thread?.about).toMatchObject({
      thread_id: 42,
      kind: "messages",
      occurrence: "2026-11-03",
    });
    expect([thread?.status, thread?.title]).toEqual(["done", "Tur i skoven"]);
    expect(bare).toEqual({
      id: "u2",
      command: "post/seen",
      entry_id: "",
      status: "sending",
      sent: "2026-11-02T09:00:00Z",
      about: { from: null, to: null },
      same: "u2",
      children: [],
      found: {},
      title: null,
      comment: null,
      text: null,
      untold: [],
    });
    expect(listedOf(null)).toEqual([]);
  });

  it("tell how a change of a child's plans repeats, and nothing of a repeat they do not know", () => {
    const [weekly, odd] = listedOf({
      changes: [
        {
          ...change,
          command: "plan/save",
          about: { from: "2026-11-02", to: null, repeat: "weekly" },
        },
        {
          ...change,
          command: "plan/save",
          about: { from: "2026-11-02", to: null, repeat: "daily" },
        },
      ],
    });
    expect(weekly?.about.repeat).toBe("weekly");
    expect(odd?.about.repeat).toBeNull();
  });
});
