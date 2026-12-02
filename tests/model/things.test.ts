import { describe, expect, it } from "vitest";

import {
  EVERY_CHILD,
  packIcon,
  reaches,
  thingBook,
  thingDetail,
  withoutCycles,
  type Thing,
  type ThingPart,
} from "../../src/model/things.ts";

function thing(
  name: string,
  contents: readonly ThingPart[] = [],
  more: Partial<Thing> = {},
): Thing {
  return { name, icon: undefined, text: undefined, contents, ...more };
}

function part(name: string, reach = EVERY_CHILD): ThingPart {
  return { thing: name, reach };
}

// The bag of the README's example: wax for every child but 1003, a hair tie for 1002 alone.
const BAG = thing(
  "Idrætstaske",
  [
    part("Håndklæde"),
    part("Voks", { for: "except", children: [1003] }),
    part("Hårelastik", { for: "only", children: [1002] }),
  ],
  { icon: "mdi:bag-personal", text: "Pakkes aftenen før." },
);
const THINGS = [thing("Håndklæde", [], { icon: "mdi:shower-head" }), thing("Voks"), BAG];

describe("which children something is for", () => {
  it("is every child without a reach, or for all", () => {
    expect(reaches(undefined, 1001)).toBe(true);
    expect(reaches({ for: "all", children: [1001] }, 1002)).toBe(true);
  });

  it("is only the children ticked, or every child but them", () => {
    expect(reaches({ for: "only", children: [1002] }, 1002)).toBe(true);
    expect(reaches({ for: "only", children: [1002] }, 1001)).toBe(false);
    expect(reaches({ for: "only", children: [] }, 1001)).toBe(false);
    expect(reaches({ for: "except", children: [1003] }, 1003)).toBe(false);
    expect(reaches({ for: "except", children: [1003] }, 1001)).toBe(true);
  });
});

describe("what a thing holds for a child", () => {
  const book = thingBook(THINGS, {});

  it("is each part that is for the child, by the name it is defined by, and the thing's text", () => {
    expect(thingDetail(book, "idrætstaske", 1002)).toEqual({
      name: "Idrætstaske",
      text: "Pakkes aftenen før.",
      contents: ["Håndklæde", "Voks", "Hårelastik"],
    });
    expect(thingDetail(book, "Idrætstaske", 1001)?.contents).toEqual(["Håndklæde", "Voks"]);
    expect(thingDetail(book, "Idrætstaske", 1003)?.contents).toEqual(["Håndklæde"]);
  });

  it("names a part as written where no thing has its name, and each part once", () => {
    const named = thingBook(
      [thing("Taske", [part(" håndklæde "), part("Lup "), part("HÅNDKLÆDE")]), thing("Håndklæde")],
      {},
    );
    expect(thingDetail(named, "Taske", 1001)?.contents).toEqual(["Håndklæde", "Lup"]);
  });

  it("lists a thing that holds things by its name only, one level deep", () => {
    const bags = thingBook([thing("Kuffert", [part("Idrætstaske")]), ...THINGS], {});
    expect(thingDetail(bags, "Kuffert", 1001)?.contents).toEqual(["Idrætstaske"]);
  });

  it("is nothing for a thing that is only its name, holds nothing for the child, or is not defined", () => {
    expect(thingDetail(book, "Voks", 1001)).toBeUndefined();
    expect(thingDetail(book, "Badetøj", 1001)).toBeUndefined();
    const only = thingBook([thing("Pose", [part("Lup", { for: "only", children: [1002] })])], {});
    expect(thingDetail(only, "Pose", 1001)).toBeUndefined();
  });

  it("is the text alone for a thing that holds nothing", () => {
    const said = thingBook([thing("Madpakke", [], { text: "Uden nødder." })], {});
    expect(thingDetail(said, "Madpakke", 1001)).toEqual({
      name: "Madpakke",
      text: "Uden nødder.",
      contents: [],
    });
  });
});

describe("a cycle of things", () => {
  it("is ignored: a thing does not hold itself, at any depth", () => {
    const [self, a, b, c, d] = withoutCycles([
      thing("Taske", [part("taske"), part("Lup")]),
      thing("A", [part("B")]),
      thing("B", [part("C")]),
      thing("C", [part("A"), part("D")]),
      thing("D", [part("Lup")]),
    ]);
    expect(self?.contents).toEqual([part("Lup")]);
    expect(a?.contents).toEqual([]);
    expect(b?.contents).toEqual([]);
    expect(c?.contents).toEqual([part("D")]);
    expect(d?.contents).toEqual([part("Lup")]);
  });

  it("leaves a thing without one as it is", () => {
    const things = [thing("A", [part("B"), part("C")]), thing("B", [part("C ")]), thing("C")];
    expect(withoutCycles(things)).toEqual(things);
    expect(withoutCycles(things).every((kept, index) => kept === things[index])).toBe(true);
  });
});

describe("a thing's icon", () => {
  it("is the thing's own, else the one set for its name, else by a word in it, else a bag", () => {
    const book = thingBook(THINGS, {
      håndklæde: "mdi:shower",
      voks: "mdi:candle",
      lup: "mdi:magnify",
    });
    expect(packIcon("Håndklæde", book.icons)).toBe("mdi:shower-head");
    expect(packIcon("Idrætstaske", book.icons)).toBe("mdi:bag-personal");
    expect(packIcon("voks", book.icons)).toBe("mdi:candle");
    expect(packIcon(" Lup", book.icons)).toBe("mdi:magnify");
    expect(packIcon("Hårelastik", book.icons)).toBe("mdi:bag-personal-outline");
    expect(packIcon("Cykelhjelm", thingBook([], {}).icons)).toBe("mdi:bike");
  });
});
