/**
 * The news feed, `custom:aula-connect-news-card`: the newest posts of Aula's news feed for the
 * logins the children the children's bar shows are read through, the unread and the important
 * marked, each read whole on a tap.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { HomeAssistant } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { familyForm, NEWS_CARD, resolveImportantConfig } from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { newsView, type PostsLoad } from "../model/news.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { openPost, renderNews } from "../ui/news.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The most posts the feed shows. */
export const MAX_POSTS = 20;

/** The news feed. */
export class AulaConnectNewsCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = [["opslag", 0]] as const;

  /** Returns the form of the visual editor. */
  static getConfigForm(): ConfigForm {
    return familyForm(NEWS_CARD);
  }

  /** Returns a configuration that works as it is: the defaults follow later versions. */
  static getStubConfig(hass?: HomeAssistant): Promise<{ type: string }> {
    return stub(NEWS_CARD, hass);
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

  protected override content(
    view: FamilyView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const loads = sourcesOf(view.children, "news").map((entry) => ({
      entry,
      ...this.feeds.get(this.connection, entry.entry_id, "posts"),
    }));
    this.#follow(loads, ctx);
    return renderNews(
      newsView(
        loads,
        ctx.zone,
        view.children.map((item) => item.child),
        ctx.today,
      ),
      ctx,
      this,
      MAX_POSTS,
      () => {
        this.requestUpdate();
      },
      this.refresher(
        "posts",
        loads.map(({ entry }) => entry.entry_id),
        "posts",
      ),
    );
  }

  // A post the page's address names opens once the posts have come, whichever child it is for.
  #follow(loads: readonly PostsLoad[], ctx: ViewContext): void {
    this.follow((address) => {
      if (loads.length === 0) return "addressNotShared";
      if (loads.some((load) => load.loading)) return "wait";
      const all = newsView(loads, ctx.zone, this.listedChildren(), ctx.today);
      const item = all.items.find((found) => String(found.post.id) === address.ids[0]);
      if (!item) return "addressGone";
      return () => {
        openPost(item, all, this, `post|${String(item.post.id)}`, () => {
          this.requestUpdate();
        });
      };
    });
  }

  protected override emptySize(): number {
    return 4;
  }
}
