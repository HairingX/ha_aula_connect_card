import { afterEach, describe, expect, it, vi } from "vitest";

import { css, onFill, readableOn, type Rgb } from "../../src/model/colors.ts";
import { applyTheme } from "../../src/ui/presence.ts";

const WHITE: Rgb = [255, 255, 255];

/** Stands for the browser, which gives a colour's computed value as `rgb()` however it was written. */
function resolving(colors: Readonly<Record<string, string>>): void {
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    const style = real(element);
    return new Proxy(style, {
      get(target, key) {
        if (key === "color") return colors[target.color] ?? target.color;
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === "function" ? (value as () => unknown).bind(target) : value;
      },
    });
  });
}

function host(theme: Readonly<Record<string, string>>, shadow = true): HTMLElement {
  const element = document.createElement("div");
  if (shadow) element.attachShadow({ mode: "open" });
  for (const [name, value] of Object.entries(theme)) element.style.setProperty(name, value);
  document.body.append(element);
  return element;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("Komme/gå's colours", () => {
  it("are worked out from a theme's colour however it is written", () => {
    resolving({ rebeccapurple: "rgb(102, 51, 153)" });
    const element = host({ "--primary-color": "rebeccapurple" });
    applyTheme(element, "");
    expect(element.style.getPropertyValue("--kg-accent")).toBe(
      css(readableOn([102, 51, 153], WHITE)),
    );
    expect(element.style.getPropertyValue("--kg-on-primary")).toBe(css(onFill([102, 51, 153])));
    expect(element.shadowRoot?.childNodes).toHaveLength(0);
    const plain = host({ "--primary-color": "rebeccapurple" }, false);
    applyTheme(plain, "");
    expect(plain.style.getPropertyValue("--kg-accent")).toBe(
      css(readableOn([102, 51, 153], WHITE)),
    );
    expect(plain.childNodes).toHaveLength(0);
  });

  it("fall back to Home Assistant's own where a colour cannot be read", () => {
    resolving({});
    const element = host({ "--primary-color": "oklch(0.7 0.1 200)", "--error-color": "nonsense" });
    applyTheme(element, "");
    expect(element.style.getPropertyValue("--kg-accent")).toBe(
      css(readableOn([3, 169, 244], WHITE)),
    );
    expect(element.style.getPropertyValue("--kg-on-error")).toBe(css(onFill([219, 68, 55])));
  });
});
