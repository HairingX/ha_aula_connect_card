/**
 * The overview of what is unread, `custom:aula-connect-notifications-card`: what Aula's
 * notifications leave unread to the guardian of the login the children's unread is read through,
 * by Aula's areas, an area's items each opening its window, and clearing Aula's notifications
 * where the login allows it.
 *
 * @packageDocumentation
 */

import type { NotificationKinds } from "../core/limits.ts";
import type { TemplateResult } from "lit/html.js";

import { fetchNotificationItems } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { NotificationItems, Read } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { DEFAULT_PATHS, resolveImportantConfig } from "../config/family.ts";
import { familyView, sourceOf, sourcesOf, type FamilyView } from "../model/family.ts";
import { areaNamed, itemPath } from "../model/notifications.ts";
import { currentArea, writeArea } from "../ui/address.ts";
import { AulaCard } from "../ui/card.ts";
import { openClear, renderNotifications } from "../ui/notifications.ts";
import { turnedOff } from "../ui/primitives.ts";
import { readHere, stillUnread } from "../ui/read-marks.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The children's view, and what clearing each kind of what is unread does, as Aula Connect tells it. */
type NotificationsView = FamilyView & { readonly kinds: NotificationKinds };

/** The overview of what is unread. */
export class AulaConnectNotificationsCard extends AulaCard<CommonConfig, NotificationsView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override readonly origin = "notifications";
  readonly #items = this.loads<NotificationItems>();
  /** The area the card last showed, as the page's address writes it. */
  #area: string | undefined;

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected override resolve(raw: unknown): CommonConfig {
    return resolveImportantConfig(raw);
  }

  protected override view(
    snapshot: StoreSnapshot,
    config: CommonConfig,
    ctx: ViewContext,
  ): NotificationsView {
    return {
      ...familyView(snapshot, config.children, ctx.today),
      kinds: snapshot.notificationKinds,
    };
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
    view: NotificationsView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const entry = sourceOf(view.children, "unread");
    if (entry === undefined) return turnedOff("notificationsOff", ctx.t);
    const told = this.feeds.get(this.connection, entry.entry_id, "unread");
    const unread = { ...told, data: stillUnread(told.data) };
    const { kinds } = view;
    const area = areaNamed(currentArea() ?? null);
    this.#area = area?.slug;
    // Asked by what Aula Connect says is unread, as what was read here changes nothing in it yet.
    const now = area && told.data?.[area.kind];
    const load =
      area &&
      now &&
      this.#items.get(`${entry.entry_id}|${area.kind}`, JSON.stringify(now), () =>
        fetchNotificationItems(this.callWS, entry.entry_id, area.kind),
      );
    const items = load && {
      ...load,
      data: load.data && {
        ...load.data,
        items: load.data.items.filter((item) => !readHere(item)),
      },
    };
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
        kinds,
        choose: (chosen) => {
          writeArea(chosen?.slug);
          this.requestUpdate();
        },
        clear: (kind) => {
          openClear(
            this,
            entry,
            kinds,
            kind,
            () => this.feeds.get(this.connection, entry.entry_id, "unread").data,
            items?.data?.notifications,
            () => {
              this.#items.refresh();
            },
          );
        },
        refresh: this.refresher("notification", [entry.entry_id], "unread", () => {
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
