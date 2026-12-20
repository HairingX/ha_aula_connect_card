import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  answerEvent,
  changeMeeting,
  eventChangeErrorText,
  fetchEventById,
} from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import type { CalendarEvent, CallWS, Child, Day, EventDetails } from "../../src/core/types.ts";
import { present, sendingOffContract, wsError } from "../fake-hass.ts";
import { CHILDREN, EVENT_DETAILS, MEETING, PARTY } from "../fixtures/week.ts";

/** What `aula_connect/event/get` answers of a child's event, as the week gives it. */
async function fetchEvent(
  callWS: CallWS,
  child: Pick<Child, "entry_id" | "child_id">,
  event: CalendarEvent,
  id: number,
  occurrence?: Day | null,
): Promise<EventDetails> {
  return (await fetchEventById(callWS, child.entry_id, id, child.child_id, occurrence, event))
    .details;
}

const t = translator("en");
const IDA = present(CHILDREN[0]);

function answering(reply: unknown): ReturnType<typeof vi.fn<CallWS>> {
  return vi.fn<CallWS>(() => Promise.resolve({ event: reply } as never));
}

beforeEach(sendingOffContract);

describe("what Aula Connect tells of answering an event", () => {
  it("takes whether the guardian may answer, the answers, the numbers asked and the series", async () => {
    const details = await fetchEvent(
      answering({
        ...EVENT_DETAILS[4712],
        answer_options: ["declined", "tentative", "accepted", 3],
        participants: { max: 60, taken: 41.6, max_answer: -2, adult_count: 2, child_count: "1" },
        series: { occurrence: "2026-10-30", can_answer_series: true },
      }),
      IDA,
      PARTY,
      4712,
    );
    expect(details.can_answer).toBe(true);
    expect(details.answer_options).toEqual(["accepted", "declined"]);
    expect(details.participants).toEqual({
      max: 60,
      taken: 41,
      max_answer: null,
      adult_count: 2,
      child_count: null,
    });
    expect(details.series).toEqual({ occurrence: "2026-10-30", can_answer_series: true });
  });

  it("takes a series without a day it can read as one without an occurrence", async () => {
    const details = await fetchEvent(
      answering({ series: { occurrence: "on Friday" }, participants: {} }),
      IDA,
      PARTY,
      4712,
    );
    expect(details.series).toEqual({ occurrence: null, can_answer_series: false });
    expect(details.participants).toEqual({
      max: null,
      taken: null,
      max_answer: null,
      adult_count: null,
      child_count: null,
    });
  });

  it("takes a meeting's times as they concern the child, leaving out a time it cannot place", async () => {
    const details = await fetchEvent(
      answering({
        meeting: {
          can_book: true,
          per_time: 0,
          times: [
            {
              slot_id: 301,
              index: 2,
              start: MEETING.start,
              end: MEETING.end,
              free: 2,
              own: true,
              blocked: true,
            },
            { slot_id: "301", index: 3, start: MEETING.start, end: MEETING.end },
            { slot_id: 301, index: "4", start: MEETING.start, end: MEETING.end },
            { slot_id: 301, index: 5, start: MEETING.start },
            { slot_id: 301, index: 6, end: MEETING.end },
          ],
        },
      }),
      IDA,
      MEETING,
      4711,
    );
    expect(details.meeting).toEqual({
      can_book: true,
      per_time: 1,
      times: [
        {
          slot_id: 301,
          index: 2,
          start: MEETING.start,
          end: MEETING.end,
          location: null,
          free: 2,
          blocked: true,
          own: true,
          bookable: false,
        },
      ],
    });
  });

  it("reads an event by its id for a child, its meeting's times being the child's", async () => {
    const callWS = answering(EVENT_DETAILS[4711]);
    const found = await fetchEventById(callWS, "entry-a", 4711, 1001);
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/event/get",
      entry_id: "entry-a",
      child_id: 1001,
      event_id: 4711,
    });
    expect(found.details.meeting?.times).toHaveLength(8);
    expect(found.details.meeting?.times[1]).toMatchObject({ index: 1, own: true, free: 0 });
  });

  it("asks for an occurrence only where it is known", async () => {
    const callWS = answering(EVENT_DETAILS[4712]);
    await fetchEvent(callWS, IDA, PARTY, 4712, "2026-10-30");
    await fetchEvent(callWS, IDA, PARTY, 4712, null);
    await fetchEventById(callWS, "entry-a", 4712, undefined, "2026-10-30");
    expect(callWS.mock.calls.map(([message]) => message)).toEqual([
      {
        type: "aula_connect/event/get",
        entry_id: "entry-a",
        child_id: 1001,
        event_id: 4712,
        occurrence: "2026-10-30",
      },
      { type: "aula_connect/event/get", entry_id: "entry-a", child_id: 1001, event_id: 4712 },
      {
        type: "aula_connect/event/get",
        entry_id: "entry-a",
        event_id: 4712,
        occurrence: "2026-10-30",
      },
    ]);
  });
});

describe("answering an event and changing a meeting's time", () => {
  it("sends the answer once, with the occurrence and the numbers as given", async () => {
    const callWS = answering(null);
    await answerEvent(callWS, "entry-a", 4712, {
      answer: "accepted",
      occurrence: null,
      adult_count: 2,
      child_count: 1,
    });
    expect(callWS).toHaveBeenCalledExactlyOnceWith({
      type: "aula_connect/event/answer",
      entry_id: "entry-a",
      event_id: 4712,
      answer: "accepted",
      occurrence: null,
      adult_count: 2,
      child_count: 1,
    });
  });

  it.each(["book", "move", "decline"] as const)(
    "sends a %s of a meeting's time for the child once",
    async (change) => {
      const callWS = answering(null);
      await changeMeeting(callWS, change, IDA, 4711, { slot_id: 301, index: 3 });
      expect(callWS).toHaveBeenCalledExactlyOnceWith({
        type: `aula_connect/meeting/${change}`,
        entry_id: "entry-a",
        event_id: 4711,
        child_id: 1001,
        slot_id: 301,
        index: 3,
      });
    },
  );

  it.each([
    [wsError("slot_taken", "Taken"), "The time was taken meanwhile. Choose another."],
    [wsError("not_allowed", "No"), t("actionNotAllowed")],
    [wsError("home_assistant_error", "Timeout"), t("actionFailed")],
  ])("says what became of a change that failed with %j", (error, text) => {
    expect(eventChangeErrorText(error, t)).toBe(text);
  });
});
