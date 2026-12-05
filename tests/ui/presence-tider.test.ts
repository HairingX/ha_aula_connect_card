import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { recordsFor, type PlanRecord } from "../../src/ui/records.ts";
import { present, type FakeHass } from "../fake-hass.ts";
import { all } from "../fixtures/mount.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, settled, tap, texts } from "./family-helpers.ts";
import {
  commands,
  FRIDAY,
  presence,
  row,
  snack,
  TODAY,
  usePresenceTests,
} from "./presence-helpers.ts";

usePresenceTests();

const IDA = present(CHILDREN[0]);

function record(child: Child, day: string, changes: Partial<PlanRecord> = {}): PlanRecord {
  return {
    child,
    entry: child,
    day,
    values: { ...valuesOf(null), type: "send_home", exit: "15:00" },
    scope: undefined,
    status: "notSent",
    sent: undefined,
    pickup: undefined,
    pickupFor: undefined,
    progress: undefined,
    hidden: false,
    checked: undefined,
    ...changes,
  };
}

function remember(hass: FakeHass, ...records: PlanRecord[]): void {
  for (const each of records) recordsFor(hass.connection).set(each);
}

function plain(text: string | null | undefined): string {
  return (text ?? "").replace(/\u2060/g, "").replace(/\u00a0/g, " ");
}

describe("Tider's days not saved", () => {
  it("are marked on the other day of the switch, as not saved or not confirmed", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, FRIDAY));
    await settled(card);
    expect(all(card, ".kg-segment .kg-row-mark")).toHaveLength(1);
    expect(plain(all(card, ".kg-segment")[1]?.getAttribute("aria-label"))).toBe(
      "I morgen – 1 ikke gemt",
    );
    recordsFor(hass.connection).update(IDA, FRIDAY, { status: "unknown" });
    await settled(card);
    expect(plain(all(card, ".kg-segment")[1]?.getAttribute("aria-label"))).toBe(
      "I morgen – 1 ikke bekræftet",
    );
  });

  it("show their week among the days coming, offering the weeks between, and are shown on a tap", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, "2026-11-19"), record(IDA, "2026-11-20", { status: "unknown" }));
    await settled(card);
    expect(texts(card, ".kg-more-sum")).toEqual(["Fra fredag 30. oktober · 2 dage ikke bekræftet"]);
    expect(texts(card, ".kg-more-weeks")).toEqual(["Vis uge 45 og 46", "Vis uge 48"]);
    const coming = find(card, ".kg-coming", undefined, HTMLDetailsElement);
    coming.open = false;
    coming.dispatchEvent(new Event("toggle"));
    await settled(card);
    expect(snack(card)).toBe(
      "Ikke gemt for Ida torsdag 19. nov. Ikke bekræftet for Ida fredag 20. nov.",
    );
    recordsFor(hass.connection).delete(IDA, "2026-11-20");
    await settled(card);
    await tap(card, ".kg-snack-show");
    expect(find(card, ".kg-coming", undefined, HTMLDetailsElement).open).toBe(true);
    expect(find(card, ".kg-segment[aria-pressed='true']").textContent).toContain("I dag");
    await tap(card, ".kg-more-weeks");
    expect(texts(card, ".kg-week-head")).toHaveLength(4);
  });

  it("say there is no week further than a year ahead", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, "2027-10-28"));
    await settled(card);
    expect(texts(card, ".kg-coming .window-note").at(-1)).toBe(
      "Tider kan planlægges op til et år frem, så der er ingen uge 44 at vise.",
    );
  });
});

describe("Tider without a connection", () => {
  it("opens nothing, and says what was not saved without a hint", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, TODAY));
    hass.connection.emit("disconnected");
    await settled(card);
    expect(plain(find(card, row(1001, TODAY)).getAttribute("aria-label"))).toBe(
      "Ida: I Aula nu: Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17. dec. Ikke gemt: Sendes hjem 15.00 – kan rettes, når forbindelsen er tilbage",
    );
    await tap(card, row(1001, TODAY));
    await tap(card, ".kg-edit-all");
    expect(all(card, "dialog")).toHaveLength(0);
  });

  it("says the connection went before any times came", async () => {
    const { card, hass } = await presence({
      commands: commands({ "aula_connect/plans/subscribe": () => undefined }),
    });
    hass.connection.emit("disconnected");
    await settled(card);
    expect(texts(card, ".kg-banner")).toEqual([
      "Forbindelsen til Home Assistant blev afbrudt, før tiderne kom.",
    ]);
  });
});

describe("Komme/gå left alone", () => {
  it("goes back to the day that matters and the weeks first shown after ten minutes", async () => {
    const { card } = await presence();
    await tap(card, ".kg-segment:not([aria-pressed='true'])");
    await tap(card, ".kg-more-weeks");
    await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
    await settled(card);
    expect(find(card, ".kg-segment[aria-pressed='true']").textContent).toContain("I dag");
  });

  it("shows Tider where the tab shown is turned off", async () => {
    const { card } = await presence();
    await tap(card, "#kg-tab-absence");
    card.setConfig({ type: "custom:aula-connect-presence-card", sick: false, vacation: false });
    await settled(card);
    expect(all(card, ".kg-tider")).toHaveLength(1);
  });

  it("gives up a focus on a day it does not show", async () => {
    const { card, hass } = await presence();
    recordsFor(hass.connection).focus = { childId: 9999, day: TODAY };
    card.setConfig({ type: "custom:aula-connect-presence-card" });
    await settled(card);
    expect(recordsFor(hass.connection).focus).toEqual({ childId: 9999, day: TODAY });
  });

  it("says a sick report is turned off where only vacations are offered", async () => {
    history.replaceState(null, "", "/aula/fravaer?aula=sygemeld");
    const { card } = await presence({ config: { sick: false } });
    expect(texts(card, "dialog .window-note")).toContain("Det er slået fra på dette dashboard.");
  });
});
