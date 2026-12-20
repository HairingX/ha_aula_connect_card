import { describe, expect, it, vi } from "vitest";

import {
  ApiMismatch,
  checkApi,
  errorText,
  eventErrorText,
  eventId,
  fetchChildren,
  fetchEventById,
  listedOf,
  NotConnected,
  sendThrough,
  subscribeWeek,
} from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import type { CalendarEvent, Child, Day, EventDetails } from "../../src/core/types.ts";
import { CONTRACT } from "../contract.ts";
import { CHILDREN, EVENT_DETAILS, MEETING, weekData } from "../fixtures/week.ts";
import { wireEvent } from "../fixtures/wire.ts";
import {
  fakeHass,
  FakeConnection,
  infoAnswer,
  lostCommand,
  present,
  sendingOffContract,
  wireChild,
  wsError,
} from "../fake-hass.ts";

/** What `aula_connect/event` answers of a child's event, as the week gives it. */
async function fetchEvent(
  callWS: Parameters<typeof fetchEventById>[0],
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
const RANGE = { start: "2026-10-26", end: "2026-11-09" };

describe("sendThrough", () => {
  it("hands Home Assistant a copy, so that the message sent stays as it was", async () => {
    const hass = fakeHass({ children: CHILDREN });
    const message = { type: "aula_connect/sick/check", entry_id: "entry-a", child_id: 1001 };
    await sendThrough(hass)(message);
    expect(message).toEqual({
      type: "aula_connect/sick/check",
      entry_id: "entry-a",
      child_id: 1001,
    });
    expect(hass.callWS).toHaveBeenCalledWith(message);
  });
});

describe("fetchChildren", () => {
  function listing(children: unknown): FakeConnection {
    const connection = new FakeConnection();
    connection.children = () => children;
    return connection;
  }

  it("lists the children with aula_connect/child/subscribe, and ends the subscription", async () => {
    const connection = listing({ children: CHILDREN.map(wireChild) });
    await expect(fetchChildren(connection)).resolves.toEqual(CHILDREN);
    const [subscription] = connection.childFollowers;
    expect(subscription?.message).toEqual({ type: "aula_connect/child/subscribe" });
    expect(subscription?.unsubscribe).toHaveBeenCalledOnce();
  });

  it("lists the children where ending the subscription fails", async () => {
    const connection = listing({ children: CHILDREN.map(wireChild) });
    const subscribe = connection.subscribeMessage.bind(connection);
    connection.subscribeMessage = vi.fn(async (...args: Parameters<typeof subscribe>) => {
      const unsubscribe = await subscribe(...args);
      return vi.fn(() => unsubscribe().then(() => Promise.reject(new Error("gone"))));
    });
    await expect(fetchChildren(connection)).resolves.toEqual(CHILDREN);
    expect(connection.childFollowers[0]?.unsubscribe).toHaveBeenCalledOnce();
  });

  it("is refused with the websocket's error", async () => {
    const connection = new FakeConnection();
    connection.children = () => {
      throw wsError("unknown_command", "Unknown command.");
    };
    await expect(fetchChildren(connection)).rejects.toMatchObject({ code: "unknown_command" });
  });

  it("leaves out what is not a child, where it reads tolerantly", async () => {
    sendingOffContract();
    const odd = [{ ...wireChild(present(CHILDREN[0])), child_id: "1001" }, null, "Ida"];
    await expect(
      fetchChildren(listing({ children: [...odd, wireChild(present(CHILDREN[1]))] })),
    ).resolves.toEqual([CHILDREN[1]]);
    await expect(fetchChildren(listing({ children: {} }))).resolves.toEqual([]);
  });
});

describe("reading what the API sends", () => {
  it("throws on what its contract does not hold where it reads strictly, and mends it otherwise", () => {
    expect(() => listedOf({ changes: "none" })).toThrow("Aula Connect sent a list outside its API");
    sendingOffContract();
    expect(listedOf({ changes: "none" })).toEqual([]);
  });
});

describe("checkApi", () => {
  it("returns the change groups Aula Connect tells, none where it tells none", async () => {
    await expect(checkApi(() => Promise.resolve(infoAnswer()))).resolves.toMatchObject({
      changeGroups: CONTRACT.groups,
      timeZone: "Europe/Copenhagen",
    });
    await expect(
      checkApi(() => Promise.resolve({ ...infoAnswer(), change_groups: null })),
    ).resolves.toMatchObject({ changeGroups: {}, timeZone: "Europe/Copenhagen" });
  });

  it("asks for the integration to be updated where Aula Connect answers no API at all", async () => {
    await expect(checkApi(() => Promise.resolve(null))).rejects.toMatchObject({
      outdated: "integration",
    });
  });
});

describe("subscribeWeek", () => {
  it("subscribes to the child's range, not renewed on reconnect", async () => {
    const connection = new FakeConnection();
    await subscribeWeek(connection, IDA, RANGE, vi.fn(), vi.fn());
    expect(connection.subscriptions[0]?.message).toEqual({
      type: "aula_connect/week/subscribe",
      entry_id: "entry-a",
      child_id: 1001,
      start: "2026-10-26",
      end: "2026-11-09",
    });
    expect(connection.subscriptions[0]?.options).toEqual({ resubscribe: false });
  });

  it("gives every event as a whole range, filling in what is missing, nothing to bring among it", async () => {
    sendingOffContract();
    const connection = new FakeConnection();
    const callback = vi.fn();
    await subscribeWeek(connection, IDA, RANGE, callback, vi.fn());
    const send = (message: unknown): void => connection.subscriptions[0]?.callback(message);
    send({
      start: "2026-10-26",
      end: "2026-11-09",
      lessons: [],
      events: [],
      tasks: "none",
      birthdays: [],
    });
    send(null);
    expect(callback.mock.calls).toEqual([
      [
        {
          weeks: [
            { start: "2026-10-26", plan: "none" },
            { start: "2026-11-02", plan: "none" },
          ],
          start: "2026-10-26",
          end: "2026-11-09",
          lessons: [],
          events: [],
          tasks: [],
          birthdays: [],
          pack: {},
          changes: [],
          things: [],
          used: [],
        },
      ],
      [
        {
          weeks: [],
          start: "2026-10-26",
          end: "2026-11-09",
          lessons: [],
          events: [],
          tasks: [],
          birthdays: [],
          pack: {},
          changes: [],
          things: [],
          used: [],
        },
      ],
    ]);
  });

  it("keeps a part Aula Connect could not read as not read", async () => {
    const connection = new FakeConnection();
    const callback = vi.fn();
    await subscribeWeek(connection, IDA, RANGE, callback, vi.fn());
    connection.subscriptions[0]?.callback({
      ...weekData("2026-10-26"),
      lessons: null,
      events: null,
      tasks: null,
      birthdays: null,
    });
    expect(callback).toHaveBeenCalledWith(
      expect.objectContaining({ lessons: null, events: null, tasks: null, birthdays: null }),
    );
  });

  it("leaves out items it cannot show, and fills in the fields an item lacks", async () => {
    sendingOffContract();
    const connection = new FakeConnection();
    const callback = vi.fn();
    await subscribeWeek(connection, IDA, RANGE, callback, vi.fn());
    const start = "2026-10-29T08:00:00+01:00";
    const end = "2026-10-29T08:45:00+01:00";
    connection.subscriptions[0]?.callback({
      weeks: [{ start: "2026-10-26", plan: "drafted" }, { plan: "published" }],
      lessons: [
        { id: 1, start, end, title: "DAN", teachers: ["Karen Lund", 3], location: 7 },
        { id: 2, start, end, title: null },
        "lesson",
      ],
      events: [
        { id: "e", start: "2026-10-30", end: "2026-10-31", all_day: true, title: "Skolefoto" },
        { id: "g", start, end, title: "Svømning", occurrence: "2026-10-29" },
        { id: "h", start, end, title: "Kor", occurrence: "torsdag" },
        { id: "f", start, title: "No end" },
      ],
      tasks: [{ id: {}, date: "2026-10-29", content: 5 }, { content: "No day" }],
      birthdays: [{ date: "2026-10-30", name: "Alma" }, { date: "2026-10-30" }],
    });
    expect(callback.mock.calls[0]?.[0]).toMatchObject({
      weeks: [{ start: "2026-10-26", plan: "unknown" }],
      lessons: [
        {
          id: 1,
          start,
          end,
          title: "DAN",
          teachers: ["Karen Lund"],
          location: null,
          status: null,
        },
      ],
      events: [
        {
          id: "e",
          start: "2026-10-30",
          end: "2026-10-31",
          all_day: true,
          title: "Skolefoto",
          type: "unknown",
          location: null,
        },
        { id: "g", occurrence: "2026-10-29" },
        { id: "h", occurrence: null },
      ],
      tasks: [
        {
          id: "",
          date: "2026-10-29",
          type: "unknown",
          title: null,
          content: "",
          subject: "",
          group: "",
          author: "",
        },
      ],
      birthdays: [{ date: "2026-10-30", name: "Alma" }],
    });
  });

  it("tells when the integration ends the subscription", async () => {
    const connection = new FakeConnection();
    const callback = vi.fn();
    const ended = vi.fn();
    await subscribeWeek(connection, IDA, RANGE, callback, ended);
    connection.subscriptions[0]?.callback({ ended: true });
    expect(ended).toHaveBeenCalledOnce();
    expect(callback).not.toHaveBeenCalled();
  });
});

describe("errors", () => {
  it.each([
    [{ code: "unknown_command", message: "Unknown command." }, t("notLoaded")],
    [{ code: "not_found", message: "Child not found" }, t("errorNotFound")],
    [{ code: "not_allowed", message: "Not allowed" }, t("actionNotAllowed")],
    [{ code: "not_supported", message: "Not supported" }, t("actionNotSupported")],
    [
      { code: "invalid_format", message: "end before start" },
      "Aula Connect could not read the request.",
    ],
    [
      { code: "home_assistant_error", message: "Timeout" },
      "Aula could not be read just now. Try again later.",
    ],
    [{ code: 500, message: 42 }, "Could not load from Aula: [object Object]"],
    ["Connection lost", "Could not load from Aula: Connection lost"],
    [lostCommand(), "Could not load from Aula: the connection to Home Assistant is down."],
    [new NotConnected(), "Could not load from Aula: the connection to Home Assistant is down."],
    [null, "Could not load from Aula: null"],
    [new ApiMismatch("integration"), t("updateIntegration")],
    [new ApiMismatch("dashboard"), t("updateDashboard")],
  ])("gives %j as %j", (error, text) => {
    expect(errorText(error, t)).toBe(text);
  });
});

describe("eventId", () => {
  it.each([
    ["4711", 4711],
    [12, 12],
    ["e2", undefined],
    ["12a", undefined],
    ["", undefined],
    [1.5, undefined],
    ["99999999999999999999", undefined],
  ])("gives %j as %j", (id, expected) => {
    expect(eventId({ ...MEETING, id })).toBe(expected);
  });
});

describe("fetchEvent", () => {
  it("asks aula_connect/event for the child's event, and gives Aula's answer", async () => {
    const callWS = vi.fn(() => Promise.resolve({ event: wireEvent(present(EVENT_DETAILS[4711])) }));
    const details = await fetchEvent(callWS, IDA, MEETING, 4711);
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/event/get",
      entry_id: "entry-a",
      child_id: 1001,
      event_id: 4711,
    });
    const { children, id, ...told } = wireEvent(present(EVENT_DETAILS[4711]));
    expect(children).toHaveLength(1);
    expect(id).toBe(4711);
    expect(details).toEqual(told);
  });

  it("takes what the answer lacks from the week, or leaves it empty", async () => {
    sendingOffContract();
    await expect(fetchEvent(() => Promise.resolve(null), IDA, MEETING, 4711)).resolves.toEqual({
      title: MEETING.title,
      type: MEETING.type,
      all_day: false,
      start: MEETING.start,
      end: MEETING.end,
      description: "",
      location: "B12",
      institution_name: "",
      creator: null,
      co_organizers: [],
      invited_groups: [],
      invited_count: 0,
      answered_count: 0,
      response_required: false,
      deadline: null,
      deadline_passed: false,
      overdue: false,
      answered: false,
      awaits_answer: false,
      answer: null,
      answered_at: null,
      booked: null,
      attachment_count: 0,
      private: false,
      deleted: false,
      can_answer: false,
      answer_options: [],
      participants: null,
      series: null,
      meeting: null,
    });
  });

  it("leaves out what is not what Aula would send", async () => {
    sendingOffContract();
    const details = await fetchEvent(
      () =>
        Promise.resolve({
          event: {
            all_day: true,
            location: null,
            creator: { role: "teacher" },
            co_organizers: ["Mette Juhl", 3, null],
            invited_count: -4,
            answered_count: 2.7,
            booked: { start: MEETING.start },
            attachment_count: "2",
            answer: "maybe",
          },
        }),
      IDA,
      MEETING,
      4711,
    );
    expect(details).toMatchObject({
      all_day: true,
      location: "B12",
      creator: null,
      co_organizers: ["Mette Juhl"],
      invited_count: 0,
      answered_count: 2,
      booked: null,
      attachment_count: 0,
      answer: "unknown",
    });
    const named = await fetchEvent(
      () =>
        Promise.resolve({
          event: {
            creator: { name: "Karen Lund" },
            booked: { start: MEETING.start, end: MEETING.end, location: 4 },
          },
        }),
      IDA,
      MEETING,
      4711,
    );
    expect(named.creator).toEqual({ name: "Karen Lund", role: "" });
    expect(named.booked).toEqual({ start: MEETING.start, end: MEETING.end, location: null });
  });

  it("is refused with the websocket's error", async () => {
    const error = wsError("not_found", "Event not found");
    await expect(fetchEvent(() => Promise.reject(error), IDA, MEETING, 4711)).rejects.toBe(error);
  });
});

describe("fetchEventById", () => {
  it("asks aula_connect/event by the event's id alone, and gives the event and those invited", async () => {
    const callWS = vi.fn(() => Promise.resolve({ event: wireEvent(present(EVENT_DETAILS[4711])) }));
    const found = await fetchEventById(callWS, "entry-a", 4711);
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/event/get",
      entry_id: "entry-a",
      event_id: 4711,
    });
    expect(found.event).toEqual({ ...MEETING });
    expect(found.details.title).toBe(MEETING.title);
    expect(found.invited).toEqual([
      { child_id: 1001, booked: EVENT_DETAILS[4711]?.booked, needs_booking: false },
    ]);
  });

  it("leaves empty what the answer lacks, and every invited child without an id", async () => {
    sendingOffContract();
    const found = await fetchEventById(
      () => Promise.resolve({ event: { children: [{ booked: null }, { child_id: 1002 }] } }),
      "entry-a",
      5,
    );
    expect(found.event).toEqual({
      id: 5,
      start: "",
      end: "",
      all_day: false,
      title: "",
      type: "unknown",
      location: null,
      occurrence: null,
    });
    expect(found.invited).toEqual([{ child_id: 1002, booked: null, needs_booking: false }]);
    await expect(fetchEventById(() => Promise.resolve(null), "entry-a", 5)).resolves.toMatchObject({
      invited: [],
    });
  });
});

describe("an event's errors", () => {
  it.each([
    [{ code: "unknown_command", message: "Unknown command." }, t("eventUnavailable")],
    [{ code: "not_found", message: "Event not found" }, t("eventNotFound")],
    [{ code: "home_assistant_error", message: "Timeout" }, t("eventUnavailable")],
    ["Connection lost", t("eventUnavailable")],
  ])("gives %j as %j", (error, text) => {
    expect(eventErrorText(error, t)).toBe(text);
  });
});
