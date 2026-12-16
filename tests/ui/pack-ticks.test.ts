import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child, PackItem, WeekData } from "../../src/core/types.ts";
import { type FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, packItem } from "../fixtures/week.ts";
import { settled } from "./family-helpers.ts";

const IDA = 1001;
const THURSDAY = "2026-10-29";
const THINGS = [packItem("Idrætstaske", { subject: "IDR" }), packItem("Madpakke")];

/** Ida's fortnight with her things on Thursday, those `packed` ticked packed. */
function week(packed: readonly string[] = []) {
  return (child: Child): WeekData => {
    const data = scenarioNamed("thu-1000").data(child);
    if (child.child_id !== IDA) return data;
    return {
      ...data,
      pack: {
        [THURSDAY]: THINGS.map((thing): PackItem => ({
          ...thing,
          packed: packed.includes(thing.name),
        })),
      },
    };
  };
}

function sent(hass: FakeHass): Record<string, unknown>[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => message.type === "aula_connect/pack/tick");
}

async function resend(card: Card, hass: FakeHass, data: (child: Child) => WeekData): Promise<void> {
  for (const each of hass.connection.active)
    if (each.message.type === "aula_connect/week/subscribe")
      for (const child of CHILDREN)
        if (child.child_id === each.message.child_id) each.callback(data(child));
  await settled(card);
}

function pressed(card: Card): string[] {
  return all(card, ".nx-chip-tick").map((tick) => tick.getAttribute("aria-pressed") ?? "");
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

describe("things to bring ticked packed", () => {
  it.each([
    ["the week", "aula-connect-week-card"],
    ["the overview", "aula-connect-overview-card"],
  ])("are ticked on %s alike, each on the day it is brought", async (_, tag) => {
    const { card, hass } = await mount(tag, "thu-1000", {
      today: todayOf,
      week: week(),
      config: { children: [IDA] },
      commands: { "aula_connect/pack/tick": () => ({}) },
    });
    expect(pressed(card)).toEqual(["false", "false"]);
    (all(card, ".nx-chip-tick")[0] as HTMLElement).click();
    await settled(card);
    expect(sent(hass)).toEqual([
      {
        type: "aula_connect/pack/tick",
        entry_id: "entry-a",
        child_id: IDA,
        date: THURSDAY,
        thing: "Idrætstaske",
        done: true,
      },
    ]);
    await resend(card, hass, week(["Idrætstaske"]));
    expect(pressed(card)).toEqual(["true", "false"]);
  });
});
