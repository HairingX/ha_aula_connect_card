import { describe, expect, it } from "vitest";

import { fetchEventById } from "../../src/core/api.ts";
import type { EventById, EventDetails, NotificationItem } from "../../src/core/types.ts";
import {
  answerDraft,
  answerRequest,
  asksNumbers,
  freeTimes,
  ownTime,
  roomFor,
  timeKey,
  waitingEvents,
} from "../../src/model/invitation.ts";
import { present } from "../fake-hass.ts";
import { wireEvent } from "../fixtures/wire.ts";
import { CHILDREN, EVENT_DETAILS, local } from "../fixtures/week.ts";

const [IDA, OSKAR] = CHILDREN as [(typeof CHILDREN)[0], (typeof CHILDREN)[0]];

async function read(id: number, more: Record<string, unknown> = {}): Promise<EventById> {
  return fetchEventById(
    () => Promise.resolve({ event: wireEvent({ ...EVENT_DETAILS[id], ...more }) }),
    "entry-a",
    id,
  );
}

async function details(more: Record<string, unknown> = {}): Promise<EventDetails> {
  return (await read(4712, more)).details;
}

describe("an answer to an invitation", () => {
  it("starts with nothing chosen, and the numbers the guardian gave before or none", async () => {
    expect(answerDraft(await details())).toEqual({
      answer: null,
      adults: 0,
      children: 0,
      scope: null,
    });
    const before = await details({
      participants: { max: 60, taken: 41, free: 19, adult_count: 2, child_count: 1 },
    });
    expect(answerDraft(before)).toMatchObject({ adults: 2, children: 1 });
    expect(answerDraft(await details({ participants: null }))).toMatchObject({
      adults: 0,
      children: 0,
    });
  });

  it("asks how many come only of one who comes, where Aula asks", async () => {
    const asked = await details();
    expect(asksNumbers(asked, { ...answerDraft(asked), answer: "accepted" })).toBe(true);
    expect(asksNumbers(asked, { ...answerDraft(asked), answer: "declined" })).toBe(false);
    const none = await details({ participants: null });
    expect(asksNumbers(none, { ...answerDraft(none), answer: "accepted" })).toBe(false);
  });

  it("event_facts_are_shown_as_sent: the room left is Aula Connect's, without a limit none", async () => {
    const asked = await details({
      participants: { max: 60, taken: 58, max_answer: 7, adult_count: 1, child_count: null },
    });
    expect(roomFor(asked)).toBe(7);
    const unlimited = await details({
      participants: { max: null, taken: 3, max_answer: null, adult_count: null, child_count: null },
    });
    expect(roomFor(unlimited)).toBeUndefined();
  });

  it("sends the occurrence for this time alone, and the numbers only where they are asked", async () => {
    const series = await details({
      series: { occurrence: "2026-10-30", can_answer_series: true },
    });
    const draft = { ...answerDraft(series), answer: "accepted" as const, adults: 2, children: 1 };
    expect(answerRequest(series, { ...draft, scope: "once" })).toEqual({
      answer: "accepted",
      occurrence: "2026-10-30",
      adult_count: 2,
      child_count: 1,
    });
    expect(answerRequest(series, { ...draft, scope: "series" })).toMatchObject({
      occurrence: null,
    });
    const once = await details({
      series: { occurrence: "2026-10-30", can_answer_series: false },
    });
    expect(answerRequest(once, { ...draft, answer: "declined" })).toEqual({
      answer: "declined",
      occurrence: "2026-10-30",
      adult_count: null,
      child_count: null,
    });
    expect(answerRequest(await details(), { ...draft, answer: null })).toMatchObject({
      answer: "declined",
      occurrence: null,
    });
  });
});

describe("a meeting's times", () => {
  it("gives the child's own time, and the free times it may have", async () => {
    const meeting = present((await read(4711)).details.meeting);
    expect(ownTime(meeting)?.index).toBe(1);
    expect(freeTimes(meeting).map((time) => time.index)).toEqual([0, 3, 5, 6]);
    expect(timeKey({ slot_id: 301, index: 3 })).toBe("301|3");
    expect(ownTime({ ...meeting, times: [] })).toBeUndefined();
  });
});

describe("what waits for the family in the calendar", () => {
  function item(id: number, event: EventById | null): NotificationItem {
    return {
      key: `5:${String(id)}`,
      event_type: "invitation",
      child_id: null,
      event_id: event === null ? null : id,
      vacation_request_id: null,
      post_id: null,
      thread_id: null,
      album_id: null,
      media_ids: [],
      common_file_id: null,
      document_id: null,
      time: null,
      title: null,
      event,
      occurrence: null,
      unseen: 0,
      request: null,
      thread: null,
    };
  }

  it("lists an invitation without an answer and a meeting without a child's time, the first due first", async () => {
    const party = await read(4712, { deadline: local("2026-10-29", "23:59") });
    const meeting = await read(4711, {
      deadline_passed: false,
      deadline: local("2026-10-23", "23:00"),
      children: [
        { child_id: 1001, booked: null },
        { child_id: 1002, booked: null },
        { child_id: 1003, booked: null },
      ],
    });
    const open = await read(4712, { id: 4713, deadline: null, answer: "waiting" });
    const waiting = waitingEvents(
      [
        item(4713, { ...open, event: { ...open.event, id: 4713 } }),
        item(4712, party),
        item(4712, party),
        item(4711, meeting),
        item(1, null),
      ],
      CHILDREN,
    );
    expect(waiting.map((found) => [found.id, found.kind, found.deadline])).toEqual([
      [4711, "book", local("2026-10-23", "23:00")],
      [4712, "answer", local("2026-10-29", "23:59")],
      [4713, "answer", null],
    ]);
    expect(waiting[0]?.children).toEqual([IDA, OSKAR]);
    expect(waiting[1]?.children).toEqual([]);
  });

  it("event_facts_are_shown_as_sent: waits only where Aula Connect says an answer or a time is awaited", async () => {
    const told = await read(4712, { answer: "accepted", awaits_answer: true });
    const untold = await read(4712, { awaits_answer: false });
    const meeting = await read(4711, {
      deadline_passed: false,
      children: [
        { child_id: 1001, booked: null, needs_booking: false },
        { child_id: 1002, booked: null, needs_booking: true },
      ],
    });
    const waiting = waitingEvents(
      [item(4712, told), item(4714, untold), item(4711, meeting)],
      CHILDREN,
    );
    expect(waiting.map((found) => [found.id, found.kind])).toEqual([
      [4711, "book"],
      [4712, "answer"],
    ]);
    expect(waiting[0]?.children).toEqual([OSKAR]);
  });

  it("leaves out what is answered or booked, past its deadline, or not to be answered", async () => {
    const answered = await read(4712, { answer: "accepted" });
    const closed = await read(4712, { can_answer: false });
    const booked = await read(4711, { deadline_passed: false });
    const late = await read(4711, { children: [{ child_id: 1001, booked: null }] });
    expect(
      waitingEvents(
        [answered, closed, booked, late].map((event, index) => item(index + 1, event)),
        CHILDREN,
      ),
    ).toEqual([]);
  });
});
