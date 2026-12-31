/**
 * What is attached to a post or a message: its pictures and videos as tiles and its other files as
 * lines, the pictures, videos and PDFs opened over the window they are attached in, and every
 * file saved from it.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import { safeLink } from "../core/rich.ts";
import type { Attachment } from "../core/types.ts";
import type { Address, WindowKind } from "./address.ts";
import type { CardState } from "./card.ts";
import { PdfView, pdfViewer } from "./pdf.ts";
import { aula, icon } from "./primitives.ts";
import { leaveLook, newLook, picture, saveButton, viewer, type Exhibit } from "./viewer.ts";

/** An attachment whose file Home Assistant has an address of. */
export type Kept = Attachment & { readonly file: string };

type Shown =
  | { readonly kind: "media"; readonly all: readonly Kept[]; readonly item: Kept }
  | { readonly kind: "pdf"; readonly item: Kept; readonly view: PdfView };

const ICONS: Readonly<Record<Attachment["format"], string>> = {
  picture: "mdi:image-outline",
  video: "mdi:video-outline",
  sound: "mdi:volume-high",
  pdf: "mdi:file-pdf-box",
  file: "mdi:file-outline",
  unknown: "mdi:file-outline",
};

const isKept = (item: Attachment): item is Kept => item.file !== null;
const isMedia = (item: Attachment): boolean =>
  isKept(item) && (item.format === "picture" || item.format === "video");
const mediaOf = (list: readonly Attachment[]): readonly Kept[] =>
  list.filter(isKept).filter(isMedia);

/** Returns what names a file in the page's address: the last part of its own, which stays the same. */
export function fileKey(file: string): string {
  const [path = ""] = file.split("?");
  return path.slice(path.lastIndexOf("/") + 1);
}

function exhibit(item: Kept): Exhibit {
  return {
    id: fileKey(item.file),
    video: item.format === "video",
    alt: item.name,
    thumbnail: item.preview,
    large: item.format === "video" ? item.preview : null,
    file: item.file,
    name: item.name,
  };
}

/** What is attached in one window, and which of it is open over the window. */
export class Attachments {
  readonly #state: CardState;
  readonly #kind: WindowKind;
  readonly #window: Address;
  readonly #lists: () => readonly (readonly Attachment[])[];
  readonly #named: boolean;
  readonly #look = newLook();
  #shown: Shown | undefined;

  /**
   * `window` is the address of the window it is attached in, `kind` that of a file open over it,
   * and `lists` gives what is attached in the window, each post's or message's by itself. With
   * `named`, a picture on the whole screen is told by its name rather than by its place.
   */
  constructor(
    state: CardState,
    window: Address,
    kind: WindowKind,
    lists: () => readonly (readonly Attachment[])[],
    named = false,
  ) {
    this.#state = state;
    this.#window = window;
    this.#kind = kind;
    this.#lists = lists;
    this.#named = named;
  }

  /** Returns the address of the window with the file named `key` open over it. */
  address(key: string): Address {
    return { kind: this.#kind, ids: [...this.#window.ids, key] };
  }

  /** Opens the file named `key` over the window, as the page's address names it; tells whether it is there. */
  openNamed(key: string): boolean {
    for (const list of this.#lists()) {
      const found = list.filter(isKept).find((item) => fileKey(item.file) === key);
      if (found && (found.format === "pdf" || isMedia(found))) {
        this.#open(found, list);
        return true;
      }
    }
    return false;
  }

  /** Follows the browser's back and forward between the window and what is open over it. */
  follows(address: Address | undefined): boolean {
    if (!address || this.#window.ids.some((id, index) => address.ids[index] !== id)) return false;
    if (address.kind === this.#window.kind) {
      this.leave();
      return true;
    }
    return address.kind === this.#kind && this.openNamed(String(address.ids.at(-1)));
  }

  /** Lets go of what is open over the window. */
  leave(): void {
    if (this.#shown?.kind === "pdf") this.#shown.view.destroy();
    this.#shown = undefined;
    leaveLook(this.#look);
  }

  #open(item: Kept, list: readonly Attachment[]): void {
    this.leave();
    if (item.format === "pdf") {
      const view = new PdfView(item.file, () => {
        this.#state.requestUpdate();
      });
      this.#shown = { kind: "pdf", item, view };
      return;
    }
    this.#shown = { kind: "media", all: mediaOf(list), item };
  }

  /** Returns what opens a picture, a video or a PDF of `list` over the window, as a tap on it does. */
  tapped(item: Kept, list: readonly Attachment[]): () => void {
    return () => {
      this.#open(item, list);
      this.#state.readdress(this.address(fileKey(item.file)), true);
      this.#state.requestUpdate();
    };
  }

  readonly #back = (): void => {
    this.leave();
    this.#state.stepBack(this.#window);
    this.#state.requestUpdate();
  };

  /** Shows what is attached to a post or a message; nothing where nothing is. */
  list(list: readonly Attachment[], ctx: ViewContext): unknown {
    const media = mediaOf(list);
    const rest = list.filter((item) => !isMedia(item));
    return html`${
      media.length > 0
        ? html`<ul class="attached-media">
            ${media.map((item, index) => this.#tile(item, index, media.length, list, ctx))}
          </ul>`
        : nothing
    }${
      rest.length > 0
        ? html`<ul class="news-files">
            ${rest.map((item) => this.#line(item, list, ctx))}
          </ul>`
        : nothing
    }`;
  }

  #tile(
    item: Kept,
    index: number,
    total: number,
    list: readonly Attachment[],
    ctx: ViewContext,
  ): TemplateResult {
    const video = item.format === "video";
    // A picture without a small one is its own, which the browser keeps for when it is opened.
    const small = item.preview ?? (video ? null : item.file);
    const what = ctx.t(video ? "galleryVideo" : "galleryPicture", { n: index + 1, total });
    return html`<li>
      <button
        class="gallery-thumb"
        type="button"
        aria-haspopup="dialog"
        aria-label=${`${what}: ${item.name}`}
        @click=${this.tapped(item, list)}
      >
        ${small ? picture(small) : icon(ICONS[item.format], "gallery-none")}
        ${video ? icon("mdi:play-circle", "gallery-play") : nothing}
      </button>
    </li>`;
  }

  // A PDF opens over the window and a sound plays in its line; any other file is only saved. What
  // is elsewhere on the web opens there, and a document of Aula's own in Aula alone.
  #line(item: Attachment, list: readonly Attachment[], ctx: ViewContext): TemplateResult {
    const name = aula(item.name, ctx);
    if (isKept(item)) {
      const pdf = item.format === "pdf";
      return html`<li>
        ${icon(ICONS[item.format])}
        ${
          pdf
            ? html`<button
                class="attached-open"
                type="button"
                aria-haspopup="dialog"
                @click=${this.tapped(item, list)}
              >
                ${name}
              </button>`
            : html`<span class="attached-name">${name}</span>`
        }
        ${saveButton(item.file, item.name, ctx, "attached-save")}
        ${
          item.format === "sound"
            ? html`<audio
                controls
                preload="none"
                src=${item.file}
                aria-label=${item.name}
                @play=${this.#plays(true)}
                @pause=${this.#plays(false)}
                @ended=${this.#plays(false)}
              ></audio>`
            : nothing
        }
      </li>`;
    }
    const href = safeLink(item.url);
    const elsewhere = item.kind === "link" ? "mdi:link-variant" : ICONS[item.format];
    return html`<li>
      ${icon(item.kind === "document" ? "mdi:file-document-outline" : elsewhere)}
      ${href ? html`<a href=${href} target="_blank" rel="noopener noreferrer">${name}</a>` : name}
      ${
        item.kind === "document"
          ? html`<span class="msg-files-note">${ctx.t("messageAttachmentInAula")}</span>`
          : nothing
      }
    </li>`;
  }

  #plays(playing: boolean): () => void {
    return () => {
      this.#look.playing = playing;
      this.#state.requestUpdate();
    };
  }

  /** Shows what is open over the window; nothing while nothing is. The window stays open while it plays. */
  over(ctx: ViewContext): unknown {
    const shown = this.#shown;
    if (this.#look.playing) this.#state.keep();
    if (shown === undefined) return nothing;
    if (shown.kind === "pdf") return pdfViewer(shown.view, shown.item, this.#back, ctx);
    const { all, item } = shown;
    const index = all.indexOf(item);
    const go = (to: number): (() => void) | undefined => {
      const other = all[to];
      return (
        other &&
        ((): void => {
          this.#shown = { kind: "media", all, item: other };
          this.#state.readdress(this.address(fileKey(other.file)));
        })
      );
    };
    return viewer(
      exhibit(item),
      this.#look,
      {
        what: this.#named
          ? item.name
          : ctx.t(item.format === "video" ? "galleryVideo" : "galleryPicture", {
              n: index + 1,
              total: all.length,
            }),
        near: [all[index + 1], all[index - 1]].map((near) =>
          near?.format === "picture" ? near.file : null,
        ),
        previous: go(index - 1),
        next: go(index + 1),
        back: this.#back,
        backLabel: ctx.t("kgBack"),
        facts: [],
        caption: undefined,
      },
      this.#state,
      ctx,
    );
  }
}
