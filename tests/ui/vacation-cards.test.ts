import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { fetchVacationRequests } from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, rememberSender, selection } from "../../src/core/selection.ts";
import type { Change, Child } from "../../src/core/types.ts";
import { requestGroups } from "../../src/model/absence.ts";
import { requestLine } from "../../src/ui/vacation-requests.ts";
import { present, sendingOffContract, wsError } from "../fake-hass.ts";
import { REQUESTS, SECOND_ENTRY, todayOf, VACATIONS } from "../fixtures/family.ts";
import { todayFacts, withRequestsListed } from "../fixtures/days.ts";
import { all, mount, text, unmountAll, type Card, type MountOptions } from "../fixtures/mount.ts";
import { listed } from "../fixtures/listed.ts";
import { wireRequests } from "../fixtures/wire.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import {
  after,
  checks,
  LOST,
  NOT_DONE,
  NOT_DONE_UNANSWERED,
  outcomes,
  UNKNOWN,
} from "./outcome-helpers.ts";

const PRESENCE = "aula-connect-presence-card";

function mountVacation(scenario: string, options: MountOptions = {}): ReturnType<typeof mount> {
  return mount(PRESENCE, scenario, {
    ...options,
    tab: "absence",
    config: { sick: false, ...options.config },
  });
}
const [IDA, OSKAR] = CHILDREN as [Child, Child];
const CLOSE = "dialog .window-actions .text-button";

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

/** The children, their entry allowing only the changes given. */
function allowing(allowed: readonly Change[]): Child[] {
  return CHILDREN.map((child) => ({ ...child, allowed }));
}

/** Oskar's requests and vacations; Ida has none. */
function commands(overrides: Commands = {}): Commands {
  return withRequestsListed({
    "aula_connect/vacation_request/list": (message) =>
      message.child_id === OSKAR.child_id ? REQUESTS : { vacation_requests: [] },
    "aula_connect/vacation_request/answer": () => null,
    "aula_connect/vacation/list": (message) =>
      message.child_id === OSKAR.child_id ? VACATIONS : { vacations: [] },
    "aula_connect/vacation/create": () => null,
    "aula_connect/vacation/delete": () => null,
    ...overrides,
  });
}

function sent(
  card: { calls: readonly (readonly unknown[])[] },
  kind: string,
): Record<string, unknown>[] {
  return card.calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

async function day(card: Card, index: number, choice: "Kommer" | "Kommer ikke"): Promise<void> {
  const buttons = all(card, `dialog .answer-day:nth-child(${String(index)}) .choice`);
  present(buttons[choice === "Kommer" ? 0 : 1] as HTMLButtonElement | undefined).click();
  await settled(card);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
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

describe("the vacation requests in the Ferie/fri card", () => {
  it("lists the requests awaiting an answer first, the vacations, and those answered folded", async () => {
    const { card } = await mountVacation("thu-1000", { today: todayOf, commands: commands() });
    expect(texts(card, ".family-head")).toEqual(["Mangler svar", "Meldt"]);
    expect(texts(card, ".block-head .label.count")).toEqual(["3 meldt"]);
    expect(texts(card, ".family-title")).toEqual([
      "Juleferie",
      "29.–30. oktober",
      "21.–23. december",
      "16. februar",
      "Ferien: 15.–16. feb.",
    ]);
    expect(texts(card, ".family-sub")).toEqual([
      "21.–23. dec. · Svar senest 20. nov.",
      "Oskar",
      "Oskar · Til bedsteforældre",
      "Oskar",
      "15.–16. feb.",
    ]);
    expect(texts(card, ".family-fold summary")).toEqual(["Besvarede (1)"]);
    const ends = all(card, ".family-row > ha-icon").map((mark) => [
      mark.getAttribute("icon"),
      mark.getAttribute("aria-label"),
    ]);
    expect(ends).toEqual([
      ["mdi:chevron-right", null],
      ["mdi:check-circle", "Besvaret"],
    ]);
  });

  it("says why the requests cannot be had, and still shows the vacations", async () => {
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => {
          throw wsError("home_assistant_error", "Aula is down");
        },
      }),
    });
    expect(texts(card, ".alert")).toEqual(["Aula kunne ikke læses lige nu. Prøv igen senere."]);
    expect(texts(card, ".family-head")).toEqual(["Meldt"]);
  });

  it("says an error the requests and the vacations both meet once", async () => {
    const old = (): never => {
      throw wsError("unknown_command", "Unknown command.");
    };
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": old,
        "aula_connect/vacation/list": old,
      }),
    });
    expect(all(card, ".alert")).toHaveLength(1);
  });

  it("answers a request day by day, with times on the days the child comes", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands(),
    });
    await tap(card, ".family-row", "Juleferie");
    expect(windowText(card)).toContain("Giv besked om, hvilke dage jeres barn kommer i SFO.");
    expect(windowText(card)).toContain("Svar senest 20. nov.");
    expect(all(card, "dialog .answer-split-toggle")).toEqual([]);
    const send = (): HTMLButtonElement => find(card, "dialog .filled-button", "Send svar");
    await day(card, 1, "Kommer");
    await day(card, 2, "Kommer ikke");
    await day(card, 3, "Kommer ikke");
    expect(all(card, "dialog .answer-day:nth-child(1) input")).toHaveLength(2);
    await type(card, "dialog .answer-day:nth-child(1) .answer-time:nth-child(1) input", "08:00");
    await type(card, "dialog .answer-day:nth-child(1) .answer-time:nth-child(2) input", "15:00");
    await type(card, "dialog textarea", "Tak");
    expect(send().disabled).toBe(false);
    expect(windowText(card)).toContain("Svaret sendes for Oskar");
    const before = sent(hass.callWS.mock, "vacation_request/list").length;
    send().click();
    await settled(card);
    expect(sent(hass.callWS.mock, "vacation_request/answer")).toEqual([
      {
        type: "aula_connect/vacation_request/answer",
        entry_id: "entry-a",
        child_id: 1002,
        vacation_request_id: 91,
        days: [
          { date: "2026-12-21", is_coming: true, entry: "08:00", exit: "15:00" },
          { date: "2026-12-22", is_coming: false },
          { date: "2026-12-23", is_coming: false },
        ],
        comment: "Tak",
      },
    ]);
    expect(windowText(card)).toContain("Svaret er sendt for Oskar");
    expect(sent(hass.callWS.mock, "vacation_request/list").length).toBeGreaterThan(before);
    await tap(card, "dialog .filled-button", "Færdig");
    expect(windowText(card)).toBe("");
  });

  it("sends an answer as it is written, and says Aula Connect's refusal at the day it names", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/answer": () => {
          throw wsError("service_validation_error", "x", "vacation_request_times_missing", {
            date: "2026-12-21",
          });
        },
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    expect(find(card, "dialog .filled-button", "Send svar").disabled).toBe(true);
    await day(card, 1, "Kommer");
    expect(find(card, "dialog .filled-button", "Send svar").disabled).toBe(false);
    await tap(card, "dialog .filled-button", "Send svar");
    expect(sent(hass.callWS.mock, "vacation_request/answer")[0]?.days).toEqual([
      { date: "2026-12-21", is_coming: true },
    ]);
    expect(texts(card, "dialog .answer-day:nth-child(1) .field-error")).toEqual([
      "Intet blev sendt: angiv tiderne for dagen.",
    ]);
    expect(texts(card, "dialog .answer-day:nth-child(2) .field-error")).toEqual([]);
  });

  it("says how to write a time it cannot read, as every time field does", async () => {
    const { card } = await mountVacation("thu-1000", { today: todayOf, commands: commands() });
    await tap(card, ".family-row", "Juleferie");
    await day(card, 1, "Kommer");
    await day(card, 2, "Kommer ikke");
    await day(card, 3, "Kommer ikke");
    await type(card, "dialog .answer-day:nth-child(1) .answer-time:nth-child(1) input", "08:00");
    await type(card, "dialog .answer-day:nth-child(1) .answer-time:nth-child(2) input", "snart");
    expect(texts(card, 'dialog .window-note[role="alert"]')).toEqual(["Skriv tiden som 14.30."]);
    expect(find(card, "dialog .filled-button", "Send svar").disabled).toBe(true);
    await type(card, "dialog .answer-day:nth-child(1) .answer-time:nth-child(2) input", "15.00");
    expect(texts(card, 'dialog .window-note[role="alert"]')).toEqual([]);
  });

  it("says in English Aula Connect's refusal of a day left unanswered", async () => {
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      language: "en",
      commands: commands({
        "aula_connect/vacation_request/answer": () => {
          throw wsError("service_validation_error", "x", "vacation_request_day_unanswered", {
            date: "2026-12-23",
          });
        },
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    await day(card, 1, "Kommer ikke");
    await tap(card, "dialog .filled-button", "Send answer");
    expect(texts(card, "dialog .answer-day:nth-child(3) .field-error")).toEqual([
      "Nothing was sent: this day has no answer.",
    ]);
  });

  it("writes the times of a day as Home Assistant's profile does, in 12 hours", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands(),
      language: "en",
      setup: (fake) => {
        fake.locale.time_format = "12";
      },
    });
    await tap(card, ".family-row", "Juleferie");
    for (const [index, choice] of [
      [1, 0],
      [2, 1],
      [3, 1],
    ] as const) {
      const buttons = all(card, `dialog .answer-day:nth-child(${String(index)}) .choice`);
      present(buttons[choice] as HTMLButtonElement | undefined).click();
      await settled(card);
    }
    const field = (index: number): HTMLInputElement =>
      find(
        card,
        `dialog .answer-day:nth-child(1) .answer-time:nth-child(${String(index)}) input`,
        undefined,
        HTMLInputElement,
      );
    expect(field(1).type).toBe("text");
    expect(field(1).inputMode).toBe("text");
    field(1).dispatchEvent(new FocusEvent("blur"));
    await settled(card);
    expect(field(1).value).toBe("");
    await type(card, "dialog .answer-day:nth-child(1) .answer-time:nth-child(1) input", "8 am");
    expect(field(1).value).toBe("8 am");
    field(1).dispatchEvent(new FocusEvent("blur"));
    await settled(card);
    expect(field(1).value.replace(/\s/g, " ")).toBe("8:00 AM");
    await type(card, "dialog .answer-day:nth-child(1) .answer-time:nth-child(2) input", "soon");
    field(2).dispatchEvent(new FocusEvent("blur"));
    await settled(card);
    expect(field(2).value).toBe("soon");
    expect(field(2).getAttribute("aria-invalid")).toBe("true");
    await type(card, "dialog .answer-day:nth-child(1) .answer-time:nth-child(2) input", "3:00 PM");
    field(2).dispatchEvent(new FocusEvent("blur"));
    await settled(card);
    expect(field(2).getAttribute("aria-invalid")).toBe("false");
    find(card, "dialog .filled-button", "Send answer").click();
    await settled(card);
    expect(sent(hass.callWS.mock, "vacation_request/answer")[0]).toMatchObject({
      days: [
        { date: "2026-12-21", is_coming: true, entry: "08:00", exit: "15:00" },
        { date: "2026-12-22", is_coming: false },
        { date: "2026-12-23", is_coming: false },
      ],
    });
  });

  it("request_today_is_locked_by_its_reason, and nothing is answered once the deadline has passed", async () => {
    const started = {
      ...present(REQUESTS.vacation_requests[1]),
      id: 93,
      missing_answer: true,
      start: "2026-10-28",
      end: "2026-10-30",
      days: ["2026-10-28", "2026-10-29", "2026-10-30"].map((date) => ({
        date,
        is_coming: null,
        entry: null,
        exit: null,
      })),
    };
    const late = {
      ...present(REQUESTS.vacation_requests[0]),
      deadline: "2026-10-28",
      deadline_passed: true,
    };
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": (message) =>
          message.child_id === OSKAR.child_id
            ? { vacation_requests: [late, started] }
            : { vacation_requests: [] },
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    expect(windowText(card)).toContain("Fristen er overskredet");
    expect(all(card, "dialog .choice:not(:disabled)")).toEqual([]);
    await tap(card, ".detail-close");
    await tap(card, ".family-row", "Ferien");
    const disabled = all(card, "dialog .answer-day").map(
      (row) => present(row.querySelector("button")).disabled,
    );
    expect(disabled).toEqual([true, true, false]);
    expect(texts(card, "dialog .answer-day .field-help")).toEqual([
      "I dag eller overstået: Aula tager svar fra i morgen",
      "I dag eller overstået: Aula tager svar fra i morgen",
    ]);
    expect(all(card, "dialog .answer-time")).toEqual([]);
    await day(card, 3, "Kommer");
    await tap(card, "dialog .filled-button", "Send svar");
    expect(sent(hass.callWS.mock, "vacation_request/answer")[0]?.days).toEqual([
      { date: "2026-10-30", is_coming: true },
    ]);
  });

  it("says a day locked for a reason Aula Connect does not know cannot be answered", async () => {
    sendingOffContract();
    const started = {
      ...present(REQUESTS.vacation_requests[1]),
      id: 94,
      missing_answer: true,
      start: "2026-11-02",
      end: "2026-11-04",
      days: ["2026-11-02", "2026-11-03"].map((date, index) => ({
        date,
        is_coming: null,
        entry: null,
        exit: null,
        locked: index === 0 ? "frozen" : null,
      })),
    };
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": (message) =>
          message.child_id === OSKAR.child_id
            ? { vacation_requests: [started] }
            : { vacation_requests: [] },
      }),
    });
    await tap(card, ".family-row", "Ferien");
    expect(
      all(card, "dialog .answer-day").map((row) => present(row.querySelector("button")).disabled),
    ).toEqual([true, false]);
    expect(texts(card, "dialog .answer-day .field-help")).toEqual([
      "Kan ikke besvares, af ukendt grund",
    ]);
  });

  it("says why an answer was not sent, naming the child", async () => {
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/answer": () => {
          throw wsError("not_found", "Gone", "vacation_request_not_found");
        },
      }),
    });
    await tap(card, ".family-fold summary");
    await tap(card, ".family-row", "Ferien");
    await tap(card, "dialog .filled-button", "Send svar");
    expect(windowText(card)).toContain("Oskar: Aula har ikke længere denne ferieanmodning.");
  });

  it("asks again when the number awaiting an answer changes", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands(),
    });
    const before = sent(hass.callWS.mock, "vacation_request/list").length;
    hass.connection.listChildren(
      CHILDREN.map((child) =>
        child.child_id === OSKAR.child_id
          ? {
              ...child,
              ...todayFacts(todayOf(child), "2026-10-29").child,
              vacation_requests_pending: 0,
            }
          : { ...child, ...todayFacts(todayOf(child), "2026-10-29").child },
      ),
    );
    await settled(card);
    expect(sent(hass.callWS.mock, "vacation_request/list")).toHaveLength(before + 1);
  });
});

describe("a request asked of two children", () => {
  const both = (): Commands => commands({ "aula_connect/vacation_request/list": () => REQUESTS });

  it("is one row, and one answer sent for each child", async () => {
    const { card, hass } = await mountVacation("thu-1000", { today: todayOf, commands: both() });
    expect(texts(card, ".family-title")[0]).toBe("Juleferie");
    // The Christmas request, Oskar's two vacations, the day both answered they do not come,
    // and the answered request.
    expect(all(card, ".family-row .face")).toHaveLength(2 + 1 + 1 + 2 + 2);
    await tap(card, ".family-row", "Juleferie");
    expect(windowText(card)).toContain("Ida og Oskar");
    for (const index of [1, 2, 3]) await day(card, index, "Kommer ikke");
    expect(windowText(card)).toContain("Svaret sendes for Ida og Oskar");
    await tap(card, "dialog .filled-button", "Send svar");
    expect(
      sent(hass.callWS.mock, "vacation_request/answer").map((message) => [
        message.child_id,
        message.days,
      ]),
    ).toEqual(
      [IDA, OSKAR].map((child) => [
        child.child_id,
        ["2026-12-21", "2026-12-22", "2026-12-23"].map((date) => ({ date, is_coming: false })),
      ]),
    );
    expect(windowText(card)).toContain("Svaret er sendt for Ida og Oskar");
  });

  it("splits a day where the children differ, and joins it again", async () => {
    const { card, hass } = await mountVacation("thu-1000", { today: todayOf, commands: both() });
    await tap(card, ".family-row", "Juleferie");
    expect(texts(card, "dialog .field-help")).toEqual([
      "Svaret for hver dag gælder Ida og Oskar. Har de forskellige tider, eller kommer kun den ene, så ret dagen hver for sig.",
    ]);
    expect(
      texts(card, "dialog .answer-day:nth-child(1) .answer-for > span:not(.ov-minis)"),
    ).toEqual(["Gælder Ida og Oskar"]);
    await tap(card, "dialog .answer-day:nth-child(1) .answer-split-toggle", "Ret hver for sig");
    expect(texts(card, "dialog .answer-who span:not(.face)")).toEqual(["Ida", "Oskar"]);
    await tap(card, "dialog .answer-day:nth-child(1) .answer-split-toggle", "Samme svar til alle");
    expect(all(card, "dialog .answer-child")).toEqual([]);
    await tap(card, "dialog .answer-day:nth-child(1) .answer-split-toggle");
    const [idaComes, , , oskarStays] = all(card, "dialog .answer-day:nth-child(1) .choice");
    present(idaComes as HTMLButtonElement | undefined).click();
    present(oskarStays as HTMLButtonElement | undefined).click();
    await settled(card);
    await type(card, "dialog .answer-child:nth-child(1) .answer-time:nth-child(1) input", "08:00");
    await type(card, "dialog .answer-child:nth-child(1) .answer-time:nth-child(2) input", "12:00");
    await day(card, 2, "Kommer ikke");
    await day(card, 3, "Kommer ikke");
    await tap(card, "dialog .filled-button", "Send svar");
    expect(
      sent(hass.callWS.mock, "vacation_request/answer").map((message) => [
        message.child_id,
        (message.days as unknown[])[0],
      ]),
    ).toEqual([
      [1001, { date: "2026-12-21", is_coming: true, entry: "08:00", exit: "12:00" }],
      [1002, { date: "2026-12-21", is_coming: false }],
    ]);
  });

  it("starts split on a day the children were answered differently", async () => {
    const answered = (coming: boolean) => ({
      vacation_requests: [
        {
          ...present(REQUESTS.vacation_requests[1]),
          days: [
            { date: "2027-02-15", is_coming: coming, entry: null, exit: null },
            { date: "2027-02-16", is_coming: false, entry: null, exit: null },
          ],
        },
      ],
    });
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": (message) =>
          answered(message.child_id === OSKAR.child_id),
      }),
    });
    expect(texts(card, ".family-fold summary")).toEqual(["Besvarede (1)"]);
    await tap(card, ".family-fold summary");
    await tap(card, ".family-row", "Ferien");
    expect(all(card, "dialog .answer-day:nth-child(1) .answer-child")).toHaveLength(2);
    expect(all(card, "dialog .answer-day:nth-child(2) .answer-child")).toEqual([]);
  });

  it("starts a day a child's request lacks unanswered for that child", async () => {
    const staying = present(REQUESTS.vacation_requests[0]).days.map((date) => ({
      ...date,
      is_coming: false,
    }));
    const full = {
      vacation_requests: [{ ...present(REQUESTS.vacation_requests[0]), days: staying }],
    };
    const short = {
      vacation_requests: [{ ...present(REQUESTS.vacation_requests[0]), days: staying.slice(0, 2) }],
    };
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": (message) =>
          message.child_id === OSKAR.child_id ? short : full,
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    expect(all(card, "dialog .answer-day:nth-child(3) .answer-child")).toHaveLength(2);
    expect(all(card, "dialog .answer-day:nth-child(1) .answer-child")).toEqual([]);
  });

  it("keeps every child's answers and names shown while they are sent, and says answered once sent", async () => {
    const pending: (() => void)[] = [];
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": () =>
          new Promise((resolve) => {
            pending.push(() => {
              resolve(null);
            });
          }),
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    await tap(card, "dialog .answer-day:nth-child(1) .answer-split-toggle", "Ret hver for sig");
    const [idaComes, , , oskarStays] = all(card, "dialog .answer-day:nth-child(1) .choice");
    present(idaComes as HTMLButtonElement | undefined).click();
    present(oskarStays as HTMLButtonElement | undefined).click();
    await settled(card);
    await type(card, "dialog .answer-child:nth-child(1) .answer-time:nth-child(1) input", "08:00");
    await type(card, "dialog .answer-child:nth-child(1) .answer-time:nth-child(2) input", "12:00");
    await day(card, 2, "Kommer ikke");
    await day(card, 3, "Kommer ikke");
    const shown = (): string[][] => [
      texts(card, "dialog .answer-who span:not(.face)"),
      texts(card, "dialog .answer-for > span:not(.ov-minis)"),
    ];
    const before = shown();
    expect(before).toEqual([
      ["Ida", "Oskar"],
      ["Gælder Ida og Oskar", "Gælder Ida og Oskar"],
    ]);
    await tap(card, "dialog .filled-button", "Send svar");
    expect(shown()).toEqual(before);
    present(pending.shift())();
    await settled(card);
    expect(windowText(card)).toContain("Svaret er sendt for Ida");
    expect(shown()).toEqual(before);
    present(pending.shift())();
    await settled(card);
    expect(windowText(card)).toContain("Svaret er sendt for Ida og Oskar");
    expect(texts(card, "dialog .label")).toEqual(["Besvaret"]);
  });

  it("names the child left to answer for where the answer for the other was sent", async () => {
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": (message) => {
          if (message.child_id === OSKAR.child_id)
            throw wsError("home_assistant_error", "Aula is down");
          return null;
        },
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    for (const index of [1, 2, 3]) await day(card, index, "Kommer ikke");
    await tap(card, "dialog .filled-button", "Send svar");
    expect(texts(card, "dialog .answer-for > span:not(.ov-minis)")).toEqual([
      "Gælder Oskar",
      "Gælder Oskar",
      "Gælder Oskar",
    ]);
    expect(all(card, "dialog .answer-split-toggle")).toEqual([]);
    expect(texts(card, "dialog .label")).toEqual(["Mangler svar"]);
  });

  it("sends again only for the child whose answer failed, closed by Luk once one answer is sent", async () => {
    let failing = true;
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": (message) => {
          if (failing && message.child_id === OSKAR.child_id)
            throw wsError("home_assistant_error", "Aula is down");
          return null;
        },
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    for (const index of [1, 2, 3]) await day(card, index, "Kommer ikke");
    expect(texts(card, CLOSE)).toEqual(["Annullér"]);
    await tap(card, "dialog .filled-button", "Send svar");
    expect(windowText(card)).toContain("Svaret er sendt for Ida");
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    expect(windowText(card)).toContain("Oskar: ");
    expect(windowText(card)).toContain("Svaret sendes for Oskar");
    failing = false;
    await tap(card, "dialog .filled-button", "Send svar");
    expect(
      sent(hass.callWS.mock, "vacation_request/answer").map((message) => message.child_id),
    ).toEqual([1001, 1002, 1002]);
    expect(windowText(card)).toContain("Svaret er sendt for Ida og Oskar");
  });

  it("sends no answer for the next child once one fails, as every window stops, and both again on a tap", async () => {
    let failing = true;
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": (message) => {
          if (failing && message.child_id === IDA.child_id)
            throw wsError("home_assistant_error", "Aula is down");
          return null;
        },
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    for (const index of [1, 2, 3]) await day(card, index, "Kommer ikke");
    await tap(card, "dialog .filled-button", "Send svar");
    const children = (): unknown[] =>
      sent(hass.callWS.mock, "vacation_request/answer").map((message) => message.child_id);
    expect(children()).toEqual([1001]);
    expect(windowText(card)).toContain("Ida: ");
    expect(windowText(card)).not.toContain("Svaret er sendt");
    expect(texts(card, CLOSE)).toEqual(["Annullér"]);
    failing = false;
    await tap(card, "dialog .filled-button", "Send svar");
    expect(children()).toEqual([1001, 1001, 1002]);
    expect(windowText(card)).toContain("Svaret er sendt for Ida og Oskar");
  });

  it("shows an answer it is sending only as being sent, not as another change listed", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    for (const index of [1, 2, 3]) await day(card, index, "Kommer ikke");
    find(card, "dialog .filled-button", "Send svar").click();
    await settled(card);
    const key = present(
      hass.requests.findLast((each) => each.type === "aula_connect/vacation_request/answer"),
    );
    hass.connection.unsettled.push({
      ...listed({ id: "u-own", command: "vacation_request/answer", status: "sending" }),
      children: [IDA.child_id],
      about: {
        from: null,
        to: null,
        request_id: present(sent(hass.callWS.mock, "vacation_request/answer")[0])
          .request_id as number,
      },
      fingerprint: String(key.request),
    });
    hass.connection.listUnsettled();
    await settled(card);
    expect(windowText(card)).toContain("Sender");
    expect(windowText(card)).not.toContain("På vej til Aula");
    answer(null);
    await settled(card);
    answer(null);
    await settled(card);
  });
});

describe("a request's state", () => {
  it("offers no answer where answering is turned off, and sends none", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      children: allowing(["vacations"]),
      today: todayOf,
      commands: commands(),
    });
    await tap(card, ".family-row", "Juleferie");
    expect(windowText(card)).not.toContain("slået fra");
    expect(all(card, "dialog .answer-day")).toEqual([]);
    expect(all(card, "dialog .window-actions")).toEqual([]);
    expect(sent(hass.callWS.mock, "vacation_request/answer")).toEqual([]);
  });

  it("answers from a guardian whose entry allows it", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      children: [...allowing([]), ...SECOND_ENTRY],
      today: todayOf,
      commands: commands(),
      config: { children: [1002] },
    });
    await tap(card, ".family-fold summary");
    await tap(card, ".family-row", "Ferien");
    await day(card, 1, "Kommer ikke");
    await day(card, 2, "Kommer ikke");
    await tap(card, "dialog .filled-button", "Send svar");
    expect(sent(hass.callWS.mock, "vacation_request/answer")).toMatchObject([
      { entry_id: "entry-b", child_id: 1002 },
    ]);
  });

  it("says its days, and by when to answer it where it has a deadline and no answer yet", async () => {
    const ctx = contextOf(scenarioNamed("thu-1000"));
    const request = present(
      (await fetchVacationRequests(() => Promise.resolve(wireRequests(REQUESTS)), OSKAR))[0],
    );
    const line = (changes: Record<string, unknown>): string =>
      requestLine(
        present(
          requestGroups([
            { child: OSKAR, entry: OSKAR, data: [{ ...request, end: "2026-12-23", ...changes }] },
          ])[0],
        ),
        ctx,
      ).replace(/\u2060/g, "");
    expect(line({})).toBe("21.–23.\u00a0dec. · Svar senest 20.\u00a0nov.");
    expect(line({ deadline: null })).toBe("21.–23.\u00a0dec.");
    expect(line({ missing_answer: false })).toBe("21.–23.\u00a0dec.");
  });
});

describe("the vacation card", () => {
  it("lists the vacations not over yet, each deletable where Aula lets it", async () => {
    const { card } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
      }),
    });
    expect(texts(card, "li.family-row .family-title")).toEqual([
      "29.–30. oktober",
      "21.–23. december",
    ]);
    expect(texts(card, "li.family-row .family-sub")).toEqual([
      "Oskar",
      "Oskar · Til bedsteforældre",
    ]);
    expect(texts(card, "li.family-row .label")).toEqual(["I gang"]);
    expect(all(card, ".family-row .icon-button")).toHaveLength(1);
  });

  it("offers no deleting a vacation Aula Connect lists without the id it is deleted by", async () => {
    const { card } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/list": () => ({
          vacations: [{ start: "2026-12-21", end: "2026-12-24", comment: "", editable: true }],
        }),
      }),
    });
    expect(texts(card, "li.family-row .family-title")).toEqual(["21.–23. december"]);
    expect(all(card, ".family-row .icon-button")).toEqual([]);
  });

  it("names in the head of the window that registers a vacation the one child it is for", async () => {
    const { card } = await mountVacation("thu-1000", { config: { children: [IDA.child_id] } });
    await tap(card, '[data-detail="vacation-add"]');
    expect(texts(card, "dialog .detail-meta")).toEqual(["Ida"]);
    const { card: both } = await mountVacation("thu-1000");
    await tap(both, '[data-detail="vacation-add"]');
    expect(texts(both, "dialog .detail-meta")).toEqual([]);
  });

  it("counts the days a request is answered the child does not come as its vacation", async () => {
    const answered = {
      ...present(REQUESTS.vacation_requests[1]),
      title: "Vinterferie",
      days: ["2027-02-15", "2027-02-16", "2027-02-17", "2027-02-18"].map((date, index) => ({
        date,
        is_coming: index === 2,
        entry: null,
        exit: null,
      })),
    };
    const covered = {
      ...answered,
      id: 95,
      days: [{ ...present(answered.days[1]), date: "2026-12-22" }],
    };
    const { card } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation_request/list": (message) =>
          message.child_id === OSKAR.child_id
            ? { vacation_requests: [answered, covered] }
            : { vacation_requests: [] },
      }),
    });
    expect(texts(card, "li.family-row .family-title")).toEqual([
      "29.–30. oktober",
      "21.–23. december",
      "15.–16. februar",
      "18. februar",
    ]);
    expect(texts(card, "li.family-row .family-sub").slice(2)).toEqual([
      "Oskar · Vinterferie",
      "Oskar · Vinterferie",
    ]);
    expect(all(card, ".family-row .icon-button")).toHaveLength(1);
  });

  it("says when there is no vacation, or why the vacations cannot be had", async () => {
    const { card } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/list": () => ({ vacations: [] }),
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
      }),
    });
    expect(texts(card, ".empty-line")).toEqual(["Ingen ferie/fri meldt"]);
    expect(texts(card, ".block-head .label")).toEqual([]);
    unmountAll();
    const { card: failing } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/list": () => {
          throw wsError("unknown_command", "Unknown command.");
        },
      }),
    });
    expect(text(failing)).toContain("Installér eller opdatér integrationen");
  });

  it("deletes a vacation once confirmed", async () => {
    const { card, hass } = await mountVacation("thu-1000", { commands: commands() });
    await tap(card, ".family-row .icon-button");
    expect(windowText(card)).toContain("Slet ferie/fri for Oskar?");
    expect(all(card, "dialog .face-choice")).toEqual([]);
    expect(windowText(card)).toContain("Til bedsteforældre");
    await tap(card, "dialog .filled-button", "Slet");
    expect(sent(hass.callWS.mock, "vacation/delete")).toEqual([
      { type: "aula_connect/vacation/delete", entry_id: "entry-a", vacation_id: 71 },
    ]);
    expect(windowText(card)).toContain("Ferien er slettet");
  });

  it("says why a vacation was not deleted", async () => {
    const { card } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/list": () => ({
          vacations: [{ ...present(VACATIONS.vacations[0]), comment: "" }],
        }),
        "aula_connect/vacation/delete": () => {
          throw wsError("home_assistant_error", "Aula is down");
        },
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .filled-button", "Slet");
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu.");
  });

  it("registers a vacation for the children chosen, from each guardian's entry", async () => {
    rememberSender(1002, "entry-b");
    const { card, hass } = await mountVacation("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      commands: commands(),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    expect(texts(card, "dialog .face-choice span:not(.face)")).toEqual(["Ida", "Oskar"]);
    const add = (): HTMLButtonElement => find(card, "dialog .filled-button", "Meld ferie/fri");
    expect(add().disabled).toBe(true);
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    expect(
      find(card, "dialog .date-field:nth-child(2) input", undefined, HTMLInputElement).value,
    ).toBe("2026-11-02");
    await type(card, "dialog .date-field:nth-child(2) input", "2026-11-04");
    await type(card, "dialog textarea", "Besøg ");
    expect(texts(card, "dialog .field-count")).toEqual(["6 af 250 tegn"]);
    expect(windowText(card)).toContain("Ferie/fri for Ida og Oskar: 2.–4. november");
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .face-choice", "Oskar");
    expect(add().disabled).toBe(true);
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .face-choice", "Oskar");
    add().click();
    await settled(card);
    expect(sent(hass.callWS.mock, "vacation/create")).toEqual([
      {
        type: "aula_connect/vacation/create",
        entry_id: "entry-a",
        child_ids: [1001],
        start: "2026-11-02",
        end: "2026-11-05",
        comment: "Besøg",
      },
      {
        type: "aula_connect/vacation/create",
        entry_id: "entry-b",
        child_ids: [1002],
        start: "2026-11-02",
        end: "2026-11-05",
        comment: "Besøg",
      },
    ]);
    expect(windowText(card)).toContain("Ferien er meldt");
  });

  it("says for whom and for which days the vacation is registered once it is", async () => {
    const { card } = await mountVacation("thu-1000", { commands: commands() });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-23");
    await type(card, "dialog .date-field:nth-child(2) input", "2026-11-25");
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(texts(card, "dialog .done-line")).toEqual([
      "Ferien er meldt for Oskar: 23.–25. november",
    ]);
  });

  it("registers again only from the guardian's entry where it failed, saying for whom it is, closed by Luk", async () => {
    rememberSender(1002, "entry-b");
    let failing = true;
    const { card, hass } = await mountVacation("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      commands: commands({
        "aula_connect/vacation/create": (message) => {
          if (message.entry_id === "entry-b" && failing)
            throw wsError("home_assistant_error", "Aula is down");
          return null;
        },
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    expect(texts(card, CLOSE)).toEqual(["Annullér"]);
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(windowText(card)).toContain("Meldt for Ida.");
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu.");
    expect(find(card, 'dialog input[type="date"]', undefined, HTMLInputElement).disabled).toBe(
      true,
    );
    expect(find(card, "dialog .face-choice", "Ida").disabled).toBe(true);
    // The child it failed for stays chosen: unticked, the window would say it finished.
    expect(find(card, "dialog .face-choice", "Oskar").disabled).toBe(true);
    expect(find(card, "dialog .face-choice", "Oskar").getAttribute("aria-pressed")).toBe("true");
    failing = false;
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(sent(hass.callWS.mock, "vacation/create").map((message) => message.entry_id)).toEqual([
      "entry-a",
      "entry-b",
      "entry-b",
    ]);
    expect(windowText(card)).toContain("Ferien er meldt");
  });

  it("deletes again only what was not deleted where it failed, saying for whom it is, closed by Luk", async () => {
    rememberSender(1002, "entry-b");
    let failing = true;
    const shared = { vacations: [present(VACATIONS.vacations[0])] };
    const { card, hass } = await mountVacation("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      commands: commands({
        "aula_connect/vacation/list": () => shared,
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/delete": (message) => {
          if (message.entry_id === "entry-b" && failing)
            throw wsError("home_assistant_error", "Aula is down");
          return null;
        },
      }),
    });
    await tap(card, ".family-row .icon-button");
    expect(texts(card, CLOSE)).toEqual(["Annullér"]);
    await tap(card, "dialog .filled-button", "Slet");
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(texts(card, CLOSE)).toEqual(["Luk"]);
    expect(find(card, "dialog .face-choice", "Ida").disabled).toBe(true);
    expect(find(card, "dialog .face-choice", "Oskar").disabled).toBe(true);
    expect(find(card, "dialog .face-choice", "Oskar").getAttribute("aria-pressed")).toBe("true");
    failing = false;
    await tap(card, "dialog .filled-button", "Slet");
    expect(
      sent(hass.callWS.mock, "vacation/delete").map((message) => [
        message.entry_id,
        message.vacation_id,
      ]),
    ).toEqual([
      ["entry-a", 71],
      ["entry-b", 71],
      ["entry-b", 71],
    ]);
    expect(windowText(card)).toContain("Ferien er slettet");
  });

  it("offers neither registering nor deleting where that is turned off", async () => {
    const { card } = await mountVacation("thu-1000", {
      children: allowing(["vacation_requests"]),
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
      }),
    });
    expect(texts(card, "li.family-row .family-title")).toEqual([
      "29.–30. oktober",
      "21.–23. december",
    ]);
    expect(all(card, ".family-row .icon-button")).toEqual([]);
    expect(all(card, ".window-actions")).toEqual([]);
    expect(all(card, ".off")).toEqual([]);
  });

  it("registers a vacation only for the children whose entry allows it", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      children: CHILDREN.map((child) => ({
        ...child,
        allowed: child.child_id === 1001 ? ["vacations" as const] : [],
      })),
      commands: commands(),
    });
    expect(all(card, ".family-row .icon-button")).toEqual([]);
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    expect(all(card, "dialog .face-choice")).toEqual([]);
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(sent(hass.callWS.mock, "vacation/create")).toMatchObject([{ child_ids: [1001] }]);
  });

  it("registers for one child without asking whom, and says why it was not registered", async () => {
    const { card } = await mountVacation("thu-1000", {
      config: { children: [1002] },
      commands: commands({
        "aula_connect/vacation/create": () => {
          throw wsError("invalid_format", "The comment is too long");
        },
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    expect(all(card, "dialog .face-choice")).toEqual([]);
    await type(card, "dialog .date-field:nth-child(2) input", "2026-11-04");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await type(card, 'dialog input[type="date"]', "2026-11-05");
    expect(
      find(card, "dialog .date-field:nth-child(2) input", undefined, HTMLInputElement).value,
    ).toBe("2026-11-05");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(windowText(card)).toContain("Aula Connect kunne ikke læse det.");
    expect(windowText(card)).not.toContain("The comment is too long");
  });

  it("sends the days as they are chosen, and says Aula Connect's refusal of them", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      config: { children: [1002] },
      commands: commands({
        "aula_connect/vacation/create": () => {
          throw wsError("service_validation_error", "x", "vacation_period", {
            reason: "start_past",
          });
        },
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-10-28");
    expect(texts(card, 'dialog .window-note[role="alert"]')).toEqual([]);
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(sent(hass.callWS.mock, "vacation/create")).toMatchObject([
      { start: "2026-10-28", end: "2026-10-29" },
    ]);
    expect(windowText(card)).toContain("Første dag kan tidligst være i dag.");
  });

  it("registers a day off today in one window, the days set to today", async () => {
    const { card, hass } = await mountVacation("thu-1000", { commands: commands() });
    await tap(card, ".window-actions .text-button", "Holder fri i dag");
    expect(windowText(card)).toContain("Ferie/fri for Ida og Oskar: 29. oktober");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(sent(hass.callWS.mock, "vacation/create")).toMatchObject([
      { child_ids: [1001, 1002], start: "2026-10-29", end: "2026-10-30" },
    ]);
  });

  it("deletes a vacation of two children once, or for the children chosen", async () => {
    const shared = { vacations: [present(VACATIONS.vacations[0])] };
    const { card, hass } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/list": () => shared,
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
      }),
    });
    expect(texts(card, "li.family-row .family-sub")).toEqual(["Ida og Oskar · Til bedsteforældre"]);
    await tap(card, ".family-row .icon-button");
    expect(windowText(card)).toContain("Slet ferie/fri for Ida og Oskar?");
    await tap(card, "dialog .face-choice", "Ida");
    await tap(card, "dialog .face-choice", "Oskar");
    expect(find(card, "dialog .filled-button", "Slet").disabled).toBe(true);
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, "dialog .filled-button", "Slet");
    expect(sent(hass.callWS.mock, "vacation/delete")).toEqual([
      { type: "aula_connect/vacation/delete", entry_id: "entry-a", vacation_id: 71 },
    ]);
  });
});

describe("a vacation change Aula answered with an error", () => {
  /** Answers `kind` for entry-a with each outcome in turn, and for entry-b as done. */
  function forA(
    script: Parameters<typeof outcomes>[0],
  ): (message: Record<string, unknown>) => unknown {
    const answer = outcomes(script);
    return (message) => (message.entry_id === "entry-a" ? answer() : null);
  }

  it("reads a vacation back where it cannot be seen whether it was registered, and sends the rest on a tap", async () => {
    rememberSender(1002, "entry-b");
    const { card, hass } = await mountVacation("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      commands: commands({
        "aula_connect/vacation/create": forA(["unknown"]),
        "aula_connect/unsettled/check": checks(["unknown", "done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .filled-button", "Meld ferie/fri").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(windowText(card)).toContain("Meldt for Ida.");
    expect(texts(card, "dialog .alert")).toEqual([]);
    expect(find(card, "dialog .face-choice", "Ida").disabled).toBe(true);
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(sent(hass.callWS.mock, "vacation/create").map((message) => message.entry_id)).toEqual([
      "entry-a",
      "entry-b",
    ]);
    expect(windowText(card)).toContain("Ferien er meldt");
    expect(texts(card, "dialog .after-error")).toEqual([after("ferien er meldt")]);
  });

  it("reads back a vacation registered as the connection was lost, never registering it again on a tap", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/create": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(find(card, "dialog .filled-button", "Meld ferie/fri").disabled).toBe(true);
    // What may have gone is followed as it was sent: the days and the children wait for it.
    const kept = all(card, "dialog .face-choice, dialog input, dialog textarea");
    expect(kept.length).toBeGreaterThan(3);
    expect(kept.every((node) => (node as HTMLInputElement).disabled)).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock, "vacation/create")).toHaveLength(1);
    expect(windowText(card)).toContain("Ferien er meldt");
  });

  it("reads back a vacation deleted as the connection was lost, never deleting it again on a tap", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/list": () => ({ vacations: [present(VACATIONS.vacations[0])] }),
        "aula_connect/vacation/delete": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .filled-button", "Slet");
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(find(card, "dialog .filled-button", "Slet").disabled).toBe(true);
    const kept = all(card, "dialog .face-choice");
    expect(kept.length).toBeGreaterThan(1);
    expect(kept.every((node) => (node as HTMLButtonElement).disabled)).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock, "vacation/delete")).toHaveLength(1);
    expect(windowText(card)).toContain("Ferien er slettet");
  });

  it("reads back a request answered as the connection was lost, saying when it cannot be read, never answering it again on a tap", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": (message) =>
          message.child_id === IDA.child_id ? outcomes(["lost"])() : null,
        "aula_connect/unsettled/check": checks(["unknown"]),
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    for (const index of [1, 2, 3]) await day(card, index, "Kommer ikke");
    await tap(card, "dialog .filled-button", "Send svar");
    expect(texts(card, "dialog .alert")).toEqual([`Ida: ${LOST}`]);
    expect(find(card, "dialog .filled-button", "Send svar").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([`Ida: ${UNKNOWN}`]);
    expect(
      sent(hass.callWS.mock, "vacation_request/answer").filter(
        (message) => message.child_id === IDA.child_id,
      ),
    ).toHaveLength(1);
  });

  it("registers a vacation found not registered on reading back again on a tap, saying it was done after an error", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/create": outcomes(["unknown", "after"]),
        "aula_connect/unsettled/check": checks(["not_done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(sent(hass.callWS.mock, "vacation/create")).toHaveLength(2);
    expect(windowText(card)).toContain("Ferien er meldt");
    expect(texts(card, "dialog .after-error")).toEqual([after("ferien er meldt")]);
  });

  it("takes a vacation found registered for every entry on reading back as registered", async () => {
    const { card } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/create": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(windowText(card)).toContain("Ferien er meldt");
    expect(texts(card, "dialog .after-error")).toEqual([after("ferien er meldt")]);
  });

  it("reads a deleted vacation back, and deletes the rest on a tap", async () => {
    rememberSender(1002, "entry-b");
    const shared = { vacations: [present(VACATIONS.vacations[0])] };
    const { card, hass } = await mountVacation("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      commands: commands({
        "aula_connect/vacation/list": () => shared,
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/delete": forA(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .filled-button", "Slet");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .filled-button", "Slet").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(windowText(card)).toContain("Slettet for Ida.");
    await tap(card, "dialog .filled-button", "Slet");
    expect(sent(hass.callWS.mock, "vacation/delete").map((message) => message.entry_id)).toEqual([
      "entry-a",
      "entry-b",
    ]);
    expect(windowText(card)).toContain("Ferien er slettet");
  });

  it("reads a deleted vacation back from its window opened anew, saying it went through", async () => {
    rememberSender(1002, "entry-b");
    const shared = { vacations: [present(VACATIONS.vacations[0])] };
    const { card, hass } = await mountVacation("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      commands: commands({
        "aula_connect/vacation/list": () => shared,
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
        "aula_connect/vacation/delete": forA(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .filled-button", "Slet");
    await tap(card, "dialog .detail-close");
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(windowText(card)).toContain(
      "Sletning af en ferie/fri, sendt som Lise Testesen. Ændringen gik igennem.",
    );
    expect(sent(hass.callWS.mock, "vacation/delete").map((message) => message.entry_id)).toEqual([
      "entry-a",
    ]);
  });

  it("registers a vacation for the children chosen alone", async () => {
    const { card, hass } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await tap(card, "dialog .face-choice", "Oskar");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    expect(sent(hass.callWS.mock, "vacation/create").map((message) => message.child_ids)).toEqual([
      [1001],
    ]);
    expect(windowText(card)).toContain("Ferien er meldt");
  });

  it("says a vacation was deleted though Aula answered with an error", async () => {
    const { card } = await mountVacation("thu-1000", {
      commands: commands({ "aula_connect/vacation/delete": outcomes(["after"]) }),
    });
    await tap(card, ".family-row .icon-button");
    await tap(card, "dialog .filled-button", "Slet");
    expect(windowText(card)).toContain("Ferien er slettet");
    expect(texts(card, "dialog .after-error")).toEqual([after("ferien er slettet")]);
  });

  it("reads an answer back for the child it failed for, and answers again on a tap", async () => {
    const answer = outcomes(["unknown", "not_done", "after"]);
    const { card, hass } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": (message) =>
          message.child_id === OSKAR.child_id ? answer() : null,
        "aula_connect/unsettled/check": checks(["unknown", "not_done"]),
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    for (const index of [1, 2, 3]) await day(card, index, "Kommer ikke");
    await tap(card, "dialog .filled-button", "Send svar");
    expect(texts(card, "dialog .alert")).toEqual([`Oskar: ${UNKNOWN}`]);
    expect(find(card, "dialog .filled-button", "Send svar").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([`Oskar: ${UNKNOWN}`]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(texts(card, "dialog .alert")).toEqual([`Oskar: ${NOT_DONE}`]);
    await tap(card, "dialog .filled-button", "Send svar");
    expect(texts(card, "dialog .alert")).toEqual([`Oskar: ${NOT_DONE}`]);
    await tap(card, "dialog .filled-button", "Send svar");
    expect(
      sent(hass.callWS.mock, "vacation_request/answer").map((message) => message.child_id),
    ).toEqual([1001, 1002, 1002, 1002]);
    expect(windowText(card)).toContain("Svaret er sendt for Ida og Oskar");
    expect(texts(card, "dialog .after-error")).toEqual([after("dit svar er registreret")]);
  });

  it("takes an answer found sent on reading back as sent, from the guardian it was sent as", async () => {
    const { card } = await mountVacation("thu-1000", {
      today: todayOf,
      commands: commands({
        "aula_connect/vacation_request/list": () => REQUESTS,
        "aula_connect/vacation_request/answer": (message) =>
          message.child_id === OSKAR.child_id ? outcomes(["unknown"])() : null,
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await tap(card, ".family-row", "Juleferie");
    for (const index of [1, 2, 3]) await day(card, index, "Kommer ikke");
    await tap(card, "dialog .filled-button", "Send svar");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(windowText(card)).toContain("Svaret er sendt for Ida og Oskar");
    expect(texts(card, "dialog .after-error")).toEqual([after("dit svar er registreret")]);
    expect(texts(card, "dialog .alert")).toEqual([]);
    expect(selection().senders.get(OSKAR.child_id)).toBe(OSKAR.entry_id);
  });
});

describe("a vacation registered as the connection was lost, read back as not registered", () => {
  it("says it was not done, not that Aula answered with an error", async () => {
    const { card } = await mountVacation("thu-1000", {
      commands: commands({
        "aula_connect/vacation/create": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["not_done"]),
      }),
    });
    await tap(card, ".window-actions .filled-button", "Meld ferie/fri");
    await type(card, 'dialog input[type="date"]', "2026-11-02");
    await tap(card, "dialog .filled-button", "Meld ferie/fri");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE_UNANSWERED]);
  });
});
