import { describe, expect, it } from "vitest";

import "../../src/index.ts";
import { find, settled, tap, texts } from "./family-helpers.ts";
import {
  choose,
  lines,
  presence,
  row,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

function plain(list: readonly string[]): string[] {
  return list.map((text) => text.replace(/\u2060/g, "").replace(/\u00a0/g, " "));
}

// Every space as a plain one, as 12 hours set AM and PM and the dash apart by narrow ones.
function spaced(list: readonly string[]): string[] {
  return plain(list).map((text) => text.replace(/\s/g, " "));
}

describe("the sheet in English", () => {
  it("keeps the date in its head capitalised", async () => {
    const { card } = await presence({ language: "en" });
    await tap(card, row(1001, TODAY));
    expect(plain(texts(card, "dialog .kg-head .detail-meta"))).toEqual([
      "Today, Thursday, October 29",
    ]);
  });

  it("names its back button Back on the delete step", async () => {
    const { card } = await presence({ language: "en" });
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    expect(find(card, "dialog .detail-back").getAttribute("aria-label")).toBe("Back");
  });

  it("says a verb that agrees with the children it names", async () => {
    const { card } = await presence({ language: "en" });
    await tap(card, row(1001, TODAY));
    await choose(card, "Decides");
    expect(spaced(texts(card, "dialog .kg-times-help"))).toEqual([
      "Open 6:30 AM – 5:00 PM. Ida goes home alone between the two times.",
    ]);
  });

  it("quotes as English does, and says the verb of the children left alone", async () => {
    const { card } = await presence({ language: "en" });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    expect(texts(card, 'dialog .kg-step-row[data-step="comment"] .kg-step-value')).toEqual([
      "Each their own",
    ]);
    await tap(card, 'dialog .kg-step-row[data-step="comment"]');
    await write(card, "#kg-comment", "Tager cyklen med");
    expect(texts(card, "dialog .kg-changes li")).toEqual([
      "Remarks: Each their own → “Tager cyklen med”",
    ]);
    await tap(card, "dialog .kg-step-done");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    expect(plain(texts(card, "dialog .field-help"))).toContain(
      "Applies only to Oskar. Ida's times are saved for Thursday, Oct 29 alone.",
    );
  });

  it("ends each sentence of a field's help with a full stop", async () => {
    const { card } = await presence({ language: "en" });
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await write(card, "#kg-entry", "");
    await settled(card);
    expect(spaced(texts(card, "#kg-entry-notes"))).toEqual([
      "Before: Ida – 8:00 AM · Oskar – none. Empty field: each keeps their own.",
    ]);
    expect(spaced(texts(card, "dialog .kg-times-help"))).toEqual([
      "Open 6:30 AM – 5:00 PM. Choose how the day ends to set the time it ends.",
    ]);
  });
});

describe("Komme/gå in English", () => {
  it("writes every time of day as Home Assistant's profile does, in 12 hours", async () => {
    const { card, hass } = await presence({ language: "en" });
    expect(spaced(lines(card))[0]).toBe(
      "Comes 8:00 AM · Collected 3:30 PM by Mor · every week until Dec 17",
    );
    hass.connection.emit("disconnected");
    await settled(card);
    expect(spaced(texts(card, ".kg-banner"))).toEqual([
      "The connection to Home Assistant is lost. Showing the times from 10:00 AM.",
    ]);
  });

  it("writes them in 24 hours where the profile says so", async () => {
    const { card } = await presence({
      language: "en",
      setup: (hass) => {
        hass.locale.time_format = "24";
      },
    });
    expect(lines(card)[0]).toBe("Comes 08:00 · Collected 15:30 by Mor · every week until Dec 17");
  });
});
