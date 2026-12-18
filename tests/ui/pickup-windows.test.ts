import { describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { SAY_MS } from "../../src/ui/records.ts";
import { lostCommand, rejectedWith, wsError, type FakeHass } from "../fake-hass.ts";
import { all, type Card } from "../fixtures/mount.ts";
import { IDA_PICKUP, OSKAR_PICKUP, plansOf } from "../fixtures/plans.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";
import { checks, LOST, NOT_DONE_UNANSWERED, outcomes, UNKNOWN } from "./outcome-helpers.ts";
import {
  choose,
  commands,
  presence,
  row,
  sent,
  TODAY,
  usePresenceTests,
  write,
  type Commands,
} from "./presence-helpers.ts";

usePresenceTests();

const RUTH = "Faster Ruth";

async function closeWindow(card: Card): Promise<void> {
  find(card, "dialog", undefined, HTMLElement).dispatchEvent(new Event("close"));
  await settled(card);
}

async function addName(card: Card, name: string): Promise<void> {
  await tap(card, '[data-detail="pickup-add"]');
  await type(card, "dialog .pickup-name", name);
  await tap(card, "dialog .window-actions .filled-button");
  await settled(card);
}

/** Ida's plans listing `others()` as the names the family added, sent again by `push`. */
function idaListing(others: () => { id: number; name: string }[]): {
  plans: Commands[string];
  push: (hass: FakeHass) => void;
} {
  const plans: Commands[string] = (message) => {
    const found = plansOf(message);
    return message.child_id === 1001
      ? { ...found, pickup: { ...IDA_PICKUP, others: others() } }
      : found;
  };
  return {
    plans,
    push: (hass) => {
      for (const subscription of hass.connection.subscriptions)
        if (subscription.message.type === "aula_connect/plan/subscribe")
          subscription.callback(plans(subscription.message));
    },
  };
}

async function pickName(card: Card, name: string): Promise<void> {
  const who = find(card, "#kg-who", undefined, HTMLInputElement);
  who.dispatchEvent(new Event("focus"));
  who.value = name;
  who.dispatchEvent(new Event("input"));
  await settled(card);
  // A name offered is chosen from the list; a new one is taken as it is written.
  const offered = all(card, "dialog .kg-option").find(
    (option) => option.querySelector(".kg-option-label")?.textContent.trim() === name,
  );
  if (offered instanceof HTMLElement) offered.click();
  else who.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await settled(card);
}

describe("a name added, listed by the plans, then deleted in Aula", () => {
  async function listedThenGone(): Promise<{ card: Card; hass: FakeHass }> {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/plan/subscribe": listing.plans }),
    });
    await addName(card, RUTH);
    await closeWindow(card);
    others = [...IDA_PICKUP.others, { id: 777, name: RUTH }];
    listing.push(hass);
    await settled(card);
    others = IDA_PICKUP.others;
    listing.push(hass);
    await settled(card);
    return { card, hass };
  }

  it("is sent again when it is added again", async () => {
    const { card, hass } = await listedThenGone();
    await addName(card, RUTH);
    expect(windowText(card)).toContain(`${RUTH} er tilføjet.`);
    expect(sent(hass, "pickup/create")).toHaveLength(2);
  });

  it("is added again before the times naming it are saved", async () => {
    const { card, hass } = await listedThenGone();
    await tap(card, "#kg-tab-times");
    await tap(card, row(1001, TODAY));
    await pickName(card, RUTH);
    await tap(card, "dialog .kg-save");
    await settled(card);
    await settled(card);
    expect(sent(hass, "pickup/create")).toHaveLength(2);
    expect(sent(hass, "plan/save")).toHaveLength(1);
  });
});

describe("a name deleted, no longer listed, then added again in Aula", () => {
  it("can be deleted again, by its new id", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/subscribe": listing.plans,
        "aula_connect/pickup/delete": () => ({ after_error: false }),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    // Times is shown meanwhile: the plans are followed all the same.
    await tap(card, "#kg-tab-times");
    others = [];
    listing.push(hass);
    await settled(card);
    others = [{ id: 909, name: "Mormor Grethe" }];
    listing.push(hass);
    await settled(card);
    await tap(card, "#kg-tab-pickup");
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501, 909]);
  });
});

describe("a name's add Aula Connect refused before sending it", () => {
  for (const [outcome, said] of [
    ["unsettled", "Den samme ændring er sendt før, og det kan endnu ikke ses, om den gik igennem."],
    ["not_written", "Aula Connect kunne ikke notere ændringen, så intet blev sendt. Prøv igen."],
  ] as const)
    it(`says it as every window does where it is ${outcome}, sending no times`, async () => {
      const { card, hass } = await presence({
        commands: commands({ "aula_connect/pickup/create": outcomes([outcome]) }),
      });
      await tap(card, ".kg-segment", "I dag");
      await tap(card, ".kg-edit-all");
      await choose(card, "Hentes af");
      await pickName(card, RUTH);
      await write(card, "#kg-exit", "15:00");
      await write(card, "#kg-entry", "08:00");
      await tap(card, "dialog .kg-save");
      await settled(card);
      await vi.advanceTimersByTimeAsync(SAY_MS);
      expect(windowText(card)).toContain(said);
      expect(sent(hass, "plan/save")).toEqual([]);
    });
});

/** Saves the open window collected by `RUTH`, its results left in sight. */
async function saveUnclosed(card: Card): Promise<void> {
  await choose(card, "Hentes af");
  await pickName(card, RUTH);
  if (root(card).querySelector("dialog #kg-exit")) await write(card, "#kg-exit", "15:00");
  if (root(card).querySelector("dialog #kg-entry")) await write(card, "#kg-entry", "08:00");
  await tap(card, "dialog .kg-save");
  await settled(card);
  await settled(card);
}

/** Saves the open window collected by `RUTH`, and closes it. */
async function saveRuth(card: Card): Promise<void> {
  await saveUnclosed(card);
  await closeWindow(card);
}

/** Pushes the plans `plans` makes to every plans subscription. */
async function pushPlans(card: Card, hass: FakeHass, plans: Commands[string]): Promise<void> {
  for (const subscription of hass.connection.subscriptions)
    if (subscription.message.type === "aula_connect/plan/subscribe")
      subscription.callback(plans(subscription.message));
  await settled(card);
}

describe("a name's add from a day's sheet not confirmed, listed by the plans, then deleted", () => {
  it("leaves the child's day open to change", async () => {
    let others = IDA_PICKUP.others;
    const listing = idaListing(() => others);
    const { card, hass } = await presence({
      config: { children: [1001] },
      commands: commands({
        "aula_connect/plan/subscribe": listing.plans,
        "aula_connect/pickup/create": outcomes(["unknown"]),
        "aula_connect/pickup/delete": () => ({ after_error: false }),
      }),
    });
    await tap(card, ".kg-segment", "I dag");
    await tap(card, row(1001, TODAY));
    await saveRuth(card);
    others = [...IDA_PICKUP.others, { id: 777, name: RUTH }];
    listing.push(hass);
    await settled(card);
    await tap(card, "#kg-tab-pickup");
    await tap(card, `[data-detail="pickup|${RUTH}"]`);
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await closeWindow(card);
    others = IDA_PICKUP.others;
    listing.push(hass);
    await settled(card);
    await tap(card, "#kg-tab-times");
    expect(find(card, row(1001, TODAY)).getAttribute("aria-disabled")).toBe("false");
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
  });
});

describe("Henteansvarlige's delete window, its delete not confirmed, without a connection", () => {
  it("turns its Tjek igen off and says the change waits for the connection", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": outcomes(["unknown"]) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    hass.connection.connected = false;
    hass.connection.emit("disconnected");
    await settled(card);
    await tap(card, "dialog button", "Tjek igen");
    expect(find(card, "dialog .check-again button").getAttribute("aria-disabled")).toBe("true");
    expect(windowText(card)).toContain("Kan tjekkes, når forbindelsen er tilbage.");
    expect(sent(hass, "unsettled/check")).toEqual([]);
  });
});

/** Plans listing `name` for `child` under the id `id`, as after Aula deleted it and added it anew. */
function renamed(child: number, id: number): Commands[string] {
  return (message) => {
    const found = plansOf(message);
    if (message.child_id !== child) return found;
    const pickup = child === 1001 ? IDA_PICKUP : OSKAR_PICKUP;
    return {
      ...found,
      pickup: {
        ...pickup,
        others: pickup.others.map((other) =>
          other.name === "Mormor Grethe" ? { ...other, id } : other,
        ),
      },
    };
  };
}

describe("Henteansvarlige's delete window, open as the plans list the name under another id", () => {
  it("still offers the name, and deletes it by its new id", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": () => ({ after_error: false }) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await pushPlans(card, hass, renamed(1001, 555));
    expect(windowText(card)).not.toContain("er slettet");
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([555]);
  });

  it("deletes it for every child chosen, each by its id now", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({ "aula_connect/pickup/delete": () => ({ after_error: false }) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await pushPlans(card, hass, renamed(1002, 650));
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501, 650]);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
  });
});

describe("Henteansvarlige's windows while the connection is down", () => {
  it("turn Tilføj off, send nothing on a tap, and offer it again once the connection is back", async () => {
    const { card, hass } = await presence({ tab: "pickup" });
    await tap(card, '[data-detail="pickup-add"]');
    await type(card, "dialog .pickup-name", RUTH);
    hass.connection.connected = false;
    hass.connection.emit("disconnected");
    await settled(card);
    const button = find(card, "dialog .window-actions .filled-button");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("aria-describedby")).toBe("wait-connection-window");
    await tap(card, "dialog .window-actions .filled-button");
    expect(sent(hass, "pickup/create")).toEqual([]);
    hass.connection.connected = true;
    hass.connection.emit("ready");
    await settled(card);
    expect(find(card, "dialog .window-actions .filled-button").hasAttribute("aria-disabled")).toBe(
      false,
    );
    expect(windowText(card)).not.toContain("forbindelsen");
  });

  it("clear a refusal for the connection once it is back", async () => {
    const { card, hass } = await presence({ tab: "pickup", config: { children: [1001] } });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    // The connection drops as the tap is made: the card refuses to send it.
    hass.connection.connected = false;
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(windowText(card)).toContain("Intet blev sendt");
    hass.connection.emit("disconnected");
    await settled(card);
    hass.connection.connected = true;
    hass.connection.emit("ready");
    await settled(card);
    expect(windowText(card)).not.toContain("Intet blev sendt");
    expect(sent(hass, "pickup/delete")).toEqual([]);
  });
});

describe("Henteansvarlige's add lost with the connection, as Home Assistant loses it", () => {
  it("is read back once the connection is back, and said added, not answered with an error", async () => {
    let lose: () => void = () => undefined;
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/pickup/create": () =>
          new Promise((resolve) => {
            lose = () => {
              resolve(rejectedWith(lostCommand()));
            };
          }),
        "aula_connect/unsettled/check": checks(["done"]),
      }),
    });
    await addName(card, RUTH);
    hass.connection.connected = false;
    lose();
    hass.connection.emit("disconnected");
    await settled(card);
    expect(windowText(card)).toContain("Kan tjekkes, når forbindelsen er tilbage.");
    hass.connection.connected = true;
    hass.connection.emit("ready");
    await settled(card);
    await tap(card, "dialog button", "Tjek igen");
    await settled(card);
    expect(windowText(card)).toContain(`${RUTH} er tilføjet.`);
    expect(windowText(card)).not.toContain("Aula svarede med en fejl");
    expect(sent(hass, "pickup/create")).toHaveLength(1);
  });
});

describe("Henteansvarlige's delete window, the plans listing the name under another id while its delete is on its way", () => {
  it("does not say it is deleted, and offers the name again by its new id", async () => {
    let answer: () => void = () => undefined;
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": () =>
          new Promise((resolve) => {
            answer = () => {
              resolve({ after_error: false });
            };
          }),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await pushPlans(card, hass, renamed(1001, 777));
    answer();
    await settled(card);
    await settled(card);
    expect(windowText(card)).not.toContain("er slettet");
    expect(windowText(card)).toContain("Mormor Grethe kan ikke længere vælges til at hente Ida.");
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501, 777]);
    answer();
    await settled(card);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
  });
});

describe("Henteansvarlige's delete for two children, the connection going after the first", () => {
  it("says it is deleted for the first, names only the other as left, and keeps the children chosen", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/pickup/delete": () => {
          hass.connection.connected = false;
          return { after_error: false };
        },
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    await settled(card);
    expect(sent(hass, "pickup/delete").map((message) => message.pickup_id)).toEqual([501]);
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(windowText(card)).toContain("Mormor Grethe kan ikke længere vælges til at hente Oskar.");
    expect(find(card, "dialog .face-choice", "Ida").disabled).toBe(true);
    expect(find(card, "dialog .face-choice", "Oskar").disabled).toBe(true);
  });
});

describe("Henteansvarlige's changes lost with the connection, read back as not to be read", () => {
  it("says of a delete that Aula cannot be read now, and once found deleted, not that Aula answered with an error", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": () => rejectedWith(lostCommand()),
        "aula_connect/unsettled/check": checks(["unknown", "done"]),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    expect(windowText(card)).toContain(LOST);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(windowText(card)).toContain(UNKNOWN);
    expect(windowText(card)).not.toContain(LOST);
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(windowText(card)).toContain("Mormor Grethe er slettet.");
    expect(windowText(card)).not.toContain("Aula svarede med en fejl");
    expect(sent(hass, "pickup/delete")).toHaveLength(1);
  });

  it("says of an add that Aula cannot be read now", async () => {
    const { card, hass } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/pickup/create": () => rejectedWith(lostCommand()),
        "aula_connect/unsettled/check": checks(["unknown"]),
      }),
    });
    await addName(card, RUTH);
    expect(windowText(card)).toContain(LOST);
    await tap(card, "dialog button", "Tjek igen");
    await settled(card);
    expect(windowText(card)).toContain(UNKNOWN);
    expect(windowText(card)).not.toContain(LOST);
    expect(sent(hass, "pickup/create")).toHaveLength(1);
  });
});

describe("Henteansvarlige's delete window, done for Ida and not for Oskar", () => {
  async function deleteFailingForOskar(error: unknown): Promise<Card> {
    const { card } = await presence({
      tab: "pickup",
      commands: commands({
        "aula_connect/pickup/delete": (message) => {
          if (message.pickup_id === 601) throw error;
          return { after_error: false };
        },
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    return card;
  }

  it("keeps Oskar chosen where his was refused, and does not say the name is deleted", async () => {
    const card = await deleteFailingForOskar(wsError("not_allowed", "Not allowed"));
    expect(find(card, "dialog .face-choice", "Oskar").disabled).toBe(true);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(windowText(card)).not.toContain("Mormor Grethe er slettet");
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(windowText(card)).toContain("Mormor Grethe kan ikke længere vælges til at hente Oskar.");
  });

  it("keeps Oskar chosen, with his Tjek igen, where it cannot be seen whether his went", async () => {
    const card = await deleteFailingForOskar(
      Object.assign(wsError("outcome_unknown", "No answer"), {
        translation_placeholders: { unsettled_id: "u-own" },
      }),
    );
    await tap(card, "dialog .face-choice", "Oskar");
    expect(windowText(card)).not.toContain("Mormor Grethe er slettet");
    expect(texts(card, "dialog .check-again button")).toEqual(["Tjek igen"]);
  });
});

describe("Henteansvarlige's delete window, Ida's name dropped by the plans while it is open", () => {
  it("does not say the name is deleted once Oskar, who still has it, is taken off", async () => {
    const listing = idaListing(() => []);
    const { card, hass } = await presence({ tab: "pickup" });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    listing.push(hass);
    await settled(card);
    await tap(card, "dialog .face-choice", "Oskar");
    expect(windowText(card)).not.toContain("Mormor Grethe er slettet");
    expect(windowText(card)).toContain("Slettet for Ida.");
    expect(sent(hass, "pickup/delete")).toEqual([]);
  });
});

describe("Henteansvarlige's delete window turning finished", () => {
  it("gives the focus to Færdig once the delete is done", async () => {
    const { card } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({ "aula_connect/pickup/delete": () => ({ after_error: false }) }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    find(card, "dialog .filled-button.danger").focus();
    await tap(card, "dialog .filled-button.danger");
    await settled(card);
    vi.advanceTimersByTime(10);
    expect(root(card).activeElement).toBe(find(card, "dialog .filled-button", "Færdig"));
  });

  it("gives the focus to Færdig once the plans no longer list the name", async () => {
    const { card, hass } = await presence({ tab: "pickup", config: { children: [1001] } });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    find(card, "dialog .filled-button.danger").focus();
    idaListing(() => []).push(hass);
    await settled(card);
    vi.advanceTimersByTime(10);
    expect(root(card).activeElement).toBe(find(card, "dialog .filled-button", "Færdig"));
  });
});

describe("Henteansvarlige's delete lost with the connection, read back as not done", () => {
  it("says it was not done, not that Aula answered with an error", async () => {
    const { card } = await presence({
      tab: "pickup",
      config: { children: [1001] },
      commands: commands({
        "aula_connect/pickup/delete": outcomes(["lost"]),
        "aula_connect/unsettled/check": checks(["not_done"]),
      }),
    });
    await tap(card, '[data-detail="pickup|Mormor Grethe"]');
    await tap(card, "dialog .filled-button.danger");
    await tap(card, "dialog .check-again button");
    await settled(card);
    expect(windowText(card)).toContain(NOT_DONE_UNANSWERED);
    expect(windowText(card)).not.toContain("Aula svarede med en fejl");
  });
});
