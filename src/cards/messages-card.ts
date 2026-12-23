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
import type { CommonConfig } from "../config/common.ts";
import { resolveImportantConfig } from "../config/family.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { onEntryForgotten } from "../core/feeds.ts";
import { messagesView, withOlder, type ThreadsLoad } from "../model/messages.ts";
import { AulaCard } from "../ui/card.ts";
import { openThread, openThreadById, renderMessages, type Changed } from "../ui/messages.ts";
import { readThreads } from "../ui/read-marks.ts";
import { ReadOn } from "../ui/read-on.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The messages. */
export class AulaConnectMessagesCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = ["thread", "threadfile"] as const;
  readonly #readOn = new ReadOn(this);
  #unwatchForgotten: (() => void) | undefined;

  // The threads read further back are the list's while it is shown: shown anew, or its login
  // loaded anew, it starts again from the newest.
  override connectedCallback(): void {
    super.connectedCallback();
    this.#unwatchForgotten = onEntryForgotten(() => {
      this.#readOn.forget();
      this.requestUpdate();
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#unwatchForgotten?.();
    this.#readOn.forget();
  }

  readonly #changed: Changed = (threadId, read) => {
    this.#readOn.mark(threadId, read);
    this.requestUpdate();
  };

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
  ): FamilyView {
    return familyView(snapshot, config.children, ctx.today);
  }

  // None where no login lets the user read them.
  protected override content(
    view: FamilyView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const logins = sourcesOf(view.children, "messages");
    const [first] = logins;
    let more: boolean | undefined;
    const loads = logins.map((entry): ThreadsLoad => {
      const feed = this.feeds.get(this.connection, entry.entry_id, "messages");
      if (entry !== first || !feed.data)
        return { entry, ...feed, data: readThreads(feed.data?.threads) };
      more = feed.data.more;
      const older = this.#readOn.older(entry.entry_id);
      const newest = new Set(feed.data.threads.map((thread) => thread.id));
      return {
        entry,
        ...feed,
        data: readThreads(withOlder(feed.data.threads, older)),
        pages: new Map([...this.#readOn.pages].filter(([id]) => !newest.has(id))),
      };
    });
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
      this.#changed,
      this.refresher(
        "thread",
        logins.map((entry) => entry.entry_id),
        "messages",
      ),
      this.#readOn.foot(more, ctx.t),
    );
  }

  // A thread the page's address names opens once the threads have come, one not among the newest
  // by its id; one marked sensitive opens to say that it is read in Aula.
  #follow(loads: readonly ThreadsLoad[], ctx: ViewContext): void {
    this.follow((address) => {
      const [first] = loads;
      if (first === undefined) return "addressNotShared";
      if (loads.some((load) => load.loading)) return "wait";
      const [id = "", file] = address.ids;
      const all = messagesView(loads, ctx.zone, this.listedChildren());
      const item = all.items.find((found) => String(found.thread.id) === id);
      if (!item && !/^\d+$/.test(id)) return "addressGone";
      const changed = this.#changed;
      return () => {
        if (item) openThread(item, all, this, `thread|${id}`, changed, file);
        else
          openThreadById(
            first.entry,
            Number(id),
            all,
            this.listedChildren(),
            this,
            `thread|${id}`,
            changed,
            file,
          );
      };
    });
  }

  protected override emptySize(): number {
    return 4;
  }
}
