import { afterEach, describe, expect, it, vi } from "vitest";
import { nothing } from "lit/html.js";

import "../../src/index.ts";
import type { Child, UnsettledChange } from "../../src/core/types.ts";
import type { FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { mount, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { settled, tap, texts } from "./family-helpers.ts";
import { checks } from "./outcome-helpers.ts";
import { usePresenceTests } from "./presence-helpers.ts";
import { listedChange } from "../fixtures/unsettled.ts";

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

function listed(
  id: string,
  change: string,
  args: Record<string, unknown>,
  sent = "2026-10-29T08:00:00+00:00",
): UnsettledChange {
  return listedChange({
    id,
    change,
    arguments: { entry_id: IDA.entry_id, ...args },
    sent,
    status: "unknown",
  });
}

/** Yesterday's sick report, still listed, as just before Aula Connect drops it at its midnight. */
const SICK_YESTERDAY = listed(
  "u-1",
  "sick/report",
  { child_id: IDA.child_id },
  "2026-10-28T09:00:00+00:00",
);
/** Today's sick report. */
const SICK_TODAY = listed("u-2", "sick/report", { child_id: IDA.child_id });
/** A save of yesterday's times not seen to go through, which Aula Connect keeps for a week. */
const SAVE_YESTERDAY = listed("u-3", "plan/save", {
  child_id: IDA.child_id,
  date: "2026-10-28",
  exit_type: "send_home",
  exit: "14:00:00",
  repeat: "never",
});
/** A vacation of Oskar's registered, not seen to go through. */
const VACATION = listed("u-4", "vacation/add", {
  child_ids: [OSKAR.child_id],
  start: "2026-12-21",
  end: "2026-12-23",
  comment: "",
});

function listing(changes: readonly UnsettledChange[]) {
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

function pushListed(hass: FakeHass, changes: readonly UnsettledChange[]): Promise<void> {
  for (const sub of hass.connection.subscriptions)
    if (sub.message.type === UNSETTLED) sub.callback({ changes });
  return Promise.resolve();
}

function mounted(tag: string, changes: readonly UnsettledChange[], more = {}) {
  return mount(tag, "thu-1000", {
    children: EVERY,
    today: todayOf,
    commands: { "aula_connect/check": checks(["unknown", "unknown", "unknown"]) },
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
        "aula_connect/vacation_requests": () => ({ requests: [] }),
        "aula_connect/vacations": () => ({ vacations: [] }),
        "aula_connect/check": checks(["unknown", "unknown", "unknown"]),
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

  it("renders a change listed through two logins a bounded number of times, as one row", async () => {
    const M = "entry-m";
    const counter = counting(OVERVIEW);
    const days = { start: "2026-12-21", end: "2026-12-23" };
    const { card } = await mounted(OVERVIEW, [], {
      children: [...EVERY, { ...EVERY[1], entry_id: M, guardian: "Peter Testesen" }],
      setup: (hass: FakeHass) => {
        hass.connection.feeds = {
          ...hass.connection.feeds,
          [UNSETTLED]: (message: Record<string, unknown>) => ({
            changes: [
              message.entry_id === M
                ? listed("u-5", "vacation/add", {
                    entry_id: M,
                    child_ids: [OSKAR.child_id],
                    ...days,
                    comment: null,
                  })
                : listed("u-5", "vacation/add", {
                    child_ids: [IDA.child_id, OSKAR.child_id],
                    ...days,
                    comment: "Jul",
                  }),
            ],
          }),
        };
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(counter.count()).toBeLessThan(BOUND);
    expect(texts(card, ".aula-pending .family-title")).toHaveLength(1);
    expect(await rendersFor(counter, card, () => tap(card, ".aula-pending-check"))).toBeLessThan(
      BOUND,
    );
  });
});
