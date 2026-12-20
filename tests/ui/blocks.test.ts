import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { dayContent, type EmptyKind } from "../../src/model/blocks.ts";
import { buildDays } from "../../src/model/days.ts";
import { subjectNamer } from "../../src/model/subjects.ts";
import { emptyText } from "../../src/ui/blocks.ts";
import { present } from "../fake-hass.ts";
import { weekDates } from "../fixtures/days.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN, weekData, ZONE } from "../fixtures/week.ts";

const item = scenarioNamed("thu-1930");
const ctx = contextOf(item);
const days = buildDays(
  item.data(present(CHILDREN[0])),
  { start: "2026-10-26", end: "2026-11-09" },
  ZONE,
);
const content = dayContent(
  present(days[4]),
  {
    namer: subjectNamer([]),
    changes: [],
    things: [],
    used: [],
    weekPlan: true,
    dates: weekDates(item.data(present(CHILDREN[0])), { start: "2026-10-26", end: "2026-11-09" }),
    planMissing: new Set<string>(),
    zone: ZONE,
  },
  new Date(item.clock),
  false,
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
});

afterEach(() => {
  unmountAll();
  forget();
  vi.useRealTimers();
});

describe("a block with nothing to show", () => {
  it("says why in the block's own words", () => {
    const kinds: EmptyKind[] = ["noImportant", "planMissing", "noWeekPlan", "noTimetable"];
    expect(kinds.map((kind) => emptyText(kind, { ...content, planMissing: 45 }, ctx))).toEqual([
      "Intet markeret som vigtigt.",
      "Ugeplanen for uge 45 er ikke i Aula endnu.",
      "Ingen ugeplan i Aula.",
      "Intet skema i Aula.",
    ]);
  });
});

describe("an important note", () => {
  it("shows only the parts it has: no head without a subject or a title, no empty text", async () => {
    const note = (id: number, title: string | null, text: string) => ({
      id,
      date: "2026-10-30",
      type: "task",
      title,
      content: text,
      subject: "",
      group: "",
      author: "",
    });
    const { card } = await mount("aula-connect-week-card", "thu-1930", {
      config: { children: [1001] },
      week: (_child, start) => {
        const data = weekData(start);
        return {
          ...data,
          tasks: [
            ...(data.tasks ?? []).filter((task) => task.date !== "2026-10-30"),
            note(901, null, "Husk madpakke."),
            note(902, "Glosetest", ""),
          ],
        };
      },
    });
    const notes = all(card, '.focus-day [data-block="task"] .hw:not(.note-pack)');
    expect(notes).toHaveLength(2);
    const [bare, titled] = notes;
    expect(bare?.textContent).toContain("Husk madpakke.");
    expect(bare?.querySelector(".note-head")).toBeNull();
    expect(titled?.querySelector(".note-text")).toBeNull();
    expect(titled?.querySelector(".note-title")?.textContent).toBe("Glosetest");
  });

  it("shows a note with its paragraphs, bold, lists and links, important or of the plan", async () => {
    const note = (id: number, type: "task" | "comment") => ({
      id,
      date: "2026-10-30",
      type,
      title: null,
      content:
        '<p><strong>Husk</strong> <a href="https://example.com/opgave">opgaven</a>.</p><p>Og:</p><ul><li>Saks</li></ul>',
      subject: "",
      group: "",
      author: "",
    });
    const { card } = await mount("aula-connect-week-card", "thu-1930", {
      config: { children: [1001] },
      week: (_child, start) => {
        const data = weekData(start);
        return {
          ...data,
          tasks: [
            ...(data.tasks ?? []).filter((task) => task.date !== "2026-10-30"),
            note(901, "task"),
            note(902, "comment"),
          ],
        };
      },
    });
    for (const selector of ['.focus-day [data-block="task"] .note-text', ".focus-day .plan-text"]) {
      const [text] = all(card, selector);
      expect(
        [...present(text).querySelectorAll(":scope > p")].map((p) => p.textContent.trim()),
      ).toEqual(["Husk opgaven.", "Og:"]);
      expect(present(text).querySelector("strong")?.textContent).toBe("Husk");
      expect(present(text).querySelector("a")?.getAttribute("href")).toBe(
        "https://example.com/opgave",
      );
      expect(present(text).querySelector("li")?.textContent.trim()).toBe("Saks");
    }
    expect(all(card, ".focus-day .plan-text")[0]?.classList.contains("clamp")).toBe(true);
  });
});
