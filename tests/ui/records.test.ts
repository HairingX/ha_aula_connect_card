import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Child } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { padForSnackbar, placeRegion } from "../../src/ui/presence-dom.ts";
import {
  firstDay,
  hasName,
  PlanRecords,
  recordsFor,
  SAY_MS,
  type PlanRecord,
} from "../../src/ui/records.ts";
import { FakeConnection, present } from "../fake-hass.ts";
import { CHILDREN } from "../fixtures/week.ts";

const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);

function record(day: string, child: Child = IDA): PlanRecord {
  return {
    child,
    entry: child,
    day,
    values: valuesOf(null),
    scope: undefined,
    status: "notSent",
    progress: undefined,
    hidden: false,
    lost: false,
    lock: undefined,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Komme/gå's memory", () => {
  it("forgets the days past, and changes only a day it has", () => {
    const records = new PlanRecords();
    const changed = vi.fn();
    const stop = records.onChange(changed);
    records.set(record("2026-10-28"));
    records.set(record("2026-10-30"));
    records.set(record("2026-10-29"));
    expect(records.all("2026-10-29").map((each) => each.day)).toEqual(["2026-10-29", "2026-10-30"]);
    records.update(IDA, "2026-11-02", { hidden: true });
    records.delete(IDA, "2026-11-02");
    expect(changed).toHaveBeenCalledTimes(3);
    stop();
    records.delete(IDA, "2026-10-30");
    expect(changed).toHaveBeenCalledTimes(3);
  });

  it("keeps a series' record of a save on the day it was moved to, in place of the moved one", () => {
    const records = new PlanRecords();
    const weekly = { kind: "series", day: "2026-10-29", repeat: "weekly", to: null } as const;
    records.set({ ...record("2026-10-29", OSKAR), status: "saving", touch: weekly });
    records.set({ ...record("2026-10-29"), touch: weekly });
    expect(records.all("2026-10-30").map((each) => [each.child.child_id, each.day])).toEqual([
      [1002, "2026-11-05"],
      [1001, "2026-11-05"],
    ]);
    // The save's answer, come after midnight, is kept for the day it was made on.
    records.set({ ...record("2026-10-29", OSKAR), status: "refused", touch: weekly });
    expect(records.all("2026-10-30").map((each) => [each.child.child_id, each.status])).toEqual([
      [1002, "notSent"],
      [1001, "notSent"],
    ]);
    expect(records.all("2026-10-30")[0]?.reason).toBe("moved");
  });

  it("moves a series with days left as the day passes, and forgets a record with none", () => {
    const records = new PlanRecords();
    const changed = vi.fn();
    records.onChange(changed);
    const every2 = {
      kind: "series",
      day: "2026-10-22",
      repeat: "every_2_weeks",
      to: null,
    } as const;
    const ended = { ...every2, to: "2026-10-28" } as const;
    records.set({ ...record("2026-10-22"), touch: every2 });
    records.set({ ...record("2026-10-22", OSKAR), touch: ended });
    records.set(record("2026-10-30"));
    changed.mockClear();
    records.passDay("2026-10-30");
    expect(records.all("2026-10-30").map((each) => [each.child.child_id, each.day])).toEqual([
      [1001, "2026-10-30"],
      [1001, "2026-11-05"],
    ]);
    expect(changed).toHaveBeenCalledTimes(1);
    records.passDay("2026-10-30");
    expect(changed).toHaveBeenCalledTimes(1);
    expect(firstDay(ended, "2026-10-30")).toBe("2026-10-22");
    expect(firstDay({ kind: "day", day: "2026-10-22" }, "2026-10-30")).toBe("2026-10-22");
  });

  it("tells a day's own record before a series' shown on it, and forgets what a series covers", () => {
    const records = new PlanRecords();
    const weekly = { kind: "series", day: "2026-10-29", repeat: "weekly", to: null } as const;
    records.set({ ...record("2026-10-29"), touch: weekly });
    expect(records.get(IDA, "2026-10-29")?.touch).toBe(weekly);
    records.set(record("2026-10-29"));
    expect(records.get(IDA, "2026-10-29")?.touch).toBeUndefined();
    records.set(record("2026-11-05"));
    records.set(record("2026-11-05", OSKAR));
    records.deleteCovered(IDA, "2026-11-01", () => true);
    expect(records.all("2026-10-29").map((each) => [each.child.child_id, each.day])).toEqual([
      [1001, "2026-10-29"],
      [1001, "2026-10-29"],
      [1002, "2026-11-05"],
    ]);
    records.hide(records.all("2026-10-29"));
    expect(records.all("2026-10-29").every((each) => each.hidden)).toBe(true);
  });

  it("finds a name whatever its case and spacing", () => {
    expect(hasName([{ name: "Mormor Grethe" }], " mormor grethe ")).toBe(true);
    expect(hasName([{ name: "Mormor Grethe" }], "Morfar")).toBe(false);
  });

  it("is one for each connection", () => {
    const connection = new FakeConnection();
    expect(recordsFor(connection)).toBe(recordsFor(connection));
    expect(recordsFor(new FakeConnection())).not.toBe(recordsFor(connection));
    expect(recordsFor(undefined)).toBe(recordsFor(undefined));
    expect(recordsFor(undefined)).not.toBe(recordsFor(connection));
  });

  it("speaks through one live region, moved into a sheet and back to the page", () => {
    const records = new PlanRecords();
    records.place(undefined);
    expect(document.querySelectorAll(".aula-live")).toHaveLength(1);
    records.status("Søger…", 500);
    records.status("Ingen fundet", 500);
    vi.advanceTimersByTime(500);
    const { region } = records;
    expect(region.textContent).toBe("Ingen fundet");
    const sheet = document.createElement("dialog");
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    shadow.append(sheet);
    document.body.append(host);
    records.place(sheet);
    records.place(sheet);
    expect(region.parentElement).toBe(sheet);
    records.place(undefined, document);
    expect(region.parentElement).toBe(sheet);
    records.place(undefined, shadow);
    expect(region.parentElement).toBe(document.body);
    records.say("Gemt");
    expect(region.textContent).toBe("Ingen fundet");
    vi.advanceTimersByTime(SAY_MS);
    expect(region.textContent).toBe("Gemt");
    host.remove();
    region.remove();
  });

  it("gives a page room under the snackbar only where it has a body", () => {
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    expect(() => {
      padForSnackbar(shadow);
    }).not.toThrow();
    const body = document.createElement("div");
    body.className = "aula";
    shadow.append(body);
    padForSnackbar(shadow);
    expect(body.style.paddingBottom).toBe("");
  });

  it("speaks from the topmost open dialog, and keeps the sheet's fields clear of its head and foot", () => {
    const records = new PlanRecords();
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    document.body.append(host);
    shadow.innerHTML = `<dialog class="detail kg-sheet" open>
        <header class="kg-head"></header><div class="kg-foot"></div>
        <dialog class="kg-confirm" open></dialog>
      </dialog>
      <dialog class="detail other"></dialog>`;
    const sheet = shadow.querySelector<HTMLElement>("dialog.kg-sheet");
    const head = shadow.querySelector<HTMLElement>(".kg-head");
    const foot = shadow.querySelector<HTMLElement>(".kg-foot");
    Object.defineProperty(head, "offsetHeight", { value: 64 });
    Object.defineProperty(foot, "offsetHeight", { value: 80 });
    placeRegion(records, shadow);
    expect(records.region.parentElement).toBe(shadow.querySelector(".kg-confirm"));
    expect(sheet?.style.scrollPaddingTop).toBe("80px");
    expect(sheet?.style.scrollPaddingBottom).toBe("96px");
    shadow.querySelector(".kg-confirm")?.removeAttribute("open");
    shadow.querySelector(".other")?.setAttribute("open", "");
    placeRegion(records, shadow);
    expect(records.region.parentElement).toBe(shadow.querySelector(".other"));
    head?.remove();
    foot?.remove();
    placeRegion(records, shadow);
    expect(sheet?.style.scrollPaddingTop).toBe("");
    expect(sheet?.style.scrollPaddingBottom).toBe("");
    shadow.querySelectorAll("dialog").forEach((dialog) => {
      dialog.removeAttribute("open");
    });
    placeRegion(records, shadow);
    expect(records.region.parentElement).toBe(document.body);
    host.remove();
  });
});
