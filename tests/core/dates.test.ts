import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addDays,
  addYears,
  dayOf,
  dayPeriods,
  daysBetween,
  formatDate,
  formatDay,
  formatDayMonth,
  formatDayRange,
  formatShortDate,
  formatTimeParts,
  formatWeekdayShortDate,
  isDay,
  isWeekend,
  startOfWeek,
  timeZone,
  useAmPm,
  weekday,
  weekNumber,
} from "../../src/core/dates.ts";
import type { HassLocale } from "../../src/core/types.ts";
import { fakeHass } from "../fake-hass.ts";

function locale(fields: Partial<HassLocale>): HassLocale {
  return {
    language: "da",
    time_format: "language",
    time_zone: "server",
    ...fields,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("addYears", () => {
  it("is the same day years later, as Aula Connect counts a year ahead, the 28th for the 29th", () => {
    expect(addYears("2027-03-01", 1)).toBe("2028-03-01");
    expect(addYears("2028-02-29", 1)).toBe("2029-02-28");
    expect(addYears("2026-12-20", 2)).toBe("2028-12-20");
  });
});

describe("isDay", () => {
  it.each([
    ["2026-10-29", true],
    ["2026-13-01", false],
    ["2026-11-31", false],
    ["2028-02-29", true],
    ["2026-10-29T08:00:00Z", false],
    ["", false],
  ])("tells %j is a day: %s", (text, expected) => {
    expect(isDay(text)).toBe(expected);
  });
});

describe("timeZone", () => {
  it("is Home Assistant's for server time", () => {
    expect(timeZone(fakeHass({ timeZone: "America/New_York" }))).toBe("America/New_York");
  });

  it("is the browser's for local time", () => {
    expect(
      timeZone(fakeHass({ timeZone: "America/New_York", locale: { time_zone: "local" } })),
    ).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
});

describe("useAmPm", () => {
  it.each([
    ["12", "da", true],
    ["24", "en-US", false],
    ["language", "en-US", true],
    ["language", "da", false],
  ])("is right for time format %s in %s", (time_format, language, expected) => {
    expect(useAmPm(locale({ time_format, language }))).toBe(expected);
  });

  it("asks the browser for the system's format", () => {
    const system = new Intl.DateTimeFormat(undefined, { hour: "numeric" })
      .formatToParts(new Date())
      .some((part) => part.type === "dayPeriod");
    expect(useAmPm(locale({ time_format: "system", language: "en-US" }))).toBe(system);
  });
});

describe("dayOf", () => {
  it("gives the day in the time zone, not in UTC", () => {
    const lateEvening = new Date("2026-10-29T23:30:00Z");
    expect(dayOf(lateEvening, "UTC")).toBe("2026-10-29");
    expect(dayOf(lateEvening, "Europe/Copenhagen")).toBe("2026-10-30");
    expect(dayOf(lateEvening, "America/Los_Angeles")).toBe("2026-10-29");
  });

  it("follows daylight saving time", () => {
    // Summer time in Copenhagen ends on 25 October 2026: 22:30 UTC is 23:30 that day, not 00:30.
    expect(dayOf(new Date("2026-10-25T22:30:00Z"), "Europe/Copenhagen")).toBe("2026-10-25");
    expect(dayOf(new Date("2026-10-24T22:30:00Z"), "Europe/Copenhagen")).toBe("2026-10-25");
  });
});

describe("calendar arithmetic", () => {
  it("adds days across months, years and daylight saving time", () => {
    expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("gives the weekday", () => {
    expect(weekday("2026-10-29")).toBe(4);
    expect(weekday("2026-11-01")).toBe(0);
  });

  it("tells Saturdays and Sundays from weekdays", () => {
    expect(["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"].map(isWeekend)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it("starts every week on Monday, as Aula's weeks do", () => {
    expect(startOfWeek("2026-10-29")).toBe("2026-10-26");
    expect(startOfWeek("2026-11-01")).toBe("2026-10-26");
    expect(startOfWeek("2026-10-26")).toBe("2026-10-26");
    expect(startOfWeek("2026-10-25")).toBe("2026-10-19");
  });

  it("counts days between two days", () => {
    expect(daysBetween("2026-10-24", "2026-10-27")).toBe(3);
    expect(daysBetween("2026-10-27", "2026-10-27")).toBe(0);
  });

  it.each([
    ["2026-10-26", 44],
    ["2026-10-19", 43],
    ["2026-12-28", 53],
    ["2027-01-04", 1],
    ["2024-12-30", 1],
    ["2025-12-29", 1],
    ["2021-01-04", 1],
  ])("numbers the week from %s as %i", (start, expected) => {
    expect(weekNumber(start)).toBe(expected);
  });
});

describe("formatting", () => {
  it("formats a day in the language", () => {
    expect(formatDay("2026-10-29", "da")).toBe("torsdag 29.\u00a0oktober");
    expect(formatDay("2026-10-29", "en")).toBe("Thursday, October\u00a029");
  });

  it("never breaks a line between a day of month and its month", () => {
    expect(formatShortDate("2026-12-17", "da")).toBe("17.\u00a0dec.");
    expect(formatShortDate("2026-12-17", "en")).toBe("Dec\u00a017");
    expect(formatWeekdayShortDate("2026-12-17", "da")).toBe("torsdag 17.\u00a0dec.");
    expect(formatDayMonth("2026-12-17", "da")).toBe("17.\u00a0december");
    expect(formatDate("2026-12-17", "da")).toBe("17.\u00a0december 2026");
    expect(formatDayRange("2026-12-21", "2026-12-23", "da", "short").replace(/\u2060/g, "")).toBe(
      "21.–23.\u00a0dec.",
    );
    expect(formatDayRange("2026-12-21", "2026-12-21", "da", "short")).toBe("21.\u00a0dec.");
  });

  it("leaves the years out of a range over New Year where asked", () => {
    const plain = (text: string): string =>
      text.replace(/\u2060/g, "").replace(/[\u202f\u2009\u00a0]/g, " ");
    expect(plain(formatDayRange("2026-12-19", "2027-01-04", "da", "short", false))).toBe(
      "19. dec.–4. jan.",
    );
    expect(plain(formatDayRange("2026-12-19", "2027-01-04", "en", "short", false))).toBe(
      "Dec 19 – Jan 4",
    );
    expect(plain(formatDayRange("2026-12-19", "2027-01-04", "da", "short"))).toBe(
      "19. dec. 2026–4. jan. 2027",
    );
  });

  it("formats a time in the time zone, in 24 or 12 hours", () => {
    const morning = new Date("2026-10-29T07:05:00Z");
    const format = (language: string, zone: string, amPm: boolean): string =>
      formatTimeParts(morning, language, zone, amPm)
        .map((part) => part.value)
        .join("");
    expect(format("da", "Europe/Copenhagen", false)).toBe("08.05");
    expect(format("en", "Europe/Copenhagen", true)).toMatch(/^8:05\sAM$/);
    expect(format("en", "UTC", false)).toBe("07:05");
  });

  it("names AM and PM as the language writes them", () => {
    expect(dayPeriods("en-US")).toEqual({ am: "AM", pm: "PM" });
    expect(dayPeriods("en-GB")).toEqual({ am: "am", pm: "pm" });
    expect(dayPeriods("ja")).toEqual({ am: "午前", pm: "午後" });
  });

  it("gives AM and PM as a part of their own", () => {
    const parts = formatTimeParts(new Date("2026-10-29T12:55:00Z"), "en-US", "UTC", true);
    expect(parts.filter((part) => part.type === "dayPeriod").map((part) => part.value)).toEqual([
      "PM",
    ]);
    expect(
      formatTimeParts(new Date("2026-10-29T12:55:00Z"), "da", "UTC", false).some(
        (part) => part.type === "dayPeriod",
      ),
    ).toBe(false);
  });
});
