import { render } from "lit";
import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import {
  childDaysOf,
  childrenOf,
  fetchEventById,
  fetchThread,
  fetchVacationRequests,
  plansOf,
  subscribeWeek,
} from "../../src/core/api.ts";
import type { CallWS, Plan } from "../../src/core/types.ts";
import type { LessonDetail } from "../../src/model/details.ts";
import { detailDialog } from "../../src/ui/details.ts";
import { LOCKS, leaveText, repeatText, seriesText } from "../../src/ui/plan-lines.ts";
import { FakeConnection, present, sendingOffContract } from "../fake-hass.ts";
import { presence as told } from "../fixtures/days.ts";
import { todayOf } from "../fixtures/family.ts";
import { all, mount } from "../fixtures/mount.ts";
import { plansOf as fixturePlans, THURSDAYS_PLAN } from "../fixtures/plans.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN, local } from "../fixtures/week.ts";
import { root, tap, texts } from "./family-helpers.ts";
import {
  choose,
  commands,
  FRIDAY,
  presence,
  row,
  save,
  sent,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

const DA = contextOf(scenarioNamed("thu-1000"));
const IDA = 1001;
const RANGE = { start: "2026-12-14", end: "2026-12-15" };

function answering(reply: unknown): CallWS {
  return vi.fn<CallWS>(() => Promise.resolve(reply as never));
}

function plan(changes: Partial<Plan>): Plan {
  return { ...THURSDAYS_PLAN, ...changes };
}

// Without the joiners and narrow spaces that keep a time together on a line.
function plain(text: string | undefined): string | undefined {
  return text?.replace(/\u2060/g, "").replace(/[\u202f\u2009\u00a0]/g, " ");
}

describe("unknown_is_shown_as_unknown", () => {
  it("reads a value of an open enum the cards do not know as unknown", async () => {
    sendingOffContract();
    const [day] = childDaysOf(
      {
        days: [
          {
            date: "2026-12-14",
            kind: "camp",
            institution: {
              open: false,
              hours: null,
              closure: { reason: "flood", name: null, start: null, end: null },
            },
            presence: { state: "teleported", phase: "floating" },
            vacation: { source: "borrowed", start: "2026-12-14", end: "2026-12-15" },
          },
        ],
      },
      RANGE,
    ).days;
    expect([day?.kind, day?.presence.state, day?.presence.phase]).toEqual([
      "unknown",
      "unknown",
      "unknown",
    ]);
    expect([day?.institution.closure?.reason, day?.vacation?.source]).toEqual([
      "unknown",
      "unknown",
    ]);

    const [planned] = plansOf(
      {
        days: [
          {
            date: "2026-12-14",
            locked: "frozen",
            plan: {
              exit_type: "by_drone",
              exit_with: {
                text: "R2 (Robot)",
                name: "R2",
                relation: null,
                group: null,
                kind: "robot",
                pickup_id: null,
                key: "r2",
              },
              series: { repeat: "monthly", start: "2026-12-07", end: null, parity: "prime" },
            },
          },
        ],
      },
      RANGE,
    ).days;
    expect(planned?.locked).toBe("unknown");
    expect(planned?.plan).toMatchObject({
      exit_type: "unknown",
      repeat: "unknown",
      parity: "unknown",
      exit_with: { text: "R2 (Robot)", kind: "unknown" },
    });

    const [child] = childrenOf({
      children: [
        {
          ...CHILDREN[0],
          sick_route: "pigeon",
          sick_report: { reported: false, can_report: false, cannot_report: "busy" },
        },
      ],
    });
    expect([child?.sick_route, child?.sick_report?.cannot_report]).toEqual(["unknown", "unknown"]);

    const connection = new FakeConnection();
    const week = vi.fn();
    await subscribeWeek(connection, present(CHILDREN[0]), RANGE, week, vi.fn());
    const lesson = (status: string) => ({
      id: status,
      start: local("2026-12-14", "08:00"),
      end: local("2026-12-14", "08:45"),
      title: "DAN",
      status,
    });
    const event = (type: string) => ({
      id: type,
      start: local("2026-12-14", "08:00"),
      end: local("2026-12-14", "09:00"),
      title: type,
      type,
    });
    connection.subscriptions[0]?.callback({
      weeks: [{ start: "2026-12-14", plan: "draft" }],
      lessons: [lesson("moved"), lesson("cancelled"), lesson("substitute")],
      events: [event("fair"), event("other")],
      tasks: [{ id: 1, date: "2026-12-14", type: "quiz" }],
    });
    const data = week.mock.calls[0]?.[0] as {
      weeks: { plan: string }[];
      lessons: { status: string | null }[];
      events: { type: string }[];
      tasks: { type: string }[];
    };
    expect(data.weeks.map((each) => each.plan)).toEqual(["unknown"]);
    expect(data.lessons.map((each) => each.status)).toEqual(["unknown", null, "substitute"]);
    expect(data.events.map((each) => each.type)).toEqual(["unknown", "other"]);
    expect(data.tasks.map((each) => each.type)).toEqual(["unknown"]);

    const answer = async (value: string) =>
      (
        await fetchEventById(
          answering({ event: { title: "Møde", answer: value } }),
          "entry",
          7,
          undefined,
          undefined,
        )
      ).details.answer;
    expect([await answer("later"), await answer("blocked")]).toEqual(["unknown", "blocked"]);

    const { messages } = await fetchThread(
      answering({
        thread: { id: 3, subject: "Tur", read: true, child_ids: [] },
        messages: [
          {
            id: "m1",
            kind: "poll",
            time: local("2026-12-14", "08:00"),
            html: "",
            attachments: [{ name: "Klistermærke", kind: "sticker", url: null }],
          },
        ],
      }),
      "entry",
      3,
    );
    expect(messages.map((each) => each.kind)).toEqual(["unknown"]);
    expect(messages[0]?.attachments.map((each) => each.kind)).toEqual(["unknown"]);

    const [request] = await fetchVacationRequests(
      answering({
        vacation_requests: [
          {
            id: 4,
            start: "2026-12-14",
            end: "2026-12-16",
            days: [
              { date: "2026-12-14", locked: "frozen" },
              { date: "2026-12-15", locked: null },
            ],
          },
        ],
      }),
      present(CHILDREN[0]),
    );
    expect(request?.days.map((each) => each.locked)).toEqual(["unknown", null]);
  });

  it("shows a presence and its phase Aula Connect does not know as unknown, waiting for no time", async () => {
    const { card } = await mount("aula-connect-overview-card", "thu-1000", {
      today: todayOf,
      day: (child, date) =>
        child.child_id === IDA && date === TODAY ? { presence: told("unknown") } : undefined,
    });
    expect(texts(card, ".presence")[0]).toBe("Fremmøde ukendt");
    expect(plain(texts(card, ".ov-big")[0])).toBe("08.00–12.55");
  });

  it("says a date of a kind Aula Connect does not know is unknown, on its row of the week", async () => {
    const { card } = await mount("aula-connect-week-card", "thu-1000", {
      config: { children: [IDA] },
      today: todayOf,
      day: (_child, date) => (date === "2026-10-30" ? { kind: "unknown" } : undefined),
    });
    expect(texts(card, ".label.unknown")).toEqual(["Dagen er ukendt"]);
  });

  it("says a lesson's status Aula Connect does not know is unknown", () => {
    const lesson: LessonDetail = {
      kind: "lesson",
      title: "Dansk",
      raw: undefined,
      color: undefined,
      day: "2026-10-30",
      start: local("2026-10-30", "10:05"),
      end: local("2026-10-30", "11:35"),
      room: undefined,
      teachers: [],
      status: { kind: "unknown" },
    };
    const container = document.createElement("div");
    render(
      detailDialog(lesson, DA, () => undefined),
      container,
    );
    expect(
      [...container.querySelectorAll(".detail-row")].map((row) =>
        row.textContent.replace(/\s+/g, " ").trim(),
      ),
    ).toEqual(["Ændring Status ukendt"]);
  });

  it("says a way home, a repeat and a lock Aula Connect does not know are unknown", () => {
    expect(leaveText(plan({ exit_type: "unknown" }), DA)).toBe("Går 15.30, hjemvej ukendt");
    expect(leaveText(plan({ exit_type: "unknown", exit: null }), DA)).toBe("Hjemvej ukendt");
    expect(repeatText(plan({ repeat: "unknown", repeat_to: null }), DA)).toBe(
      "gentages på ukendt vis",
    );
    expect(seriesText(plan({ repeat: "unknown", repeat_to: null }), TODAY, DA)).toBe(
      "gentages på ukendt vis",
    );
    expect(DA.t(LOCKS.unknown)).toBe("Låst af ukendt grund");
  });
});

describe("unknown_is_shown_as_unknown on the timetable", () => {
  it("says a lesson's status Aula Connect does not know is unknown, in the bar's list", async () => {
    const item = scenarioNamed("thu-1010");
    const { card } = await mount("aula-connect-week-card", "thu-1010", {
      config: { children: [IDA] },
      setup: (hass) => {
        hass.connection.respond = (message: Record<string, unknown>) => {
          if (message.child_id === undefined) return undefined;
          const child = present(item.children.find((each) => each.child_id === message.child_id));
          const data = item.data(child);
          return {
            ...data,
            lessons: (data.lessons ?? []).map((lesson) =>
              lesson.status === "substitute" ? { ...lesson, status: "unknown" } : lesson,
            ),
          };
        };
      },
    });
    expect(texts(card, ".daybar + .sr li")).toContain("Engelsk 12.10–12.55, Status ukendt");
  });
});

describe("a way home or a repeat Aula Connect does not know", () => {
  // Ida's today as Aula Connect sends it, with what it does not know.
  function idaToday(changes: Record<string, unknown>): ReturnType<typeof commands> {
    return commands({
      "aula_connect/plan/subscribe": (message) => {
        const plans = fixturePlans(message);
        const days = plans.days as Record<string, unknown>[];
        return {
          ...plans,
          days: days.map((day) =>
            message.child_id === IDA && day.date === TODAY && day.plan !== null
              ? { ...day, plan: { ...(day.plan as object), ...changes } }
              : day,
          ),
        };
      },
    });
  }

  it("says a day locked for a reason Aula Connect does not know, which cannot be planned", async () => {
    sendingOffContract();
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = fixturePlans(message);
          const days = plans.days as Record<string, unknown>[];
          return message.child_id === IDA
            ? {
                ...plans,
                days: days.map((day) => (day.date === FRIDAY ? { ...day, locked: "frozen" } : day)),
              }
            : plans;
        },
      }),
    });
    expect(texts(card, ".kg-coming-day li.kg-row")).toEqual([
      "I Ida Låst af ukendt grund Kan ikke planlægges.",
    ]);
    expect(all(card, `button${row(IDA, FRIDAY)}`)).toHaveLength(0);
  });

  it("is not saved as none: the way home is chosen first", async () => {
    const { card, hass } = await presence({ commands: idaToday({ exit_type: "unknown" }) });
    await tap(card, row(IDA, TODAY));
    await write(card, "#kg-entry", "07:45");
    await save(card);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(texts(card, "dialog #kg-type-error")).toEqual([
      "Hjemvejen i Aula er ukendt her. Vælg en for at gemme.",
    ]);
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.id).toBe("kg-type");
    await choose(card, "Send hjem");
    await save(card);
    expect(sent(hass, "plan/save").map((message) => message.exit_type)).toEqual(["send_home"]);
  });

  it("is not saved as never: the repeat of the series is chosen first", async () => {
    const { card, hass } = await presence({ commands: idaToday({ repeat: "unknown" }) });
    await tap(card, row(IDA, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    expect(texts(card, 'dialog .kg-step-row[data-step="repeat"] .kg-step-value')).toEqual([
      "Gentages på ukendt vis",
    ]);
    await write(card, "#kg-entry", "07:45");
    await save(card);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(all(card, "dialog .kg-repeat input:checked")).toHaveLength(0);
    expect(texts(card, "dialog #kg-repeat-error")).toEqual([
      "Gentagelsen i Aula er ukendt her. Vælg en for at gemme.",
    ]);
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.getAttribute("name")).toBe("kg-repeat");
    await choose(card, "Hver uge");
    await save(card);
    expect(sent(hass, "plan/save").map((message) => message.repeat)).toEqual(["weekly"]);
  });

  it("is kept for the day alone, which repeats nothing", async () => {
    const { card, hass } = await presence({ commands: idaToday({ repeat: "unknown" }) });
    await tap(card, row(IDA, TODAY));
    await write(card, "#kg-entry", "07:45");
    await save(card);
    expect(sent(hass, "plan/save").map((message) => [message.repeat, message.scope])).toEqual([
      ["never", "day"],
    ]);
  });
});
