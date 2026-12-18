/**
 * Driving Coming and going in tests: its card mounted on made-up plans, and the sheet's fields.
 *
 * @packageDocumentation
 */

import { afterEach, beforeEach, vi } from "vitest";

import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Change, Child } from "../../src/core/types.ts";
import { present, type FakeHass } from "../fake-hass.ts";
import { OPENING_HOURS, todayOf } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { GO_HOME_WITH, plansOf } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { root, settled, tap, texts } from "./family-helpers.ts";

const PRESENCE = "aula-connect-presence-card";
export const TODAY = "2026-10-29";
export const FRIDAY = "2026-10-30";

export type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

export function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/plan/subscribe": plansOf,
    "aula_connect/opening_hours/get": () => OPENING_HOURS,
    "aula_connect/go_home_with/list": () => GO_HOME_WITH,
    "aula_connect/plan/save": () => ({ after_error: false }),
    "aula_connect/plan/overlap/get": () => ({ overlap: null }),
    "aula_connect/plan/repeat/delete": () => ({ after_error: false }),
    "aula_connect/pickup/create": () => ({ after_error: false }),
    ...overrides,
  };
}

/** Mounts Coming and going, or another card given by `tag`, on the made-up plans at Thursday 10:00. */
export function presence(options: MountOptions & { tag?: string } = {}): ReturnType<typeof mount> {
  const { tag = PRESENCE, ...rest } = options;
  return mount(tag, "thu-1000", {
    today: todayOf,
    ...rest,
    commands: rest.commands ?? commands(),
  });
}

export function sent(hass: FakeHass, kind: string): Record<string, unknown>[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

export function allowing(allowed: readonly Change[], children = CHILDREN): Child[] {
  return children.map((child) => ({ ...child, allowed }));
}

export function row(childId: number, day: string): string {
  return `[data-row="${String(childId)}|${day}"]`;
}

export function lines(card: Card, selector = ".kg-tider > .kg-rows .kg-row-line"): string[] {
  return texts(card, selector);
}

/** Types into a field of the sheet as a person does, and leaves it. */
export async function write(card: Card, selector: string, value: string): Promise<void> {
  const input = present(root(card).querySelector<HTMLInputElement>(`dialog ${selector}`));
  input.value = value;
  input.dispatchEvent(new Event("input"));
  input.dispatchEvent(new Event("change"));
  input.dispatchEvent(new FocusEvent("blur"));
  await settled(card);
}

/** Chooses the option of the sheet whose text says `label`: a way home, or a radio button. */
export async function choose(card: Card, label: string): Promise<void> {
  const select = root(card).querySelector<HTMLSelectElement>("dialog #kg-type");
  const option = [...(select?.options ?? [])].find((item) => item.text.includes(label));
  if (select && option) {
    select.value = option.value;
    select.dispatchEvent(new Event("change"));
  } else {
    const radio = present(
      all(card, "dialog .kg-radio").find((item) => item.textContent.includes(label)),
    );
    const input = present(radio.querySelector("input"));
    input.checked = true;
    input.dispatchEvent(new Event("change"));
  }
  await settled(card);
}

/** Writes `name` as the one who collects, and takes it as a person does, with Enter. */
export async function pickName(card: Card, name: string): Promise<void> {
  const who = present(root(card).querySelector<HTMLInputElement>("#kg-who"));
  who.dispatchEvent(new Event("focus"));
  who.value = name;
  who.dispatchEvent(new Event("input"));
  await settled(card);
  who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settled(card);
}

export async function save(card: Card): Promise<void> {
  await tap(card, "dialog .kg-save");
  await settled(card);
  await settled(card);
}

export function snack(card: Card): string {
  return texts(card, ".kg-snack-text").join(" ");
}

/** Runs each test of Coming and going on fake timers, from a page loaded anew. */
export function usePresenceTests(): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    window.localStorage.clear();
    reloadSelection();
  });

  afterEach(async () => {
    unmountAll();
    forget();
    window.localStorage.clear();
    reloadSelection();
    history.replaceState(null, "", location.pathname);
    vi.useRealTimers();
    vi.restoreAllMocks();
    await new Promise((resolve) => setImmediate(resolve));
  });
}
