import { describe, expect, it } from "vitest";

import {
  ChangeFailed,
  addPackChanges,
  addVacation,
  childrenOf,
  deleteVacation,
  errorText,
  fetchThreadPage,
  fetchVacations,
  plansOf,
  reportSick,
  sendThrough,
  threadsPageOf,
  withRequest,
} from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import type { CallWS, Child, PackChangeItem } from "../../src/core/types.ts";
import { transcript } from "../contract.ts";
import { fakeHass, present, replaying } from "../fake-hass.ts";
import { CHILDREN } from "../fixtures/week.ts";

const t = translator("en");
// The transcripts' child, as Aula Connect recorded it.
const ALMA: Child = { ...present(CHILDREN[0]), entry_id: "entry-a", child_id: 11 };

// The events a subscription's transcript recorded, in order.
function events(command: string, name: string): unknown[] {
  return (transcript(command)[name] ?? []).flatMap(({ answers }) =>
    answers.filter((answer) => answer.type === "event").map((answer) => answer.event),
  );
}

function replayed(command: string, name: string) {
  return sendThrough(fakeHass({ commands: { [command]: replaying(command, name) } }));
}

describe("the integration's transcripts, read by the cards", () => {
  it("lists each login's children with its rights, the user's own first", () => {
    const [event] = events("aula_connect/child/subscribe", "own logins first");
    const children = childrenOf(event);
    expect(children.map((child) => [child.entry_id, child.child_id, child.own])).toEqual([
      ["<id:0>", 11, true],
      ["<id:1>", 11, false],
    ]);
    expect([children[1]?.reads, children[1]?.allowed]).toEqual([["day"], ["pack_changes"]]);
  });

  it("reads a week of plans, its locked days and the times used most with the day last used", () => {
    const [event] = events("aula_connect/plan/subscribe", "a week of plans");
    const plans = plansOf(event, { start: "2026-12-28", end: "2027-01-04" });
    expect(plans.days.map((day) => [day.date, day.locked, day.plan?.repeat ?? null])).toEqual([
      ["2026-12-28", null, null],
      ["2026-12-29", null, "weekly"],
      ["2026-12-30", "vacation", "never"],
      ["2026-12-31", "closed", null],
      ["2027-01-01", "vacation", null],
    ]);
    expect(plans.days[1]?.plan?.repeat_to).toBe("2027-03-31");
    expect(plans.often.entry).toEqual([{ value: "08:00", count: 1, last_used: "2026-12-29" }]);
  });

  it("reads the threads a page at a time, 0 the newest", async () => {
    const callWS = replayed("aula_connect/thread/list", "thread pages");
    const first = await fetchThreadPage(callWS, "entry-a", 0);
    expect([first.threads.map((thread) => thread.id), first.more]).toEqual([[2], true]);
    const last = await fetchThreadPage(callWS, "entry-a", 2);
    expect([last.threads.map((thread) => thread.id), last.more]).toEqual([[7], false]);
    const [event] = events("aula_connect/thread/subscribe", "thread pages");
    expect(threadsPageOf(event).threads.map((thread) => thread.id)).toEqual([2]);
  });

  it("lists, adds and deletes a vacation, and words a child not found by its key", async () => {
    const listed = await fetchVacations(
      replayed("aula_connect/vacation/list", "vacations listed and added"),
      ALMA,
    );
    expect(listed).toMatchObject([{ id: 7, start: "2027-07-05", end: "2027-07-23" }]);
    const create = replayed("aula_connect/vacation/create", "vacations listed and added");
    await expect(
      addVacation(withRequest(create, "vacation-2"), "entry-a", [11], "2027-07-05", "2027-07-23", "Fri"),
    ).resolves.toEqual({ afterError: false });
    const refused = await addVacation(
      withRequest(create, "vacation-3"),
      "entry-a",
      [99],
      "2027-07-05",
      "2027-07-23",
      "",
    ).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ChangeFailed);
    expect(errorText(refused, t)).toBe(t("errorChildNotFound"));
    await expect(
      deleteVacation(
        withRequest(
          replayed("aula_connect/vacation/delete", "vacations listed and added"),
          "vacation-4",
        ),
        "entry-a",
        7,
      ),
    ).resolves.toEqual({ afterError: false });
  });

  it("says a sick report refused unsent as not sent, by its key", async () => {
    const callWS = withRequest(
      replayed("aula_connect/sick/report", "failed change replayed"),
      "key-1",
    );
    const refused = await reportSick(callWS, ALMA).catch((error: unknown) => error);
    expect(refused).toMatchObject({ code: "not_sent", key: "not_sent", answered: true });
    expect(errorText(refused, t)).toBe(t("changeNotSent"));
  });

  it("words a key sent again with another child as a conflict, and the first child's again as done", async () => {
    const callWS = withRequest(replayed("aula_connect/sick/report", "request_conflict"), "key-1");
    await expect(reportSick(callWS, ALMA)).resolves.toEqual({ afterError: false });
    const refused = await reportSick(callWS, { ...ALMA, child_id: 12 }).catch(
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(ChangeFailed);
    expect(refused).toMatchObject({ code: "request_conflict", key: "request_conflict" });
    expect(errorText(refused, t)).toBe(t("errorRequestConflict"));
    await expect(reportSick(callWS, ALMA)).resolves.toEqual({ afterError: false });
  });

  it("sends a pack save again under its key, and Aula Connect keeps the same changes", async () => {
    const callWS = replayed("aula_connect/pack/change/create", "request_key replayed");
    const answers: unknown[] = [];
    const recording: CallWS = async (message) => {
      const answer = await callWS(message);
      answers.push(answer);
      return answer;
    };
    const changes: PackChangeItem[] = [
      {
        kind: "replace",
        where: { kind: "subject", name: "Idræt" },
        thing: "Indesko",
        replaces: "Idrætstaske",
        icon: null,
      },
    ];
    const period = { from: "2026-12-28", to: "2026-12-28" };
    await addPackChanges(recording, "entry-a", [11], period, changes, "gem-1");
    await addPackChanges(recording, "entry-a", [11], period, changes, "gem-1");
    expect(answers).toHaveLength(2);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[0]).toMatchObject({
      changes: [{ kind: "replace", thing: "Indesko", replaces: "Idrætstaske" }],
    });
  });
});
