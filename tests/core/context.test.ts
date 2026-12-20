import { describe, expect, it } from "vitest";

import { viewContext } from "../../src/core/context.ts";
import { fakeHass } from "../fake-hass.ts";

describe("the view context", () => {
  it("formats in Home Assistant's language until the user's profile has loaded", () => {
    const hass = fakeHass({ language: "en", locale: { language: "" } });
    expect(viewContext(hass, new Date("2026-10-29T08:00:00Z"), "Europe/Copenhagen").language).toBe(
      "en",
    );
  });
});

describe("today_is_the_clock_in_info_time_zone", () => {
  it("counts today and its minute in the zone Aula Connect counts its days in", () => {
    const hass = fakeHass({ timeZone: "America/New_York" });
    const late = new Date("2026-12-14T23:30:00Z");
    expect(viewContext(hass, late, "Europe/Copenhagen")).toMatchObject({
      today: "2026-12-15",
      minute: 30,
      dayZone: "Europe/Copenhagen",
      zone: "America/New_York",
    });
    expect(viewContext(hass, late, "America/New_York")).toMatchObject({
      today: "2026-12-14",
      minute: 18 * 60 + 30,
    });
  });
});
