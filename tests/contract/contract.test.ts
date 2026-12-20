import { readFileSync, readdirSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { contractHash, validRef, type Source } from "../../scripts/contract.ts";
import { API, REQUIRED_REVISION, askRequest, sendThrough } from "../../src/core/api.ts";
import type { Child } from "../../src/core/types.ts";
import {
  CONTRACT,
  PENDING,
  RETIRING,
  SENT,
  UNSENT,
  checkAnswer,
  checkError,
  isFinal,
  isPending,
  refusalOf,
  transcript,
} from "../contract.ts";
import {
  fakeHass,
  lostCommand,
  wirePlans,
  wirePackChange,
  wireWeek,
  rejectedWith,
  replaying,
  REFUSALS,
  VIOLATIONS,
  wsError,
} from "../fake-hass.ts";
import {
  EVENT_DETAILS,
  CHILDREN,
  holidayFortnight,
  packChange,
  packItem,
  weekData,
} from "../fixtures/week.ts";
import {
  ALBUM,
  ALBUMS,
  CONTACT_GROUPS,
  CONTACTS,
  EVERY_UNREAD,
  goneHomeOf,
  MESSAGE_THREADS,
  notificationItems,
  OPENING_HOURS,
  POSTS,
  REQUESTS,
  THREAD_MESSAGES,
  THREADS,
  todayOf,
  UNREAD,
  VACATIONS,
} from "../fixtures/family.ts";
import { UNREAD_KINDS } from "../../src/core/types.ts";
import { GO_HOME_WITH, plansOf } from "../fixtures/plans.ts";
import { daysWith, todayFacts, wireOpening } from "../fixtures/days.ts";
import { wireEvent, wireRequests, wireThreadPage, type Wire } from "../fixtures/wire.ts";
import { coverageProblems } from "../global-setup.ts";

interface Examples {
  readonly examples: { readonly valid: unknown[]; readonly invalid: unknown[] };
}

const commands = CONTRACT.commands as unknown as Readonly<Record<string, Examples>>;

afterEach(() => {
  vi.useRealTimers();
});

describe("the copy of the contract", () => {
  it("is the one its source names, unchanged", () => {
    const source = JSON.parse(readFileSync("contract/source.json", "utf8")) as Source;
    expect(validRef(source.ref)).toBe(true);
    expect(contractHash("contract")).toBe(source.sha256);
  });

  it("is of the API and revision the card speaks", () => {
    expect(CONTRACT.api).toBe(API);
    expect(CONTRACT.revision).toBeGreaterThanOrEqual(REQUIRED_REVISION);
  });

  it("tells a tag or a commit from anything else", () => {
    expect(validRef("v1.2.3")).toBe(true);
    expect(validRef("v1.2.3rc1")).toBe(true);
    expect(validRef("0".repeat(40))).toBe(true);
    expect(validRef("main")).toBe(false);
    expect(validRef("v1.2")).toBe(false);
  });
});

describe("what is not moved yet", () => {
  it("names only commands of the contract, and none it retires", () => {
    for (const type of Object.keys(PENDING)) expect(CONTRACT.commands).toHaveProperty([type]);
    for (const type of RETIRING) expect(CONTRACT.commands).not.toHaveProperty([type]);
    for (const type of UNSENT) expect(isFinal(type)).toBe(true);
  });

  it("is nothing: every command the card sends is held to the contract", () => {
    expect(PENDING).toEqual({});
    expect([...RETIRING]).toEqual([]);
    for (const type of [
      "aula_connect/pack/change/create",
      "aula_connect/pack/standard/update",
      "aula_connect/pack/thing/update",
      "aula_connect/pack/preview",
    ]) {
      expect(isPending(type)).toBe(false);
      expect(isFinal(type)).toBe(true);
    }
    expect(() => {
      checkAnswer("aula_connect/pack/change/create", "result", { anything: true });
    }).toThrow(/outside the contract/);
  });
});

describe("the checks", () => {
  it("take each command's valid examples and refuse its invalid ones", () => {
    for (const [type, command] of Object.entries(commands)) {
      for (const example of command.examples.valid)
        expect(refusalOf({ type, ...(example as object) }), type).toBeUndefined();
      for (const example of command.examples.invalid)
        expect(refusalOf({ type, ...(example as object) })?.code, type).toBe("invalid_format");
    }
  });

  it("refuse a command the contract does not have as core does", () => {
    expect(refusalOf({ type: "aula_connect/children" })).toEqual({
      code: "unknown_command",
      message: "Unknown command.",
    });
  });

  it("let a subscription end, and refuse an event outside the contract", () => {
    expect(() => {
      checkAnswer("aula_connect/week/subscribe", "event", { ended: true });
    }).not.toThrow();
    expect(() => {
      checkAnswer("aula_connect/info", "result", { api: 1 });
    }).toThrow(/outside the contract/);
  });

  it("take core's errors and those a command lists, and refuse any other", () => {
    const type = "aula_connect/sick/report";
    expect(() => {
      checkError(type, { code: "unknown_error", message: "Boom" });
    }).not.toThrow();
    expect(() => {
      checkError(type, { code: 3, message: "Connection lost" });
    }).not.toThrow();
    expect(() => {
      checkError(type, wsError("not_sent", "Not sent", "not_sent"));
    }).not.toThrow();
    expect(() => {
      checkError(type, wsError("not_supported", "No", "thread_sensitive"));
    }).toThrow(/never refused/);
    expect(() => {
      checkError(type, { code: "not_sent", message: "Not sent" });
    }).toThrow(/outside the contract/);
    expect(() => {
      checkError(type, { code: "unknown_error" });
    }).toThrow(/outside the contract/);
    expect(() => {
      checkError(type, new Error("A test's own"));
    }).not.toThrow();
  });
});

describe("the fake", () => {
  it("refuses as core does a command the contract refuses, and records it", async () => {
    const hass = fakeHass();
    await expect(hass.callWS({ type: "aula_connect/info", extra: 1 })).rejects.toMatchObject({
      code: "invalid_format",
    });
    await expect(hass.callWS({ type: "aula_connect/children" })).rejects.toMatchObject({
      code: "unknown_command",
    });
    expect(REFUSALS.map((each) => each.code)).toEqual(["invalid_format", "unknown_command"]);
    expect(SENT.has("aula_connect/children")).toBe(false);
    REFUSALS.length = 0;
  });

  it("records an answer outside the contract", async () => {
    const hass = fakeHass({ commands: { "aula_connect/vacation/list": () => ({ nope: 1 }) } });
    await expect(
      hass.callWS({ type: "aula_connect/vacation/list", entry_id: "entry-a", child_id: 1 }),
    ).rejects.toThrow(/outside the contract/);
    expect(VIOLATIONS).toHaveLength(1);
    VIOLATIONS.length = 0;
  });

  it("answers request/get as the integration's transcript recorded it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-28T10:00:00Z"));
    const hass = fakeHass({
      commands: {
        "aula_connect/request/get": replaying("aula_connect/request/get", "request_key replayed"),
      },
    });
    const answer = await askRequest(sendThrough(hass), { key: "gem-1", at: Date.now() - 1000 });
    expect(answer).toMatchObject({ status: "done", result: { changes: [{ thing: "Indesko" }] } });
    await expect(
      askRequest(sendThrough(hass), { key: "other", at: Date.now() - 1000 }),
    ).rejects.toThrow(/not in/);
  });

  it("answers request/get with what became of each tap, as Aula Connect keeps it", async () => {
    const hass = fakeHass({
      commands: {
        "aula_connect/vacation/delete": (message) =>
          message.vacation_id === 1
            ? {}
            : rejectedWith(wsError("not_found", "No vacation", "vacation_not_found")),
        "aula_connect/sick/undo": () => rejectedWith(lostCommand()),
      },
    });
    const ask = (key: string) => askRequest(sendThrough(hass), { key, at: Date.now() });
    const remove = (vacation: number, key: string) =>
      hass.callWS({
        type: "aula_connect/vacation/delete",
        entry_id: "entry-a",
        vacation_id: vacation,
        request_key: key,
      });
    await remove(1, "done");
    await expect(ask("done")).resolves.toEqual({ status: "done", result: { after_error: false } });
    await expect(remove(2, "failed")).rejects.toMatchObject({ code: "not_found" });
    await expect(ask("failed")).resolves.toEqual({
      status: "failed",
      error: {
        code: "not_found",
        message: "No vacation",
        translation_key: "vacation_not_found",
        translation_domain: "aula_connect",
        translation_placeholders: null,
      },
    });
    await expect(
      hass.callWS({ type: "aula_connect/vacation/delete", entry_id: "entry-a", request_key: "bad" }),
    ).rejects.toMatchObject({ code: "invalid_format" });
    REFUSALS.length = 0;
    await expect(ask("bad")).resolves.toEqual({ status: "unknown" });
    await expect(
      hass.callWS({
        type: "aula_connect/sick/undo",
        entry_id: "entry-a",
        child_id: 1001,
        request_key: "lost",
      }),
    ).rejects.toBeDefined();
    hass.outcomes.set("lost", { status: "done", result: { after_error: false, route: "aula" } });
    await expect(ask("lost")).resolves.toEqual({
      status: "done",
      result: { after_error: false, route: "aula" },
    });
    hass.outcomes.set("ready", { status: "preparing" });
    await expect(ask("ready")).resolves.toEqual({ status: "preparing" });
  });

  it("replays a recorded refusal", async () => {
    const hass = fakeHass({
      commands: { "aula_connect/request/get": replaying("aula_connect/request/get", "nothing") },
    });
    await expect(
      hass.callWS({ type: "aula_connect/request/get", request_key: "k", age: 0 }),
    ).rejects.toThrow(/not in "nothing"/);
  });
});

describe("the fixtures", () => {
  const week = { start: "2026-10-26", end: "2026-11-09" };
  // What the cards read, as plain fields for the encoders.
  const plain = (data: object): Record<string, unknown> => ({ ...data });
  const BAG = packItem("Idrætstaske", {
    icon: "mdi:bag-personal",
    subject: "IDR",
    contents: [{ name: "Håndklæde", icon: null }],
    changed: true,
    packed: true,
  });
  const CHANGES = [
    packChange("c1"),
    packChange("c2", {
      children: [1001, 1002],
      to: null,
      until: "2026-11-30",
      kind: "add",
      where: { kind: "day", name: null },
      thing: "Kastanjer",
      replaces: null,
      icon: "mdi:leaf",
      author: null,
    }),
  ];
  const packed = {
    ...plain(weekData(week.start)),
    pack: { "2026-10-29": [BAG, packItem("Madpakke")], "2026-10-30": [] },
    changes: CHANGES,
    things: [{ name: "Idrætstaske", icon: "mdi:bag-personal" }],
    used: [{ name: "Kastanjer", icon: "mdi:leaf" }],
  };

  it("are what Aula Connect can send, as each command they answer sends it", () => {
    const answers: [string, "result" | "event", unknown][] = [
      ["aula_connect/week/subscribe", "event", wireWeek(plain(weekData(week.start)), week)],
      [
        "aula_connect/week/subscribe",
        "event",
        wireWeek(plain(holidayFortnight("2026-10-05")), { start: "2026-10-05", end: "2026-10-19" }),
      ],
      ["aula_connect/week/subscribe", "event", wireWeek(packed, week)],
      [
        "aula_connect/pack/preview",
        "result",
        { children: [{ child_id: 1001, pack: [BAG], idle: [0] }] },
      ],
      [
        "aula_connect/pack/change/create",
        "result",
        { changes: CHANGES.map((change) => wirePackChange(plain(change))) },
      ],
      ["aula_connect/pack/standard/update", "result", {}],
      [
        "aula_connect/pack/thing/update",
        "result",
        { thing: { name: "Kastanjer", icon: "mdi:leaf" } },
      ],
      ...CHILDREN.flatMap((child): [string, "event", unknown][] => [
        ...[todayOf(child), goneHomeOf(child)].map((told): [string, "event", unknown] => [
          "aula_connect/day/subscribe",
          "event",
          daysWith(weekData(week.start), week, {
            date: week.start,
            facts: todayFacts(told, week.start),
            opening: OPENING_HOURS,
          }),
        ]),
        [
          "aula_connect/plan/subscribe",
          "event",
          wirePlans(plansOf({ child_id: child.child_id, ...week }), week),
        ],
      ]),
      [
        "aula_connect/vacation/list",
        "result",
        {
          vacations: VACATIONS.vacations.map((vacation) => ({
            source: "registered",
            vacation_id: vacation.id,
            vacation_request_id: null,
            start: vacation.start,
            end: vacation.end,
            title: null,
            comment: vacation.comment,
            editable: vacation.editable,
          })),
        },
      ],
      ["aula_connect/vacation_request/list", "result", wireRequests(REQUESTS)],
      ["aula_connect/opening_hours/get", "result", wireOpening(OPENING_HOURS)],
      ["aula_connect/go_home_with/list", "result", GO_HOME_WITH],
      ...Object.values(EVENT_DETAILS).map((event): [string, "result", unknown] => [
        "aula_connect/event/get",
        "result",
        { event: wireEvent(event) },
      ]),
      ["aula_connect/thread/subscribe", "event", MESSAGE_THREADS],
      ["aula_connect/thread/list", "result", MESSAGE_THREADS],
      ["aula_connect/child/thread/list", "result", THREADS],
      ["aula_connect/thread/get", "result", wireThreadPage(THREAD_MESSAGES)],
      ["aula_connect/post/subscribe", "event", POSTS],
      ["aula_connect/album/subscribe", "event", ALBUMS],
      ["aula_connect/album/get", "result", ALBUM],
      ["aula_connect/contact_group/subscribe", "event", CONTACT_GROUPS],
      ["aula_connect/contact_group/get", "result", CONTACTS],
      ["aula_connect/unread/subscribe", "event", UNREAD],
      ["aula_connect/unread/subscribe", "event", EVERY_UNREAD],
      ...UNREAD_KINDS.map((kind): [string, "result", unknown] => [
        "aula_connect/notification/list",
        "result",
        notificationItems({ kind }),
      ]),
    ];
    for (const [type, part, payload] of answers) {
      expect(isFinal(type)).toBe(true);
      expect(() => {
        checkAnswer(type, part, payload);
      }).not.toThrow();
    }
  });

  it("refuse every field a child's day facts replaced", () => {
    expect(refusalOf({ type: "aula_connect/today/subscribe", entry_id: "e", child_id: 1 })).toEqual({
      code: "unknown_command",
      message: "Unknown command.",
    });
    const plans = wirePlans(plansOf({ child_id: 1001, start: week.start, end: week.end }), week);
    const kept = {
      ...plans,
      days: (plans.days as Wire[]).map((day) => ({
        ...day,
        presence: { check_in: "07:10", check_out: null },
      })),
    };
    const hours = wireOpening(OPENING_HOURS) as Wire;
    const closedFlag = {
      ...hours,
      days: (hours.days as Wire[]).map((day) => ({ ...day, closed: false })),
    };
    const unsourced = { vacations: [{ id: 1, start: week.start, end: week.end, comment: "" }] };
    const oldSick = { route: "aula", child_found: true, same_institution: true, sick_today: false };
    const refused: [string, "result" | "event", unknown][] = [
      ["aula_connect/plan/subscribe", "event", kept],
      ["aula_connect/opening_hours/get", "result", closedFlag],
      ["aula_connect/vacation/list", "result", unsourced],
      ["aula_connect/sick/check", "result", oldSick],
    ];
    for (const [type, part, payload] of refused) {
      expect(() => {
        checkAnswer(type, part, payload);
      }, type).toThrow(/outside the contract/);
    }
  });

  it("are not mended where they hold what Aula Connect never sends", () => {
    const [ida] = CHILDREN as [Child];
    const days = daysWith(weekData(week.start), week, {
      date: week.start,
      facts: todayFacts(todayOf(ida), week.start),
    });
    const odd = {
      ...days,
      days: (days.days as Wire[]).map((day) => ({ ...day, presence_status: 3 })),
    };
    expect(() => {
      checkAnswer("aula_connect/day/subscribe", "event", odd);
    }).toThrow(/outside the contract/);
    const lessons = (weekData(week.start).lessons ?? []).map((lesson) => ({
      ...lesson,
      held: "no",
    }));
    expect(() => {
      checkAnswer(
        "aula_connect/week/subscribe",
        "event",
        wireWeek({ ...plain(weekData(week.start)), lessons }, week),
      );
    }).toThrow(/outside the contract/);
  });
});

describe("the transcripts", () => {
  it("are of commands of the contract, their requests and answers within it", () => {
    const files = readdirSync("contract/transcripts");
    expect(files).not.toEqual([]);
    for (const file of files) {
      const type = `aula_connect/${file.replace(/\.json$/, "").replaceAll(".", "/")}`;
      expect(CONTRACT.commands).toHaveProperty([type]);
      for (const exchanges of Object.values(transcript(type)))
        for (const { request, answers } of exchanges) {
          if (isFinal(type)) expect(refusalOf({ type, ...request })).toBeUndefined();
          for (const answer of answers)
            if (answer.success === true) checkAnswer(type, "result", answer.result);
        }
    }
  });
});

describe("the check of a whole run", () => {
  const everything = new Set(
    Object.keys(CONTRACT.commands)
      .map((type) => (type in PENDING ? PENDING[type] : type))
      .filter((type): type is string => typeof type === "string"),
  );

  it("passes where every command is sent", () => {
    expect(coverageProblems(new Set([...everything, ...RETIRING]))).toEqual([]);
  });

  it("names a command never sent, and one the contract does not have", () => {
    const sent = new Set([...everything, ...RETIRING, "aula_connect/children"]);
    sent.delete("aula_connect/info");
    expect(coverageProblems(sent)).toEqual([
      "aula_connect/children is not in the contract",
      "aula_connect/info is never sent",
    ]);
    expect(
      coverageProblems(sent, REQUIRED_REVISION, new Set(["aula_connect/old/command"])),
    ).toContain("aula_connect/old/command is never sent");
  });

  it("names a command sent that needs a later revision than the card requires", () => {
    const sent = new Set([...everything, ...RETIRING]);
    expect(coverageProblems(sent, REQUIRED_REVISION)).toEqual([]);
    const later = coverageProblems(sent, 0);
    expect(later).toContain("aula_connect/info needs revision 1");
    expect(later).toHaveLength(
      [...sent].filter((type) => type in CONTRACT.commands && !isPending(type)).length,
    );
  });
});
