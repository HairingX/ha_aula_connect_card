import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Child } from "../../src/core/types.ts";
import { valuesOf } from "../../src/model/presence.ts";
import { padForSnackbar } from "../../src/ui/presence-dom.ts";
import { PlanRecords, recordsFor, SAY_MS, type PlanRecord } from "../../src/ui/records.ts";
import { FakeConnection, present } from "../fake-hass.ts";
import { CHILDREN } from "../fixtures/week.ts";

const IDA = present(CHILDREN[0]);

function record(day: string, child: Child = IDA): PlanRecord {
  return {
    child,
    entry: child,
    day,
    values: valuesOf(null),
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
});
