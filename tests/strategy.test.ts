import { afterEach, describe, expect, it, vi } from "vitest";

import "../src/index.ts";
import { AulaConnectStrategy, dashboard, registerStrategy } from "../src/strategy.ts";
import type { Read } from "../src/core/types.ts";
import { AulaConnectDashboardEditor } from "../src/ui/dashboard-editor.ts";
import { CHILDREN } from "./fixtures/week.ts";
import { fakeHass, infoAnswer } from "./fake-hass.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the dashboard", () => {
  it("is defined and listed as a dashboard strategy, and as no section strategy", () => {
    expect(customElements.get("ll-strategy-dashboard-aula-connect")).toBe(AulaConnectStrategy);
    expect(customElements.get("ll-strategy-section-aula-connect-child")).toBeUndefined();
    expect(
      window.customStrategies?.map((entry) => [
        entry.type,
        entry.strategyType,
        entry.documentationURL,
      ]),
    ).toEqual([
      ["aula-connect", "dashboard", "https://github.com/HairingX/ha_aula_connect_card#dashboard"],
    ]);
    expect(registerStrategy()).toBe(false);
  });

  it("leaves out the pages of what the user may read nothing of", async () => {
    const paths = async (reads: readonly Read[]) =>
      (
        await AulaConnectStrategy.generate(
          {},
          fakeHass({
            children: CHILDREN.map((child) => ({ ...child, reads })),
          }),
        )
      ).views.map((view) => view.path);
    expect(await paths(["day"])).toEqual(["aula", "important", "week", "presence"]);
    expect(await paths(["day", "messages"])).toContain("messages");
    expect(await paths(["day", "unread"])).toEqual([
      "aula",
      "important",
      "week",
      "presence",
      "notifications",
    ]);
    expect(await paths(["day", "news", "gallery", "contacts"])).toEqual([
      "aula",
      "important",
      "week",
      "presence",
      "news",
      "pictures",
      "contacts",
    ]);
  });

  it("has every page where the children are listed as none, as while Home Assistant starts", async () => {
    const generated = await AulaConnectStrategy.generate({}, fakeHass({ children: [] }));
    expect(generated.views.map((view) => view.path)).toEqual([
      "aula",
      "important",
      "week",
      "presence",
      "news",
      "pictures",
      "messages",
      "contacts",
      "notifications",
    ]);
  });

  it("asks which API Aula Connect speaks first, and has every page where it speaks another", async () => {
    const info = vi.fn(() => ({ ...infoAnswer(), api: 2 }));
    const hass = fakeHass({ children: CHILDREN, info });
    const subscribe = vi.spyOn(hass.connection, "subscribeMessage");
    const generated = await AulaConnectStrategy.generate({}, hass);
    expect(generated.views).toHaveLength(9);
    expect(info).toHaveBeenCalledOnce();
    expect(subscribe).not.toHaveBeenCalled();
  });

  it("has the overview's view and its pages, each under the children's bar", async () => {
    const generated = await AulaConnectStrategy.generate(
      {},
      fakeHass({ language: "da", childrenError: new Error("no Aula Connect") }),
    );
    expect(generated.title).toBe("Aula");
    expect(generated.views.map((view) => [view.path, view.title, view.subview ?? false])).toEqual([
      ["aula", "Aula", false],
      ["important", "Vigtigt", false],
      ["week", "Uge", false],
      ["presence", "Komme/gå", false],
      ["news", "Nyheder", false],
      ["pictures", "Billeder", false],
      ["messages", "Beskeder", false],
      ["contacts", "Kontakter", false],
      ["notifications", "Notifikationer", false],
    ]);
    const [main, important, , absence, news] = generated.views;
    expect(news?.icon).toBe("mdi:newspaper-variant-outline");
    expect(news?.sections.flatMap((section) => section.cards.map((card) => card.type))).toEqual([
      "custom:aula-connect-children-card",
      "custom:aula-connect-news-card",
    ]);
    expect(main?.sections).toEqual([
      {
        type: "grid",
        column_span: 3,
        cards: [
          { type: "custom:aula-connect-children-card" },
          { type: "custom:aula-connect-overview-card" },
        ],
      },
    ]);
    expect(important?.sections[0]?.cards).toEqual([
      { type: "custom:aula-connect-children-card", look_switch: false },
      { type: "custom:aula-connect-important-card" },
    ]);
    expect(absence?.sections).toEqual([
      {
        type: "grid",
        column_span: 2,
        cards: [
          { type: "custom:aula-connect-children-card", look_switch: false },
          { type: "custom:aula-connect-presence-card" },
        ],
      },
    ]);
  });

  it("shows its pages as Home Assistant's tabs, and the overview without its tiles, unless tabs is off", () => {
    const generated = dashboard({}, "da");
    expect(generated.views.map((view) => [view.path, view.icon, view.subview ?? false])).toEqual([
      ["aula", "mdi:school-outline", false],
      ["important", "mdi:flag-outline", false],
      ["week", "mdi:calendar-week", false],
      ["presence", "mdi:calendar-account-outline", false],
      ["news", "mdi:newspaper-variant-outline", false],
      ["pictures", "mdi:image-multiple-outline", false],
      ["messages", "mdi:email-outline", false],
      ["contacts", "mdi:card-account-phone-outline", false],
      ["notifications", "mdi:bell-outline", false],
    ]);
    expect(generated.views[0]?.sections[0]?.cards[1]).toEqual({
      type: "custom:aula-connect-overview-card",
    });
    const subviews = dashboard({ tabs: false }, "da");
    expect(subviews.views.map((view) => view.subview ?? false)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(subviews.views[0]?.sections[0]?.cards[1]).toEqual({
      type: "custom:aula-connect-overview-card",
      tabs: false,
    });
  });

  it("shows the children chosen, and Komme/gå without Fravær where both its parts are left out", () => {
    const generated = dashboard({ children: [1002], sick: false, vacation: false }, "en");
    expect(generated.views[0]?.sections).toEqual([
      {
        type: "grid",
        column_span: 3,
        cards: [
          { type: "custom:aula-connect-children-card", children: [1002] },
          { type: "custom:aula-connect-overview-card", children: [1002] },
        ],
      },
    ]);
    expect(generated.views.map((view) => view.title)).toEqual([
      "Aula",
      "Important",
      "Week",
      "Coming and going",
      "News",
      "Pictures",
      "Messages",
      "Contacts",
      "Notifications",
    ]);
    const absence = (options: { sick?: boolean; vacation?: boolean }) =>
      dashboard(options, "da").views[3]?.sections.flatMap((section) => section.cards);
    expect(absence({ sick: false })).toEqual([
      { type: "custom:aula-connect-children-card", look_switch: false },
      { type: "custom:aula-connect-presence-card", sick: false },
    ]);
    expect(absence({ vacation: false })).toEqual([
      { type: "custom:aula-connect-children-card", look_switch: false },
      { type: "custom:aula-connect-presence-card", vacation: false },
    ]);
    expect(absence({ sick: false, vacation: false })).toEqual([
      { type: "custom:aula-connect-children-card", look_switch: false },
      { type: "custom:aula-connect-presence-card", sick: false, vacation: false },
    ]);
  });
});

describe("the dashboard's settings", () => {
  it("gives each card the settings it has, and only those: none of the things to bring of old", () => {
    const packing = [{ subject: "Idræt", items: ["Idrætstaske"] }];
    const things = [{ name: "Idrætstaske", contents: [{ thing: "Håndklæde" }] }];
    const people = [{ child: "1001", person: "person.ida" }];
    const generated = dashboard(
      {
        children: [1001],
        packing,
        people,
        expand_abbreviations: false,
        sick_message: "{name} er syg.",
        sender: "Lise",
        pack_icons: { idrætstaske: "mdi:bag-personal" },
        things,
      },
      "da",
    );
    const types = (type: string): Record<string, unknown>[] =>
      generated.views
        .flatMap((view) => view.sections.flatMap((section) => section.cards))
        .filter((item) => item.type === `custom:${type}`)
        .map((item) => ({ ...item }));
    expect(types("aula-connect-overview-card")).toEqual([
      {
        type: "custom:aula-connect-overview-card",
        children: [1001],
        expand_abbreviations: false,
        sick_message: "{name} er syg.",
        sender: "Lise",
      },
    ]);
    expect(types("aula-connect-week-card")).toEqual([
      {
        type: "custom:aula-connect-week-card",
        children: [1001],
        expand_abbreviations: false,
      },
    ]);
    expect(types("aula-connect-presence-card")).toEqual([
      {
        type: "custom:aula-connect-presence-card",
        children: [1001],
        sick_message: "{name} er syg.",
        sender: "Lise",
      },
    ]);
    expect(types("aula-connect-children-card")[0]).toEqual({
      type: "custom:aula-connect-children-card",
      children: [1001],
      people,
    });
    expect(types("aula-connect-children-card")[1]).toMatchObject({ people, look_switch: false });
  });

  it("is edited in Home Assistant's own form, and suggests its title and icon", () => {
    const editor = AulaConnectStrategy.getConfigElement();
    expect(editor).toBeInstanceOf(AulaConnectDashboardEditor);
    expect(AulaConnectStrategy.getCreateSuggestions()).toEqual({
      title: "Aula",
      icon: "mdi:school-outline",
    });
  });
});
