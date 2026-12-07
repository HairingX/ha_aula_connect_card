import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { lostCommand, present, wsError } from "../fake-hass.ts";
import { recordsFor } from "../../src/ui/records.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { listed } from "../fixtures/listed.ts";
import { all } from "../fixtures/mount.ts";
import { plansOf } from "../fixtures/plans.ts";
import { find, root, settled, tap, texts } from "./family-helpers.ts";
import {
  choose,
  commands,
  pickName,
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
  return Object.assign(wsError("unknown", "No answer"), {
    translation_placeholders: { unsettled_id: "u-own" },
  });
}

// Both children with Ida's weekly series, so that each has one to delete.
const BOTH_SERIES: Commands = {
  "aula_connect/plans/subscribe": (message) => plansOf({ ...message, child_id: 1001 }),
};

function deleteIdas(): ReturnType<typeof presence> {
  return presence({
    commands: commands({
      ...BOTH_SERIES,
      "aula_connect/plan/delete_repeat": () => {
        throw unknownListed();
      },
      "aula_connect/check": () => ({ result: "done" }),
    }),
  });
}

describe("a series delete that may have gone, left for the sheet", () => {
  it("is said with its Tjek igen at its child, and offers no other child's delete meanwhile", async () => {
    const { card } = await deleteIdas();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await tap(card, 'dialog .kg-scope-open[data-scope="1001"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await tap(card, "dialog .kg-head .detail-close");
    expect(texts(card, "dialog .kg-scope .alert")).toEqual([
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
    expect(texts(card, "dialog .kg-scope .check-again button")).toEqual(["Tjek igen"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(root(card).activeElement?.textContent.trim()).toBe("Tjek igen");
    await tap(card, 'dialog .kg-scope-open[data-scope="1002"]');
    expect(all(card, "dialog .kg-delete-open")).toHaveLength(0);
  });

  it("is said in the results once its child is not chosen, and deleted once found done", async () => {
    const { card, hass } = await deleteIdas();
    await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
    await tap(card, 'dialog .kg-scope-open[data-scope="1001"]');
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await settled(card);
    await tap(card, "dialog .kg-head .detail-close");
    await tap(card, "dialog .kg-for .face-choice", "Ida");
    expect(texts(card, "dialog .kg-delete-result .alert")).toEqual([
      "Det kan ikke ses, om Idas gentagelse blev slettet. Aula svarede ikke.",
    ]);
    await tap(card, "dialog .kg-delete-result .check-again button");
    await settled(card);
    expect(sent(hass, "check")).toEqual([{ type: "aula_connect/check", unsettled_id: "u-own" }]);
    expect(snack(card)).toContain("Idas gentagelse er slettet");
    expect(all(card, "dialog .kg-delete-result")).toHaveLength(0);
  });

  it("is said on its way at its child while it is sent", async () => {
    let release: (answer: unknown) => void = () => undefined;
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/delete_repeat": () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await tap(card, "dialog .kg-scope-open");
    await tap(card, "dialog .kg-delete-open");
    await tap(card, "dialog .kg-delete");
    await tap(card, "dialog .kg-head .detail-close");
    expect(texts(card, "dialog .kg-scope .window-note")).toEqual(["Sletter Idas gentagelse …"]);
    release({ deleted: true });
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
        "aula_connect/request": () => ({ status: "unknown" }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15");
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

  it("says a name's add was not sent, and offers it again", async () => {
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/add": () => {
          throw lostCommand();
        },
        "aula_connect/request": () => ({ status: "unknown" }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await pickName(card, "Faster Ruth");
    await save(card);
    await settled(card);
    expect(texts(card, "dialog .kg-held")).toEqual([NOT_READY]);
    expect(find(card, "dialog .kg-save").getAttribute("aria-disabled")).toBe("false");
    expect(sent(hass, "pickup/add")).toHaveLength(1);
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
    await write(card, "#kg-exit", "15");
    await save(card);
    expect(recordsFor(hass.connection).get(IDA, TODAY)).toBeUndefined();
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

describe("a save whose answer the connection lost", () => {
  it("is said saved, with no error of Aula's, once Aula Connect finds it done", async () => {
    const { card } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw lostCommand();
        },
        "aula_connect/check": () => ({ result: "done" }),
      }),
    });
    await tap(card, row(1001, TODAY));
    await choose(card, "Send hjem");
    await write(card, "#kg-exit", "15");
    await save(card);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(all(card, "dialog[open]")).toHaveLength(0);
    expect(snack(card)).toBe("Gemt for Ida i dag.");
  });

  it("is kept with its day once another change it clashed with is settled", async () => {
    const { card, hass } = await presence({
      commands: commands({
        "aula_connect/plan/save": () => {
          throw lostCommand();
        },
        "aula_connect/request": () => ({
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
    await write(card, "#kg-exit", "15");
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
