import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import type { Child, ListedChange } from "../../src/core/types.ts";
import { lostCommand, present, wsError, type FakeHass } from "../fake-hass.ts";
import { listed } from "../fixtures/listed.ts";
import type { Card } from "../fixtures/mount.ts";
import { all } from "../fixtures/mount.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import {
  choose,
  commands,
  pickName,
  presence,
  row,
  sent,
  snack,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

type Answer = (message: Record<string, unknown>) => unknown;
interface Held {
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}
const ADD = "dialog .window-actions .filled-button";
const DELETE = "dialog .filled-button.danger";
const [IDA, OSKAR] = CHILDREN as [Child, Child];

const BAD = /\bundefined\b|\bnull\b|\bNaN\b|\[object|\bkg[A-Z]\w+|\b[a-z]+_[a-z_]+\b|\{[a-z_]+\}/;

function held(list: Held[]): () => Promise<unknown> {
  return () =>
    new Promise((resolve, reject) => {
      list.push({ resolve, reject });
    });
}

async function flush(card: Card): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await settled(card);
    await vi.advanceTimersByTimeAsync(0);
  }
}

function failing(code: string, placeholders?: Record<string, string>, key?: string): Error {
  return Object.assign(wsError(code, "Refused"), {
    ...(placeholders ? { translation_placeholders: placeholders } : {}),
    ...(key ? { translation_key: key } : {}),
  });
}

function clean(views: readonly string[]): void {
  expect(views.length).toBeGreaterThan(1);
  expect(flashes(views).filter((view) => view !== views[views.length - 1])).toEqual([]);
  expect(blanks(views)).toEqual([]);
  expect(views.filter((view) => BAD.test(view))).toEqual([]);
}

function disabled(card: Card, selector: string, label?: string): boolean {
  const button = find(card, selector, label);
  return button.disabled || button.getAttribute("aria-disabled") === "true";
}

type Flow = "add" | "delete";

async function openFlow(card: Card, flow: Flow): Promise<void> {
  if (flow === "add") {
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
  } else await tap(card, '[data-detail="pickup|Mormor Grethe"]');
}

const BUTTON = { add: ADD, delete: DELETE } as const;
const NAMED = { add: "Tilføj henteansvarlig", delete: "Slet henteansvarlig" } as const;
const COMMAND = { add: "pickup/create", delete: "pickup/delete" } as const;

async function run(
  flow: Flow,
  answer: Answer,
  extra: Record<string, Answer> = {},
  language?: string,
): Promise<{ card: Card; hass: FakeHass; views: readonly string[] }> {
  const { card, hass } = await presence({
    tab: "pickup",
    config: { children: [1001] },
    ...(language ? { language } : {}),
    commands: commands({
      "aula_connect/pickup/delete": () => ({ after_error: false }),
      [`aula_connect/${COMMAND[flow]}`]: answer,
      ...extra,
    }),
  });
  await openFlow(card, flow);
  const frames = recordFrames(card);
  await tap(card, BUTTON[flow]);
  await flush(card);
  return { card, hass, views: frames.stop() };
}

for (const flow of ["add", "delete"] as const) {
  const button = BUTTON[flow];
  const done = flow === "add" ? "Moster Ane er tilføjet." : "Mormor Grethe er slettet.";

  describe(`Henteansvarlige's ${flow} window`, () => {
    it("says it is done, through one send, its one button naming what it does", async () => {
      const { card, hass, views } = await run(flow, () => ({ after_error: false }));
      clean(views);
      expect(views[0]).toContain(NAMED[flow]);
      expect(windowText(card)).toContain(done);
      expect(sent(hass, COMMAND[flow])).toHaveLength(1);
    });

    it("says it is done where Aula answered with an error", async () => {
      const { card, views } = await run(flow, () => ({ after_error: true }));
      clean(views);
      expect(windowText(card)).toContain(
        `Aula svarede med en fejl, men ${done.replace(/\.$/, "")}.`,
      );
    });

    it("waits on a slow answer with one send, a second tap sending nothing", async () => {
      const holds: Held[] = [];
      const { card, hass } = await presence({
        tab: "pickup",
        config: { children: [1001] },
        commands: commands({
          "aula_connect/pickup/delete": () => ({ after_error: false }),
          [`aula_connect/${COMMAND[flow]}`]: held(holds),
        }),
      });
      await openFlow(card, flow);
      const frames = recordFrames(card);
      await tap(card, button);
      await flush(card);
      expect(windowText(card)).toContain("Sender til Aula…");
      expect(disabled(card, button)).toBe(true);
      await tap(card, button);
      await flush(card);
      expect(sent(hass, COMMAND[flow])).toHaveLength(1);
      present(holds[0]).resolve({ after_error: false });
      await flush(card);
      clean(frames.stop());
      expect(windowText(card)).toContain(done);
      expect(sent(hass, COMMAND[flow])).toHaveLength(1);
    });

    for (const [code, said] of [
      ["home_assistant_error", "Det kunne ikke gøres i Aula lige nu. Prøv igen senere."],
      ["not_allowed", "Aula Connects indstillinger tillader ikke dette."],
      ["not_found", "Aula Connects login er ikke indlæst lige nu."],
      ["not_done", "Aula svarede med en fejl, og det blev ikke gjort."],
    ] as const)
      it(`offers it again where it is refused with ${code}`, async () => {
        const { card, hass, views } = await run(flow, () => {
          throw failing(code);
        });
        clean(views);
        expect(windowText(card)).toContain(said);
        expect(texts(card, button)).toEqual([NAMED[flow]]);
        expect(disabled(card, button)).toBe(false);
        await tap(card, button);
        await flush(card);
        expect(sent(hass, COMMAND[flow])).toHaveLength(2);
      });

    it("offers it again where Aula Connect could not note it", async () => {
      const { card, views } = await run(flow, () => {
        throw failing("not_sent", undefined, "not_written");
      });
      clean(views);
      expect(windowText(card)).toContain(
        "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen.",
      );
      expect(disabled(card, button)).toBe(false);
    });

    for (const [result, end] of [
      ["done", done],
      ["not_done", "Aula svarede med en fejl, og det blev ikke gjort."],
    ] as const)
      it(`holds it where Aula did not answer, not offered again, until Tjek igen finds it ${result}`, async () => {
        const { card, hass, views } = await run(
          flow,
          () => {
            throw failing("outcome_unknown", { unsettled_id: "u-own" });
          },
          { "aula_connect/unsettled/check": () => ({ result, found: {} }) },
        );
        clean(views);
        expect(windowText(card)).toContain(
          "Aula svarer ikke lige nu, så vi kan ikke se, om det gik igennem.",
        );
        expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
        expect(disabled(card, button)).toBe(true);
        await tap(card, button);
        await flush(card);
        expect(sent(hass, COMMAND[flow])).toHaveLength(1);
        const frames = recordFrames(card);
        await tap(card, "dialog .check-again button", "Tjek igen");
        await flush(card);
        clean([views[views.length - 1] ?? "", ...frames.stop()]);
        expect(windowText(card)).toContain(end);
        expect(sent(hass, "unsettled/check")).toEqual([
          { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
        ]);
        expect(sent(hass, COMMAND[flow])).toHaveLength(1);
        if (result === "not_done") expect(disabled(card, button)).toBe(false);
        else expect(texts(card, "dialog button")).toContain("Færdig");
      });

    it("holds it as the same change not settled, never as failed nor offered again", async () => {
      const { card, hass } = await presence({
        tab: "pickup",
        config: { children: [1001] },
        commands: commands({
          "aula_connect/pickup/delete": () => ({ after_error: false }),
          [`aula_connect/${COMMAND[flow]}`]: () => {
            throw failing("unsettled", { unsettled_id: "u-same", same: "true" });
          },
        }),
      });
      hass.connection.unsettled.push(listedName(flow, "u-same"));
      hass.connection.listUnsettled();
      await openFlow(card, flow);
      const frames = recordFrames(card);
      await tap(card, button);
      await flush(card);
      clean(frames.stop());
      expect(windowText(card)).toContain(
        "Den samme ændring er sendt før, og det kan endnu ikke ses, om den gik igennem.",
      );
      expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
      expect(texts(card, "dialog .alert.error")).toEqual([]);
      expect(disabled(card, button)).toBe(true);
      await tap(card, button);
      await flush(card);
      expect(sent(hass, COMMAND[flow])).toHaveLength(1);
    });

    it("holds one whose answer the connection lost, and reads it back once connected", async () => {
      const link: { hass?: FakeHass } = {};
      const { card, hass } = await presence({
        tab: "pickup",
        config: { children: [1001] },
        commands: commands({
          "aula_connect/pickup/delete": () => ({ after_error: false }),
          [`aula_connect/${COMMAND[flow]}`]: () => {
            present(link.hass).connection.emit("disconnected");
            throw lostCommand();
          },
        }),
      });
      link.hass = hass;
      await openFlow(card, flow);
      const frames = recordFrames(card);
      await tap(card, button);
      await flush(card);
      expect(windowText(card)).toContain("Forbindelsen til Home Assistant blev afbrudt");
      hass.connection.connected = true;
      hass.connection.emit("ready");
      await flush(card);
      clean(frames.stop());
      expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
      expect(disabled(card, button)).toBe(true);
      await tap(card, button);
      await flush(card);
      expect(sent(hass, COMMAND[flow])).toHaveLength(1);
    });

    it("shows the window anew when it is closed while sending and opened again", async () => {
      const holds: Held[] = [];
      const { card, hass } = await presence({
        tab: "pickup",
        config: { children: [1001] },
        commands: commands({
          "aula_connect/pickup/delete": () => ({ after_error: false }),
          [`aula_connect/${COMMAND[flow]}`]: held(holds),
        }),
      });
      await openFlow(card, flow);
      await tap(card, button);
      await flush(card);
      find(card, "dialog", undefined, HTMLElement).dispatchEvent(new Event("close"));
      await flush(card);
      present(holds[0]).resolve({ after_error: false });
      await flush(card);
      if (flow === "add") await tap(card, ".window-actions .filled-button");
      else if (all(card, '[data-detail="pickup|Mormor Grethe"]').length > 0)
        await tap(card, '[data-detail="pickup|Mormor Grethe"]');
      expect(windowText(card)).not.toMatch(/Sender til Aula|Tjek igen|tilføjet\.|slettet\./);
      expect(sent(hass, COMMAND[flow])).toHaveLength(1);
    });

    it("says it in English", async () => {
      const { card, views } = await run(
        flow,
        () => {
          throw failing("outcome_unknown", { unsettled_id: "u-own" });
        },
        {},
        "en",
      );
      clean(views);
      expect(windowText(card)).not.toMatch(/ og | ikke |Tjek|Annullér|henteansvarlig/);
    });
  });
}

function listedName(flow: Flow, id: string): ListedChange {
  return listed({
    id,
    command: COMMAND[flow],
    children: [1001],
    title: flow === "add" ? "Moster Ane" : "Mormor Grethe",
  });
}

describe("two entries' add, one refused", () => {
  it("says the one added, and offers the other again by its child alone", async () => {
    const children = [IDA, { ...OSKAR, entry_id: "entry-b", guardian: "Peter Testesen" }];
    const { card, hass } = await presence({
      tab: "pickup",
      children,
      commands: commands({
        "aula_connect/pickup/create": (message) => {
          if (message.entry_id === "entry-b")
            throw failing("outcome_unknown", { unsettled_id: "u-b" });
          return { after_error: false };
        },
        "aula_connect/unsettled/check": () => ({ result: "not_done", found: {} }),
      }),
    });
    await tap(card, ".window-actions .filled-button");
    await type(card, "dialog .pickup-name", "Moster Ane");
    const frames = recordFrames(card);
    await tap(card, ADD);
    await flush(card);
    const views = frames.stop();
    clean(views);
    expect(sent(hass, "pickup/create")).toHaveLength(2);
    expect(windowText(card)).toContain("Tilføjet for Ida.");
    await tap(card, "dialog .check-again button", "Tjek igen");
    await flush(card);
    expect(windowText(card)).toContain("Tilføjet for Ida.");
    expect(windowText(card)).toContain("Aula svarede med en fejl, og det blev ikke gjort.");
    expect(disabled(card, ADD)).toBe(false);
    expect(find(card, "dialog .face-choice", "Ida").disabled).toBe(true);
  });
});

async function planWithName(
  answers: Record<string, Answer>,
): Promise<{ card: Card; hass: FakeHass; views: readonly string[] }> {
  const { card, hass } = await presence({
    config: { children: [1001] },
    commands: commands(answers),
  });
  await tap(card, row(1001, TODAY));
  await choose(card, "Hentes af");
  await pickName(card, "Faster Ruth");
  if (root(card).querySelector("dialog #kg-exit")) await write(card, "#kg-exit", "15:00");
  const frames = recordFrames(card);
  await tap(card, "dialog .kg-save");
  await flush(card);
  return { card, hass, views: frames.stop() };
}

describe("a day's plan naming a new name", () => {
  it("adds the name, then saves the times, each once", async () => {
    const { card, hass, views } = await planWithName({});
    clean(views);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(1);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(snack(card)).toBe("Gemt for Ida i dag.");
  });

  it("waits for a slow add before it saves the times", async () => {
    const holds: Held[] = [];
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/create": held(holds) }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Hentes af");
    await pickName(card, "Faster Ruth");
    await write(card, "#kg-exit", "15:00");
    const frames = recordFrames(card);
    await tap(card, "dialog .kg-save");
    await flush(card);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(all(card, "dialog .kg-save")).toHaveLength(0);
    present(holds[0]).resolve({ after_error: false });
    await flush(card);
    clean(frames.stop());
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toHaveLength(1);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
  });

  for (const [code, said] of [
    [
      "home_assistant_error",
      "Faster Ruth kunne ikke tilføjes for Ida: Aula kunne ikke nås, så intet blev sendt.",
    ],
    ["not_done", "Faster Ruth blev ikke tilføjet for Ida. Ingen tider er sendt."],
  ] as const)
    it(`sends no times where the add is refused with ${code}, and offers both again`, async () => {
      const { card, hass, views } = await planWithName({
        "aula_connect/pickup/create": () => {
          throw failing(code);
        },
      });
      clean(views);
      expect(windowText(card)).toContain(said);
      expect(sent(hass, "plan/save")).toEqual([]);
      expect(texts(card, "dialog .kg-save")).toEqual(["Gem igen i dag"]);
      expect(disabled(card, "dialog .kg-save")).toBe(false);
      expect(snack(card)).toBe("Ikke gemt for Ida i dag");
    });

  it("holds the times while the add is not known, until Tjek igen finds it not done", async () => {
    const { card, hass, views } = await planWithName({
      "aula_connect/pickup/create": () => {
        throw failing("outcome_unknown", { unsettled_id: "u-own" });
      },
      "aula_connect/unsettled/check": () => ({ result: "not_done", found: {} }),
    });
    clean(views);
    expect(windowText(card)).toContain("Det kan ikke ses, om Faster Ruth blev tilføjet for Ida.");
    expect(disabled(card, "dialog .kg-save")).toBe(true);
    await tap(card, "dialog .kg-save");
    await flush(card);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(windowText(card)).toContain(
      "Kan gemmes, når det er tjekket, om Faster Ruth blev tilføjet.",
    );
    await tap(card, "dialog .check-again button", "Tjek igen");
    await flush(card);
    expect(windowText(card)).toContain("Faster Ruth blev ikke tilføjet for Ida.");
    expect(disabled(card, "dialog .kg-save")).toBe(false);
  });

  for (const [code, said] of [
    [
      "home_assistant_error",
      "Ikke gemt for Ida: Aula kunne ikke nås, så Idas tider blev ikke sendt.",
    ],
    ["not_done", "Idas tider er ikke gemt. Aula har dagen, som den var."],
  ] as const)
    it(`says the name added and the times not, where the save is refused with ${code}, adding it once`, async () => {
      const { card, hass, views } = await planWithName({
        "aula_connect/plan/save": () => {
          throw failing(code);
        },
      });
      clean(views);
      expect(windowText(card)).toContain("Faster Ruth er tilføjet som henteansvarlig for Ida.");
      expect(windowText(card)).toContain(said);
      await tap(card, "dialog .kg-save");
      await flush(card);
      expect(sent(hass, "pickup/create")).toHaveLength(1);
      expect(sent(hass, "plan/save")).toHaveLength(2);
    });

  it("says the name added and the times held where the save is not known", async () => {
    const { card, hass, views } = await planWithName({
      "aula_connect/plan/save": () => {
        throw failing("outcome_unknown", { unsettled_id: "u-own" });
      },
    });
    clean(views);
    expect(windowText(card)).toContain("Faster Ruth er tilføjet som henteansvarlig for Ida.");
    expect(windowText(card)).toContain("så det kan ikke ses, om Idas tider i dag blev gemt.");
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
  });

  it("says it in English", async () => {
    const { card } = await presence({
      language: "en",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/create": () => {
          throw failing("outcome_unknown", { unsettled_id: "u-own" });
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Collected by");
    await pickName(card, "Faster Ruth");
    await write(card, "#kg-exit", "15:00");
    await tap(card, "dialog .kg-save");
    await flush(card);
    expect(windowText(card)).toContain("It cannot be seen whether Faster Ruth was added for Ida.");
    expect(windowText(card)).not.toMatch(/ ikke | blev |Tjek igen|Gem igen/);
  });
});
