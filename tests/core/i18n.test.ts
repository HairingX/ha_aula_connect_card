import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { cardLanguage, translator } from "../../src/core/i18n.ts";

describe("cardLanguage", () => {
  it.each([
    ["da", "da"],
    ["da-DK", "da"],
    ["DA", "da"],
    ["en", "en"],
    ["nb", "en"],
    [undefined, "en"],
  ])("gives %s as %s", (language, expected) => {
    expect(cardLanguage(language)).toBe(expected);
  });
});

describe("translator", () => {
  it("gives Danish texts in Danish", () => {
    expect(translator("da")("noImportant")).toBe("Intet markeret som vigtigt.");
  });

  it("gives English texts otherwise", () => {
    expect(translator("de")("noImportant")).toBe("Nothing marked important.");
  });

  it("fills in placeholders and leaves unknown ones", () => {
    expect(translator("da")("birthdayOf", { n: 1, names: "Alma" })).toBe("Alma har fødselsdag");
    expect(translator("en")("weekNumber", { m: 1 })).toBe("Week {n}");
    expect(translator("en")("weekNumber")).toBe("Week {n}");
  });

  it("picks the singular or plural form by n", () => {
    const da = translator("da");
    expect(da("eventCount", { n: 2 })).toBe("2 begivenheder");
    expect(da("eventCount", { n: 1 })).toBe("1 begivenhed");
    expect(translator("en")("eventCount", { n: 3 })).toBe("3 events");
    expect(translator("en")("eventCount")).toBe("{n} events");
  });

  it("ends a sentence on a value written short with one full stop", () => {
    const da = translator("da");
    expect(da("kgEndBefore", { day: "tor. 5. nov." })).toBe(
      "Slutdatoen kan ikke være før tor. 5. nov.",
    );
    expect(da("kgEndBefore", { day: "5 November" })).toBe(
      "Slutdatoen kan ikke være før 5 November.",
    );
  });
});

describe("the texts", () => {
  it("are each used by the code", () => {
    const source = readFileSync("src/core/i18n.ts", "utf8");
    const table = source.slice(source.indexOf("const TEXTS = {"), source.indexOf("\n} satisfies"));
    const keys = [...table.matchAll(/^ {2}(\w+):/gm)].map(([, key]) => String(key));
    const code = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".ts"))
      .map((path) => readFileSync(`src/${path}`, "utf8"))
      .join("\n")
      .replace(table, "");
    expect(keys.length).toBeGreaterThan(100);
    expect(keys.filter((key) => !new RegExp(`["'\`]${key}["'\`]`).test(code))).toEqual([]);
  });
});

describe("the sheet's texts", () => {
  const en = translator("en");
  const da = translator("da");

  it("agree in English with several children", () => {
    const names = "Ida and Oskar";
    expect(en("kgHidden", { names, n: 2 })).toBe(
      "Ida and Oskar are hidden in the children's bar and are not chosen.",
    );
    expect(en("kgSelfHelp", { names, n: 2 })).toBe(
      "Ida and Oskar go home alone between the two times.",
    );
    const owners = "Ida's and Oskar's";
    expect(en("kgRepeatOnly", { names: "Alma", others: owners, day: "Friday" })).toBe(
      "Applies only to Alma. Ida's and Oskar's times are saved for Friday alone.",
    );
    expect(en("kgUnchanged", { names: owners })).toBe(
      "Ida's and Oskar's times are unchanged and are not sent.",
    );
    expect(da("kgUnchanged", { names: "Idas og Oskars" })).toBe(
      "Idas og Oskars tider er uændrede og sendes ikke.",
    );
  });

  it("name Komme/gå by the page's own name", () => {
    expect(en("kgOverviewNotSaved", { n: 2, page: en("navPresence") })).toBe(
      `2 days not saved in ${en("navPresence")}`,
    );
    expect(en("kgOverviewUnsure", { n: 1, page: en("navPresence") })).toBe(
      `1 day not confirmed in ${en("navPresence")}`,
    );
  });

  it("say whose times a day keeps, and quote in each language's marks", () => {
    expect(da("kgRepeatOff", { names: "Idas", day: "i dag" })).toBe(
      "Tilbydes ikke, når kun Idas tider i dag gemmes.",
    );
    expect(da("kgDiscardKeeps", { name: "Idas", day: "i dag", line: "Kommer 08.00" })).toBe(
      "Idas tider i dag beholder det, Aula har: Kommer 08.00.",
    );
    expect(da("kgWaitSaving", { name: "Idas" })).toBe("Idas dag kan rettes, når den er gemt.");
    expect(en("kgQuoted", { text: "Bike" })).toBe("“Bike”");
    expect(da("kgQuoted", { text: "Cykel" })).toBe("”Cykel”");
  });

  it("call the people who collect one thing in English", () => {
    expect(en("kgTabPickup")).toBe("Pickup people");
    expect(en("kgOthers")).toBe("Other pickup people");
  });
});
