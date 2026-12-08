import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";

import { find, root, settled, tap, texts } from "./family-helpers.ts";
import { OPENING_HOURS } from "../fixtures/family.ts";
import { all, unmountAll } from "../fixtures/mount.ts";
import {
  choose,
  commands,
  presence,
  row,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

function parts(card: Parameters<typeof all>[0]): HTMLDetailsElement[] {
  return all(card, "dialog details.kg-part").map((part) => part as HTMLDetailsElement);
}

async function open(card: Parameters<typeof all>[0], name: string): Promise<void> {
  const part = find(card, `dialog details.kg-part-${name}`, undefined, HTMLDetailsElement);
  part.open = true;
  part.dispatchEvent(new Event("toggle"));
  await settled(card);
}

describe("the times sheet at a glance", () => {
  it("shows the day as a folded part each for coming, going home, who collects and more", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-part > summary .kg-part-label")).toEqual([
      "Kommer",
      "Hjem",
      "Henter",
      "Flere valg",
    ]);
    expect(texts(card, "dialog .kg-part > summary .kg-part-value").slice(0, 3)).toEqual([
      "08.00",
      "Hentes af · 15.30",
      "Lise Testesen (Mor)",
    ]);
    expect(parts(card).every((part) => !part.open)).toBe(true);
  });

  it("opens one part at a time", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await open(card, "home");
    await open(card, "entry");
    expect(parts(card).map((part) => part.open)).toEqual([true, false, false, false]);
    // The browser tells of the part the sheet closed too, which changes nothing.
    const home = find(card, "dialog details.kg-part-home", undefined, HTMLDetailsElement);
    home.dispatchEvent(new Event("toggle"));
    await settled(card);
    expect(parts(card).map((part) => part.open)).toEqual([true, false, false, false]);
    const entry = find(card, "dialog details.kg-part-entry", undefined, HTMLDetailsElement);
    entry.open = false;
    entry.dispatchEvent(new Event("toggle"));
    await settled(card);
    expect(parts(card).every((part) => !part.open)).toBe(true);
  });

  it("leaves out who collects where the child is not collected", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await open(card, "home");
    await choose(card, "Selvbestemmer");
    expect(all(card, "dialog details.kg-part-who")).toHaveLength(0);
    expect(texts(card, "dialog .kg-part-home > summary .kg-part-value")).toEqual([
      "Selvbestemmer · Ikke sat",
    ]);
  });

  it("draws the child's time within its institution's hours", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    const span = find(card, "dialog .kg-day-bar .kg-day-span", undefined, HTMLElement);
    expect(span.style.left).toBe("14.29%");
    expect(span.style.right).toBe("14.29%");
    expect(texts(card, "dialog .kg-day-bar .kg-day-ends span")).toEqual(["06.30", "17.00"]);
    expect(
      find(card, "dialog .kg-day-bar", undefined, HTMLElement).getAttribute("aria-hidden"),
    ).toBe("true");
  });
});

describe("a time chosen", () => {
  it("is chosen with the device's own picker", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).type).toBe("time");
    expect(find(card, "#kg-entry", undefined, HTMLInputElement).type).toBe("time");
  });

  it("after closing is set to the closing time, which is said", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "18:00");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("17:00");
    expect(find(card, "#kg-exit-notes", undefined, HTMLElement).textContent).toContain(
      "Lukker 17.00, så tiden er sat til 17.00.",
    );
    await write(card, "#kg-entry", "05:00");
    expect(find(card, "#kg-entry", undefined, HTMLInputElement).value).toBe("06:30");
    expect(find(card, "#kg-entry-notes", undefined, HTMLElement).textContent).toContain(
      "Åbner 06.30, så tiden er sat til 06.30.",
    );
  });

  it("for children of two institutions is held to the hours both keep open", async () => {
    for (const [ida, oskar] of [
      [
        ["07:00", "16:30"],
        ["06:30", "17:00"],
      ],
      [
        ["06:30", "17:00"],
        ["07:00", "16:30"],
      ],
    ] as const) {
      const hours = { 1001: ida, 1002: oskar };
      const { card } = await presence({
        commands: commands({
          "aula_connect/opening_hours": (message) => {
            const [opens, closes] = hours[message.child_id === 1001 ? 1001 : 1002];
            return {
              ...OPENING_HOURS,
              days: OPENING_HOURS.days.map((day) =>
                day.closed ? day : { ...day, open: opens, close: closes },
              ),
            };
          },
        }),
      });
      await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
      await write(card, "#kg-entry", "06:45");
      expect(find(card, "#kg-entry", undefined, HTMLInputElement).value).toBe("07:00");
      await write(card, "#kg-entry", "16:45");
      expect(find(card, "#kg-entry", undefined, HTMLInputElement).value).toBe("16:30");
      unmountAll();
    }
  });

  it("offers the other times used most, and sets one on a tap", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await open(card, "home");
    expect(texts(card, "dialog .kg-part-home .kg-picks button")).toEqual(["14.00", "16.00"]);
    await tap(card, "dialog .kg-part-home .kg-picks button", "16.00");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("16:00");
    expect(texts(card, "dialog .kg-changes li")).toEqual(["Hjem: 15.30 → 16.00"]);
  });

  it("says in its foot what each part changes from and to, only what changed of it", async () => {
    const { card } = await presence();
    await tap(card, row(1002, TODAY));
    await choose(card, "Hentes af");
    expect(texts(card, "dialog .kg-changes li")).toEqual(["Hjem: Ikke sat → Hentes af · Ikke sat"]);
    await choose(card, "Send hjem");
    expect(texts(card, "dialog .kg-changes li")).toEqual(["Hjem: Ikke sat → Send hjem · Ikke sat"]);
  });
});

describe("who collects", () => {
  it("offers the names used most only on a tap, and chooses one on a tap", async () => {
    const { card } = await presence();
    await tap(card, row(1001, TODAY));
    await open(card, "who");
    expect(all(card, "dialog .kg-often-name")).toHaveLength(0);
    const button = find(card, "dialog .kg-often-open", undefined, HTMLButtonElement);
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await tap(card, "dialog .kg-often-open");
    expect(texts(card, "dialog .kg-often-name")).toEqual(["Mormor Grethe"]);
    await tap(card, "dialog .kg-often-name", "Mormor Grethe");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe("Mormor Grethe");
    expect(all(card, "dialog .kg-often-name")).toHaveLength(0);
  });

  it("opens its part where Save finds it empty", async () => {
    const { card } = await presence();
    await tap(card, row(1002, TODAY));
    await choose(card, "Hentes af");
    await write(card, "#kg-entry", "09:00");
    expect(find(card, "dialog details.kg-part-who", undefined, HTMLDetailsElement).open).toBe(
      false,
    );
    await tap(card, "dialog .kg-save");
    await vi.advanceTimersByTimeAsync(0);
    expect(find(card, "dialog details.kg-part-who", undefined, HTMLDetailsElement).open).toBe(true);
    expect(root(card).activeElement?.id).toBe("kg-who");
  });
});
