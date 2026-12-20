import { render } from "lit/html.js";
import { describe, expect, it } from "vitest";

import { viewContext } from "../../src/core/context.ts";
import { schoolClock } from "../../src/ui/clock.ts";
import { fakeHass } from "../fake-hass.ts";

function drawn(timeZone: string): string {
  const ctx = viewContext(
    fakeHass({ timeZone }),
    new Date("2026-10-29T09:00:00Z"),
    "Europe/Copenhagen",
  );
  const host = document.createElement("div");
  render(schoolClock("2026-10-29T07:00:00+00:00", "2026-10-29T12:30:00+00:00", ctx), host);
  return host.innerHTML.replace(/<!--[^>]*-->/g, "");
}

describe("the school clock", () => {
  it("draws the school hours on the clock its hands keep, whatever the user's time zone", () => {
    expect(drawn("UTC")).toBe(drawn("Europe/Copenhagen"));
  });
});
