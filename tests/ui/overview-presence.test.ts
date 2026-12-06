import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { recordsFor, SAY_MS, type PlanRecord } from "../../src/ui/records.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { THURSDAYS } from "../fixtures/plans.ts";
import { all, type Card, type MountOptions } from "../fixtures/mount.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts } from "./family-helpers.ts";
import {
  allowing,
  choose,
  commands,
  FRIDAY,
  presence,
  save,
  snack,
  TODAY,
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

async function remember(hass: FakeHass, ...records: PlanRecord[]): Promise<void> {
  for (const each of records) recordsFor(hass.connection).set(each);
  await Promise.resolve();
}

describe("Komme/gå's live region on the overview", () => {
  it("speaks after an opening-hours window and an event window have closed", async () => {
    const { card, hass } = await overview();
    const records = recordsFor(hass.connection);
    for (const opener of ['[data-detail="hours|1001"]', '[data-detail="coming|e1"]']) {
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
    expect(texts(card, ".ov-plan")).toEqual(["Hentes 15.30 af Mor Ret"]);
    expect(label(card)).toBe("Ida, i dag: Hentes 15.30 af Mor – ret");
    await tap(card, ".ov-plan .pack-edit");
    expect(texts(card, "dialog .detail-title")[0]).toBe("Ret tider");
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15");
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

  it("shows in its sheet a child's day as it is now, such as a sick report taken back", async () => {
    const sick = { route: "aula", today: true, since: TODAY, wrote_yesterday: false };
    const { card, hass } = await overview({
      today: (child) => (child.child_id === 1002 ? { ...todayOf(child), sick } : todayOf(child)),
    });
    await tap(card, ".ov-plan .pack-edit");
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
    await remember(hass, record(IDA, "2026-11-02", { hidden: true, status: "unknown" }));
    await settled(card);
    expect(texts(card, ".kg-elsewhere")).toEqual(["2 dage ikke bekræftet i Komme/gå"]);
    await tap(card, ".kg-elsewhere");
    expect(location.pathname).toBe("/lovelace/fravaer");
    expect(recordsFor(hass.connection).focus).toEqual({ childId: 1001, day: FRIDAY });
  });

  it("shows the series not confirmed of a day that holds its own record too, and says the other", async () => {
    const { card, hass } = await overview();
    await remember(
      hass,
      record(IDA, TODAY, { hidden: true }),
      record(IDA, TODAY, {
        status: "unknown",
        hidden: true,
        sent: { type: "aula_connect/plan/save", child_id: 1001, repeat: "weekly" },
        touch: { kind: "series", day: TODAY, planId: null, repeat: "weekly", to: null },
      }),
    );
    await settled(card);
    expect(texts(card, ".ov-plan .pack-edit")).toEqual(["Tjek igen"]);
    expect(texts(card, ".kg-elsewhere")).toEqual(["1 dag ikke gemt i Komme/gå"]);
  });

  it("reads back only what its line says, of a day with a record not saved and a delete not confirmed", async () => {
    const { card, hass } = await overview();
    const records = recordsFor(hass.connection);
    await remember(hass, record(IDA, TODAY, { reason: "notDone" }));
    records.setDeleting(IDA, THURSDAYS.id, {
      child: IDA,
      planId: THURSDAYS.id,
      plan: THURSDAYS,
      day: TODAY,
      status: "unknown",
      sent: { type: "aula_connect/plan/delete_repeat" },
      lost: false,
      checked: false,
      hidden: false,
    });
    await settled(card);
    expect(texts(card, ".ov-plan .pack-edit")).toEqual(["Ret"]);
    await tap(card, ".ov-plan .pack-edit");
    expect(hass.callWS.mock.calls.filter(([m]) => m.type === "aula_connect/check")).toEqual([]);
  });

  it("says a series delete not confirmed on another day, once the snackbar is closed, and opens Komme/gå at it", async () => {
    const { card, hass } = await overview();
    const records = recordsFor(hass.connection);
    records.setDeleting(IDA, THURSDAYS.id, {
      child: IDA,
      planId: THURSDAYS.id,
      plan: THURSDAYS,
      day: "2026-11-19",
      status: "unknown",
      sent: { type: "aula_connect/plan/delete_repeat" },
      lost: false,
      checked: false,
      hidden: true,
    });
    await settled(card);
    expect(texts(card, ".kg-elsewhere")).toEqual(["1 dag ikke bekræftet i Komme/gå"]);
    await tap(card, ".kg-elsewhere");
    expect(records.focus).toEqual({ childId: 1001, day: "2026-11-19" });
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

  it("reads back a day not confirmed where the day may no longer be planned", async () => {
    const { card, hass } = await overview({
      children: allowing(["sick_reports"]),
      commands: commands({ "aula_connect/check": () => ({ result: "not_done" }) }),
    });
    expect(all(card, ".ov-plan .pack-edit")).toHaveLength(0);
    await remember(
      hass,
      record(IDA, TODAY, {
        status: "unknown",
        hidden: true,
        sent: { type: "aula_connect/plan/save", child_id: 1001 },
      }),
    );
    await settled(card);
    expect(texts(card, ".ov-plan .pack-edit")).toEqual(["Tjek igen"]);
  });

  it("reads back a day not confirmed on a tap, as Tider does, sending nothing", async () => {
    const { card, hass } = await overview({
      commands: commands({ "aula_connect/check": () => ({ result: "not_done" }) }),
    });
    await remember(
      hass,
      record(IDA, TODAY, {
        status: "unknown",
        hidden: true,
        sent: { type: "aula_connect/plan/save", child_id: 1001 },
      }),
    );
    await settled(card);
    expect(texts(card, ".ov-plan .pack-edit")).toEqual(["Tjek igen"]);
    await tap(card, ".ov-plan .pack-edit");
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(hass.callWS.mock.calls.filter(([m]) => m.type === "aula_connect/check")).toHaveLength(1);
    expect(recordsFor(hass.connection).get(IDA, TODAY)?.status).toBe("notSent");
    expect(texts(card, ".ov-plan .pack-edit")).toEqual(["Ret"]);
  });
  for (const answer of ["not_done", "unknown"] as const)
    it(`keeps the focus on the day's button while it is read back, and after (${answer})`, async () => {
      const { card, hass } = await overview({
        commands: commands({
          "aula_connect/check": () =>
            new Promise((resolve) => {
              setTimeout(() => {
                resolve({ result: answer });
              }, 500);
            }),
        }),
      });
      await remember(
        hass,
        record(IDA, TODAY, {
          status: "unknown",
          hidden: true,
          sent: { type: "aula_connect/plan/save", child_id: 1001 },
        }),
      );
      await settled(card);
      const button = find(card, ".ov-plan .pack-edit");
      button.focus();
      button.click();
      await settled(card);
      expect(find(card, ".ov-plan .pack-edit").getAttribute("aria-disabled")).toBe("true");
      expect(root(card).activeElement?.getAttribute("data-detail")).toBe(`plan|1001|${TODAY}`);
      await vi.advanceTimersByTimeAsync(1000);
      await settled(card);
      expect(root(card).activeElement?.getAttribute("data-detail")).toBe(`plan|1001|${TODAY}`);
    });
});
