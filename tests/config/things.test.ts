import { describe, expect, it } from "vitest";

import { parsePacking, parseThings, resolveCommon } from "../../src/config/common.ts";
import { resolveOverviewConfig } from "../../src/config/family.ts";
import { resolveWeekConfig } from "../../src/config/week.ts";

// The README's example.
const THINGS = [
  { name: "Håndklæde", icon: "mdi:shower-head" },
  { name: "Voks" },
  { name: "Hårelastik" },
  {
    name: "Idrætstaske",
    icon: "mdi:bag-personal",
    text: "Pakkes aftenen før.",
    contents: [
      { thing: "Håndklæde" },
      { thing: "Voks", for: "except", children: [1003] },
      { thing: "Hårelastik", for: "only", children: [1002] },
    ],
  },
];
const PACKING = [
  { subject: "Idræt", items: ["Idrætstaske"], for: "except", children: [1004] },
  { subject: "Idræt", items: ["Bodysuit"], for: "only", children: [1004] },
];

describe("the things", () => {
  it("are read with their icon, text and what they hold, each part for every child by default", () => {
    expect(parseThings(THINGS)).toEqual([
      { name: "Håndklæde", icon: "mdi:shower-head", text: undefined, contents: [] },
      { name: "Voks", icon: undefined, text: undefined, contents: [] },
      { name: "Hårelastik", icon: undefined, text: undefined, contents: [] },
      {
        name: "Idrætstaske",
        icon: "mdi:bag-personal",
        text: "Pakkes aftenen før.",
        contents: [
          { thing: "Håndklæde", reach: { for: "all", children: [] } },
          { thing: "Voks", reach: { for: "except", children: [1003] } },
          { thing: "Hårelastik", reach: { for: "only", children: [1002] } },
        ],
      },
    ]);
  });

  it("are read as the editor writes an emptied field, and trimmed", () => {
    expect(
      parseThings([
        { name: " Pose ", icon: "", text: null, contents: null },
        { name: "Taske", text: "  Lynlås i stykker. \n", contents: [{ thing: " Pose ", for: "" }] },
      ]),
    ).toEqual([
      { name: "Pose", icon: undefined, text: undefined, contents: [] },
      {
        name: "Taske",
        icon: undefined,
        text: "Lynlås i stykker.",
        contents: [{ thing: "Pose", reach: { for: "all", children: [] } }],
      },
    ]);
    expect(parseThings(undefined)).toEqual([]);
  });

  it("ignore a thing that holds itself, or a cycle of things", () => {
    const [bag, a, b] = parseThings([
      { name: "Taske", contents: [{ thing: "TASKE" }, { thing: "A" }] },
      { name: "A", contents: [{ thing: "B" }] },
      { name: "B", contents: [{ thing: "A" }] },
    ]);
    expect(bag?.contents.map((part) => part.thing)).toEqual(["A"]);
    expect(a?.contents).toEqual([]);
    expect(b?.contents).toEqual([]);
  });

  it.each([
    ["x", "things: must be a list of things"],
    [["Taske"], "things[0]: must be a mapping"],
    [
      [{ name: "Taske", size: 3 }],
      'things[0]: unknown key "size"; the keys are name, icon, text and contents',
    ],
    [[{ icon: "mdi:bag" }], "things[0].name: must be a name, such as Idrætstaske"],
    [[{ name: "Taske" }, { name: " taske" }], "things[1].name: another thing is named taske"],
    [[{ name: "Taske", icon: "bag" }], "things[0].icon: must be an icon, such as mdi:bag-personal"],
    [[{ name: "Taske", icon: 3 }], "things[0].icon: must be an icon, such as mdi:bag-personal"],
    [[{ name: "Taske", text: 3 }], "things[0].text: must be a text"],
    [[{ name: "Taske", contents: "Lup" }], "things[0].contents: must be a list of things"],
    [[{ name: "Taske", contents: ["Lup"] }], "things[0].contents[0]: must be a mapping"],
    [
      [{ name: "Taske", contents: [{ thing: "Lup", who: 1 }] }],
      'things[0].contents[0]: unknown key "who"; the keys are thing, for and children',
    ],
    [
      [{ name: "Taske", contents: [{ for: "all" }] }],
      "things[0].contents[0].thing: must name a thing, such as Håndklæde",
    ],
    [
      [{ name: "Taske", contents: [{ thing: "Lup", for: "some" }] }],
      "things[0].contents[0].for: must be all, only or except",
    ],
    [
      [{ name: "Taske", contents: [{ thing: "Lup", for: "only", children: ["1001"] }] }],
      'things[0].contents[0].children: "1001" is not a child id, which is a number such as 1001',
    ],
  ])("refuse %j: %s", (value, message) => {
    expect(() => parseThings(value)).toThrow(new Error(message));
  });

  it("leave out, for the editor, a thing or a part still being filled in, and a name taken", () => {
    expect(
      parseThings(
        [
          { name: "" },
          { name: "Taske", contents: [{ thing: "" }, { thing: "Lup", for: "all" }] },
          { name: "taske" },
        ],
        true,
      ),
    ).toEqual([
      {
        name: "Taske",
        icon: undefined,
        text: undefined,
        contents: [{ thing: "Lup", reach: { for: "all", children: [] } }],
      },
    ]);
  });
});

describe("the packing rules", () => {
  it("are each for the children they say", () => {
    expect(parsePacking(PACKING)).toEqual([
      { subject: "Idræt", items: ["Idrætstaske"], reach: { for: "except", children: [1004] } },
      { subject: "Idræt", items: ["Bodysuit"], reach: { for: "only", children: [1004] } },
    ]);
    expect(parsePacking([{ subject: "Idræt", items: "Taske", children: [1001] }])).toEqual([
      { subject: "Idræt", items: ["Taske"], reach: { for: "all", children: [1001] } },
    ]);
  });

  it("are read as before where they say no children: for every child", () => {
    expect(
      parsePacking([{ subject: "Idræt", items: ["Taske"], for: null, children: null }]),
    ).toEqual([{ subject: "Idræt", items: ["Taske"] }]);
  });

  it("refuse a choice of children that is none of the three", () => {
    expect(() => parsePacking([{ subject: "Idræt", items: ["Taske"], for: "nobody" }])).toThrow(
      "packing[0].for: must be all, only or except",
    );
    expect(() => parsePacking([{ subject: "Idræt", items: ["Taske"], children: 1001 }])).toThrow(
      "packing[0].children: must be a list of child ids",
    );
  });
});

describe("a card's configuration", () => {
  it("has the things and the icons set for things, on every card that has the things to bring", () => {
    const config = { things: THINGS, packing: PACKING, pack_icons: { voks: "mdi:candle" } };
    expect(resolveWeekConfig(config)).toMatchObject({
      things: parseThings(THINGS),
      packIcons: { voks: "mdi:candle" },
    });
    expect(resolveOverviewConfig(config).packIcons).toEqual({ voks: "mdi:candle" });
    expect(resolveCommon({}).things).toEqual([]);
  });
});
