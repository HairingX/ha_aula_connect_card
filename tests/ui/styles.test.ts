import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  base,
  family,
  familyRows,
  blocks,
  details,
  hoursStyles,
  next,
  presence,
  weekStyles,
} from "../../src/ui/styles.ts";

interface Rule {
  /** The at-rule the rule is in, such as "@container aula (min-width: 600px)"; "" for none. */
  readonly within: string;
  /** Its selectors, each with its white space collapsed. */
  readonly selectors: readonly string[];
  /** Its declarations, each with its white space collapsed. */
  readonly declarations: readonly string[];
}

/** Returns a stylesheet's rules, those inside an at-rule with the at-rule's prelude. */
function rules(sheet: string): Rule[] {
  const css = sheet.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ");
  const result: Rule[] = [];
  const stack: string[] = [];
  let text = "";
  for (const char of css) {
    if (char === "{") {
      stack.push(text.trim());
      text = "";
    } else if (char === "}") {
      const prelude = stack.pop() ?? "";
      if (!prelude.startsWith("@")) {
        result.push({
          within: stack.filter((item) => item.startsWith("@")).join(" "),
          selectors: prelude.split(",").map((item) => item.trim()),
          declarations: text
            .split(";")
            .map((item) => item.trim())
            .filter((item) => item !== ""),
        });
      }
      text = "";
    } else text += char;
  }
  return result;
}

/** Returns the declarations a selector gets, inside an at-rule or none. */
function declared(sheet: string, selector: string, within = ""): string[] {
  return rules(sheet)
    .filter((rule) => rule.within === within && rule.selectors.includes(selector))
    .flatMap((rule) => rule.declarations);
}

const ALL = [base, blocks, details, weekStyles];

describe("the things to bring", () => {
  it("stand each in its subject's colour, its text black or white, grey without one", () => {
    expect(declared(blocks, ".label.pack-item")).toEqual(
      expect.arrayContaining([
        "background: var(--subject, var(--aula-fill-strong))",
        "color: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0)",
      ]),
    );
  });
});

describe("a window's title", () => {
  it("draws no ring where the window moved the focus to it, as nothing is done with it", () => {
    expect(declared(base, '[tabindex="-1"]:focus-visible')).toContain("outline: none");
  });
});

describe("the child's window", () => {
  it("starts the hours' button at the edge its times start at, whatever the buttons' own padding", () => {
    expect(declared(details, ".child-day .child-hours")).toContain("padding-inline-start: 0");
  });
});

describe("a picture's box", () => {
  it("shimmers while its picture comes, stands still once it came or failed, and for one who asks for less motion", () => {
    const shimmering = [
      ".gallery-slot",
      ".gallery-skeleton",
      ".gallery-cover:has(> img:not([data-loaded]))",
      ".gallery-thumb:has(> img:not([data-loaded]))",
    ];
    for (const selector of shimmering) {
      expect(declared(family, selector)).toContain("animation: aula-shimmer 1.4s linear infinite");
      expect(declared(family, selector, "@media (prefers-reduced-motion: reduce)")).toContain(
        "animation: none",
      );
    }
    expect(declared(family, '.gallery-cover img[data-loaded="failed"]')).toContain(
      "visibility: hidden",
    );
  });
});

describe("the wall screen", () => {
  it("is scaled in the browser, as the rest of Home Assistant: the styles have no size of their own", () => {
    for (const sheet of [base, family, blocks, details, hoursStyles, weekStyles, familyRows]) {
      expect(sheet).not.toMatch(/\.large\b/);
      expect(sheet).not.toContain("--aula-scale");
    }
  });
});

describe("an album's window", () => {
  it("is as tall as a window may be from the start, so that it does not grow as its pictures come", () => {
    const phone = "@media (max-width: 600px)";
    expect(declared(family, ".detail:has(.gallery-grid)")).toContain(
      "height: calc(100dvh - 2 * var(--aula-space-4))",
    );
    expect(declared(details, ".detail")).toContain(
      "max-height: calc(100dvh - 2 * var(--aula-space-4))",
    );
    expect(declared(family, ".detail:has(.gallery-grid)", phone)).toContain(
      "height: calc(100dvh - var(--aula-space-8))",
    );
    expect(declared(details, ".detail", phone)).toContain(
      "max-height: calc(100dvh - var(--aula-space-8))",
    );
  });

  it("draws a tile still to come as a grey square, as a picture's tile, and the count to come as a grey label", () => {
    expect(declared(family, ".gallery-slot")).toContain("aspect-ratio: 1");
    expect(declared(family, ".gallery-slot")).toContain("background: var(--aula-fill-muted)");
    expect(declared(family, ".label.gallery-count-slot")).toContain(
      "background: var(--aula-fill-muted)",
    );
  });
});

describe("the week card's rows", () => {
  it("keep a day's date in one column, closed or open, as the frame reaches out as far as a row's fill", () => {
    const bleed = "calc(-1 * var(--aula-bleed))";
    expect(declared(weekStyles, ".day-row:not(.focus-day) > summary")).toContain(
      `margin-inline: ${bleed}`,
    );
    expect(declared(weekStyles, ".day-row[open]")).toContain(
      `margin: var(--aula-space-2) ${bleed}`,
    );
    expect(declared(weekStyles, ".focus-day")).toContain(`margin: var(--aula-space-2) ${bleed}`);
  });
});

describe("the timetable's button", () => {
  it("marks the timetable's toggle small at its end, the timetable a target itself", () => {
    expect(declared(blocks, ".cols + .more")).toContain("width: 24px");
    expect(declared(blocks, '[data-block="timetable"]:has(> .cols + .more)')).toContain(
      "grid-template-columns: minmax(0, 1fr) auto",
    );
    expect(declared(blocks, ".unfolds")).toContain("cursor: pointer");
  });
});

describe("the timetable", () => {
  it("gives a part of the bar its subject's colour, and grey without one", () => {
    expect(declared(blocks, ".bar-item")).toContain(
      "background: var(--subject, var(--aula-fill-strong))",
    );
    expect(declared(blocks, ".lesson-main")).toContain(
      "border-inline-start: 3px solid var(--subject, var(--aula-line))",
    );
  });

  it("writes on a subject's colour in black or white, whichever contrasts more", () => {
    expect(declared(blocks, ".bar-item")).toContain(
      "color: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0)",
    );
  });

  it("writes a part's icon in the colour of its text", () => {
    expect(declared(blocks, ".bar-item ha-icon")).toContain("color: inherit");
  });

  it("shows a part's name, else its abbreviation, else neither, as the card measured", () => {
    expect(declared(blocks, ".bar-short")).toContain("display: none");
    expect(declared(blocks, '.bar-item[data-fit="short"] > .bar-short')).toContain(
      "display: inline",
    );
    expect(declared(blocks, '.bar-item[data-fit="none"] > span')).toContain("display: none");
  });

  it("marks a changed lesson in a corner, in place of its icon, where it has no room for both", () => {
    expect(declared(blocks, '.bar-item[data-mark="corner"] > ha-icon')).toContain("display: none");
    expect(declared(blocks, '.bar-item.changed[data-mark="corner"]::after')).toContain(
      "clip-path: polygon(0 0, 100% 0, 100% 100%)",
    );
  });

  it("keeps an event's icon beside its title, however long", () => {
    expect(declared(blocks, ".event-row .lesson-head")).toContain("flex-wrap: nowrap");
  });
});

describe("what is never cut", () => {
  it("clamps no quote of the week plan, only the plan's notes behind Vis mere", () => {
    const clamped = ALL.flatMap(rules)
      .filter((rule) => rule.declarations.some((item) => item.includes("line-clamp")))
      .flatMap((rule) => rule.selectors);
    expect(clamped).toEqual([".plan-text.clamp"]);
    expect(declared(blocks, ".plan-text.clamp")).toContain("-webkit-line-clamp: var(--lines)");
  });

  it("keeps a time span on one line, and wraps a long subject's label", () => {
    expect(declared(base, ".span")).toContain("white-space: nowrap");
    expect(declared(base, ".label.subject")).toContain("white-space: normal");
  });

  it("draws a chosen choice's icon in the colour of its text, not grey on its dark fill", () => {
    for (const selector of [
      '.icon-choice[aria-pressed="true"] ha-icon',
      '.choice[aria-pressed="true"] ha-icon',
    ])
      expect(declared(family, selector), selector).toContain("color: var(--aula-surface)");
    expect(declared(family, ".icon-choice ha-icon")).toContain("color: var(--aula-text)");
  });

  it("keeps an institution's days, such as Man–Tors, on one line beside its hours", () => {
    expect(declared(hoursStyles, ".hours-when")).toContain("white-space: nowrap");
  });

  it("keeps the descenders of a line trimmed to its capitals, clipping it only with a margin", () => {
    const trimmed = /:is\(([^)]*)\)\s*\{\s*text-box: trim-both cap alphabetic;/.exec(next);
    const selectors = (trimmed?.[1] ?? "")
      .split(",")
      .map((item) => item.replace(/\s+/g, " ").trim());
    expect(selectors).toContain(".nx-chip-holds");
    expect(declared(next, ".nx-chip-holds")).toEqual(
      expect.arrayContaining(["overflow: clip", "overflow-clip-margin: 0.3em"]),
    );
    for (const selector of selectors) {
      const overflow = declared(next, selector).filter((item) => item.startsWith("overflow"));
      expect(overflow, selector).not.toContain("overflow: hidden");
    }
  });
});

describe("the cards' layout", () => {
  it("pads a card 16 px at every width, as Home Assistant's own cards", () => {
    const padding = rules(base).filter(
      (rule) =>
        rule.selectors.includes(".body") && rule.declarations.some((d) => d.startsWith("padding")),
    );
    expect(padding.map((rule) => rule.within)).toEqual(["", "@container aula (max-width: 359px)"]);
  });

  it("keeps a wrapping fact's icon by its first line", () => {
    expect(declared(base, ".facts")).toContain("align-items: flex-start");
    expect(declared(base, ".fact")).toContain("align-items: flex-start");
  });

  it("keeps the week card's chevrons in one column at the trailing edge", () => {
    const moved = ALL.flatMap(rules).filter(
      (rule) =>
        rule.selectors.some((item) => item.endsWith(".chevron")) &&
        rule.declarations.includes("margin-inline-start: 0"),
    );
    expect(moved.flatMap((rule) => rule.selectors)).toEqual([]);
  });
});

describe("the week card's days", () => {
  it("titles the open day a step above its blocks' headers", () => {
    expect(declared(weekStyles, ".open-title")).toContain("font-size: var(--aula-font-xl)");
    expect(declared(blocks, ".block-head")).toContain("font-size: var(--aula-font-l)");
  });

  it("frames a day the user opens as the focus day is framed", () => {
    expect(declared(weekStyles, ".day-row[open]")).toEqual(declared(weekStyles, ".focus-day"));
    expect(declared(weekStyles, ".day-row[open] > summary")).toContain("margin-inline: 0");
  });

  it("puts today's bar on the edge a row's fill and an open day's frame share, closed or open", () => {
    expect(declared(weekStyles, ".today-row::before")).toContain(
      "inset-inline-start: calc(-1 * var(--aula-bleed))",
    );
    expect(declared(weekStyles, ".holiday-row")).toContain(
      "padding: var(--aula-space-2) calc(var(--aula-space-3) - var(--aula-bleed))",
    );
  });
});

describe("a lesson's or an event's window", () => {
  it("opens at a tap anywhere on its row of the whole timetable", () => {
    expect(declared(blocks, ".lesson")).toContain("position: relative");
    expect(declared(blocks, ".opens::after")).toEqual(
      expect.arrayContaining(['content: ""', "position: absolute"]),
    );
  });

  it("has a target of 48 px to close it, and scrolls within where it is longer than the screen", () => {
    expect(declared(details, ".detail-close")).toEqual(
      expect.arrayContaining(["width: var(--aula-target)", "height: var(--aula-target)"]),
    );
    expect(declared(details, ".detail")).toContain("overflow-y: auto");
  });

  it("ends a sheet on a phone 32 px above the screen's foot and its home bar, clear of its round corners", () => {
    expect(declared(details, ".detail-body")).toContain(
      "padding: var(--aula-space-4) var(--detail-pad) var(--detail-foot)",
    );
    expect(declared(details, ".detail-body", "@media (max-width: 600px)")).toContain(
      "--detail-foot: calc(var(--aula-space-8) + env(safe-area-inset-bottom, 0px))",
    );
    expect(declared(family, ".msg-composer")).toEqual(
      expect.arrayContaining([
        "margin: 0 calc(-1 * var(--detail-pad)) calc(-1 * var(--detail-foot))",
        "padding: var(--aula-space-3) var(--detail-pad) var(--detail-foot)",
      ]),
    );
  });
});

describe("the overview", () => {
  it("ends a long name in an ellipsis rather than a second line", () => {
    expect(declared(family, ".ov-name")).toEqual(
      expect.arrayContaining([
        "overflow: hidden",
        "text-overflow: ellipsis",
        "white-space: nowrap",
      ]),
    );
  });

  it("puts what is important under what to bring in a wide row, beside nothing", () => {
    const wide = "@container aula (min-width: 840px)";
    expect(declared(family, ".look-rows .ov-rows", wide)).toContain(
      "grid-template-columns: fit-content(280px) minmax(0, 1fr)",
    );
    expect(declared(family, ".look-rows .ov-row > :not(.ov-head)", wide)).toContain(
      "grid-column: 2",
    );
  });

  it("ends a child's line under its time in an ellipsis, a tap showing it whole", () => {
    expect(declared(family, ".ov-head > .ov-small")).toEqual(
      expect.arrayContaining([
        "grid-column: 1 / -1",
        "overflow: hidden",
        "text-overflow: ellipsis",
        "white-space: nowrap",
      ]),
    );
  });

  it("shows a summary's later day only where it fits on the summary's one line", () => {
    expect(declared(family, ".ov-important-sum")).toEqual(
      expect.arrayContaining(["flex-wrap: wrap", "height: 1.3em", "overflow: hidden"]),
    );
  });
});

describe("a window", () => {
  it("keeps its head in sight as it scrolls, on the window's own background", () => {
    expect(declared(details, ".detail-head")).toEqual(
      expect.arrayContaining(["position: sticky", "top: 0"]),
    );
    expect(declared(details, ".detail-head").join(";")).toContain("--ha-dialog-surface-background");
  });

  it("runs the flag's colour down the first day of what is important, a note marked by its subject alone", () => {
    expect(declared(family, ".ov-due-day.is-first::before")).toContain(
      "background: var(--aula-warning)",
    );
    expect(declared(family, ".ov-important-line").join(";")).not.toContain("border-inline-start");
    expect(declared(family, ".note-due > li.due").join(";")).not.toContain("border-inline-start");
  });
});

describe("the board", () => {
  it("writes a tile's word at the card's own large size, its icon large beside it", () => {
    const tile = declared(family, ".board-subject");
    expect(tile).toContain("font-size: var(--aula-font-l)");
    expect(tile).toContain("height: 88px");
    expect(declared(family, ".board-subject > ha-icon")).toContain("--mdc-icon-size: 44px");
  });
});

describe("a child's picture", () => {
  it("is cut to its top, as Aula shows it, not its middle", () => {
    expect(declared(family, ".face")).toContain("object-position: 50% 4%");
  });
});

describe("a list of days", () => {
  it("marks where it goes into another week with a line, the rows after it with none", () => {
    expect(declared(family, ".week-break::after")).toContain(
      "border-top: 2px solid var(--aula-accent)",
    );
    expect(declared(family, ".week-break + li:not(.x)")).toContain("border-top: 0");
  });
});

describe("what is important on the overview", () => {
  it("stands apart from the subjects and things to bring, but close by on a narrow card such as a phone's", () => {
    const narrow = "@container aula (max-width: 599px)";
    for (const selector of [".ov-panel > .ov-important", ".ov-col > .ov-important"]) {
      expect(declared(family, selector, narrow)).toContain("margin-top: var(--aula-space-1)");
    }
  });
});

describe("a text from Aula", () => {
  it("has its lists and paragraphs set apart in every card, as the base styles them", () => {
    expect(declared(base, ".rich ul")).toContain("list-style: disc");
    expect(declared(base, ".rich ol")).toContain("list-style: decimal");
    expect(declared(base, ".rich > * + *")).toContain("margin-top: 0.75em");
    expect(declared(family, ".rich ul")).toEqual([]);
  });
});

describe("a window's two dates", () => {
  it("stand apart, each kept within its column, as iOS widens a date field of its own", () => {
    expect(declared(family, ".date-fields")).toContain("gap: var(--aula-space-3)");
    expect(declared(family, ".date-field")).toContain("min-width: 0");
    expect(declared(family, ".date-field .text-input")).toEqual(
      expect.arrayContaining(["min-width: 0", "-webkit-appearance: none", "appearance: none"]),
    );
  });
});

describe("a child's face in a chip", () => {
  it("shares the centre of the chip's round end, inset alike on its left and above and below", () => {
    expect(declared(family, ".choice")).toContain("min-height: 40px");
    expect(declared(family, ".face-choice")).toContain("padding-inline-start: var(--aula-space-1)");
    expect(declared(family, ".face-choice .face")).toEqual(
      expect.arrayContaining([
        "--aula-face: calc(40px - 2 * var(--aula-space-1))",
        "box-shadow: none",
      ]),
    );
    expect(declared(family, ".kid-face")).toEqual(
      expect.arrayContaining(["--aula-face: 40px", "min-height: var(--aula-target)"]),
    );
  });
});

describe("Komme/gå's delete button", () => {
  it("writes its text in the colour worked out to be read on the error colour", () => {
    expect(declared(presence, ".kg-sheet .filled-button.danger")).toEqual([
      "background: var(--error-color, #db4437)",
      "color: var(--kg-on-error, #000)",
    ]);
  });
});

describe("Komme/gå's stylesheet", () => {
  it("sets a warning's icon beside its text, as a banner's and an error's", () => {
    for (const selector of [".kg-banner", ".kg-error", ".kg-warning"])
      expect(declared(presence, selector)).toEqual(
        expect.arrayContaining([
          "display: flex",
          "align-items: flex-start",
          "gap: var(--aula-space-2)",
          "margin: 0",
        ]),
      );
  });

  it("styles only classes the code uses", () => {
    const sheet = presence.replace(/\/\*[\s\S]*?\*\//g, "");
    const classes = new Set(
      [...sheet.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(([, name]) => String(name)),
    );
    const code = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((path) => path.endsWith(".ts") && !path.endsWith("styles.ts"))
      .map((path) => readFileSync(`src/${path}`, "utf8"))
      .join("\n");
    expect(classes.size).toBeGreaterThan(50);
    expect(
      [...classes].filter((name) => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(code)),
    ).toEqual([]);
  });
});
