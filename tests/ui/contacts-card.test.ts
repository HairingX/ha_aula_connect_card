import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectContactsCard } from "../../src/cards/contacts-card.ts";
import { groupsOf, fetchContacts } from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { findContacts, groupSections, groupsView } from "../../src/model/contacts.ts";
import { present, sendingOffContract, wsError } from "../fake-hass.ts";
import { CONTACT_GROUPS, CONTACTS, faceAt, SECOND_ENTRY } from "../fixtures/family.ts";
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
    "aula_connect/contact_group/subscribe": () => CONTACT_GROUPS,
    "aula_connect/contact_group/get": (message) =>
      message.contact_group_id === 61
        ? CONTACTS
        : { contact_group: { id: 62, name: "SFO Myretuen" }, children: [CONTACTS.children[1]] },
    ...overrides,
  };
}

function asked(calls: readonly (readonly unknown[])[], kind: string): Record<string, unknown>[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

// Shows the group whose name is `label`, as a person chooses it in the list.
async function pick(card: Parameters<typeof root>[0], label: string): Promise<void> {
  const select = find(card, ".contact-group select", undefined, HTMLSelectElement);
  const option = [...select.options].find((item) => item.text.includes(label));
  select.value = option?.value ?? "";
  select.dispatchEvent(new Event("change"));
  await settled(card);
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
  it("lists every child of the children's own class first, each with its guardians, the household's own marked", async () => {
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    expect(card).toBeInstanceOf(AulaConnectContactsCard);
    const select = find(card, ".contact-group select", undefined, HTMLSelectElement);
    expect(select.getAttribute("aria-label")).toBe("Gruppe");
    expect([...select.querySelectorAll("optgroup")].map((group) => group.label)).toEqual([
      "Ida",
      "Ida og Oskar",
    ]);
    expect(texts(card, ".contact-group option")).toEqual(["3.B", "SFO Myretuen"]);
    expect(select.value).toBe("61");
    expect(all(card, ".choice")).toEqual([]);
    expect(texts(card, ".news-title")).toEqual([
      "Alma Hansen",
      "Bo Sample",
      "Ea Enlig",
      "Ida Testesen Jeres barn",
      "Mo Sample",
    ]);
    expect(texts(card, ".news-title .label")).toEqual(["Jeres barn"]);
    expect(texts(card, ".news-by")).toEqual([
      "Kim Hansen · Mor Ulla Ukendt",
      "Far Sam Sample",
      "Mor Lene Testesen",
      "Far Sam Sample",
    ]);
    expect(asked(hass.callWS.mock.calls, "contact_group/get")).toEqual([
      { type: "aula_connect/contact_group/get", entry_id: "entry-a", contact_group_id: 61 },
    ]);
    await pick(card, "SFO");
    expect(texts(card, ".news-title")).toEqual(["Bo Sample"]);
  });

  it("lists the groups without headings where they are all one child's", async () => {
    const { card } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contact_group/subscribe": () => ({
          contact_groups: [
            CONTACT_GROUPS.contact_groups[0],
            { ...CONTACT_GROUPS.contact_groups[1], child_ids: [1001] },
          ],
        }),
      }),
    });
    expect(all(card, ".contact-group optgroup")).toEqual([]);
    expect(texts(card, ".contact-group option")).toEqual(["3.B", "SFO Myretuen"]);
  });

  it("names a child without a first name by its name, and keeps the group shown when the one chosen is gone", async () => {
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING.map((child) =>
        child.child_id === 1002 ? { ...child, first_name: "" } : child,
      ),
      commands: commands(),
    });
    const select = find(card, ".contact-group select", undefined, HTMLSelectElement);
    expect([...select.querySelectorAll("optgroup")].map((group) => group.label)).toEqual([
      "Ida",
      "Ida og Oskar Testesen",
    ]);
    select.value = "99";
    select.dispatchEvent(new Event("change"));
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "contact_group/get")).toHaveLength(1);
    expect(texts(card, ".news-title")).toHaveLength(5);
  });

  it("asks a group's children when its list is opened and on Opdater, not when the groups are sent anew", async () => {
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/refresh": () => ({}) }),
    });
    const groups = hass.connection.last("aula_connect/contact_group/subscribe");
    groups.callback({ contact_groups: [...CONTACT_GROUPS.contact_groups] });
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "contact_group/get")).toHaveLength(1);
    await pick(card, "SFO");
    await pick(card, "3.B");
    expect(
      asked(hass.callWS.mock.calls, "contact_group/get").map((message) => message.contact_group_id),
    ).toEqual([61, 62, 61]);
    await tap(card, ".refresh-button", "Opdater");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "contact_group/get")).toHaveLength(4);
  });

  it("keeps nothing of other families once taken out of the page, asking anew when shown again", async () => {
    let answer = (): unknown => CONTACTS;
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/contact_group/get": () => answer() }),
    });
    await pick(card, "SFO");
    await type(card, ".contact-search input", "sam");
    expect(texts(card, ".news-title")).toEqual(["Bo Sample", "Mo Sample"]);
    card.remove();
    answer = () => new Promise(() => undefined);
    document.body.append(card);
    await settled(card);
    expect(texts(card, ".news-title")).toEqual([]);
    expect(find(card, ".contact-search input", undefined, HTMLInputElement).value).toBe("");
    expect(find(card, ".contact-group select", undefined, HTMLSelectElement).value).toBe("61");
    expect(
      asked(hass.callWS.mock.calls, "contact_group/get").map((message) => message.contact_group_id),
    ).toEqual([61, 62, 61]);
  });

  it("finds a child by its name or a guardian's, saying when no one matches", async () => {
    const { card } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    expect(find(card, ".contact-search input", undefined, HTMLInputElement).placeholder).toBe(
      "Søg efter barn eller forælder",
    );
    await type(card, ".contact-search input", "sam bo");
    expect(texts(card, ".news-title")).toEqual(["Bo Sample"]);
    await type(card, ".contact-search input", "sam");
    expect(texts(card, ".news-title")).toEqual(["Bo Sample", "Mo Sample"]);
    await type(card, ".contact-search input", "ulla");
    expect(texts(card, ".news-title")).toEqual(["Alma Hansen"]);
    await type(card, ".contact-search input", " Zoe ");
    expect(texts(card, ".empty")).toEqual(["Ingen matcher “Zoe”"]);
  });

  it("shows how to reach each of a child's guardians, a number calling and an email writing on a tap, or that they share none", async () => {
    const { card } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    await tap(card, '[data-detail="contact|51"]');
    expect(texts(card, "dialog .detail-title")).toEqual(["Bo Sample"]);
    expect(texts(card, "dialog .detail-meta")).toEqual(["3.B"]);
    expect(texts(card, "dialog .contact-guardian-name")).toEqual(["Sam Sample"]);
    expect(texts(card, "dialog .contact-guardian-relation")).toEqual(["Far"]);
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
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="contact|53"]');
    expect(texts(card, "dialog .contact-guardian-name")).toEqual(["Kim Hansen", "Ulla Ukendt"]);
    expect(texts(card, "dialog .contact-guardian-relation")).toEqual(["Mor"]);
    expect(texts(card, "dialog .contact-way-name")).toEqual(["Hjem"]);
    expect(windowText(card)).toContain("Har ikke delt sine kontaktoplysninger i Aula.");
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="contact|54"]');
    expect(all(card, "dialog .contact-guardian")).toEqual([]);
    expect(windowText(card)).toContain("Aula viser ingen forældre til barnet.");
  });

  it("asks whether to show a guardian's address on a map on a tap of it or its pin", async () => {
    const { card } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands(),
    });
    await tap(card, '[data-detail="contact|51"]');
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
    expect(asked(hass.callWS.mock.calls, "contact_group/subscribe")).toEqual([]);
  });

  it("says while the groups and the guardians come, why they could not be read, and when there are none", async () => {
    const { card: waiting } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contact_group/subscribe": () => undefined,
      }),
    });
    expect(all(waiting, ".status")).toHaveLength(1);
    unmountAll();
    const down = () => {
      throw wsError("home_assistant_error", "Aula could not be reached");
    };
    const { card: broken } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/contact_group/subscribe": down }),
    });
    await settled(broken);
    expect(all(broken, ".alert")).toHaveLength(1);
    unmountAll();
    const { card: none } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contact_group/subscribe": () => ({ contact_groups: [] }),
      }),
    });
    expect(texts(none, ".empty")).toEqual(["Børnene er ikke i nogen gruppe"]);
    unmountAll();
    const { card: slow } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/contact_group/get": () => new Promise(() => undefined) }),
    });
    expect(all(slow, ".status")).toHaveLength(1);
    unmountAll();
    const { card: refused } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({ "aula_connect/contact_group/get": down }),
    });
    await settled(refused);
    expect(all(refused, ".alert")).toHaveLength(1);
    unmountAll();
    const { card: empty } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contact_group/subscribe": () => ({
          contact_groups: [CONTACT_GROUPS.contact_groups[0]],
        }),
        "aula_connect/contact_group/get": () => ({ ...CONTACTS, children: [] }),
      }),
    });
    expect(all(empty, ".contact-group")).toEqual([]);
    expect(texts(empty, ".empty")).toEqual(["Ingen kontakter"]);
  });

  it("asks again for a list that failed once the connection is back", async () => {
    let failing = true;
    const { card, hass } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contact_group/get": () => {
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
    expect(asked(hass.callWS.mock.calls, "contact_group/get")).toHaveLength(2);
    expect(all(card, ".alert")).toEqual([]);
  });

  it("has a tile on the overview where a login allows the contact lists", async () => {
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      children: ALLOWING,
      commands: commands(),
    });
    expect(texts(card, ".ov-tile")).toContain("Kontakter");
    unmountAll();
    const { card: off } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      children: UNREAD,
      commands: commands(),
    });
    expect(texts(off, ".ov-tile")).not.toContain("Kontakter");
  });
});

describe("the pictures of the people in a contact list", () => {
  const srcs = (card: Parameters<typeof root>[0], selector: string): (string | null)[] =>
    all(card, selector).map((image) => image.getAttribute("src"));
  const opened = async (address = ""): ReturnType<typeof mount> => {
    history.replaceState(null, "", `/aula/contacts${address}`);
    return mount(CONTACTS_CARD, "thu-1000", { children: ALLOWING, commands: commands() });
  };

  afterEach(() => {
    history.replaceState(null, "", "/");
  });

  it("stand beside each child's name, and its initials where Aula has none", async () => {
    const { card } = await opened();
    expect(
      all(card, ".news-item .person").map(
        (face) => face.querySelector("img")?.getAttribute("src") ?? face.textContent.trim(),
      ),
    ).toEqual([faceAt("Alma"), faceAt("Bo"), "EE", faceAt("Ida"), "MS"]);
  });

  it("give way to the initials under them where one cannot be read", async () => {
    const { card } = await opened();
    const [face] = all(card, ".news-item .person img");
    present(face).dispatchEvent(new Event("error"));
    expect(present(face).getAttribute("data-loaded")).toBe("failed");
    expect(present(present(face).parentElement).textContent).toContain("AH");
  });

  it("leave an icon where a name has no letter to begin with", async () => {
    const { card } = await mount(CONTACTS_CARD, "thu-1000", {
      children: ALLOWING,
      commands: commands({
        "aula_connect/contact_group/get": () => ({
          ...CONTACTS,
          children: [{ ...CONTACTS.children[2], name: "3 4" }],
        }),
      }),
    });
    expect(all(card, ".news-item .person ha-icon")).toHaveLength(1);
  });

  it("stand in the child's window, the child's large at the top and each guardian's beside the name", async () => {
    const { card } = await opened();
    await tap(card, '[data-detail="contact|53"]');
    expect(srcs(card, "dialog .person.is-large img")).toEqual([faceAt("Alma")]);
    expect(srcs(card, "dialog .contact-guardian .person img")).toEqual([faceAt("Kim")]);
    expect(
      all(card, "dialog .person-button").map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Vis billedet af Alma Hansen", "Vis billedet af Kim Hansen"]);
    await tap(card, "dialog .detail-close");
    await tap(card, '[data-detail="contact|54"]');
    expect(all(card, "dialog .person")).toEqual([]);
  });

  it("open on the whole screen on a tap, named after the person, to be saved, and lead back to the child", async () => {
    const { card } = await opened();
    await tap(card, '[data-detail="contact|53"]');
    await tap(card, "dialog .person-button");
    expect(location.search).toBe("?aula=contactpicture-61-53-faceAlma");
    expect(texts(card, "dialog.viewer .viewer-count")).toEqual(["Alma Hansen"]);
    const save = present(root(card).querySelector("dialog.viewer a[download]"));
    expect([save.getAttribute("href"), save.getAttribute("download")]).toEqual([
      faceAt("Alma"),
      "Alma Hansen",
    ]);
    await tap(card, "dialog .viewer-step.is-next");
    expect(texts(card, "dialog.viewer .viewer-count")).toEqual(["Kim Hansen"]);
    await tap(card, 'dialog.viewer [aria-label="Tilbage"]');
    expect(all(card, "dialog.viewer")).toEqual([]);
    expect(texts(card, "dialog .detail-title")).toEqual(["Alma Hansen"]);
    expect(location.search).toBe("?aula=contact-61-53");
  });

  it("open from the page's address, and the child alone where the picture is there no more", async () => {
    const { card } = await opened("?aula=contactpicture-61-53-faceKim");
    expect(texts(card, "dialog.viewer .viewer-count")).toEqual(["Kim Hansen"]);
    // Another child of the same group has a window of its own.
    history.pushState(null, "", "/aula/contacts?aula=contact-61-51");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settled(card);
    expect(all(card, "dialog.viewer")).toEqual([]);
    expect(texts(card, "dialog .detail-title")).toEqual(["Bo Sample"]);
    unmountAll();
    const { card: gone } = await opened("?aula=contactpicture-61-53-faceZoe");
    expect(all(gone, "dialog.viewer")).toEqual([]);
    expect(texts(gone, "dialog .detail-title")).toEqual(["Alma Hansen"]);
    expect(location.search).toBe("?aula=contact-61-53");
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
    expect(findContacts(CONTACTS.children, "")).toHaveLength(5);
  });

  it("puts each child's own groups first, then those of several children, in the children's order", () => {
    const item = (id: number, children: Child[]) => ({
      group: { id, name: String(id), default: false, children: children.map((c) => c.child_id) },
      entry: IDA,
      children,
    });
    const both = item(1, [IDA, OSKAR]);
    const oskar = item(2, [OSKAR]);
    const ida = item(3, [IDA]);
    const idaToo = item(4, [IDA]);
    expect(
      groupSections([both, oskar, ida, idaToo], [IDA, OSKAR]).map((section) => [
        section.children.map((child) => child.child_id),
        section.items.map((each) => each.group.id),
      ]),
    ).toEqual([
      [[1001], [3, 4]],
      [[1002], [2]],
      [[1001, 1002], [1]],
    ]);
  });

  it("takes a group and a contact only with an id, and their fields only with their types", async () => {
    sendingOffContract();
    expect(
      groupsOf({
        contact_groups: [{ id: 1, name: 7, default: "yes", child_ids: [1001, "x"] }, { name: "x" }],
      }),
    ).toEqual([{ id: 1, name: "", default: false, children: [1001] }]);
    expect(groupsOf(null)).toEqual([]);
    await expect(
      fetchContacts(
        () =>
          Promise.resolve({
            children: [
              { id: 4, own: true, name: "Al", guardians: [] },
              {
                id: 5,
                own: "yes",
                name: "Bo",
                guardians: [{ id: 6, name: "Sam", mobile_phone: "", relation: 3 }, { name: "x" }],
              },
              { name: "x" },
            ],
          }),
        "entry-a",
        61,
      ),
    ).resolves.toEqual([
      { id: 4, own: true, name: "Al", first_name: "", picture: null, guardians: [] },
      {
        id: 5,
        own: false,
        name: "Bo",
        first_name: "",
        picture: null,
        guardians: [
          {
            id: 6,
            name: "Sam",
            first_name: "",
            relation: "",
            address: null,
            home_phone: null,
            mobile_phone: null,
            work_phone: null,
            email: null,
            picture: null,
          },
        ],
      },
    ]);
    await expect(fetchContacts(() => Promise.resolve(null), "entry-a", 61)).resolves.toEqual([]);
  });
});
