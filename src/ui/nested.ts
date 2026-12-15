/**
 * The card's state as a window opened over another window sees it: the windows it opens open over
 * that window, and nothing names them in the page's address.
 *
 * @packageDocumentation
 */

import type { CardState, ModalRender } from "./card.ts";

/** Where a window over another opens its own windows. */
export interface NestedWindows {
  /** Opens a window; `closed` is called when it goes. */
  open(key: string, render: ModalRender, closed: (() => void) | undefined): void;
  /** Gives the window the button `key` opened `render` in place of its own. */
  renew(key: string, render: ModalRender): void;
}

/**
 * Returns the card's `state` for a window over another: its windows open in `windows`, in place of
 * one opened there before, a lesson's or an event's window and the page's address are left alone,
 * and the rest is the card's.
 */
export function nestedState(state: CardState, windows: NestedWindows): CardState {
  return {
    isOpen: (key, fallback) => state.isOpen(key, fallback),
    toggled: (key, fallback) => state.toggled(key, fallback),
    toggle: (key, fallback) => {
      state.toggle(key, fallback);
    },
    cut: (key) => state.cut(key),
    showDetail: () => undefined,
    openModal: (key, render, _address, _follows, closed) => {
      windows.open(key, render, closed);
    },
    stack: (open) => {
      open();
    },
    renew: (key, render) => {
      windows.renew(key, render);
    },
    readdress: () => undefined,
    stepBack: () => undefined,
    requestUpdate: () => {
      state.requestUpdate();
    },
    face: (child) => state.face(child),
    packOn: (child, day) => state.packOn(child, day),
    navigate: (path) => {
      state.navigate(path);
    },
    callWS: state.callWS,
    online: () => state.online(),
    get waiting() {
      return state.waiting;
    },
    naming: () => state.naming(),
    keep: () => {
      state.keep();
    },
    say: (text) => {
      state.say(text);
    },
  };
}
