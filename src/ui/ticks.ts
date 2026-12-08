/**
 * The ticks of what is brought and of what is important: a tap ticks it, or takes the tick back,
 * shown at once while Aula Connect keeps it at home. Nothing of a tick goes to Aula, and every user
 * may tick.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { tickErrorText } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { CardState } from "./card.ts";
import { icon } from "./primitives.ts";

/** A tick, as a tap sends it. */
export interface Tick {
  /** What names it among the card's ticks. */
  readonly key: string;
  /** Whether it is ticked, as Aula Connect keeps it. */
  readonly done: boolean;
  /** Sends the tick, or takes it back. */
  readonly send: (done: boolean) => Promise<void>;
}

interface Ticks {
  // The ticks sent, by key, until Aula Connect answered the last of them.
  readonly sending: Map<string, boolean>;
  // What a tick that was not kept failed with, by key, until it is tapped again.
  readonly failed: Map<string, string>;
}

const cards = new WeakMap<CardState, Ticks>();

function ticksOf(state: CardState): Ticks {
  let ticks = cards.get(state);
  if (ticks === undefined) {
    ticks = { sending: new Map(), failed: new Map() };
    cards.set(state, ticks);
  }
  return ticks;
}

/** Tells whether a tick is shown ticked: as last tapped while it is sent, else as it is kept. */
export function isTicked(state: CardState, tick: Tick): boolean {
  return ticksOf(state).sending.get(tick.key) ?? tick.done;
}

/**
 * Returns the handler of a tap on a tick: it shows the tick turned at once and sends it, and where
 * it was not kept, shows it as it was again and says why.
 */
export function tickTap(state: CardState, tick: Tick, ctx: ViewContext): () => void {
  return () => {
    const { sending, failed } = ticksOf(state);
    if (!state.online()) {
      failed.set(tick.key, ctx.t("actionOffline"));
      state.say(ctx.t("actionOffline"));
      state.requestUpdate();
      return;
    }
    const wanted = !isTicked(state, tick);
    sending.set(tick.key, wanted);
    failed.delete(tick.key);
    state.requestUpdate();
    void tick
      .send(wanted)
      .catch((error: unknown) => {
        const text = tickErrorText(error, ctx.t);
        failed.set(tick.key, text);
        state.say(text);
      })
      .finally(() => {
        // A later tap of the same tick is sent after this one, and is the one shown.
        if (sending.get(tick.key) === wanted) sending.delete(tick.key);
        state.requestUpdate();
      });
  };
}

/** Shows what the ticks `keys` were not kept with, once each; nothing where all were. */
export function tickErrors(state: CardState, keys: readonly string[]): unknown {
  const { failed } = ticksOf(state);
  const texts = [...new Set(keys.flatMap((key) => failed.get(key) ?? []))];
  if (texts.length === 0) return nothing;
  return html`<p class="nx-tick-error" role="alert">
    ${icon("mdi:alert-circle-outline")}<span>${texts.join(" ")}</span>
  </p>`;
}

/** Shows a tick's circle: empty, or filled with a check. */
export function tickMark(ticked: boolean): TemplateResult {
  return html`<span class="nx-mark ${ticked ? "is-ticked" : ""}" aria-hidden="true"
    >${ticked ? icon("mdi:check-bold") : nothing}</span
  >`;
}
