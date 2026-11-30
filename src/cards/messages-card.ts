/**
 * The messages, `custom:aula-connect-messages-card`: the newest threads of Aula's messages for the
 * logins the children the children's bar shows are read through, where their options allow
 * reading them, the unread marked, each read on a tap.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import { fetchMessages } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { HomeAssistant, MessageThread } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { familyForm, MESSAGES_CARD, resolveImportantConfig } from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { messagesView } from "../model/messages.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { Loads } from "../ui/loads.ts";
import { renderMessages } from "../ui/messages.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The messages. */
export class AulaConnectMessagesCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  readonly #threads = new Loads<MessageThread[]>(() => {
    this.requestUpdate();
  });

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

  // The threads are asked again each time Aula Connect tells they changed, and with an older Aula
  // Connect each quarter of an hour while they are shown; none where no login lets the user read them.
  protected override content(
    view: FamilyView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const quarter = `${ctx.today}|${String(Math.floor(ctx.minute / 15))}`;
    const logins = sourcesOf(view.children, "messages");
    const loads = logins.map((entry) => ({
      entry,
      ...this.#threads.get(
        entry.entry_id,
        this.feeds.version(this.connection, entry.entry_id, "threads", quarter),
        () => fetchMessages(this.callWS, entry.entry_id),
      ),
    }));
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
        this.#threads.refresh();
      },
      this.refresher(
        "threads",
        logins.map((entry) => entry.entry_id),
        () => {
          this.#threads.refresh();
        },
      ),
    );
  }

  protected override emptySize(): number {
    return 4;
  }
}
