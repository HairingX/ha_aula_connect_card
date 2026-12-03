import { describe, expect, it } from "vitest";

import { packIcon, thingKey } from "../../src/model/things.ts";

describe("a thing to bring", () => {
  it("is known by its name, whatever its case and the spaces around it", () => {
    expect(thingKey(" Idrætstaske ")).toBe(thingKey("idrætstaske"));
  });

  it("has the icon Aula Connect sends, else one by a word in its name, else a bag", () => {
    expect(packIcon("Håndklæde", "mdi:shower-head")).toBe("mdi:shower-head");
    expect(packIcon("Håndklæde", null)).toBe("mdi:shower");
    expect(packIcon("Cykelhjelm", null)).toBe("mdi:bike");
    expect(packIcon("Hårelastik", null)).toBe("mdi:bag-personal-outline");
  });
});
