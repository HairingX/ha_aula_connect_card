/**
 * The Aula Connect dashboard, `strategy: {type: custom:aula-connect}`: a sections view with the
 * children's bar, the overview and the cards that act, and the overview's pages as Home Assistant's
 * tabs, or as subviews with `tabs` off.
 *
 * @packageDocumentation
 */

import { checkApi, fetchChildren, sendThrough } from "./core/api.ts";
import { translator } from "./core/i18n.ts";
import type { HomeAssistant, Read } from "./core/types.ts";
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
  PRESENCE_CARD,
} from "./config/family.ts";
import { WEEK_CARD } from "./config/week.ts";
import { sharedWith } from "./config/dashboard.ts";
import { AulaConnectDashboardEditor, DASHBOARD_EDITOR } from "./ui/dashboard-editor.ts";

/** The dashboard strategy's name, after `custom:`. */
export const DASHBOARD_STRATEGY = "aula-connect";

/** The dashboard's icon. */
const ICON = "mdi:school-outline";

/** The repository's README, where the dashboard is described. */
export const DOCUMENTATION = "https://github.com/HairingX/ha_aula_connect_card";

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
  readonly tabs?: unknown;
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

// A page of the overview: one section, the whole width; a tab of its own, or reached from the
// overview with a back arrow.
function page(
  title: string,
  path: string,
  icon: string,
  cards: readonly CardConfig[],
  tab: boolean,
): ViewConfig {
  return {
    title,
    path,
    icon,
    subview: !tab,
    type: "sections",
    max_columns: 2,
    sections: [{ type: "grid", column_span: 2, cards }],
  };
}

/**
 * Builds the dashboard: the overview's view, the children's bar over it, the whole width; and its
 * pages, each under the bar: Important, Week, Coming and going, one card with the times, Absence, unless `sick`
 * and `vacation` leave both out, and the pickup people as tabs, and News, Pictures, Messages, Contacts and Notifications where
 * `reads` has the news, the pictures, the messages, the contact lists and what is unread, or is
 * undefined; the pages are Home Assistant's tabs, or subviews where `tabs` is false. Each card is
 * given the settings of `config` it has.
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
  // Absence is a tab of Coming and going; where one half is left out, the other half alone, and where both
  // are, no tab.
  const presence = of(PRESENCE_CARD, {
    ...(config.sick === false ? { sick: false } : {}),
    ...(config.vacation === false ? { vacation: false } : {}),
  });
  const overview = of(OVERVIEW_CARD);
  const tab = config.tabs !== false;
  const pageOf = (title: string, path: string, icon: string, cards: readonly CardConfig[]) =>
    page(title, path, icon, cards, tab);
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
      pageOf(t("navImportant"), DEFAULT_PATHS.important, "mdi:flag-outline", [
        bar(false),
        of(IMPORTANT_CARD),
      ]),
      pageOf(t("navWeek"), DEFAULT_PATHS.week, "mdi:calendar-week", [bar(false), of(WEEK_CARD)]),
      pageOf(t("navPresence"), DEFAULT_PATHS.absence, ABSENCE_ICON, [bar(false), presence]),
      ...(allows("news")
        ? [pageOf(t("navNews"), DEFAULT_PATHS.news, NEWS_ICON, [bar(false), of(NEWS_CARD)])]
        : []),
      ...(allows("gallery")
        ? [
            pageOf(t("navGallery"), DEFAULT_PATHS.gallery, GALLERY_ICON, [
              bar(false),
              of(GALLERY_CARD),
            ]),
          ]
        : []),
      ...(allows("messages")
        ? [
            pageOf(t("navMessages"), DEFAULT_PATHS.messages, MESSAGES_ICON, [
              bar(false),
              of(MESSAGES_CARD),
            ]),
          ]
        : []),
      ...(allows("contacts")
        ? [
            pageOf(t("navContacts"), DEFAULT_PATHS.contacts, CONTACTS_ICON, [
              bar(false),
              of(CONTACTS_CARD),
            ]),
          ]
        : []),
      ...(allows("unread")
        ? [
            pageOf(t("navNotifications"), DEFAULT_PATHS.notifications, NOTIFICATIONS_ICON, [
              bar(false),
              of(NOTIFICATIONS_CARD),
            ]),
          ]
        : []),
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
   * where Aula Connect speaks another API, or the children cannot be listed, or are listed as none,
   * as Aula Connect lists them until its entries have loaded.
   */
  static async generate(
    config: DashboardOptions,
    hass: Pick<HomeAssistant, "language" | "connection" | "callWS">,
  ): Promise<{ title: string; views: ViewConfig[] }> {
    const children = await checkApi(sendThrough(hass))
      .then(() => fetchChildren(hass.connection))
      .catch(() => undefined);
    return dashboard(
      config,
      hass.language,
      children && children.length > 0
        ? new Set(children.flatMap((child) => child.reads))
        : undefined,
    );
  }
}

/** What Home Assistant lists a strategy by, in the dashboard's picker. */
export interface CustomStrategyEntry {
  /** The strategy's name, after `custom:`. */
  readonly type: string;
  /** What it builds. */
  readonly strategyType: "dashboard";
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
 * Defines the dashboard strategy's element and its editor's, and lists the strategy, unless it is
 * defined already, as when a dashboard loads the bundle twice. Tells whether it defined them.
 */
export function registerStrategy(): boolean {
  const tag = `ll-strategy-dashboard-${DASHBOARD_STRATEGY}`;
  if (customElements.get(tag)) return false;
  customElements.define(tag, AulaConnectStrategy);
  customElements.define(DASHBOARD_EDITOR, AulaConnectDashboardEditor);
  (window.customStrategies ??= []).push({
    type: DASHBOARD_STRATEGY,
    strategyType: "dashboard",
    name: "Aula Connect",
    description: "The children's day, important, week plan and week, and what to act on in Aula.",
    documentationURL: `${DOCUMENTATION}#dashboard`,
  });
  return true;
}
