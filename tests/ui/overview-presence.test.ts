import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { setLook } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { recordsFor, SAY_MS, type PlanRecord } from "../../src/ui/records.ts";
import { lostCommand, present, wsError, type FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { all, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import {
  choose,
  commands,
  FRIDAY,
  presence,
  save,
  snack,
  TODAY,
  sent,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const IDA = present(CHILDREN[0]);

function label(card: Card): string | undefined {
  return find(card, ".ov-plan .pack-edit")
    .getAttribute("aria-label")
    ?.replace(/\u2060/g, "")
    .replace(/\u00a0/g, " ");
}

function overview(options: MountOptions = {}): ReturnType<typeof presence> {
  return presence({ ...options, tag: OVERVIEW });
}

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

async function remember(hass: FakeHass, ...records: PlanRecord[]): Promise<void> {
  for (const each of records) recordsFor(hass.connection).set(each);
  await Promise.resolve();
}

describe("Komme/gå's live region on the overview", () => {
  it("speaks after a child's window and an event window have closed", async () => {
    const { card, hass } = await overview();
    const records = recordsFor(hass.connection);
    for (const opener of ['[data-detail="small|1001"]', '[data-detail="coming|901"]']) {
      await tap(card, opener);
      expect(records.region.closest("dialog")).not.toBeNull();
      await tap(card, "dialog .detail-close");
      expect(all(card, "dialog[open]")).toHaveLength(0);
      records.say(opener);
      await vi.advanceTimersByTimeAsync(SAY_MS);
      expect(records.region.isConnected).toBe(true);
      expect(records.region.textContent).toBe(opener);
    }
  });
});

describe("the overview's times", () => {
  it("says how each child goes home on the day it shows, and changes it in Komme/gå's sheet", async () => {
    const { card } = await overview({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("home_assistant_error", "Down");
        },
      }),
    });
    expect(all(card, ".ov-plan")).toEqual([]);
    expect(texts(card, ".ov-big")[0]).toBe("Mor henter 15.30");
    await tap(card, '[data-detail="big|1001"]');
    expect(texts(card, "dialog .detail-title")[0]).toBe("Ret tider");
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await tap(card, "dialog .detail-close");
    expect(snack(card)).toBe("Ikke gemt for Ida i dag");
    expect(texts(card, ".ov-plan .kg-lines")).toEqual([
      "I Aula nu: Hentes 15.30 af Mor Ikke gemt: Sendes hjem 15.00",
    ]);
    expect(label(card)).toBe(
      "Ida, i dag: I Aula nu: Hentes 15.30 af Mor. Ikke gemt: Sendes hjem 15.00 – ret",
    );
    await tap(card, ".kg-snack-close");
    expect(all(card, ".kg-elsewhere")).toHaveLength(0);
  });

  it("follows a save whose answer was lost, its sheet reading the hours again where it is found outside them", async () => {
    let answer: Record<string, unknown> = { status: "preparing" };
    const { card, hass } = await overview({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => answer,
      }),
    });
    await tap(card, '[data-detail="big|1001"]');
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await tap(card, "dialog .kg-head .detail-close");
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "unsure" });
    const asked = sent(hass, "opening_hours/get").length;
    answer = {
      status: "failed",
      error: {
        code: "service_validation_error",
        message: "Not sent: a time is outside the institution's hours, 07:00 to 17:00",
        translation_key: "plan_outside_hours",
        translation_domain: "aula_connect",
        translation_placeholders: { open: "07:00", close: "17:00" },
      },
    };
    await vi.advanceTimersByTimeAsync(1_000);
    await settled(card);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "outside" });
    await tap(card, ".ov-plan .pack-edit");
    expect(sent(hass, "opening_hours/get").length).toBeGreaterThan(asked);
  });

  it("shows in its sheet a child's day as it is now, such as a sick report taken back", async () => {
    const sick = { route: "aula", sick_today: true, since: TODAY, wrote_yesterday: false };
    const { card, hass } = await overview({
      today: (child) => (child.child_id === 1002 ? { ...todayOf(child), sick } : todayOf(child)),
    });
    await tap(card, '[data-detail="big|1001"]');
    expect(all(card, "dialog [data-undo]")).toHaveLength(1);
    for (const item of hass.connection.active) {
      if (item.message.type !== "aula_connect/today/subscribe") continue;
      const child = CHILDREN.find((known) => known.child_id === item.message.child_id);
      if (child) item.callback(todayOf(child));
    }
    await settled(card);
    expect(all(card, "dialog [data-undo]")).toHaveLength(0);
  });

  it("says the days not saved it does not show, once the snackbar is closed, and opens Komme/gå at the first", async () => {
    const { card, hass } = await overview();
    await remember(hass, record(IDA, FRIDAY, { hidden: true }));
    await settled(card);
    expect(texts(card, ".kg-elsewhere")).toEqual(["1 dag ikke gemt i Komme/gå"]);
    await remember(hass, record(IDA, "2026-11-02", { hidden: true }));
    await settled(card);
    expect(texts(card, ".kg-elsewhere")).toEqual(["2 dage ikke gemt i Komme/gå"]);
    await tap(card, ".kg-elsewhere");
    expect(location.pathname).toBe("/lovelace/presence");
    expect(recordsFor(hass.connection).focus).toEqual({ childId: 1001, day: FRIDAY });
  });

  it("shows a day's own record on its line, and says a series' record of the day elsewhere", async () => {
    const { card, hass } = await overview();
    await remember(
      hass,
      record(IDA, TODAY, { hidden: true }),
      record(IDA, TODAY, {
        hidden: true,
        touch: { kind: "series", day: TODAY, repeat: "weekly", to: null },
      }),
    );
    await settled(card);
    expect(texts(card, ".ov-plan .pack-edit")).toEqual(["Ret"]);
    expect(texts(card, ".kg-elsewhere")).toEqual(["1 dag ikke gemt i Komme/gå"]);
  });

  it("opens the child's window from what was not saved of a day that may not be planned, in each look", async () => {
    for (const [look, config] of [
      ["rows", {}],
      ["columns", {}],
    ] as const) {
      setLook(look);
      const { card, hass } = await overview({
        config,
        commands: commands({
          "aula_connect/plan/subscribe": (message) => {
            const plans = plansOf(message);
            const days = plans.days as Record<string, unknown>[];
            return {
              ...plans,
              days: days.map((day) => (day.date === TODAY ? { ...day, locked: "past" } : day)),
            };
          },
        }),
      });
      await remember(hass, record(IDA, TODAY, { hidden: true }));
      await settled(card);
      await tap(card, `[data-detail="times|1001|${TODAY}"]`);
      expect(windowText(card)).toContain("Ida i dag");
      unmountAll();
    }
  });

  it("shows nothing to change where the day may not be planned, and waits while it is saved", async () => {
    const { card, hass } = await overview({
      config: { paths: { absence: false } },
    });
    await remember(hass, record(IDA, FRIDAY));
    await settled(card);
    expect(texts(card, ".kg-snackbar button")).toEqual(["Luk"]);
    await remember(hass, record(IDA, TODAY, { status: "saving" }));
    await settled(card);
    expect(all(card, ".ov-plan .pack-edit")).toHaveLength(0);
    hass.connection.emit("disconnected");
    await settled(card);
  });
});
