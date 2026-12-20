import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection, selection } from "../../src/core/selection.ts";
import type { Change, Child } from "../../src/core/types.ts";
import { fillMessage } from "../../src/ui/sick.ts";
import { lostCommand, present, rejectedWith, sendingOffContract, wsError } from "../fake-hass.ts";
import { SECOND_ENTRY, THREADS, todayOf } from "../fixtures/family.ts";
import { listed } from "../fixtures/listed.ts";
import { isWeekend } from "../../src/core/dates.ts";
import { childDay, daysEvent, presence, type TodayTold } from "../fixtures/days.ts";
import {
  all,
  answerDays,
  mount,
  text,
  unmountAll,
  type Card,
  type MountOptions,
} from "../fixtures/mount.ts";
import { OSKAR_ELSEWHERE } from "../fixtures/scenarios.ts";
import { CHILDREN, EVERY_CHANGE, local } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import {
  after,
  checks,
  LOST,
  NOT_DONE,
  NOT_DONE_UNANSWERED,
  outcomes,
  UNKNOWN,
} from "./outcome-helpers.ts";

const PRESENCE = "aula-connect-presence-card";

function mountSick(scenario: string, options: MountOptions = {}): ReturnType<typeof mount> {
  return mount(PRESENCE, scenario, {
    ...options,
    tab: "absence",
    config: { vacation: false, ...options.config },
  });
}
const PRIMARY = "dialog .window-actions .filled-button";
const [IDA] = CHILDREN as [Child, Child];

function day(sick: Record<string, unknown>) {
  return (child: Child): TodayTold => ({
    ...todayOf(child),
    sick: { route: "aula", sick_today: false, since: null, wrote_yesterday: false, ...sick },
  });
}

/** The children, their entry allowing only the changes given. */
function allowing(allowed: readonly Change[]): Child[] {
  return CHILDREN.map((child) => ({ ...child, allowed }));
}

function commands(overrides: Record<string, (message: Record<string, unknown>) => unknown> = {}) {
  return {
    "aula_connect/sick/report": () => ({ route: "aula" }),
    "aula_connect/sick/undo": () => ({ route: "aula" }),
    "aula_connect/child/thread/list": () => THREADS,
    "aula_connect/thread/reply": () => null,
    ...overrides,
  };
}

/** Opens the sick window and chooses the children named in it. */
async function choose(card: Card, ...names: string[]): Promise<void> {
  await tap(card, '[data-detail="sick"]');
  for (const name of names) await tap(card, "dialog .face-choice", name);
}

function sent(calls: readonly (readonly unknown[])[], kind: string): unknown[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(async () => {
  unmountAll();
  forget();
  window.localStorage.clear();
  reloadSelection();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await new Promise((resolve) => setImmediate(resolve));
});

describe("sick_window_reads_sick_report_from_child_subscribe", () => {
  it("says a child reported sick, and offers to take it back, as the child's listing tells it", async () => {
    const [ida, oskar] = CHILDREN as [Child, Child];
    const sick = {
      ...ida,
      sick_report: {
        reported: true,
        can_report: false,
        cannot_report: "already_reported" as const,
        can_undo: true,
      },
    };
    const { card, hass } = await mountSick("thu-1000", {
      children: [sick, oskar],
      commands: commands(),
    });
    expect(texts(card, ".family-row .label")).toEqual(["Meldt syg i dag"]);
    await choose(card, "Ida");
    expect(texts(card, "dialog .text-button")).toContain("Fortryd sygemeldingen");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
  });

  it("offers no report where the listing says the child cannot be reported", async () => {
    const [ida, oskar] = CHILDREN as [Child, Child];
    const blocked = {
      ...ida,
      sick_route: "aula" as const,
      sick_report: {
        reported: false,
        can_report: false,
        cannot_report: "no_custody" as const,
        can_undo: false,
      },
    };
    const { card } = await mountSick("thu-1000", {
      children: [blocked, oskar],
      commands: commands({
        "aula_connect/sick/check": () => ({ route: "aula", sick_report: blocked.sick_report }),
      }),
    });
    await choose(card, "Ida");
    expect(texts(card, "dialog .filled-button")).not.toContain("Meld syg i dag");
  });
});

describe("the sick card", () => {
  it("has a row for each child, saying whether it is reported sick today, whatever its route", async () => {
    const { card } = await mountSick("thu-1000", {
      today: (child) =>
        child.child_id === 1001
          ? day({ sick_today: true })(child)
          : day({ route: "tabulex" })(child),
    });
    expect(texts(card, ".family-title")).toEqual(["Ida", "Oskar"]);
    expect(texts(card, ".family-sub")).toEqual(["Ikke meldt syg"]);
    expect(texts(card, ".family-row .label")).toEqual(["Meldt syg i dag"]);
    expect(text(card)).not.toContain("Tabulex");
    expect(all(card, ".window-note")).toEqual([]);
    const { card: plain } = await mountSick("thu-1000", { today: day({}) });
    expect(texts(plain, ".family-sub")).toEqual(["Ikke meldt syg", "Ikke meldt syg"]);
  });

  it("reports a child sick, saying first where it cannot be taken back", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({ route: "tabulex" }),
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(sent(hass.callWS.mock.calls, "sick/check")).toEqual([
      { type: "aula_connect/sick/check", entry_id: "entry-a", child_id: 1001 },
    ]);
    expect(windowText(card)).not.toContain("Bakkedal Skole");
    expect(texts(card, "dialog .sick-summary-text > *")).toEqual([
      "Ida meldes syg i dag",
      "Torsdag 29. oktober · Sygemeldingen kan ikke fortrydes herfra.",
    ]);
    expect(windowText(card)).not.toContain("Tabulex");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([
      { type: "aula_connect/sick/report", entry_id: "entry-a", child_id: 1001 },
    ]);
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(texts(card, "dialog .text-button")).not.toContain("Fortryd sygemeldingen");
  });

  it("names the institution only where the children shown are at more than one", async () => {
    const [ida] = CHILDREN as [Child, Child];
    const { card } = await mountSick("thu-1000", {
      children: [ida, OSKAR_ELSEWHERE],
      today: day({}),
      commands: commands(),
    });
    await choose(card, "Oskar");
    expect(windowText(card)).toContain("Meldes syg hos Lindegårdens Skole");
  });

  it("reports a child sick and sends the message with one tap, in the thread used last", async () => {
    const { card, hass } = await mountSick("thu-1000", { today: day({}), commands: commands() });
    await choose(card, "Ida");
    expect(windowText(card)).not.toContain("Meldes syg hos");
    expect(all(card, "dialog .window-note")).toEqual([]);
    expect(all(card, "dialog .choice:not(.face-choice)")).toEqual([]);
    expect(texts(card, "dialog .window-actions button")).toEqual([
      "Annullér",
      "Meld syg i dag og send besked",
    ]);
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ida er syg og bliver derfor hjemme.",
    );
    expect(texts(card, "dialog .thread-chosen .thread-text > *")).toEqual([
      "Sygdom 3.B",
      "Karen Lund · 20. okt.",
    ]);
    await tap(card, "dialog .thread-chosen .text-button", "Skift");
    const radios = [...root(card).querySelectorAll<HTMLInputElement>("dialog .thread input")];
    expect(radios.map((radio) => [radio.checked, radio.disabled])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(texts(card, ".thread-meta")).toEqual([
      "Karen Lund · 20. okt.",
      "Karen Lund · Bo Holm · 16. okt.",
    ]);
    await type(card, "dialog textarea", "Ida har feber.");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([
      { type: "aula_connect/sick/report", entry_id: "entry-a", child_id: 1001 },
    ]);
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toEqual([
      {
        type: "aula_connect/thread/reply",
        entry_id: "entry-a",
        child_id: 1001,
        thread_id: 501,
        text: "Ida har feber.",
      },
    ]);
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).toContain("Beskeden er sendt i Sygdom 3.B");
    expect(selection().senders.get(1001)).toBe("entry-a");
    await tap(card, PRIMARY, "Færdig");
    expect(windowText(card)).toBe("");
  });

  it("writes in the thread set for the child, over the one used last", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_threads: [{ child: 1001, thread: "501" }] },
      commands: commands({
        "aula_connect/child/thread/list": () => ({
          ...THREADS,
          remembered: { thread_id: 502, stale: false },
        }),
      }),
    });
    await choose(card, "Ida");
    expect(sent(hass.callWS.mock.calls, "child/thread/list")).toEqual([
      {
        type: "aula_connect/child/thread/list",
        entry_id: "entry-a",
        child_id: 1001,
        thread_ids: [501],
      },
    ]);
    expect(texts(card, "dialog .thread-chosen .thread-subject")).toEqual(["Sygdom 3.B"]);
    expect(all(card, "dialog .alert")).toEqual([]);
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toMatchObject([{ thread_id: 501 }]);
  });

  it("asks for a thread again where the one set can no longer be replied in", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_threads: [{ child: 1001, thread: 502 }] },
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain(
      "Tråden, der er valgt i indstillingerne, kan ikke længere svares i. Vælg en.",
    );
    expect(all(card, "dialog .thread-chosen")).toEqual([]);
    expect(find(card, PRIMARY).disabled).toBe(true);
  });

  it("leaves the message out where writing is not asked for, taken in with a tap", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(find(card, "dialog .switch-row").getAttribute("aria-checked")).toBe("false");
    expect(all(card, "dialog textarea")).toEqual([]);
    expect(sent(hass.callWS.mock.calls, "child/thread/list")).toEqual([]);
    expect(windowText(card)).not.toContain("slået fra");
    expect(find(card, PRIMARY).textContent).toContain("Meld syg i dag");
    await tap(card, "dialog .switch-row");
    expect(sent(hass.callWS.mock.calls, "child/thread/list")).toHaveLength(1);
    expect(find(card, PRIMARY).textContent).toContain("Meld syg i dag og send besked");
    await tap(card, "dialog .switch-row");
    expect(all(card, "dialog textarea")).toEqual([]);
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toEqual([]);
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).not.toContain("Beskeden er sendt");
    await tap(card, "dialog .window-actions .text-button", "Skriv en besked");
    expect(texts(card, "dialog .window-actions button")).toEqual(["Luk", "Send besked"]);
    expect(all(card, "dialog .switch-row")).toEqual([]);
    await tap(card, PRIMARY, "Send besked");
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toHaveLength(1);
    expect(sent(hass.callWS.mock.calls, "child/thread/list")).toHaveLength(1);
  });

  it("offers no taking back a report sent through a guardian no longer listed for the child", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      today: day({}),
      config: { sick_write: false },
      commands: commands(),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toMatchObject([{ entry_id: "entry-a" }]);
    expect(texts(card, "dialog .done-line .text-button")).toContain("Fortryd sygemeldingen");
    hass.connection.listChildren([...CHILDREN.slice(1), ...SECOND_ENTRY]);
    await settled(card);
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(texts(card, "dialog .done-line .text-button")).not.toContain("Fortryd sygemeldingen");
  });

  it("waits with taking a report back for the connection, in the first step as after a report", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({ sick_today: true }),
      commands: commands(),
    });
    await choose(card, "Ida");
    hass.connection.emit("disconnected");
    await settled(card);
    const undo = find(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(undo.getAttribute("aria-disabled")).toBe("true");
    const note = root(card).getElementById(undo.getAttribute("aria-describedby") ?? "");
    expect(note?.textContent.trim()).toBe("Kan ændres, når forbindelsen er tilbage.");
    undo.click();
    await settled(card);
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toEqual([]);
  });

  it("takes a report back, today", async () => {
    const { card, hass } = await mountSick("thu-1000", { today: day({}), commands: commands() });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
    expect(windowText(card)).toContain("Sygemeldingen er taget tilbage");
    expect(find(card, PRIMARY, "Meld syg i dag").disabled).toBe(false);
  });

  it("asks for another thread where Aula no longer has the one the message went to", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/thread/reply": () => {
          throw wsError("not_found", "No such thread", "thread_not_found");
        },
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(windowText(card)).toContain(
      "Beskeden blev ikke sendt. Aula har ikke længere denne tråd om barnet at svare i. Vælg en anden af barnets tråde.",
    );
  });

  it("says the child is reported sick where the message failed, and sends it again", async () => {
    let fails = true;
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/thread/reply": () => {
          if (fails) throw wsError("home_assistant_error", "Aula could not be reached");
          return null;
        },
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).toContain("Beskeden blev ikke sendt.");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(1);
    fails = false;
    await tap(card, PRIMARY, "Send igen");
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toHaveLength(2);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(1);
    expect(windowText(card)).toContain("Beskeden er sendt i Sygdom 3.B");
    expect(windowText(card)).not.toContain("ikke sendt");
    expect(find(card, PRIMARY).textContent).toContain("Færdig");
  });

  it("waits for a thread and a text before a message goes with the report", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/child/thread/list": () => ({
          ...THREADS,
          remembered: { thread_id: 77, stale: true },
        }),
      }),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("er fra et tidligere år eller lukket");
    expect(find(card, PRIMARY).disabled).toBe(true);
    const radio = find(card, "dialog .thread input", undefined, HTMLInputElement);
    radio.checked = true;
    radio.dispatchEvent(new Event("change"));
    await settled(card);
    expect(find(card, PRIMARY).disabled).toBe(false);
    expect(windowText(card)).not.toContain("er fra et tidligere år eller lukket");
    await type(card, "dialog textarea", " ");
    expect(find(card, PRIMARY).disabled).toBe(true);
    await tap(card, "dialog .switch-row");
    expect(find(card, PRIMARY).disabled).toBe(false);
    await tap(card, "dialog .window-actions .text-button", "Annullér");
    expect(windowText(card)).toBe("");
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toEqual([]);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
  });

  it("leaves the message out at first where it was written the weekday before", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({ wrote_yesterday: true }),
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(find(card, "dialog .switch-row").getAttribute("aria-checked")).toBe("false");
  });

  it("waits for the days before today to leave the message out where it was written on the Friday before", async () => {
    const { card, hass } = await mountSick("empty-tue", {
      clock: local("2026-10-26", "10:00"),
      today: day({}),
      commands: commands(),
      setup: (fake) => {
        const respond = fake.connection.respond;
        // The days before today come only when the test sends them.
        fake.connection.respond = (message) =>
          message.type === "aula_connect/day/subscribe" && message.end === "2026-10-26"
            ? undefined
            : respond?.(message);
      },
    });
    await choose(card, "Ida");
    expect(all(card, "dialog .switch-row")).toEqual([]);
    const range = { start: "2026-10-05", end: "2026-10-26" };
    for (const each of hass.connection.active.filter(
      (item) => item.message.end === range.end && item.message.child_id === IDA.child_id,
    ))
      each.callback(
        daysEvent(range, (date) =>
          childDay(
            date,
            isWeekend(date)
              ? { kind: "weekend" }
              : { kind: "school", presence: presence("gone"), wrote: date === "2026-10-23" },
          ),
        ),
      );
    await settled(card);
    expect(find(card, "dialog .switch-row").getAttribute("aria-checked")).toBe("false");
  });

  it("writes about a child ill since before today, saying so", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({ sick_today: true, since: "2026-10-28", wrote_yesterday: true }),
      commands: commands(),
      config: { sick_message: "{name} er stadig syg." },
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ida har været syg siden onsdag 28. oktober");
    expect(windowText(card)).toContain("I skrev en besked herfra på hverdagen før");
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ida er stadig syg.",
    );
    expect(texts(card, "dialog .window-actions button")).toEqual(["Annullér", "Send besked"]);
  });

  it("says when there is no thread, or the threads cannot be had", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({ sick_today: true }),
      commands: commands({
        "aula_connect/child/thread/list": () => ({ threads: [], remembered: null }),
      }),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ingen tråd om Ida at skrive i");
    expect(find(card, PRIMARY, "Send besked").disabled).toBe(true);
    unmountAll();
    const { card: reporting, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/child/thread/list": () => ({ threads: [], remembered: null }),
      }),
    });
    await choose(reporting, "Ida");
    expect(windowText(reporting)).toContain("Ingen tråd om Ida at skrive i");
    await tap(reporting, PRIMARY, "Meld syg i dag");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(1);
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toEqual([]);
    unmountAll();
    const { card: failing } = await mountSick("thu-1000", {
      today: day({ sick_today: true }),
      commands: commands({
        "aula_connect/child/thread/list": () => {
          throw wsError("unknown_command", "Unknown command.");
        },
      }),
    });
    await choose(failing, "Ida");
    expect(windowText(failing)).toContain("Aula Connect er ikke indlæst, eller for gammel");
  });

  it("says a read that failed in the words of a read, never that nothing was sent", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/child/thread/list": () => rejectedWith(lostCommand()),
        "aula_connect/sick/check": () => rejectedWith(lostCommand()),
      }),
    });
    await choose(card, "Ida");
    expect(texts(card, "dialog .alert")).toEqual([
      "Kunne ikke hente fra Aula: forbindelsen til Home Assistant er afbrudt.",
      "Kunne ikke hente fra Aula: forbindelsen til Home Assistant er afbrudt.",
    ]);
  });

  it("says why a report failed, and reports nothing where Aula Connect cannot", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/sick/report": () => {
          throw wsError("service_validation_error", "No", "no_sick_route");
        },
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(windowText(card)).toContain(
      "Aula giver ingen måde at sygemelde dette barn. Giv institutionen besked på anden vis.",
    );
    expect(all(card, "dialog .sick-summary")).toHaveLength(1);
    unmountAll();
    const { card: none, hass } = await mountSick("thu-1000", { today: day({ route: "none" }) });
    await choose(none, "Ida");
    expect(windowText(none)).toContain("Ida kan ikke meldes syg herfra. Meld syg i Aula.");
    expect(texts(none, "dialog .window-actions button")).toEqual(["Annullér", "Send besked"]);
    expect(sent(hass.callWS.mock.calls, "sick/check")).toEqual([]);
  });

  it("offers no report where how the child is reported sick could not be read", async () => {
    const { card, hass } = await mountSick("thu-1000", { today: day({ route: null }) });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ida kan ikke meldes syg herfra. Meld syg i Aula.");
    expect(sent(hass.callWS.mock.calls, "sick/check")).toEqual([]);
  });

  it("acts as the guardian chosen, and asks that guardian's threads", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      today: day({}),
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(texts(card, "dialog .choice:not(.face-choice)")).toEqual([
      "Lise Testesen",
      "Peter Testesen",
    ]);
    await tap(card, "dialog .choice:not(.face-choice)", "Peter");
    expect(
      sent(hass.callWS.mock.calls, "child/thread/list").map(
        (message) => (message as { entry_id: string }).entry_id,
      ),
    ).toEqual(["entry-a", "entry-b"]);
    unmountAll();
    const { card: named, hass: second } = await mountSick("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      today: day({}),
      commands: commands(),
      config: { sender: "Peter Testesen" },
    });
    await choose(named, "Ida");
    await tap(named, PRIMARY, "Meld syg i dag og send besked");
    expect(sent(second.callWS.mock.calls, "sick/report")).toEqual([
      { type: "aula_connect/sick/report", entry_id: "entry-b", child_id: 1001 },
    ]);
  });

  it("shows only the threads of the guardian chosen, an answer for another left unshown", async () => {
    const answers: Record<string, [(value: unknown) => void, (error: unknown) => void]> = {};
    const threads = (message: Record<string, unknown>) =>
      new Promise((resolve, reject) => {
        answers[String(message.entry_id)] = [resolve, reject];
      });
    const { card } = await mountSick("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      today: day({}),
      commands: commands({ "aula_connect/child/thread/list": threads }),
    });
    await choose(card, "Ida");
    await tap(card, "dialog .choice:not(.face-choice)", "Peter");
    answers["entry-a"]?.[0](THREADS);
    await settled(card);
    expect(all(card, "dialog .thread-chosen")).toEqual([]);
    answers["entry-b"]?.[0](THREADS);
    await settled(card);
    expect(all(card, "dialog .thread-chosen")).toHaveLength(1);
    await tap(card, "dialog .choice:not(.face-choice)", "Lise");
    answers["entry-a"]?.[1](wsError("home_assistant_error", "Down"));
    await tap(card, "dialog .choice:not(.face-choice)", "Peter");
    await settled(card);
    expect(all(card, "dialog .alert")).toEqual([]);
  });

  it("asks no threads for another guardian while the message is left out", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      today: day({}),
      config: { sick_write: false },
      commands: commands(),
    });
    await choose(card, "Ida");
    await tap(card, "dialog .choice:not(.face-choice)", "Peter");
    expect(sent(hass.callWS.mock.calls, "child/thread/list")).toEqual([]);
  });

  it("writes without reporting, in a thread whose last activity is unknown", async () => {
    sendingOffContract();
    const { card, hass } = await mountSick("thu-1000", {
      children: allowing(["messages"]),
      today: day({}),
      commands: commands({
        "aula_connect/child/thread/list": () => ({
          threads: [{ ...THREADS.threads[0], time: "" }],
          remembered: { thread_id: 501, stale: false },
        }),
      }),
    });
    await choose(card, "Ida");
    expect(texts(card, ".thread-meta")).toEqual(["Karen Lund"]);
    await tap(card, PRIMARY, "Send besked");
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toHaveLength(1);
    expect(windowText(card)).toContain("Beskeden er sendt i Sygdom 3.B");
    expect(windowText(card)).not.toContain("meldt syg i dag");
  });

  it("names a guardian without a name by the entry", async () => {
    const { card } = await mountSick("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY.map((child) => ({ ...child, guardian: "" }))],
      today: day({ route: "none" }),
      commands: commands(),
    });
    expect(texts(card, ".family-sub")).toEqual(["Ikke meldt syg", "Ikke meldt syg"]);
    await choose(card, "Ida");
    expect(texts(card, "dialog .choice:not(.face-choice)")).toEqual(["Lise Testesen", "entry-b"]);
    expect(windowText(card)).toContain("Ida kan ikke meldes syg herfra. Meld syg i Aula.");
  });

  it("says a child's day is on its way, or why it could not be had, not that it is not reported sick", async () => {
    const { card } = await mountSick("thu-1000", { holdDays: true, commands: commands() });
    expect(texts(card, ".family-sub")).toEqual(["Henter fra Aula…", "Henter fra Aula…"]);
    const { card: failing } = await mountSick("thu-1000", {
      commands: commands({
        "aula_connect/day/subscribe": () => {
          throw wsError("not_found", "Child not found", "child_not_found");
        },
      }),
    });
    expect(texts(failing, ".family-sub")).toEqual([]);
    expect(texts(failing, ".alert.error")).toEqual([
      "Aula Connect har ikke længere dette barn gennem dette login. Genindlæs siden.",
    ]);
    await choose(failing, "Ida");
    expect(windowText(failing)).toContain(
      "Aula Connect har ikke længere dette barn gennem dette login. Genindlæs siden.",
    );
  });

  for (const [kind, config] of [
    ["sick", { vacation: false }],
    ["absence", {}],
  ] as const) {
    it(`waits in the ${kind} tab's window for a child's day that had not come when it opened`, async () => {
      const { card, hass } = await mount(PRESENCE, "thu-1000", {
        tab: "absence",
        config,
        holdDays: true,
        commands: commands({
          "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
          "aula_connect/vacation/list": () => ({ vacations: [] }),
        }),
      });
      await choose(card, "Ida");
      expect(windowText(card)).toContain("Henter fra Aula…");
      expect(windowText(card)).not.toContain("kan ikke meldes syg herfra");
      expect(find(card, PRIMARY).disabled).toBe(true);
      answerDays(hass, "thu-1000", day({}));
      await settled(card);
      expect(sent(hass.callWS.mock.calls, "sick/check")).toEqual([
        { type: "aula_connect/sick/check", entry_id: "entry-a", child_id: 1001 },
      ]);
      expect(windowText(card)).toContain("Ida meldes syg i dag");
      expect(find(card, PRIMARY).disabled).toBe(false);
    });
  }

  it("takes a child chosen while its day could not be had anew once the day comes", async () => {
    let failing = true;
    const { card, hass } = await mountSick("thu-1000", {
      commands: commands({
        "aula_connect/day/subscribe": () => {
          if (failing) throw wsError("not_found", "Child not found", "child_not_found");
          return undefined;
        },
      }),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Aula Connect har ikke længere dette barn");
    failing = false;
    hass.connection.emit("ready");
    await settled(card);
    answerDays(hass, "thu-1000", day({}));
    await settled(card);
    expect(windowText(card)).not.toContain("Aula Connect har ikke længere dette barn");
    expect(sent(hass.callWS.mock.calls, "sick/check")).toContainEqual({
      type: "aula_connect/sick/check",
      entry_id: "entry-a",
      child_id: 1001,
    });
    expect(windowText(card)).toContain("Ida meldes syg i dag");
  });

  it("opens the window the address names once the children's days have come", async () => {
    history.replaceState(null, "", "/aula/presence?aula=sick");
    const { card, hass } = await mountSick("thu-1000", { holdDays: true, commands: commands() });
    expect(all(card, "dialog")).toEqual([]);
    answerDays(hass, "thu-1000", day({}));
    await settled(card);
    expect(windowText(card)).toContain("Hvem er syg?");
  });

  it("offers no report where reporting sick is turned off, only writing", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      children: allowing(["messages"]),
      today: day({}),
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(windowText(card)).not.toContain("slået fra");
    expect(windowText(card)).not.toContain("Meldes syg hos");
    expect(texts(card, "dialog .window-actions button")).toEqual(["Annullér", "Send besked"]);
    expect(all(card, "dialog .switch-row")).toEqual([]);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
    expect(sent(hass.callWS.mock.calls, "sick/check")).toEqual([]);
  });

  it("reports without writing where writing is turned off, and claims no message", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      children: allowing(["sick_reports"]),
      today: day({}),
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(all(card, "dialog textarea")).toEqual([]);
    expect(texts(card, "dialog .window-actions button")).toEqual(["Annullér", "Meld syg i dag"]);
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(1);
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).not.toContain("slået fra");
    expect(windowText(card)).not.toContain("Beskeden er sendt");
    expect(sent(hass.callWS.mock.calls, "child/thread/list")).toEqual([]);
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
    expect(windowText(card)).toContain("Sygemeldingen er taget tilbage");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, PRIMARY, "Færdig");
    expect(windowText(card)).toBe("");
  });

  it("offers nothing where both are turned off, saying so", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      children: allowing([]),
      today: day({}),
      commands: commands(),
    });
    expect(all(card, '[data-detail="sick"]')).toEqual([]);
    expect(texts(card, ".off")).toEqual([
      "Aula Connects indstillinger giver dig ikke lov at sygemelde.",
      "Aula Connects indstillinger giver dig ikke lov at svare i tråde.",
    ]);
    // Times, shown first, reads the institution's hours; nothing of the absence is read.
    expect(
      hass.callWS.mock.calls
        .map(([message]) => message.type)
        .filter((type) => type !== "aula_connect/opening_hours/get"),
    ).toEqual([]);
  });

  it("shows a child reported sick as done where writing is turned off", async () => {
    const { card } = await mountSick("thu-1000", {
      children: allowing(["sick_reports"]),
      today: day({ sick_today: true }),
      commands: commands(),
    });
    expect(texts(card, ".family-title")).toEqual(["Ida", "Oskar"]);
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).not.toContain("slået fra");
    expect(texts(card, "dialog .done-line .text-button")).toEqual(["Fortryd sygemeldingen"]);
    unmountAll();
    const { card: neither } = await mountSick("thu-1000", {
      children: allowing([]),
      today: day({ sick_today: true }),
    });
    expect(texts(neither, ".family-row .label")).toEqual(["Meldt syg i dag", "Meldt syg i dag"]);
    expect(all(neither, '[data-detail="sick"]')).toEqual([]);
  });

  it("writes about a child reported sick without offering to take it back where that is off", async () => {
    const { card } = await mountSick("thu-1000", {
      children: allowing(["messages"]),
      today: day({ sick_today: true }),
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(all(card, "dialog .done-line .text-button")).toEqual([]);
  });

  it("lists as senders only the guardians whose entry allows each change", async () => {
    const children = [
      ...CHILDREN.map((child) => ({ ...child, allowed: [...EVERY_CHANGE] })),
      ...SECOND_ENTRY.map((child) => ({ ...child, allowed: ["sick_reports" as const] })),
    ];
    const { card, hass } = await mountSick("thu-1000", {
      children,
      today: day({}),
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(texts(card, "dialog .choice:not(.face-choice)")).toEqual([
      "Lise Testesen",
      "Peter Testesen",
    ]);
    await tap(card, "dialog .choice:not(.face-choice)", "Peter");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(all(card, "dialog .choice:not(.face-choice)")).toEqual([]);
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    const entries = (kind: string) =>
      sent(hass.callWS.mock.calls, kind).map(
        (message) => (message as { entry_id: string }).entry_id,
      );
    expect(entries("sick/report")).toEqual(["entry-b"]);
    expect(entries("child/thread/list")).toEqual(["entry-a"]);
    expect(entries("thread/reply")).toEqual(["entry-a"]);
    expect(entries("sick/undo")).toEqual(["entry-b"]);
  });

  it("acts from a guardian whose entry allows the change, over the one configured", async () => {
    const children = [
      ...CHILDREN.map((child) => ({ ...child, allowed: ["sick_reports" as const] })),
      ...SECOND_ENTRY.map((child) => ({ ...child, allowed: ["messages" as const] })),
    ];
    const { card, hass } = await mountSick("thu-1000", {
      children,
      today: day({}),
      commands: commands(),
      config: { sender: "Peter Testesen" },
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    const entries = (kind: string) =>
      sent(hass.callWS.mock.calls, kind).map(
        (message) => (message as { entry_id: string }).entry_id,
      );
    expect(entries("sick/report")).toEqual(["entry-a"]);
    expect(entries("child/thread/list")).toEqual(["entry-b"]);
    expect(entries("thread/reply")).toEqual(["entry-b"]);
    expect(entries("sick/undo")).toEqual(["entry-a"]);
  });

  it("says when Aula Connect refuses a change its options do not allow", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/sick/report": () => {
          throw wsError("not_allowed", "Off");
        },
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(windowText(card)).toContain("Aula Connects indstillinger tillader ikke dette.");
  });

  it("checks before a report, the report waiting while it runs in the summary it fills in", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/sick/check": () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      }),
    });
    await choose(card, "Ida");
    const summary = find(card, "dialog .sick-summary", undefined, HTMLElement);
    expect(summary.querySelector("ha-icon")?.getAttribute("icon")).toBe("mdi:thermometer");
    expect(texts(card, "dialog .sick-summary-text > *")).toEqual([
      "Ida meldes syg i dag",
      "Henter fra Aula…",
    ]);
    expect(all(card, "dialog .sick-summary-text [aria-busy]")).toHaveLength(1);
    expect(all(card, "dialog p.status")).toEqual([]);
    expect(find(card, PRIMARY).disabled).toBe(true);
    answer({ route: "aula", child_found: true, sick_today: false });
    await settled(card);
    expect(windowText(card)).not.toContain("Henter fra Aula…");
    expect(find(card, "dialog .sick-summary", undefined, HTMLElement)).toBe(summary);
    expect(texts(card, "dialog .sick-summary-text > *")).toEqual([
      "Ida meldes syg i dag",
      "Torsdag 29. oktober · Kan fortrydes i dag",
    ]);
    expect(all(card, "dialog .sick-summary-text [aria-busy]")).toEqual([]);
    expect(find(card, PRIMARY).disabled).toBe(false);
    expect(sent(hass.callWS.mock.calls, "sick/check")).toHaveLength(1);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
  });

  it("offers no report for a child the check does not find, sending Aula's way instead", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({ route: "tabulex" }),
      commands: commands({
        "aula_connect/sick/check": () => ({ route: "tabulex", child_found: false }),
      }),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ida kan ikke meldes syg herfra. Meld syg i Aula.");
    expect(windowText(card)).not.toContain("Meldes syg hos");
    expect(windowText(card)).not.toContain("kan ikke fortrydes");
    expect(texts(card, "dialog .window-actions button")).toEqual(["Annullér", "Send besked"]);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
  });

  it("offers no report where the check finds no route, though it says the child is found", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({ route: "tabulex" }),
      commands: commands({
        "aula_connect/sick/check": () => ({ route: "none", child_found: true }),
      }),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ida kan ikke meldes syg herfra. Meld syg i Aula.");
    expect(texts(card, "dialog .window-actions button")).toEqual(["Annullér", "Send besked"]);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
  });

  it("shows a child the check finds reported sick already as done, offers no report, and says Luk once it is taken back, for any child chosen then", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/sick/check": () => ({ route: "aula", child_found: true, sick_today: true }),
      }),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(texts(card, "dialog .window-actions button")).toEqual(["Annullér", "Send besked"]);
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
    expect(windowText(card)).toContain("Sygemeldingen er taget tilbage");
    expect(texts(card, "dialog .window-actions .text-button")).toEqual(["Luk"]);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(texts(card, "dialog .window-actions .text-button")).toEqual(["Luk"]);
    await tap(card, "dialog .face-choice", "Ida");
    expect(windowText(card)).not.toContain("Ida er meldt syg i dag");
    expect(find(card, PRIMARY, "Meld syg i dag").disabled).toBe(false);
    expect(sent(hass.callWS.mock.calls, "sick/check")).toMatchObject([
      { child_id: 1001 },
      { child_id: 1002 },
    ]);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
  });

  it("checks a child opened reported sick once its report is taken back", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({ sick_today: true }),
      commands: commands(),
    });
    await choose(card, "Ida");
    expect(sent(hass.callWS.mock.calls, "sick/check")).toEqual([]);
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(sent(hass.callWS.mock.calls, "sick/check")).toHaveLength(1);
    expect(find(card, PRIMARY, "Meld syg i dag og send besked").disabled).toBe(false);
  });

  it("says why the check failed, and keeps the report from being sent", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/sick/check": () => {
          throw wsError("not_allowed", "Off");
        },
      }),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Aula Connects indstillinger tillader ikke dette.");
    expect(find(card, PRIMARY).disabled).toBe(true);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([]);
  });

  it("checks again for another sender, showing only the answer for the one chosen", async () => {
    const answers: Record<string, (value: unknown) => void> = {};
    const { card, hass } = await mountSick("thu-1000", {
      children: [...CHILDREN, ...SECOND_ENTRY],
      today: day({}),
      commands: commands({
        "aula_connect/sick/check": (message) =>
          new Promise((resolve) => {
            answers[String(message.entry_id)] = resolve;
          }),
      }),
    });
    await choose(card, "Ida");
    await tap(card, "dialog .choice:not(.face-choice)", "Peter");
    expect(
      sent(hass.callWS.mock.calls, "sick/check").map(
        (message) => (message as { entry_id: string }).entry_id,
      ),
    ).toEqual(["entry-a", "entry-b"]);
    answers["entry-a"]?.({ route: "aula", child_found: false });
    await settled(card);
    expect(windowText(card)).toContain("Henter fra Aula…");
    expect(windowText(card)).not.toContain("kan ikke meldes syg herfra");
    answers["entry-b"]?.({ route: "aula", child_found: true, sick_today: false });
    await settled(card);
    expect(find(card, PRIMARY).disabled).toBe(false);
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toEqual([
      { type: "aula_connect/sick/report", entry_id: "entry-b", child_id: 1001 },
    ]);
  });

  it("fills a child's name into the message", () => {
    expect(fillMessage("{name} er syg, {name} bliver hjemme.", IDA)).toBe(
      "Ida er syg, Ida bliver hjemme.",
    );
  });
});

describe("choosing the child", () => {
  it("sends nothing until a child is chosen, and reports one child at a time", async () => {
    const { card, hass } = await mountSick("thu-1000", { today: day({}), commands: commands() });
    await choose(card);
    const pressed = () =>
      all(card, 'dialog .face-choice[aria-pressed="true"]').map((chip) =>
        chip.textContent.replace(/\s+/g, ""),
      );
    expect(texts(card, "dialog .face-choice span:not(.face)")).toEqual(["Ida", "Oskar"]);
    expect(pressed()).toEqual([]);
    expect(find(card, PRIMARY, "Meld syg").disabled).toBe(true);
    expect(sent(hass.callWS.mock.calls, "sick/check")).toEqual([]);
    expect(sent(hass.callWS.mock.calls, "child/thread/list")).toEqual([]);
    await tap(card, "dialog .face-choice", "Ida");
    expect(find(card, PRIMARY, "Meld syg i dag og send besked").disabled).toBe(false);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(pressed()).toEqual(["OOskar"]);
    expect(windowText(card)).not.toContain("Ida meldes syg");
    expect(find(card, PRIMARY, "Meld syg i dag og send besked").disabled).toBe(false);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(pressed()).toEqual(["OOskar"]);
    expect(sent(hass.callWS.mock.calls, "sick/check")).toMatchObject([
      { child_id: 1001 },
      { child_id: 1002 },
    ]);
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toMatchObject([{ child_id: 1002 }]);
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toMatchObject([{ child_id: 1002 }]);
  });

  it("keeps what was written for a child while another is looked at", async () => {
    const { card } = await mountSick("thu-1000", { today: day({}), commands: commands() });
    await choose(card, "Ida");
    await type(card, "dialog textarea", "Ida har feber.");
    await tap(card, "dialog .face-choice", "Oskar");
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Oskar er syg og bliver derfor hjemme.",
    );
    await tap(card, "dialog .face-choice", "Ida");
    expect(find(card, "dialog textarea", undefined, HTMLTextAreaElement).value).toBe(
      "Ida har feber.",
    );
  });

  it("offers no child whose changes are all turned off, beside one that can be reported", async () => {
    const [ida, oskar] = CHILDREN as [Child, Child];
    const { card, hass } = await mountSick("thu-1000", {
      children: [{ ...ida, allowed: [] }, oskar],
      today: day({}),
      commands: commands(),
    });
    await tap(card, '[data-detail="sick"]');
    expect(texts(card, "dialog .face-choice span:not(.face)")).toEqual(["Oskar"]);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(sent(hass.callWS.mock.calls, "sick/check")).toMatchObject([{ child_id: 1002 }]);
  });

  it("says why a report could not be taken back, and offers it again", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands({
        "aula_connect/sick/undo": () => {
          throw wsError("home_assistant_error", "Aula is down");
        },
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
    expect(texts(card, "dialog .alert")).toEqual([
      "Det kunne ikke gøres i Aula lige nu. Prøv igen senere.",
    ]);
    expect(texts(card, "dialog .done-line .text-button")).toEqual(["Fortryd sygemeldingen"]);
    expect(find(card, PRIMARY, "Færdig").disabled).toBe(false);
  });

  it("writes after a report without a message, sending the report not again, closed by Luk", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands(),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(texts(card, "dialog .window-actions button")).toEqual(["Skriv en besked", "Færdig"]);
    await tap(card, "dialog .window-actions .text-button", "Skriv en besked");
    expect(texts(card, "dialog .window-actions button")).toEqual(["Luk", "Send besked"]);
    await tap(card, PRIMARY, "Send besked");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(1);
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toMatchObject([{ child_id: 1001 }]);
    expect(texts(card, "dialog .window-actions button")).toEqual(["Færdig"]);
  });

  it("offers the message where the check finds no report to make, though writing was not asked for", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands({
        "aula_connect/sick/check": () => ({ route: "aula", child_found: false }),
      }),
    });
    await choose(card, "Ida");
    expect(windowText(card)).toContain("Ida kan ikke meldes syg herfra. Meld syg i Aula.");
    expect(all(card, "dialog .switch-row")).toEqual([]);
    expect(all(card, "dialog textarea")).toHaveLength(1);
    expect(sent(hass.callWS.mock.calls, "child/thread/list")).toHaveLength(1);
    expect(find(card, PRIMARY, "Send besked").disabled).toBe(false);
  });

  it("writes about a child reported sick already, saying so once the message is sent", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({ sick_today: true }),
      commands: commands(),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Send besked");
    expect(texts(card, "dialog .done-line > span")).toEqual([
      "Ida er meldt syg i dag",
      "Beskeden er sendt i Sygdom 3.B",
    ]);
    expect(texts(card, "dialog .done-line .text-button")).toEqual(["Fortryd sygemeldingen"]);
    expect(texts(card, "dialog .window-actions button")).toEqual(["Færdig"]);
  });

  it("still says a child the check finds reported sick is, with its undo, once the message is sent", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/sick/check": () => ({ route: "aula", child_found: true, sick_today: true }),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Send besked");
    expect(texts(card, "dialog .done-line > span")).toEqual([
      "Ida er meldt syg i dag",
      "Beskeden er sendt i Sygdom 3.B",
    ]);
    expect(texts(card, "dialog .done-line .text-button")).toEqual(["Fortryd sygemeldingen"]);
  });

  it("offers no message after a report where writing is turned off", async () => {
    const { card } = await mountSick("thu-1000", {
      children: allowing(["sick_reports"]),
      today: day({}),
      commands: commands(),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(texts(card, "dialog .done-line > span")).toEqual(["Ida er meldt syg i dag"]);
    expect(texts(card, "dialog .window-actions button")).toEqual(["Færdig"]);
    expect(all(card, "dialog .off")).toEqual([]);
  });
});

describe("a report or a message whose answer a lost connection kept away", () => {
  it("reads a report back, saying when it cannot be read, never sending it again on a tap, and not said answered with an error once found", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands({
        "aula_connect/sick/report": outcomes(["lost", "ok"]),
        "aula_connect/unsettled/check": checks(["unknown", "done"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(find(card, PRIMARY, "Meld syg i dag").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock.calls, "unsettled/check")).toHaveLength(2);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(1);
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).not.toContain("Aula svarede med en fejl");
  });

  it("reads a message back, offering it again only once it was found not sent, not saying Aula answered", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/thread/reply": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["not_done"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(find(card, PRIMARY, "Send igen").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([
      `Beskeden blev ikke sendt. ${NOT_DONE_UNANSWERED}`,
    ]);
    expect(find(card, PRIMARY, "Send igen").disabled).toBe(false);
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toHaveLength(1);
  });

  it("reads back a report's taking back, never taking it back again on a tap", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands({
        "aula_connect/sick/undo": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(texts(card, "dialog .alert")).toEqual([LOST]);
    expect(find(card, "dialog .done-line .text-button", "Fortryd sygemeldingen").disabled).toBe(
      true,
    );
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
    expect(windowText(card)).toContain("Sygemeldingen er taget tilbage");
  });
});

describe("a report or a message Aula answered with an error", () => {
  it("reads a report back where it cannot be seen whether it went, sending it again only on a tap", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands({
        "aula_connect/sick/report": outcomes(["unknown", "after"]),
        "aula_connect/unsettled/check": checks(["unknown", "not_done"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, PRIMARY, "Meld syg i dag").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock.calls, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([NOT_DONE]);
    expect(all(card, "dialog .check-again")).toEqual([]);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(1);
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(2);
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).toContain(after("sygemeldingen er registreret"));
  });

  it("takes a report found done on reading back as reported, the message left to be written", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/sick/report": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(windowText(card)).toContain("Ida er meldt syg i dag");
    expect(windowText(card)).toContain(after("sygemeldingen er registreret"));
    expect(texts(card, "dialog .window-actions button")).toEqual(["Skriv en besked", "Færdig"]);
    expect(sent(hass.callWS.mock.calls, "sick/report")).toHaveLength(1);
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toEqual([]);
    expect(selection().senders.get(1001)).toBe("entry-a");
  });

  it("says a report and its taking back were done, though Aula answered with an error", async () => {
    const { card } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands({
        "aula_connect/sick/report": outcomes(["after"]),
        "aula_connect/sick/undo": outcomes(["after"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    expect(windowText(card)).toContain(after("sygemeldingen er registreret"));
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(windowText(card)).toContain("Sygemeldingen er taget tilbage");
    expect(windowText(card)).toContain(after("sygemeldingen er taget tilbage"));
    expect(windowText(card)).not.toContain(after("sygemeldingen er registreret"));
  });

  it("reads back a report's taking back, which cannot be taken back again meanwhile", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      config: { sick_write: false },
      commands: commands({
        "aula_connect/sick/undo": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["fail", "done"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag");
    await tap(card, "dialog .done-line .text-button", "Fortryd sygemeldingen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .done-line .text-button", "Fortryd sygemeldingen").disabled).toBe(
      true,
    );
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock.calls, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(sent(hass.callWS.mock.calls, "sick/undo")).toHaveLength(1);
    expect(windowText(card)).toContain("Sygemeldingen er taget tilbage");
    expect(windowText(card)).toContain(after("sygemeldingen er taget tilbage"));
  });

  it("reads a message back where it cannot be seen whether it went, sending it again on a tap", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/thread/reply": outcomes(["unknown", "after"]),
        "aula_connect/unsettled/check": checks(["unknown", "not_done"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, PRIMARY, "Send igen").disabled).toBe(true);
    await tap(card, "dialog .check-again button", "Tjek igen");
    await vi.advanceTimersByTimeAsync(60_000);
    await settled(card);
    const check = { type: "aula_connect/unsettled/check", unsettled_id: "u-own" };
    expect(sent(hass.callWS.mock.calls, "unsettled/check")).toEqual([check]);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .check-again button", "Tjek igen").disabled).toBe(false);
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock.calls, "unsettled/check")).toEqual([check, check]);
    expect(texts(card, "dialog .alert")).toEqual([`Beskeden blev ikke sendt. ${NOT_DONE}`]);
    await tap(card, PRIMARY, "Send igen");
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toHaveLength(2);
    expect(windowText(card)).toContain("Beskeden er sendt i Sygdom 3.B");
    expect(windowText(card)).toContain(after("beskeden er sendt"));
  });

  it("takes a message found sent on reading back as sent", async () => {
    const { card, hass } = await mountSick("thu-1000", {
      today: day({}),
      commands: commands({
        "aula_connect/thread/reply": outcomes(["unknown"]),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await choose(card, "Ida");
    await tap(card, PRIMARY, "Meld syg i dag og send besked");
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(sent(hass.callWS.mock.calls, "thread/reply")).toHaveLength(1);
    expect(windowText(card)).toContain("Beskeden er sendt i Sygdom 3.B");
    expect(windowText(card)).toContain(after("beskeden er sendt"));
    expect(texts(card, "dialog .alert")).toEqual([]);
  });
});

describe("its own change on its way, as Aula Connect lists it", () => {
  const OWN_CHANGES = [
    { change: "the report", command: "sick/report", writes: false, undoes: false },
    { change: "the message", command: "thread/reply", writes: true, undoes: false },
    { change: "the report's taking back", command: "sick/undo", writes: false, undoes: true },
  ] as const;

  it.each(
    OWN_CHANGES.flatMap((own) =>
      (["sending", "unknown"] as const).map((status) => ({ ...own, status })),
    ),
  )(
    "shows $change it is sending only as being sent, not as another change listed $status",
    async ({ command, writes, undoes, status }) => {
      let answer: (value: unknown) => void = () => undefined;
      const pending = (): Promise<unknown> =>
        new Promise((resolve) => {
          answer = resolve;
        });
      // A child opened reported sick already is taken back from the window's first step.
      const { card, hass } = await mountSick("thu-1000", {
        today: day({ sick_today: undoes }),
        config: { sick_write: writes },
        commands: commands({ [`aula_connect/${command}`]: pending }),
      });
      await choose(card, "Ida");
      if (undoes) find(card, "dialog .done-line .text-button", "Fortryd sygemeldingen").click();
      else find(card, PRIMARY, writes ? "Meld syg i dag og send besked" : "Meld syg i dag").click();
      await settled(card);
      const key = present(
        hass.requests.findLast((each) => each.type === `aula_connect/${command}`),
      );
      hass.connection.unsettled.push({
        ...listed({ id: "u-own", command, status }),
        children: writes ? [] : [IDA.child_id],
        about: { from: null, to: null, ...(writes ? { thread_id: 501 } : {}) },
        fingerprint: String(key.request),
      });
      hass.connection.listUnsettled();
      await settled(card);
      expect(windowText(card)).toContain("Sender til Aula…");
      expect(windowText(card)).not.toContain("På vej til Aula");
      expect(windowText(card)).not.toContain("Det kan ikke ses");
      expect(windowText(card)).not.toContain("Tjek igen");
      answer(writes ? { read: true } : { route: "aula" });
      await settled(card);
    },
  );
});
