import { describe, expect, it } from "vitest";

import {
  contrast,
  css,
  isDark,
  mix,
  onFill,
  parseColor,
  READABLE,
  readableOn,
  themeColors,
} from "../../src/model/colors.ts";

describe("a theme's colour", () => {
  it("is read as hex or rgb(), and nothing else", () => {
    expect(parseColor(" #03A9F4 ")).toEqual([3, 169, 244]);
    expect(parseColor("#fff")).toEqual([255, 255, 255]);
    expect(parseColor("rgb(28, 28, 28)")).toEqual([28, 28, 28]);
    expect(parseColor("rgba(28 28 28 / 50%)")).toEqual([28, 28, 28]);
    expect(parseColor("var(--primary)")).toBeUndefined();
    expect(parseColor("")).toBeUndefined();
  });

  it("is mixed, compared and written as CSS writes it", () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21);
    expect(contrast([255, 255, 255], [0, 0, 0])).toBeCloseTo(21);
    expect(contrast([1, 1, 1], [1, 1, 1])).toBe(1);
    expect(mix([0, 100, 200], [255, 255, 255], 0.5)).toEqual([128, 178, 228]);
    expect(css([1, 2, 3])).toBe("rgb(1, 2, 3)");
    expect(isDark([28, 28, 28])).toBe(true);
    expect(isDark([250, 250, 250])).toBe(false);
  });
});

describe("Komme/gå's colours", () => {
  it("put black or white text on a fill, whichever stands out more", () => {
    expect(onFill([3, 169, 244])).toEqual([0, 0, 0]);
    expect(onFill([0, 40, 120])).toEqual([255, 255, 255]);
  });

  it("darken an accent on a light card and lighten it on a dark one until it can be read", () => {
    const light: [number, number, number] = [255, 255, 255];
    const dark: [number, number, number] = [28, 28, 28];
    const onLight = readableOn([3, 169, 244], light);
    expect(contrast(onLight, light)).toBeGreaterThanOrEqual(READABLE);
    expect(readableOn([0, 0, 120], light)).toEqual([0, 0, 120]);
    const onDark = readableOn([0, 40, 120], dark);
    expect(contrast(onDark, dark)).toBeGreaterThanOrEqual(READABLE);
    // On a surface halfway between black and white, only white itself is read on it.
    expect(readableOn([0, 0, 0], [114, 114, 114])).toEqual([255, 255, 255]);
  });

  it("are set as custom properties", () => {
    expect(themeColors([3, 169, 244], [219, 68, 55], [255, 255, 255])).toEqual({
      "--kg-on-primary": "rgb(0, 0, 0)",
      "--kg-on-error": "rgb(0, 0, 0)",
      "--kg-accent": css(readableOn([3, 169, 244], [255, 255, 255])),
      "--kg-error": css(readableOn([219, 68, 55], [255, 255, 255])),
    });
  });

  it("keep the error red where it is darkened until it can be read", () => {
    for (const surface of [
      [255, 255, 255],
      [28, 28, 28],
    ] as const) {
      const [red, green, blue] = readableOn([219, 68, 55], surface);
      expect(contrast([red, green, blue], surface)).toBeGreaterThanOrEqual(READABLE);
      expect(red).toBeGreaterThan(2 * Math.max(green, blue));
    }
  });
});
