import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Child } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { padForSnackbar, placeRegion } from "../../src/ui/presence-dom.ts";
import {
  PlanRecords,
  recordsFor,
  SAY_MS,
  type DeleteRecord,
  type PlanRecord,
} from "../../src/ui/records.ts";
import { FakeConnection, present } from "../fake-hass.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { listedChange } from "../fixtures/unsettled.ts";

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
    sent: undefined,
    progress: undefined,
    hidden: false,
    checked: undefined,
    lost: false,
    lock: undefined,
  };
}

/** Keeps a failed add of `name` for `children`, and returns the first child's times it holds. */
function held(
  records: PlanRecords,
  day: string,
  children: readonly [Child, ...Child[]],
  name: string,
): PlanRecord {
  const add = records.newAdd({
    entryId: IDA.entry_id,
    name,
    children,
    sent: {
      type: "aula_connect/pickup/add",
      entry_id: IDA.entry_id,
      child_ids: children.map((child) => child.child_id),
      name,
    },
    outcome: "notSent",
    notDone: true,
    lost: false,
    waits: false,
  });
  return {
    ...record(day, children[0]),
    reason: "stopped",
    add,
    values: { ...valuesOf(null), type: "picked_up_by", who: name },
  };
}

function deleting(day: string, child: Child = IDA): DeleteRecord {
  return {
    child,
    planId: child.child_id,
    plan: {
      id: child.child_id,
      type: null,
      entry: null,
      exit: null,
      exit_with: null,
      self_decider_start: null,
      self_decider_end: null,
      comment: null,
      spare_time: null,
      repeat: "weekly",
      repeat_from: null,
      repeat_to: null,
      default_entry: false,
      default_exit: false,
      outside_opening_hours: false,
    },
    day,
    status: "unknown",
    sent: { type: "aula_connect/plan/delete_repeat" },
    lost: false,
    checked: false,
    hidden: false,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Komme/gå's memory", () => {
  it("keeps times held back by a name as such while the child has the name, hidden or changed", () => {
    const records = new PlanRecords();
    records.set(held(records, "2026-10-30", [IDA], "Faster Ruth"));
    records.listed(IDA.entry_id, IDA.child_id, [{ id: 7, name: "Faster Ruth" }]);
    const shown = (): unknown[][] =>
      records
        .all("2026-10-29")
        .map((each) => [each.status, each.reason, each.hidden, each.heldBy?.name]);
    expect(shown()).toEqual([["notSent", "nameAdded", false, undefined]]);
    records.hide(records.pending("2026-10-29"));
    expect(shown()).toEqual([["notSent", "nameAdded", true, undefined]]);
    records.listed(IDA.entry_id, IDA.child_id, []);
    expect(shown()).toEqual([["notSent", "stopped", true, "Faster Ruth"]]);
  });

  it("turns only the times held back by a name now added into times not sent for that reason", () => {
    const records = new PlanRecords();
    records.set(held(records, "2026-10-30", [IDA, OSKAR], "Faster Ruth"));
    records.set({ ...record("2026-10-30", OSKAR), reason: "stopped" });
    records.set(held(records, "2026-11-02", [IDA], "Mormor Grethe"));
    records.addName(IDA.entry_id, [IDA.child_id, OSKAR.child_id], " faster ruth ");
    expect(
      records
        .all("2026-10-29")
        .map((each) => [each.child.child_id, each.reason, each.heldBy?.name]),
    ).toEqual([
      [1001, "nameAdded", undefined],
      [1002, "stopped", undefined],
      [1001, "stopped", "Mormor Grethe"],
    ]);
  });

  it("hides a name's add from the snackbar with every time it holds, and keeps it hidden", () => {
    const records = new PlanRecords();
    records.set(held(records, "2026-10-30", [IDA], "Faster Ruth"));
    records.set(held(records, "2026-11-02", [IDA], "Mormor Grethe"));
    const [first] = records.pending("2026-10-29");
    records.hide([present(first)]);
    expect(records.pending("2026-10-29").map((item) => [item.day, item.hidden])).toEqual([
      ["2026-10-30", true],
      ["2026-11-02", false],
    ]);
  });

  it("holds what Aula Connect lists only once a card has told whom it is for", () => {
    const records = new PlanRecords();
    const listed = [
      listedChange({
        id: "u-1",
        change: "sick/report",
        arguments: { entry_id: IDA.entry_id, child_id: IDA.child_id },
        // A sick report is held only while its day lasts.
        sent: new Date().toISOString(),
        status: "unknown",
      }),
    ];
    records.listing(IDA.entry_id, listed);
    expect(records.aula.entries()).toEqual([]);
    records.useAbout(() => ({
      children: [IDA],
      name: (child) => child.first_name,
      zone: "Europe/Copenhagen",
      days: () => [],
    }));
    expect(records.aula.entries().map((entry) => entry.unsettledId)).toEqual(["u-1"]);
  });

  it("tells of a child's vacations only where they changed", () => {
    const records = new PlanRecords();
    const changed = vi.fn();
    records.onChange(changed);
    const vacations = [
      { id: 71, start: "2026-12-21", end: "2026-12-23", comment: "", editable: true },
    ];
    records.vacationsRead(IDA.child_id, vacations);
    records.vacationsRead(IDA.child_id, [...vacations]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("forgets a settled add no time points to, and settles nothing of it after", () => {
    const records = new PlanRecords();
    const kept = held(records, "2026-10-30", [IDA], "Faster Ruth");
    const id = present(kept.add);
    expect(records.addStatus(id)).toBe("notSent");
    records.all("2026-10-29");
    expect(records.addStatus(id)).toBe("notSent");
    records.passDay();
    records.settleAdd(id, { outcome: "done" });
    expect(records.addStatus(id)).toBeUndefined();
  });

  it("no longer holds times edited away from the name, nor says them added", () => {
    const records = new PlanRecords();
    const kept = held(records, "2026-10-30", [IDA], "Faster Ruth");
    records.set({ ...kept, values: { ...kept.values, who: "Mormor Grethe" } });
    expect(records.all("2026-10-29").map((each) => [each.reason, each.heldBy?.name])).toEqual([
      ["stopped", undefined],
    ]);
  });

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
    const weekly = {
      kind: "series",
      day: "2026-10-29",
      planId: null,
      repeat: "weekly",
      to: null,
    } as const;
    records.set({ ...record("2026-10-29", OSKAR), status: "saving", touch: weekly });
    records.set({ ...record("2026-10-29"), touch: weekly });
    expect(records.all("2026-10-30").map((each) => [each.child.child_id, each.day])).toEqual([
      [1002, "2026-11-05"],
      [1001, "2026-11-05"],
    ]);
    // The save's answer, come after midnight, is kept for the day it was made on.
    records.set({ ...record("2026-10-29", OSKAR), status: "unknown", touch: weekly });
    expect(records.all("2026-10-30").map((each) => [each.child.child_id, each.status])).toEqual([
      [1002, "unknown"],
      [1001, "notSent"],
    ]);
  });

  it("keeps the series deletes not confirmed by the day, covering the day and those after", () => {
    const records = new PlanRecords();
    records.setDeleting(OSKAR, OSKAR.child_id, deleting("2026-11-05", OSKAR));
    records.setDeleting(IDA, IDA.child_id, deleting("2026-10-29"));
    expect(records.deletes().map((each) => each.day)).toEqual(["2026-10-29", "2026-11-05"]);
    records.set(record("2026-10-30"));
    records.hide(records.pending("2026-10-29"));
    expect(records.deletes().map((each) => each.hidden)).toEqual([true, true]);
    expect(records.all("2026-10-29").map((each) => each.hidden)).toEqual([true]);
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
