import { describe, expect, it, vi } from "vitest";

import {
  actionErrorText,
  addVacation,
  answerVacationRequest,
  checkSick,
  deleteVacation,
  fetchChildren,
  fetchThreads,
  fetchVacationRequests,
  fetchVacations,
  replyMessage,
  reportSick,
  undoSick,
} from "../../src/core/api.ts";
import { addDays } from "../../src/core/dates.ts";
import { translator } from "../../src/core/i18n.ts";
import type { CallWS } from "../../src/core/types.ts";
import { READ_THREADS, REQUESTS, THREADS, VACATIONS } from "../fixtures/family.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { FakeConnection, present, sendingOffContract, wireChild, wsError } from "../fake-hass.ts";

const t = translator("en");
const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);

function answering(reply: unknown): ReturnType<typeof vi.fn<CallWS>> {
  return vi.fn<CallWS>(() => Promise.resolve(reply as never));
}

describe("the children's listing", () => {
  function listed(children: unknown[]): ReturnType<typeof fetchChildren> {
    const connection = new FakeConnection();
    connection.children = () => ({ children });
    return fetchChildren(connection);
  }

  it("takes a child without a picture or an institution as having none", async () => {
    await expect(
      listed([{ ...wireChild(IDA), picture_entity: null, institution_name: null }]),
    ).resolves.toEqual([{ ...IDA, picture_entity: null, institution_name: "" }]);
  });

  it("allows the changes whose rights the entry lists, and none without a list", async () => {
    const [ida] = await listed([
      { ...wireChild(IDA), rights: ["messages_reply", "sick_reports", "news_read"] },
    ]);
    expect([ida?.reads, ida?.allowed]).toEqual([
      ["day", "news"],
      ["sick_reports", "messages"],
    ]);
    sendingOffContract();
    const [odd, none] = await listed([
      { ...wireChild(IDA), rights: ["teleport", 3, "vacations"] },
      { ...wireChild(OSKAR), rights: "messages_reply", own: undefined },
    ]);
    expect([odd?.allowed, none?.allowed, none?.reads, none?.own]).toEqual([
      ["vacations"],
      [],
      ["day"],
      false,
    ]);
  });
});

describe("the commands that act", () => {
  it("reports a child sick, and takes it back", async () => {
    const callWS = answering({ route: "aula" });
    await reportSick(callWS, IDA);
    await undoSick(callWS, IDA);
    expect(callWS.mock.calls).toEqual([
      [{ type: "aula_connect/sick/report", entry_id: "entry-a", child_id: 1001 }],
      [{ type: "aula_connect/sick/undo", entry_id: "entry-a", child_id: 1001 }],
    ]);
  });

  it("checks whether a child can be reported sick, sending only the check", async () => {
    const callWS = answering({
      route: "tabulex",
      sick_report: {
        reported: false,
        can_report: false,
        cannot_report: "other_institution",
        can_undo: false,
      },
    });
    await expect(checkSick(callWS, IDA)).resolves.toMatchObject({ route: "tabulex" });
    expect(callWS.mock.calls).toEqual([
      [{ type: "aula_connect/sick/check", entry_id: "entry-a", child_id: 1001 }],
    ]);
  });

  it("takes a check it cannot read as one that may report nothing, along a route it does not know", async () => {
    sendingOffContract();
    const nothing = {
      route: "other",
      sick_report: { reported: false, can_report: false, cannot_report: null, can_undo: false },
    };
    await expect(checkSick(answering(null), IDA)).resolves.toEqual(nothing);
    await expect(checkSick(answering({ route: "fax", sick_report: "no" }), IDA)).resolves.toEqual(
      nothing,
    );
  });

  it("gives the check's error", async () => {
    const callWS = vi.fn<CallWS>(() => Promise.reject(wsError("not_allowed", "Off")));
    await expect(checkSick(callWS, IDA)).rejects.toMatchObject({ code: "not_allowed" });
  });

  it("lists the threads about a child, and the one remembered for it", async () => {
    const callWS = answering(THREADS);
    const threads = await fetchThreads(callWS, IDA);
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/child/thread/list",
      entry_id: "entry-a",
      child_id: 1001,
    });
    expect(threads).toEqual(READ_THREADS);
    await fetchThreads(callWS, IDA, [502, 77]);
    expect(callWS).toHaveBeenLastCalledWith({
      type: "aula_connect/child/thread/list",
      entry_id: "entry-a",
      child_id: 1001,
      thread_ids: [502, 77],
    });
  });

  it("tells a remembered thread to choose again, and none remembered", async () => {
    await expect(
      fetchThreads(answering({ ...THREADS, remembered: { thread_id: 77, stale: true } }), IDA),
    ).resolves.toMatchObject({ remembered: 77, remembered_stale: true });
    await expect(
      fetchThreads(answering({ ...THREADS, remembered: null }), IDA),
    ).resolves.toMatchObject({ remembered: null, remembered_stale: false });
  });

  it("refuses threads outside the API where it reads strictly", async () => {
    await expect(fetchThreads(answering(null), IDA)).rejects.toThrow(/outside its API/);
    await expect(
      fetchThreads(answering({ ...THREADS, threads: [{ id: 3 }] }), IDA),
    ).rejects.toThrow(/outside its API/);
  });

  it("takes threads it cannot read as none, and one without its fields as open", async () => {
    sendingOffContract();
    await expect(fetchThreads(answering(null), IDA)).resolves.toEqual({
      threads: [],
      remembered: null,
      remembered_stale: false,
    });
    await expect(
      fetchThreads(
        answering({
          threads: [
            { id: 7, subject: "Hej", participants: [1, "Bo"] },
            { id: "8", subject: "x" },
            { subject: "x" },
            "x",
          ],
          remembered: { thread_id: "7" },
        }),
        IDA,
      ),
    ).resolves.toEqual({
      threads: [
        { thread_id: 7, subject: "Hej", last_activity: "", employees: ["Bo"], can_reply: true },
      ],
      remembered: null,
      remembered_stale: false,
    });
  });

  it("writes in a thread about a child", async () => {
    const callWS = answering(null);
    await replyMessage(callWS, IDA, 501, "Ida er syg.");
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/thread/reply",
      entry_id: "entry-a",
      child_id: 1001,
      thread_id: 501,
      text: "Ida er syg.",
    });
  });

  it("lists, adds and deletes vacations, each by its last day", async () => {
    const sent = VACATIONS.vacations.map(({ id, ...vacation }) => ({
      source: "registered",
      vacation_id: id,
      vacation_request_id: null,
      title: null,
      ...vacation,
    }));
    const callWS = answering({ vacations: sent });
    await expect(fetchVacations(callWS, OSKAR)).resolves.toEqual(
      sent.map((vacation) => ({ ...vacation, end: addDays(vacation.end, -1) })),
    );
    await addVacation(callWS, "entry-a", [1001, 1002], "2026-12-21", "2026-12-23", "Jul");
    await deleteVacation(callWS, "entry-a", 71);
    expect(callWS.mock.calls.slice(1)).toEqual([
      [
        {
          type: "aula_connect/vacation/create",
          entry_id: "entry-a",
          child_ids: [1001, 1002],
          start: "2026-12-21",
          end: "2026-12-24",
          comment: "Jul",
        },
      ],
      [{ type: "aula_connect/vacation/delete", entry_id: "entry-a", vacation_id: 71 }],
    ]);
  });

  it("leaves out a vacation it cannot read, and fills in what one lacks", async () => {
    sendingOffContract();
    await expect(
      fetchVacations(
        answering({
          vacations: [
            { vacation_id: "a", start: "2026-12-01", end: "2026-12-02" },
            { vacation_id: 1 },
            { vacation_id: 2, start: "2026-12-01", end: "later" },
          ],
        }),
        OSKAR,
      ),
    ).resolves.toEqual([
      {
        source: "",
        vacation_id: null,
        vacation_request_id: null,
        start: "2026-12-01",
        end: "2026-12-01",
        title: null,
        comment: "",
        editable: false,
      },
    ]);
  });

  it("lists vacation requests by their last day, leaving out what is not one", async () => {
    const callWS = answering(REQUESTS);
    const requests = await fetchVacationRequests(callWS, OSKAR);
    expect(callWS).toHaveBeenCalledWith({
      type: "aula_connect/vacation_request/list",
      entry_id: "entry-a",
      child_id: 1002,
    });
    expect(requests.map((request) => [request.id, request.end])).toEqual([
      [91, "2026-12-23"],
      [92, "2027-02-16"],
    ]);
    sendingOffContract();
    const odd = await fetchVacationRequests(
      answering({
        vacation_requests: [
          { id: 3, start: "2026-12-01" },
          {
            id: 4,
            start: "2026-12-01",
            end: "2026-12-02",
            days: [
              { date: 3 },
              { date: "2026-12-01", is_coming: "yes", bounds: { earliest: "06:30" } },
            ],
          },
        ],
      }),
      OSKAR,
    );
    expect(odd).toEqual([
      {
        id: 4,
        title: "",
        start: "2026-12-01",
        end: "2026-12-01",
        deadline: null,
        missing_answer: false,
        deadline_passed: false,
        note: "",
        times_required: false,
        can_answer: false,
        days: [
          {
            date: "2026-12-01",
            is_coming: null,
            entry: null,
            exit: null,
            locked: null,
            bounds: null,
          },
        ],
      },
    ]);
  });

  it("answers a request with times only for the days the child comes, and a comment only when written", async () => {
    const callWS = answering(null);
    const days = [
      { date: "2026-12-21", is_coming: true, entry: "08:00", exit: "15:00" },
      { date: "2026-12-22", is_coming: false, entry: "08:00", exit: "15:00" },
      { date: "2026-12-23", is_coming: true, entry: null, exit: null },
    ].map((day) => ({ ...day, locked: null, bounds: null }));
    await answerVacationRequest(callWS, OSKAR, 91, days, "  Tak  ");
    await answerVacationRequest(callWS, OSKAR, 91, days.slice(1, 2), " ");
    expect(callWS.mock.calls).toEqual([
      [
        {
          type: "aula_connect/vacation_request/answer",
          entry_id: "entry-a",
          child_id: 1002,
          vacation_request_id: 91,
          days: [
            { date: "2026-12-21", is_coming: true, entry: "08:00", exit: "15:00" },
            { date: "2026-12-22", is_coming: false },
            { date: "2026-12-23", is_coming: true },
          ],
          comment: "Tak",
        },
      ],
      [
        {
          type: "aula_connect/vacation_request/answer",
          entry_id: "entry-a",
          child_id: 1002,
          vacation_request_id: 91,
          days: [{ date: "2026-12-22", is_coming: false }],
        },
      ],
    ]);
  });
});

describe("actionErrorText", () => {
  it.each([
    [wsError("not_supported", "No"), "Aula Connect can't do this for this child yet."],
    [
      wsError("not_allowed", "Off"),
      "Aula Connect's options don't allow this. Turn it on there, and try again.",
    ],
    [wsError("not_found", "Gone"), "Aula no longer knows it. Reload, and try again."],
    [wsError("invalid_format", "bad day"), "Aula Connect could not read it."],
    [{ code: "invalid_format" }, "Aula Connect could not read it."],
    [
      wsError("service_validation_error", "No sick route", "no_sick_route"),
      "Aula offers no way to report this child sick. Tell the institution another way.",
    ],
    [
      wsError("service_validation_error", "too long", "text_too_long"),
      "Aula Connect refused it, so nothing was sent.",
    ],
    [{ code: "service_validation_error" }, "Aula Connect refused it, so nothing was sent."],
    [
      wsError("home_assistant_error", "Aula is down"),
      "It could not be done in Aula just now. Try again later.",
    ],
  ])("says what went wrong with %o", (error, said) => {
    expect(actionErrorText(error, t)).toBe(said);
  });
});
