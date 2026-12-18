import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { wsError, type FakeHass } from "../fake-hass.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVENT_DETAILS, MEETING_TIMES } from "../fixtures/week.ts";
import { settled, tap, windowText } from "./family-helpers.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { checks, NOT_DONE, outcomes, UNKNOWN } from "./outcome-helpers.ts";

const WEEK = "aula-connect-week-card";
const ANSWERING: Child[] = CHILDREN.map((child) => ({
  ...child,
  allowed: [...child.allowed, "event_answers"],
}));

type Fields = Record<string, unknown>;
type Commands = Record<string, (message: Fields) => unknown>;

interface Told {
  readonly events: Record<number, Fields>;
  /** Holds each read of the event after the first until released, where set. */
  hold?: boolean;
  held?: (() => void)[];
}

function telling(told: Told): (hass: FakeHass) => void {
  return (hass) => {
    const answer = hass.callWS.getMockImplementation();
    let reads = 0;
    hass.callWS.mockImplementation((message) => {
      if (message.type !== "aula_connect/event/get") return answer?.(message) ?? Promise.resolve();
      reads += 1;
      const id = Number(message.event_id);
      const read = (): Promise<unknown> => {
        const event = told.events[id];
        return event === undefined
          ? Promise.reject(wsError("not_found", "Event not found", "event_not_found"))
          : Promise.resolve({ event: { ...EVENT_DETAILS[id], ...event } });
      };
      if (reads > 1 && told.hold === true)
        return new Promise((resolve, reject) => {
          (told.held ??= []).push(() => {
            read().then(resolve, reject);
          });
        });
      return read();
    });
  };
}

function calls(hass: FakeHass, type: string): Fields[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => message.type === `aula_connect/${type}`);
}

function times(own: number | undefined): Fields[] {
  return MEETING_TIMES.map((time, index) => ({
    ...time,
    own: index === own,
    free: index === own ? 0 : time.free,
  }));
}

function meeting(own: number | undefined): Fields {
  return {
    meeting: { can_book: true, per_time: 1, times: times(own) },
    booked:
      own === undefined
        ? null
        : { start: MEETING_TIMES[own]?.start, end: MEETING_TIMES[own]?.end, location: "B12" },
  };
}

async function openEvent(
  id: number,
  told: Told,
  options: { commands?: Commands; language?: string } = {},
): Promise<{ card: Card; hass: FakeHass }> {
  history.replaceState(null, "", "/aula/week");
  const mounted = await mount(WEEK, "thu-1930-meeting", {
    children: ANSWERING,
    config: { children: [1001] },
    setup: telling(told),
    ...(options.commands === undefined ? {} : { commands: options.commands }),
    ...(options.language === undefined ? {} : { language: options.language }),
  });
  await tap(mounted.card, '.focus-day [data-block="timetable"] .more');
  await tap(mounted.card, `.opens[data-detail$="|${String(id)}"]`);
  await settled(mounted.card);
  return mounted;
}

function sendButton(card: Card): HTMLButtonElement {
  const buttons = all(card, "dialog .event-act .window-actions .filled-button");
  return buttons[buttons.length - 1] as HTMLButtonElement;
}

/** A command answered only when the test releases it. */
function slow(): { command: () => Promise<unknown>; release: (value: unknown) => void } {
  const holder: { release: (value: unknown) => void } = { release: () => undefined };
  return {
    command: () =>
      new Promise((resolve) => {
        holder.release = resolve;
      }),
    release: (value) => {
      holder.release(value);
    },
  };
}

const BROKEN = /\bundefined\b|\bnull\b|\bNaN\b|\[object|\b[a-z]+[A-Z][A-Za-z]+\b/;

function clean(views: readonly string[]): void {
  expect(views.filter((view) => BROKEN.test(view))).toEqual([]);
}

async function drain(card: Card): Promise<void> {
  for (let i = 0; i < 4; i++) await settled(card);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  reloadSelection();
  vi.useRealTimers();
});

describe("answering an invitation, while it is sent", () => {
  it("records more than one view while an answer is sent", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card } = await openEvent(4712, told, {
      commands: { "aula_connect/event/answer": () => ({ after_error: false }) },
    });
    const frames = recordFrames(card);
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    sendButton(card).click();
    await drain(card);
    expect(frames.stop().length).toBeGreaterThan(1);
  });

  it("holds the button while a slow answer is sent, sends once, then says it was sent", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const answer = slow();
    const { card, hass } = await openEvent(4712, told, {
      commands: { "aula_connect/event/answer": answer.command },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    const frames = recordFrames(card);
    sendButton(card).click();
    await settled(card);
    expect(sendButton(card).disabled).toBe(true);
    expect(sendButton(card).textContent.trim()).toBe("Sender til Aula…");
    sendButton(card).click();
    await settled(card);
    told.events[4712] = { participants: null, answer: "accepted" };
    answer.release({ after_error: false });
    await drain(card);
    const views = frames.stop();
    expect(calls(hass, "event/answer")).toHaveLength(1);
    expect(flashes(views)).toEqual([]);
    expect(blanks(views)).toEqual([]);
    clean(views);
    expect(windowText(card)).toContain("Svaret er sendt.");
  });

  it("shows no form again while the event is read again after the answer", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card } = await openEvent(4712, told, {
      commands: { "aula_connect/event/answer": () => ({ after_error: false }) },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager ikke");
    told.hold = true;
    const frames = recordFrames(card);
    sendButton(card).click();
    await drain(card);
    expect(windowText(card)).toContain("Svaret er sendt.");
    told.events[4712] = { participants: null, answer: "declined" };
    for (const release of told.held ?? []) release();
    await drain(card);
    const views = frames.stop();
    expect(flashes(views)).toEqual([]);
    expect(blanks(views)).toEqual([]);
    clean(views);
    expect(windowText(card)).toContain("Dit svar Deltager ikke");
  });

  it.each([
    ["home_assistant_error", "Det kunne ikke gøres i Aula lige nu. Prøv igen senere."],
    ["not_allowed", "Aula Connects indstillinger tillader ikke dette."],
  ])("says an answer refused with %s was not given, and offers it again", async (code, says) => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card, hass } = await openEvent(4712, told, {
      commands: {
        "aula_connect/event/answer": () => {
          throw wsError(code, "No");
        },
      },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    const frames = recordFrames(card);
    sendButton(card).click();
    await drain(card);
    const views = frames.stop();
    expect(windowText(card)).toContain(says);
    expect(sendButton(card).disabled).toBe(false);
    expect(sendButton(card).textContent.trim()).toBe("Send svar: Deltager");
    expect(calls(hass, "event/answer")).toHaveLength(1);
    expect(blanks(views)).toEqual([]);
    clean(views);
  });

  it("says an answer found not done was not given, and offers it again", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card } = await openEvent(4712, told, {
      commands: { "aula_connect/event/answer": outcomes(["not_done"]) },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    const frames = recordFrames(card);
    sendButton(card).click();
    await drain(card);
    const views = frames.stop();
    expect(windowText(card)).toContain(NOT_DONE);
    expect(sendButton(card).disabled).toBe(false);
    clean(views);
    expect(blanks(views)).toEqual([]);
  });

  it("checks an answer lost on its way again by its request once connected", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card, hass } = await openEvent(4712, told, {
      commands: { "aula_connect/event/answer": outcomes(["lost"]) },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    const frames = recordFrames(card);
    sendButton(card).click();
    await drain(card);
    const views = frames.stop();
    expect(sendButton(card).disabled).toBe(true);
    expect(windowText(card)).toMatch(/Forbindelsen|Aula svarer ikke/);
    expect(calls(hass, "event/answer")).toHaveLength(1);
    clean(views);
  });

  it("is in English while an answer is sent and after", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const answer = slow();
    const { card } = await openEvent(4712, told, {
      language: "en",
      commands: { "aula_connect/event/answer": answer.command },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Attending");
    const frames = recordFrames(card);
    sendButton(card).click();
    await settled(card);
    told.events[4712] = { participants: null, answer: "accepted" };
    answer.release({ after_error: false });
    await drain(card);
    const views = frames.stop();
    clean(views);
    expect(views.filter((view) => /Sender|Svaret|Deltager|sendt/.test(view))).toEqual([]);
  });
});

describe("booking a meeting's time, while it is sent", () => {
  it("holds the button while a slow booking is sent, and books once", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const book = slow();
    const { card, hass } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/book": book.command },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.45");
    const frames = recordFrames(card);
    sendButton(card).click();
    await settled(card);
    expect(sendButton(card).disabled).toBe(true);
    expect(sendButton(card).textContent.trim()).toBe("Sender til Aula…");
    sendButton(card).click();
    told.events[4711] = meeting(3);
    book.release({ after_error: false });
    await drain(card);
    const views = frames.stop();
    expect(calls(hass, "meeting/book")).toHaveLength(1);
    expect(blanks(views)).toEqual([]);
    clean(views);
    expect(windowText(card)).toContain("Jeres tid 14.45–15.00");
  });

  it.each([
    ["not_found", "home_assistant_error"],
    ["invalid_format", "home_assistant_error"],
  ])("offers a time refused with %s again", async (code) => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const { card } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/book": () => {
          throw wsError(code, "No");
        },
      },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.00");
    const frames = recordFrames(card);
    sendButton(card).click();
    await drain(card);
    const views = frames.stop();
    expect(sendButton(card).disabled).toBe(false);
    expect(sendButton(card).textContent.trim()).toBe("Book 14.00 til Ida");
    clean(views);
  });

  it("says a booking found not done was not booked, and offers it again", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const { card } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/book": outcomes(["not_done"]) },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.00");
    sendButton(card).click();
    await drain(card);
    expect(windowText(card)).toContain(NOT_DONE);
    expect(sendButton(card).disabled).toBe(false);
  });

  it("holds a booking whose answer cannot be seen, until Tjek igen finds it", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const { card, hass } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/book": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["unknown", "not_done"]),
      },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.00");
    const frames = recordFrames(card);
    sendButton(card).click();
    await drain(card);
    expect(texts(card)).toContain(UNKNOWN);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await tap(card, "dialog .check-again button", "Tjek igen");
    await drain(card);
    const views = frames.stop();
    expect(calls(hass, "meeting/book")).toHaveLength(1);
    expect(windowText(card)).toContain(NOT_DONE);
    clean(views);
    expect(blanks(views)).toEqual([]);
  });
});

function texts(card: Card): string {
  return windowText(card);
}

describe("declining a meeting, while it is sent", () => {
  it("holds the decline while it is sent, and says once it is declined", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const decline = slow();
    const { card, hass } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/decline": decline.command },
    });
    await tap(card, "dialog .event-act button", "Afslå samtalen");
    const frames = recordFrames(card);
    sendButton(card).click();
    await settled(card);
    expect(sendButton(card).disabled).toBe(true);
    sendButton(card).click();
    told.events[4711] = { meeting: null, booked: null };
    decline.release({ after_error: false });
    await drain(card);
    const views = frames.stop();
    expect(calls(hass, "meeting/decline")).toHaveLength(1);
    expect(flashes(views)).toEqual([]);
    expect(blanks(views)).toEqual([]);
    clean(views);
    expect(windowText(card)).toContain("Samtalen er afslået.");
  });

  it("keeps the warning step where declining was refused, and offers it again", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/decline": () => {
          throw wsError("home_assistant_error", "Timeout");
        },
      },
    });
    await tap(card, "dialog .event-act button", "Afslå samtalen");
    sendButton(card).click();
    await drain(card);
    expect(windowText(card)).toContain("Du er ved at afslå");
    expect(sendButton(card).disabled).toBe(false);
    expect(sendButton(card).textContent.trim()).toBe("Afslå samtalen for Ida");
  });
});

describe("a meeting's time sent with its window closed", () => {
  it("answers with the window closed while it sends, and opens anew on what Aula has", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const book = slow();
    const { card, hass } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/book": book.command },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.45");
    sendButton(card).click();
    await settled(card);
    const dialog = card.shadowRoot?.querySelector("dialog");
    dialog?.dispatchEvent(new Event("close"));
    dialog?.dispatchEvent(new Event("cancel"));
    await drain(card);
    told.events[4711] = meeting(3);
    book.release({ after_error: false });
    await drain(card);
    await tap(card, '.opens[data-detail$="|4711"]');
    await drain(card);
    expect(calls(hass, "meeting/book")).toHaveLength(1);
    expect(windowText(card)).toContain("Jeres tid 14.45–15.00");
    expect(windowText(card)).not.toContain("Sender til Aula");
  });
});
