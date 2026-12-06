import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { wsError } from "../fake-hass.ts";
import { plansOf } from "../fixtures/plans.ts";
import { root, settled, tap, texts } from "./family-helpers.ts";
import { checks, outcomes } from "./outcome-helpers.ts";
import {
  choose,
  commands,
  presence,
  row,
  sent,
  snack,
  TODAY,
  usePresenceTests,
  write,
  type Commands,
} from "./presence-helpers.ts";

usePresenceTests();

// Ten minutes before midnight, so that a quarter of an hour later the day saved on is gone by.
const LATE = "2026-10-29T23:50:00+01:00";

async function closeSheet(card: Card): Promise<void> {
  const sheet = root(card).querySelector("dialog.kg-sheet");
  sheet?.dispatchEvent(new Event("close"));
  await settled(card);
}

async function pastMidnight(card: Card): Promise<void> {
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  await settled(card);
}

/** Saves Oskar's times from today as a series, its repeat the `repeat`th option. */
async function saveSeries(card: Card, repeat: number): Promise<void> {
  await tap(card, ".kg-segment", "I dag");
  await tap(card, row(1002, TODAY));
  await choose(card, "Send hjem");
  await write(card, "#kg-entry", "0800");
  const option = all(card, 'dialog input[name="kg-repeat"]')[repeat];
  if (!(option instanceof HTMLInputElement)) throw new Error("no repeat option");
  option.checked = true;
  option.dispatchEvent(new Event("change"));
  await settled(card);
  await tap(card, "dialog .kg-save");
  await settled(card);
  await closeSheet(card);
}

function plansSubscribed(hass: { connection: { subscriptions: unknown[] } }): string[] {
  return hass.connection.subscriptions.flatMap((subscription) => {
    const { message } = subscription as { message: Record<string, unknown> };
    return message.type === "aula_connect/plans/subscribe" && message.child_id === 1002
      ? [`${String(message.start)}..${String(message.end)}`]
      : [];
  });
}

describe("a series not confirmed from a day gone by", () => {
  it("every two weeks is drawn on the first day it covers from today, its week read", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      clock: LATE,
      commands: commands({
        "aula_connect/plan/save": outcomes(["unknown"]),
        "aula_connect/check": checks(["unknown"]),
      }),
    });
    await saveSeries(card, 2);
    await pastMidnight(card);
    expect(
      recordsFor(hass.connection)
        .pending("2026-10-30")
        .map((item) => item.day),
    ).toEqual(["2026-11-12"]);
    expect(snack(card)).toBe(
      "Det kan ikke ses, om Oskars gentagelse fra torsdag 12. nov. blev gemt.",
    );
    expect(plansSubscribed(hass)).toContain("2026-11-09..2026-11-16");
    expect(root(card).querySelector(row(1002, "2026-11-12"))?.classList).toContain("marked");
    await tap(card, ".kg-snack-show");
    await settled(card);
    expect(root(card).activeElement?.getAttribute("data-row")).toBe("1002|2026-11-12");
  });

  it("found not done stays not saved on the first day it covers, and Gem sends it from there", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      clock: LATE,
      commands: commands({
        "aula_connect/plan/save": outcomes(["unknown", "ok"]),
        "aula_connect/check": checks(["not_done"]),
      }),
    });
    await saveSeries(card, 1);
    await pastMidnight(card);
    await tap(card, ".kg-snack-check");
    await settled(card);
    expect(snack(card)).toBe("Ikke gemt for Oskar torsdag 5. nov.");
    expect(all(card, ".kg-row.marked").map((each) => each.getAttribute("data-row"))).toEqual([
      "1002|2026-11-05",
    ]);
    await tap(card, row(1002, "2026-11-05"));
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    const [, again] = sent(hass, "plan/save");
    expect(again).toMatchObject({ date: "2026-11-05", repeat: "weekly" });
  });

  it("is named by the day it is shown on beside another day not saved", async () => {
    const { card } = await presence({
      config: { children: [1001, 1002] },
      clock: LATE,
      commands: commands({ "aula_connect/plan/save": outcomes(["unknown", "not_done"]) }),
    });
    await saveSeries(card, 1);
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, "2026-10-30"));
    await write(card, "#kg-entry", "0900");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await closeSheet(card);
    await pastMidnight(card);
    expect(snack(card)).toBe("Ikke gemt for Ida i dag. Ikke bekræftet for Oskar torsdag 5. nov.");
  });
});

/** Ida's plans, with next Thursday locked as `lock` says. */
function lockedThursday(lock: string): Commands[string] {
  return (message) => {
    const found = plansOf(message) as { days: { date: string; locked: unknown }[] };
    return {
      ...found,
      days: found.days.map((day) => (day.date === "2026-11-05" ? { ...day, locked: lock } : day)),
    };
  };
}

describe("a series found not done on a day it cannot be planned", () => {
  it("keeps its row in sight, saying both", async () => {
    const { card } = await presence({
      config: { children: [1002] },
      clock: LATE,
      commands: commands({
        "aula_connect/plans/subscribe": lockedThursday("closed"),
        "aula_connect/plan/save": outcomes(["unknown"]),
        "aula_connect/check": checks(["not_done"]),
      }),
    });
    await saveSeries(card, 1);
    await pastMidnight(card);
    await tap(card, ".kg-snack-check");
    await settled(card);
    const shown = root(card).querySelector(row(1002, "2026-11-05"));
    expect(shown?.tagName).toBe("BUTTON");
    expect(shown?.getAttribute("aria-label")?.replace(/\s/g, " ")).toBe(
      "Oskar: Lukket. Ikke gemt for Oskar torsdag 5. nov.",
    );
  });
});

describe("a series delete not confirmed from a day gone by, whose next day is locked", () => {
  for (const [lock, said] of [
    ["closed", "Lukket"],
    ["vacation", "Ferie/fri"],
  ] as const)
    it(`is read back from its row on the ${lock} day, which says both`, async () => {
      const { card, hass } = await presence({
        config: { children: [1001] },
        clock: LATE,
        commands: commands({
          "aula_connect/plans/subscribe": lockedThursday(lock),
          "aula_connect/plan/delete_repeat": outcomes(["unknown"]),
          "aula_connect/check": checks(["done"]),
        }),
      });
      await tap(card, ".kg-segment", "I dag");
      await tap(card, row(1001, TODAY));
      await tap(card, "dialog .kg-scope-open");
      await tap(card, "dialog .kg-delete-open");
      await tap(card, "dialog .kg-delete");
      await settled(card);
      await closeSheet(card);
      await pastMidnight(card);
      await tap(card, ".kg-snack-close");
      await settled(card);
      const shown = root(card).querySelector(row(1001, "2026-11-05"));
      expect(shown?.tagName).toBe("BUTTON");
      const label = shown?.getAttribute("aria-label") ?? "";
      expect(label).toContain(`Ida: ${said}. Det kan ikke ses, om Idas gentagelse blev slettet.`);
      expect(label).toContain("tryk for at tjekke");
      await tap(card, row(1001, "2026-11-05"));
      await settled(card);
      expect(sent(hass, "check")).toHaveLength(1);
      expect(sent(hass, "plan/delete_repeat")).toHaveLength(1);
      expect(all(card, "dialog[open]")).toHaveLength(0);
      expect(root(card).querySelector(row(1001, "2026-11-05"))).toBeNull();
      expect(texts(card, ".kg-coming-day").join(" ")).toContain(`Torsdag 5. november`);
    });
});

describe("Tjek igen of a series sent before midnight, answered after it", () => {
  for (const [answer, said] of [
    ["not_done", "Ikke gemt for Oskar torsdag 5. nov."],
    ["unknown", "Det kan ikke ses, om Oskars gentagelse fra torsdag 5. nov. blev gemt."],
  ] as const)
    it(`settles the series where it was moved meanwhile (${answer})`, async () => {
      const { card, hass } = await presence({
        config: { children: [1002] },
        clock: "2026-10-29T23:59:00+01:00",
        commands: commands({
          "aula_connect/plan/save": outcomes(["unknown"]),
          "aula_connect/check": () =>
            new Promise((resolve) => {
              setTimeout(() => {
                resolve({ result: answer });
              }, 90_000);
            }),
        }),
      });
      const records = recordsFor(hass.connection);
      await saveSeries(card, 1);
      await tap(card, ".kg-snack-check");
      await vi.advanceTimersByTimeAsync(120_000);
      await settled(card);
      expect(records.pending("2026-10-30").map((item) => [item.day, item.status])).toEqual([
        ["2026-11-05", answer === "unknown" ? "unknown" : "failed"],
      ]);
      expect(snack(card).replace(/\s/g, " ")).toBe(said);
      if (answer === "unknown") {
        await tap(card, row(1002, "2026-11-05"));
        expect(sent(hass, "check")).toHaveLength(2);
      }
    });
});

describe("a series not saved at midnight", () => {
  it("found not done before it moves on with what was found", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      clock: "2026-10-29T23:40:00+01:00",
      commands: commands({
        "aula_connect/plan/save": outcomes(["unknown"]),
        "aula_connect/check": checks(["not_done"]),
      }),
    });
    const records = recordsFor(hass.connection);
    await saveSeries(card, 1);
    await tap(card, ".kg-snack-check");
    await settled(card);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await settled(card);
    expect(records.all("2026-10-30").map((record) => [record.day, record.status])).toEqual([
      ["2026-11-05", "notSent"],
    ]);
    expect(records.all("2026-11-06").map((record) => record.day)).toEqual(["2026-11-12"]);
  });

  it("held back by a name not confirmed keeps what was written on the first day it covers", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      clock: "2026-10-29T23:40:00+01:00",
      commands: commands({ "aula_connect/pickup/add": outcomes(["unknown"]) }),
    });
    const records = recordsFor(hass.connection);
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1002, TODAY));
    await choose(card, "Hentes af");
    const who = root(card).querySelector("#kg-who");
    if (!(who instanceof HTMLInputElement)) throw new Error("no name field");
    who.dispatchEvent(new Event("focus"));
    who.value = "Faster Ruth";
    who.dispatchEvent(new Event("input"));
    await settled(card);
    who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await settled(card);
    await write(card, "#kg-entry", "0800");
    const weekly = all(card, 'dialog input[name="kg-repeat"]')[1];
    if (!(weekly instanceof HTMLInputElement)) throw new Error("no repeat option");
    weekly.checked = true;
    weekly.dispatchEvent(new Event("change"));
    await settled(card);
    await tap(card, "dialog .kg-save");
    await settled(card);
    await closeSheet(card);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await settled(card);
    expect(
      records
        .all("2026-10-30")
        .map((record) => [record.day, record.heldBy?.status, record.values.who]),
    ).toEqual([["2026-11-05", "unknown", "Faster Ruth"]]);
  });

  for (const [series, check] of [
    ["not_done", undefined],
    ["unknown", "not_done"],
  ] as const)
    it(`moved onto a day with its own record keeps both, the series' found not done too (${series})`, async () => {
      const { card, hass } = await presence({
        config: { children: [1002] },
        clock: "2026-10-29T23:40:00+01:00",
        commands: commands({
          "aula_connect/plan/save": outcomes(["not_done", series]),
          "aula_connect/check": checks([check ?? "done"]),
        }),
      });
      const records = recordsFor(hass.connection);
      await tap(card, ".kg-more-weeks");
      await tap(card, row(1002, "2026-11-05"));
      await choose(card, "Send hjem");
      await write(card, "#kg-entry", "0915");
      await tap(card, "dialog .kg-save");
      await settled(card);
      await settled(card);
      await closeSheet(card);
      await saveSeries(card, 1);
      await vi.advanceTimersByTimeAsync(30 * 60_000);
      await settled(card);
      const kept = (): (string | undefined)[][] =>
        records
          .all("2026-10-30")
          .map((record) => [record.day, record.status, record.values.entry, record.touch?.kind]);
      expect(kept()).toEqual([
        ["2026-11-05", "notSent", "09:15", "day"],
        ["2026-11-05", series === "unknown" ? "unknown" : "notSent", "08:00", "series"],
      ]);
      if (check) {
        await tap(card, ".kg-snack-check");
        await settled(card);
        expect(kept()).toEqual([
          ["2026-11-05", "notSent", "09:15", "day"],
          ["2026-11-05", "notSent", "08:00", "series"],
        ]);
      }
      expect(snack(card)).toBe("2 ændringer blev ikke gemt");
    });
});

/** Chooses the `index`th repeat option in the open sheet. */
async function repeatOption(card: Card, index: number): Promise<void> {
  const option = all(card, 'dialog input[name="kg-repeat"]')[index];
  if (!(option instanceof HTMLInputElement)) throw new Error("no repeat option");
  option.checked = true;
  option.dispatchEvent(new Event("change"));
  await settled(card);
}

describe("a series not saved, its repeat changed after and kept", () => {
  for (const [repeat, index, days] of [
    ["never", 0, []],
    ["every two weeks", 2, ["2026-11-12"]],
  ] as const)
    it(`moves at midnight by the repeat written now (${repeat})`, async () => {
      const { card, hass } = await presence({
        config: { children: [1002] },
        clock: "2026-10-29T23:40:00+01:00",
        commands: commands({ "aula_connect/plan/save": outcomes(["not_done"]) }),
      });
      await tap(card, ".kg-segment", "I dag");
      await tap(card, row(1002, TODAY));
      await choose(card, "Send hjem");
      await write(card, "#kg-entry", "0800");
      await repeatOption(card, 1);
      await tap(card, "dialog .kg-save");
      await settled(card);
      await repeatOption(card, index);
      await closeSheet(card);
      await vi.advanceTimersByTimeAsync(30 * 60_000);
      await settled(card);
      expect(
        recordsFor(hass.connection)
          .all("2026-10-30")
          .map((record) => record.day),
      ).toEqual(days);
    });
});

describe("a series refused as its first day had passed, moved at midnight", () => {
  it("is not said to be on a day gone by where it moved to, and can be saved from there", async () => {
    const { card } = await presence({
      config: { children: [1002] },
      clock: "2026-10-29T23:40:00+01:00",
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("invalid_format", "The day cannot be planned (past)");
        },
      }),
    });
    await saveSeries(card, 1);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await settled(card);
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1002, "2026-11-05"));
    expect(texts(card, "dialog .kg-result").join(" ")).not.toContain("er gået");
    const save = root(card).querySelector("dialog .kg-save");
    expect(save instanceof HTMLButtonElement && !save.disabled).toBe(true);
  });
});

describe("a series not saved for a reason of its day, moved at midnight", () => {
  it("says its times were not sent for the day it moved to, not that Aula was not reached", async () => {
    const { card } = await presence({
      config: { children: [1002] },
      clock: "2026-10-29T23:40:00+01:00",
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("invalid_format", "The day cannot be planned (past)");
        },
      }),
    });
    await saveSeries(card, 1);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await settled(card);
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1002, "2026-11-05"));
    expect(texts(card, "dialog .kg-result").map((text) => text.replace(/\s/g, " "))).toEqual([
      "Ikke gemt for Oskar: Oskars tider for torsdag 5. nov. er ikke sendt.",
    ]);
  });
});

describe("a day with its own record not saved and a series not confirmed moved onto it", () => {
  it("shows the series on its row, which reads it back on a tap", async () => {
    const { card, hass } = await presence({
      config: { children: [1002] },
      clock: "2026-10-29T23:40:00+01:00",
      commands: commands({
        "aula_connect/plan/save": outcomes(["not_done", "unknown"]),
        "aula_connect/check": checks(["unknown"]),
      }),
    });
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1002, "2026-11-05"));
    await choose(card, "Send hjem");
    await write(card, "#kg-entry", "0915");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    await closeSheet(card);
    await saveSeries(card, 1);
    await pastMidnight(card);
    await pastMidnight(card);
    await tap(card, ".kg-snack-close");
    const label = (): string =>
      (root(card).querySelector(row(1002, "2026-11-05"))?.getAttribute("aria-label") ?? "").replace(
        /\s/g,
        " ",
      );
    expect(label()).toContain("Det kan ikke ses, om det blev gemt: Kommer 08.00");
    expect(label()).toContain("tryk for at tjekke");
    await tap(card, row(1002, "2026-11-05"));
    await settled(card);
    expect(sent(hass, "check")).toHaveLength(1);
  });
});

describe("a day's own record not saved and a series delete not confirmed moved onto it", () => {
  it("shows the delete on its row, which opens the day rather than reading the delete back", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      clock: LATE,
      commands: commands({
        "aula_connect/plan/save": outcomes(["not_done"]),
        "aula_connect/plan/delete_repeat": outcomes(["unknown"]),
      }),
    });
    await tap(card, ".kg-more-weeks");
    await tap(card, row(1001, "2026-11-05"));
    await write(card, "#kg-exit", "1500");
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    await closeSheet(card);
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-open");
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await closeSheet(card);
    await pastMidnight(card);
    await tap(card, ".kg-more-weeks");
    const button = root(card).querySelector(row(1001, "2026-11-05"));
    expect(button?.getAttribute("aria-label")?.replace(/\s/g, " ")).toContain(
      "Det kan ikke ses, om Idas gentagelse blev slettet.",
    );
    expect(button?.getAttribute("aria-haspopup")).toBe("dialog");
    await tap(card, row(1001, "2026-11-05"));
    expect(sent(hass, "check")).toEqual([]);
    expect(root(card).querySelector("dialog.kg-sheet")).not.toBeNull();
  });
});
