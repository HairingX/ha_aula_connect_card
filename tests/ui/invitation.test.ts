import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child, WeekData } from "../../src/core/types.ts";
import { present, wsError, type FakeHass } from "../fake-hass.ts";
import { notificationOf, todayOf, UNREAD, unreadItem } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { CHILDREN, EVENT_DETAILS, local, MEETING_TIMES, seeingUnread } from "../fixtures/week.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import { blanks, flashes, recordFrames } from "./frames.ts";
import { after, checks, NOT_DONE, outcomes, UNKNOWN } from "./outcome-helpers.ts";

const WEEK = "aula-connect-week-card";
const OVERVIEW = "aula-connect-overview-card";
const ANSWERING: Child[] = CHILDREN.map((child) => ({
  ...child,
  allowed: [...child.allowed, "event_answers"],
}));

type Fields = Record<string, unknown>;
type Commands = Record<string, (message: Fields) => unknown>;

/** What `aula_connect/event/get` answers, which a test changes as Aula would. */
interface Told {
  /** The event's fields, by its id, over the fixtures'. */
  readonly events: Record<number, Fields>;
  /** Where given, each read of the event waits here until the test releases it. */
  held?: (() => void)[];
}

/** Answers `aula_connect/event/get` with what `told` says now, and the other commands as given. */
function telling(told: Told): (hass: FakeHass) => void {
  return (hass) => {
    const answer = hass.callWS.getMockImplementation();
    hass.callWS.mockImplementation((message) => {
      if (message.type !== "aula_connect/event/get") return answer?.(message) ?? Promise.resolve();
      const id = Number(message.event_id);
      const read = (): Promise<unknown> => {
        const event = told.events[id];
        return event === undefined
          ? Promise.reject(wsError("not_found", "Event not found", "event_not_found"))
          : Promise.resolve({ event: { ...EVENT_DETAILS[id], ...event } });
      };
      const { held } = told;
      if (held === undefined) return read();
      return new Promise((resolve, reject) => {
        held.push(() => {
          read().then(resolve, reject);
        });
      });
    });
  };
}

function calls(hass: FakeHass, type: string): Fields[] {
  return hass.callWS.mock.calls
    .map(([message]) => message)
    .filter((message) => message.type === `aula_connect/${type}`);
}

/** The meeting's times with `own` the child's, and `taken` taken by others. */
function times(own: number | undefined, taken: readonly number[] = []): Fields[] {
  return MEETING_TIMES.map((time, index) => ({
    ...time,
    own: index === own,
    free: taken.includes(index) || index === own ? 0 : time.free,
  }));
}

function meeting(own: number | undefined, more: Fields = {}): Fields {
  return {
    meeting: { can_book: true, per_time: 1, times: times(own) },
    booked:
      own === undefined
        ? null
        : { start: MEETING_TIMES[own]?.start, end: MEETING_TIMES[own]?.end, location: "B12" },
    ...more,
  };
}

async function openEvent(
  id: number,
  told: Told,
  options: { children?: readonly Child[]; commands?: Commands; language?: string } = {},
): Promise<{ card: Card; hass: FakeHass }> {
  history.replaceState(null, "", "/aula/week");
  const mounted = await mount(WEEK, "thu-1930-meeting", {
    children: options.children ?? ANSWERING,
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

/** Answers every read of the event held so far, and reads at once from then on. */
async function release(card: Card, told: Told): Promise<void> {
  const held = told.held ?? [];
  delete told.held;
  for (const read of held) read();
  await settled(card);
  await settled(card);
}

function sendButton(card: Card): HTMLButtonElement {
  const buttons = all(card, "dialog .event-act .window-actions .filled-button");
  return buttons[buttons.length - 1] as HTMLButtonElement;
}

const NONE_INVITED = "Aula viser ingen af jeres børn blandt de inviterede.";

/** A meeting Aula lists none of the entry's children for, whose invitation awaits an answer. */
const UNLISTED_MEETING: Fields = {
  ...meeting(undefined),
  children: [],
  can_answer: true,
  answer_options: ["accepted", "declined"],
  answer: null,
  answered_at: null,
  deadline_passed: false,
};

/** An answer held until released, as `aula_connect/event/answer` answers. */
function heldAnswer(): { command: () => Promise<unknown>; release: () => void } {
  const held: { release: () => void } = {
    release: () => {
      throw new Error("no answer asked for");
    },
  };
  return {
    command: () =>
      new Promise((resolve) => {
        held.release = () => {
          resolve({ after_error: false });
        };
      }),
    release: () => {
      held.release();
    },
  };
}

/**
 * Declines the invitation in the open window, and returns every view from the tap until it is
 * read again.
 */
async function declineRecorded(card: Card, answer: { release: () => void }): Promise<string[]> {
  const frames = recordFrames(card);
  await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager ikke");
  sendButton(card).click();
  await settled(card);
  expect(sendButton(card).textContent.trim()).toBe("Sender til Aula…");
  answer.release();
  await settled(card);
  await settled(card);
  const views = [...frames.stop()];
  expect(windowText(card)).toContain("Svaret er sendt.");
  expect(flashes(views)).toEqual([]);
  expect(blanks(views)).toEqual([]);
  return views;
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

describe("answering an invitation", () => {
  it("says how many can come with the answer as Aula Connect tells it, never as places left", async () => {
    const full = { max: 10, taken: 10, max_answer: 2, adult_count: 2, child_count: 0 };
    const told: Told = { events: { 4712: { answer: "accepted", participants: full } } };
    const { card } = await openEvent(4712, told);
    await tap(card, "dialog .event-act button", "Skift svar");
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    expect(windowText(card)).toContain("Op til 2 kan deltage med jeres svar");
    expect(windowText(card)).not.toContain("tilbage");
  });

  it("sends the answer chosen, with how many come, once, by the button that names it", async () => {
    const told: Told = { events: { 4712: {} } };
    const answered: { release: (value: unknown) => void } = { release: () => undefined };
    const { card, hass } = await openEvent(4712, told, {
      commands: {
        "aula_connect/event/answer": () =>
          new Promise((resolve) => {
            answered.release = resolve;
          }),
      },
    });
    expect(texts(card, "dialog .event-act .field-label")).toEqual(["Dit svar"]);
    expect(texts(card, '[aria-labelledby="answer-choice"] .choice')).toEqual([
      "Deltager",
      "Deltager ikke",
    ]);
    expect(sendButton(card).textContent.trim()).toBe("Send svar");
    expect(sendButton(card).disabled).toBe(true);
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    expect(texts(card, "dialog .counter")).toEqual(["Voksne 0", "Børn 0"]);
    expect(windowText(card)).toContain("Op til 19 kan deltage med jeres svar");
    expect(sendButton(card).disabled).toBe(false);
    const plus = (name: string): Promise<void> =>
      tap(card, `dialog .counter button[aria-label="Flere ${name}"]`);
    await plus("voksne");
    await plus("voksne");
    await plus("voksne");
    await tap(card, 'dialog .counter button[aria-label="Færre voksne"]');
    await plus("børn");
    expect(texts(card, "dialog .counter")).toEqual(["Voksne 2", "Børn 1"]);
    expect(sendButton(card).textContent.trim()).toBe("Send svar: Deltager, 2 voksne og 1 barn");
    told.events[4712] = {
      answer: "accepted",
      answered_at: local("2026-10-29", "19:31"),
      participants: { max: 60, taken: 44, free: 16, adult_count: 2, child_count: 1 },
    };
    sendButton(card).click();
    await settled(card);
    expect(sendButton(card).textContent.trim()).toBe("Sender til Aula…");
    expect(sendButton(card).disabled).toBe(true);
    answered.release({ after_error: false });
    await settled(card);
    await settled(card);
    expect(calls(hass, "event/answer")).toEqual([
      {
        type: "aula_connect/event/answer",
        entry_id: "entry-a",
        event_id: 4712,
        answer: "accepted",
        occurrence: null,
        adult_count: 2,
        child_count: 1,
      },
    ]);
    expect(calls(hass, "event/get")).toHaveLength(2);
    expect(windowText(card)).toContain("Svaret er sendt.");
    expect(windowText(card)).toContain("Dit svar Deltager");
    expect(texts(card, "dialog .event-act .window-actions button")).toEqual(["Skift svar"]);
  });

  it("changes an answer given before from its button, starting from the numbers given", async () => {
    const told: Told = {
      events: {
        4712: {
          answer: "declined",
          participants: { max: null, taken: 4, free: null, adult_count: 20, child_count: 0 },
        },
      },
    };
    const { card } = await openEvent(4712, told);
    expect(windowText(card)).not.toContain("Svaret er sendt.");
    await tap(card, "dialog .event-act button", "Skift svar");
    expect(texts(card, "dialog .event-act .field-label")).toEqual(["Nyt svar"]);
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    expect(texts(card, "dialog .counter")).toEqual(["Voksne 20", "Børn 0"]);
    expect(find(card, 'dialog .counter button[aria-label="Flere voksne"]').disabled).toBe(true);
    expect(find(card, 'dialog .counter button[aria-label="Færre børn"]').disabled).toBe(true);
    expect(windowText(card)).not.toContain("kan deltage med jeres svar");
    expect(sendButton(card).textContent.trim()).toBe("Send svar: Deltager, 20 voksne");
    await tap(card, "dialog .event-act .text-button", "Annullér");
    expect(texts(card, "dialog .event-act .window-actions button")).toEqual(["Skift svar"]);
  });

  it("answers for this time alone or the whole series, where Aula lets the guardian choose", async () => {
    const told: Told = {
      events: {
        4712: {
          participants: null,
          series: { occurrence: "2026-10-30", can_answer_series: true },
        },
      },
    };
    const { card, hass } = await openEvent(4712, told, {
      commands: { "aula_connect/event/answer": () => ({ after_error: false }) },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager ikke");
    expect(texts(card, '[aria-labelledby="answer-scope"] .choice')).toEqual([
      "Kun denne gang",
      "Hele serien",
    ]);
    expect(sendButton(card).disabled).toBe(true);
    await tap(card, '[aria-labelledby="answer-scope"] .choice', "Kun denne gang");
    expect(sendButton(card).textContent.trim()).toBe("Send svar: Deltager ikke, kun denne gang");
    await tap(card, '[aria-labelledby="answer-scope"] .choice', "Hele serien");
    expect(sendButton(card).textContent.trim()).toBe("Send svar: Deltager ikke, hele serien");
    expect(all(card, "dialog .counter")).toEqual([]);
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(calls(hass, "event/answer")[0]).toMatchObject({
      answer: "declined",
      occurrence: null,
      adult_count: null,
      child_count: null,
    });
    expect(calls(hass, "event/get")).toEqual([
      { type: "aula_connect/event/get", entry_id: "entry-a", child_id: 1001, event_id: 4712 },
      {
        type: "aula_connect/event/get",
        entry_id: "entry-a",
        child_id: 1001,
        event_id: 4712,
        occurrence: "2026-10-30",
      },
    ]);
  });

  it("sends as many as chosen, and says Aula Connect's refusal where there is no room", async () => {
    const told: Told = {
      events: {
        4712: { participants: { max: 60, taken: 60, free: 0, adult_count: 1, child_count: 0 } },
      },
    };
    const { card, hass } = await openEvent(4712, told, {
      commands: {
        "aula_connect/event/answer": () => {
          throw wsError("service_validation_error", "x", "event_participants_too_many", {
            room: "1",
          });
        },
      },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    await tap(card, 'dialog .counter button[aria-label="Flere børn"]');
    expect(sendButton(card).disabled).toBe(false);
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(calls(hass, "event/answer")).toHaveLength(1);
    expect(windowText(card)).toContain("Intet blev sendt: der er kun plads til 1 mere.");
    expect(sendButton(card).disabled).toBe(false);
  });

  it("says an answer Aula did not take was not given, and offers it again", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card, hass } = await openEvent(4712, told, {
      commands: {
        "aula_connect/event/answer": () => {
          throw wsError("home_assistant_error", "Timeout");
        },
      },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    sendButton(card).click();
    await settled(card);
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu. Prøv igen senere.");
    expect(sendButton(card).disabled).toBe(false);
    expect(calls(hass, "event/answer")).toHaveLength(1);
    expect(calls(hass, "event/get")).toHaveLength(1);
  });

  it("offers no answer where the login does not allow it, or Aula takes none", async () => {
    const told: Told = { events: { 4712: {} } };
    const { card } = await openEvent(4712, told, { children: CHILDREN });
    expect(windowText(card)).toContain("Halloween-fest i SFO");
    expect(all(card, "dialog .event-act")).toEqual([]);
    unmountAll();
    const closed: Told = { events: { 4712: { can_answer: false } } };
    const { card: other } = await openEvent(4712, closed);
    expect(all(other, "dialog .event-act")).toEqual([]);
  });

  it("is in English where Home Assistant is", async () => {
    const told: Told = { events: { 4712: {} } };
    const { card } = await openEvent(4712, told, { language: "en" });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Attending");
    await tap(card, 'dialog .counter button[aria-label="More children"]');
    expect(sendButton(card).textContent.trim()).toBe("Send answer: Attending, 1 child");
  });
});

describe("booking a meeting's time", () => {
  it("books a free time for the child, chosen from the list, and shows it once Aula has it", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const { card, hass } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/book": () => ({ after_error: false }) },
    });
    expect(texts(card, "dialog .event-act .field-label")).toEqual(["Vælg en tid til Ida"]);
    expect(texts(card, '[aria-labelledby="meeting-times"] .choice')).toEqual([
      "14.00–14.15",
      "14.45–15.00",
      "15.15–15.30",
      "15.30–15.45",
    ]);
    expect(sendButton(card).textContent.trim()).toBe("Book en tid");
    expect(sendButton(card).disabled).toBe(true);
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.45");
    expect(sendButton(card).textContent.trim()).toBe("Book 14.45 til Ida");
    told.events[4711] = meeting(3);
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(calls(hass, "meeting/book")).toEqual([
      {
        type: "aula_connect/meeting/book",
        entry_id: "entry-a",
        event_id: 4711,
        child_id: 1001,
        slot_id: 301,
        index: 3,
      },
    ]);
    expect(calls(hass, "event/get")).toHaveLength(2);
    expect(windowText(card)).toContain("Tiden er booket.");
    expect(windowText(card)).toContain("Jeres tid 14.45–15.00");
    expect(texts(card, "dialog .event-act .window-actions button")).toEqual([
      "Afslå samtalen",
      "Skift tidspunkt",
    ]);
  });

  it("moves the child's time from its button, and cancels the move", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card, hass } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/move": () => ({ after_error: false }) },
    });
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    expect(sendButton(card).textContent.trim()).toBe("Skift tidspunkt");
    await tap(card, "dialog .event-act .text-button", "Annullér");
    expect(all(card, '[aria-labelledby="meeting-times"]')).toEqual([]);
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "15.15");
    expect(sendButton(card).textContent.trim()).toBe("Flyt til 15.15");
    told.events[4711] = meeting(5);
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(calls(hass, "meeting/move")[0]).toMatchObject({ slot_id: 301, index: 5 });
    expect(windowText(card)).toContain("Tiden er flyttet.");
    expect(windowText(card)).toContain("Jeres tid 15.15–15.30");
  });

  it("shows the time booked, not the times to choose, while the event is read again", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const { card } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/book": () => ({ after_error: false }) },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.45");
    told.held = [];
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Tiden er booket.");
    expect(windowText(card)).toContain("Henter fra Aula…");
    expect(all(card, '[aria-labelledby="meeting-times"]')).toEqual([]);
    expect(all(card, "dialog .event-act .window-actions button")).toEqual([]);
    told.events[4711] = meeting(3);
    await release(card, told);
    expect(windowText(card)).toContain("Jeres tid 14.45–15.00");
    expect(texts(card, "dialog .event-act .window-actions button")).toEqual([
      "Afslå samtalen",
      "Skift tidspunkt",
    ]);
  });

  it("shows no time as the child's while the event is read again after it was moved", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/move": () => ({ after_error: false }) },
    });
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "15.15");
    told.held = [];
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Tiden er flyttet.");
    expect(windowText(card)).not.toContain("Jeres tid");
    expect(all(card, "dialog .event-act .window-actions button")).toEqual([]);
    told.events[4711] = meeting(5);
    await release(card, told);
    expect(windowText(card)).toContain("Jeres tid 15.15–15.30");
  });

  it("shows no time from before a move where reading the event again failed", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/move": () => {
          delete told.events[4711];
          return { after_error: false };
        },
      },
    });
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "15.15");
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Tiden er flyttet.");
    expect(windowText(card)).toContain("Begivenheden findes ikke længere i Aula.");
    expect(windowText(card)).not.toContain("Jeres tid");
    expect(all(card, "dialog .event-act .window-actions button")).toEqual([]);
  });

  it("shows no time as the child's while the event is read again after it was declined", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/decline": () => ({ after_error: false }) },
    });
    await tap(card, "dialog .event-act button", "Afslå samtalen");
    told.held = [];
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Samtalen er afslået.");
    expect(windowText(card)).not.toContain("Jeres tid");
  });

  it("says a time was taken meanwhile, and shows the free times again", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const { card, hass } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/book": () => {
          throw wsError("slot_taken", "Taken");
        },
      },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.45");
    told.events[4711] = {
      ...meeting(undefined),
      meeting: { can_book: true, per_time: 1, times: times(undefined, [3]) },
    };
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Tiden blev taget i mellemtiden. Vælg en anden.");
    expect(windowText(card)).not.toContain("Aula har måske gjort det");
    expect(calls(hass, "event/get")).toHaveLength(2);
    expect(texts(card, '[aria-labelledby="meeting-times"] .choice')).toEqual([
      "14.00–14.15",
      "15.15–15.30",
      "15.30–15.45",
    ]);
    expect(sendButton(card).textContent.trim()).toBe("Book en tid");
    expect(sendButton(card).disabled).toBe(true);
  });

  it("says a time Aula did not take was not booked, and offers it again", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const { card, hass } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/book": () => {
          throw wsError("home_assistant_error", "Timeout");
        },
      },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.00");
    sendButton(card).click();
    await settled(card);
    expect(windowText(card)).toContain("Det kunne ikke gøres i Aula lige nu. Prøv igen senere.");
    expect(sendButton(card).textContent.trim()).toBe("Book 14.00 til Ida");
    expect(calls(hass, "event/get")).toHaveLength(1);
  });

  it("declines the meeting in a step of its own, with Aula's warning", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card, hass } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/decline": () => ({ after_error: false }) },
    });
    await tap(card, "dialog .event-act button", "Afslå samtalen");
    expect(windowText(card)).toContain(
      "Du er ved at afslå samtalen på vegne af alle barnets forældre/kontaktpersoner. Hvis du afslår samtalen, vil den forsvinde fra kalenderen for alle forældre/kontaktpersoner. Herefter kan der ikke vælges en anden tid for samtalen.",
    );
    expect(texts(card, "dialog .event-act .window-actions button")).toEqual([
      "Tilbage",
      "Afslå samtalen for Ida",
    ]);
    await tap(card, "dialog .event-act .text-button", "Tilbage");
    expect(windowText(card)).not.toContain("Du er ved at afslå");
    await tap(card, "dialog .event-act button", "Afslå samtalen");
    told.events[4711] = { meeting: null, booked: null };
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(calls(hass, "meeting/decline")).toEqual([
      {
        type: "aula_connect/meeting/decline",
        entry_id: "entry-a",
        event_id: 4711,
        child_id: 1001,
        slot_id: 301,
        index: 1,
      },
    ]);
    expect(texts(card, "dialog .event-act")).toEqual([]);
    expect(texts(card, "dialog .done-line")).toEqual(["Samtalen er afslået."]);
  });

  it("says where declining failed, and offers it again", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/decline": () => {
          throw wsError("not_allowed", "No");
        },
      },
    });
    await tap(card, "dialog .event-act button", "Afslå samtalen");
    sendButton(card).click();
    await settled(card);
    expect(windowText(card)).toContain("Aula Connects indstillinger tillader ikke dette.");
    expect(sendButton(card).disabled).toBe(false);
  });

  it("says where no time is free, and names the days and places of times on several", async () => {
    const none: Told = {
      events: {
        4711: { meeting: { can_book: true, per_time: 1, times: times(undefined, [0, 3, 5, 6]) } },
      },
    };
    const { card } = await openEvent(4711, none);
    expect(windowText(card)).toContain("Der er ingen ledige tider.");
    unmountAll();
    const spread: Told = {
      events: {
        4711: meeting(undefined, {
          meeting: {
            can_book: true,
            per_time: 1,
            times: [
              ...times(undefined).slice(0, 1),
              {
                slot_id: 302,
                index: 0,
                start: local("2026-11-02", "14:00"),
                end: local("2026-11-02", "14:15"),
                location: "Lærerværelset",
                free: 1,
                blocked: false,
                own: false,
              },
            ],
          },
        }),
      },
    };
    const { card: other } = await openEvent(4711, spread);
    expect(texts(other, "dialog .event-act .field-help")).toEqual([
      "Fredag 30. oktober",
      "Mandag 2. november",
    ]);
    expect(texts(other, '[aria-labelledby="meeting-times"] .choice')).toEqual([
      "14.00–14.15",
      "14.00–14.15Lærerværelset",
    ]);
  });

  it("offers nothing where Aula lets no time be booked", async () => {
    const told: Told = {
      events: { 4711: meeting(1, { meeting: { can_book: false, per_time: 1, times: [] } }) },
    };
    const { card } = await openEvent(4711, told);
    expect(windowText(card)).toContain("Jeres tid");
    expect(all(card, "dialog .event-act")).toEqual([]);
  });
});

describe("an answer or a meeting's time Aula answered with an error", () => {
  async function tapSend(card: Card): Promise<void> {
    sendButton(card).click();
    await settled(card);
    await settled(card);
  }

  it("reads an answer back where it cannot be seen whether it went, and answers again on a tap", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card, hass } = await openEvent(4712, told, {
      commands: {
        "aula_connect/event/answer": outcomes(["unknown", "after"]),
        "aula_connect/unsettled/check": checks(["unknown", "not_done"]),
      },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    await tapSend(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(sendButton(card).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(calls(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    expect(sendButton(card).disabled).toBe(false);
    told.events[4712] = { participants: null, answer: "accepted" };
    await tapSend(card);
    expect(calls(hass, "event/answer")).toHaveLength(2);
    expect(windowText(card)).toContain("Svaret er sendt.");
    expect(texts(card, "dialog .after-error")).toEqual([
      after("dit svar 'Deltager' er registreret"),
    ]);
  });

  it("says Luk in place of Annullér while a changed answer cannot be seen to have gone, and Annullér once found not given", async () => {
    const told: Told = { events: { 4712: { participants: null, answer: "declined" } } };
    const { card } = await openEvent(4712, told, {
      commands: {
        "aula_connect/event/answer": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["not_done"]),
      },
    });
    const close = (): string[] =>
      texts(card, "dialog .event-act .window-actions:not(.check-again) .text-button");
    await tap(card, "dialog .event-act button", "Skift svar");
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    expect(close()).toEqual(["Annullér"]);
    await tapSend(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(close()).toEqual(["Luk"]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    expect(close()).toEqual(["Annullér"]);
  });

  it("still says an answer cannot be seen to have gone once its form is closed, and reads it back", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card, hass } = await openEvent(4712, told, {
      commands: {
        "aula_connect/event/answer": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["unknown"]),
      },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    await tapSend(card);
    await tap(card, "dialog .event-act .window-actions:not(.check-again) .text-button", "Luk");
    expect(all(card, '[aria-labelledby="answer-choice"]')).toEqual([]);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(calls(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    await tap(card, "dialog .event-act button", "Skift svar");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(sendButton(card).disabled).toBe(true);
  });

  it("still says a move cannot be seen to have gone once its step is left", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/move": outcomes(["unknown"]),
        "aula_connect/meeting/decline": outcomes(["unknown"]),
      },
    });
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "15.15");
    await tapSend(card);
    await tap(card, "dialog .event-act .window-actions:not(.check-again) .text-button", "Luk");
    expect(all(card, '[aria-labelledby="meeting-times"]')).toEqual([]);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(all(card, "dialog .check-again button")).toHaveLength(1);
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(sendButton(card).disabled).toBe(true);
  });

  it("still says a decline cannot be seen to have gone once its step is left", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/decline": outcomes(["unknown"]) },
    });
    await tap(card, "dialog .event-act button", "Afslå samtalen");
    await tapSend(card);
    await tap(card, "dialog .event-act .text-button", "Tilbage");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(all(card, "dialog .check-again button")).toHaveLength(1);
  });

  it("takes an answer found given on reading back as given", async () => {
    const told: Told = { events: { 4712: { participants: null } } };
    const { card, hass } = await openEvent(4712, told, {
      commands: {
        "aula_connect/event/answer": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      },
    });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager ikke");
    await tapSend(card);
    told.events[4712] = { participants: null, answer: "declined" };
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    expect(calls(hass, "event/answer")).toHaveLength(1);
    expect(windowText(card)).toContain("Svaret er sendt.");
    expect(texts(card, "dialog .after-error")).toEqual([
      after("dit svar 'Deltager ikke' er registreret"),
    ]);
  });

  it("takes a time found booked on reading back as booked", async () => {
    const told: Told = { events: { 4711: meeting(undefined) } };
    const { card, hass } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/book": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      },
    });
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "14.45");
    await tapSend(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(sendButton(card).disabled).toBe(true);
    told.events[4711] = meeting(3);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await settled(card);
    expect(calls(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(calls(hass, "meeting/book")).toHaveLength(1);
    expect(windowText(card)).toContain("Tiden er booket.");
    expect(texts(card, "dialog .after-error")).toEqual([after("tiden er booket")]);
    expect(windowText(card)).toContain("Jeres tid 14.45–15.00");
  });

  it("says a time was moved though Aula answered with an error", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card } = await openEvent(4711, told, {
      commands: { "aula_connect/meeting/move": outcomes(["after"], { after_error: false }) },
    });
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "15.15");
    told.events[4711] = meeting(5);
    await tapSend(card);
    expect(windowText(card)).toContain("Tiden er flyttet.");
    expect(texts(card, "dialog .after-error")).toEqual([after("tiden er flyttet")]);
  });

  it("reads a meeting declined back, and declines it again on a tap", async () => {
    const told: Told = { events: { 4711: meeting(1) } };
    const { card, hass } = await openEvent(4711, told, {
      commands: {
        "aula_connect/meeting/decline": outcomes(["unknown", "after"]),
        "aula_connect/unsettled/check": checks(["not_done"]),
      },
    });
    await tap(card, "dialog .event-act button", "Afslå samtalen");
    await tapSend(card);
    expect(texts(card, "dialog .alert:not(.warning)")).toContain(UNKNOWN);
    expect(sendButton(card).disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(windowText(card)).toContain(NOT_DONE);
    expect(sendButton(card).disabled).toBe(false);
    told.events[4711] = { meeting: null, booked: null };
    await tapSend(card);
    expect(calls(hass, "meeting/decline")).toHaveLength(2);
    expect(texts(card, "dialog .done-line")).toEqual(["Samtalen er afslået."]);
    expect(texts(card, "dialog .after-error")).toEqual([after("samtalen er afslået")]);
  });
});

describe("an event's window read by its id", () => {
  it("reads a meeting's times again for the child, and again after a change", async () => {
    history.replaceState(null, "", "/aula/week?aula=event-4711");
    const told: Told = { events: { 4711: meeting(1) } };
    const { card, hass } = await mount(WEEK, "thu-1000", {
      children: ANSWERING,
      today: todayOf,
      setup: telling(told),
      commands: { "aula_connect/meeting/move": () => ({ after_error: false }) },
    });
    await settled(card);
    await settled(card);
    expect(calls(hass, "event/get")).toEqual([
      { type: "aula_connect/event/get", entry_id: "entry-a", event_id: 4711 },
      { type: "aula_connect/event/get", entry_id: "entry-a", child_id: 1001, event_id: 4711 },
    ]);
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "15.30");
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(calls(hass, "event/get")).toHaveLength(3);
    expect(calls(hass, "event/get")[2]).toMatchObject({ child_id: 1001 });
    expect(windowText(card)).toContain("Tiden er flyttet.");
  });

  it("shows no time as the child's while the event read by its id is read again after a move", async () => {
    history.replaceState(null, "", "/aula/week?aula=event-4711");
    const invited = (own: number): Fields => ({
      ...meeting(own),
      children: [{ child_id: 1001, booked: meeting(own).booked }],
    });
    const told: Told = { events: { 4711: invited(1) } };
    const { card } = await mount(WEEK, "thu-1000", {
      children: ANSWERING,
      today: todayOf,
      setup: telling(told),
      commands: { "aula_connect/meeting/move": () => ({ after_error: false }) },
    });
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Jeres tid 14.15–14.30");
    await tap(card, "dialog .event-act button", "Skift tidspunkt");
    await tap(card, '[aria-labelledby="meeting-times"] .choice', "15.15");
    told.held = [];
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Tiden er flyttet.");
    expect(windowText(card)).not.toContain("Jeres tid");
    expect(all(card, "dialog .event-act .window-actions button")).toEqual([]);
    told.events[4711] = invited(5);
    await release(card, told);
    expect(windowText(card)).toContain("Jeres tid 15.15–15.30");
    expect(texts(card, "dialog .event-act .window-actions button")).toEqual([
      "Afslå samtalen",
      "Skift tidspunkt",
    ]);
  });

  it("reads nothing again where the login does not allow booking", async () => {
    history.replaceState(null, "", "/aula/week?aula=event-4711");
    const told: Told = { events: { 4711: meeting(1) } };
    const { card, hass } = await mount(WEEK, "thu-1000", {
      children: CHILDREN,
      setup: telling(told),
    });
    await settled(card);
    expect(calls(hass, "event/get")).toHaveLength(1);
    expect(windowText(card)).toContain("Jeres tid");
  });

  it("keeps the event shown where reading it again failed", async () => {
    history.replaceState(null, "", "/aula/week?aula=event-4712");
    const told: Told = {
      events: {
        4712: {
          participants: null,
          series: { occurrence: "2026-10-30", can_answer_series: false },
        },
      },
    };
    const { card, hass } = await mount(WEEK, "thu-1000", {
      children: ANSWERING,
      setup: telling(told),
      commands: {
        "aula_connect/event/answer": () => {
          delete told.events[4712];
          return { after_error: false };
        },
      },
    });
    await settled(card);
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Svaret er sendt.");
    expect(windowText(card)).toContain("Halloween-fest i SFO");
    expect(windowText(card)).toContain("Begivenheden findes ikke længere i Aula.");
    expect(calls(hass, "event/get")[1]).toEqual({
      type: "aula_connect/event/get",
      entry_id: "entry-a",
      event_id: 4712,
      occurrence: "2026-10-30",
    });
    expect(calls(hass, "event/answer")[0]).toMatchObject({ occurrence: "2026-10-30" });
  });

  it("says nothing of whose a plain invitation is, before, while or after it is answered", async () => {
    history.replaceState(null, "", "/aula/week?aula=event-4712");
    const answer = heldAnswer();
    const { card } = await mount(WEEK, "thu-1000", {
      children: ANSWERING,
      setup: telling({ events: { 4712: {} } }),
      commands: { "aula_connect/event/answer": answer.command },
    });
    await settled(card);
    expect(windowText(card)).toContain("Halloween-fest i SFO");
    const views = await declineRecorded(card, answer);
    expect(views.filter((view) => view.includes(NONE_INVITED))).toEqual([]);
    expect(all(card, 'dialog ha-icon[icon="mdi:account-question-outline"]')).toEqual([]);
  });

  it("says Aula lists none of the children for a meeting, in every view while it is answered", async () => {
    history.replaceState(null, "", "/aula/week?aula=event-4711");
    const answer = heldAnswer();
    const { card } = await mount(WEEK, "thu-1000", {
      children: ANSWERING,
      setup: telling({ events: { 4711: UNLISTED_MEETING } }),
      commands: { "aula_connect/event/answer": answer.command },
    });
    await settled(card);
    expect(windowText(card)).toContain("Skole-hjem-samtaler 3.B");
    const views = await declineRecorded(card, answer);
    expect(views.filter((view) => !view.includes(NONE_INVITED))).toEqual([]);
  });
});

describe("an event's window opened from a page", () => {
  it("says whom a meeting is for where Aula lists several of the children, as by its id", async () => {
    const booked = meeting(1).booked;
    const told: Told = {
      events: {
        4711: {
          ...meeting(1),
          children: [
            { child_id: 1001, booked },
            { child_id: 1002, booked: null },
          ],
        },
      },
    };
    const { card, hass } = await openEvent(4711, told);
    expect(texts(card, "dialog .window-note")).toEqual(["For Ida"]);
    expect(calls(hass, "event/get")).toEqual([
      { type: "aula_connect/event/get", entry_id: "entry-a", child_id: 1001, event_id: 4711 },
    ]);
    expect(windowText(card)).toContain("Jeres tid 14.15–14.30");
  });
});

describe("a repeating event from the week", () => {
  const SHOWN = "2026-10-30";

  /** Answers `aula_connect/event/get` for the occurrence asked, the series' first without one. */
  function byOccurrence(hass: FakeHass): void {
    const answer = hass.callWS.getMockImplementation();
    hass.callWS.mockImplementation((message) =>
      message.type === "aula_connect/event/get"
        ? Promise.resolve({
            event: {
              ...EVENT_DETAILS[4712],
              participants: null,
              series: { occurrence: message.occurrence ?? "2026-10-23", can_answer_series: true },
            },
          })
        : (answer?.(message) ?? Promise.resolve()),
    );
  }

  function repeating(child: Child): WeekData {
    const data = scenarioNamed("thu-1930-meeting").data(child);
    return {
      ...data,
      events: (data.events ?? []).map((event) =>
        event.id === 4712 ? { ...event, occurrence: SHOWN } : event,
      ),
    };
  }

  it("answers for this time alone for the day the week shows, naming it in the address", async () => {
    history.replaceState(null, "", "/aula/week");
    const { card, hass } = await mount(WEEK, "thu-1930-meeting", {
      children: ANSWERING,
      config: { children: [1001] },
      week: repeating,
      setup: byOccurrence,
      commands: { "aula_connect/event/answer": () => ({ after_error: false }) },
    });
    await tap(card, '.focus-day [data-block="timetable"] .more');
    await tap(card, `.opens[data-detail$="|4712-${SHOWN}"]`);
    await settled(card);
    expect(location.search).toBe(`?aula=event-4712-${SHOWN}`);
    expect(calls(hass, "event/get")[0]).toMatchObject({ event_id: 4712, occurrence: SHOWN });
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    await tap(card, '[aria-labelledby="answer-scope"] .choice', "Kun denne gang");
    sendButton(card).click();
    await settled(card);
    expect(calls(hass, "event/answer")[0]).toMatchObject({ answer: "accepted", occurrence: SHOWN });
  });

  it("shows each time of a repeating event in a week, and opens each for its own time", async () => {
    const NEXT = "2026-11-02";
    history.replaceState(null, "", "/aula/week");
    const { card, hass } = await mount(WEEK, "thu-1930-meeting", {
      children: ANSWERING,
      config: { children: [1001] },
      week: (child) => {
        const data = repeating(child);
        const party = present((data.events ?? []).find((event) => event.id === 4712));
        const next = {
          ...party,
          start: local(NEXT, "15:00"),
          end: local(NEXT, "17:00"),
          occurrence: NEXT,
        };
        return { ...data, events: [...(data.events ?? []), next] };
      },
      setup: byOccurrence,
    });
    await tap(card, '.focus-day [data-block="timetable"] .more');
    await tap(card, `.opens[data-detail$="|4712-${SHOWN}"]`);
    await settled(card);
    expect(location.search).toBe(`?aula=event-4712-${SHOWN}`);
    await tap(card, "dialog .detail-close");
    const monday = present(
      [...(card.shadowRoot?.querySelectorAll<HTMLDetailsElement>(".day-row") ?? [])].find(
        (row) => row.querySelector(".sr")?.textContent.includes("2.\u00a0november") === true,
      ),
    );
    expect(monday.textContent).toContain("Halloween-fest i SFO");
    monday.open = true;
    monday.dispatchEvent(new Event("toggle"));
    await settled(card);
    present(monday.querySelector<HTMLButtonElement>('[data-block="timetable"] .more')).click();
    await settled(card);
    await tap(card, `.opens[data-detail$="|4712-${NEXT}"]`);
    await settled(card);
    expect(location.search).toBe(`?aula=event-4712-${NEXT}`);
    expect(calls(hass, "event/get").map((message) => message.occurrence)).toEqual([SHOWN, NEXT]);
  });

  it("reads the occurrence the page's address names", async () => {
    history.replaceState(null, "", `/aula/week?aula=event-4712-${SHOWN}`);
    const { card, hass } = await mount(WEEK, "thu-1930-meeting", {
      children: ANSWERING,
      config: { children: [1001] },
      setup: byOccurrence,
    });
    await settled(card);
    expect(calls(hass, "event/get")[0]).toEqual({
      type: "aula_connect/event/get",
      entry_id: "entry-a",
      event_id: 4712,
      occurrence: SHOWN,
    });
    expect(windowText(card)).toContain("Halloween-fest i SFO");
  });
});

describe("the overview", () => {
  const CALENDAR = [
    unreadItem("5:4712", { event_type: "invited_to_event_response_required", event_id: 4712 }),
    unreadItem("5:4711", {
      event_type: "invited_to_school_home_meeting",
      event_id: 4711,
      child_id: 1001,
    }),
  ];

  function overviewCommands(items: () => unknown[], answer: () => unknown): Commands {
    return {
      "aula_connect/vacation/list": () => ({ vacations: [] }),
      "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
      "aula_connect/unread/subscribe": () => ({
        unread: { ...UNREAD.unread, calendar: CALENDAR },
      }),
      "aula_connect/notification/list": (message) => ({
        kind: message.kind,
        notifications: items(),
        message_notification_count: 0,
      }),
      "aula_connect/event/answer": answer,
    };
  }

  it("lists an invitation awaiting an answer and a meeting to book, with their deadlines, until answered", async () => {
    const party: Fields = { ...EVENT_DETAILS[4712], participants: null };
    const told: Told = { events: { 4712: { participants: null } } };
    const listed = (): unknown[] => [
      notificationOf(present(CALENDAR[0]), { event: party }),
      notificationOf(present(CALENDAR[1]), {
        event: {
          ...EVENT_DETAILS[4711],
          deadline_passed: false,
          children: [{ child_id: 1001, booked: null }],
        },
      }),
    ];
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(ANSWERING),
      today: todayOf,
      setup: telling(told),
      commands: overviewCommands(listed, () => {
        party.answer = "accepted";
        return { after_error: false };
      }),
    });
    await settled(card);
    expect(texts(card, ".attn-group-head")).toContain("Invitationer2");
    expect(texts(card, '.attn-chip[data-detail="attn|invitations"] .attn-chip-word')).toEqual([
      "Invitationer",
    ]);
    expect(texts(card, '.attn [data-detail^="invite|"]')).toEqual([
      "Skole-hjem-samtaler 3.B Book en tid til Ida · Svar senest 23. okt.",
      "Halloween-fest i SFO Svar senest 29. okt.",
    ]);
    expect(all(card, '.attn [data-detail^="invite|"]')).toHaveLength(2);
    const lists = (): unknown[] =>
      calls(hass, "notification/list").filter(
        (message) => (message as Record<string, unknown>).kind === "calendar",
      );
    expect(lists()).toEqual([
      { type: "aula_connect/notification/list", entry_id: "entry-a", kind: "calendar" },
    ]);
    await tap(card, '.attn [data-detail="invite|4712"]');
    expect(calls(hass, "event/get")).toEqual([
      { type: "aula_connect/event/get", entry_id: "entry-a", event_id: 4712 },
    ]);
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    sendButton(card).click();
    await settled(card);
    await settled(card);
    expect(windowText(card)).toContain("Svaret er sendt.");
    expect(lists()).toHaveLength(2);
    expect(texts(card, '.attn [data-detail^="invite|"]')).toEqual([
      "Skole-hjem-samtaler 3.B Book en tid til Ida · Svar senest 23. okt.",
    ]);
  });

  it("answers for the time invited to alone, not the series' next", async () => {
    const invited = "2026-11-06";
    const series = (occurrence: unknown): Fields => ({
      ...EVENT_DETAILS[4712],
      participants: null,
      series: { occurrence: occurrence ?? "2026-10-30", can_answer_series: true },
    });
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(ANSWERING),
      today: todayOf,
      setup: (hass) => {
        const answer = hass.callWS.getMockImplementation();
        hass.callWS.mockImplementation((message) =>
          message.type === "aula_connect/event/get"
            ? Promise.resolve({ event: series(message.occurrence) })
            : (answer?.(message) ?? Promise.resolve()),
        );
      },
      commands: overviewCommands(
        () => [notificationOf(present(CALENDAR[0]), { event: series(null), occurrence: invited })],
        () => ({ after_error: false }),
      ),
    });
    await settled(card);
    await tap(card, '.attn [data-detail="invite|4712"]');
    expect(calls(hass, "event/get")).toEqual([
      { type: "aula_connect/event/get", entry_id: "entry-a", event_id: 4712, occurrence: invited },
    ]);
    await tap(card, '[aria-labelledby="answer-choice"] .choice', "Deltager");
    await tap(card, '[aria-labelledby="answer-scope"] .choice', "Kun denne gang");
    sendButton(card).click();
    await settled(card);
    expect(calls(hass, "event/answer")[0]).toMatchObject({
      answer: "accepted",
      occurrence: invited,
    });
  });

  it("opens the invitation the page's address names once the invitations have come", async () => {
    history.replaceState(null, "", "/aula/aula?aula=event-4712");
    const party: Fields = { ...EVENT_DETAILS[4712], participants: null };
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(ANSWERING),
      today: todayOf,
      setup: telling({ events: { 4712: { participants: null } } }),
      commands: overviewCommands(
        () => [notificationOf(present(CALENDAR[0]), { event: party })],
        () => null,
      ),
    });
    await settled(card);
    await settled(card);
    expect(texts(card, "dialog .detail-title")).toEqual(["Halloween-fest i SFO"]);
    await tap(card, "dialog .detail-close");
    expect(location.search).toBe("");
  });

  it("says an invitation without a deadline awaits an answer", async () => {
    const party = { ...EVENT_DETAILS[4712], deadline: null };
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(ANSWERING),
      today: todayOf,
      commands: overviewCommands(
        () => [notificationOf(present(CALENDAR[0]), { event: party })],
        () => null,
      ),
    });
    await settled(card);
    expect(texts(card, '.attn [data-detail^="invite|"] .news-by')).toEqual([
      "Venter på jeres svar",
    ]);
  });

  it("says nothing of whose a plain invitation opened from Invitationer is, while it is answered", async () => {
    const party: Fields = { ...EVENT_DETAILS[4712], participants: null };
    const answer = heldAnswer();
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(ANSWERING),
      today: todayOf,
      setup: telling({ events: { 4712: { participants: null } } }),
      commands: overviewCommands(
        () => [notificationOf(present(CALENDAR[0]), { event: party })],
        answer.command,
      ),
    });
    await settled(card);
    await tap(card, '.attn [data-detail="invite|4712"]');
    expect(windowText(card)).toContain("Halloween-fest i SFO");
    const views = await declineRecorded(card, answer);
    expect(views.filter((view) => view.includes(NONE_INVITED))).toEqual([]);
  });

  it("says Aula lists none of the children for a meeting opened from Invitationer, while it is answered", async () => {
    const unlisted: Fields = { ...EVENT_DETAILS[4711], ...UNLISTED_MEETING };
    const answer = heldAnswer();
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: seeingUnread(ANSWERING),
      today: todayOf,
      setup: telling({ events: { 4711: UNLISTED_MEETING } }),
      commands: overviewCommands(
        () => [notificationOf(present(CALENDAR[1]), { event: unlisted })],
        answer.command,
      ),
    });
    await settled(card);
    await tap(card, '.attn [data-detail="invite|4711"]');
    expect(windowText(card)).toContain("Skole-hjem-samtaler 3.B");
    const views = await declineRecorded(card, answer);
    expect(views.filter((view) => !view.includes(NONE_INVITED))).toEqual([]);
  });

  it("reads no calendar items where nothing in it is unread, or nothing is read as unread", async () => {
    const { card, hass } = await mount(OVERVIEW, "thu-1000", {
      children: ANSWERING,
      today: todayOf,
      commands: overviewCommands(
        () => [],
        () => null,
      ),
    });
    await settled(card);
    expect(calls(hass, "notification/list")).toEqual([]);
    expect(texts(card, ".attn-group-head")).not.toContain("Invitationer2");
  });
});
