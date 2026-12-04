/**
 * How a window acts in Aula, and what it says of a change Aula answered with an error: that it was
 * done all the same, that it was not, or that it cannot be seen whether it was, with a way to read
 * it back again that sends nothing.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { actionErrorText, ChangeFailed, checkChange, errorCode, type Sent } from "../core/api.ts";
import type { Translate } from "../core/i18n.ts";
import type { CallWS } from "../core/types.ts";
import type { CardState } from "./card.ts";
import { alert, icon } from "./primitives.ts";

/** Reading back a change whose outcome could not be seen: the button's state and what it does. */
export interface Check {
  /** Whether the read is on its way. */
  readonly checking: boolean;
  /** Reads the change back. */
  readonly run: () => void;
}

/** A step of a window that acts in Aula: on its way, failed, or done. */
export interface Step {
  /** Whether it is on its way. */
  busy: boolean;
  /** Why it failed, the last time. */
  error: unknown;
  /** Whether it is done. */
  done: boolean;
  /** Whether Aula answered with an error, though the change was found done. */
  afterError?: boolean;
  /** Whether a change whose outcome could not be seen is being read back. */
  checking?: boolean;
  /** What is done where reading back finds the change that failed done after all. */
  found?: () => void;
}

/**
 * Tells whether it cannot be seen whether a change was done: it is then read back, never sent
 * again by a tap.
 */
export function unsure(error: unknown): boolean {
  return errorCode(error) === "unknown";
}

/**
 * Tells whether a step's change may not be sent now: while it is on its way, while it is read
 * back, and while it cannot be seen whether it was done.
 */
export function held(step: Step): boolean {
  return step.busy || step.checking === true || unsure(step.error);
}

// Whether an action's answer says Aula answered with an error though the change was done.
function answeredAfterError(answer: unknown): boolean {
  return typeof answer === "object" && answer !== null && "afterError" in answer
    ? answer.afterError === true
    : false;
}

/**
 * Does `action` once for `step`, showing it on its way, failed or done; `done` is called once it
 * is, and `failed` with the error where it fails. Where reading the change back later finds it
 * done, `step.found` is called: `done` with the step done, unless `failed` set another.
 */
export function run(
  state: CardState,
  step: Step,
  action: () => Promise<unknown>,
  done: () => void,
  failed?: (error: unknown) => void,
): void {
  step.busy = true;
  step.error = undefined;
  step.afterError = false;
  state.requestUpdate();
  action().then(
    (answer: unknown) => {
      step.busy = false;
      step.done = true;
      step.afterError = answeredAfterError(answer);
      done();
      state.requestUpdate();
    },
    (error: unknown) => {
      step.busy = false;
      step.error = error;
      step.found = () => {
        step.done = true;
        done();
      };
      failed?.(error);
      state.requestUpdate();
    },
  );
}

/** One change for each of several items: what names an item, and what sends its change. */
export interface Each<T> {
  /** Names an item, to tell which are done. */
  readonly key: (item: T) => string;
  /** Sends the item's change. */
  readonly send: (item: T) => Promise<Sent>;
  /** The items done, by their key, kept across tries. */
  readonly sent: Set<string>;
}

/**
 * Does `each` change once for every item of `items` not done yet, in turn, for `step`, so that a
 * step failed part-way sends only the rest again. Where reading back finds the change that failed
 * done after all, that item is done too. `done` is called once every item is, and `partly` where
 * the step failed, or was found done, with only some of them done.
 */
export function runEach<T>(
  state: CardState,
  step: Step,
  items: readonly T[],
  each: Each<T>,
  done: () => void,
  partly: () => void = () => undefined,
): void {
  const waiting = items.filter((item) => !each.sent.has(each.key(item)));
  const all = (): boolean => waiting.every((item) => each.sent.has(each.key(item)));
  let sending = "";
  run(
    state,
    step,
    async (): Promise<Sent> => {
      let afterError = false;
      for (const item of waiting) {
        sending = each.key(item);
        const answer = await each.send(item);
        afterError ||= answer.afterError;
        each.sent.add(sending);
      }
      return { afterError };
    },
    done,
    () => {
      if (each.sent.size > 0) partly();
      step.found = () => {
        each.sent.add(sending);
        step.done = all();
        if (step.done) done();
        else partly();
      };
    },
  );
}

/**
 * Reads back once whether the change `error` failed with was done, sending nothing to Aula but a
 * read: `done` where it was, else `failed` with what to say now, that it was not done, or still
 * that it cannot be seen.
 */
export async function recheck(
  callWS: CallWS,
  error: unknown,
  done: () => void,
  failed: (error: unknown) => void,
): Promise<void> {
  if (!(error instanceof ChangeFailed)) {
    failed(error);
    return;
  }
  const result = await checkChange(callWS, error.sent);
  if (result === "done") done();
  else failed(result === "not_done" ? error.found("not_done") : error);
}

/** Reads back the change `step` failed with, and shows what it found. */
export function checkStep(state: CardState, step: Step): void {
  step.checking = true;
  state.requestUpdate();
  void recheck(
    state.callWS,
    step.error,
    () => {
      step.checking = false;
      step.error = undefined;
      step.afterError = true;
      step.found?.();
      state.requestUpdate();
    },
    (error) => {
      step.checking = false;
      step.error = error;
      state.requestUpdate();
    },
  );
}

/**
 * Shows why a change failed, `text` saying it where given, and where it cannot be seen whether
 * Aula did it, the button that reads it back, `check`.
 */
export function changeFailure(
  error: unknown,
  t: Translate,
  check?: Check,
  text = actionErrorText(error, t),
): TemplateResult | typeof nothing {
  if (error === undefined) return nothing;
  return html`${alert("error", text)}${
    check && unsure(error)
      ? html`<div class="window-actions check-again">
          <button class="text-button" type="button" ?disabled=${check.checking} @click=${check.run}>
            ${check.checking ? t("checking") : t("checkAgain")}
          </button>
        </div>`
      : nothing
  }`;
}

/** Shows why `step`'s change failed, with the button that reads it back where it is unsure. */
export function stepFailure(
  state: CardState,
  step: Step,
  t: Translate,
  text?: string,
): TemplateResult | typeof nothing {
  return changeFailure(
    step.error,
    t,
    {
      checking: step.checking === true,
      run: () => {
        checkStep(state, step);
      },
    },
    text,
  );
}

/** Shows that Aula answered with an error, but the change was done: `what` says it was. */
export function doneAfterError(what: string, t: Translate): TemplateResult {
  return html`<p class="info-line after-error">
    ${icon("mdi:check")}<span>${t("doneAfterError", { what })}</span>
  </p>`;
}

/** Shows, where `step` was done though Aula answered with an error, that it was: `what` says. */
export function stepAfterError(
  step: Step,
  what: string,
  t: Translate,
): TemplateResult | typeof nothing {
  return step.afterError === true ? doneAfterError(what, t) : nothing;
}
