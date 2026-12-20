import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { lostCommand, present, wsError } from "../fake-hass.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { listed } from "../fixtures/listed.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { find, root, settled, tap, texts, windowText } from "./family-helpers.ts";
import { valuesOf } from "../../src/model/presence.ts";
import {
  choose,
  commands,
  FRIDAY,
  lines,
  presence,
  row,
  save,
  sent,
  snack,
  TODAY,
  usePresenceTests,
  write,
  type Commands,
} from "./presence-helpers.ts";

usePresenceTests();

const IDA = present(CHILDREN[0]);

// An answer that cannot tell whether the change went, naming the change Aula Connect lists.
function unknownListed(): Error {
  return Object.assign(wsError("outcome_unknown", "No answer"), {
    translation_placeholders: { unsettled_id: "u-own" },
  });
}

// Both children with Ida's weekly series, so that each has one to delete.
const BOTH_SERIES: Commands = {
  "aula_connect/plan/subscribe": (message) => plansOf({ ...message, child_id: 1001 }),
};

function deleteIdas(): ReturnType<typeof presence> {
  return presence({
    commands: commands({
      ...BOTH_SERIES,
      "aula_connect/plan/repeat/delete": () => {
        throw unknownListed();
      },
      "aula_connect/unsettled/check": () => ({ result: "done" }),
    }),
  });
}

describe("a series delete that may have gone, left for the sheet", () => {
  it("is said with its Tjek igen at its child, and offers no other child's delete meanwhile", async () => {
    const { card } = await deleteIdas();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await tap(card, "dialog .kg-head .detail-back");
    expect(texts(card, "dialog .kg-scope .alert")).toEqual([
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
    expect(texts(card, "dialog .kg-scope .check-again button")).toEqual(["Tjek igen"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.textContent.trim()).toBe("Tjek igen");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    expect(all(card, "dialog .kg-repeat")).toHaveLength(1);
    expect(all(card, "dialog .kg-delete-open")).toHaveLength(0);
  });

  it("stays said at its child once the day alone is chosen again", async () => {
    const { card } = await deleteIdas();
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await tap(card, "dialog .kg-head .detail-back");
    await tap(card, "dialog .kg-scope-toggle");
    expect(texts(card, "#kg-meta")).toEqual(["I dag, torsdag 29. oktober"]);
    expect(texts(card, "dialog .kg-scope .alert")).toEqual([
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
    expect(texts(card, "dialog .kg-scope-toggle")).toEqual(["I dag"]);
    expect(find(card, "dialog .kg-scope-toggle").disabled).toBe(true);
  });

  it("is said in the results once its child is not chosen, and deleted once found done", async () => {
    const { card, hass } = await deleteIdas();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await tap(card, "dialog .kg-head .detail-back");
    await tap(card, "dialog .kg-for .face-choice", "Ida");
    expect(texts(card, "dialog .kg-delete-result .alert")).toEqual([
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
    await tap(card, "dialog .kg-delete-result .check-again button");
    await settled(card);
    expect(sent(hass, "unsettled/check")).toEqual([
      { type: "aula_connect/unsettled/check", unsettled_id: "u-own" },
    ]);
    expect(snack(card)).toContain("Idas gentagelse er slettet");
    expect(all(card, "dialog .kg-delete-result")).toHaveLength(0);
  });

  it("is said on its way at its child while it is sent", async () => {
    let release: (answer: unknown) => void = () => undefined;
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/repeat/delete": () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await tap(card, "dialog .kg-head .detail-back");
    expect(texts(card, "dialog .kg-scope .window-note")).toEqual(["Sletter Idas gentagelse …"]);
    release({ after_error: false });
    await settled(card);
    await settled(card);
    expect(snack(card)).toContain("Idas gentagelse er slettet");
  });
});

const NOT_READY = "Ændringen nåede ikke frem til Aula Connect, så intet blev sendt. Prøv igen.";

describe("a change of the sheet Aula Connect never had", () => {
  it("keeps a save as not saved, saying nothing was sent, and offers it again", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => ({ status: "not_sent" }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await settled(card);
    expect(texts(card, "dialog .kg-result p")).toEqual([NOT_READY]);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({
      status: "notSent",
      reason: "notReady",
    });
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });
});

describe("a save refused as another change of the day clashes with it", () => {
  it("is held, following that change, and offered again once it is listed no more", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw Object.assign(wsError("unsettled", "Another change is not settled"), {
            translation_placeholders: { unsettled_id: "u-9", same: "false" },
          });
        },
      }),
    });
    hass.connection.unsettled.push(
      listed({
        id: "u-9",
        command: "plan/save",
        children: [1001],
        about: { from: TODAY, to: TODAY, repeat: "never" },
      }),
    );
    hass.connection.listUnsettled();
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "unsure" });
    expect(texts(card, "dialog .kg-held .check-again button")).toEqual(["Tjek igen"]);
    hass.connection.unsettled.length = 0;
    hass.connection.listUnsettled();
    await settled(card);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "notSent" });
    expect(texts(card, "dialog .kg-result p")).toEqual([
      "Ikke gemt for Ida: Idas tider blev ikke sendt.",
    ]);
  });
});

describe("a save naming who collects, refused as a change of that name is not settled", () => {
  it("is held, showing that change, and offered again once it is settled", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw Object.assign(wsError("unsettled", "Another change is not settled"), {
            translation_placeholders: { unsettled_id: "u-name", same: "false" },
          });
        },
      }),
    });
    hass.connection.unsettled.push(
      listed({ id: "u-name", command: "pickup/delete", children: [1001], title: "Mormor Grethe" }),
    );
    hass.connection.listUnsettled();
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-option", "Mormor Grethe");
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(1);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "unsure" });
    expect(texts(card, "dialog .kg-held .check-again button")).toEqual(["Tjek igen"]);
    expect(texts(card, "dialog .kg-foot").join(" ")).toContain(
      "Mormor Grethe slettet som henteansvarlig for Ida",
    );
    hass.connection.unsettled[0] = { ...present(hass.connection.unsettled[0]), status: "done" };
    hass.connection.listUnsettled();
    await settled(card);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "notSent" });
    expect(texts(card, "dialog .kg-result p")).toEqual([
      "Ikke gemt for Ida: Idas tider blev ikke sendt.",
    ]);
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });
});

describe("a save whose answer was lost, the sheet closed", () => {
  let answer: Record<string, unknown> = { status: "preparing" };

  async function lostAndClosed() {
    answer = { status: "preparing" };
    const mounted = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => answer,
      }),
    });
    const { card } = mounted;
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await tap(card, "dialog .kg-head .detail-close");
    return mounted;
  }

  async function answered(card: Card, now: Record<string, unknown>): Promise<void> {
    answer = now;
    await vi.advanceTimersByTimeAsync(1_000);
    await settled(card);
  }

  it("is kept on its day with what was written, asked of Aula Connect until it answers", async () => {
    const { card, hass } = await lostAndClosed();
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "unsure" });
    expect(lines(card)[0]).toBe(
      "I Aula nu: Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17. dec. " +
        "Ikke bekræftet: Kommer 08.00 · Sendes hjem 15.00 – tryk for at åbne",
    );
    expect(snack(card)).toBe("Ikke bekræftet for Ida i dag");
    expect(texts(card, ".kg-tider > .kg-edit .kg-edit-all")).toEqual(["Ret for Oskar i dag"]);
    const asked = sent(hass, "request/get").length;
    await answered(card, { status: "preparing" });
    expect(sent(hass, "request/get").length).toBeGreaterThan(asked);
  });

  it("is kept as not saved, and offered again, where Aula Connect never had it", async () => {
    const { card, hass } = await lostAndClosed();
    await answered(card, { status: "not_sent" });
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({
      status: "notSent",
      reason: "notReady",
    });
    expect(lines(card)[0]).toBe(
      "I Aula nu: Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17. dec. " +
        "Ikke gemt: Kommer 08.00 · Sendes hjem 15.00 – tryk for at åbne",
    );
    await tap(card, row(1001, TODAY));
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });

  it("is kept as not confirmed, saying to look in Aula, and offered again, where Aula Connect has forgotten it", async () => {
    const { card, hass } = await lostAndClosed();
    await answered(card, { status: "forgotten" });
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "forgotten" });
    expect(lines(card)[0]).toBe(
      "I Aula nu: Kommer 08.00 · Hentes 15.30 af Mor · hver uge til 17. dec. " +
        "Ikke bekræftet: Kommer 08.00 · Sendes hjem 15.00 – tryk for at åbne",
    );
    expect(snack(card)).toBe("Ikke bekræftet for Ida i dag");
    await tap(card, row(1001, TODAY));
    expect(texts(card, "dialog .kg-result p")).toEqual([
      "Ikke bekræftet for Ida: det er for længe siden til at se, om Idas tider i dag blev gemt. " +
        "Se efter i Aula, før du gemmer dem igen.",
    ]);
    expect(texts(card, "dialog .check-again button")).toEqual([]);
    await save(card);
    expect(sent(hass, "plan/save")).toHaveLength(2);
  });

  it("is asked with the seconds since its tap, by the wall clock, while it is kept", async () => {
    const { card, hass } = await lostAndClosed();
    vi.setSystemTime(Date.now() + 30 * 60_000);
    await answered(card, { status: "preparing" });
    const ages = sent(hass, "request/get").map((message) => Number(message.age));
    expect(ages[0]).toBeLessThan(60);
    expect(ages.at(-1)).toBeGreaterThanOrEqual(30 * 60);
  });

  it("is kept outside the institution's hours, read again, once Aula Connect answers so", async () => {
    const { card, hass } = await lostAndClosed();
    const asked = sent(hass, "opening_hours/get").length;
    await answered(card, {
      status: "failed",
      error: {
        code: "service_validation_error",
        message: "Not sent: a time is outside the institution's hours, 07:00 to 17:00",
        translation_key: "plan_outside_hours",
        translation_domain: "aula_connect",
        translation_placeholders: { open: "07:00", close: "17:00" },
      },
    });
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "outside" });
    expect(sent(hass, "opening_hours/get").length).toBeGreaterThan(asked);
  });

  it("of a series, forgets the days it covers once found done, saying Aula answered with an error", async () => {
    answer = { status: "preparing" };
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/save": () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => answer,
      }),
    });
    const records = recordsFor(hass.connection);
    records.set({
      child: IDA,
      entry: IDA,
      day: "2026-11-06",
      values: { ...valuesOf(null), type: "send_home", exit: "15:00" },
      scope: undefined,
      status: "notSent",
      progress: undefined,
      hidden: true,
      lost: false,
      lock: undefined,
    });
    await tap(card, ".kg-segment", "I morgen");
    await tap(card, row(1001, FRIDAY));
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await choose(card, "Hver uge");
    await settled(card);
    await save(card);
    await tap(card, "dialog .kg-head .detail-close");
    expect(records.get(IDA, FRIDAY)).toMatchObject({ status: "unsure" });
    await answered(card, { status: "done", result: { after_error: true } });
    expect(records.all(TODAY)).toEqual([]);
    expect(snack(card)).toBe(
      "Gemt for Ida i morgen. Aula svarede med en fejl, men tiderne er gemt.",
    );
  });

  it("is gone, said saved, once Aula Connect answers it was done", async () => {
    const { card, hass } = await lostAndClosed();
    await answered(card, { status: "done", result: { after_error: false } });
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toBeUndefined();
    expect(snack(card)).toBe("Gemt for Ida i dag.");
  });

  it("follows its listed change, kept as not saved once that is found not done", async () => {
    const { card, hass } = await lostAndClosed();
    hass.connection.unsettled.push(
      listed({
        id: "u-own",
        command: "plan/save",
        children: [1001],
        about: { from: TODAY, to: TODAY, repeat: "never" },
      }),
    );
    hass.connection.listUnsettled();
    await answered(card, {
      status: "unsettled",
      unsettled_id: "u-own",
      same: true,
      change: "unknown",
    });
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({ status: "unsure" });
    hass.connection.unsettled[0] = { ...present(hass.connection.unsettled[0]), status: "not_done" };
    hass.connection.listUnsettled();
    await settled(card);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toMatchObject({
      status: "notSent",
      reason: "notDone",
    });
  });
});

describe("a save whose answer the connection lost", () => {
  it("is said saved, with no error of Aula's, once Aula Connect finds it done", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw lostCommand();
        },
        "aula_connect/unsettled/check": () => ({ result: "done" }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(texts(card, "dialog .kg-receipt-title")).toEqual(["Gemt i Aula"]);
    expect(windowText(card)).not.toContain("Aula svarede med en fejl");
    expect(snack(card)).toBe("Gemt for Ida i dag.");
  });

  it("is kept with its day once another change it clashed with is settled", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => ({
          status: "unsettled",
          unsettled_id: "u-9",
          same: false,
          change: "unknown",
        }),
      }),
    });
    hass.connection.unsettled.push(
      listed({
        id: "u-9",
        command: "plan/save",
        children: [1001],
        about: { from: TODAY, to: TODAY },
      }),
    );
    hass.connection.listUnsettled();
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15:00");
    await save(card);
    await settled(card);
    hass.connection.unsettled.length = 0;
    hass.connection.listUnsettled();
    await settled(card);
    expect(texts(card, "dialog .kg-result p")).toEqual([
      "Ikke gemt for Ida: Idas tider blev ikke sendt.",
    ]);
  });
});

describe("a series' delete that went nowhere", () => {
  async function deleteSeries(card: Card): Promise<void> {
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await settled(card);
  }

  it("says Aula Connect never had it, where its answer was lost", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/repeat/delete": () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => ({ status: "not_sent" }),
      }),
    });
    await deleteSeries(card);
    expect(windowText(card)).toContain(NOT_READY);
  });

  it("says to look in Aula where Aula Connect has forgotten it", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/repeat/delete": () => {
          throw lostCommand();
        },
        "aula_connect/request/get": () => ({ status: "forgotten" }),
      }),
    });
    await deleteSeries(card);
    expect(windowText(card)).toContain(
      "Det er for længe siden, så vi kan ikke længere se, om det gik igennem.",
    );
  });

  it("says it was not sent where the connection was down as it was tapped", async () => {
    const { card, hass } = await presence();
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-toggle");
    await tap(card, 'dialog .kg-step-row[data-step="repeat"]');
    await tap(card, "dialog .kg-delete-open");
    hass.connection.connected = false;
    await tap(card, "dialog .kg-delete");
    await settled(card);
    expect(sent(hass, "plan/repeat/delete")).toEqual([]);
    expect(windowText(card)).toContain(
      "Gentagelsen blev ikke slettet: forbindelsen til Home Assistant er afbrudt, så intet blev sendt.",
    );
  });
});
