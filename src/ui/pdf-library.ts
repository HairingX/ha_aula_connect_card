/**
 * The library that draws a PDF's pages, read from beside the bundle only once a PDF is opened, as
 * it weighs more than the cards do.
 *
 * @packageDocumentation
 */

import type * as PdfJs from "pdfjs-dist/legacy/build/pdf.mjs";

/** A PDF opened, whose pages are asked for one at a time. */
export type PdfDocument = PdfJs.PDFDocumentProxy;

/** A PDF on its way: its document once it has come, and the way to let go of it. */
export interface PdfLoading {
  /** The document, once it can be asked for its pages. */
  readonly promise: Promise<PdfDocument>;
  /** Lets go of the document and what draws it. */
  destroy(): Promise<void>;
}

/** Opens the PDF at an address. */
export type OpenPdf = (file: string) => PdfLoading;

/** The files the build puts beside the bundle, by what they are. */
export const PDF_FILES = {
  library: "aula-connect-pdf.js",
  worker: "aula-connect-pdf-worker.js",
} as const;

type Library = Pick<typeof PdfJs, "getDocument" | "GlobalWorkerOptions">;

// Home Assistant has a browser keep a file for a month, so each version asks by its own address.
function beside(name: string, base: string): string {
  return new URL(`./${name}?v=${__CARD_VERSION__}`, base).href;
}

/**
 * Reads the decoders of the pictures scanners write from beside the bundle, as the library asks
 * for them by name.
 */
export function decodersFrom(base: string): new () => {
  fetch(asked: { filename: string }): Promise<Uint8Array>;
} {
  return class {
    async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
      const answer = await fetch(beside(filename, base));
      if (!answer.ok) throw new Error(`${filename}: ${String(answer.status)}`);
      return new Uint8Array(await answer.arrayBuffer());
    }
  };
}

let reading: Promise<OpenPdf> | undefined;

/**
 * Reads the library, once for the page, from beside `base`; one that could not be read is asked
 * for again the next time.
 */
export function pdfLibrary(base: string = import.meta.url): Promise<OpenPdf> {
  reading ??= (import(/* @vite-ignore */ beside(PDF_FILES.library, base)) as Promise<Library>).then(
    ({ getDocument, GlobalWorkerOptions }) => {
      GlobalWorkerOptions.workerSrc = beside(PDF_FILES.worker, base);
      return (file) =>
        getDocument({
          url: file,
          // Read whole, as every part asked for by itself is read from Aula by itself.
          disableRange: true,
          wasmUrl: "./",
          useWorkerFetch: false,
          BinaryDataFactory: decodersFrom(base),
        });
    },
    (error: unknown) => {
      reading = undefined;
      throw error;
    },
  );
  return reading;
}
