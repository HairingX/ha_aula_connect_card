/**
 * The gallery, `custom:aula-connect-gallery-card`: the newest albums of Aula's gallery for the
 * logins the children the children's bar shows are read through, those with new pictures marked,
 * each opened on a tap.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import { fetchAlbums } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { Album, HomeAssistant } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { familyForm, GALLERY_CARD, resolveImportantConfig } from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { galleryView } from "../model/gallery.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { renderGallery } from "../ui/gallery.ts";
import { Loads } from "../ui/loads.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The gallery. */
export class AulaConnectGalleryCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  readonly #albums = new Loads<Album[]>(() => {
    this.requestUpdate();
  });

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

  // The albums are asked again each time Aula Connect tells they changed; with an older Aula
  // Connect, each quarter of an hour while the gallery is shown.
  protected override content(
    view: FamilyView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const quarter = `${ctx.today}|${String(Math.floor(ctx.minute / 15))}`;
    const loads = sourcesOf(view.children, "gallery").map((entry) => ({
      entry,
      ...this.#albums.get(
        entry.entry_id,
        this.feeds.version(this.connection, entry.entry_id, "albums", quarter),
        () => fetchAlbums(this.callWS, entry.entry_id),
      ),
    }));
    return renderGallery(
      galleryView(loads, ctx.zone),
      view.children.map((item) => item.child),
      ctx,
      this,
      () => {
        this.#albums.refresh();
      },
      this.refresher(
        "albums",
        loads.map(({ entry }) => entry.entry_id),
        () => {
          this.#albums.refresh();
        },
      ),
    );
  }

  protected override emptySize(): number {
    return 4;
  }
}
