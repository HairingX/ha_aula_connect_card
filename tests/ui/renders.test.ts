import { afterEach, describe, expect, it, vi } from "vitest";
import { nothing } from "lit/html.js";

import "../../src/index.ts";
import type { Child, ListedChange } from "../../src/core/types.ts";
import type { FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { mount, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { settled, tap, texts } from "./family-helpers.ts";
import { checks } from "./outcome-helpers.ts";
import { usePresenceTests } from "./presence-helpers.ts";
import { listed } from "../fixtures/listed.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const PRESENCE = "aula-connect-presence-card";
const UNSETTLED = "aula_connect/unsettled/subscribe";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const EVERY: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
  allowed: [...EVERY_CHANGE, "read_messages", "event_answers", "clear_notifications"],
}));
// Far more than any input needs, and far fewer than a card that renders without end reaches.
const BOUND = 30;
const CUT = 300;

function change(
  id: string,
  command: string,
  days: string,
  children: readonly number[],
  sent = "2026-10-29T08:00:00+00:00",
): ListedChange {
  return listed({
    id,
    command,
    children: [...children],
    about: { from: days, to: days },
    sent,
  });
}

/** Yesterday's sick report, still listed, as just before Aula Connect drops it at its midnight. */
const SICK_YESTERDAY = change(
  "u-1",
  "sick/report",
  "2026-10-28",
  [IDA.child_id],
  "2026-10-28T09:00:00+00:00",
);
/** Today's sick report. */
const SICK_TODAY = change("u-2", "sick/report", "2026-10-29", [IDA.child_id]);
/** A save of yesterday's times not seen to go through, which Aula Connect keeps for a week. */
const SAVE_YESTERDAY = change("u-3", "plan/save", "2026-10-28", [IDA.child_id]);
/** A vacation of Oskar's registered, not seen to go through. */
const VACATION = listed({
  id: "u-4",
  command: "vacation/create",
  children: [OSKAR.child_id],
  about: { from: "2026-12-21", to: "2026-12-23" },
});

function listing(changes: readonly ListedChange[]) {
  return (hass: FakeHass): void => {
    hass.connection.feeds = { ...hass.connection.feeds, [UNSETTLED]: () => ({ changes }) };
  };
}

const restore: (() => void)[] = [];

afterEach(() => {
  for (const undo of restore.splice(0)) undo();
});

/** Counts the renders of every card of `tag`, cut off where they would not end. */
function counting(tag: string): { readonly count: () => number } {
  const proto = customElements.get(tag)?.prototype as { render: () => unknown };
  const original = proto.render;
  let renders = 0;
  proto.render = function (this: unknown) {
    renders += 1;
    // Ends the loop of a card that renders without end, so that the test itself ends.
    if (renders > CUT) return nothing;
    return original.call(this);
  };
  restore.push(() => {
    proto.render = original;
  });
  return { count: () => renders };
}

/** Returns how many times the card rendered for `input`, once it has settled. */
async function rendersFor(
  counter: { readonly count: () => number },
  card: Card,
  input: () => Promise<unknown>,
): Promise<number> {
  const before = counter.count();
  await input();
  await vi.advanceTimersByTimeAsync(0);
  await settled(card);
  return counter.count() - before;
}

function pushListed(hass: FakeHass, changes: readonly ListedChange[]): Promise<void> {
  for (const sub of hass.connection.subscriptions)
    if (sub.message.type === UNSETTLED) sub.callback({ changes });
  return Promise.resolve();
}

function mounted(tag: string, changes: readonly ListedChange[], more = {}) {
  return mount(tag, "thu-1000", {
    children: EVERY,
    today: todayOf,
    commands: { "aula_connect/unsettled/check": checks(["unknown", "unknown", "unknown"]) },
    setup: listing(changes),
    ...more,
  });
}

describe("a card holding what Aula Connect lists as not settled", () => {
  it("renders the overview a bounded number of times for a listed sick report of a day gone by", async () => {
    const counter = counting(OVERVIEW);
    await mounted(OVERVIEW, [SICK_YESTERDAY]);
    await vi.advanceTimersByTimeAsync(0);
    expect(counter.count()).toBeLessThan(BOUND);
  });

  it("renders the overview a bounded number of times as midnight passes before Aula Connect drops one", async () => {
    const counter = counting(OVERVIEW);
    const { card } = await mounted(OVERVIEW, [SICK_TODAY]);
    // Home Assistant's clock reaches midnight a moment before Aula Connect's list drops it.
    const renders = await rendersFor(counter, card, async () => {
      vi.setSystemTime(new Date("2026-10-29T23:00:05Z"));
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(renders).toBeLessThan(BOUND);
  });

  it("renders Komme/gå a bounded number of times for a listed save of a day gone by", async () => {
    const counter = counting(PRESENCE);
    await mounted(PRESENCE, [SAVE_YESTERDAY]);
    await vi.advanceTimersByTimeAsync(0);
    expect(counter.count()).toBeLessThan(BOUND);
  });

  it("renders the overview a bounded number of times for a listed save of a day gone by", async () => {
    const counter = counting(OVERVIEW);
    await mounted(OVERVIEW, [SAVE_YESTERDAY]);
    await vi.advanceTimersByTimeAsync(0);
    expect(counter.count()).toBeLessThan(BOUND);
  });

  it("settles in a bounded number of renders after every input on the overview", async () => {
    const counter = counting(OVERVIEW);
    const { card, hass } = await mounted(OVERVIEW, [SICK_TODAY, SAVE_YESTERDAY, VACATION]);
    const inputs: (() => Promise<unknown>)[] = [
      () => pushListed(hass, [SICK_TODAY, SAVE_YESTERDAY, VACATION]),
      () => pushListed(hass, [SICK_YESTERDAY, SICK_TODAY]),
      () => tap(card, ".aula-pending-check"),
      () => vi.advanceTimersByTimeAsync(60_000),
      () => pushListed(hass, []),
    ];
    for (const input of inputs) expect(await rendersFor(counter, card, input)).toBeLessThan(BOUND);
  });

  it("settles in a bounded number of renders after every input on Komme/gå, a held window open", async () => {
    const counter = counting(PRESENCE);
    const { card, hass } = await mounted(PRESENCE, [VACATION, SAVE_YESTERDAY], {
      tab: "absence",
      config: { sick: false },
      commands: {
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/list": () => ({ vacations: [] }),
        "aula_connect/unsettled/check": checks(["unknown", "unknown", "unknown"]),
      },
    });
    const inputs: (() => Promise<unknown>)[] = [
      () => tap(card, '[data-detail="vacation-add"]'),
      () => pushListed(hass, [VACATION, SAVE_YESTERDAY]),
      () => pushListed(hass, [SICK_YESTERDAY, VACATION]),
      () => vi.advanceTimersByTimeAsync(60_000),
      () => pushListed(hass, []),
    ];
    for (const input of inputs) expect(await rendersFor(counter, card, input)).toBeLessThan(BOUND);
  });

  it("renders a listed change a bounded number of times, as one row, and as it is read back", async () => {
    const counter = counting(OVERVIEW);
    const { card } = await mounted(OVERVIEW, [VACATION]);
    await vi.advanceTimersByTimeAsync(0);
    expect(counter.count()).toBeLessThan(BOUND);
    expect(texts(card, ".aula-pending .family-title")).toHaveLength(1);
    expect(await rendersFor(counter, card, () => tap(card, ".aula-pending-check"))).toBeLessThan(
      BOUND,
    );
  });
});
