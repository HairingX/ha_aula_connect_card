/**
 * Zooming a picture shown on the whole screen as a phone's photo viewer does, by the pointers on
 * its stage and not by the page's zoom: two fingers pinch, a double tap zooms in around the place
 * tapped and out again, and one finger moves the picture while it is zoomed, within its edges. At
 * its own scale, a finger's swipe and a tap are told on.
 *
 * @packageDocumentation
 */

/** How a picture is shown: its scale, and how far its middle is moved from the stage's, in pixels. */
export interface View {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/** The picture as large as it fits, in the middle. */
export const FIT: View = { scale: 1, x: 0, y: 0 };

/** The largest scale a picture is zoomed to. */
export const MOST = 4;

/** The scale a double tap zooms to. */
export const DOUBLE = 2.5;

/** How long a first tap waits for a second, in milliseconds from its lift to the next touch. */
export const DOUBLE_TAP = 300;

/** How far a finger moves before it is no tap, in pixels. */
const SLOP = 10;

/** How far apart the two taps of a double tap may be, in pixels. */
const NEAR = 50;

/** What the stage tells its owner of. */
export interface Hooks {
  /** A tap that was no double tap, once the second has not come. */
  tap(): void;
  /** A finger lifted after moving over the picture at its own scale, by how far it moved. */
  swipe(across: number, down: number): void;
  /** The picture's view changed and has come to rest. */
  settled(): void;
}

interface Point {
  x: number;
  y: number;
}

// The stage's middle and size, and the picture's size at scale 1, fitted in it.
interface Frame {
  middle: Point;
  width: number;
  height: number;
  fitted: { width: number; height: number };
}

/** Returns the transform that shows a view, empty for the picture as large as it fits. */
export function transformOf(view: View): string {
  return view.scale === 1 && view.x === 0 && view.y === 0
    ? ""
    : `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.scale)})`;
}

/** Returns the view scaled to `scale` with the place `at`, from the stage's middle, kept still. */
export function zoomAt(view: View, scale: number, at: Point): View {
  const by = scale / view.scale;
  return { scale, x: at.x - (at.x - view.x) * by, y: at.y - (at.y - view.y) * by };
}

// How far the picture may move from the middle along one side: none while it fits.
function reach(fitted: number, scale: number, room: number): number {
  return Math.max(0, (fitted * scale - room) / 2);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

// Past an edge, the picture moves a third as far as the finger, as it is held back.
function resist(value: number, most: number): number {
  const over = Math.abs(value) - most;
  return over > 0 ? Math.sign(value) * (most + over / 3) : value;
}

/**
 * Returns the view within its bounds: its scale from 1 to `MOST`, kept around `at`, and the
 * picture moved no further than its edges, and kept in the middle along a side it fits.
 */
function bounded(view: View, frame: Frame, at: Point): View {
  const scaled = zoomAt(view, clamp(view.scale, 1, MOST), at);
  const across = reach(frame.fitted.width, scaled.scale, frame.width);
  const down = reach(frame.fitted.height, scaled.scale, frame.height);
  return {
    scale: scaled.scale,
    x: clamp(scaled.x, -across, across) || 0,
    y: clamp(scaled.y, -down, down) || 0,
  };
}

function frameOf(stage: Element, picture: HTMLImageElement): Frame {
  const box = stage.getBoundingClientRect();
  const ratio = picture.naturalWidth / picture.naturalHeight || box.width / box.height || 1;
  const width = Math.min(box.width, box.height * ratio);
  return {
    middle: { x: box.left + box.width / 2, y: box.top + box.height / 2 },
    width: box.width,
    height: box.height,
    fitted: { width, height: width / ratio },
  };
}

function middleOf(points: readonly Point[]): Point {
  const [first, second = first] = points as [Point, ...Point[]];
  return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
}

function spreadOf(points: readonly Point[]): number {
  const [first, second] = points as [Point, ...Point[]];
  return second ? Math.hypot(first.x - second.x, first.y - second.y) : 0;
}

/**
 * The zoom of one picture shown on the whole screen, and the pointers on its stage. It is kept
 * while the picture is shown, across renders, and set back with `reset` for the next.
 */
export class Zoom {
  /** How the picture is shown once no finger moves it. */
  view: View = FIT;
  // How it is shown while a finger moves it.
  private live: View = FIT;
  private readonly points = new Map<number, Point>();
  // Where the gesture's first finger came down, and whether it moved since.
  private start: Point = { x: 0, y: 0 };
  private moved = false;
  // Whether more than one finger touched in this gesture: it is then no tap and no swipe.
  private many = false;
  private swiping = false;
  // The view, the fingers' middle and their spread where the fingers last changed.
  private from: View = FIT;
  private anchor: Point = { x: 0, y: 0 };
  private spread = 0;
  private frame: Frame | undefined;
  // A first tap waiting for a second, and where it was.
  private waiting: ReturnType<typeof setTimeout> | undefined;
  private first: Point = { x: 0, y: 0 };
  private second = false;

  /** Whether the picture is shown larger than it fits. */
  get zoomed(): boolean {
    return this.view.scale > 1;
  }

  /** Sets the picture back to as large as it fits, forgetting any finger and tap. */
  reset(): void {
    this.view = FIT;
    this.live = FIT;
    this.points.clear();
    clearTimeout(this.waiting);
    this.waiting = undefined;
    this.second = false;
  }

  /** Whether the last finger or mouse moved the picture before it was lifted, and so was no tap. */
  get dragged(): boolean {
    return this.moved;
  }

  /** Takes a pointer coming down on the stage. */
  down(event: PointerEvent, hooks: Hooks): void {
    if (event.button !== 0) return;
    const stage = event.currentTarget as Element;
    const picture = stage.querySelector(".viewer-media");
    const point = { x: event.clientX, y: event.clientY };
    stage.setPointerCapture(event.pointerId);
    this.points.set(event.pointerId, point);
    if (this.points.size === 1) {
      this.start = point;
      this.moved = false;
      this.many = false;
      // A finger on a picture easing to rest takes it where it is seen.
      this.live = picture instanceof HTMLImageElement ? visible(picture, this.view) : this.view;
      this.frame = picture instanceof HTMLImageElement ? frameOf(stage, picture) : undefined;
      this.swiping = this.live.scale <= 1 && !this.zoomed && event.pointerType !== "mouse";
      this.second = false;
      if (this.waiting !== undefined) {
        clearTimeout(this.waiting);
        this.waiting = undefined;
        this.second = Math.hypot(point.x - this.first.x, point.y - this.first.y) < NEAR;
        if (!this.second) hooks.tap();
      }
    } else {
      this.many = true;
      this.second = false;
      if (this.swiping) {
        this.swiping = false;
        this.show(stage, this.live, false);
      }
    }
    this.begin();
  }

  /** Takes a pointer moving on the stage. */
  move(event: PointerEvent): void {
    if (!this.points.has(event.pointerId)) return;
    const stage = event.currentTarget as Element;
    const point = { x: event.clientX, y: event.clientY };
    this.points.set(event.pointerId, point);
    const across = point.x - this.start.x;
    const down = point.y - this.start.y;
    if (Math.hypot(across, down) > SLOP) this.moved = true;
    if (this.swiping) {
      drag(stage, across, down);
      return;
    }
    const frame = this.frame;
    if (!frame) return;
    const points = [...this.points.values()].slice(0, 2);
    const middle = middleOf(points);
    const centre = frame.middle;
    if (points.length > 1) {
      const wanted = (this.from.scale * spreadOf(points)) / Math.max(this.spread, 1);
      // Past its bounds, the picture follows the fingers less and less.
      const scale =
        wanted > MOST
          ? MOST * (wanted / MOST) ** 0.3
          : wanted < 1
            ? Math.max(0.5, wanted ** 0.5)
            : wanted;
      const from = zoomAt(this.from, scale, {
        x: this.anchor.x - centre.x,
        y: this.anchor.y - centre.y,
      });
      this.live = {
        scale,
        x: from.x + middle.x - this.anchor.x,
        y: from.y + middle.y - this.anchor.y,
      };
    } else {
      const across = reach(frame.fitted.width, this.from.scale, frame.width);
      const down = reach(frame.fitted.height, this.from.scale, frame.height);
      this.live = {
        scale: this.from.scale,
        x: resist(this.from.x + middle.x - this.anchor.x, across),
        y: resist(this.from.y + middle.y - this.anchor.y, down),
      };
    }
    this.show(stage, this.live, false);
  }

  /** Takes a pointer lifted from the stage, or `cancelled` by the browser. */
  up(event: PointerEvent, hooks: Hooks, cancelled = false): void {
    if (!this.points.has(event.pointerId)) return;
    const stage = event.currentTarget as Element;
    this.points.delete(event.pointerId);
    if (this.points.size > 0) {
      this.begin();
      return;
    }
    if (this.swiping) {
      release(stage);
      if (cancelled) return;
      if (this.moved) hooks.swipe(event.clientX - this.start.x, event.clientY - this.start.y);
      else this.tapped(event, stage, hooks);
      return;
    }
    if (this.many || this.moved || cancelled) {
      const frame = this.frame;
      if (frame) {
        const middle = this.anchor;
        this.settle(
          stage,
          bounded(this.live, frame, { x: middle.x - frame.middle.x, y: middle.y - frame.middle.y }),
          hooks,
        );
      }
      return;
    }
    this.tapped(event, stage, hooks);
  }

  /** Takes the wheel: with the control key, as a trackpad's pinch sends it, it zooms around the pointer. */
  wheel(event: WheelEvent, hooks: Hooks): void {
    const stage = event.currentTarget as Element;
    const picture = stage.querySelector(".viewer-media");
    if (!event.ctrlKey || !(picture instanceof HTMLImageElement)) return;
    event.preventDefault();
    const frame = frameOf(stage, picture);
    const at = { x: event.clientX - frame.middle.x, y: event.clientY - frame.middle.y };
    const scale = this.view.scale * Math.exp(-clamp(event.deltaY, -50, 50) / 100);
    this.settle(stage, bounded(zoomAt(this.view, scale, at), frame, at), hooks);
  }

  /**
   * Takes Safari's gesture of two fingers on a trackpad, which it sends in place of the wheel: it
   * zooms around the pointer. Fingers on a touch screen are taken as pointers, not as a gesture.
   */
  gesture(event: Event, hooks: Hooks): void {
    const stage = event.currentTarget as Element;
    const picture = stage.querySelector(".viewer-media");
    if (this.points.size > 0 || !(picture instanceof HTMLImageElement)) return;
    event.preventDefault();
    if (event.type === "gesturestart") {
      this.from = this.view;
      return;
    }
    const frame = frameOf(stage, picture);
    const at = {
      x: numberOf(event, "clientX", frame.middle.x) - frame.middle.x,
      y: numberOf(event, "clientY", frame.middle.y) - frame.middle.y,
    };
    const scale = this.from.scale * numberOf(event, "scale", 1);
    const view = bounded(zoomAt(this.from, scale, at), frame, at);
    if (event.type === "gestureend") this.settle(stage, view, hooks);
    else this.show(stage, view, false);
  }

  /**
   * Keeps a zoomed picture within its edges when its stage changes size, as when the screen is
   * turned; to be given the stage, and nothing once it is gone.
   */
  readonly watch = (stage?: Element): void => {
    this.resized?.disconnect();
    this.resized = undefined;
    if (!stage) return;
    this.resized = new ResizeObserver(() => {
      this.refit(stage);
    });
    this.resized.observe(stage);
  };

  /** What the stage tells as it changes size: the viewer's, as it last rendered. */
  hooks: Hooks | undefined;

  private resized: ResizeObserver | undefined;

  private refit(stage: Element): void {
    const picture = stage.querySelector(".viewer-media");
    const hooks = this.hooks;
    if (!this.zoomed || this.points.size > 0 || !(picture instanceof HTMLImageElement) || !hooks)
      return;
    this.settle(stage, bounded(this.view, frameOf(stage, picture), { x: 0, y: 0 }), hooks);
  }

  // The fingers changed: what they do from now on is measured from here.
  private begin(): void {
    const points = [...this.points.values()].slice(0, 2);
    this.from = this.live;
    this.anchor = middleOf(points);
    this.spread = spreadOf(points);
  }

  private tapped(event: PointerEvent, stage: Element, hooks: Hooks): void {
    const frame = this.frame;
    if (!frame) {
      hooks.tap();
      return;
    }
    if (!this.second) {
      this.first = { x: event.clientX, y: event.clientY };
      this.waiting = setTimeout(() => {
        this.waiting = undefined;
        hooks.tap();
      }, DOUBLE_TAP);
      return;
    }
    this.second = false;
    const at = { x: event.clientX - frame.middle.x, y: event.clientY - frame.middle.y };
    this.settle(stage, this.zoomed ? FIT : bounded(zoomAt(FIT, DOUBLE, at), frame, at), hooks);
  }

  private settle(stage: Element, view: View, hooks: Hooks): void {
    this.view = view;
    this.live = view;
    this.show(stage, view, true);
    hooks.settled();
  }

  // Shown on the element itself, as rendering on every move would be too slow; eased to rest.
  private show(stage: Element, view: View, eased: boolean): void {
    const picture = stage.querySelector<HTMLElement>(".viewer-media");
    if (!picture) return;
    picture.style.transition = eased ? "" : "none";
    picture.style.transform = transformOf(view);
  }
}

// Where a picture is seen, as its transform is while it eases to rest; `view` where it has none.
function visible(picture: Element, view: View): View {
  const matrix = /^matrix\(([^)]*)\)$/.exec(getComputedStyle(picture).transform);
  if (!matrix) return view;
  const [scale, , , , x, y] = String(matrix[1]).split(",").map(Number);
  return { scale: Number(scale), x: Number(x), y: Number(y) };
}

// A number an event of Safari's carries, which the DOM's types do not declare.
function numberOf(event: Event, name: string, fallback: number): number {
  const value: unknown = (event as unknown as Record<string, unknown>)[name];
  return typeof value === "number" ? value : fallback;
}

// At its own scale, the picture follows the finger: aside to step, down to close, up a little.
function drag(stage: Element, x: number, y: number): void {
  const moved = stage.querySelector<HTMLElement>(".viewer-media");
  if (!moved) return;
  const across = Math.abs(x) > Math.abs(y);
  moved.style.transition = "none";
  moved.style.transform = across
    ? `translateX(${String(x)}px)`
    : `translateY(${String(y > 0 ? y : y / 3)}px) scale(${String(y > 0 ? Math.max(0.8, 1 - y / 1000) : 1)})`;
}

function release(stage: Element): void {
  const moved = stage.querySelector<HTMLElement>(".viewer-media");
  if (!moved) return;
  moved.style.transition = "";
  moved.style.transform = "";
}
