import { describe, expect, it } from "vitest";

import { addDays } from "../../src/core/dates.ts";
import { viewContext } from "../../src/core/context.ts";
import { agoText, dayTitle, whenText } from "../../src/ui/primitives.ts";
import { fakeHass } from "../fake-hass.ts";

const THURSDAY = "2026-10-29";
const da = viewContext(fakeHass(), new Date("2026-10-29T08:00:00Z"), "Europe/Copenhagen");
const en = viewContext(
  fakeHass({ language: "en" }),
  new Date("2026-10-29T08:00:00Z"),
  "Europe/Copenhagen",
);

describe("a day's words", () => {
  it("name yesterday, today and tomorrow alike in a title, and another day by its weekday", () => {
    expect([-8, -2, -1, 0, 1, 2, 8].map((n) => dayTitle(addDays(THURSDAY, n), da))).toEqual([
      "Onsdag",
      "Tirsdag",
      "I går",
      "I dag",
      "I morgen",
      "Lørdag",
      "Fredag",
    ]);
    expect(dayTitle(addDays(THURSDAY, -1), en)).toBe("Yesterday");
  });

  it("say when in a sentence the same, a weekday within a week either way, a date further back and a weekday with its date further ahead", () => {
    expect([-7, -6, -1, 0, 1, 6, 7].map((n) => whenText(addDays(THURSDAY, n), da))).toEqual([
      "22. okt.",
      "fredag",
      "i går",
      "i dag",
      "i morgen",
      "onsdag",
      "torsdag 5. nov.",
    ]);
  });

  it("say when something was written as when anything is, capitalised", () => {
    for (let n = -9; n <= 9; n += 1) {
      const day = addDays(THURSDAY, n);
      const when = whenText(day, da);
      expect(agoText(day, da)).toBe(when.charAt(0).toUpperCase() + when.slice(1));
    }
  });
});
