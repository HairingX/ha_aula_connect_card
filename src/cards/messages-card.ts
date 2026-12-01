/**
 * The messages, `custom:aula-connect-messages-card`: the newest threads of Aula's messages for the
 * logins the children the children's bar shows are read through, where their options allow
 * reading them, the unread marked, each read on a tap.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { HomeAssistant } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { familyForm, MESSAGES_CARD, resolveImportantConfig } from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { messagesView, type ThreadsLoad } from "../model/messages.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { openThread, openThreadById, renderMessages } from "../ui/messages.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The messages. */
export class AulaConnectMessagesCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = [["traad", 0]] as const;

  /** Returns the form of the visual editor. */
  static getConfigForm(): ConfigForm {
    return familyForm(MESSAGES_CARD);
  }

  /** Returns a configuration that works as it is: the defaults follow later versions. */
  static getStubConfig(hass?: HomeAssistant): Promise<{ type: string }> {
    return stub(MESSAGES_CARD, hass);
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

  // None where no login lets the user read them.
  protected override content(
    view: FamilyView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const logins = sourcesOf(view.children, "messages");
    const loads = logins.map((entry) => ({
      entry,
      ...this.feeds.get(this.connection, entry.entry_id, "messages"),
    }));
    this.#follow(loads, ctx);
    return renderMessages(
      logins.length === 0
        ? undefined
        : messagesView(
            loads,
            ctx.zone,
            view.children.map((item) => item.child),
          ),
      ctx,
      this,
      () => {
        this.requestUpdate();
      },
      this.refresher(
        "threads",
        logins.map((entry) => entry.entry_id),
        "messages",
      ),
    );
  }

  // A thread the page's address names opens once the threads have come, one not among the newest
  // by its id; one marked sensitive opens to say that it is read in Aula.
  #follow(loads: readonly ThreadsLoad[], ctx: ViewContext): void {
    this.follow((address) => {
      const [first] = loads;
      if (first === undefined) return "addressNotShared";
      if (loads.some((load) => load.loading)) return "wait";
      const [id = ""] = address.ids;
      const all = messagesView(loads, ctx.zone, this.listedChildren());
      const item = all.items.find((found) => String(found.thread.id) === id);
      if (!item && !/^\d+$/.test(id)) return "addressGone";
      const changed = (): void => {
        this.requestUpdate();
      };
      return () => {
        if (item) openThread(item, all, this, `thread|${id}`, changed);
        else
          openThreadById(
            first.entry,
            Number(id),
            all,
            this.listedChildren(),
            this,
            `thread|${id}`,
            changed,
          );
      };
    });
  }

  protected override emptySize(): number {
    return 4;
  }
}
