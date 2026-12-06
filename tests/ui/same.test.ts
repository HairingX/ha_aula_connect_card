import { describe, expect, it } from "vitest";

import type { ChangeMessage } from "../../src/core/api.ts";
import { sameKey } from "../../src/ui/same.ts";

function message(command: string, fields: Record<string, unknown>): ChangeMessage {
  return { type: `aula_connect/${command}`, ...fields };
}

function same(a: ChangeMessage, b: ChangeMessage, dayA?: string, dayB?: string): boolean {
  return sameKey(a, dayA) === sameKey(b, dayB);
}

const A = { entry_id: "entry-a" };
const B = { entry_id: "entry-b" };

describe("what a change does in Aula, by its command", () => {
  it("sick/report and sick/undo: the command, the child and the day, through any login", () => {
    const report = message("sick/report", { ...A, child_id: 1002 });
    expect(
      same(report, message("sick/report", { ...B, child_id: 1002 }), "2026-10-29", "2026-10-29"),
    ).toBe(true);
    expect(same(report, report, "2026-10-29", "2026-10-30")).toBe(false);
    expect(
      same(report, message("sick/report", { ...A, child_id: 1001 }), "2026-10-29", "2026-10-29"),
    ).toBe(false);
    expect(
      same(report, message("sick/undo", { ...A, child_id: 1002 }), "2026-10-29", "2026-10-29"),
    ).toBe(false);
  });

  it("message/reply and thread/reply: the thread and the text trimmed, through the same login, by either command and any page", () => {
    const reply = message("thread/reply", { ...A, thread_id: 601, text: "Tak." });
    expect(
      same(
        reply,
        message("message/reply", { ...A, child_id: 1002, thread_id: 601, text: " Tak. " }),
      ),
    ).toBe(true);
    expect(
      same(reply, message("thread/reply", { ...A, thread_id: 601, text: "Tak.", page: 2 })),
    ).toBe(true);
    expect(same(reply, message("thread/reply", { ...B, thread_id: 601, text: "Tak." }))).toBe(
      false,
    );
    expect(same(reply, message("thread/reply", { ...A, thread_id: 601, text: "Tak!" }))).toBe(
      false,
    );
  });

  it("thread/read and thread/unread: the command and the thread, through the same login, on any page", () => {
    const read = message("thread/read", { ...A, thread_id: 601 });
    expect(same(read, message("thread/read", { ...A, thread_id: 601, page: 3 }))).toBe(true);
    expect(same(read, message("thread/unread", { ...A, thread_id: 601 }))).toBe(false);
    expect(same(read, message("thread/read", { ...B, thread_id: 601 }))).toBe(false);
  });

  it("vacation/add: the children in any order, the days and the comment trimmed, through any login", () => {
    const add = message("vacation/add", {
      ...A,
      child_ids: [1001, 1002],
      start: "2026-11-02",
      end: "2026-11-04",
      comment: "Sommerhus",
    });
    expect(
      same(
        add,
        message("vacation/add", {
          ...B,
          child_ids: [1002, 1001],
          start: "2026-11-02",
          end: "2026-11-04",
          comment: " Sommerhus ",
        }),
      ),
    ).toBe(true);
    expect(
      same(
        add,
        message("vacation/add", {
          ...A,
          child_ids: [1001],
          start: "2026-11-02",
          end: "2026-11-04",
          comment: "Sommerhus",
        }),
      ),
    ).toBe(false);
    expect(
      same(
        add,
        message("vacation/add", {
          ...A,
          child_ids: [1001, 1002],
          start: "2026-11-02",
          end: "2026-11-05",
          comment: "Sommerhus",
        }),
      ),
    ).toBe(false);
    expect(
      same(
        message("vacation/add", { ...A, start: "2026-11-02" }),
        message("vacation/add", { ...A, start: "2026-11-02" }),
      ),
    ).toBe(true);
  });

  it("vacation/delete: the vacation, through any login", () => {
    const remove = message("vacation/delete", { ...A, vacation_id: 77 });
    expect(same(remove, message("vacation/delete", { ...B, vacation_id: 77 }))).toBe(true);
    expect(same(remove, message("vacation/delete", { ...A, vacation_id: 78 }))).toBe(false);
  });

  it("vacation_request/answer: the request, the child, the days and the comment, through any login", () => {
    const days = [{ date: "2026-12-22", is_coming: false }];
    const answer = message("vacation_request/answer", {
      ...A,
      child_id: 1002,
      request_id: 9,
      days,
      comment: "Ja",
    });
    expect(
      same(
        answer,
        message("vacation_request/answer", {
          ...B,
          child_id: 1002,
          request_id: 9,
          days,
          comment: "Ja ",
        }),
      ),
    ).toBe(true);
    expect(
      same(
        answer,
        message("vacation_request/answer", {
          ...A,
          child_id: 1001,
          request_id: 9,
          days,
          comment: "Ja",
        }),
      ),
    ).toBe(false);
    expect(
      same(
        answer,
        message("vacation_request/answer", {
          ...A,
          child_id: 1002,
          request_id: 9,
          days: [],
          comment: "Ja",
        }),
      ),
    ).toBe(false);
  });

  it("event/answer: the event, the time, the answer and how many come, through the same login", () => {
    const fields = { event_id: 5, occurrence: null, answer: "accepted", adults: 1, children: 2 };
    const answer = message("event/answer", { ...A, ...fields });
    expect(same(answer, message("event/answer", { ...A, ...fields }))).toBe(true);
    expect(same(answer, message("event/answer", { ...B, ...fields }))).toBe(false);
    expect(same(answer, message("event/answer", { ...A, ...fields, adults: 2 }))).toBe(false);
    expect(
      same(answer, message("event/answer", { ...A, ...fields, occurrence: "2026-11-02" })),
    ).toBe(false);
    expect(same(answer, message("event/answer", { ...A, ...fields, answer: "declined" }))).toBe(
      false,
    );
  });

  it("meeting/book and meeting/move: the command, the event, the child, the slot and the time, through any login", () => {
    const fields = { event_id: 5, child_id: 1002, slot_id: 3, index: 1 };
    const book = message("meeting/book", { ...A, ...fields });
    expect(same(book, message("meeting/book", { ...B, ...fields }))).toBe(true);
    expect(same(book, message("meeting/book", { ...A, ...fields, index: 2 }))).toBe(false);
    expect(same(book, message("meeting/move", { ...A, ...fields }))).toBe(false);
  });

  it("meeting/decline: the event and the child, whatever the slot, through any login", () => {
    const decline = message("meeting/decline", {
      ...A,
      event_id: 5,
      child_id: 1002,
      slot_id: 3,
      index: 1,
    });
    expect(
      same(
        decline,
        message("meeting/decline", { ...B, event_id: 5, child_id: 1002, slot_id: 4, index: 0 }),
      ),
    ).toBe(true);
    expect(
      same(
        decline,
        message("meeting/decline", { ...A, event_id: 5, child_id: 1001, slot_id: 3, index: 1 }),
      ),
    ).toBe(false);
  });

  it("notifications/clear: the kind, or none for every part, through the same login", () => {
    const clear = message("notifications/clear", { ...A, kind: "pictures" });
    expect(same(clear, message("notifications/clear", { ...A, kind: "pictures" }))).toBe(true);
    expect(same(clear, message("notifications/clear", { ...A }))).toBe(false);
    expect(same(clear, message("notifications/clear", { ...B, kind: "pictures" }))).toBe(false);
  });

  it("post/seen and album/seen: the command and the post or the album, through the same login", () => {
    const post = message("post/seen", { ...A, post_id: 8 });
    expect(same(post, message("post/seen", { ...A, post_id: 8 }))).toBe(true);
    expect(same(post, message("post/seen", { ...B, post_id: 8 }))).toBe(false);
    expect(same(post, message("album/seen", { ...A, album_id: 8 }))).toBe(false);
  });

  it("plan/save: the child, the day and every field of the plan, through any login", () => {
    const save = message("plan/save", {
      ...A,
      child_id: 1002,
      date: "2026-11-02",
      exit_type: "send_home",
      entry: "08:00",
      exit: "15:00",
      comment: " Tidlig fri ",
      repeat: "never",
      repeat_to: null,
      spare_time: { start: "14:00", end: null, comment: "" },
    });
    expect(
      same(
        save,
        message("plan/save", {
          ...B,
          exit: "15:00:00",
          entry: "08:00:00",
          exit_type: "send_home",
          date: "2026-11-02",
          child_id: 1002,
          comment: "Tidlig fri",
          spare_time: { start: "14:00:00", comment: " " },
        }),
      ),
    ).toBe(true);
    const other = (fields: Record<string, unknown>): boolean =>
      same(
        save,
        message("plan/save", {
          ...A,
          child_id: 1002,
          date: "2026-11-02",
          exit_type: "send_home",
          entry: "08:00",
          exit: "15:00",
          comment: "Tidlig fri",
          spare_time: { start: "14:00" },
          ...fields,
        }),
      );
    expect(other({})).toBe(true);
    expect(other({ child_id: 1001 })).toBe(false);
    expect(other({ entry: "08:30" })).toBe(false);
    expect(other({ comment: "" })).toBe(false);
    expect(other({ spare_time: { start: "14:00", comment: "Fodbold" } })).toBe(false);
    expect(other({ repeat: "weekly" })).toBe(false);
    expect(other({ exit_type: "picked_up_by" })).toBe(false);
  });

  it("plan/delete_repeat: the child, the series and the day, through any login", () => {
    const remove = message("plan/delete_repeat", {
      ...A,
      child_id: 1002,
      plan_id: 7,
      date: "2026-11-02",
    });
    expect(
      same(
        remove,
        message("plan/delete_repeat", { ...B, child_id: 1002, plan_id: 7, date: "2026-11-02" }),
      ),
    ).toBe(true);
    expect(
      same(
        remove,
        message("plan/delete_repeat", { ...A, child_id: 1002, plan_id: 7, date: "2026-11-09" }),
      ),
    ).toBe(false);
  });

  it("pickup/add: the children in any order and the name, its spacing aside, through any login", () => {
    const add = message("pickup/add", { ...A, child_ids: [1001, 1002], name: "Moster  Anne" });
    expect(
      same(add, message("pickup/add", { ...B, child_ids: [1002, 1001], name: " Moster Anne " })),
    ).toBe(true);
    expect(same(add, message("pickup/add", { ...A, child_ids: [1001], name: "Moster Anne" }))).toBe(
      false,
    );
    expect(
      same(add, message("pickup/add", { ...A, child_ids: [1001, 1002], name: "Moster Anna" })),
    ).toBe(false);
  });

  it("pickup/add: a name not told is the same as none", () => {
    expect(same(message("pickup/add", { ...A }), message("pickup/add", { ...B, name: "" }))).toBe(
      true,
    );
  });

  it("pickup/delete: the name, through any login", () => {
    const remove = message("pickup/delete", { ...A, pickup_id: 41 });
    expect(same(remove, message("pickup/delete", { ...B, pickup_id: 41 }))).toBe(true);
    expect(same(remove, message("pickup/delete", { ...A, pickup_id: 42 }))).toBe(false);
  });

  it("vacation/add: a comment Aula Connect did not tell is never the same as one told", () => {
    const told = { ...A, child_ids: [1002], start: "2026-11-02", end: "2026-11-04" };
    const untold = message("vacation/add", { ...told, comment: null });
    expect(same(untold, message("vacation/add", { ...told, comment: "" }))).toBe(false);
    expect(same(untold, message("vacation/add", told))).toBe(false);
  });

  it("any other: the command and its own arguments, through the same login, without a page or what is given empty", () => {
    const opened = message("album/opened", { ...A, album_id: 12, page: 1, note: "" });
    expect(same(opened, message("album/opened", { ...A, album_id: 12 }))).toBe(true);
    expect(same(opened, message("album/opened", { ...B, album_id: 12 }))).toBe(false);
    expect(same(opened, message("media/shown", { ...A, album_id: 12 }))).toBe(false);
    expect(
      same(
        message("media/shown", { ...A, at: "09:00:00" }),
        message("media/shown", { ...A, at: "09:00" }),
      ),
    ).toBe(true);
  });
});
