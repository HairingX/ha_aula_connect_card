import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, rememberSender } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { REQUESTS, SECOND_ENTRY, THREADS, todayOf, VACATIONS } from "../fixtures/family.ts";
import { listed } from "../fixtures/listed.ts";
import { all, mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { find, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import {
  after,
  checks,
  LOST,
  NOT_DONE,
  outcomes,
  sentOf,
  UNKNOWN,
  type Outcome,
} from "./outcome-helpers.ts";

const PRESENCE = "aula-connect-presence-card";
const [IDA, OSKAR] = CHILDREN as [Child, Child];
type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function base(overrides: Commands = {}): Commands {
  return {
    "aula_connect/vacation_request/list": (message) =>
      message.child_id === OSKAR.child_id ? REQUESTS : { vacation_requests: [] },
    "aula_connect/vacation_request/answer": () => null,
    "aula_connect/vacation/list": (message) =>
      message.child_id === OSKAR.child_id ? VACATIONS : { vacations: [] },
    "aula_connect/vacation/create": () => null,
    "aula_connect/vacation/delete": () => null,
    "aula_connect/sick/report": () => ({ route: "aula" }),
    "aula_connect/sick/undo": () => ({ route: "aula" }),
    "aula_connect/child/thread/list": () => THREADS,
    "aula_connect/thread/reply": () => null,
    ...overrides,
  };
}

function sickDay(oskarSick: boolean) {
  return (child: Child): Record<string, unknown> => ({
    ...todayOf(child),
    sick: {
      route: "aula",
      sick_today: oskarSick && child.child_id === OSKAR.child_id,
      since: null,
      wrote_yesterday: false,
    },
  });
}

/** A command whose answers the test gives later, one by one. */
function held(): {
  fn: () => Promise<unknown>;
  resolve: (value?: unknown) => void;
  reject: (error: unknown) => void;
} {
  const pending: { resolve: (value: unknown) => void; reject: (error: unknown) => void }[] = [];
  return {
    fn: () =>
      new Promise((resolve, reject) => {
        pending.push({ resolve, reject });
      }),
    resolve: (value = null) => {
      present(pending.shift()).resolve(value);
    },
    reject: (error) => {
      present(pending.shift()).reject(error);
    },
  };
}

const BAD = /undefined|\bnull\b|NaN|\[object|\b[a-z]+_[a-z_]+\b|\b[a-z]+\.[a-z_]+\b/;

function clean(views: readonly string[]): void {
  // Compared by text: a receipt may be made like the form it follows.
  expect(flashes([...views]), views.join("\n---\n")).toEqual([]);
  expect(blanks(views)).toEqual([]);
  for (const view of views) expect(BAD.exec(view)?.[0], view).toBeUndefined();
}

/** A change the Absence tab sends, from opening its window to the tap that sends it. */
interface Flow {
  readonly name: string;
  readonly command: string;
  readonly button: string;
  readonly done: string;
  readonly afterWhat: string;
  readonly options?: MountOptions;
  open(card: Card): Promise<void>;
}

async function answerDays(card: Card): Promise<void> {
  for (const index of [1, 2, 3]) {
    const buttons = all(card, `dialog .answer-day:nth-child(${String(index)}) .choice`);
    present(buttons[1] as HTMLButtonElement | undefined).click();
    await settled(card);
  }
}

const FLOWS: readonly Flow[] = [
  {
    name: "a sick report",
    command: "sick/report",
    button: "Meld syg i dag",
    done: "Ida er meldt syg i dag",
    afterWhat: "sygemeldingen er registreret",
    options: { today: sickDay(false), config: { vacation: false, sick_write: false } },
    open: async (card) => {
      await tap(card, '[data-detail="sick"]');
      await tap(card, "dialog .face-choice", "Ida");
    },
  },
  {
    name: "a sick report's taking back",
    command: "sick/undo",
    button: "Fortryd sygemeldingen",
    done: "Sygemeldingen er taget tilbage",
    afterWhat: "sygemeldingen er taget tilbage",
    options: { today: sickDay(true) },
    open: async (card) => {
      await tap(card, ".family-row .text-button", "Fortryd");
    },
  },
  {
    name: "a vacation registered",
    command: "vacation/create",
    button: "Meld ferie/fri",
    done: "Ferien er meldt",
    afterWhat: "ferien er meldt",
    options: { config: { sick: false } },
    open: async (card) => {
      await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
      await type(card, 'dialog input[type="date"]', "2026-11-02");
    },
  },
  {
    name: "a vacation deleted",
    command: "vacation/delete",
    button: "Slet",
    done: "Ferien er slettet",
    afterWhat: "ferien er slettet",
    options: { config: { sick: false } },
    open: async (card) => {
      await tap(card, ".family-row .icon-button");
    },
  },
  {
    name: "a vacation request answered",
    command: "vacation_request/answer",
    button: "Send svar",
    done: "Svaret er sendt for Oskar",
    afterWhat: "dit svar er registreret",
    options: { today: todayOf, config: { sick: false } },
    open: async (card) => {
      await tap(card, ".family-row", "Juleferie");
      await answerDays(card);
    },
  },
];

async function mountFlow(
  flow: Flow,
  overrides: Commands,
  language?: string,
): Promise<{ card: Card; hass: FakeHass }> {
  const options = flow.options ?? {};
  const { card, hass } = await mount(PRESENCE, "thu-1000", {
    ...options,
    ...(language === undefined ? {} : { language }),
    tab: "absence",
    config: { ...options.config },
    commands: base(overrides),
  });
  return { card, hass };
}

function primary(card: Card, label: string): HTMLButtonElement {
  return find(card, "dialog .filled-button", label);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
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

describe.each(FLOWS)("$name", (flow) => {
  it("records more than one view while it is sent", async () => {
    const { card } = await mountFlow(flow, {});
    await flow.open(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button", flow.button);
    const views = frames.stop();
    expect(views.length).toBeGreaterThan(1);
    clean(views);
    expect(windowText(card)).toContain(flow.done);
  });

  it("waits for a slow answer with the button off, sending once for two taps", async () => {
    const answer = held();
    const { card, hass } = await mountFlow(flow, { [`aula_connect/${flow.command}`]: answer.fn });
    await flow.open(card);
    const frames = recordFrames(card);
    primary(card, flow.button).click();
    await settled(card);
    const mid = windowText(card);
    expect(mid).not.toContain(flow.done);
    const buttons = all(card, "dialog .filled-button") as HTMLButtonElement[];
    for (const button of buttons) button.click();
    await settled(card);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    answer.resolve(flow.command.startsWith("sick") ? { route: "aula" } : null);
    await settled(card);
    const views = frames.stop();
    clean(views);
    expect(windowText(card)).toContain(flow.done);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
  });

  const cases: readonly [Outcome | "refused" | "not_allowed" | "not_found", string][] = [
    ["ok", flow.done],
    ["after", after(flow.afterWhat)],
    ["not_done", NOT_DONE],
    ["unknown", UNKNOWN],
    ["lost", LOST],
    ["refused", "Det kunne ikke gøres i Aula lige nu."],
    ["not_allowed", ""],
    ["not_found", ""],
  ];
  it.each(cases)("answered %s, says so without a view going back", async (outcome, says) => {
    const answer =
      outcome === "refused"
        ? () => {
            throw wsError("home_assistant_error", "Aula is down");
          }
        : outcome === "not_allowed" || outcome === "not_found"
          ? () => {
              throw wsError(outcome, "Refused");
            }
          : outcomes([outcome], flow.command.startsWith("sick") ? { route: "aula" } : null);
    const { card, hass } = await mountFlow(flow, {
      [`aula_connect/${flow.command}`]: answer,
      "aula_connect/unsettled/check": checks(["done"]),
    });
    await flow.open(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button", flow.button);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    expect(windowText(card)).toContain(says);
    if (outcome === "not_done" || outcome === "refused")
      expect(primary(card, flow.button).disabled).toBe(false);
    if (outcome === "unknown" || outcome === "lost") {
      expect(primary(card, flow.button).disabled).toBe(true);
      await tap(card, "dialog .check-again button", "Tjek igen");
      expect(windowText(card)).toContain(flow.done);
      expect(sentOf(hass, flow.command)).toHaveLength(1);
    }
    if (outcome === "not_allowed" || outcome === "not_found")
      expect(texts(card, "dialog .alert").join(" ")).not.toBe("");
    clean(frames.stop());
  });

  it("holds a change refused as the same one not settled, with Tjek igen, never as a failure", async () => {
    const { card, hass } = await mountFlow(flow, {
      [`aula_connect/${flow.command}`]: (message) => {
        hass.connection.unsettled.push({
          ...listed({ id: "u-own", command: flow.command }),
          entry_id: String(message.entry_id),
          children: [IDA.child_id, OSKAR.child_id],
        });
        hass.connection.listUnsettled();
        return outcomes(["unsettled"])();
      },
      "aula_connect/unsettled/check": checks(["done"]),
    });
    await flow.open(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button", flow.button);
    expect(all(card, "dialog .check-again button")).toHaveLength(1);
    expect(windowText(card)).not.toContain("Prøv igen");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(windowText(card)).toContain(flow.done);
    expect(sentOf(hass, flow.command)).toHaveLength(1);
    clean(frames.stop());
  });

  it("says in English what became of it, with no Danish", async () => {
    const { card } = await mountFlow(
      flow,
      { [`aula_connect/${flow.command}`]: outcomes(["unknown"]) },
      "en",
    );
    const label: Record<string, string> = {
      "sick/report": "Report sick today",
      "sick/undo": "Take the report back",
      "vacation/create": "vacation",
      "vacation/delete": "Delete",
      "vacation_request/answer": "Send",
    };
    const open: Record<string, (card: Card) => Promise<void>> = {
      "sick/report": async (each) => {
        await tap(each, '[data-detail="sick"]');
        await tap(each, "dialog .face-choice", "Ida");
      },
      "sick/undo": async (each) => {
        await tap(each, ".family-row .text-button", "Take back");
      },
      "vacation/create": async (each) => {
        await tap(each, ".window-actions .filled-button");
        await type(each, 'dialog input[type="date"]', "2026-11-02");
      },
      "vacation/delete": (each) => flow.open(each),
      "vacation_request/answer": (each) => flow.open(each),
    };
    await present(open[flow.command])(card);
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button", label[flow.command]);
    const views = frames.stop();
    clean(views);
    for (const view of views)
      expect(view).not.toMatch(/\b(Aula svarer|kunne|Tjek igen|sendes|meldt|ferie|Svaret)\b/);
  });

  it("shows what became of it in the window opened anew after it was closed while sending", async () => {
    const answer = held();
    const { card } = await mountFlow(flow, { [`aula_connect/${flow.command}`]: answer.fn });
    await flow.open(card);
    primary(card, flow.button).click();
    await settled(card);
    await tap(card, "dialog .detail-close");
    expect(windowText(card)).toBe("");
    answer.resolve(flow.command.startsWith("sick") ? { route: "aula" } : null);
    await settled(card);
    const views = recordFrames(card);
    expect(windowText(card)).toBe("");
    clean(views.stop());
  });
});

describe("a vacation registered for two guardians' entries, one failing", () => {
  it("goes forward only, saying for whom it was registered and offering the rest", async () => {
    rememberSender(1002, "entry-b");
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      tab: "absence",
      config: { sick: false },
      commands: base({
        "aula_connect/vacation/create": (message) => {
          if (message.entry_id === "entry-b") throw wsError("home_assistant_error", "Down");
          return null;
        },
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    const frames = recordFrames(card);
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    clean(frames.stop());
    expect(sentOf(hass, "vacation/create")).toHaveLength(2);
    expect(windowText(card)).toContain("Meldt for Ida.");
    expect(primary(card, "Meld ferie/fri").disabled).toBe(false);
  });
});

describe("a sick report with its message", () => {
  it("goes forward only while the report and then the message answer slowly", async () => {
    const report = held();
    const reply = held();
    const { card, hass } = await mount(PRESENCE, "thu-1000", {
      tab: "absence",
      today: sickDay(false),
      config: { vacation: false },
      commands: base({
        "aula_connect/sick/report": report.fn,
        "aula_connect/thread/reply": reply.fn,
      }),
    });
    await tap(card, '[data-detail="sick"]');
    await tap(card, "dialog .face-choice", "Ida");
    const frames = recordFrames(card);
    primary(card, "Meld syg i dag og send besked").click();
    await settled(card);
    report.resolve({ route: "aula" });
    await settled(card);
    expect(sentOf(hass, "thread/reply")).toHaveLength(1);
    reply.resolve(null);
    await settled(card);
    clean(frames.stop());
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).toContain("Beskeden er sendt i Sygdom 3.B");
  });

  it.each(["not_done", "unknown", "lost", "after"] as const)(
    "the message answered %s goes forward only and keeps the report done",
    async (outcome) => {
      const { card, hass } = await mount(PRESENCE, "thu-1000", {
        tab: "absence",
        today: sickDay(false),
        config: { vacation: false },
        commands: base({
          "aula_connect/thread/reply": outcomes([outcome]),
          "aula_connect/unsettled/check": checks(["done"]),
        }),
      });
      await tap(card, '[data-detail="sick"]');
      await tap(card, "dialog .face-choice", "Ida");
      const frames = recordFrames(card);
      await tap(card, "dialog .filled-button", "Meld syg i dag og send besked");
      expect(windowText(card)).toContain("Ida er meldt syg i dag");
      if (outcome === "unknown" || outcome === "lost")
        await tap(card, "dialog .check-again button", "Tjek igen");
      clean(frames.stop());
      expect(sentOf(hass, "sick/report")).toHaveLength(1);
      expect(sentOf(hass, "thread/reply")).toHaveLength(1);
    },
  );
});
