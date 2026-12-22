import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decodersFrom, pdfLibrary, type OpenPdf } from "../../src/ui/pdf-library.ts";
import { MOST_PIXELS, PdfView, REST } from "../../src/ui/pdf.ts";
import { present } from "../fake-hass.ts";
import { fakePdf, type FakePdf } from "../fixtures/pdf.ts";

type Seen = (target: Element, isIntersecting: boolean) => void;

let see: Seen;
let watched: Element[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  watched = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        see = (target, isIntersecting) => {
          callback(
            [{ target, isIntersecting } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          );
        };
      }
      observe(target: Element): void {
        watched.push(target);
      }
      disconnect(): void {
        watched = [];
      }
    },
  );
  vi.stubGlobal("devicePixelRatio", 2);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

async function rested(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** A box on the page, 300 pixels wide and 400 high, whose pages are as wide. */
function box(width = 300): HTMLElement {
  const found = document.createElement("div");
  document.body.append(found);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  return found;
}

async function shown(pdf: FakePdf, width?: number): Promise<{ view: PdfView; into: HTMLElement }> {
  const view = new PdfView("/file", vi.fn(), () => Promise.resolve(pdf.open));
  await rested();
  const into = box(width);
  view.mount(into);
  return { view, into };
}

describe("a PDF's pages", () => {
  it("are drawn as they near the screen, as sharp as it is, and let go of further away", async () => {
    const pdf = fakePdf();
    const { into } = await shown(pdf);
    const [first, second] = [...into.querySelectorAll<HTMLElement>(".pdf-page")];
    expect(watched).toEqual([first, second]);
    expect(first?.getAttribute("aria-label")).toBe("1 / 2");
    expect(pdf.drawn).toEqual([]);
    see(present(second), true);
    await rested();
    expect(pdf.drawn).toEqual([[2, 600, 450]]);
    expect(second?.style.aspectRatio).toMatch(/^1\.333/);
    const canvas = present(second?.querySelector("canvas"));
    see(present(second), false);
    expect(second?.querySelector("canvas")).toBeNull();
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    see(document.body, true);
    await rested();
    expect(pdf.drawn).toHaveLength(1);
  });

  it("are drawn with no more pixels than a phone's browser draws", async () => {
    const pdf = fakePdf();
    const { into } = await shown(pdf, 5000);
    see(present(into.querySelector(".pdf-page")), true);
    await rested();
    const [, width, height] = present(pdf.drawn[0]);
    expect(width * height).toBeLessThanOrEqual(MOST_PIXELS);
    expect(width * height).toBeGreaterThan(MOST_PIXELS * 0.99);
  });

  it("say where one cannot be drawn, and one gone meanwhile says nothing", async () => {
    const pdf = fakePdf();
    pdf.broken.add(1).add(2);
    const { into } = await shown(pdf);
    const [first, second] = [...into.querySelectorAll<HTMLElement>(".pdf-page")];
    see(present(first), true);
    see(present(second), true);
    see(present(second), false);
    await rested();
    expect(first?.classList.contains("is-failed")).toBe(true);
    expect(second?.classList.contains("is-failed")).toBe(false);
  });

  it("are not drawn once they are gone while they were read or drawn", async () => {
    const pdf = fakePdf();
    const { into } = await shown(pdf);
    const page = present(into.querySelector(".pdf-page"));
    see(page, true);
    see(page, false);
    await rested();
    expect(pdf.drawn).toEqual([]);
    see(page, true);
    while (pdf.drawn.length === 0) await Promise.resolve();
    see(page, false);
    await rested();
    expect(page.querySelector("canvas")).toBeNull();
  });
});

describe("a PDF's zoom", () => {
  it("keeps the middle where it is, and draws the pages anew once it rests", async () => {
    const pdf = fakePdf();
    const { view, into } = await shown(pdf);
    see(present(into.querySelector(".pdf-page")), true);
    await rested();
    into.scrollTop = 100;
    view.step(true);
    view.step(true);
    expect(view.zoom).toBe(2.25);
    expect(into.style.getPropertyValue("--pdf-zoom")).toBe("2.25");
    expect(into.scrollTop).toBe((100 + 200) * 2.25 - 200);
    expect(into.scrollLeft).toBe(150 * 2.25 - 150);
    expect(pdf.drawn).toHaveLength(1);
    vi.advanceTimersByTime(REST);
    await rested();
    expect(pdf.drawn).toHaveLength(2);
    view.step(true);
    view.step(true);
    expect(view.zoom).toBe(4);
    for (let i = 0; i < 5; i++) view.step(false);
    expect(view.zoom).toBe(1);
  });

  it("follows two fingers, and leaves one to scroll", async () => {
    const { view, into } = await shown(fakePdf());
    const touch = (type: string, ...places: [number, number][]): Event => {
      const event = new Event(type, { cancelable: true });
      const touches = places.map(([clientX, clientY]) => ({ clientX, clientY }));
      Object.defineProperty(event, "touches", { value: touches });
      into.dispatchEvent(event);
      return event;
    };
    touch("touchstart", [100, 100]);
    expect(touch("touchmove", [100, 150]).defaultPrevented).toBe(false);
    touch("touchstart", [100, 100], [200, 100]);
    expect(touch("touchmove", [50, 100], [250, 100]).defaultPrevented).toBe(true);
    expect(view.zoom).toBe(2);
    touch("touchmove", [50, 100]);
    expect(view.zoom).toBe(2);
    expect(into.scrollLeft).toBe(150);
  });

  it("follows a trackpad's pinch, and leaves the wheel to scroll", async () => {
    const { view, into } = await shown(fakePdf());
    const wheel = (ctrlKey: boolean): Event => {
      const event = new WheelEvent("wheel", { deltaY: -30, cancelable: true });
      Object.defineProperty(event, "ctrlKey", { value: ctrlKey });
      into.dispatchEvent(event);
      return event;
    };
    expect(wheel(false).defaultPrevented).toBe(false);
    expect(view.zoom).toBe(1);
    expect(wheel(true).defaultPrevented).toBe(true);
    expect(view.zoom).toBeCloseTo(Math.exp(0.3));
  });
});

describe("a PDF opened", () => {
  it("tells that it cannot be shown", async () => {
    const changed = vi.fn();
    const view = new PdfView("/file", changed, () => Promise.reject(new Error("404")));
    expect(view.status).toBe("loading");
    view.step(true);
    await rested();
    expect(view.status).toBe("failed");
    expect(changed).toHaveBeenCalledTimes(1);
    view.mount(box());
    expect(watched).toEqual([]);
    view.destroy();
  });

  it("is let go of, also before the library or the PDF has come", async () => {
    const pdf = fakePdf();
    const changed = vi.fn();
    const early = new PdfView("/file", changed, () => Promise.resolve(pdf.open));
    early.destroy();
    await rested();
    expect(pdf.opened).toEqual([]);
    const late = new PdfView("/file", changed, () => Promise.resolve(pdf.open));
    await Promise.resolve();
    late.destroy();
    await rested();
    expect(changed).not.toHaveBeenCalled();
    pdf.destroyed = 0;
    const { view } = await shown(pdf);
    view.destroy();
    view.destroy();
    await rested();
    expect(pdf.destroyed).toBe(2);
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("the library that draws a PDF", () => {
  it("is read from beside the bundle, once, and again where it could not be", async () => {
    await expect(pdfLibrary()).rejects.toThrow();
    const base = pathToFileURL("tests/fixtures/pdf/card.js").href;
    const open = await pdfLibrary(base);
    expect(await pdfLibrary("file:///elsewhere/")).toBe(open);
    const opened = (open as unknown as OpenPdf & ((file: string) => Record<string, unknown>))(
      "/api/file",
    ) as unknown as { asked: Record<string, unknown>; worker: string };
    expect(opened.asked).toMatchObject({ url: "/api/file", disableRange: true });
    expect(opened.worker).toMatch(/\/fixtures\/pdf\/aula-connect-pdf-worker\.js\?v=/);
  });

  it("reads the decoders of scanned pictures from beside the bundle too", async () => {
    const asked = vi.fn((url: string) =>
      Promise.resolve({
        ok: !url.includes("gone"),
        status: 404,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(3)),
      }),
    );
    vi.stubGlobal("fetch", asked);
    const decoders = new (decodersFrom("https://ha.example/hacsfiles/card/card.js?x=1"))();
    await expect(decoders.fetch({ filename: "jbig2.wasm" })).resolves.toHaveLength(3);
    expect(asked.mock.calls[0]?.[0]).toMatch(
      /^https:\/\/ha\.example\/hacsfiles\/card\/jbig2\.wasm\?v=/,
    );
    await expect(decoders.fetch({ filename: "gone.wasm" })).rejects.toThrow("gone.wasm: 404");
  });
});
