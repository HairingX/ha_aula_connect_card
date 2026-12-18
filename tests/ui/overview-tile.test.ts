import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { MINUTE_MS, TICK_DELAY_MS } from "../../src/core/clock.ts";
import { setLook } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { goneHomeOf, todayOf } from "../fixtures/family.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { plansOf, THURSDAYS } from "../fixtures/plans.ts";
import { local } from "../fixtures/week.ts";
import { find, tap, texts, windowText } from "./family-helpers.ts";
import { commands, presence, TODAY, usePresenceTests } from "./presence-helpers.ts";

usePresenceTests();

const OVERVIEW = "aula-connect-overview-card";
const IDA = 1001;

// Ida's plan today, as Coming and going has it, with `fields` over her Thursdays'.
function idaPlan(fields: Record<string, unknown> | null) {
  return commands({
    "aula_connect/plan/subscribe": (message) => {
      const plans = plansOf(message);
      if (message.child_id !== IDA) return plans;
      const days = plans.days as Record<string, unknown>[];
      return {
        ...plans,
        days: days.map((day) =>
          day.date === TODAY
            ? { ...day, plan: fields === null ? null : { ...THURSDAYS, ...fields } }
            : day,
        ),
      };
    },
  });
}

// Ida's day as it is now, with `presence` over her own.
function ida(presence: Record<string, unknown>) {
  return (child: Child): Record<string, unknown> => {
    const day = todayOf(child);
    return child.child_id === IDA
      ? { ...day, presence: { ...(day.presence as Record<string, unknown>), ...presence } }
      : day;
  };
}

// Without the joiners and narrow spaces that keep a time together on a line.
function plain(text: string | null | undefined): string | undefined {
  return text?.replace(/\u2060/g, "").replace(/[\u202f\u2009\u00a0]/g, " ");
}

function head(card: Card): [string | undefined, string | undefined] {
  return [
    plain(texts(card, ".ov-big")[0]),
    plain(find(card, '[data-detail="small|1001"]').getAttribute("title")),
  ];
}

describe("a child's head on the overview", () => {
  it("waits for the child to come by its plan, and says how it goes home", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      today: ida({ status: "not_present", check_in: null }),
      commands: idaPlan({}),
    });
    expect(head(card)).toEqual([
      "Kommer 08.00",
      "hentes 15.30 af Mor · skole 08.00–12.55 · åbent til 17.00",
    ]);
    expect(texts(card, ".presence")).toEqual(["Ikke tjekket ind", "Ikke tjekket ind"]);
  });

  it("waits for the child to come by Aula's day without a plan, and says who collects it", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      today: ida({ status: "not_present", check_in: null }),
      commands: idaPlan(null),
    });
    expect(head(card)).toEqual([
      "Kommer 07.00",
      "hentes 15.30 af Mor · skole 08.00–12.55 · åbent til 17.00",
    ]);
  });

  it("marks on the clock the time a child is due, and that it is late once it has passed", async () => {
    const dots = async (clock: string): Promise<string[]> => {
      setLook("board");
      const { card } = await presence({
        tag: OVERVIEW,
        clock,
        today: ida({ status: "not_present", check_in: null }),
        config: { board: { clock: "analog" } },
        commands: idaPlan({}),
      });
      return all(card, ".clock-dot").map((dot) => dot.getAttribute("class") ?? "");
    };
    expect(await dots(local(TODAY, "07:30"))).toEqual(["clock-dot due", "clock-dot due"]);
    expect(await dots(local(TODAY, "10:00"))).toEqual(["clock-dot late", "clock-dot late"]);
    const { card } = await presence({ tag: OVERVIEW, config: { board: { clock: "analog" } } });
    expect(all(card, ".clock-dot").map((dot) => dot.querySelector("text")?.textContent)).toEqual([
      "⌂",
      "!",
    ]);
  });

  it.each<[string, Record<string, unknown> | null, string, string]>([
    ["collected by a parent", {}, "Mor henter 15.30", "skole"],
    ["collected by someone its plan does not name", { exit_with: null }, "Hentes 15.30", "skole"],
    [
      "going home with another child",
      { exit_type: "go_home_with", exit_with: "Alma" },
      "Går hjem 15.30",
      "med Alma · skole",
    ],
    ["sent home", { exit_type: "send_home", exit_with: null }, "Sendes hjem 15.30", "skole"],
    [
      "deciding itself",
      {
        exit_type: "self_decider",
        exit: null,
        self_decider_start: "14:00",
        self_decider_end: "15:00",
      },
      "Går selv 14.00–15.00",
      "skole",
    ],
    ["going at a time", { exit_type: null, exit_with: null }, "Går 15.30", "skole"],
    [
      "deciding itself without its times",
      { exit_type: "self_decider", exit: null, exit_with: null },
      "08.00–12.55",
      "selvbestemmer",
    ],
    ["collected as Aula's day says, without a plan", null, "Mor henter 15.30", "skole"],
  ])("says when a child there goes home: %s", async (_name, plan, big, small) => {
    const { card } = await presence({ tag: OVERVIEW, commands: idaPlan(plan) });
    const [shownBig, shownSmall] = head(card);
    expect(shownBig).toBe(big);
    expect(shownSmall?.startsWith(small)).toBe(true);
  });

  it("says when a child there without a plan or anyone to collect it goes", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      today: ida({ exit_with: null }),
      commands: idaPlan(null),
    });
    expect(head(card)[0]).toBe("Går 15.30");
    const { card: unplanned } = await presence({
      tag: OVERVIEW,
      today: ida({ exit_with: null, planned_exit: null }),
      commands: idaPlan(null),
    });
    expect(head(unplanned)[0]).toBe("08.00–12.55");
  });

  it("says how long a child gone home was there, and when it came and went", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      clock: local(TODAY, "15:30"),
      today: (child) => (child.child_id === IDA ? goneHomeOf(child) : todayOf(child)),
    });
    expect(texts(card, ".presence")[0]).toBe("Gået 15.10");
    expect(head(card)).toEqual([
      "I skole 8 t 5 min",
      "mødt 07.05 · gået 15.10 · skole 08.00–12.55 · åbent til 17.00",
    ]);
    const { card: short } = await presence({
      tag: OVERVIEW,
      clock: local(TODAY, "15:30"),
      today: ida({ status: "checked_out", check_in: "07:05", check_out: "07:50" }),
    });
    expect(head(short)[0]).toBe("I skole 45 min");
  });

  it("opens today's window from the presence of a child gone home once the overview shows the next day", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      clock: local(TODAY, "17:30"),
      today: goneHomeOf,
    });
    expect(texts(card, ".presence")[0]).toBe("I dag: Gået 15.10");
    await tap(card, '[data-detail="presence|1001"]');
    const text = windowText(card);
    expect(text).toContain("Ida i dag");
    expect(text).toContain("kom 07.05");
    expect(text.match(/15\.10/g)).toHaveLength(1);
    expect(text).toContain("I skole 8 t 5 min");
    expect(text).toContain("Tider i dag Hentes 15.30 af Mor");
    expect(text).not.toContain("i morgen");
    await tap(card, ".detail-close");
    await tap(card, ".ov-big");
    expect(windowText(card)).toContain("Gem i morgen");
  });

  it("counts under now in today's window how long a child that came is there, minute by minute", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      clock: local(TODAY, "10:42"),
      today: ida({ status: "present", check_in: "07:49", check_out: null }),
    });
    await tap(card, '[data-detail="presence|1001"]');
    expect(texts(card, "dialog .detail-ticket .detail-under")).toEqual(["I skole 2 t 53 min"]);
    await vi.advanceTimersByTimeAsync(MINUTE_MS + TICK_DELAY_MS);
    await card.updateComplete;
    expect(texts(card, "dialog .detail-ticket .detail-under")).toEqual(["I skole 2 t 54 min"]);
  });

  it("says a child gone home without the time it came by its presence alone", async () => {
    const { card } = await presence({
      tag: OVERVIEW,
      clock: local(TODAY, "15:30"),
      today: ida({ status: "checked_out", check_in: null, check_out: "15:10" }),
    });
    expect(texts(card, ".presence")[0]).toBe("Gået 15.10");
    expect(head(card)).toEqual(["08.00–12.55", "åbent til 17.00"]);
  });

  it("says it in English", async () => {
    const { card } = await presence({ tag: OVERVIEW, language: "en" });
    expect(texts(card, ".presence")[0]).toBe("Arrived 7:05 AM");
    expect(head(card)[0]).toBe("Mor collects 3:30 PM");
    expect(head(card)[1]?.startsWith("school 8:00 AM")).toBe(true);
  });

  it("opens the child's window from the line under the time, which opens the institution's hours", async () => {
    const { card } = await presence({ tag: OVERVIEW });
    await tap(card, '[data-detail="small|1001"]');
    expect(windowText(card)).toContain("Ida i dag");
    await tap(card, '[data-detail="child-hours|1001"]');
    expect(windowText(card)).toContain("Åbningstider");
  });
});
