import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child, Task, WeekData } from "../../src/core/types.ts";
import { type FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { packItem } from "../fixtures/week.ts";
import { root, settled } from "./family-helpers.ts";

const IDA = 1001;
const THURSDAY = "2026-10-29";
const WAIT = "Kan ændres, når forbindelsen er tilbage.";

/** Ida's fortnight with her things on Thursday, and her first task ticked done. */
function week(child: Child): WeekData {
  const data = scenarioNamed("thu-1000").data(child);
  if (child.child_id !== IDA) return data;
  return {
    ...data,
    tasks: (data.tasks ?? []).map((task, index): Task => ({ ...task, done: index === 0 })),
    pack: {
      [THURSDAY]: [packItem("Idrætstaske", { subject: "IDR" }), packItem("Madpakke")],
    },
  };
}

function ticks(hass: FakeHass): unknown[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => String(message.type).endsWith("/tick"));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(() => {
  unmountAll();
  forget();
  history.replaceState(null, "", "/");
  vi.useRealTimers();
});

describe("a tick while the connection is down", () => {
  it.each([
    ["the overview", "aula-connect-overview-card", ""],
    ["the overview's important window", "aula-connect-overview-card", "?aula=important-1001"],
    ["the week", "aula-connect-week-card", ""],
    ["the Important page", "aula-connect-important-card", ""],
  ])("waits on %s as every change does, by a note of its own list", async (_, tag, address) => {
    history.replaceState(null, "", `/aula/aula${address}`);
    const { card, hass } = await mount(tag, "thu-1000", {
      today: todayOf,
      week,
      config: { children: [IDA] },
      commands: { "aula_connect/pack/tick": () => ({}), "aula_connect/task/tick": () => ({}) },
    });
    hass.connection.emit("disconnected");
    await settled(card);
    const buttons = all(card, "[data-tick]");
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button.getAttribute("aria-disabled")).toBe("true");
      const id = button.getAttribute("aria-describedby") ?? "";
      expect(root(card).querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
      expect(root(card).getElementById(id)?.textContent.trim()).toBe(WAIT);
      (button as HTMLElement).click();
    }
    await settled(card);
    expect(ticks(hass)).toEqual([]);
    expect(all(card, ".nx-tick-error")).toHaveLength(0);
    hass.connection.emit("ready");
    await settled(card);
    expect(all(card, "[data-tick][aria-disabled]")).toHaveLength(0);
    expect(root(card).textContent).not.toContain(WAIT);
  });
});
