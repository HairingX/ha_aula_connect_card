import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { recordsFor, type DeleteRecord, type PlanRecord } from "../../src/ui/records.ts";
import { present, type FakeHass } from "../fake-hass.ts";
import { all } from "../fixtures/mount.ts";
import { plansOf, THURSDAYS } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { toggleChild } from "../../src/core/selection.ts";
import { find, root, settled, tap, texts } from "./family-helpers.ts";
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
const OSKAR = present(CHILDREN[1]);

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
    lost: false,
    lock: undefined,
    ...changes,
  };
}

/** Ida's Thursdays deleted from `day`, not confirmed. */
function deleting(day: string): DeleteRecord {
  return {
    child: IDA,
    planId: THURSDAYS.id,
    plan: THURSDAYS,
    day,
    status: "unknown",
    sent: {
      type: "aula_connect/plan/delete_repeat",
      entry_id: IDA.entry_id,
      child_id: IDA.child_id,
      plan_id: THURSDAYS.id,
      date: day,
    },
    lost: false,
    checked: false,
    hidden: false,
  };
}

function remember(hass: FakeHass, ...records: PlanRecord[]): void {
  for (const each of records) recordsFor(hass.connection).set(each);
}

function plain(text: string | null | undefined): string {
  return (text ?? "").replace(/\u2060/g, "").replace(/\u00a0/g, " ");
}

describe("Tider's days not saved", () => {
  it("say whose day waits while it is saved or checked", async () => {
    const { card, hass } = await presence();
    remember(
      hass,
      record(IDA, TODAY, { status: "saving" }),
      record(OSKAR, TODAY, { status: "checking", sent: { type: "aula_connect/plan/save" } }),
    );
    await settled(card);
    expect(texts(card, ".kg-tider > .kg-rows .kg-row-note")).toEqual([
      "Idas dag kan rettes, når den er gemt.",
      "Oskars dag kan rettes, når den er tjekket.",
    ]);
  });

  it("counts only the card's own children's days, and none still saving", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    remember(
      hass,
      record(OSKAR, FRIDAY),
      record(OSKAR, "2026-11-12"),
      record(IDA, FRIDAY, { status: "saving" }),
      record(IDA, "2026-11-05", { status: "saving" }),
    );
    await settled(card);
    const labels = all(card, ".kg-segment").map((button) => button.getAttribute("aria-label"));
    expect(labels).toEqual(["I dag", "I morgen"]);
    expect(texts(card, ".kg-coming .kg-more-sum")).toEqual(["Fra fredag 30. oktober"]);
    expect(texts(card, ".kg-week-head").some((head) => head.startsWith("Uge 46"))).toBe(false);
    expect(
      hass.connection.subscriptions
        .filter((item) => item.message.type === "aula_connect/plans/subscribe")
        .map((item) => item.message.start),
    ).not.toContain("2026-11-09");
  });

  it("count and draw a hidden child's days on another day than the one shown", async () => {
    toggleChild(1002, [1001, 1002]);
    const { card, hass } = await presence();
    remember(hass, record(OSKAR, "2026-11-19", { hidden: true }), record(OSKAR, FRIDAY));
    await settled(card);
    expect(texts(card, ".kg-coming .kg-more-sum")).toEqual([
      "Fra fredag 30. oktober · 2 dage ikke gemt",
    ]);
    expect(all(card, row(1002, "2026-11-19"))).toHaveLength(1);
    expect(plain(all(card, ".kg-segment")[1]?.getAttribute("aria-label"))).toBe(
      "I morgen – 1 ikke gemt",
    );
  });

  it("count a series delete not confirmed on its day, and Vis brings it into sight in its week", async () => {
    const { card, hass } = await presence();
    const records = recordsFor(hass.connection);
    records.setDeleting(IDA, THURSDAYS.id, deleting("2026-11-19"));
    await settled(card);
    expect(texts(card, ".kg-coming .kg-more-sum")).toEqual([
      "Fra fredag 30. oktober · 1 dag ikke bekræftet",
    ]);
    expect(
      hass.connection.subscriptions
        .filter((item) => item.message.type === "aula_connect/plans/subscribe")
        .map((item) => item.message.start),
    ).toContain("2026-11-16");
    await tap(card, ".kg-snack-show");
    await settled(card);
    expect(all(card, row(1001, "2026-11-19"))).toHaveLength(1);
    expect(records.focus).toBeUndefined();
    expect(root(card).activeElement?.getAttribute("data-row")).toBe("1001|2026-11-19");
  });

  it("mark a series delete not confirmed on the other day of the switch", async () => {
    const { card, hass } = await presence();
    recordsFor(hass.connection).setDeleting(IDA, THURSDAYS.id, deleting("2026-11-05"));
    await settled(card);
    await tap(card, ".kg-segment:nth-child(2)");
    expect(all(card, ".kg-segment .kg-row-mark")).toHaveLength(0);
    recordsFor(hass.connection).setDeleting(IDA, THURSDAYS.id, deleting(TODAY));
    await settled(card);
    expect(plain(all(card, ".kg-segment")[0]?.getAttribute("aria-label"))).toBe(
      "I dag – 1 ikke bekræftet",
    );
  });

  it("give the focus to the day's row once Tjek igen in the snackbar has read it back", async () => {
    const { card, hass } = await presence({
      commands: commands({ "aula_connect/check": () => ({ result: "done" }) }),
    });
    remember(
      hass,
      record(IDA, FRIDAY, { status: "unknown", sent: { type: "aula_connect/plan/save" } }),
    );
    await settled(card);
    const check = find(card, ".kg-snack-check");
    check.focus();
    check.click();
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.getAttribute("data-row")).toBe(`1001|${FRIDAY}`);
  });

  it("give the focus to the day's row after Luk, or to the tab where no row is drawn", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, FRIDAY));
    await settled(card);
    find(card, ".kg-snack-close").click();
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.getAttribute("data-row")).toBe(`1001|${FRIDAY}`);
    find(card, "#kg-tab-absence", undefined, HTMLElement).click();
    await settled(card);
    remember(hass, record(OSKAR, FRIDAY));
    await settled(card);
    find(card, ".kg-snack-close").click();
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.id).toBe("kg-tab-absence");
  });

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

describe("Vis on a day not saved", () => {
  it("draws a hidden child's row where it has a day not saved, focuses it once, and leaves the tabs free", async () => {
    toggleChild(1002, [1001, 1002]);
    const { card, hass } = await presence();
    expect(all(card, row(1002, TODAY))).toHaveLength(0);
    const edit = texts(card, ".kg-edit-all");
    remember(hass, record(OSKAR, TODAY, { hidden: true }));
    await settled(card);
    expect(all(card, row(1002, TODAY))).toHaveLength(1);
    expect(all(card, row(1002, FRIDAY))).toHaveLength(0);
    expect(texts(card, ".kg-edit-all")).toEqual(edit);
    await tap(card, "#kg-tab-pickup");
    recordsFor(hass.connection).focus = { childId: 1002, day: TODAY };
    card.setConfig({ type: "custom:aula-connect-presence-card" });
    await settled(card);
    expect(find(card, "#kg-tab-times").getAttribute("aria-selected")).toBe("true");
    expect(root(card).activeElement).toBe(find(card, row(1002, TODAY)));
    expect(recordsFor(hass.connection).focus).toBeUndefined();
    await tap(card, "#kg-tab-pickup");
    expect(find(card, "#kg-tab-pickup").getAttribute("aria-selected")).toBe("true");
  });

  it("from another page shows the next school day on the switch, and a later day among the days coming", async () => {
    const { card, hass } = await presence();
    const records = recordsFor(hass.connection);
    remember(
      hass,
      record(IDA, FRIDAY, { hidden: true }),
      record(IDA, "2026-11-19", { hidden: true }),
    );
    records.focus = { childId: 1001, day: FRIDAY };
    card.setConfig({ type: "custom:aula-connect-presence-card" });
    await settled(card);
    expect(find(card, ".kg-segment[aria-pressed='true']").textContent).toContain("I morgen");
    expect(root(card).activeElement).toBe(find(card, row(1001, FRIDAY)));
    records.focus = { childId: 1001, day: "2026-11-19" };
    card.setConfig({ type: "custom:aula-connect-presence-card" });
    await settled(card);
    expect(find(card, ".kg-coming", undefined, HTMLDetailsElement).open).toBe(true);
    expect(root(card).activeElement).toBe(find(card, row(1001, "2026-11-19")));
    const coming = find(card, ".kg-coming", undefined, HTMLDetailsElement);
    coming.open = false;
    coming.dispatchEvent(new Event("toggle"));
    await settled(card);
    records.focus = { childId: 1001, day: "2026-11-19" };
    card.setConfig({ type: "custom:aula-connect-presence-card" });
    await settled(card);
    expect(find(card, ".kg-coming", undefined, HTMLDetailsElement).open).toBe(true);
    expect(root(card).activeElement).toBe(find(card, row(1001, "2026-11-19")));
  });
});

describe("Vis on a week still to come", () => {
  it("waits for every child's times of the week, then focuses the row", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plans/subscribe": (message) =>
          message.start === "2026-11-16" ? undefined : plansOf(message),
      }),
    });
    const records = recordsFor(hass.connection);
    remember(hass, record(IDA, "2026-11-19", { hidden: true }));
    records.focus = { childId: 1001, day: "2026-11-19" };
    card.setConfig({ type: "custom:aula-connect-presence-card" });
    await settled(card);
    expect(records.focus).toEqual({ childId: 1001, day: "2026-11-19" });
    const answer = async (childId: number): Promise<void> => {
      const week = present(
        hass.connection.active.find(
          (item) =>
            item.message.type === "aula_connect/plans/subscribe" &&
            item.message.start === "2026-11-16" &&
            item.message.child_id === childId,
        ),
      );
      week.callback(plansOf(week.message));
      await settled(card);
    };
    await answer(1001);
    expect(records.focus).toEqual({ childId: 1001, day: "2026-11-19" });
    await answer(1002);
    expect(records.focus).toBeUndefined();
    expect(root(card).activeElement).toBe(find(card, row(1001, "2026-11-19")));
  });
});

describe("the day that matters on Tider", () => {
  it("stays today while a child without a time to leave is there until its institution closes", async () => {
    const { card } = await presence({ clock: "2026-10-29T15:40:00+01:00" });
    expect(texts(card, ".kg-day")).toEqual(["Torsdag 29. oktober"]);
  });

  it("reads the weeks unfolded from the school day after the day shown", async () => {
    const { card, hass } = await presence({ clock: "2026-10-29T17:10:00+01:00" });
    expect(texts(card, ".kg-day")).toEqual(["Fredag 30. oktober"]);
    await tap(card, ".kg-more-weeks");
    await settled(card);
    const starts = hass.connection.subscriptions
      .filter((item) => item.message.type === "aula_connect/plans/subscribe")
      .map((item) => item.message.start);
    expect(starts).toContain("2026-11-09");
    expect(texts(card, ".kg-coming-day .window-note")).not.toContain("Henter tider fra Aula…");
  });

  it("forgets the day chosen once the date has changed", async () => {
    const { card } = await presence({ clock: "2026-10-29T23:55:00+01:00" });
    await tap(card, ".kg-segment", "I dag");
    expect(texts(card, ".kg-day")).toEqual(["Torsdag 29. oktober"]);
    await vi.advanceTimersByTimeAsync(8 * 60_000);
    await settled(card);
    expect(texts(card, ".kg-day")).toEqual(["Fredag 30. oktober"]);
    expect(find(card, ".kg-segment[aria-pressed='true']").textContent).toContain("I dag");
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

  it("gives up a focus on a row it does not draw, leaving the tabs free", async () => {
    const { card, hass } = await presence();
    await tap(card, "#kg-tab-pickup");
    recordsFor(hass.connection).focus = { childId: 9999, day: TODAY };
    card.setConfig({ type: "custom:aula-connect-presence-card" });
    await settled(card);
    expect(find(card, "#kg-tab-times").getAttribute("aria-selected")).toBe("true");
    expect(recordsFor(hass.connection).focus).toBeUndefined();
    await tap(card, "#kg-tab-pickup");
    expect(find(card, "#kg-tab-pickup").getAttribute("aria-selected")).toBe("true");
  });

  it("says a sick report is turned off where only vacations are offered", async () => {
    history.replaceState(null, "", "/aula/fravaer?aula=sygemeld");
    const { card } = await presence({ config: { sick: false } });
    expect(texts(card, "dialog .window-note")).toContain("Det er slået fra på dette dashboard.");
  });
});

describe("Komme/gå's folds", () => {
  it("each show a chevron that turns as it opens", async () => {
    const { card } = await presence();
    expect(all(card, ".kg-coming > summary .chevron")).toHaveLength(1);
    await tap(card, row(1001, TODAY));
    expect(all(card, "dialog .kg-more > summary .chevron")).toHaveLength(1);
  });
});
