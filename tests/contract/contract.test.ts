import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import { contractHash, validRef, type Source } from "../../scripts/contract.ts";
import { API, REQUIRED_REVISION, askRequest, sendThrough } from "../../src/core/api.ts";
import {
  CONTRACT,
  PENDING,
  RETIRING,
  UNSENT,
  checkAnswer,
  checkError,
  isFinal,
  isPending,
  refusalOf,
  transcript,
} from "../contract.ts";
import { fakeHass, replaying, REFUSALS, VIOLATIONS, wsError } from "../fake-hass.ts";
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

  it("is held to nothing, as what the card sends now", () => {
    expect(isPending("aula_connect/messages/subscribe")).toBe(true);
    expect(isPending("aula_connect/message/reply")).toBe(true);
    expect(isFinal("aula_connect/thread/subscribe")).toBe(false);
    expect(isFinal("aula_connect/week/subscribe")).toBe(true);
    expect(() => {
      checkAnswer("aula_connect/thread/subscribe", "event", { anything: true });
    }).not.toThrow();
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

  it("replays a recorded refusal", async () => {
    const hass = fakeHass({
      commands: { "aula_connect/request/get": replaying("aula_connect/request/get", "nothing") },
    });
    await expect(
      hass.callWS({ type: "aula_connect/request/get", request_key: "k", age: 0 }),
    ).rejects.toThrow(/not in "nothing"/);
  });
});

describe("the transcripts", () => {
  it("are of commands of the contract, their requests and answers within it", () => {
    for (const file of ["request.get", "pack.change.create"]) {
      const type = `aula_connect/${file.replaceAll(".", "/")}`;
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
    sent.delete("aula_connect/message/reply");
    expect(coverageProblems(sent)).toContain("aula_connect/message/reply is never sent");
  });
});
