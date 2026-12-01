/**
 * The Aula Connect dashboard, `strategy: {type: custom:aula-connect}`: a sections view with the
 * children's bar, the overview and the cards that act, and the overview's pages as subviews; and
 * a section for one child, `strategy: {type: custom:aula-connect-child, child_id: ...}`.
 *
 * @packageDocumentation
 */

import { fetchChildren } from "./core/api.ts";
import { translator } from "./core/i18n.ts";
import type { HomeAssistant, Read } from "./core/types.ts";
import { DAY_CARD } from "./config/day.ts";
import {
  ABSENCE_ICON,
  CHILDREN_CARD,
  DEFAULT_PATHS,
  GALLERY_CARD,
  GALLERY_ICON,
  IMPORTANT_CARD,
  MESSAGES_CARD,
  CONTACTS_CARD,
  CONTACTS_ICON,
  MESSAGES_ICON,
  NEWS_CARD,
  NEWS_ICON,
  NOTIFICATIONS_CARD,
  NOTIFICATIONS_ICON,
  OVERVIEW_CARD,
  SICK_CARD,
  ABSENCE_CARD,
  VACATION_CARD,
} from "./config/family.ts";
import { WEEK_CARD } from "./config/week.ts";
import { WEEKPLAN_CARD } from "./config/weekplan.ts";
import { sharedWith } from "./config/dashboard.ts";
import { AulaConnectDashboardEditor, DASHBOARD_EDITOR } from "./ui/dashboard-editor.ts";

/** The dashboard strategy's name, after `custom:`. */
export const DASHBOARD_STRATEGY = "aula-connect";

/** The dashboard's icon. */
const ICON = "mdi:school-outline";

/** The repository's README, where the dashboard is described. */
export const DOCUMENTATION = "https://github.com/HairingX/ha_aula_connect_card";

/** The child's section strategy's name, after `custom:`. */
export const CHILD_STRATEGY = "aula-connect-child";

/** A card of a generated view. */
type CardConfig = Readonly<Record<string, unknown>>;

/** A section of a generated view. */
export interface SectionConfig {
  /** Always a grid. */
  readonly type: "grid";
  /** How many of the view's columns it takes. */
  readonly column_span?: number;
  /** Its cards. */
  readonly cards: readonly CardConfig[];
}

/** A generated view. */
export interface ViewConfig {
  /** Its title. */
  readonly title: string;
  /** Its path in the dashboard. */
  readonly path: string;
  /** Its icon. */
  readonly icon?: string;
  /** Whether it is reached only from another view, with a back arrow. */
  readonly subview?: boolean;
  /** Always sections. */
  readonly type: "sections";
  /** The most columns it has. */
  readonly max_columns: number;
  /** Its sections. */
  readonly sections: readonly SectionConfig[];
}

/** What the dashboard strategy is configured with: its parts, and the cards' shared settings. */
interface DashboardOptions {
  readonly children?: unknown;
  readonly sick?: unknown;
  readonly vacation?: unknown;
  readonly [shared: string]: unknown;
}

function card(
  type: string,
  children: unknown,
  extra: CardConfig = {},
  shared: unknown = {},
): CardConfig {
  return {
    type: `custom:${type}`,
    ...(Array.isArray(children) && children.length > 0 ? { children } : {}),
    ...sharedWith(type, shared),
    ...extra,
  };
}

// A page of the overview: one section, the whole width.
function page(title: string, path: string, icon: string, cards: readonly CardConfig[]): ViewConfig {
  return {
    title,
    path,
    icon,
    subview: true,
    type: "sections",
    max_columns: 2,
    sections: [{ type: "grid", column_span: 2, cards }],
  };
}

/**
 * Builds the dashboard: the overview's view, the children's bar over it, the whole width; and its
 * pages, each under the bar: Vigtigt, Uge, Fravær with the Fravær card, unless `sick` and
 * `vacation` leave both out, and Nyheder, Billeder, Beskeder, Kontakter and Notifikationer where
 * `reads` has the news, the pictures, the messages, the contact lists and what is unread, or is
 * undefined. Each card is given the
 * settings of `config` it has.
 */
export function dashboard(
  config: DashboardOptions,
  language: string | undefined,
  reads?: ReadonlySet<Read>,
): { title: string; views: ViewConfig[] } {
  const t = translator(language);
  const { children } = config;
  const allows = (read: Read): boolean => reads === undefined || reads.has(read);
  const of = (type: string, extra: CardConfig = {}): CardConfig =>
    card(type, children, extra, config);
  const bar = (looks: boolean): CardConfig =>
    of(CHILDREN_CARD, looks ? {} : { look_switch: false });
  // Fravær is one card; where one half is left out, the card of the other half alone.
  const absence =
    config.sick === false
      ? config.vacation === false
        ? undefined
        : of(VACATION_CARD)
      : of(config.vacation === false ? SICK_CARD : ABSENCE_CARD);
  const overview = of(OVERVIEW_CARD, absence ? {} : { paths: { absence: false } });
  return {
    title: "Aula",
    views: [
      {
        title: "Aula",
        path: "aula",
        icon: ICON,
        type: "sections",
        max_columns: 3,
        sections: [{ type: "grid", column_span: 3, cards: [bar(true), overview] }],
      },
      page(t("navImportant"), DEFAULT_PATHS.important, "mdi:flag-outline", [
        bar(false),
        of(IMPORTANT_CARD),
      ]),
      page(t("navWeek"), DEFAULT_PATHS.week, "mdi:calendar-week", [bar(false), of(WEEK_CARD)]),
      ...(absence
        ? [page(t("navAbsence"), DEFAULT_PATHS.absence, ABSENCE_ICON, [bar(false), absence])]
        : []),
      ...(allows("news")
        ? [page(t("navNews"), DEFAULT_PATHS.news, NEWS_ICON, [bar(false), of(NEWS_CARD)])]
        : []),
      ...(allows("gallery")
        ? [
            page(t("navGallery"), DEFAULT_PATHS.gallery, GALLERY_ICON, [
              bar(false),
              of(GALLERY_CARD),
            ]),
          ]
        : []),
      ...(allows("messages")
        ? [
            page(t("navMessages"), DEFAULT_PATHS.messages, MESSAGES_ICON, [
              bar(false),
              of(MESSAGES_CARD),
            ]),
          ]
        : []),
      ...(allows("contacts")
        ? [
            page(t("navContacts"), DEFAULT_PATHS.contacts, CONTACTS_ICON, [
              bar(false),
              of(CONTACTS_CARD),
            ]),
          ]
        : []),
      ...(allows("unread")
        ? [
            page(t("navNotifications"), DEFAULT_PATHS.notifications, NOTIFICATIONS_ICON, [
              bar(false),
              of(NOTIFICATIONS_CARD),
            ]),
          ]
        : []),
    ],
  };
}

/**
 * Builds a child's section: its name, its school day and its week plan, and reporting it sick.
 * The name is the child's as Aula Connect lists it; without the list, the section has none.
 */
export async function childSection(
  config: { readonly child_id?: unknown },
  hass: Pick<HomeAssistant, "callWS">,
): Promise<SectionConfig> {
  const id = Number(config.child_id);
  if (!Number.isSafeInteger(id)) throw new Error("child_id: must be a child id, such as 1001");
  const list = await fetchChildren(hass.callWS).catch(() => []);
  const name = list.find((child) => child.child_id === id)?.first_name;
  const children = [id];
  return {
    type: "grid",
    cards: [
      ...(name === undefined ? [] : [{ type: "heading", heading: name, heading_style: "title" }]),
      card(DAY_CARD, children),
      card(WEEKPLAN_CARD, children),
      card(SICK_CARD, children),
    ],
  };
}

/** The dashboard strategy's element: Home Assistant asks its class for the dashboard. */
export class AulaConnectStrategy extends HTMLElement {
  /** Returns the visual editor of the dashboard's configuration. */
  static getConfigElement(): HTMLElement {
    return document.createElement(DASHBOARD_EDITOR);
  }

  /** Suggests the new dashboard's title and icon. */
  static getCreateSuggestions(): { title: string; icon: string } {
    return { title: "Aula", icon: ICON };
  }

  /**
   * Builds the dashboard, with the pages of what the user may read through Aula Connect; every page
   * where the children cannot be listed.
   */
  static async generate(
    config: DashboardOptions,
    hass: Pick<HomeAssistant, "language" | "callWS">,
  ): Promise<{ title: string; views: ViewConfig[] }> {
    const children = await fetchChildren(hass.callWS).catch(() => undefined);
    return dashboard(
      config,
      hass.language,
      children && new Set(children.flatMap((child) => child.reads)),
    );
  }
}

/** The child's section strategy's element: Home Assistant asks its class for the section. */
export class AulaConnectChildStrategy extends HTMLElement {
  /** Builds the child's section. */
  static generate(
    config: { readonly child_id?: unknown },
    hass: Pick<HomeAssistant, "callWS">,
  ): Promise<SectionConfig> {
    return childSection(config, hass);
  }
}

/** What Home Assistant lists a strategy by, in the dashboard's and the section's pickers. */
export interface CustomStrategyEntry {
  /** The strategy's name, after `custom:`. */
  readonly type: string;
  /** What it builds. */
  readonly strategyType: "dashboard" | "section";
  /** Its name. */
  readonly name: string;
  /** What it builds, in words. */
  readonly description: string;
  /** Its documentation. */
  readonly documentationURL: string;
}

declare global {
  interface Window {
    customStrategies?: CustomStrategyEntry[];
  }
}

/**
 * Defines the strategies' elements and lists them, unless they are defined already, as when a
 * dashboard loads the bundle twice. Tells whether it defined them.
 */
export function registerStrategies(): boolean {
  const tag = `ll-strategy-dashboard-${DASHBOARD_STRATEGY}`;
  if (customElements.get(tag)) return false;
  customElements.define(tag, AulaConnectStrategy);
  customElements.define(`ll-strategy-section-${CHILD_STRATEGY}`, AulaConnectChildStrategy);
  customElements.define(DASHBOARD_EDITOR, AulaConnectDashboardEditor);
  (window.customStrategies ??= []).push(
    {
      type: DASHBOARD_STRATEGY,
      strategyType: "dashboard",
      name: "Aula Connect",
      description: "The children's day, important, week plan and week, and what to act on in Aula.",
      documentationURL: `${DOCUMENTATION}#dashboard`,
    },
    {
      type: CHILD_STRATEGY,
      strategyType: "section",
      name: "Aula Connect · Child",
      description: "One child's school day and week plan, and reporting it sick.",
      documentationURL: `${DOCUMENTATION}#a-childs-section`,
    },
  );
  return true;
}
