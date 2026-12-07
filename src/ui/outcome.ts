/**
 * How a window acts in Aula, and what it says of a change Aula answered with an error: that it was
 * done all the same, that it was not, or that it cannot be seen whether it was, with a way to read
 * it back again that sends nothing.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import {
  actionErrorText,
  ChangeFailed,
  checkChange,
  errorCode,
  mayHaveGone,
  type CheckResult,
  type Sent,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { TextKey, Translate } from "../core/i18n.ts";
import type { CallWS } from "../core/types.ts";
import type { CardState } from "./card.ts";
import {
  sameChange,
  sameMessage,
  sendOnce,
  type AulaChange,
  type Found,
  type Ledger,
  type Partly,
  type Pending,
  type Unsettled,
} from "./ledger.ts";
import { joinSentences } from "./plan-lines.ts";
import { alert, icon, listOf } from "./primitives.ts";

/** The id of the note saying that a card's changes in Aula wait for the connection. */
export const WAIT_NOTE = "wait-connection";

/** The id of the note saying, in a window, that its change in Aula waits for the connection. */
export const WINDOW_WAIT = "wait-connection-window";

/**
 * Renders, while the connection is down, the note with `id` that changes in Aula wait for it, or
 * `text` where it says so otherwise.
 */
export function waitNote(
  state: CardState,
  t: Translate,
  id = WAIT_NOTE,
  text = t("waitConnection"),
): unknown {
  return state.online() ? nothing : html`<p class="window-note" id=${id}>${text}</p>`;
}

/**
 * Renders, while the connection is down, a window's note that its change waits for it: that it
 * can be checked then, where it cannot be seen whether `step`'s change was done.
 */
export function windowWait(state: CardState, t: Translate, step?: Step): unknown {
  return waitNote(
    state,
    t,
    WINDOW_WAIT,
    step && unsure(step.error) ? t("kgWaitCheck") : t("waitConnection"),
  );
}

/**
 * What a button that sends a change in Aula, or opens a window that does, binds: turned off while
 * the connection is down, described by the note `note`, and doing nothing on a tap then.
 */
export interface WhileOnline {
  /** Its `aria-disabled`. */
  readonly disabled: "true" | typeof nothing;
  /** Its `aria-describedby`. */
  readonly describedBy: string | typeof nothing;
  /** Its click, which does `action` only while connected. */
  readonly click: (action: () => void) => () => void;
}

/** Returns what a button that sends a change binds, by whether the connection is up now. */
export function whileOnline(state: Pick<CardState, "online">, note = WAIT_NOTE): WhileOnline {
  const online = state.online();
  return {
    disabled: online ? nothing : "true",
    describedBy: online ? nothing : note,
    click: (action) => () => {
      if (state.online()) action();
    },
  };
}

// The steps whose error says that nothing was sent, seen while the connection was down.
const seenOffline = new WeakSet<Step>();

/**
 * Forgets `step`'s error where it says that nothing was sent as the connection was down, once the
 * connection is back: it no longer holds. One refused as the connection went, before the card
 * heard so, stands until the connection is seen down and back.
 */
export function forgetUnsent(state: Pick<CardState, "online">, step: Step): void {
  if (!(step.error instanceof ChangeFailed && step.error.unsent)) return;
  if (!state.online()) seenOffline.add(step);
  else if (seenOffline.delete(step)) step.error = undefined;
}

/** Reading back a change whose outcome could not be seen: the button's state and what it does. */
export interface Check {
  /** Whether the read is on its way. */
  readonly checking: boolean;
  /** Reads the change back. */
  readonly run: () => void;
  /** What the button binds as the connection goes and comes. */
  readonly go: WhileOnline;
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
  /** Whether the same change is on its way from a window closed since. */
  away?: boolean;
  /** Another change in Aula, not settled, that the step's change clashes with. */
  blocked?: Pending<AulaChange> | undefined;
  /** What is done where reading back finds the change that failed done after all. */
  found?: () => void;
  /** The change not settled the step waited for last, whose reading back it says. */
  waited?: Pending<AulaChange> | undefined;
  /** What reading back a change of its own, from elsewhere, found, once it is taken in. */
  told?: Found<AulaChange> | undefined;
  /** Its own change, read back while Aula Connect still lists it, with what was found of it. */
  partly?: Unsettled<AulaChange> | undefined;
}

/** What a step does besides being done, where its change fails. */
export interface Outcomes {
  /** Called with the error where the change fails. */
  readonly failed?: (error: unknown) => void;
  /**
   * Called where reading the change back finds it done after all, in place of `done`; tells
   * whether the window says that Aula answered with an error though it was done.
   */
  readonly found?: () => boolean;
}

/**
 * Tells whether it cannot be seen whether a change was done, as Aula Connect could not read it
 * back or the connection was lost after it was sent: it is then read back, never sent again by a
 * tap.
 */
export function unsure(error: unknown): boolean {
  return mayHaveGone(error) || errorCode(error) === "unknown";
}

/**
 * Tells whether a step's change may not be sent now: while it is on its way, while it is read
 * back, and while it cannot be seen whether it was done.
 */
export function held(step: Step): boolean {
  return (
    step.busy ||
    step.away === true ||
    step.blocked !== undefined ||
    step.checking === true ||
    unsure(step.error)
  );
}

/**
 * Returns `action`, which sends a change in Aula, as it is sent once through the card's ledger as
 * `changes`: refused unsent with `Blocked` where the ledger holds one of them, and held there
 * after where it may have gone.
 */
export function ledgered<T>(
  state: Pick<CardState, "changes">,
  changes: readonly AulaChange[],
  action: () => Promise<T>,
): () => Promise<T> {
  return () => sendOnce(state.changes, changes, action);
}

/**
 * Holds `step` by what the card's ledger keeps now of the changes it would send, `changes`. Its
 * own change is the entry that sends the same: while it is on its way, or it cannot be seen whether
 * it was done, read back or not, the step shows it with its error and **Tjek igen** in place of the
 * change, and reading it back that finds it done makes the step done and calls `found` with it; the
 * open window is then kept open. A different change it clashes with blocks it, as `blocked`, and
 * never makes it done. Without either, it is not held for what may have gone. Returns the entry
 * that holds it.
 */
export function heldBy(
  state: Pick<CardState, "changes" | "keep">,
  step: Step,
  changes: readonly AulaChange[],
  found?: (entry: Unsettled<AulaChange>) => void,
): Pending<AulaChange> | undefined {
  step.blocked = undefined;
  step.partly = undefined;
  if (step.done) return undefined;
  const own = state.changes
    .entries()
    .find((entry) => changes.some((change) => sameChange(change, entry)));
  if (own !== undefined || step.busy) state.keep();
  if (step.busy) return own;
  // Read back from elsewhere, as from the list of changes not settled: found done, the window
  // shows it done; found not done, it offers it again.
  const told = state.changes
    .said()
    .find((found) => changes.some((change) => change.same === found.entry.same));
  if (own === undefined && told !== undefined && step.told !== told) {
    step.told = told;
    const { entry, result } = told;
    if (result === "done") {
      step.done = true;
      step.afterError = false;
      found?.(entry);
      return undefined;
    }
    if (result === "not_done") step.error = entry.error.withCode("not_done");
  }
  step.away = own?.status === "sending";
  if (own === undefined || own.status === "sending") {
    if (unsure(step.error)) step.error = undefined;
    step.checking = false;
    step.blocked =
      own ??
      changes.map((change) => state.changes.blocking(change)).find((entry) => entry !== undefined);
    if (step.blocked === own) step.blocked = undefined;
    if (step.blocked) step.waited = step.blocked;
    return own ?? step.blocked;
  }
  // The step's own failure knows best what is done where it is found done.
  if (!(step.error instanceof ChangeFailed && sameMessage(step.error.sent, own.sent)))
    step.found = () => {
      step.done = true;
      step.afterError = answeredWithError(own.error);
      found?.(own);
    };
  step.error = own.error;
  step.checking = own.status === "checking";
  if (own.partly) step.partly = own;
  return own;
}

const FOUND: Readonly<Record<CheckResult, TextKey>> = {
  done: "kgChangeDone",
  not_done: "kgChangeNotDone",
  unknown: "kgChangeStillUnknown",
};

/** Says what reading back a change found, in the words of Komme/gå's list. */
export function foundText(result: CheckResult, t: Translate): string {
  return t(FOUND[result]);
}

/**
 * Says what reading back a change Aula Connect still lists found of the children of the login it
 * was read through; of a change of the login's own, as any change found.
 */
export function partlyText(partly: readonly Partly[], ctx: ViewContext): string {
  const { t } = ctx;
  return joinSentences(
    partly.map(({ result, names }) =>
      names.length === 0
        ? foundText(result, t)
        : t(result === "done" ? "kgFoundDoneFor" : "kgFoundNotDoneFor", {
            names: listOf(names, ctx),
          }),
    ),
  );
}

/**
 * Reads back the change `entry` holds, whichever window sent it, settling the card's ledger by
 * what it found, which the ledger tells for a while and the live region says, and draws the card
 * again. `quote` tells whether the change's text may be said.
 */
export async function checkEntry(
  state: Pick<CardState, "callWS" | "changes" | "requestUpdate" | "say">,
  entry: Unsettled<AulaChange>,
  ctx: ViewContext,
  quote = true,
): Promise<CheckResult> {
  const result = await recheck(
    state.callWS,
    entry.error,
    () => undefined,
    () => undefined,
    state.changes,
  );
  state.changes.found(entry, result);
  const still = state.changes.of(entry.sent).find((each) => each.partly !== undefined)?.partly;
  const said = still ? partlyText(still, ctx) : foundText(result, ctx.t);
  state.say(joinSentences([entry.words(ctx, quote), said]));
  state.requestUpdate();
  return result;
}

/**
 * Tells whether `error`, which a change failed with, is Aula's answer: a change lost on the
 * connection had none, so that one found done is not said to have been answered with an error.
 */
export function answeredWithError(error: unknown): boolean {
  return !(error instanceof ChangeFailed) || error.answered;
}

// Whether an action's answer says Aula answered with an error though the change was done.
function answeredAfterError(answer: unknown): boolean {
  return typeof answer === "object" && answer !== null && "afterError" in answer
    ? answer.afterError === true
    : false;
}

/**
 * Does `action` once for `step`, keeping how it went, and tells whether it was done: `done` is
 * called once it is. Where it fails, reading it back later and finding it done calls `found`, or
 * `done` and says that Aula answered with an error; the step is then done.
 */
export async function attempt(
  step: Step,
  action: () => Promise<unknown>,
  done: () => void,
  outcomes: Outcomes = {},
): Promise<boolean> {
  step.error = undefined;
  step.afterError = false;
  let answer: unknown;
  try {
    answer = await action();
  } catch (error: unknown) {
    step.error = error;
    const found =
      outcomes.found ??
      ((): boolean => {
        done();
        return true;
      });
    step.found = () => {
      step.done = true;
      step.afterError = found() && answeredWithError(error);
    };
    outcomes.failed?.(error);
    return false;
  }
  step.done = true;
  step.afterError = answeredAfterError(answer);
  done();
  return true;
}

// Shows `step` on its way while `action` runs.
function busy(state: CardState, step: Step, action: () => Promise<unknown>): void {
  step.busy = true;
  state.requestUpdate();
  void action().then(() => {
    step.busy = false;
    state.requestUpdate();
  });
}

/** Does `action` once for `step` as `attempt` does, showing it on its way, failed or done. */
export function run(
  state: CardState,
  step: Step,
  action: () => Promise<unknown>,
  done: () => void,
  outcomes?: Outcomes,
): void {
  busy(state, step, () => attempt(step, action, done, outcomes));
}

/** One change for each of several items: what names an item, and what sends its change. */
export interface Each<T> {
  /** Names an item, to tell which are done. */
  readonly key: (item: T) => string;
  /** Sends the item's change. */
  readonly send: (item: T) => Promise<Sent>;
  /** The items done, by their key, kept across tries. */
  readonly sent: Set<string>;
  /** Tells whether the window says of an item that Aula answered with an error though it was done; every item where not given. */
  readonly says?: (item: T) => boolean;
}

/**
 * Does `each` change once for every item of `items` not done yet, in turn, for `step`, so that a
 * step failed part-way sends only the rest again. Where reading back finds the change that failed
 * done after all, that item is done too. `done` is called once every item is, and `partly` where
 * the step failed, or was found done, with only some of them done. Whether Aula answered an item
 * with an error though it was done is kept until the step starts again with none of them done.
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
  const says = each.says ?? ((): boolean => true);
  const before = each.sent.size > 0 && step.afterError === true;
  let failing = { key: "", says: false };
  busy(state, step, async () => {
    step.error = undefined;
    step.afterError = before;
    try {
      for (const item of waiting) {
        failing = { key: each.key(item), says: says(item) };
        const answer = await each.send(item);
        step.afterError ||= answer.afterError && failing.says;
        each.sent.add(failing.key);
      }
    } catch (error: unknown) {
      step.error = error;
      step.found = () => {
        each.sent.add(failing.key);
        step.afterError ||= failing.says && answeredWithError(error);
        step.done = waiting.every((item) => each.sent.has(each.key(item)));
        if (step.done) done();
        else partly();
      };
      if (each.sent.size > 0) partly();
      return;
    }
    step.done = true;
    done();
  });
}

/**
 * Reads back once whether the change `error` failed with was done, sending nothing to Aula but a
 * read: `done` where it was, else `failed` with what to say now, that it was not done, or still
 * that it cannot be seen. The ledger `changes`, where given, holds it as read back meanwhile, and
 * is settled by what was found. Returns what was found.
 */
export async function recheck(
  callWS: CallWS,
  error: unknown,
  done: () => void,
  failed: (error: unknown) => void,
  changes?: Ledger<AulaChange>,
): Promise<CheckResult> {
  if (!(error instanceof ChangeFailed)) {
    failed(error);
    return "unknown";
  }
  const check = changes?.checking(error.sent);
  const found = await checkChange(callWS, error.sent, check?.listing);
  if (check) changes?.checked(check, found);
  const { result } = found;
  // While Aula Connect still lists it, its list decides: what was found is only of the children
  // of the login it was read through.
  const held = changes !== undefined && changes.of(error.sent).length > 0;
  if (result === "done" && !held) done();
  else failed(error.withCode(held ? "unknown" : result));
  return result;
}

/** Reads back the change `step` failed with, settles the card's ledger by it, and shows what it found. */
export function checkStep(state: CardState, step: Step): void {
  step.checking = true;
  state.requestUpdate();
  void recheck(
    state.callWS,
    step.error,
    () => {
      step.checking = false;
      step.error = undefined;
      step.found?.();
      state.requestUpdate();
    },
    (error) => {
      step.checking = false;
      step.error = error;
      state.requestUpdate();
    },
    state.changes,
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
  // Refused as the same change sent before is not settled, nothing failed: it is held.
  return html`${alert(errorCode(error) === "unsettled" ? "info" : "error", text)}${
    check && unsure(error)
      ? html`<div class="window-actions check-again">
          <button
            class="text-button"
            type="button"
            ?disabled=${check.checking}
            aria-disabled=${check.go.disabled}
            aria-describedby=${check.go.describedBy}
            @click=${check.go.click(check.run)}
          >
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
  ctx: ViewContext,
  text?: string,
): TemplateResult | typeof nothing {
  const { t } = ctx;
  forgetUnsent(state, step);
  const { blocked, waited } = step;
  // What reading back the change it waited for found is said where the step shows its state.
  const said = waited && state.changes.said().find((found) => found.entry.same === waited.same);
  const note = said ? alert("info", foundText(said.result, t)) : nothing;
  if (blocked) return html`${note}${heldNote(state, blocked, ctx)}`;
  if (step.partly) return heldNote(state, step.partly, ctx);
  if (said) return note;
  return changeFailure(
    step.error,
    t,
    {
      checking: step.checking === true,
      run: () => {
        checkStep(state, step);
      },
      go: whileOnline(state, WINDOW_WAIT),
    },
    text,
  );
}

/**
 * Shows the change in Aula, not settled, that a window's change waits for, in its own words, with
 * **Tjek igen** where it cannot be seen whether it was done.
 */
export function heldNote(
  state: CardState,
  entry: Pending<AulaChange>,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const what = entry.words(ctx);
  if (entry.status === "sending") return alert("info", t("kgHeldAway", { what }));
  const go = whileOnline(state, WINDOW_WAIT);
  const checking = entry.status === "checking";
  const said = entry.partly
    ? `${partlyText(entry.partly, ctx)} ${t("kgHeldPartly", { what })}`
    : t("kgHeldUnsure", { what });
  return html`${alert("info", `${said} ${t("kgHeldWait")}`)}
    <div class="window-actions check-again">
      <button
        class="text-button"
        type="button"
        ?disabled=${checking}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${go.click(() => {
          void checkEntry(state, entry, ctx);
        })}
      >
        ${checking ? t("checking") : t("checkAgain")}
      </button>
    </div>`;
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
