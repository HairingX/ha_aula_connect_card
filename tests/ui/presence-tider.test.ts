import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { valuesOf } from "../../src/model/presence.ts";
import type { ListedChange } from "../../src/core/types.ts";
import { nextShownDay, placedDay, type DayRow } from "../../src/ui/presence.ts";
import { recordsFor, type PlanRecord } from "../../src/ui/records.ts";
import { present, type FakeHass } from "../fake-hass.ts";
import { listed, type ListedFields } from "../fixtures/listed.ts";
import { all } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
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
    progress: undefined,
    hidden: false,
    lost: false,
    lock: undefined,
    ...changes,
  };
}

/** Ida's Thursdays deleted from `day`, as Aula Connect lists it while it cannot see it went. */
function deleting(day: string, fields: Partial<ListedChange> = {}): ListedFields {
  return {
    id: `u-delete-${day}`,
    command: "plan/repeat/delete",
    children: [IDA.child_id],
    about: { from: day, to: null },
    ...fields,
  };
}

/** Lists `changes` as Aula Connect does, sent to every subscription of the list. */
function list(hass: FakeHass, ...changes: ListedFields[]): void {
  hass.connection.unsettled = changes.map(listed);
  hass.connection.listUnsettled();
}

function remember(hass: FakeHass, ...records: PlanRecord[]): void {
  for (const each of records) recordsFor(hass.connection).set(each);
}

function plain(text: string | null | undefined): string {
  return (text ?? "").replace(/\u2060/g, "").replace(/\u00a0/g, " ");
}

describe("Tider's days not saved", () => {
  it("say whose day waits while it is saved, and a change Aula Connect lists in its own words", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, TODAY, { status: "saving" }));
    list(hass, {
      id: "u1",
      command: "plan/save",
      children: [OSKAR.child_id],
      about: { from: TODAY, to: TODAY },
    });
    await settled(card);
    expect(texts(card, ".kg-tider > .kg-rows .kg-row-note")).toEqual([
      "Idas dag kan rettes, når den er gemt.",
      "Det kan ikke ses, om dette gik igennem: Tider for Oskar i dag, sendt som Lise Testesen.",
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
        .filter((item) => item.message.type === "aula_connect/plan/subscribe")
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

  it("count a series delete Aula Connect lists on its first school day, its week read", async () => {
    const { card, hass } = await presence();
    list(hass, deleting("2026-11-19"));
    await settled(card);
    expect(texts(card, ".kg-coming .kg-more-sum")).toEqual([
      "Fra fredag 30. oktober · 1 dag ikke bekræftet",
    ]);
    expect(
      hass.connection.subscriptions
        .filter((item) => item.message.type === "aula_connect/plan/subscribe")
        .map((item) => item.message.start),
    ).toContain("2026-11-16");
    expect(snack(card)).toBe("");
  });

  it("show a series listed from a day gone by on today, and one that has ended on no day", async () => {
    const { card, hass } = await presence();
    list(
      hass,
      deleting("2026-10-22"),
      deleting("2026-10-15", { id: "u-ended", about: { from: "2026-10-15", to: "2026-10-28" } }),
      { id: "u-other", command: "vacation/create", children: [IDA.child_id] },
    );
    await settled(card);
    expect(plain(all(card, ".kg-segment")[0]?.getAttribute("aria-label"))).toBe("I dag");
    expect(texts(card, ".kg-tider > .kg-rows .kg-row-note")[0]).toBe(
      "Det kan ikke ses, om dette gik igennem: Sletning af gentagelsen for Ida fra 22. oktober, sendt som Lise Testesen.",
    );
  });

  it("mark a series delete Aula Connect lists on the other day of the switch", async () => {
    const { card, hass } = await presence();
    list(hass, deleting("2026-11-05"));
    await settled(card);
    await tap(card, ".kg-segment:nth-child(2)");
    expect(all(card, ".kg-segment .kg-row-mark")).toHaveLength(0);
    list(hass, deleting(TODAY));
    await settled(card);
    expect(plain(all(card, ".kg-segment")[0]?.getAttribute("aria-label"))).toBe(
      "I dag – 1 ikke bekræftet",
    );
  });

  it("read a listed change back by its id alone on a day that cannot be planned", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/unsettled/check": () => ({ result: "done" }),
        "aula_connect/plan/subscribe": (message) => {
          const answer = plansOf(message);
          const days = answer.days as Record<string, unknown>[];
          return {
            ...answer,
            days: days.map((day) => (day.date === TODAY ? { ...day, locked: "vacation" } : day)),
          };
        },
      }),
    });
    list(hass, {
      id: "u1",
      command: "plan/save",
      children: [IDA.child_id],
      about: { from: TODAY, to: TODAY },
    });
    await settled(card);
    // Today a vacation for every child, it is chosen on the switch.
    await tap(card, ".kg-segment", "I dag");
    const button = find(card, row(1001, TODAY));
    expect(plain(button.getAttribute("aria-label"))).toBe(
      "Ida: Ferie/fri. Det kan ikke ses, om dette gik igennem: Tider for Ida i dag, sendt som Lise Testesen. – tryk for at tjekke",
    );
    button.focus();
    button.click();
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
    expect(hass.callWS.mock.calls.map(([message]) => message).at(-1)).toEqual({
      type: "aula_connect/unsettled/check",
      unsettled_id: "u1",
    });
    expect(texts(card, ".kg-tider > .kg-rows .kg-row-note")).toEqual([
      "Tider for Ida i dag, sendt som Lise Testesen. Ændringen gik igennem.",
      "Kan ikke planlægges.",
    ]);
    // Settled, the row is a line, and the focus goes to the tab.
    expect(root(card).activeElement?.id).toBe("kg-tab-times");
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

  it("leave the focus where it was put after Luk, before the snackbar's day had it", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, FRIDAY));
    await settled(card);
    find(card, ".kg-snack-close").click();
    find(card, "#kg-tab-pickup", undefined, HTMLElement).focus();
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.id).toBe("kg-tab-pickup");
  });

  it("are marked on the other day of the switch, as not saved or not confirmed", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, FRIDAY));
    await settled(card);
    expect(all(card, ".kg-segment .kg-row-mark")).toHaveLength(1);
    expect(plain(all(card, ".kg-segment")[1]?.getAttribute("aria-label"))).toBe(
      "I morgen – 1 ikke gemt",
    );
    recordsFor(hass.connection).delete(IDA, FRIDAY);
    list(hass, {
      id: "u1",
      command: "plan/save",
      children: [IDA.child_id],
      about: { from: FRIDAY, to: FRIDAY },
    });
    await settled(card);
    expect(plain(all(card, ".kg-segment")[1]?.getAttribute("aria-label"))).toBe(
      "I morgen – 1 ikke bekræftet",
    );
  });

  it("show their week among the days coming, offering the weeks between, and are shown on a tap", async () => {
    const { card, hass } = await presence();
    remember(hass, record(IDA, "2026-11-19"));
    list(hass, {
      id: "u1",
      command: "plan/save",
      children: [IDA.child_id],
      about: { from: "2026-11-20", to: "2026-11-20" },
    });
    await settled(card);
    expect(texts(card, ".kg-more-sum")).toEqual(["Fra fredag 30. oktober · 2 dage ikke bekræftet"]);
    expect(texts(card, ".kg-more-weeks")).toEqual(["Vis uge 45 og 46", "Vis uge 48"]);
    const coming = find(card, ".kg-coming", undefined, HTMLDetailsElement);
    coming.open = false;
    coming.dispatchEvent(new Event("toggle"));
    await settled(card);
    expect(snack(card)).toBe("Ikke gemt for Ida torsdag 19. nov.");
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
        "aula_connect/plan/subscribe": (message) =>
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
            item.message.type === "aula_connect/plan/subscribe" &&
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
      .filter((item) => item.message.type === "aula_connect/plan/subscribe")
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
      commands: commands({ "aula_connect/plan/subscribe": () => undefined }),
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
    history.replaceState(null, "", "/aula/presence?aula=sick");
    const { card } = await presence({ config: { sick: false } });
    expect(texts(card, "dialog .window-note")).toContain("Det er slået fra på dette dashboard.");
  });
});

describe("Komme/gå's folds", () => {
  it("each show a chevron, as do the rows of a day's window", async () => {
    const { card } = await presence();
    expect(all(card, ".kg-coming > summary .chevron")).toHaveLength(1);
    await tap(card, row(1001, TODAY));
    expect(all(card, "dialog .kg-step-row")).not.toHaveLength(0);
    expect(all(card, "dialog .kg-step-row .chevron")).toHaveLength(
      all(card, "dialog .kg-step-row").length,
    );
  });
});

describe("Tider's rows of a day that cannot be planned", () => {
  it("say a day not saved there, as they say a change listed", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const answer = plansOf(message);
          const days = answer.days as Record<string, unknown>[];
          return {
            ...answer,
            days: days.map((day) => (day.date === TODAY ? { ...day, locked: "vacation" } : day)),
          };
        },
      }),
    });
    recordsFor(hass.connection).set(record(IDA, TODAY, { hidden: true }));
    await settled(card);
    await tap(card, ".kg-segment", "I dag");
    expect(texts(card, `${row(1001, TODAY)} .kg-row-note`)).toEqual(["Ikke gemt for Ida i dag"]);
  });

  it("say a day not known to be saved there as not confirmed", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const answer = plansOf(message);
          const days = answer.days as Record<string, unknown>[];
          return {
            ...answer,
            days: days.map((day) => (day.date === TODAY ? { ...day, locked: "vacation" } : day)),
          };
        },
      }),
    });
    recordsFor(hass.connection).set(record(IDA, TODAY, { hidden: true, status: "forgotten" }));
    await settled(card);
    await tap(card, ".kg-segment", "I dag");
    expect(texts(card, `${row(1001, TODAY)} .kg-row-note`)).toEqual([
      "Ikke bekræftet for Ida i dag",
    ]);
  });
});

describe("Tider's row of a child with two changes listed on its day", () => {
  it("shows the one not settled", async () => {
    const { card, hass } = await presence();
    const about = { from: TODAY, to: TODAY };
    list(
      hass,
      { id: "u1", command: "plan/save", children: [IDA.child_id], about, status: "done" },
      { id: "u2", command: "plan/save", children: [IDA.child_id], about },
    );
    await settled(card);
    expect(all(card, `${row(1001, TODAY)} .kg-row-mark`)[0]?.getAttribute("icon")).toBe(
      "mdi:alert-circle",
    );
  });
});

describe("a listed change of a child's times", () => {
  it("is placed on the first date from today Aula Connect tells it covers, and on none past them", () => {
    const about = {
      from: "2026-10-26",
      to: null,
      days: ["2026-10-26", "2026-11-02", "2026-11-09"],
    };
    expect(placedDay(about, TODAY)).toBe("2026-11-02");
    expect(placedDay({ ...about, days: ["2026-10-26"] }, TODAY)).toBeUndefined();
    expect(placedDay({ from: "2026-10-31", to: null }, TODAY)).toBeUndefined();
  });
});

describe("a listed series of a child's times", () => {
  it("marks only the days it covers, and keeps no other day from being changed", async () => {
    const { card, hass } = await presence();
    list(
      hass,
      {
        id: "u-series",
        command: "plan/save",
        children: [IDA.child_id],
        about: { from: "2026-10-26", to: null, repeat: "weekly" },
      },
      {
        id: "u-none",
        command: "plan/save",
        children: [OSKAR.child_id],
        about: { from: null, to: null },
      },
    );
    await settled(card);
    expect(all(card, `${row(1001, TODAY)} .kg-row-mark`)).toHaveLength(0);
    expect(all(card, `${row(1002, TODAY)} .kg-row-mark`)).toHaveLength(0);
    expect(texts(card, ".kg-tider > .kg-edit .kg-edit-all")).toEqual(["Ret for alle i dag"]);
    expect(all(card, `${row(1001, "2026-11-02")} .kg-row-mark`)).toHaveLength(1);
    list(hass, {
      id: "u-series",
      command: "plan/save",
      children: [IDA.child_id],
      about: { from: "2026-10-26", to: null, repeat: "weekly" },
    });
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .check-again button")).toEqual([]);
  });
});

describe("a listed change on a week browsed to", () => {
  it("listed_change_shown_on_a_browsed_day_by_listed", async () => {
    const FAR = "2026-11-10";
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          return {
            ...plans,
            days: (plans.days as Record<string, unknown>[]).map((day) =>
              day.date === FAR && message.child_id === IDA.child_id
                ? { ...day, listed: ["u-far"] }
                : day,
            ),
          };
        },
      }),
    });
    list(hass, {
      id: "u-far",
      command: "plan/save",
      children: [IDA.child_id],
      about: { from: null, to: null },
    });
    await settled(card);
    await tap(card, ".kg-more-weeks");
    await tap(card, ".kg-more-weeks");
    expect(texts(card, ".kg-week-head")).toContain("Uge 46 9.–13. november");
    expect(all(card, `${row(1001, FAR)} .kg-row-mark`)).toHaveLength(1);
    expect(all(card, `${row(1001, "2026-11-11")} .kg-row-mark`)).toHaveLength(0);
    expect(all(card, `${row(1002, FAR)} .kg-row-mark`)).toHaveLength(0);
  });
});

describe("the next day Times shows", () => {
  const told = (attends: boolean | undefined) => (): readonly DayRow[] => [
    {
      item: { hidden: false },
      fact: attends === undefined ? undefined : { attends },
    } as unknown as DayRow,
  ];

  it("is the first a child attends, as its dates tell, a weekend too", () => {
    const rows = (day: string): readonly DayRow[] =>
      told(day === "2026-11-01" ? true : day < "2026-11-01" ? false : undefined)();
    expect(nextShownDay(rows, FRIDAY)).toBe("2026-11-01");
  });

  it("is the day after where no date tells one, never a weekday worked out by the cards", () => {
    expect(nextShownDay(told(undefined), FRIDAY)).toBe("2026-10-31");
  });
});
