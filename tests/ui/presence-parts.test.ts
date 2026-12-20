import { readFileSync } from "node:fs";

import { render } from "lit/html.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { plansOf } from "../../src/core/api.ts";
import { childKey, type Child, type Plan, type PlansData } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import type { CardState } from "../../src/ui/card.ts";
import {
  elsewhereLine,
  overviewTimes,
  planOn,
  snackbar,
  type DayRow,
  type RowActions,
} from "../../src/ui/presence.ts";
import { PlanRecords, type PlanRecord } from "../../src/ui/records.ts";
import { present, wirePlans } from "../fake-hass.ts";
import { plansOf as fixture, THURSDAYS_PLAN } from "../fixtures/plans.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";

const CTX = contextOf(scenarioNamed("thu-1000"));
const TODAY = "2026-10-29";
const [IDA, OSKAR] = [present(CHILDREN[0]), present(CHILDREN[1])];
const RANGE = { start: "2026-10-26", end: "2026-11-09" };
const DATA: PlansData = plansOf(wirePlans(fixture({ child_id: 1001, ...RANGE })), RANGE);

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

function shown(template: unknown): HTMLElement {
  const box = document.createElement("div");
  render(template, box);
  return box;
}

function plain(box: HTMLElement): string {
  return box.textContent
    .replace(/\s+/g, " ")
    .replace(/\u2060/g, "")
    .trim();
}

function snack(records: PlanRecords): HTMLElement {
  return shown(
    snackbar(records, CTX, {
      show: undefined,
      name: (child) => (child.child_id === 1001 ? "Mus" : child.first_name),
      settle: vi.fn(),
    }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-29T10:00:00+01:00") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the snackbar", () => {
  it("counts the days not saved, by child and day, and how far a save is", () => {
    const records = new PlanRecords();
    records.set(record(IDA, TODAY));
    expect(plain(snack(records))).toBe("Ikke gemt for Mus i dag Luk");
    records.set(record(OSKAR, TODAY));
    expect(plain(snack(records))).toBe("Ikke gemt for Mus i dag og Oskar i dag Luk");
    records.set(record(IDA, "2026-10-30"));
    expect(plain(snack(records))).toBe("3 ændringer blev ikke gemt Luk");
    records.set(record(IDA, "2026-11-02", { status: "saving", progress: { index: 1, total: 2 } }));
    expect(plain(snack(records))).toBe(
      "Gemmer stadig for Mus (1 af 2)… 3 ændringer blev ikke gemt Luk",
    );
  });

  it("says the days not confirmed apart from those not saved, where every one is such", () => {
    const records = new PlanRecords();
    records.set(record(IDA, TODAY, { status: "unsure" }));
    expect(plain(snack(records))).toBe("Ikke bekræftet for Mus i dag Luk");
    records.set(record(OSKAR, TODAY, { status: "unsure" }));
    records.set(record(IDA, "2026-10-30", { status: "unsure" }));
    expect(plain(snack(records))).toBe("3 ændringer er ikke bekræftet Luk");
    records.set(record(OSKAR, "2026-10-30"));
    expect(plain(snack(records))).toBe("4 ændringer blev ikke gemt Luk");
  });

  it("counts a day's own record and a series' shown on it as two changes", () => {
    const records = new PlanRecords();
    records.set(record(IDA, TODAY));
    records.set(
      record(IDA, TODAY, { touch: { kind: "series", day: TODAY, repeat: "weekly", to: null } }),
    );
    expect(plain(snack(records))).toBe("2 ændringer blev ikke gemt Luk");
  });

  it("says what was saved for a while, where nothing else is to be said", () => {
    const records = new PlanRecords();
    records.saved(new Set([`1001|${TODAY}`]), "Gemt for Mus i dag.");
    expect(plain(snack(records))).toBe("Gemt for Mus i dag.");
    vi.advanceTimersByTime(6_000);
    expect(plain(snack(records))).toBe("");
  });
});

describe("the overview's times", () => {
  const state = { face: (child: Child) => ({ name: child.first_name }) } as unknown as CardState;
  const open = vi.fn();
  const show = vi.fn();
  const actions = (online: boolean): RowActions => ({
    records: new PlanRecords(),
    online,
    flash: new Set(),
    open,
    check: vi.fn(),
    state,
  });
  const item = { family: { child: IDA }, entry: IDA, hidden: false } as unknown as DayRow["item"];
  function row(plan: Partial<Plan> | null, changes: Partial<DayRow> = {}): DayRow {
    const on = present(planOn(snapshotWith(DATA), IDA, TODAY));
    return {
      item,
      on: {
        data: on.data,
        day: { ...on.day, plan: plan && { ...THURSDAYS_PLAN, ...plan } },
      },
      fact: undefined,
      off: undefined,
      record: undefined,
      listed: undefined,
      ...changes,
    };
  }

  it("says when a child comes where it says not how it goes, and nothing where it says neither", () => {
    expect(
      plain(
        shown(overviewTimes(row({ exit_type: null, exit: null }), TODAY, CTX, actions(true), show)),
      ),
    ).toBe("Kommer 08.00 Ret");
    expect(
      plain(
        shown(
          overviewTimes(
            row({ exit_type: null, exit: null, entry: null }),
            TODAY,
            CTX,
            actions(true),
            show,
          ),
        ),
      ),
    ).toBe("");
    expect(plain(shown(overviewTimes(row(null), TODAY, CTX, actions(true), show)))).toBe("");
    expect(
      plain(shown(overviewTimes({ ...row(null), on: undefined }, TODAY, CTX, actions(true), show))),
    ).toBe("");
  });

  it("says the day is closed beside a record on a day the institution is closed", () => {
    const written = record(IDA, TODAY);
    const closed = row({}, { record: written, off: "closed" });
    const off = {
      ...closed,
      on: { ...present(closed.on), day: { ...present(closed.on).day, locked: "closed" as const } },
    };
    expect(plain(shown(overviewTimes(off, TODAY, CTX, actions(true), show)))).toBe(
      "I Aula nu: Lukket Ikke gemt: Sendes hjem 15.00",
    );
  });

  it("says a closed day closed beside a record, and offers Edit where its plan is not locked", () => {
    const written = record(IDA, TODAY);
    const box = shown(
      overviewTimes(row({}, { record: written, off: "closed" }), TODAY, CTX, actions(true), show),
    );
    expect(plain(box)).toBe("I Aula nu: Lukket Ikke gemt: Sendes hjem 15.00 Ret");
    expect(box.querySelector(".pack-edit")).not.toBeNull();
  });

  it("says no times beside a record where Aula has none or the record says none", () => {
    const written = record(IDA, TODAY, { values: valuesOf(null) });
    expect(
      plain(shown(overviewTimes(row(null, { record: written }), TODAY, CTX, actions(true), show))),
    ).toBe("I Aula nu: Ingen tider Ikke gemt: Ingen tider Ret");
  });

  it("opens the sheet only while connected", () => {
    const box = shown(overviewTimes(row({}), TODAY, CTX, actions(false), show));
    const button = present(box.querySelector<HTMLButtonElement>(".pack-edit"));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    button.click();
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the child's window from its line while not connected, and the sheet while connected", () => {
    const offline = shown(overviewTimes(row({}), TODAY, CTX, actions(false), show));
    present(offline.querySelector<HTMLButtonElement>(".ov-plan-open")).click();
    expect(show).toHaveBeenCalledWith(`times|${String(IDA.child_id)}|${TODAY}`);
    expect(open).not.toHaveBeenCalled();
    const online = shown(overviewTimes(row({}), TODAY, CTX, actions(true), show));
    present(online.querySelector<HTMLButtonElement>(".ov-plan-open")).click();
    expect(open).toHaveBeenCalledWith(
      TODAY,
      [IDA.child_id],
      `times|${String(IDA.child_id)}|${TODAY}`,
    );
  });

  it("finds no day where the store holds no plans", () => {
    expect(planOn(undefined, IDA, TODAY)).toBeUndefined();
  });
});

describe("the overview's days elsewhere", () => {
  it("is nothing without a day, or without a page to show it on", () => {
    expect(plain(shown(elsewhereLine([], CTX, vi.fn())))).toBe("");
    const mark = {
      childId: IDA.child_id,
      day: TODAY,
      id: "record|1001",
      unsure: false,
      busy: false,
      hidden: true,
      record: true,
    };
    expect(plain(shown(elsewhereLine([mark], CTX, undefined)))).toBe("");
  });
});

function snapshotWith(data: PlansData): Parameters<typeof planOn>[0] {
  return {
    plans: new Map([[`${childKey(IDA)}#plans|${RANGE.start}`, { data, error: undefined }]]),
  } as unknown as Parameters<typeof planOn>[0];
}

describe("Komme/gå's modules", () => {
  const MODULES = [
    "src/ui/presence.ts",
    "src/ui/combobox.ts",
    "src/ui/sheet.ts",
    "src/ui/records.ts",
    "src/ui/plan-check.ts",
    "src/ui/plan-lines.ts",
    "src/model/presence.ts",
    "src/model/colors.ts",
  ];

  it("document each property of the interfaces they export", () => {
    const missing: string[] = [];
    for (const path of MODULES) {
      const source = readFileSync(path, "utf8");
      for (const [, name, body] of source.matchAll(
        /^export interface (\w+)[^{]*\{\n([\s\S]*?)^\}/gm,
      )) {
        const lines = String(body).split("\n");
        lines.forEach((line, index) => {
          const property = /^ {2}(?:readonly )?(\w+)\??:/.exec(line)?.[1];
          if (property && !(lines[index - 1] ?? "").trim().endsWith("*/"))
            missing.push(`${String(name)}.${property}`);
        });
      }
    }
    expect(missing).toEqual([]);
  });
});
