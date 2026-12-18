import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child, PackChange, PackItem, WeekData } from "../../src/core/types.ts";
import { lostCommand, present, sendingOffContract, wsError, type FakeHass } from "../fake-hass.ts";
import { all, mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, packChange, packItem } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";

const OVERVIEW = "aula-connect-overview-card";
const WEEK = "aula-connect-week-card";
const THURSDAY = "2026-10-29";
const ADD = "aula_connect/pack/changes/add";
const DELETE = "aula_connect/pack/change/delete";

const PACK: readonly PackItem[] = [
  packItem("Idrætstaske", {
    subject: "IDR",
    contents: [
      { name: "Håndklæde", icon: null },
      { name: "Indesko", icon: null },
    ],
  }),
  packItem("Badetøj", { subject: "IDR" }),
];
const CHANGES: readonly PackChange[] = [
  packChange("c1", { from: THURSDAY, to: THURSDAY }),
  packChange("c2", {
    from: "2026-10-01",
    to: null,
    kind: "add",
    where: { kind: "subject", name: "IDR" },
    thing: "Idrætstaske",
    replaces: null,
    author: null,
  }),
];

function packed(child: Child): WeekData {
  return {
    ...scenarioNamed("thu-1000").data(child),
    ...(child.child_id === 1001 ? { pack: { [THURSDAY]: [...PACK] }, changes: [...CHANGES] } : {}),
    things: [
      { name: "Idrætstaske", icon: "mdi:bag-personal" },
      { name: "Madpakke", icon: null },
    ],
  };
}

type Answer = (message: Record<string, unknown>) => unknown;

function options(commands: Record<string, Answer>, more: Partial<MountOptions> = {}): MountOptions {
  return {
    week: packed,
    commands: {
      [ADD]: () => ({ changes: [] }),
      [DELETE]: () => null,
      ...commands,
    },
    ...more,
  };
}

function sent(hass: FakeHass, kind: string): Record<string, unknown>[] {
  return hass.callWS.mock.calls.map(([message]) => message).filter((m) => m.type === kind);
}

/** What no view may show: a value not filled in, or a raw translation key. */
function broken(views: readonly string[]): string[] {
  return views.filter(
    (view) =>
      /\bundefined\b|\bnull\b|\bNaN\b|\[object/.test(view) ||
      /\b(pack|action|week|close|cancel)[A-Z][A-Za-z]+\b/.test(view),
  );
}

function clean(views: readonly string[]): void {
  expect(views.length).toBeGreaterThan(1);
  expect(flashes(views)).toEqual([]);
  expect(blanks(views)).toEqual([]);
  expect(broken(views)).toEqual([]);
}

/** A command answered only when the test lets it. */
function held(): {
  answer: Answer;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
  count: () => number;
} {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  let count = 0;
  return {
    answer: () => {
      count += 1;
      return new Promise((ok, fail) => {
        resolve = ok;
        reject = fail;
      });
    },
    resolve: (value) => {
      resolve(value);
    },
    reject: (error) => {
      reject(error);
    },
    count: () => count,
  };
}

/** Swaps Badetøj for Madpakke in the window, opened at the day, the window's language aside. */
async function replaceBadetoj(card: Card): Promise<void> {
  await tap(card, ".nx-pack .nx-pack-head .nx-action");
  await tap(card, 'dialog .pack-out[data-pick="out|badetøj"]');
  await tap(card, "dialog .pack-swap");
  await tap(card, "dialog .choices .choice", "Madpakke");
  await tap(card, "dialog .pack-pick-done");
}

const TWO = (): Child[] => [present(CHILDREN[0]), { ...present(CHILDREN[1]), entry_id: "entry-b" }];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/aula");
});

afterEach(async () => {
  unmountAll();
  forget();
  window.localStorage.clear();
  reloadSelection();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await new Promise((resolve) => setImmediate(resolve));
});

describe("Gem of a change of what is brought, while it runs", () => {
  it("answered at once, goes from the form to saved without flashing back", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({}));
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    clean(frames.stop());
    expect(sent(hass, ADD)).toHaveLength(1);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("answered slowly, says it saves, sends once on a second tap, then says it is saved", async () => {
    const slow = held();
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ [ADD]: slow.answer }));
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    const button = find(card, "dialog .filled-button");
    expect(button.textContent.trim()).toBe("Gemmer…");
    expect(button.disabled).toBe(true);
    button.click();
    await settled(card);
    expect(slow.count()).toBe(1);
    expect(
      all(card, "dialog .pack-line button, dialog .pack-add-line, dialog .pack-lesson").every(
        (element) => (element as HTMLButtonElement).disabled,
      ),
    ).toBe(true);
    slow.resolve({ changes: [] });
    await settled(card);
    clean(frames.stop());
    expect(sent(hass, ADD)).toHaveLength(1);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it.each([
    ["home_assistant_error", "Aula Connect kunne ikke gemme"],
    ["not_allowed", "Aula Connects indstillinger tillader ikke dette"],
    ["not_found", "Aula Connect kender ikke"],
    ["invalid_format", "bad field"],
    ["not_supported", "Aula Connect kunne ikke gemme"],
    ["not_done", "Aula Connect kunne ikke gemme"],
  ])("refused slowly with %s, says why and offers Gem again", async (code, words) => {
    const slow = held();
    let refuse = true;
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        [ADD]: (message) => (refuse ? slow.answer(message) : Promise.resolve({ changes: [] })),
      }),
    );
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    slow.reject(wsError(code, "bad field"));
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    expect(blanks(views)).toEqual([]);
    expect(broken(views)).toEqual([]);
    expect(texts(card, "dialog .alert").join(" ")).toContain(words);
    const button = find(card, "dialog .filled-button");
    expect(button.disabled).toBe(false);
    expect(button.textContent.trim()).toBe("Gem 1 ændring");
    refuse = false;
    await tap(card, "dialog .filled-button");
    expect(sent(hass, ADD)).toHaveLength(2);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("answered unknown, says it may be saved, and sends the very same change again on a tap", async () => {
    let first = true;
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        [ADD]: () => {
          if (!first) return { changes: [] };
          first = false;
          throw Object.assign(wsError("outcome_unknown", "x"), {
            translation_placeholders: { unsettled_id: "u1" },
          });
        },
      }),
    );
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    expect(texts(card, "dialog .alert")[0]).toContain("Svaret kom ikke tilbage");
    await tap(card, "dialog .filled-button");
    clean(frames.stop());
    const [a, b] = sent(hass, ADD);
    expect(b).toEqual(a);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("its answer lost slowly, says so, and once sent again says saved, without flashing", async () => {
    const slow = held();
    let lose = true;
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        [ADD]: (message) => (lose ? slow.answer(message) : { changes: [] }),
      }),
    );
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    slow.reject(lostCommand());
    await settled(card);
    expect(texts(card, "dialog .alert")[0]).toContain("Svaret kom ikke tilbage");
    lose = false;
    await tap(card, "dialog .filled-button");
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(broken(views)).toEqual([]);
    expect(sent(hass, ADD)).toHaveLength(2);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("for two entries, the second slow and refused, says saved for one, and sends only the other again", async () => {
    const slow = held();
    let refuse = true;
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options(
        {
          [ADD]: (message) =>
            message.entry_id === "entry-b" && refuse ? slow.answer(message) : { changes: [] },
        },
        { children: TWO() },
      ),
    );
    await replaceBadetoj(card);
    await tap(card, '[aria-labelledby="pack-for"] .choice', "Oskar");
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    expect(find(card, "dialog .filled-button").disabled).toBe(true);
    slow.reject(wsError("home_assistant_error", "x"));
    await settled(card);
    expect(texts(card, "dialog .info-line")).toContain("Gemt for Ida.");
    refuse = false;
    await tap(card, "dialog .filled-button");
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(broken(views)).toEqual([]);
    expect(sent(hass, ADD).map((m) => m.entry_id)).toEqual(["entry-a", "entry-b", "entry-b"]);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("closed by Luk while it saves and opened anew, is a fresh form with a new request", async () => {
    const slow = held();
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ [ADD]: slow.answer }));
    await replaceBadetoj(card);
    await tap(card, "dialog .filled-button");
    await tap(card, "dialog .text-button", "Luk");
    expect(windowText(card)).toBe("");
    slow.resolve({ changes: [] });
    await settled(card);
    expect(windowText(card)).toBe("");
    await tap(card, ".nx-pack .nx-pack-head .nx-action");
    expect(windowText(card)).not.toContain("Ændringen er gemt.");
    expect(find(card, "dialog .filled-button").textContent.trim()).toBe("Gem");
    expect(sent(hass, ADD)).toHaveLength(1);
  });

  it("in English, says every step in English", async () => {
    const slow = held();
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ [ADD]: slow.answer }, { language: "en" }),
    );
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    expect(find(card, "dialog .filled-button").textContent.trim()).toBe("Saving…");
    slow.reject(wsError("home_assistant_error", "x"));
    await settled(card);
    const views = frames.stop();
    expect(broken(views)).toEqual([]);
    const alertText = texts(card, "dialog .alert").join(" ");
    expect(alertText).not.toMatch(/ikke|kunne|gemme/);
    expect(alertText.length).toBeGreaterThan(0);
  });
});

describe("Slet of a change of what is brought, while it runs", () => {
  async function openThing(card: Card): Promise<void> {
    await tap(card, ".nx-pack .nx-chip-more");
  }

  it("answered at once, leaves the change out without the window standing empty", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({}));
    await openThing(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .pack-delete");
    clean(frames.stop());
    expect(sent(hass, DELETE)).toHaveLength(1);
    expect(texts(card, "dialog .pack-change-title")).toEqual(["Også Idrætstaske til Idræt"]);
  });

  it("answered slowly, is disabled meanwhile and sends once on a second tap", async () => {
    const slow = held();
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ [DELETE]: slow.answer }));
    await openThing(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .pack-delete");
    const button = find(card, "dialog .pack-delete");
    expect(button.disabled).toBe(true);
    button.click();
    await settled(card);
    expect(slow.count()).toBe(1);
    slow.resolve(null);
    await settled(card);
    clean(frames.stop());
    expect(sent(hass, DELETE)).toHaveLength(1);
    expect(texts(card, "dialog .pack-change-title")).toEqual(["Også Idrætstaske til Idræt"]);
  });

  it.each([
    ["home_assistant_error", "kunne ikke slette"],
    ["not_allowed", "tillader ikke"],
    ["not_found", "kender ikke"],
    ["invalid_format", "bad"],
  ])("refused slowly with %s, says why beside it and offers Slet again", async (code, words) => {
    sendingOffContract();
    const slow = held();
    let refuse = true;
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ [DELETE]: (m) => (refuse ? slow.answer(m) : null) }),
    );
    await openThing(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .pack-delete");
    slow.reject(wsError(code, "bad"));
    await settled(card);
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(broken(views)).toEqual([]);
    expect(texts(card, "dialog .pack-change .alert").join(" ")).toContain(words);
    expect(find(card, "dialog .pack-delete").disabled).toBe(false);
    refuse = false;
    await tap(card, "dialog .pack-delete");
    expect(sent(hass, DELETE)).toHaveLength(2);
    expect(texts(card, "dialog .pack-change-title")).toEqual(["Også Idrætstaske til Idræt"]);
  });

  it("names what it deletes in its label", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({}));
    await openThing(card);
    const labels = all(card, "dialog .pack-delete").map((b) => b.getAttribute("aria-label"));
    expect(labels[0]).toMatch(/^Slet: .+/);
    expect(broken(labels.map(String))).toEqual([]);
  });

  it("closed while it deletes and opened anew, shows the delete done", async () => {
    const slow = held();
    const { card } = await mount(OVERVIEW, "thu-1000", options({ [DELETE]: slow.answer }));
    await openThing(card);
    await tap(card, "dialog .pack-delete");
    await tap(card, "dialog .detail-close");
    slow.resolve(null);
    await settled(card);
    await openThing(card);
    expect(texts(card, "dialog .pack-change-title")).toEqual(["Også Idrætstaske til Idræt"]);
  });
});

describe("the week's changes and browsing", () => {
  it("deletes a change from the week's list once, and leaves it out of both weeks", async () => {
    const slow = held();
    const { card, hass } = await mount(
      WEEK,
      "thu-1010",
      options({ [DELETE]: slow.answer }, { config: { children: [1001] } }),
    );
    const frames = recordFrames(card, (c) => texts(c, ".week-changes").join("|"));
    await tap(card, ".week-section:last-of-type .week-changes .pack-delete");
    expect(
      all(card, ".week-changes .pack-delete").filter((b) => (b as HTMLButtonElement).disabled),
    ).toHaveLength(2);
    slow.resolve(null);
    await settled(card);
    const views = frames.stop();
    expect(broken(views)).toEqual([]);
    expect(sent(hass, DELETE)).toHaveLength(1);
    expect(texts(card, ".week-changes .pack-change-title")).toEqual([
      "Indesko i stedet for Sko i Idrætstaske",
    ]);
  });

  it("browses to the next week and back without a broken view", async () => {
    const { card } = await mount(WEEK, "thu-1010", options({}, { config: { children: [1001] } }));
    const frames = recordFrames(card, (c) => texts(c, ".week-nav, .week-section h3").join("|"));
    await tap(card, ".week-nav .nav-step", "");
    const next = all(card, ".week-nav .nav-step").at(-1) as HTMLButtonElement;
    next.click();
    await settled(card);
    next.click();
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    expect(broken(views)).toEqual([]);
    expect(root(card).querySelector(".week-nav .nav-today")).not.toBeNull();
    await tap(card, ".week-nav .nav-today");
    expect(root(card).querySelector(".week-nav .nav-today")).toBeNull();
  });
});

describe("Gem while the week changes under it", () => {
  function weekOf(hass: FakeHass): { callback: (data: unknown) => void } {
    return present(
      hass.connection.subscriptions.find(
        (item) =>
          item.message.type === "aula_connect/week/subscribe" && item.message.child_id === 1001,
      ),
    );
  }

  it("shows no form again when the week sends the change before Gem is answered", async () => {
    const slow = held();
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({ [ADD]: slow.answer }));
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    const ida = present(CHILDREN[0]);
    weekOf(hass).callback({
      ...packed(ida),
      pack: {
        [THURSDAY]: [present(PACK[0]), packItem("Madpakke", { subject: "IDR", changed: true })],
      },
      changes: [
        ...CHANGES,
        packChange("new", {
          from: THURSDAY,
          to: THURSDAY,
          kind: "replace",
          where: { kind: "subject", name: "IDR" },
          thing: "Madpakke",
          replaces: "Badetøj",
        }),
      ],
    });
    await settled(card);
    slow.resolve({ changes: [] });
    await settled(card);
    clean(frames.stop());
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("its answer lost as the connection goes, waits for it, then saves once more on a tap", async () => {
    const slow = held();
    let lose = true;
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ [ADD]: (m) => (lose ? slow.answer(m) : { changes: [] }) }),
    );
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    hass.connection.emit("disconnected");
    slow.reject(lostCommand());
    await settled(card);
    expect(windowText(card)).toContain("Kan ændres, når forbindelsen er tilbage.");
    hass.connection.emit("ready");
    await settled(card);
    lose = false;
    await tap(card, "dialog .filled-button");
    const views = frames.stop();
    expect(blanks(views)).toEqual([]);
    expect(broken(views)).toEqual([]);
    expect(sent(hass, ADD)).toHaveLength(2);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });
});

describe("a window of what is brought, typed into", () => {
  it("keeps what was typed while the week sends new data", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options({}));
    await tap(card, ".nx-pack .nx-pack-head .nx-action");
    await tap(card, 'dialog .pack-out[data-pick="out|badetøj"]');
    await tap(card, "dialog .pack-swap");
    await type(card, "dialog .pack-name", "Svømmebriller");
    const week = present(
      hass.connection.subscriptions.find(
        (item) =>
          item.message.type === "aula_connect/week/subscribe" && item.message.child_id === 1001,
      ),
    );
    week.callback({ ...packed(present(CHILDREN[0])), changes: [] });
    await settled(card);
    expect(
      find<HTMLInputElement>(card, "dialog .pack-name", undefined, HTMLInputElement).value,
    ).toBe("Svømmebriller");
    await tap(card, "dialog .pack-pick-done");
    expect(texts(card, "dialog .pack-summary li")).toEqual([
      "Svømmebriller i stedet for Badetøj til Idræt",
    ]);
  });
});
describe("more answers", () => {
  it("an add answered after_error, is said saved", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ [ADD]: () => ({ changes: [], after_error: true }) }),
    );
    await replaceBadetoj(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button");
    clean(frames.stop());
    expect(sent(hass, ADD)).toHaveLength(1);
    expect(windowText(card)).toContain("Ændringen er gemt.");
  });

  it("a delete answered unknown says it may delete again, and deletes again on a tap", async () => {
    sendingOffContract();
    let first = true;
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        [DELETE]: () => {
          if (!first) return null;
          first = false;
          throw wsError("outcome_unknown", "x");
        },
      }),
    );
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-delete");
    expect(texts(card, "dialog .pack-change .alert")[0]).toContain("Svaret kom ikke tilbage");
    await tap(card, "dialog .pack-delete");
    expect(sent(hass, DELETE)).toHaveLength(2);
    expect(texts(card, "dialog .pack-change-title")).toEqual(["Også Idrætstaske til Idræt"]);
  });

  it("a delete refused in English is said in English", async () => {
    sendingOffContract();
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options(
        {
          [DELETE]: () => {
            throw wsError("home_assistant_error", "x");
          },
        },
        { language: "en" },
      ),
    );
    await tap(card, ".nx-pack .nx-chip-more");
    await tap(card, "dialog .pack-delete");
    const said = texts(card, "dialog .pack-change .alert").join(" ");
    expect(said.length).toBeGreaterThan(0);
    expect(said).not.toMatch(/kunne|slette|ikke/);
  });

  it("keeps the focus in the window once Slet is answered", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({}));
    await tap(card, ".nx-pack .nx-chip-more");
    const button = find(card, "dialog .pack-delete");
    button.focus();
    button.click();
    await settled(card);
    await vi.advanceTimersByTimeAsync(10);
    const active = root(card).activeElement;
    expect(active?.closest("dialog") ?? null).not.toBeNull();
  });

  it("while the next week is read, shows no broken view, then that week", async () => {
    const NEXT = "2026-11-02";
    const { card, hass } = await mount(
      WEEK,
      "thu-1010",
      options(
        {},
        {
          config: { children: [1001] },
          week: (child, start) => (start >= NEXT ? undefined : packed(child)),
        },
      ),
    );
    const frames = recordFrames(card, (c) =>
      (root(c).querySelector(".body")?.textContent ?? "").replace(/\\s+/g, " ").trim(),
    );
    const next = all(card, ".week-nav .nav-step").at(-1) as HTMLButtonElement;
    next.click();
    await settled(card);
    next.click();
    await settled(card);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    expect(broken(views)).toEqual([]);
    expect(blanks(views)).toEqual([]);
    const subs = hass.connection.subscriptions.filter(
      (s) => s.message.type === "aula_connect/week/subscribe" && String(s.message.start) >= NEXT,
    );
    expect(subs.length).toBeGreaterThan(0);
  });
});
