import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { lostCommand, present, wsError, type FakeHass } from "../fake-hass.ts";
import type { Card } from "../fixtures/mount.ts";
import { all } from "../fixtures/mount.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { listed } from "../fixtures/listed.ts";
import type { ListedChange } from "../../src/core/types.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import {
  choose,
  commands,
  presence,
  row,
  sent,
  snack,
  FRIDAY,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

interface Held {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}

function held(list: Held[]): () => Promise<unknown> {
  return () =>
    new Promise((resolve, reject) => {
      list.push({ resolve, reject });
    });
}

const BAD = /\bundefined\b|\bnull\b|\bNaN\b|\[object|\bkg[A-Z]\w+|\b[a-z]+_[a-z_]+\b|\{[a-z_]+\}/;

function badViews(views: readonly string[]): string[] {
  return views.filter((view) => BAD.test(view));
}

async function flush(card: Card): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
  }
}

async function openIda(card: Card): Promise<void> {
  await tap(card, row(1001, TODAY));
  await write(card, "#kg-exit", "15:10");
}

async function openBoth(card: Card): Promise<void> {
  await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
  await choose(card, "Send hjem");
  await write(card, "#kg-exit", "15:00");
  await write(card, "#kg-entry", "08:00");
}

function failing(code: string, placeholders?: Record<string, string>, key?: string): Error {
  return Object.assign(wsError(code, "Refused"), {
    ...(placeholders ? { translation_placeholders: placeholders } : {}),
    ...(key ? { translation_key: key } : {}),
  });
}

type Save = (message: Record<string, unknown>) => unknown;

function clean(views: readonly string[]): void {
  expect(views.length).toBeGreaterThan(1);
  expect(flashes(views).filter((view) => view !== views[views.length - 1])).toEqual([]);
  expect(blanks(views)).toEqual([]);
  expect(badViews(views)).toEqual([]);
}

async function saveWith(
  save: Save,
  options: { both?: boolean; extra?: Record<string, Save>; language?: string } = {},
): Promise<{ card: Card; hass: FakeHass; views: readonly string[] }> {
  const { card, hass } = await presence({
    ...(options.both ? {} : { config: { children: [1001] } }),
    ...(options.language ? { language: options.language } : {}),
    commands: commands({ "aula_connect/plan/save": save, ...(options.extra ?? {}) }),
  });
  if (options.both) await openBoth(card);
  else await openIda(card);
  const frames = recordFrames(card);
  await tap(card, "dialog .kg-save");
  await flush(card);
  return { card, hass, views: frames.stop() };
}

async function openDelete(card: Card): Promise<void> {
  await tap(card, row(1001, TODAY));
  await tap(card, "dialog .kg-scope-toggle");
  await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
  await tap(card, "dialog .kg-delete-open");
}

describe("a day's save, between the tap and the answer", () => {
  it("records a view at each change, and keeps one saving view until a slow answer", async () => {
    const holds: Held[] = [];
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({ "aula_connect/plan/save": held(holds) }),
    });
    await openIda(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .kg-save");
    await flush(card);
    expect(windowText(card)).toContain("Gemmer for Ida (1 af 1)");
    expect(all(card, "dialog .kg-save")).toHaveLength(0);
    expect(sent(hass, "plan/save")).toHaveLength(1);
    present(holds[0]).resolve({ after_error: false });
    await flush(card);
    const views = frames.stop();
    clean(views);
    expect(views).toHaveLength(3);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(snack(card)).toBe("Gemt for Ida i dag.");
  });

  it("says a save Aula answered with an error but did, in the window and the notice alike", async () => {
    const { card, hass, views } = await saveWith(() => ({ after_error: true }));
    clean(views);
    expect(sent(hass, "plan/save")).toHaveLength(1);
    expect(windowText(card)).toContain("Aula svarede med en fejl, men tiderne er gemt.");
    expect(snack(card)).toContain("Aula svarede med en fejl, men tiderne er gemt.");
  });

  for (const [code, said] of [
    [
      "home_assistant_error",
      "Ikke gemt for Ida: Aula kunne ikke nås, så Idas tider blev ikke sendt.",
    ],
    ["not_done", "Idas tider er ikke gemt. Aula har dagen, som den var."],
    [
      "not_found",
      "Ikke gemt for Ida. Aula Connects login er ikke indlæst lige nu. Prøv igen, når Aula Connect er startet.",
    ],
    ["invalid_format", "Aula afviste Idas tider. Ret dem, eller prøv i Aula."],
  ] as const)
    it(`offers a save refused as ${code} again in the form, saying why`, async () => {
      const { card, hass, views } = await saveWith(() => {
        throw failing(code);
      });
      clean(views);
      expect(sent(hass, "plan/save")).toHaveLength(1);
      expect(windowText(card)).toContain(said);
      expect(texts(card, "dialog .kg-save")).toEqual(["Gem igen i dag"]);
      expect(snack(card)).toBe("Ikke gemt for Ida i dag");
    });

  it("says a save Aula Connect could not note as nothing sent", async () => {
    const { card, views } = await saveWith(() => {
      throw failing("not_sent", undefined, "not_written");
    });
    clean(views);
    expect(windowText(card)).toContain(
      "Aula Connect kunne ikke notere ændringen, så intet blev sendt.",
    );
  });

  for (const [result, end] of [
    ["done", "Gemt i Aula"],
    ["not_done", "Idas tider er ikke gemt. Aula har dagen, som den var."],
    ["unknown", "så det kan ikke ses, om Idas tider i dag blev gemt."],
  ] as const)
    it(`holds a save Aula did not answer with Tjek igen, which finds it ${result}`, async () => {
      const { card, hass, views } = await saveWith(
        () => {
          throw failing("outcome_unknown", { unsettled_id: "u-own" });
        },
        { extra: { "aula_connect/unsettled/check": () => ({ result, found: {} }) } },
      );
      clean(views);
      expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
      const frames = recordFrames(card);
      await tap(card, "dialog .check-again button", "Tjek igen");
      await flush(card);
      clean([views[views.length - 1] ?? "", ...frames.stop()]);
      expect(windowText(card)).toContain(end);
      expect(sent(hass, "plan/save")).toHaveLength(1);
      expect(sent(hass, "unsettled/check")).toEqual([
        { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      ]);
    });

  it("never paints the form between Tjek igen finding the save done and the receipt", async () => {
    const { card } = await saveWith(
      () => {
        throw failing("outcome_unknown", { unsettled_id: "u-own" });
      },
      { extra: { "aula_connect/unsettled/check": () => ({ result: "done", found: {} }) } },
    );
    find(card, "dialog .check-again button", "Tjek igen").click();
    for (let i = 0; i < 4; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      expect(all(card, "dialog #kg-entry")).toHaveLength(0);
    }
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
  });

  it("holds a save whose answer the connection lost, and reads it back once connected", async () => {
    const link: { hass?: FakeHass } = {};
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          present(link.hass).connection.emit("disconnected");
          throw lostCommand();
        },
      }),
    });
    link.hass = hass;
    await openIda(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .kg-save");
    await flush(card);
    expect(windowText(card)).toContain("Forbindelsen til Home Assistant blev afbrudt");
    hass.connection.emit("ready");
    await flush(card);
    clean(frames.stop());
    expect(sent(hass, "plan/save")).toHaveLength(1);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).toBe("true");
    await tap(card, "dialog .kg-save");
    await flush(card);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });

  it("holds a save refused as the same change not settled, never as failed", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw failing("unsettled", { unsettled_id: "u-other" });
        },
      }),
    });
    hass.connection.unsettled.push(listedPlan("u-other"));
    hass.connection.listUnsettled();
    await openIda(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .kg-save");
    await flush(card);
    clean(frames.stop());
    expect(windowText(card)).toContain(
      "Den samme ændring er sendt før, og det kan endnu ikke ses, om den gik igennem.",
    );
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    expect(texts(card, "dialog .alert.error")).toEqual([]);
  });
});

describe("two children's save, one failing", () => {
  it("keeps the one saved, and offers the other again by name", async () => {
    const { card, hass, views } = await saveWith(
      (message) => {
        if (message.child_id === 1002) throw failing("not_done");
        return { after_error: false };
      },
      { both: true },
    );
    clean(views);
    expect(sent(hass, "plan/save")).toHaveLength(2);
    expect(windowText(card)).toContain("Gemt for Ida.");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem igen for Oskar i dag"]);
    expect(snack(card)).toBe("Ikke gemt for Oskar i dag");
  });

  it("holds the one Aula did not answer, the other saved", async () => {
    const { card, hass, views } = await saveWith(
      (message) => {
        if (message.child_id === 1002) throw failing("outcome_unknown", { unsettled_id: "u-own" });
        return { after_error: false };
      },
      { both: true },
    );
    clean(views);
    expect(sent(hass, "plan/save")).toHaveLength(2);
    expect(windowText(card)).toContain("Gemt for Ida. Aula svarede ikke for Oskar");
    expect(snack(card)).toBe("Ikke bekræftet for Oskar i dag");
  });

  it("says both saved, the one answered with an error too", async () => {
    const { card, views } = await saveWith(
      (message) => (message.child_id === 1001 ? { after_error: true } : { after_error: false }),
      { both: true },
    );
    clean(views);
    expect(snack(card)).toBe(
      "Gemt for Ida og Oskar i dag. Aula svarede med en fejl, men tiderne er gemt.",
    );
  });
});

describe("a repeat saved", () => {
  for (const [choice, repeat, said] of [
    ["Hver uge", "weekly", "Gemt for Ida hver fredag fra 30. okt."],
    ["Hver anden uge", "every_2_weeks", "Gemt for Ida hver anden fredag fra 30. okt."],
  ] as const)
    it(`${repeat} waits for a slow overlap, sends nothing meanwhile, and names the overwrite`, async () => {
      const overlaps: Held[] = [];
      const { card, hass } = await presence({
        config: { children: [1001] },
        commands: commands({ "aula_connect/plan/overlap/get": held(overlaps) }),
      });
      await tap(card, ".kg-segment", "I morgen");
      await tap(card, row(1001, FRIDAY));
      await write(card, "#kg-entry", "08:30");
      await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
      await choose(card, choice);
      await tap(card, "dialog .kg-step-back");
      await flush(card);
      expect(texts(card, "#kg-save-note")).toEqual(["Venter på svaret om overlap."]);
      await tap(card, "dialog .kg-save");
      await flush(card);
      expect(sent(hass, "plan/save")).toEqual([]);
      for (const each of overlaps) each.resolve({ overlap: { start: "2026-11-13", end: null } });
      await flush(card);
      expect(texts(card, "dialog .kg-save")).toEqual([
        "Gem for Ida og overskriv fra fredag 13. nov.",
      ]);
      const frames = recordFrames(card);
      await tap(card, "dialog .kg-save");
      await flush(card);
      clean(frames.stop());
      expect(sent(hass, "plan/save")).toEqual([expect.objectContaining({ repeat, date: FRIDAY })]);
      expect(snack(card)).toBe(said);
    });
});

describe("a repeat's delete", () => {
  it("disables its button while it goes, sends once, and ends on the receipt", async () => {
    const holds: Held[] = [];
    const { card, hass } = await presence({
      commands: commands({ "aula_connect/plan/repeat/delete": held(holds) }),
    });
    await openDelete(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .kg-delete");
    await flush(card);
    expect(find(card, "dialog .kg-delete").disabled).toBe(true);
    expect(windowText(card)).toContain("Sletter Idas gentagelse");
    find(card, "dialog .kg-delete").click();
    await flush(card);
    present(holds[0]).resolve({ after_error: false });
    await flush(card);
    clean(frames.stop());
    expect(sent(hass, "plan/repeat/delete")).toHaveLength(1);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
  });

  for (const [mode, end] of [
    ["after", "Aula svarede med en fejl, men gentagelsen er slettet."],
    ["not_done", "Gentagelsen blev ikke slettet."],
    [
      "home_assistant_error",
      "Gentagelsen blev ikke slettet: Aula kunne ikke nås, så intet blev sendt.",
    ],
    ["unknown", "Aula svarede med en fejl, men gentagelsen er slettet."],
    ["lost", "Idas gentagelse er slettet fra torsdag 29. okt."],
  ] as const)
    it(`says a delete answered ${mode} where it was asked`, async () => {
      const link: { hass?: FakeHass } = {};
      const { card, hass } = await presence({
        commands: commands({
          "aula_connect/plan/repeat/delete": () => {
            if (mode === "after") return { after_error: true };
            if (mode === "unknown") throw failing("outcome_unknown", { unsettled_id: "u-own" });
            if (mode === "lost") {
              present(link.hass).connection.emit("disconnected");
              throw lostCommand();
            }
            throw failing(mode);
          },
          "aula_connect/unsettled/check": () => ({ result: "done", found: {} }),
        }),
      });
      link.hass = hass;
      await openDelete(card);
      const frames = recordFrames(card);
      await tap(card, "dialog .kg-delete");
      await flush(card);
      if (mode === "lost") {
        hass.connection.emit("ready");
        await flush(card);
      }
      if (mode === "unknown" || mode === "lost") {
        await tap(card, "dialog .check-again button", "Tjek igen");
        await flush(card);
      }
      clean(frames.stop());
      expect(sent(hass, "plan/repeat/delete")).toHaveLength(1);
      expect(windowText(card)).toContain(end);
    });
});

describe("the sheet closed while it saves", () => {
  it("goes on saving, says so, and says the outcome once done", async () => {
    const holds: Held[] = [];
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({ "aula_connect/plan/save": held(holds) }),
    });
    await openIda(card);
    await tap(card, "dialog .kg-save");
    await flush(card);
    await tap(card, "dialog .kg-done");
    await flush(card);
    expect(all(card, "dialog")).toHaveLength(0);
    expect(snack(card)).toBe("Gemmer stadig for Ida (1 af 1)…");
    present(holds[0]).resolve({ after_error: false });
    await flush(card);
    expect(sent(hass, "plan/save")).toHaveLength(1);
    expect(snack(card)).toBe("Gemt for Ida i dag.");
  });

  it("reopens on what was written after a failure, offering it again", async () => {
    const holds: Held[] = [];
    const { card } = await presence({
      config: { children: [1001] },
      commands: commands({ "aula_connect/plan/save": held(holds) }),
    });
    await openIda(card);
    await tap(card, "dialog .kg-save");
    await flush(card);
    await tap(card, "dialog .kg-done");
    present(holds[0]).reject(failing("home_assistant_error"));
    await flush(card);
    expect(snack(card)).toBe("Ikke gemt for Ida i dag");
    await tap(card, row(1001, TODAY));
    await flush(card);
    expect(windowText(card)).toContain("Idas tider i dag er ikke gemt. Arket viser det, du skrev.");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem igen i dag"]);
  });
});

describe("Ret flere tider", () => {
  it("opens the form again from the receipt, and saves anew once", async () => {
    const { card, hass } = await presence({ config: { children: [1001] } });
    await openIda(card);
    await tap(card, "dialog .kg-save");
    await flush(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .kg-again");
    await flush(card);
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem i dag"]);
    await write(card, "#kg-exit", "15:20");
    await tap(card, "dialog .kg-save");
    await flush(card);
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(badViews(views)).toEqual([]);
    expect(sent(hass, "plan/save").map((message) => message.exit)).toEqual(["15:10", "15:20"]);
  });
});

function listedPlan(id: string): ListedChange {
  return listed({
    id,
    command: "plan/save",
    children: [1001],
    about: { from: TODAY, to: TODAY, repeat: "never" },
  });
}
