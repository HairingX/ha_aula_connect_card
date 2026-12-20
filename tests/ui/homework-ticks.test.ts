import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, toggleChild } from "../../src/core/selection.ts";
import type { Child, Task, WeekData } from "../../src/core/types.ts";
import { type FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { settled } from "./family-helpers.ts";

const IDA = 1001;

/** Ida's fortnight, with the tasks `done` ticked done. */
function week(done: readonly string[] = []) {
  return (child: Child): WeekData => {
    const data = scenarioNamed("thu-1000").data(child);
    if (child.child_id !== IDA) return data;
    return {
      ...data,
      tasks: (data.tasks ?? []).map((task): Task => ({
        ...task,
        done: done.includes(String(task.id)),
      })),
    };
  };
}

function sent(hass: FakeHass): Record<string, unknown>[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => message.type === "aula_connect/task/tick");
}

async function resend(card: Card, hass: FakeHass, data: (child: Child) => WeekData): Promise<void> {
  for (const each of hass.connection.active)
    if (each.message.type === "aula_connect/week/subscribe")
      for (const child of CHILDREN)
        if (child.child_id === each.message.child_id) each.callback(data(child));
  await settled(card);
}

const PAGES = [
  ["the week", "aula-connect-week-card", "", ""],
  ["the Important page", "aula-connect-important-card", "", ""],
  [
    "the overview's important window",
    "aula-connect-overview-card",
    "?aula=important-1001",
    "dialog ",
  ],
] as const;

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

describe("homework ticked done", () => {
  it.each(PAGES)(
    "is ticked on %s as on the overview, and shown done once ticked",
    async (_, tag, address, scope) => {
      history.replaceState(null, "", `/aula/aula${address}`);
      const { card, hass } = await mount(tag, "thu-1000", {
        today: todayOf,
        week: week(),
        config: { children: [IDA] },
        commands: { "aula_connect/task/tick": () => ({}) },
      });
      const ticks = all(card, `${scope}.nx-task-tick`);
      expect(ticks.length).toBeGreaterThan(0);
      expect(all(card, `${scope}.nx-done-line`)).toHaveLength(0);
      const first = ticks[0] as HTMLElement;
      expect(first.getAttribute("aria-label")).toMatch(/^Lavet: /);
      first.click();
      await settled(card);
      const [message] = sent(hass);
      expect(message).toMatchObject({ entry_id: "entry-a", child_id: IDA, done: true });
      await resend(card, hass, week([String(message?.task_id)]));
      expect(all(card, `${scope}.nx-task-tick`)).toHaveLength(ticks.length - 1);
      expect(all(card, `${scope}.nx-done-line`)).toHaveLength(1);
    },
  );

  it("keeps the important window's notes while their child is hidden from the overview", async () => {
    history.replaceState(null, "", "/aula/aula?aula=important-1001");
    const { card } = await mount("aula-connect-overview-card", "thu-1000", {
      today: todayOf,
      week: week(),
    });
    const before = all(card, "dialog .nx-task-tick").length;
    expect(before).toBeGreaterThan(0);
    toggleChild(
      IDA,
      CHILDREN.map((child) => child.child_id),
    );
    await settled(card);
    expect(all(card, ".nx-child")).toHaveLength(1);
    expect(all(card, "dialog .nx-task-tick")).toHaveLength(before);
  });
});
