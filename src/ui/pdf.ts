/**
 * A PDF on the whole screen: its pages under each other, each drawn as it nears the screen, zoomed
 * by two fingers, a trackpad or its buttons.
 *
 * @packageDocumentation
 */

import { ref } from "lit/directives/ref.js";
import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import { icon } from "./primitives.ts";
import { pdfLibrary, type OpenPdf, type PdfDocument, type PdfLoading } from "./pdf-library.ts";
import { saveButton, viewerBar } from "./viewer.ts";

/** The largest scale a PDF is zoomed to. */
const MOST = 4;

/** How much a press of a zoom button zooms. */
const STEP = 1.5;

/** How long the zoom rests before the pages are drawn anew at their new size, in milliseconds. */
export const REST = 150;

/** The most pixels a page is drawn with, as a phone's browser draws nothing on a larger canvas. */
export const MOST_PIXELS = 12_000_000;

/** The shape a page has until it is read: A4, upright. */
const A4 = 210 / 297;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Page {
  readonly pdf: PdfDocument;
  readonly holder: HTMLElement;
  /** Whether it is near the screen. */
  near: boolean;
  /** Counts what is asked to be drawn, so that only the last is shown. */
  asked: number;
}

/** A PDF as it is shown, from when it is opened until it is let go of. */
export class PdfView {
  /** Whether it is on its way, shown, or could not be shown. */
  status: "loading" | "shown" | "failed" = "loading";
  /** How large the pages are shown, from 1, as wide as the screen. */
  zoom = 1;
  readonly #changed: () => void;
  #loading: PdfLoading | undefined;
  #document: PdfDocument | undefined;
  #gone = false;
  #pages: Page[] = [];
  #box: HTMLElement | undefined;
  #observer: IntersectionObserver | undefined;
  #resting: ReturnType<typeof setTimeout> | undefined;
  #pinch: { readonly spread: number; readonly zoom: number } | undefined;

  /** Opens the PDF at `file`; `changed` is called as it comes, fails or is zoomed. */
  constructor(file: string, changed: () => void, library: () => Promise<OpenPdf> = pdfLibrary) {
    this.#changed = changed;
    void this.#open(file, library);
  }

  async #open(file: string, library: () => Promise<OpenPdf>): Promise<void> {
    try {
      const open = await library();
      if (this.#gone) return;
      this.#loading = open(file);
      this.#document = await this.#loading.promise;
      this.status = "shown";
    } catch {
      this.status = "failed";
    }
    if (!this.#gone) this.#changed();
  }

  /** Lets go of the PDF, and of what is being drawn. */
  destroy(): void {
    this.#gone = true;
    this.mount(undefined);
    this.#loading?.destroy().catch(() => undefined);
  }

  /** Shows the pages in `box`, or with undefined no longer; to be given to the box as a reference. */
  readonly mount = (box: Element | undefined): void => {
    clearTimeout(this.#resting);
    this.#observer?.disconnect();
    this.#observer = undefined;
    for (const page of this.#pages) this.#drop(page);
    this.#pages = [];
    this.#box = undefined;
    const pdf = this.#document;
    if (!(box instanceof HTMLElement) || !pdf) return;
    this.#box = box;
    box.addEventListener("touchstart", this.#touched, { passive: true });
    box.addEventListener("touchmove", this.#pinched, { passive: false });
    box.addEventListener("wheel", this.#wheeled, { passive: false });
    this.#pages = Array.from({ length: pdf.numPages }, (_, index) => {
      const holder = document.createElement("div");
      holder.className = "pdf-page";
      holder.setAttribute("role", "img");
      holder.setAttribute("aria-label", `${String(index + 1)} / ${String(pdf.numPages)}`);
      holder.style.aspectRatio = String(A4);
      return { pdf, holder, near: false, asked: 0 };
    });
    const pages = document.createElement("div");
    pages.className = "pdf-pages";
    pages.append(...this.#pages.map((page) => page.holder));
    box.replaceChildren(pages);
    // About a screen ahead, and no page further away keeps its picture, as a phone has only so
    // much memory for them.
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = this.#pages.findIndex((page) => page.holder === entry.target);
          const page = this.#pages[index];
          if (!page) continue;
          page.near = entry.isIntersecting;
          if (page.near) void this.#draw(page, index);
          else this.#drop(page);
        }
      },
      { root: box, rootMargin: "100% 0px" },
    );
    this.#observer = observer;
    for (const page of this.#pages) observer.observe(page.holder);
  };

  #drop(page: Page): void {
    page.asked += 1;
    // An empty canvas gives its memory back at once, not when it is next collected.
    for (const canvas of page.holder.querySelectorAll("canvas")) canvas.width = canvas.height = 0;
    page.holder.replaceChildren();
  }

  async #draw(page: Page, index: number): Promise<void> {
    const asked = ++page.asked;
    const { pdf, holder } = page;
    try {
      const read = await pdf.getPage(index + 1);
      if (asked !== page.asked) return;
      const whole = read.getViewport({ scale: 1 });
      holder.style.aspectRatio = String(whole.width / whole.height);
      const wanted =
        (holder.clientWidth / whole.width) * Math.max(1, Math.min(devicePixelRatio, 3));
      const most = Math.sqrt(MOST_PIXELS / (whole.width * whole.height));
      const viewport = read.getViewport({ scale: Math.min(wanted, most) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      await read.render({ canvas, viewport }).promise;
      // The page drawn before stands until the new one is whole.
      if (asked === page.asked) holder.replaceChildren(canvas);
    } catch {
      if (asked === page.asked) holder.classList.add("is-failed");
    }
  }

  /** Zooms in by a step, or out. */
  step(closer: boolean): void {
    this.#zoomTo(this.zoom * (closer ? STEP : 1 / STEP));
  }

  // Zooms with the place `at` of the box, its middle by itself, kept where it is.
  #zoomTo(wanted: number, at?: Point): void {
    const box = this.#box;
    if (!box) return;
    const zoom = Math.min(MOST, Math.max(1, wanted));
    if (zoom === this.zoom) return;
    const by = zoom / this.zoom;
    const { x, y } = at ?? { x: box.clientWidth / 2, y: box.clientHeight / 2 };
    const left = (box.scrollLeft + x) * by - x;
    const top = (box.scrollTop + y) * by - y;
    this.zoom = zoom;
    box.style.setProperty("--pdf-zoom", String(zoom));
    box.scrollLeft = left;
    box.scrollTop = top;
    clearTimeout(this.#resting);
    this.#resting = setTimeout(() => {
      this.#pages.forEach((page, index) => {
        if (page.near) void this.#draw(page, index);
      });
    }, REST);
    this.#changed();
  }

  readonly #touched = (event: TouchEvent): void => {
    const [first, second] = event.touches;
    this.#pinch = first && second ? { spread: spread(first, second), zoom: this.zoom } : undefined;
  };

  readonly #pinched = (event: TouchEvent): void => {
    const [first, second] = event.touches;
    if (!this.#pinch || !first || !second) return;
    event.preventDefault();
    this.#zoomTo(
      (this.#pinch.zoom * spread(first, second)) / Math.max(1, this.#pinch.spread),
      this.#place((first.clientX + second.clientX) / 2, (first.clientY + second.clientY) / 2),
    );
  };

  // With the control key, as a trackpad's pinch sends it, the wheel zooms.
  readonly #wheeled = (event: WheelEvent): void => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    this.#zoomTo(
      this.zoom * Math.exp(-Math.min(50, Math.max(-50, event.deltaY)) / 100),
      this.#place(event.clientX, event.clientY),
    );
  };

  #place(x: number, y: number): Point | undefined {
    const box = this.#box?.getBoundingClientRect();
    return box && { x: x - box.left, y: y - box.top };
  }
}

function spread(first: Touch, second: Touch): number {
  return Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
}

/** Shows a PDF on the whole screen, with its file to save, also where it cannot be shown. */
export function pdfViewer(
  view: PdfView,
  file: { readonly name: string; readonly file: string },
  back: () => void,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const zoom = (closer: boolean, label: string, name: string, off: boolean): TemplateResult =>
    html`<button
      class="viewer-button"
      type="button"
      aria-label=${label}
      ?disabled=${off}
      @click=${() => {
        view.step(closer);
      }}
    >
      ${icon(name)}
    </button>`;
  return html`<dialog
    class="viewer is-pdf"
    aria-label=${file.name}
    @cancel=${(event: Event) => {
      event.preventDefault();
      back();
    }}
  >
    ${viewerBar(
      file.name,
      back,
      t("kgBack"),
      html`${
        view.status === "shown"
          ? html`${zoom(false, t("viewerSmaller"), "mdi:magnify-minus-outline", view.zoom <= 1)}
            ${zoom(true, t("viewerLarger"), "mdi:magnify-plus-outline", view.zoom >= MOST)}`
          : nothing
      }
      ${saveButton(file.file, file.name, ctx)}`,
    )}
    ${
      view.status === "shown"
        ? html`<div class="pdf-box" tabindex="0" ${ref(view.mount)}></div>`
        : html`<div class="viewer-stage">
            ${
              view.status === "failed"
                ? html`<p class="viewer-none">${t("viewerCannotShow")}</p>`
                : html`<span class="viewer-spinner" aria-hidden="true"></span>`
            }
          </div>`
    }
    <span class="sr" role="status">${view.status === "loading" ? t("viewerLoading") : ""}</span>
  </dialog>`;
}
