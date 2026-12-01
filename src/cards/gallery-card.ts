/**
 * The gallery, `custom:aula-connect-gallery-card`: the newest albums of Aula's gallery for the
 * logins the children the children's bar shows are read through, those with unseen pictures marked,
 * each opened on a tap.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { HomeAssistant } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { familyForm, GALLERY_CARD, resolveImportantConfig } from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { galleryView, type AlbumsLoad } from "../model/gallery.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { openAlbum, openAlbumById, renderGallery } from "../ui/gallery.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The gallery. */
export class AulaConnectGalleryCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = [
    ["album", 0],
    ["billede", 0],
  ] as const;

  /** Returns the form of the visual editor. */
  static getConfigForm(): ConfigForm {
    return familyForm(GALLERY_CARD);
  }

  /** Returns a configuration that works as it is: the defaults follow later versions. */
  static getStubConfig(hass?: HomeAssistant): Promise<{ type: string }> {
    return stub(GALLERY_CARD, hass);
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
    const loads = sourcesOf(view.children, "gallery").map((entry) => ({
      entry,
      ...this.feeds.get(this.connection, entry.entry_id, "albums"),
    }));
    this.#follow(loads, ctx);
    return renderGallery(
      galleryView(loads, ctx.zone),
      view.children.map((item) => item.child),
      ctx,
      this,
      () => {
        this.requestUpdate();
      },
      this.refresher(
        "albums",
        loads.map(({ entry }) => entry.entry_id),
        "albums",
      ),
    );
  }

  // An album or a picture the page's address names opens once the albums have come; one not among
  // the newest is read by its id.
  #follow(loads: readonly AlbumsLoad[], ctx: ViewContext): void {
    this.follow((address) => {
      const [first] = loads;
      if (first === undefined) return "addressNotShared";
      if (loads.some((load) => load.loading)) return "wait";
      const [album = "", picture] = address.ids;
      const item = galleryView(loads, ctx.zone).items.find(
        (found) => String(found.album.id) === album,
      );
      if (!item && !/^\d+$/.test(album)) return "addressGone";
      const shown = picture === undefined ? undefined : Number(picture);
      const changed = (): void => {
        this.requestUpdate();
      };
      const key = `album|${album}`;
      return () => {
        if (item) openAlbum(item, this.listedChildren(), this, key, changed, shown);
        else
          openAlbumById(
            first.entry,
            Number(album),
            this.listedChildren(),
            this,
            key,
            changed,
            shown,
          );
      };
    });
  }

  protected override emptySize(): number {
    return 4;
  }
}
