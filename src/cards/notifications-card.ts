/**
 * The overview of what is unread, `custom:aula-connect-notifications-card`: what Aula's
 * notifications leave unread to the guardian of the login the children's unread is read through,
 * by Aula's areas, an area's items each opening its window, and clearing Aula's notifications
 * where the login allows it.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import { fetchNotificationItems } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { HomeAssistant, NotificationItems, Read } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import {
  DEFAULT_PATHS,
  familyForm,
  NOTIFICATIONS_CARD,
  resolveImportantConfig,
} from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { familyView, sourceOf, sourcesOf, type FamilyView } from "../model/family.ts";
import { areaNamed, itemPath } from "../model/notifications.ts";
import { currentArea, writeArea } from "../ui/address.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { Loads } from "../ui/loads.ts";
import { openClear, renderNotifications } from "../ui/notifications.ts";
import { turnedOff } from "../ui/primitives.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The overview of what is unread. */
export class AulaConnectNotificationsCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  readonly #items = new Loads<NotificationItems>(() => {
    this.requestUpdate();
  });
  /** The area the card last showed, as the page's address writes it. */
  #area: string | undefined;

  /** Returns the form of the visual editor. */
  static getConfigForm(): ConfigForm {
    return familyForm(NOTIFICATIONS_CARD);
  }

  /** Returns a configuration that works as it is: the defaults follow later versions. */
  static getStubConfig(hass?: HomeAssistant): Promise<{ type: string }> {
    return stub(NOTIFICATIONS_CARD, hass);
  }

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected override resolve(raw: unknown): CommonConfig {
    return resolveImportantConfig(raw);
  }

  protected override view(snapshot: StoreSnapshot, config: CommonConfig): FamilyView {
    return familyView(snapshot, config.children);
  }

  // After ten minutes without a touch on a wall, every area is shown again.
  protected override idle(): void {
    super.idle();
    writeArea(undefined);
    this.requestUpdate();
  }

  protected override leftPage(): void {
    if (this.#area !== undefined && currentArea() === this.#area) writeArea(undefined);
  }

  // An area's items are asked when it is shown, and again each time what is unread of it changes.
  protected override content(
    view: FamilyView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const entry = sourceOf(view.children, "unread");
    if (entry === undefined) return turnedOff("notificationsOff", ctx.t);
    const unread = this.feeds.get(this.connection, entry.entry_id, "unread");
    const area = areaNamed(currentArea() ?? null);
    this.#area = area?.slug;
    const now = area && unread.data?.[area.kind];
    const items =
      area &&
      now &&
      this.#items.get(`${entry.entry_id}|${area.kind}`, now.map((item) => item.id).join(), () =>
        fetchNotificationItems(this.callWS, entry.entry_id, area.kind),
      );
    const reads = new Set<Read>(
      (["news", "gallery", "messages"] as const).filter(
        (read) => sourcesOf(view.children, read).length > 0,
      ),
    );
    return renderNotifications(
      {
        unread,
        area,
        items,
        pathOf: (item, kind) => itemPath(item, kind, reads, DEFAULT_PATHS),
        clears: entry.allowed.includes("clear_notifications"),
        choose: (chosen) => {
          writeArea(chosen?.slug);
          this.requestUpdate();
        },
        clear: (kind) => {
          openClear(
            this,
            entry,
            kind,
            () => this.feeds.get(this.connection, entry.entry_id, "unread").data,
            items?.data?.notifications,
            () => {
              this.#items.refresh();
            },
          );
        },
        refresh: this.refresher("notifications", [entry.entry_id], "unread", () => {
          this.#items.refresh();
        }),
      },
      this,
      ctx,
    );
  }

  protected override emptySize(): number {
    return 4;
  }
}
