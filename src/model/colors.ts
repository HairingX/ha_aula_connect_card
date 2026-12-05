/**
 * The colours Komme/gå derives from Home Assistant's theme, each worked out to be read: a filled
 * button's text black or white, whichever stands out more from its fill, and the accent and error
 * colours mixed toward black on a light card and toward white on a dark one until they reach
 * 4.5:1 against it.
 *
 * @packageDocumentation
 */

/** A colour as red, green and blue from 0 to 255. */
export type Rgb = readonly [number, number, number];

/** The contrast text and lines need against what they stand on. */
export const READABLE = 4.5;

/** Returns a CSS colour written as hex or `rgb()`; undefined for any other way of writing it. */
export function parseColor(text: string): Rgb | undefined {
  const value = text.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(value)?.[1];
  if (hex !== undefined) {
    const full = hex.length === 3 ? hex.replace(/./g, (digit) => digit + digit) : hex;
    const part = (at: number): number => parseInt(full.slice(at, at + 2), 16);
    return [part(0), part(2), part(4)];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(value);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : undefined;
}

function linear(part: number): number {
  const c = part / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance([red, green, blue]: Rgb): number {
  const [r, g, b] = [linear(red), linear(green), linear(blue)];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Returns the contrast of two colours, from 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** Returns `color` mixed toward `toward` by `share`, from 0 to 1. */
export function mix(color: Rgb, toward: Rgb, share: number): Rgb {
  const [r, g, b] = color;
  const [tr, tg, tb] = toward;
  const step = (from: number, to: number): number => Math.round(from + (to - from) * share);
  return [step(r, tr), step(g, tg), step(b, tb)];
}

/** Returns a colour as CSS writes it. */
export function css([r, g, b]: Rgb): string {
  return `rgb(${String(r)}, ${String(g)}, ${String(b)})`;
}

const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

/** Tells whether a surface is dark, so that colours on it are mixed toward white. */
export function isDark(surface: Rgb): boolean {
  return contrast(surface, WHITE) > contrast(surface, BLACK);
}

/** Returns the text of a filled button: black or white, whichever stands out more from `fill`. */
export function onFill(fill: Rgb): Rgb {
  return contrast(fill, BLACK) >= contrast(fill, WHITE) ? BLACK : WHITE;
}

/**
 * Returns `color` mixed toward black on a light `surface` and white on a dark one, in steps of 5%,
 * until it reaches 4.5:1 against it.
 */
export function readableOn(color: Rgb, surface: Rgb): Rgb {
  const toward = isDark(surface) ? WHITE : BLACK;
  for (let step = 0; step < 20; step++) {
    const mixed = mix(color, toward, step / 20);
    if (contrast(mixed, surface) >= READABLE) return mixed;
  }
  return toward;
}

/** Returns the error colour's text on `surface`: 80% toward black on light, 60% toward white on dark. */
export function errorOn(error: Rgb, surface: Rgb): Rgb {
  return isDark(surface) ? mix(error, WHITE, 0.6) : mix(error, BLACK, 0.8);
}

/** The colours derived from a theme, as CSS custom properties. */
export function themeColors(
  primary: Rgb,
  error: Rgb,
  surface: Rgb,
): Readonly<Record<string, string>> {
  return {
    "--kg-on-primary": css(onFill(primary)),
    "--kg-on-error": css(onFill(error)),
    "--kg-accent": css(readableOn(primary, surface)),
    "--kg-error": css(errorOn(error, surface)),
  };
}
