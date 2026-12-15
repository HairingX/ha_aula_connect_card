import { describe, expect, it } from "vitest";

import { blanks, flashes } from "./frames.ts";

describe("the views recorded", () => {
  it("find a view shown again after the card left it", () => {
    expect(flashes(["form", "saving", "form", "receipt"])).toEqual(["form"]);
    expect(flashes(["form", "saving", "receipt"])).toEqual([]);
  });

  it("find a window that stood empty in between", () => {
    expect(blanks(["", "form", "", "receipt"])).toEqual([2]);
    expect(blanks(["", "form", "receipt", ""])).toEqual([]);
  });
});
