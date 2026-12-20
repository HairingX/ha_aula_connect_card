import * as mdi from "@mdi/js";
import { describe, expect, it } from "vitest";

import { translator } from "../../src/core/i18n.ts";
import {
  guessIcon,
  iconSuggestions,
  PACK_ICON_SET,
  PACK_ICONS,
  packIcon,
  typedKey,
} from "../../src/model/things.ts";

// An icon's name as @mdi/js exports it: "mdi:shoe-sneaker" is mdiShoeSneaker.
function exported(name: string): string {
  return `mdi${name
    .slice(4)
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("")}`;
}

describe("a thing to bring", () => {
  it("typed is known by its name, whatever its case and the spaces around it", () => {
    expect(typedKey(" Idrætstaske ")).toBe(typedKey("idrætstaske"));
  });

  it("has the icon Aula Connect sends, else one by a word in its name, else a bag", () => {
    expect(packIcon("Håndklæde", "mdi:shower-head")).toBe("mdi:shower-head");
    expect(packIcon("Håndklæde", null)).toBe("mdi:shower");
    expect(packIcon("Cykelhjelm", null)).toBe("mdi:bike");
    expect(packIcon("Hårelastik", null)).toBe("mdi:bag-personal-outline");
  });

  it("is guessed by what a word ends in, as Danish names what a thing is last", () => {
    expect(guessIcon("Idrætstaske")).toBe("mdi:bag-personal");
    expect(guessIcon("Fodboldstøvler")).toBe("mdi:shoe-sneaker");
    expect(guessIcon("Indesko")).toBe("mdi:shoe-sneaker");
    expect(guessIcon("Regntøj")).toBe("mdi:umbrella-outline");
    expect(guessIcon("Svømmetøj")).toBe("mdi:swim");
    expect(guessIcon("Legetøj")).toBe("mdi:teddy-bear");
    expect(guessIcon("Bøger")).toBe("mdi:book-open-variant");
    expect(guessIcon("Ekstra madpakke")).toBe("mdi:food-apple-outline");
    expect(guessIcon("Gave til Bo")).toBe("mdi:gift-outline");
    expect(guessIcon("Rain boots")).toBe("mdi:shoe-sneaker");
    expect(guessIcon("T-shirt")).toBe("mdi:tshirt-crew-outline");
  });

  it("is not guessed from a word that only begins like a thing", () => {
    expect(guessIcon("Skovtur")).toBe("mdi:pine-tree");
    expect(guessIcon("Bagning")).toBeNull();
    expect(guessIcon("Regnestykker")).toBeNull();
    expect(guessIcon("Lektieopgave")).toBeNull();
    expect(guessIcon("Kampen")).toBeNull();
    expect(guessIcon("")).toBeNull();
  });

  it("is guessed only as an icon that exists and that can be chosen, with a word in each language", () => {
    const set = new Set(PACK_ICON_SET.map(([name]) => name));
    for (const [, name] of PACK_ICONS) expect(set).toContain(name);
    for (const lang of ["da", "en"]) {
      const t = translator(lang);
      const words = PACK_ICON_SET.map(([, word]) => t(word));
      expect(new Set(words).size).toBe(words.length);
    }
    for (const name of [...set, "mdi:bag-personal-outline"])
      expect(mdi).toHaveProperty(exported(name));
  });

  it("is offered first the guess, then the icons used before, then the common ones, each once", () => {
    expect(
      iconSuggestions("Skovtur", ["mdi:camera-outline", "mdi:pine-tree", "mdi:camera-outline"]),
    ).toEqual([
      "mdi:pine-tree",
      "mdi:camera-outline",
      "mdi:bag-personal",
      "mdi:tshirt-crew-outline",
      "mdi:shoe-sneaker",
    ]);
    expect(iconSuggestions("Hårelastik", [])).toEqual(
      PACK_ICON_SET.slice(0, 5).map(([name]) => name),
    );
  });
});
