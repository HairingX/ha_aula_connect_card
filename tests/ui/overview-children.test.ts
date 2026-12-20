import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, setLook } from "../../src/core/selection.ts";
import type { Child, PackItem, Task, WeekData } from "../../src/core/types.ts";
import { NOTE_FOLD, NOTE_FOLD_ROWS } from "../../src/ui/overview-children.ts";
import { FOLD_SLACK } from "../../src/ui/primitives.ts";
import { lostCommand, present, rejectedWith, wsError, type FakeHass } from "../fake-hass.ts";
import { todayOf } from "../fixtures/family.ts";
import { plansOf, THURSDAYS } from "../fixtures/plans.ts";
import { all, mount, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, packItem } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, windowText } from "./family-helpers.ts";

const OVERVIEW = "aula-connect-overview-card";
const THURSDAY = "2026-10-29";
const IDA = 1001;
const IDA_CHILD = present(CHILDREN[0]);

const BAG = packItem("Idrætstaske", {
  subject: "IDR",
  contents: [
    { name: "Håndklæde", icon: null },
    { name: "Indesko", icon: null },
  ],
});
const BOTTLE = packItem("Drikkedunk", { subject: "IDR" });
const LUNCH = packItem("Madpakke");

/** Ida's fortnight with her things on Thursday, and what was ticked of them and her tasks. */
function week(
  { packed = [], done = [] }: { packed?: readonly string[]; done?: readonly number[] } = {},
  pack: readonly PackItem[] = [BAG, BOTTLE, LUNCH],
) {
  return (child: Child): WeekData => {
    const data = scenarioNamed("thu-1000").data(child);
    if (child.child_id !== IDA) return data;
    return {
      ...data,
      tasks: (data.tasks ?? []).map((task): Task => ({
        ...task,
        done: done.includes(Number(task.id)),
      })),
      pack: {
        [THURSDAY]: pack.map((thing) => ({ ...thing, packed: packed.includes(thing.name) })),
      },
    };
  };
}

function options(more: Partial<MountOptions> = {}): MountOptions {
  return {
    today: todayOf,
    week: week(),
    commands: {
      "aula_connect/pack/tick": () => ({}),
      "aula_connect/task/tick": () => ({}),
    },
    ...more,
  };
}

function ticks(hass: FakeHass): Record<string, unknown>[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => String(message.type).endsWith("/tick"));
}

/** Sends Ida's week anew, as Aula Connect does after a tick. */
async function resend(card: Card, hass: FakeHass, data: WeekData): Promise<void> {
  for (const each of hass.connection.active)
    if (each.message.type === "aula_connect/week/subscribe" && each.message.child_id === IDA)
      each.callback(data);
  await settled(card);
}

const WAIT = "Kan ændres, når forbindelsen er tilbage.";

/** What every tick of the card is described by, once each, where each waits for the connection. */
function waiting(card: Card): string[] {
  const buttons = all(card, "[data-tick]");
  expect(buttons.length).toBeGreaterThan(0);
  return [
    ...new Set(
      buttons.map((button) => {
        expect(button.getAttribute("aria-disabled")).toBe("true");
        const id = button.getAttribute("aria-describedby") ?? "";
        return root(card).getElementById(id)?.textContent.trim() ?? `no note ${id}`;
      }),
    ),
  ];
}

function pressed(card: Card, selector: string): string[] {
  return all(card, selector).map((item) => item.getAttribute("aria-pressed") ?? "");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/aula");
});

afterEach(async () => {
  unmountAll();
  forget();
  window.localStorage.clear();
  reloadSelection();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await new Promise((resolve) => setImmediate(resolve));
});

describe("the overview in rows", () => {
  it("offers to add to Husk for a child who brings nothing, where the login allows it", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(texts(card, ".nx-pack-none .nx-label")).toEqual(["Husk"]);
    expect(texts(card, ".nx-pack-none .nx-count")).toEqual(["Intet"]);
    expect(texts(card, ".nx-pack-none .pack-add")).toEqual(["Tilføj"]);
    await tap(card, ".nx-pack-none .pack-add");
    expect(texts(card, "dialog .detail-title")).toEqual(["Ret hvad der skal med"]);
    unmountAll();
    const children = CHILDREN.map((child) => ({
      ...child,
      allowed: child.allowed.filter((change) => change !== "pack_changes"),
    }));
    const other = await mount(OVERVIEW, "thu-1000", options({ children }));
    expect(all(other.card, ".nx-pack-none")).toEqual([]);
  });

  it("shows what to bring by subject, how much is packed, and who collects the child", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: week({ packed: ["Idrætstaske"] }) }),
    );
    expect(texts(card, ".nx-child .ov-big")[0]).toBe("Mor henter 15.30");
    expect(texts(card, ".nx-pack .nx-pack-head .nx-count")).toEqual(["1 af 3 pakket"]);
    expect(texts(card, ".nx-pack-for")).toEqual(["Idræt", "Hele dagen"]);
    expect(texts(card, ".nx-chip-name")).toEqual(["Idrætstaske", "Drikkedunk", "Madpakke"]);
    expect(texts(card, ".nx-chip-holds")).toEqual(["Håndklæde · Indesko"]);
    expect(
      all(card, ".nx-chip-tick .nx-chip-icon").map((cell) => [
        cell.getAttribute("icon"),
        cell.getAttribute("aria-hidden"),
      ]),
    ).toEqual([
      ["mdi:bag-personal", "true"],
      ["mdi:cup-water", "true"],
      ["mdi:food-apple-outline", "true"],
    ]);
    expect(pressed(card, ".nx-chip-tick")).toEqual(["true", "false", "false"]);
    expect(texts(card, ".nx-chip-more .sr")).toEqual(["Vis Idrætstaske"]);
    await tap(card, ".nx-chip-more");
    expect(windowText(card)).toContain("Håndklæde");
  });

  it("ticks a thing packed at once, for its day alone, and keeps what Aula Connect sends", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        commands: {
          "aula_connect/pack/tick": () =>
            new Promise((resolve) => {
              answer = resolve;
            }),
        },
      }),
    );
    await tap(card, ".nx-chip-tick", "Drikkedunk");
    expect(ticks(hass)).toEqual([
      {
        type: "aula_connect/pack/tick",
        entry_id: "entry-a",
        child_id: IDA,
        date: THURSDAY,
        thing: "Drikkedunk",
        done: true,
      },
    ]);
    expect(pressed(card, ".nx-chip-tick")).toEqual(["false", "true", "false"]);
    expect(texts(card, ".nx-pack .nx-pack-head .nx-count")).toEqual(["1 af 3 pakket"]);
    await resend(card, hass, week({ packed: ["Drikkedunk"] })(IDA_CHILD));
    answer({});
    await settled(card);
    expect(pressed(card, ".nx-chip-tick")).toEqual(["false", "true", "false"]);
    expect(all(card, ".nx-tick-error")).toHaveLength(0);
  });

  it("shows the last of two quick taps, sent in turn", async () => {
    const answers: ((value: unknown) => void)[] = [];
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        commands: {
          "aula_connect/pack/tick": () =>
            new Promise((resolve) => {
              answers.push(resolve);
            }),
        },
      }),
    );
    await tap(card, ".nx-chip-tick", "Madpakke");
    await tap(card, ".nx-chip-tick", "Madpakke");
    expect(ticks(hass).map((message) => message.done)).toEqual([true, false]);
    present(answers[0])({});
    await settled(card);
    expect(pressed(card, ".nx-chip-tick")[2]).toBe("false");
    present(answers[1])({});
    await settled(card);
    expect(pressed(card, ".nx-chip-tick")[2]).toBe("false");
  });

  it.each([
    [
      wsError("not_found", "No such thing", "thing_not_brought"),
      "Det kan ikke længere få et flueben. Siden viser det, der gælder nu.",
    ],
    [wsError("unknown_error", "Boom"), "Fluebenet blev ikke gemt. Prøv igen."],
    [lostCommand(), "Fluebenet blev ikke gemt. Prøv igen."],
  ])("shows a tick not kept as it was, and says why: %s", async (error, said) => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { "aula_connect/pack/tick": () => rejectedWith(error) } }),
    );
    await tap(card, ".nx-chip-tick", "Madpakke");
    expect(pressed(card, ".nx-chip-tick")[2]).toBe("false");
    expect(texts(card, ".nx-tick-error")).toEqual([said]);
  });

  it("waits with every tick for the connection while it is down, as every change does", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: week({ done: [3] }) }),
    );
    hass.connection.emit("disconnected");
    await settled(card);
    expect(waiting(card)).toEqual([WAIT]);
    await tap(card, ".nx-chip-tick", "Madpakke");
    await tap(card, ".nx-done-tick");
    expect(ticks(hass)).toEqual([]);
    expect(all(card, ".nx-tick-error")).toHaveLength(0);
    hass.connection.emit("ready");
    await settled(card);
    expect(all(card, '[data-tick][aria-disabled="true"]')).toHaveLength(0);
    await tap(card, ".nx-chip-tick", "Madpakke");
    expect(ticks(hass)).toHaveLength(1);
  });

  it("marks a thing to bring and homework done after their words, as the homework still to do", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: week({ done: [3] }) }));
    const buttons = all(card, ".nx-chip-tick, .nx-done-tick, .nx-task-tick");
    expect(all(card, ".nx-chip-tick").length).toBeGreaterThan(0);
    expect(all(card, ".nx-done-tick").length).toBeGreaterThan(0);
    expect(buttons.map((button) => button.lastElementChild?.classList.contains("nx-mark"))).toEqual(
      buttons.map(() => true),
    );
    expect(
      all(card, ".nx-chip-tick").map((button) =>
        button.firstElementChild?.classList.contains("nx-chip-icon"),
      ),
    ).toEqual(all(card, ".nx-chip-tick").map(() => true));
  });

  it("shows the first of the next days in full, and each later day as one line a tap opens", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    const ida = present(all(card, ".nx-child")[0]);
    const heads = [...ida.querySelectorAll(".nx-day-head")].map((head) =>
      head.textContent.replace(/⁠/g, "").replace(/\s+/g, " ").trim(),
    );
    expect(heads).toEqual([
      "I dag torsdag 29. okt. 1 lektie",
      "I morgen fredag 30. okt. 2 noter 2 lektier",
      "Mandag 2. nov. 2 noter 1 lektie",
      "Tirsdag 3. nov. 1 note 1 lektie",
      "Onsdag 4. nov. 1 lektie",
    ]);
    const expanded = () =>
      [...ida.querySelectorAll("button.nx-day-head")].map((head) =>
        head.getAttribute("aria-expanded"),
      );
    expect(expanded()).toEqual(["true", "false", "false", "false", "false"]);
    expect(ida.querySelectorAll(".nx-day.is-open")).toHaveLength(1);
    expect(ida.querySelectorAll(".nx-task")).toHaveLength(1);
    expect(ida.querySelectorAll(".nx-day:not(.is-open) :is(.nx-tasks, .plan)")).toHaveLength(0);
    expect(ida.querySelectorAll(".nx-day.is-open .nx-day-notes")).toHaveLength(0);
    const folded = ida.querySelector<HTMLElement>(".nx-day .plan-text");
    expect(folded?.style.getPropertyValue("--lines").trim()).toBe(
      String(NOTE_FOLD_ROWS + FOLD_SLACK),
    );
    await tap(card, "button.nx-day-head", "Mandag");
    expect(expanded()).toEqual(["true", "false", "true", "false", "false"]);
    expect(ida.querySelectorAll(".nx-task")).toHaveLength(2);
    await tap(card, "button.nx-day-head", "I dag");
    expect(expanded()).toEqual(["false", "false", "true", "false", "false"]);
    expect(ida.querySelector(".nx-day.is-flagged .nx-day-word")?.textContent).toBe("I dag");
    expect(all(card, ".nx-day-count ha-icon")).toHaveLength(1);
    expect(texts(card, ".nx-days-head .nx-label")).toEqual([
      "De næste skoledage",
      "De næste skoledage",
    ]);
  });

  it("ticks a task done into one line, and flags only the day that matters while its homework is left", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    const button = find(card, ".nx-task-tick", undefined, HTMLElement);
    expect(button.getAttribute("aria-label")).toBe("Lavet: Dansk");
    await tap(card, ".nx-task-tick");
    expect(ticks(hass)).toEqual([
      {
        type: "aula_connect/task/tick",
        entry_id: "entry-a",
        child_id: IDA,
        task_id: "3",
        date: THURSDAY,
        done: true,
      },
    ]);
    await resend(card, hass, week({ done: [3] })(IDA_CHILD));
    const ida = present(all(card, ".nx-child")[0]);
    expect(ida.querySelectorAll(".nx-task")).toHaveLength(0);
    expect(
      [...ida.querySelectorAll(".nx-done-line")].map((line) =>
        line.textContent.replace(/⁠/g, "").replace(/\s+/g, " ").trim(),
      ),
    ).toEqual(["Dansk · Lektie til i dag: Læsebogen s. 38+39"]);
    expect(all(card, ".nx-day.is-flagged, .nx-day-count ha-icon")).toHaveLength(0);
    await tap(card, ".nx-done-tick");
    expect(ticks(hass).at(-1)).toMatchObject({ task_id: "3", done: false });
  });

  it("goes to the week from the next days, and leaves the way out where the dashboard has no week", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    const navigate = vi.spyOn(window.history, "pushState");
    await tap(card, ".nx-week");
    expect(navigate).toHaveBeenCalled();
    unmountAll();
    const without = await mount(
      OVERVIEW,
      "thu-1000",
      options({ config: { paths: { week: false } } }),
    );
    expect(all(without.card, ".nx-week")).toHaveLength(0);
  });

  it("shows every one of the next days in full in columns, with more of each note", async () => {
    setLook("columns");
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    expect(all(card, ".ov-cols .nx-child.ov-col")).toHaveLength(2);
    expect(all(card, ".ov-aside")).toHaveLength(1);
    const ida = present(all(card, ".nx-child")[0]);
    expect(ida.querySelectorAll(".nx-day.is-open")).toHaveLength(5);
    expect(ida.querySelectorAll("button.nx-day-head, .nx-day-notes")).toHaveLength(0);
    expect(ida.querySelectorAll(".nx-task")).toHaveLength(6);
    const folded = ida.querySelector<HTMLElement>(".nx-day .plan-text");
    expect(folded?.style.getPropertyValue("--lines").trim()).toBe(String(NOTE_FOLD + FOLD_SLACK));
  });

  it("names a day a week or more ahead by its weekday, with its date once", async () => {
    setLook("columns");
    const later = (child: Child): WeekData => {
      const data = week()(child);
      return {
        ...data,
        tasks: (data.tasks ?? [])
          .map((task): Task => (task.id === "7" ? { ...task, date: "2026-11-05" } : task))
          .filter((task) => task.date === THURSDAY || task.date === "2026-11-05"),
      };
    };
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: later }));
    const ida = present(all(card, ".nx-child")[0]);
    const last = [...ida.querySelectorAll(".nx-day-head")].at(-1);
    expect(last?.textContent.replace(/\s+/g, " ").trim()).toBe("Torsdag 5. nov. 1 lektie");
  });

  it("says nothing of things or days without them", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: week({}, []) }));
    expect(all(card, ".nx-pack")).toHaveLength(0);
  });
});

describe("the overview's board, the children's own", () => {
  beforeEach(() => {
    setLook("board");
  });

  it("shows each child's day, things and homework, and nothing that is the family's", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: week({ done: [3] }) }));
    expect(all(card, ".ov-aside, .ov-attention-strip, .ov-band")).toHaveLength(0);
    expect(all(card, ".ov-small")).toHaveLength(0);
    expect(texts(card, ".nx-panel .ov-big")[0]).toBe("Mor henter 15.30");
    expect(texts(card, ".nx-tile-name")).toEqual(["Idrætstaske", "Drikkedunk", "Madpakke"]);
    expect(texts(card, ".nx-tile-held")).toEqual(["Håndklæde", "Indesko"]);
    expect(texts(card, ".nx-panel .board-head")).toContain("Lektier og noter");
    expect(all(card, ".nx-week")).toHaveLength(0);
    expect(texts(card, ".nx-done-tick")).toEqual(["Dansk · Lektie til i dag: Læsebogen s. 38+39"]);
    expect(all(card, ".nx-task-icon").length).toBeGreaterThan(0);
  });

  it("takes a task's tick back from its line", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: week({ done: [3] }) }),
    );
    await tap(card, ".nx-done-tick");
    expect(ticks(hass).map((message) => [message.task_id, message.done])).toEqual([["3", false]]);
  });

  it("shows what a task done says on its line, and calls one that says nothing homework", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        week: (child) => {
          const data = week({ done: [3, 7, 10] })(child);
          return {
            ...data,
            tasks: (data.tasks ?? []).map((task) => {
              if (task.id === "3") return { ...task, subject: "" };
              if (task.id === "7") return { ...task, subject: "", title: null, content: "" };
              return task;
            }),
          };
        },
      }),
    );
    expect(texts(card, ".nx-done-tick")).toEqual([
      "Lektie til i dag: Læsebogen s. 38+39",
      "Lektie",
      "Engelsk · Glosetest · Øv ugens gloser.",
    ]);
  });

  it("folds what is all packed into one line, which a tap opens", async () => {
    const { card, hass } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ week: week({ packed: ["Idrætstaske", "Drikkedunk", "Madpakke"] }) }),
    );
    expect(texts(card, ".nx-all-packed")).toEqual(["Alt er pakket"]);
    expect(all(card, ".nx-tile")).toHaveLength(0);
    await tap(card, ".nx-all-packed");
    expect(all(card, ".nx-tile.is-packed")).toHaveLength(3);
    await tap(card, ".nx-tile-tick", "Madpakke");
    expect(ticks(hass).map((message) => [message.thing, message.done])).toEqual([
      ["Madpakke", false],
    ]);
  });

  it("waits with every tile for the connection while it is down", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", options());
    hass.connection.emit("disconnected");
    await settled(card);
    expect(all(card, ".nx-tile-tick").length).toBeGreaterThan(0);
    expect(waiting(card)).toEqual([WAIT]);
    await tap(card, ".nx-tile-tick", "Madpakke");
    expect(ticks(hass)).toEqual([]);
  });

  it("says a child on a vacation is off, without its school hours or its pill", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        commands: {
          "aula_connect/vacation/list": (message) =>
            message.child_id === 1002
              ? {
                  vacations: [
                    { id: 1, start: THURSDAY, end: "2026-10-31", comment: "", editable: true },
                  ],
                }
              : { vacations: [] },
        },
      }),
    );
    const oskar = present(all(card, ".nx-panel")[1]);
    expect(oskar.querySelector(".nx-away")?.textContent.replace(/\s+/g, " ").trim()).toBe(
      "Fri i dag Ferie/fri til fre. 30. okt.",
    );
    expect(oskar.querySelector(".presence")).toBeNull();
    expect(oskar.querySelector(".ov-big")).toBeNull();
    expect(oskar.querySelector(".board-tiles")).toBeNull();
  });

  it("shows tomorrow's subjects by its weekday's word once today's school is over", async () => {
    const { card } = await mount(OVERVIEW, "thu-1930", { week: week() });
    expect(texts(card, ".nx-panel > .board-head")[0]).toBe("I morgen har du");
  });

  it("opens a thing's window from its tile", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", options());
    await tap(card, ".nx-tile-more");
    expect(root(card).querySelector("dialog")).not.toBeNull();
  });
});

describe("the overview's heads and odd days", () => {
  beforeEach(() => {
    setLook("rows");
  });

  // Oskar on a vacation today and tomorrow.
  const OSKAR_AWAY = {
    "aula_connect/vacation/list": (message: Record<string, unknown>) =>
      message.child_id === 1002
        ? {
            vacations: [{ id: 1, start: THURSDAY, end: "2026-10-31", comment: "", editable: true }],
          }
        : { vacations: [] },
  };

  it("shows a child on a vacation by its pill alone, without its lessons or things", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({ commands: { ...options().commands, ...OSKAR_AWAY } }),
    );
    const [ida, oskar] = all(card, ".nx-child");
    expect(present(oskar).querySelector(".presence.away")).not.toBeNull();
    expect(present(oskar).querySelectorAll(".ov-bar, .nx-pack, .ov-small, .ov-big")).toHaveLength(
      0,
    );
    expect(present(ida).querySelectorAll(".ov-bar, .nx-pack, .ov-small")).toHaveLength(3);
    expect(all(card, ".ov-head.is-side")).toHaveLength(2);
  });

  it("names who collects the child from its plan, and says how else it goes home", async () => {
    const plan = (fields: Record<string, unknown>) =>
      options({
        commands: {
          ...options().commands,
          "aula_connect/plan/subscribe": (message) => {
            const plans = plansOf(message);
            const days = plans.days as Record<string, unknown>[];
            return {
              ...plans,
              days: days.map((day) =>
                day.date === THURSDAY && message.child_id === IDA
                  ? { ...day, plan: { ...THURSDAYS, ...fields } }
                  : day,
              ),
            };
          },
        },
      });
    const heads: string[] = [];
    for (const fields of [
      {},
      { exit_type: "go_home_with" },
      { exit_type: "send_home", exit_with: null },
    ]) {
      const { card } = await mount(OVERVIEW, "thu-1000", plan(fields));
      heads.push(texts(card, ".nx-child .ov-big")[0] ?? "");
      unmountAll();
    }
    expect(heads).toEqual(["Mor henter 15.30", "Går hjem 15.30", "Sendes hjem 15.30"]);
  });

  it("shows homework without a subject, a title or a text", async () => {
    const odd = (child: Child): WeekData => {
      const data = week()(child);
      return {
        ...data,
        tasks: (data.tasks ?? []).map((task): Task => {
          if (task.id === "3") return { ...task, subject: "", title: null };
          if (task.id === "7") return { ...task, subject: "", title: "Glosetest", content: "" };
          return task;
        }),
      };
    };
    setLook("columns");
    const { card } = await mount(OVERVIEW, "thu-1000", options({ week: odd }));
    const labels = all(card, ".nx-task-tick").map((tick) => tick.getAttribute("aria-label"));
    expect(labels.slice(0, 3)).toEqual([
      "Lavet: Lektie til i dag: Læsebogen s. 38+39",
      "Lavet: Dansk",
      "Lavet: Glosetest",
    ]);
    setLook("board");
    await settled(card);
    expect(all(card, '.nx-task-icon ha-icon[icon="mdi:book-outline"]').length).toBeGreaterThan(0);
  });

  it("leaves out the next days and what is brought where a child's week could not be read", async () => {
    const { card } = await mount(
      OVERVIEW,
      "thu-1000",
      options({
        setup: (hass) => {
          hass.connection.feeds = {
            "aula_connect/week/subscribe": (message) => {
              if (message.child_id === IDA) throw wsError("not_found", "Child not found");
              return undefined;
            },
          };
        },
      }),
    );
    const ida = present(all(card, ".nx-child")[0]);
    expect(ida.querySelectorAll(".nx-days, .nx-pack")).toHaveLength(0);
    setLook("board");
    await settled(card);
    const panel = present(all(card, ".nx-panel")[0]);
    expect(panel.querySelectorAll(".nx-days, .nx-board-pack, .board-tiles")).toHaveLength(0);
  });
});
