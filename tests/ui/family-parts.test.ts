import { afterEach, describe, expect, it, vi } from "vitest";

import { LOAD_RETRY_MS, Loads } from "../../src/ui/loads.ts";
import { navigate, viewPath } from "../../src/ui/navigate.ts";
import { settle, wsError } from "../fake-hass.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("going to another view", () => {
  it("goes to a view of the dashboard shown, or to an address as it is", () => {
    expect(viewPath("vigtigt", "/aula/aula")).toBe("/aula/vigtigt");
    expect(viewPath("vigtigt", "/")).toBe("/lovelace/vigtigt");
    expect(viewPath("/other/view", "/aula/aula")).toBe("/other/view");
  });

  it("tells Home Assistant the address changed", () => {
    history.replaceState(null, "", "/aula/aula");
    const heard = vi.fn();
    window.addEventListener("location-changed", heard);
    navigate("uge");
    window.removeEventListener("location-changed", heard);
    expect(location.pathname).toBe("/aula/uge");
    expect(heard).toHaveBeenCalledOnce();
    expect((heard.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ replace: false });
  });
});

describe("the answers a card asks for", () => {
  it("asks once per version, keeping what came while it asks again", async () => {
    const changed = vi.fn();
    const loads = new Loads<number>(changed);
    const fetch = vi.fn(() => Promise.resolve(1));
    expect(loads.get("a", "1", fetch)).toMatchObject({ data: undefined, loading: true });
    await settle();
    expect(loads.get("a", "1", fetch)).toMatchObject({
      data: 1,
      error: undefined,
      loading: false,
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenCalledOnce();
    expect(loads.get("a", "2", () => Promise.resolve(2))).toMatchObject({ data: 1, loading: true });
    await settle();
    expect(loads.get("a", "2", fetch).data).toBe(2);
  });

  it("keeps why a request failed, and asks again when refreshed", async () => {
    const changed = vi.fn();
    const loads = new Loads<number>(changed);
    const error = new Error("down");
    loads.get("a", "1", () => Promise.reject(error));
    await settle();
    expect(loads.get("a", "1", () => Promise.resolve(3))).toMatchObject({ error, loading: false });
    loads.refresh();
    expect(changed).toHaveBeenCalledTimes(2);
    expect(loads.get("a", "1", () => Promise.resolve(3))).toMatchObject({ loading: true });
    await settle();
    expect(loads.get("a", "1", () => Promise.resolve(4)).data).toBe(3);
  });

  it("asks again for a request that failed a while after, or when told, keeping why meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const changed = vi.fn();
    const loads = new Loads<number>(changed);
    const error = wsError("home_assistant_error", "Aula is down");
    loads.retryFailed();
    expect(changed).not.toHaveBeenCalled();
    loads.get("a", "1", () => Promise.reject(error));
    await settle();
    const again = vi.fn(() => Promise.reject(error));
    loads.get("a", "1", again);
    vi.advanceTimersByTime(LOAD_RETRY_MS - 1);
    loads.get("a", "1", again);
    expect(again).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(loads.get("a", "1", again)).toMatchObject({ error, loading: true });
    await settle();
    expect(again).toHaveBeenCalledOnce();
    loads.retryFailed();
    expect(loads.get("a", "1", () => Promise.resolve(5))).toMatchObject({ error, loading: true });
    await settle();
    expect(loads.get("a", "1", () => Promise.resolve(6))).toMatchObject({
      data: 5,
      error: undefined,
    });
    vi.useRealTimers();
  });

  it("asks again a while after where the connection was lost", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const loads = new Loads<number>(vi.fn());
    loads.get("a", "1", () =>
      Promise.reject(Object.assign(new Error("lost"), { error: { code: 3 } })),
    );
    await settle();
    vi.advanceTimersByTime(LOAD_RETRY_MS);
    expect(loads.get("a", "1", () => Promise.resolve(1))).toMatchObject({ loading: true });
    vi.useRealTimers();
  });

  it.each(["unknown_command", "not_allowed", "not_found", "invalid_format"])(
    "gives up a request refused with %s until told to ask again",
    async (code) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const loads = new Loads<number>(vi.fn());
      const error = wsError(code, "No");
      loads.get("a", "1", () => Promise.reject(error));
      await settle();
      vi.advanceTimersByTime(LOAD_RETRY_MS * 100);
      const again = vi.fn(() => Promise.resolve(1));
      expect(loads.get("a", "1", again)).toMatchObject({ error, loading: false });
      expect(again).not.toHaveBeenCalled();
      loads.retryFailed();
      expect(loads.get("a", "1", again)).toMatchObject({ error, loading: true });
      expect(again).toHaveBeenCalledOnce();
      vi.useRealTimers();
    },
  );

  it("ignores an answer to a request asked again since", async () => {
    const changed = vi.fn();
    const loads = new Loads<number>(changed);
    let first: (value: number) => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    loads.get("a", "1", () => new Promise((resolve) => (first = resolve)));
    loads.get("b", "1", () => new Promise((_resolve, reject) => (fail = reject)));
    loads.get("a", "2", () => Promise.resolve(2));
    loads.get("b", "2", () => Promise.resolve(2));
    await settle();
    first(1);
    fail(new Error("late"));
    await settle();
    expect(loads.get("a", "2", () => Promise.resolve(9))).toMatchObject({
      data: 2,
      error: undefined,
    });
    expect(loads.get("b", "2", () => Promise.resolve(9))).toMatchObject({
      data: 2,
      error: undefined,
    });
    expect(changed).toHaveBeenCalledTimes(2);
  });
});
