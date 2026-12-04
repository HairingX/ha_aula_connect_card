import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectContactsCard } from "../../src/cards/contacts-card.ts";
import { groupsOf, fetchContacts } from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { findContacts, groupsView } from "../../src/model/contacts.ts";
import { present, wsError } from "../fake-hass.ts";
import { CONTACT_GROUPS, CONTACTS, SECOND_ENTRY } from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE } from "../fixtures/week.ts";
import { find, root, settled, tap, texts, type, windowText } from "./family-helpers.ts";

const CONTACTS_CARD = "aula-connect-contacts-card";
const OVERVIEW = "aula-connect-overview-card";
const ALLOWING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: [...child.reads, "contacts"],
  allowed: EVERY_CHANGE,
}));
// A login the user may read only the children's days through.
const UNREAD: Child[] = CHILDREN.map((child) => ({ ...child, reads: ["day"] }));
const [IDA, OSKAR] = ALLOWING.map((child) => present(child)) as [Child, Child];

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

function commands(overrides: Commands = {}): Commands {
  return {
    "aula_connect/contact_groups/subscribe": () => CONTACT_GROUPS,
    "aula_connect/contacts": (message) =>
      message.group_id === 61 ? CONTACTS : { contacts: [CONTACTS.contacts[1]] },
    ...overrides,
  };
}

function asked(calls: readonly (readonly unknown[])[], kind: string): Record<string, unknown>[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("the contact lists", () => {
  it("lists the guardians of the children's own class first, each with their children", async () => {
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    expect(card).toBeInstanceOf(AulaConnectContactsCard);
    expect(texts(card, ".choice")).toEqual(["3.B", "SFO Myretuen"]);
    expect(find(card, ".choice", "3.B").getAttribute("aria-pressed")).toBe("true");
    expect(texts(card, ".news-title")).toEqual(["Sam Sample", "Kim Hansen", "Ulla Ukendt"]);
    expect(texts(card, ".news-by")).toEqual(["Far til Bo og Mo", "Forælder til Alma Hansen"]);
    expect(asked(hass.callWS.mock.calls, "contacts")).toEqual([
      { type: "aula_connect/contacts", entry_id: "entry-a", group_id: 61 },
    ]);
    await tap(card, ".choice", "SFO");
    expect(texts(card, ".news-title")).toEqual(["Kim Hansen"]);
  });

  it("asks a group's guardians when its list is opened and on Opdater, not when the groups are sent anew", async () => {
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/refresh": () => ({}) }),
    });
    const groups = hass.connection.last("aula_connect/contact_groups/subscribe");
    groups.callback({ groups: [...CONTACT_GROUPS.groups] });
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "contacts")).toHaveLength(1);
    await tap(card, ".choice", "SFO");
    await tap(card, ".choice", "3.B");
    expect(asked(hass.callWS.mock.calls, "contacts").map((message) => message.group_id)).toEqual([
      61, 62, 61,
    ]);
    await tap(card, ".refresh-button", "Opdater");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "contacts")).toHaveLength(4);
  });

  it("finds a guardian by their name or a child's, saying when no one matches", async () => {
    const { card } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    await type(card, ".contact-search input", "mo sam");
    expect(texts(card, ".news-title")).toEqual(["Sam Sample"]);
    await type(card, ".contact-search input", "alma");
    expect(texts(card, ".news-title")).toEqual(["Kim Hansen"]);
    await type(card, ".contact-search input", " Zoe ");
    expect(texts(card, ".empty")).toEqual(["Ingen matcher “Zoe”"]);
  });

  it("shows how to reach a guardian, a number calling and an email writing on a tap, or that they share none", async () => {
    const { card } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    await tap(card, '[data-detail="contact|41"]');
    expect(texts(card, "dialog .contact-way-name")).toEqual([
      "Mobil",
      "Arbejde",
      "E-mail",
      "Adresse",
    ]);
    const links = [...root(card).querySelectorAll("dialog .contact-way-links a")].map((link) => [
      link.getAttribute("href"),
      link.getAttribute("aria-label"),
    ]);
    expect(links).toEqual([
      ["tel:12345678", "Ring op"],
      ["sms:12345678", "Send SMS"],
      ["tel:87654321", "Ring op"],
      ["mailto:sam@example.org", "Skriv"],
    ]);
    expect(
      [...root(card).querySelectorAll("dialog a.contact-way-value")].map((link) => [
        link.getAttribute("href"),
        link.textContent,
      ]),
    ).toEqual([
      ["tel:12345678", "12 34 56 78"],
      ["tel:87654321", "87 65 43 21"],
      ["mailto:sam@example.org", "sam@example.org"],
    ]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["Far til Bo og Mo"]);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="contact|42"]');
    expect(texts(card, "dialog .contact-way-name")).toEqual(["Hjem"]);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="contact|43"]');
    expect(windowText(card)).toContain("Har ikke delt sine kontaktoplysninger i Aula.");
    expect(all(card, "dialog .detail-meta")).toEqual([]);
  });

  it("asks whether to show the address on a map on a tap of it or its pin", async () => {
    const { card } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    await tap(card, '[data-detail="contact|41"]');
    expect(all(card, "dialog .contact-way-ask")).toEqual([]);
    await tap(card, "dialog button.contact-way-value", "Skolevej");
    expect(texts(card, "dialog .contact-way-ask > span:first-child")).toEqual([
      "Vis adressen på et kort?",
    ]);
    expect(root(card).querySelector("dialog .contact-way-ask a")?.getAttribute("href")).toBe(
      "https://www.google.com/maps/search/?api=1&query=Skolevej%201%2C%201234%20Byen",
    );
    await tap(card, "dialog .contact-way-ask .text-button", "Annullér");
    expect(all(card, "dialog .contact-way-ask")).toEqual([]);
    await tap(card, 'dialog .contact-way-links [aria-label="Vis på kort"]');
    expect(all(card, "dialog .contact-way-ask")).toHaveLength(1);
  });

  it("says the contact lists are turned off where the user may read no login's, and reads nothing", async () => {
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: UNREAD,
      commands: commands(),
    });
    expect(texts(card, ".off")).toEqual([
      "Aula Connects indstillinger giver dig ikke lov at læse kontaktlisterne.",
    ]);
    expect(asked(hass.callWS.mock.calls, "contact_groups")).toEqual([]);
  });

  it("says while the groups and the guardians come, why they could not be read, and when there are none", async () => {
    const { card: waiting } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contact_groups/subscribe": () => undefined,
      }),
    });
    expect(all(waiting, ".status")).toHaveLength(1);
    unmountAll();
    const down = () => {
      throw wsError("home_assistant_error", "Aula could not be reached");
    };
    const { card: broken } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/contact_groups/subscribe": down }),
    });
    await settled(broken);
    expect(all(broken, ".alert")).toHaveLength(1);
    unmountAll();
    const { card: none } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/contact_groups/subscribe": () => ({ groups: [] }) }),
    });
    expect(texts(none, ".empty")).toEqual(["Børnene er ikke i nogen gruppe"]);
    unmountAll();
    const { card: slow } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/contacts": () => new Promise(() => undefined) }),
    });
    expect(all(slow, ".status")).toHaveLength(1);
    unmountAll();
    const { card: refused } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/contacts": down }),
    });
    await settled(refused);
    expect(all(refused, ".alert")).toHaveLength(1);
    unmountAll();
    const { card: empty } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contact_groups/subscribe": () => ({ groups: [CONTACT_GROUPS.groups[0]] }),
        "aula_connect/contacts": () => ({ contacts: [] }),
      }),
    });
    expect(all(empty, ".choice")).toEqual([]);
    expect(texts(empty, ".empty")).toEqual(["Ingen kontakter"]);
  });

  it("asks again for a list that failed once the connection is back", async () => {
    let failing = true;
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contacts": () => {
          if (failing) throw wsError("home_assistant_error", "Aula could not be reached");
          return CONTACTS;
        },
      }),
    });
    await settled(card);
    expect(all(card, ".alert")).toHaveLength(1);
    failing = false;
    hass.connection.emit("ready");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "contacts")).toHaveLength(2);
    expect(all(card, ".alert")).toEqual([]);
  });

  it("has a tile on the overview where a login allows the contact lists", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    expect(texts(card, ".ov-tile")).toContain("Kontakter");
    unmountAll();
    const { card: off } = await mount(OVERVIEW, "thu-1000", {
      children: UNREAD,
      commands: commands(),
    });
    expect(texts(off, ".ov-tile")).not.toContain("Kontakter");
  });
});

describe("the contact lists as the card reads them", () => {
  it("shows a group two logins share once, through the first, and only those of the children shown", () => {
    const second = present(SECOND_ENTRY[0]);
    const view = groupsView(
      [
        {
          entry: IDA,
          data: [{ id: 62, name: "SFO", default: false, children: [1002] }],
          error: undefined,
          loading: false,
        },
        {
          entry: second,
          data: [
            { id: 62, name: "SFO", default: false, children: [1002] },
            { id: 61, name: "3.B", default: true, children: [1001] },
            { id: 64, name: "1.A", default: true, children: [1002] },
            { id: 63, name: "Andre", default: true, children: [9999] },
          ],
          error: undefined,
          loading: false,
        },
        { entry: OSKAR, data: undefined, error: new Error("down"), loading: true },
      ],
      [IDA, OSKAR],
    );
    expect(view.items.map((item) => [item.group.id, item.entry.entry_id])).toEqual([
      [64, "entry-b"],
      [61, "entry-b"],
      [62, "entry-a"],
    ]);
    expect(view.loading).toBe(false);
    expect(view.errors).toHaveLength(1);
    expect(findContacts(CONTACTS.contacts, "")).toHaveLength(3);
  });

  it("takes a group and a contact only with an id, and their fields only with their types", async () => {
    expect(
      groupsOf({
        groups: [{ id: 1, name: 7, default: "yes", children: [1001, "x"] }, { name: "x" }],
      }),
    ).toEqual([{ id: 1, name: "", default: false, children: [1001] }]);
    expect(groupsOf(null)).toEqual([]);
    await expect(
      fetchContacts(
        () =>
          Promise.resolve({
            contacts: [
              { id: 5, name: "Sam", mobile_phone: "", children: [{ relation: 3 }] },
              { name: "x" },
            ],
          }),
        "entry-a",
        61,
      ),
    ).resolves.toEqual([
      {
        id: 5,
        name: "Sam",
        first_name: "",
        address: null,
        home_phone: null,
        mobile_phone: null,
        work_phone: null,
        email: null,
        children: [{ name: "", first_name: "", relation: "" }],
      },
    ]);
    await expect(fetchContacts(() => Promise.resolve(null), "entry-a", 61)).resolves.toEqual([]);
  });
});
