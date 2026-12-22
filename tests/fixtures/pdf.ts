/**
 * A made-up PDF of two pages, in place of the library that draws one.
 *
 * @packageDocumentation
 */

import type { OpenPdf } from "../../src/ui/pdf-library.ts";

/** What was drawn: the page, and the canvas's size. */
export type Drawn = readonly [page: number, width: number, height: number];

/** A made-up PDF, and what has been done with it. */
export interface FakePdf {
  /** Opens it, as the library does. */
  readonly open: OpenPdf;
  /** The addresses it was opened at. */
  readonly opened: string[];
  /** Each page drawn. */
  readonly drawn: Drawn[];
  /** How many times it was let go of. */
  destroyed: number;
  /** The pages that cannot be read. */
  readonly broken: Set<number>;
}

/** Makes a PDF whose first page is upright and whose second lies down. */
export function fakePdf(): FakePdf {
  const pdf: FakePdf = {
    opened: [],
    drawn: [],
    destroyed: 0,
    broken: new Set(),
    open: ((file: string) => {
      pdf.opened.push(file);
      return {
        promise: Promise.resolve({
          numPages: 2,
          getPage: (number: number) => {
            if (pdf.broken.has(number)) return Promise.reject(new Error("broken"));
            const [width, height] = number === 1 ? [600, 800] : [800, 600];
            return Promise.resolve({
              getViewport: ({ scale }: { scale: number }) => ({
                width: width * scale,
                height: height * scale,
              }),
              render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
                pdf.drawn.push([number, canvas.width, canvas.height]);
                return { promise: Promise.resolve() };
              },
            });
          },
        }),
        destroy: () => {
          pdf.destroyed += 1;
          return pdf.destroyed > 1 ? Promise.reject(new Error("gone")) : Promise.resolve();
        },
      };
    }) as unknown as OpenPdf,
  };
  return pdf;
}
