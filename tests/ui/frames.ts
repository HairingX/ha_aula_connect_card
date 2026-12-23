/**
 * Recording every view a card shows while a flow runs, to find what only shows in between: a
 * window that flashes back to a view it left, or stands empty.
 *
 * @packageDocumentation
 */

import type { Card } from "../fixtures/mount.ts";
import { root, windowText } from "./family-helpers.ts";

/** The views a card showed, each once in a row, while recorded. */
export interface Frames {
  /** Each view as it came, a view the same as the one before left out. */
  readonly views: readonly string[];
  /** Stops recording, and returns the views. */
  stop(): readonly string[];
}

/** How alike two views' make-up must be to be the same kind of view. */
const ALIKE = 0.83;

// The make-up of each view recorded, by the list of views, for `flashes`.
const shapesOf = new WeakMap<readonly string[], Set<string>[]>();

/** The kinds of element the open window, or else the card, is made of: tag and classes. */
function shape(card: Card): Set<string> {
  const scope = root(card).querySelector("dialog") ?? root(card);
  return new Set(
    [...scope.querySelectorAll("*")].map((element) =>
      [element.tagName.toLowerCase(), ...[...element.classList].sort()].join("."),
    ),
  );
}

function alike(a: Set<string>, b: Set<string>): number {
  const both = [...a].filter((kind) => b.has(kind)).length;
  const either = new Set([...a, ...b]).size;
  return either === 0 ? 1 : both / either;
}

/**
 * Records each view `read` makes of the card at every change of its shadow root, the open
 * window's text unless told otherwise, and the make-up of each.
 */
export function recordFrames(card: Card, read: (card: Card) => string = windowText): Frames {
  const views: string[] = [read(card)];
  const shapes = [shape(card)];
  shapesOf.set(views, shapes);
  const look = (): void => {
    const view = read(card);
    if (view === views[views.length - 1]) return;
    views.push(view);
    shapes.push(shape(card));
  };
  const observer = new MutationObserver(look);
  observer.observe(root(card), {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
  });
  return {
    views,
    stop: () => {
      look();
      observer.disconnect();
      return views;
    },
  };
}

/**
 * Returns each view the card came back to after it had left that kind of view for another: a
 * form, then its progress, then the form again. Views recorded are told apart by their make-up,
 * so a form filled otherwise is still the form; other lists by their text.
 */
export function flashes(views: readonly string[]): string[] {
  const shapes = shapesOf.get(views);
  const same = (i: number, j: number): boolean =>
    shapes === undefined
      ? views[i] === views[j]
      : alike(present(shapes[i]), present(shapes[j])) >= ALIKE;
  return views.filter(
    (_, index) =>
      index > 1 &&
      !same(index, index - 1) &&
      views.slice(0, index - 1).some((_, j) => same(index, j)),
  );
}

function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("no view recorded");
  return value;
}

/** Returns the views in which a window that was open stood empty, its text gone. */
export function blanks(views: readonly string[]): number[] {
  const first = views.findIndex((view) => view !== "");
  return views.flatMap((view, index) =>
    first >= 0 && index > first && index < views.length - 1 && view === "" ? [index] : [],
  );
}
