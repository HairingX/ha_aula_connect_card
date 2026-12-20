import { describe, expect, it, vi } from "vitest";

import { addDays } from "../../src/core/dates.ts";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { toggleChild } from "../../src/core/selection.ts";
import { wsError } from "../fake-hass.ts";
import { OPENING_HOURS } from "../fixtures/family.ts";
import { listed } from "../fixtures/listed.ts";
import { all, unmountAll, type Card } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { find, root, settled, tap, texts, windowText } from "./family-helpers.ts";
import {
  allowing,
  choose,
  commands,
  FRIDAY,
  lines,
  pickName,
  presence,
  row,
  save,
  sent,
  snack,
  TODAY,
  usePresenceTests,
  write,
} from "./presence-helpers.ts";

usePresenceTests();

// The Wednesday Coming and going cannot plan, the institutions closed.
const CLOSED = "2026-11-04";

describe("Komme/gå's tabs", () => {
  it("are Tider, Fravær and Henteansvarlige, moved between by the arrow keys", async () => {
    const { card } = await presence();
    expect(texts(card, '[role="tab"]')).toEqual(["Tider", "Fravær", "Henteansvarlige"]);
    expect(all(card, '[role="tab"]').map((tab) => tab.getAttribute("aria-selected"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    for (const tab of all(card, '[role="tab"]')) {
      const panel = tab.getAttribute("aria-controls");
      if (panel !== null) expect(root(card).querySelector(`#${panel}`)).not.toBeNull();
    }
    expect(find(card, '[role="tab"][aria-selected="true"]').getAttribute("aria-controls")).toBe(
      "kg-panel-times",
    );
    const key = async (name: string): Promise<void> => {
      const selected = find(card, '[role="tab"][aria-selected="true"]');
      selected.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
      await settled(card);
    };
    await key("ArrowLeft");
    expect(find(card, '[role="tab"][aria-selected="true"]').textContent).toContain(
      "Henteansvarlige",
    );
    expect(root(card).activeElement?.id).toBe("kg-tab-pickup");
    await key("ArrowRight");
    expect(find(card, '[role="tab"][aria-selected="true"]').id).toBe("kg-tab-times");
    await key("End");
    expect(find(card, '[role="tab"][aria-selected="true"]').id).toBe("kg-tab-pickup");
    await key("Home");
    expect(find(card, '[role="tab"][aria-selected="true"]').id).toBe("kg-tab-times");
    await key("a");
    expect(find(card, '[role="tab"][aria-selected="true"]').id).toBe("kg-tab-times");
    expect(
      find(card, '[role="tabpanel"]', undefined, HTMLElement).getAttribute("aria-labelledby"),
    ).toBe("kg-tab-times");
  });

  it("leave Fravær out where both its parts are, and show Tider for an address it would have", async () => {
    history.replaceState(null, "", "/aula/presence?aula=sick");
    const { card } = await presence({ config: { sick: false, vacation: false } });
    expect(texts(card, '[role="tab"]')).toEqual(["Tider", "Henteansvarlige"]);
    expect(all(card, ".kg-tider")).toHaveLength(1);
  });
});

describe("Tider", () => {
  it("shows the day that matters, each child's times, the hours and the days coming", async () => {
    const { card } = await presence();
    expect(texts(card, ".kg-segment")).toEqual(["I dag", "I morgen"]);
    expect(texts(card, ".kg-day")).toEqual(["Torsdag 29. oktober"]);
    expect(texts(card, ".kg-tider > .kg-hours")).toEqual(["Åbent 06.30–17.00"]);
    expect(lines(card)).toEqual([
      "Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17. dec.",
      "Ingen tider",
    ]);
    expect(find(card, row(1001, TODAY)).getAttribute("aria-label")).toBe(
      "Ida: Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17.\u00a0dec.",
    );
    expect(texts(card, ".kg-tider > .kg-edit .kg-edit-all")).toEqual(["Ret for alle i dag"]);
    expect(texts(card, ".kg-coming .kg-more-sum")).toEqual(["Fra fredag 30. oktober"]);
    expect(texts(card, ".kg-week-head")).toEqual(["Uge 44 30. oktober"]);
    expect(texts(card, ".kg-coming-day .kg-edit-all")).toEqual(["Ret dagen for alle"]);
    expect(texts(card, ".kg-more-weeks")).toEqual(["Vis uge 45"]);
  });

  it("switches to the next school day, and back", async () => {
    const { card } = await presence();
    await tap(card, ".kg-segment", "I morgen");
    expect(texts(card, ".kg-day")).toEqual(["Fredag 30. oktober"]);
    expect(texts(card, ".kg-tider > .kg-hours")).toEqual(["Åbent 06.30–16.00"]);
    expect(lines(card)[0]).toBe(
      "Kommer 08.15 · Selvbestemmer 14.00–15.00 · Fritidsaktivitet 13.00–14.00",
    );
    expect(texts(card, ".kg-coming .kg-more-sum")).toEqual(["Fra mandag 2. november"]);
    await tap(card, ".kg-segment", "I dag");
    expect(texts(card, ".kg-day")).toEqual(["Torsdag 29. oktober"]);
  });

  it("shows the next school day once the last child has left, and Monday on a weekend", async () => {
    const { card } = await presence({ clock: "2026-10-29T17:10:00+01:00" });
    expect(texts(card, ".kg-day")).toEqual(["Fredag 30. oktober"]);
    expect(find(card, ".kg-segment", "I morgen").getAttribute("aria-pressed")).toBe("true");
    unmountAll();
    forget();
    const { card: friday } = await presence({ clock: "2026-10-30T09:00:00+01:00" });
    expect(texts(friday, ".kg-segment")).toEqual(["I dag", "Mandag"]);
    unmountAll();
    forget();
    const { card: weekend } = await presence({ clock: "2026-10-31T10:00:00+01:00" });
    expect(all(weekend, ".kg-segment")).toHaveLength(0);
    expect(texts(weekend, ".kg-weekend")).toEqual(["Weekend – viser mandag"]);
    expect(texts(weekend, ".kg-day")).toEqual(["Mandag 2. november"]);
  });

  it("unfolds the days coming a week at a time, reading the weeks beyond the next apart", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) =>
          message.start === "2026-11-16" ? undefined : plansOf(message),
      }),
    });
    await tap(card, ".kg-more-weeks");
    expect(texts(card, ".kg-week-head")).toEqual(["Uge 44 30. oktober", "Uge 45 2.–6. november"]);
    expect(texts(card, ".kg-coming-day h5")).toContain("Onsdag 4. november");
    const closed = all(card, ".kg-coming-day").find((day) =>
      day.textContent.includes("Onsdag 4.\u00a0november"),
    );
    expect(closed?.textContent.replace(/\s+/g, " ")).toContain("Lukket Dagen kan ikke planlægges.");
    await tap(card, ".kg-more-weeks");
    expect(texts(card, ".kg-week-head")).toHaveLength(3);
    expect(texts(card, ".kg-more-weeks")).toEqual(["Vis uge 47"]);
    await tap(card, ".kg-more-weeks");
    expect(texts(card, ".kg-coming-day .window-note")).toContain("Henter tider fra Aula…");
    expect(
      hass.connection.subscriptions
        .filter((item) => item.message.type === "aula_connect/plan/subscribe")
        .map((item) => item.message.start),
    ).toContain("2026-11-09");
  });

  it("names a closed day by the institution's closed days, and the hours where children's differ", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/opening_hours/get": (message) =>
          message.child_id === 1001
            ? {
                ...OPENING_HOURS,
                closed_days: [{ name: "Planlægningsdag", start: CLOSED, end: addDays(CLOSED, 1) }],
              }
            : {
                ...OPENING_HOURS,
                days: OPENING_HOURS.days.map((day) =>
                  day.date === "2026-11-02" ? { ...day, open: "07:00", close: "16:30" } : day,
                ),
              },
      }),
    });
    await tap(card, ".kg-more-weeks");
    const closed = all(card, ".kg-coming-day").find((day) =>
      day.textContent.includes("Onsdag 4.\u00a0november"),
    );
    expect(
      closed
        ?.querySelector("p")
        ?.textContent.replace(/\u2060/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    ).toBe("Lukket – Planlægningsdag");
    expect(texts(card, ".kg-coming-day .kg-hours")).toEqual([
      "Åbent: Ida 06.30–17.00 · Oskar 07.00–16.30",
    ]);
  });

  it("waits for the times, and offers them again where Aula Connect would not give them", async () => {
    const { card } = await presence({
      commands: commands({ "aula_connect/plan/subscribe": () => undefined }),
    });
    expect(texts(card, ".kg-tider .window-note")).toEqual(["Henter tider fra Aula…"]);
    expect(all(card, ".kg-coming")).toHaveLength(0);
    unmountAll();
    forget();
    let asked = 0;
    const { card: refused } = await presence({
      setup: (fake) => {
        fake.connection.feeds = {
          "aula_connect/plan/subscribe": () => {
            asked += 1;
            throw wsError("not_found", "Child not found", "child_not_found");
          },
        };
      },
    });
    expect(texts(refused, ".kg-error")).toEqual(["Tiderne kunne ikke hentes fra Aula."]);
    const before = asked;
    await tap(refused, ".kg-retry");
    expect(asked).toBeGreaterThan(before);
  });

  it("shows a day that may not be planned as a line, saying why", async () => {
    const { card } = await presence({ children: allowing(["sick_reports"]) });
    expect(all(card, ".kg-tider button.kg-row")).toHaveLength(0);
    expect(all(card, ".kg-edit-all")).toHaveLength(0);
    unmountAll();
    forget();
    const { card: custody } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const plans = plansOf(message);
          const days = plans.days as Record<string, unknown>[];
          return {
            ...plans,
            custody: false,
            days: days.map((day) => ({ ...day, locked: day.locked ?? "no_custody" })),
          };
        },
      }),
    });
    expect(all(custody, ".kg-tider button.kg-row")).toHaveLength(0);
    expect(texts(custody, ".kg-tider > .kg-rows .kg-row-line")).toEqual([
      "Ingen forældremyndighed",
      "Ingen forældremyndighed",
    ]);
    expect(all(custody, ".kg-tider > .kg-edit")).toHaveLength(0);
    unmountAll();
    forget();
    const { card: away } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const answer = plansOf(message);
          const days = answer.days as Record<string, unknown>[];
          return message.child_id === 1001
            ? {
                ...answer,
                days: days.map((day) =>
                  day.date === FRIDAY ? { ...day, locked: "vacation" } : day,
                ),
              }
            : answer;
        },
      }),
    });
    expect(texts(away, `.kg-coming-day li.kg-row`)).toEqual([
      "I Ida Ferie/fri Kan ikke planlægges.",
    ]);
    unmountAll();
    forget();
    const { card: noCustody } = await presence({
      commands: commands({
        "aula_connect/plan/subscribe": (message) => {
          const answer = plansOf(message);
          const days = answer.days as Record<string, unknown>[];
          return message.child_id === 1001
            ? {
                ...answer,
                days: days.map((day) =>
                  day.date === FRIDAY ? { ...day, locked: "no_custody" } : day,
                ),
              }
            : answer;
        },
      }),
    });
    expect(texts(noCustody, `.kg-coming-day li.kg-row`)).toEqual([
      "I Ida Ingen forældremyndighed Kan ikke planlægges.",
    ]);
  });

  it("leaves out the children the bar hides, and says so where it hides all", async () => {
    toggleChild(1002, [1001, 1002]);
    const { card } = await presence();
    expect(texts(card, ".kg-tider > .kg-rows .kg-row-name")).toEqual(["Ida"]);
    expect(texts(card, ".kg-tider > .kg-edit .kg-edit-all")).toEqual(["Ret i dag"]);
    unmountAll();
    forget();
    const { card: none } = await presence({ config: { children: [1002] } });
    expect(texts(none, ".kg-panel .window-note")).toEqual([
      "Alle kortets børn er slået fra i børnebjælken.",
    ]);
  });
});

describe("the sheet", () => {
  it("opens a child's day, saves what changed, says so, and closes with the day lit up", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    expect(windowText(card)).toContain("Ret tider I dag, torsdag 29. oktober");
    expect(texts(card, 'dialog .face-choice[aria-pressed="true"]')).toEqual(["IIda"]);
    expect(texts(card, "#kg-meta")).toEqual(["I dag, torsdag 29. oktober"]);
    expect(texts(card, "dialog .kg-scope-toggle")).toEqual(["I dag"]);
    expect(texts(card, "#kg-save-note")).toEqual(["Intet er ændret endnu."]);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).toBe("true");
    await tap(card, "dialog .kg-save");
    expect(sent(hass, "plan/save")).toEqual([]);
    await choose(card, "Send hjem");
    expect(texts(card, "dialog label[for=kg-exit]")).toEqual(["Sendes hjem kl."]);
    await write(card, "#kg-exit", "15:00");
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("15.00");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem for Ida i dag"]);
    await save(card);
    expect(sent(hass, "plan/save")).toEqual([
      {
        type: "aula_connect/plan/save",
        entry_id: "entry-a",
        child_id: 1001,
        date: TODAY,
        exit_type: "send_home",
        entry: "08:00",
        exit: "15:00",
        exit_with: null,
        self_decider_start: null,
        self_decider_end: null,
        comment: "Tager cyklen med",
        spare_time: null,
        repeat: "never",
        repeat_end: null,
        scope: "day",
      },
    ]);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(snack(card)).toBe("Gemt for Ida i dag.");
    await tap(card, "dialog .kg-done");
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(find(card, row(1001, TODAY)).classList.contains("lit")).toBe(true);
    await vi.advanceTimersByTimeAsync(6_000);
    await settled(card);
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
  });

  it("changes the day for all, each keeping what they had where nothing is chosen", async () => {
    const { card, hass } = await presence();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    expect(texts(card, 'dialog .face-choice[aria-pressed="true"]')).toEqual(["IIda", "OOskar"]);
    expect(texts(card, "dialog label[for=kg-type]")).toEqual(["Sådan kommer de hjem"]);
    expect(texts(card, "#kg-type option:disabled")).toEqual([
      "Vælg",
      "Selvbestemmer (Tilbydes ikke for Oskar)",
      "Gå hjem med (Tilbydes ikke for Oskar)",
    ]);
    expect(texts(card, "#kg-type-help")).toEqual([
      "Før: Ida – Hentes af · Oskar – ingen. Intet valgt: hver beholder sin.",
    ]);
    expect(texts(card, "#kg-entry-notes")).toEqual([
      "Før: Ida – 08.00 · Oskar – ingen. Tomt felt: hver beholder sin.",
    ]);
    expect(texts(card, "dialog .kg-times-help")).toEqual([
      "Åbent 06.30–17.00. Vælg, hvordan dagen slutter, for at sætte tiden for den.",
    ]);
    await choose(card, "Hentes af");
    expect(texts(card, "dialog label[for=kg-exit]")).toEqual(["Hentes kl. kun Ida"]);
    expect(texts(card, "#kg-exit-notes")).toEqual([
      "Oskars institution sætter selv, hvornår barnet går.",
    ]);
    expect(texts(card, "dialog .kg-times-help")).toEqual(["Åbent 06.30–17.00."]);
    await tap(card, "dialog .kg-option", "Mormor Grethe");
    expect(find(card, "#kg-who", undefined, HTMLInputElement).value).toBe("Mormor Grethe");
    await write(card, "#kg-entry", "08:00");
    expect(texts(card, "#kg-entry-notes")[0]).toContain("Samme for Ida og Oskar");
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem for Ida og Oskar i dag"]);
    await save(card);
    expect(
      sent(hass, "plan/save").map(({ child_id, exit_type, entry, exit, exit_with }) => ({
        child_id,
        exit_type,
        entry,
        exit,
        exit_with,
      })),
    ).toEqual([
      {
        child_id: 1001,
        exit_type: "picked_up_by",
        entry: "08:00",
        exit: "15:30",
        exit_with: "Mormor Grethe",
      },
      {
        child_id: 1002,
        exit_type: "picked_up_by",
        entry: "08:00",
        exit: null,
        exit_with: "Mormor Grethe",
      },
    ]);
    expect(snack(card)).toBe("Gemt for Ida og Oskar i dag.");
  });
});

/** Opens Ida's today, sends her home at 15.00 and saves. */
async function sendIdaHome(card: Card): Promise<void> {
  await tap(card, row(1001, TODAY));
  await choose(card, "Send hjem");
  await write(card, "#kg-exit", "15:00");
  await save(card);
}

describe("who_is_shown_from_person, in what was written", () => {
  it("says a guardian chosen by what they are, in the receipt and in a save not sent", async () => {
    let fail = false;
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          if (fail) throw wsError("home_assistant_error", "Aula is down");
          return { after_error: false };
        },
      }),
    });
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:00");
    await save(card);
    expect(texts(card, "dialog .kg-receipt-list li")).toEqual([
      "I Ida i dag Kommer 08.00 · Hentes 15.00 af Mor",
    ]);
    await tap(card, "dialog .detail-close");
    fail = true;
    await tap(card, row(1001, FRIDAY));
    await choose(card, "Hentes af");
    await pickName(card, "Lise Testesen");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await tap(card, "dialog .detail-close");
    expect(texts(card, `${row(1001, FRIDAY)} .kg-row-line`).join(" ")).toContain(
      "Hentes 15.00 af Mor",
    );
  });
});

describe("a day not saved", () => {
  it("stays in the sheet, then in the snackbar on every tab, and is offered again", async () => {
    let fail = true;
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          if (fail) throw wsError("home_assistant_error", "Aula is down");
          return { after_error: false };
        },
      }),
    });
    await sendIdaHome(card);
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Ikke gemt for Ida: Aula kunne ikke nås, så Idas tider blev ikke sendt.",
    ]);
    expect(texts(card, "dialog .kg-save")).toEqual(["Gem igen for Ida i dag"]);
    await tap(card, "dialog .detail-close");
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(snack(card)).toBe("Ikke gemt for Ida i dag");
    expect(texts(card, ".kg-snackbar button")).toEqual(["Vis", "Luk"]);
    const marked = find(card, row(1001, TODAY));
    expect(marked.classList.contains("marked")).toBe(true);
    expect(texts(card, `${row(1001, TODAY)} .kg-row-line`)).toEqual([
      "I Aula nu: Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17. dec. Ikke gemt: Kommer 08.00 · Sendes hjem 15.00 – tryk for at åbne",
    ]);
    await tap(card, "#kg-tab-pickup");
    expect(snack(card)).toBe("Ikke gemt for Ida i dag");
    await tap(card, ".kg-snack-show");
    expect(find(card, '[role="tab"][aria-selected="true"]').id).toBe("kg-tab-times");
    expect(root(card).activeElement?.getAttribute("data-row")).toBe("1001|2026-10-29");
    await tap(card, ".kg-snack-close");
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
    expect(find(card, row(1001, TODAY)).classList.contains("marked")).toBe(true);
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-banner")).toEqual([
      "Idas tider i dag er ikke gemt. Arket viser det, du skrev.",
    ]);
    expect(find(card, "#kg-exit", undefined, HTMLInputElement).value).toBe("15.00");
    fail = false;
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(2);
    expect(find(card, row(1001, TODAY)).classList.contains("marked")).toBe(false);
  });

  it("is discarded on a tap, keeping what Aula has", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError("home_assistant_error", "Aula is down");
        },
      }),
    });
    await sendIdaHome(card);
    await tap(card, "dialog .kg-discard-open");
    expect(texts(card, "dialog .kg-confirm .detail-title")).toEqual([
      "Kassér det, du skrev for Ida?",
    ]);
    expect(texts(card, "#kg-confirm-text")).toEqual([
      "Idas tider i dag beholder det, Aula har: Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17. dec.",
    ]);
    await tap(card, "dialog .kg-keep");
    expect(all(card, "dialog .kg-confirm")).toHaveLength(0);
    await tap(card, "dialog .kg-discard-open");
    await tap(card, "dialog .kg-discard");
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(find(card, row(1001, TODAY)).classList.contains("marked")).toBe(false);
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
  });

  it("asks before closing what no save has tried, and keeps it on a tap", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await tap(card, "dialog .detail-close");
    expect(texts(card, "dialog .kg-confirm .detail-title")).toEqual(["Kassér ændringer?"]);
    expect(texts(card, "#kg-confirm-text")).toEqual(["Dine ændringer for Ida i dag er ikke gemt."]);
    await tap(card, "dialog .kg-keep");
    expect(windowText(card)).toContain("Ret tider");
    await tap(card, "dialog .detail-close");
    await tap(card, "dialog .kg-discard");
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(sent(hass, "plan/save")).toEqual([]);
    expect(all(card, ".kg-snackbar")).toHaveLength(0);
  });

  it("says where Aula refused it or the institution's hours changed", async () => {
    const refusal: { code: string; key?: string } = { code: "not_allowed" };
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw wsError(refusal.code, "No", refusal.key);
        },
      }),
    });
    await sendIdaHome(card);
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Aula afviste Idas tider. Ret dem, eller prøv i Aula.",
    ]);
    expect(texts(card, "#kg-save-note")).toEqual(["Ret Idas tider for at gemme igen."]);
    refusal.code = "service_validation_error";
    refusal.key = "plan_outside_hours";
    await write(card, "#kg-exit", "14:00");
    const asked = sent(hass, "opening_hours/get").length;
    await save(card);
    expect(texts(card, "dialog .kg-result")).toEqual([
      "Ikke gemt for Ida: Idas institution har nu åbent 06.30–17.00 torsdag 29. okt.",
    ]);
    expect(sent(hass, "opening_hours/get").length).toBeGreaterThan(asked);
  });
});

describe("a day not confirmed", () => {
  it("is read back by its listed change from the sheet, then from its day's sheet once closed, sending nothing", async () => {
    const results = ["not_done", "unknown", "done"];
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw Object.assign(wsError("outcome_unknown", "No answer"), {
            translation_placeholders: { unsettled_id: "u-own" },
          });
        },
        "aula_connect/unsettled/check": () => ({ result: results.shift() }),
      }),
    });
    await sendIdaHome(card);
    expect(texts(card, "dialog .kg-result .alert")).toEqual([
      "Aula svarede ikke for Ida, så det kan ikke ses, om Idas tider i dag blev gemt.",
    ]);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(texts(card, "dialog .kg-result p")[0]).toBe(
      "Idas tider er ikke gemt. Aula har dagen, som den var.",
    );
    // Aula Connect lists a change settled only for a minute.
    hass.connection.unsettled.length = 0;
    hass.connection.listUnsettled();
    await save(card);
    await tap(card, "dialog .detail-close");
    expect(all(card, ".kg-snack")).toHaveLength(0);
    expect(find(card, row(1001, TODAY)).getAttribute("aria-label")).toContain("tryk for at åbne");
    expect(all(card, `${row(1001, TODAY)} .kg-row-mark`)).toHaveLength(1);
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(all(card, "dialog .check-again button")).toHaveLength(0);
    expect(sent(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });
});

describe("a save Aula Connect refused before sending it", () => {
  async function refused(
    code: string,
    key?: string,
    named?: Record<string, string>,
  ): Promise<string> {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          const error = wsError(code, "Refused") as Error & {
            translation_key?: string;
            translation_placeholders?: Record<string, string>;
          };
          if (key) error.translation_key = key;
          if (named) error.translation_placeholders = named;
          throw error;
        },
      }),
    });
    // The change a refusal names is one Aula Connect lists.
    if (named?.unsettled_id !== undefined) {
      hass.connection.unsettled.push(
        listed({ id: named.unsettled_id, command: "plan/save", children: [1001] }),
      );
      hass.connection.listUnsettled();
    }
    await tap(card, row(1001, TODAY));
    await write(card, "#kg-exit", "15:10");
    await save(card);
    return texts(card, "dialog .kg-result").join(" ");
  }

  it("says the same change was sent before where it is not settled", async () => {
    expect(await refused("unsettled", undefined, { unsettled_id: "u-9", same: "true" })).toContain(
      "Den samme ændring er sendt før, og det kan endnu ikke ses, om den gik igennem.",
    );
  });

  it("says Aula Connect could not note it, and offers it again, where it was not written", async () => {
    expect(await refused("not_sent", "not_written")).toContain(
      "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen.",
    );
  });
});
