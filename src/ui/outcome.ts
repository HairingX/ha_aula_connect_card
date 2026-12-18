/**
 * How a window acts in Aula, and what it says of a change that did not go well: that it was done
 * all the same, that it was not, or that it cannot be seen whether it was, as Aula Connect lists
 * it, with **Check again**, which reads it back and sends nothing. Each tap sends its change with a
 * key of its own, by which Aula Connect tells what became of it where its answer was lost, for as
 * long as it keeps that.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import {
  actionErrorText,
  askRequest,
  ChangeFailed,
  errorCode,
  FORGOTTEN,
  mayHaveGone,
  newTap,
  NOT_READY,
  withRequest,
  type CheckResult,
  type HeldBy,
  type ListedCheck,
  type RequestAnswer,
  type Sent,
  type Tap,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { TextKey, Translate } from "../core/i18n.ts";
import type { CallWS, ListedChange } from "../core/types.ts";
import { listedWords } from "./aula-changes.ts";
import type { CardState } from "./card.ts";
import { joinSentences } from "./plan-lines.ts";
import { alert, icon, listOf } from "./primitives.ts";
import { settled } from "./waiting.ts";

/** The id of the note saying that a card's changes in Aula wait for the connection. */
export const WAIT_NOTE = "wait-connection";

/** The id of the note saying, in a window, that its change in Aula waits for the connection. */
export const WINDOW_WAIT = "wait-connection-window";

/** How long a window waits before it asks again what became of a tap still made ready, in ms. */
export const ASK_AGAIN_MS = 1000;

/**
 * Renders, while changes in Aula cannot be sent, the note with `id` that they wait for the
 * connection, or `text` where it says so otherwise.
 */
export function waitNote(
  state: Pick<CardState, "online">,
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
export function windowWait(state: Pick<CardState, "online">, t: Translate, step?: Step): unknown {
  return waitNote(
    state,
    t,
    WINDOW_WAIT,
    step && unsure(step.error) ? t("kgWaitCheck") : t("waitConnection"),
  );
}

/**
 * What a button that sends a change in Aula, or opens a window that does, binds: turned off while
 * changes cannot be sent, described by the note `note`, and doing nothing on a tap then.
 */
export interface WhileOnline {
  /** Its `aria-disabled`. */
  readonly disabled: "true" | typeof nothing;
  /** Its `aria-describedby`. */
  readonly describedBy: string | typeof nothing;
  /** Its click, which does `action` only while changes can be sent. */
  readonly click: (action: () => void) => () => void;
}

/** Returns what a button that sends a change binds, by whether changes can be sent now. */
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
  /**
   * What is done where the change that failed is found done after all; `afterError` tells whether
   * Aula answered it with an error.
   */
  found?: (afterError: boolean) => void;
  /**
   * The tap whose change failed last: its key, by which Aula Connect tells what became of it, and
   * when it was made.
   */
  request?: Tap | undefined;
  /** The listed change that holds the step: its own change, or another it clashes with. */
  held?: HeldBy | undefined;
  /** The listed changes found to be its own taps', which the window does not show apart. */
  own?: string[];
  /** Whether the answer to its tap was lost, so that what became of it is asked. */
  lost?: boolean;
  /** Whether what became of its tap is asked now. */
  asking?: boolean;
  /** The list's count when what became of its tap was last asked without settling it. */
  askedAt?: number | undefined;
  /** The children its change is of, where the change as sent does not name them. */
  children?: readonly number[];
}

/** What a step does besides being done, where its change fails. */
export interface Outcomes {
  /** Called with the error where the change fails. */
  readonly failed?: (error: unknown) => void;
  /**
   * Called where the change is found done after all, in place of `done`; tells whether the
   * window says that Aula answered with an error though it was done.
   */
  readonly found?: () => boolean;
}

/**
 * Tells whether it cannot be seen whether a change was done, as Aula Connect could not read it
 * back, the connection was lost after it was sent, or a change not settled held it back: it is
 * then followed, never sent again by a tap.
 */
export function unsure(error: unknown): boolean {
  return mayHaveGone(error) || errorCode(error) === "outcome_unknown";
}

/**
 * Tells whether a step's change may not be sent now: while it is on its way, and while it cannot
 * be seen whether it was done.
 */
export function held(step: Step): boolean {
  return step.busy || unsure(step.error);
}

// Whether something of the step went to Aula: on its way, done, or not to be seen whether it
// went. A tap refused because another change it clashes with is not settled sent nothing.
function gone(step: Step): boolean {
  return step.busy || step.done || (unsure(step.error) && step.held?.same !== false);
}

/**
 * Says the button that closes a window acting in Aula, or the part of it that does: **Cancel**
 * while nothing of it has gone to Aula, and **Luk** once any of `steps` is on its way, done, or not
 * to be seen whether it went, or `partly` says some of it is done, as closing takes nothing back.
 */
export function closeText(t: Translate, steps: readonly Step[], partly = false): string {
  return t(partly || anyGone(steps) ? "close" : "cancel");
}

/**
 * Leaves the part of a window a step is on, forgetting what went wrong, but for a change that cannot
 * be seen to have gone: that stays said, with **Check again**, as leaving takes nothing back.
 */
export function leave(step: Step): void {
  if (!unsure(step.error)) step.error = undefined;
}

/** Whether any of the steps has sent its change, or cannot tell that it did not. */
export function anyGone(steps: readonly Step[]): boolean {
  return steps.some(gone);
}

// Whether an action's answer says Aula answered with an error though the change was done.
function answeredAfterError(answer: unknown): boolean {
  return typeof answer === "object" && answer !== null && "afterError" in answer
    ? answer.afterError === true
    : false;
}

// Takes in that the step's tap `request` failed with `error`: held by the listed change it names,
// or followed by its key where its answer was lost.
function failedWith(
  step: Step,
  error: unknown,
  request: Tap,
  found: (afterError: boolean) => void,
): void {
  step.error = error;
  step.request = request;
  step.held = error instanceof ChangeFailed ? error.held : undefined;
  step.lost = error instanceof ChangeFailed && error.lost;
  step.askedAt = undefined;
  step.found = found;
}

/**
 * Does `action` once for `step`, with a new key for the tap, and tells whether it was done: `done`
 * is called once it is. `action` is given `callWS` sending its change with that key. Where it
 * fails, finding it done later calls `found`, or `done`; the step is then done.
 */
export async function attempt(
  state: Pick<CardState, "callWS">,
  step: Step,
  action: (callWS: CallWS) => Promise<unknown>,
  done: () => void,
  outcomes: Outcomes = {},
): Promise<boolean> {
  // A step done before, such as a report now taken back, is not done until this tap is.
  step.done = false;
  step.error = undefined;
  step.afterError = false;
  step.held = undefined;
  step.lost = false;
  const request = newTap();
  let answer: unknown;
  try {
    answer = await action(withRequest(state.callWS, request.key));
  } catch (error: unknown) {
    const found =
      outcomes.found ??
      ((): boolean => {
        done();
        return true;
      });
    failedWith(step, error, request, (afterError) => {
      step.done = true;
      step.afterError = found() && afterError;
    });
    outcomes.failed?.(error);
    return false;
  }
  step.done = true;
  step.afterError = answeredAfterError(answer);
  done();
  return true;
}

// Shows `step` on its way while `action` runs.
async function busy<T>(state: CardState, step: Step, action: () => Promise<T>): Promise<T> {
  step.busy = true;
  state.requestUpdate();
  try {
    return await action();
  } finally {
    step.busy = false;
    state.requestUpdate();
  }
}

/**
 * Does `action` once for `step` as `attempt` does, showing it on its way, failed or done, and
 * tells whether it was done, so that changes sent in turn stop at the first that was not.
 */
export function sendStep(
  state: CardState,
  step: Step,
  action: (callWS: CallWS) => Promise<unknown>,
  done: () => void,
  outcomes?: Outcomes,
): Promise<boolean> {
  return busy(state, step, () => attempt(state, step, action, done, outcomes));
}

/** Does `action` once for `step` as `sendStep` does. */
export function run(
  state: CardState,
  step: Step,
  action: (callWS: CallWS) => Promise<unknown>,
  done: () => void,
  outcomes?: Outcomes,
): void {
  void sendStep(state, step, action, done, outcomes);
}

/** One change for each of several items: what names an item, and what sends its change. */
export interface Each<T> {
  /** Names an item, to tell which are done. */
  readonly key: (item: T) => string;
  /** Sends the item's change through `callWS`, which sends it with the key of its own tap. */
  readonly send: (item: T, callWS: CallWS) => Promise<Sent>;
  /** The items done, by their key, kept across tries. */
  readonly sent: Set<string>;
  /** Tells whether the window says of an item that Aula answered with an error though it was done; every item where not given. */
  readonly says?: (item: T) => boolean;
}

/**
 * Does `each` change once for every item of `items` not done yet, in turn, for `step`, each with a
 * key of its own, so that a step failed part-way sends only the rest again, each with a new key.
 * Where the change that failed is found done after all, that item is done too. `done` is called
 * once every item is, and `partly` where the step failed, or was found done, with only some of
 * them done. Whether Aula answered an item with an error though it was done is kept until the
 * step starts again with none of them done.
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
  let failing: { key: string; says: boolean; request: Tap } = {
    key: "",
    says: false,
    request: { key: "", at: 0 },
  };
  void busy(state, step, async () => {
    step.error = undefined;
    step.held = undefined;
    step.lost = false;
    step.afterError = before;
    try {
      for (const item of waiting) {
        failing = { key: each.key(item), says: says(item), request: newTap() };
        const answer = await each.send(item, withRequest(state.callWS, failing.request.key));
        step.afterError ||= answer.afterError && failing.says;
        each.sent.add(failing.key);
      }
    } catch (error: unknown) {
      const { key, says: tells, request } = failing;
      failedWith(step, error, request, (afterError) => {
        each.sent.add(key);
        step.afterError ||= tells && afterError;
        step.done = waiting.every((item) => each.sent.has(each.key(item)));
        if (step.done) done();
        else partly();
      });
      if (each.sent.size > 0) partly();
      return;
    }
    step.done = true;
    done();
  });
}

// The failure of the step's change with another code, as what became of it was found.
function failureWith(step: Step, code: string): ChangeFailed {
  return step.error instanceof ChangeFailed
    ? step.error.withCode(code)
    : new ChangeFailed({ code, message: "" }, { type: "" });
}

// Takes in that the step's own change was found done or not done: done, the window's change is
// done; not done, it is offered again.
function settleOwn(step: Step, status: "done" | "not_done", afterError?: boolean): void {
  const failure = failureWith(step, status);
  if (step.held !== undefined) step.own = [...(step.own ?? []), step.held.id];
  step.held = undefined;
  step.lost = false;
  if (status === "done") {
    step.error = undefined;
    step.found?.(afterError ?? failure.answered);
  } else step.error = failure;
}

// Takes in what Aula Connect kept of the step's tap.
function took(state: CardState, step: Step, answer: RequestAnswer): void {
  switch (answer.status) {
    case "preparing":
      // Still made ready: asked again after a while.
      step.asking = true;
      setTimeout(() => {
        step.asking = false;
        state.requestUpdate();
      }, ASK_AGAIN_MS);
      return;
    case "unknown":
      // Never made ready: nothing was sent.
      step.lost = false;
      step.held = undefined;
      step.error = failureWith(step, NOT_READY);
      return;
    case "forgotten":
      // Too old for Aula Connect to tell: offered again, for the user to look in Aula first.
      step.lost = false;
      step.held = undefined;
      step.error = failureWith(step, FORGOTTEN);
      return;
    case "done":
      settleOwn(step, "done", answer.result.after_error === true);
      return;
    case "failed": {
      const error = new ChangeFailed(answer.error, failureWith(step, "").sent);
      step.error = error;
      step.held = error.held;
      step.lost = false;
      return;
    }
    case "unsettled":
      step.lost = false;
      step.held = answer.held;
      // Its own tap is said as it failed until it is read back.
      if (!answer.held.same) step.error = failureWith(step, "unsettled");
      if (answer.change === "done" || answer.change === "not_done") {
        if (answer.held.same) settleOwn(step, answer.change, false);
        else release(step);
      } else if (answer.change === null) release(step);
      else step.askedAt = state.waiting.version;
  }
}

// Offers the step's change again: what held it is settled, or listed no more.
function release(step: Step): void {
  step.held = undefined;
  step.error = undefined;
}

// Asks what became of the step's tap, once connected, and not again until the list has changed
// since an answer that did not settle it.
function ask(state: CardState, step: Step): void {
  const { request } = step;
  if (step.asking === true || request === undefined || !state.online()) return;
  if (step.askedAt === state.waiting.version) return;
  step.asking = true;
  askRequest(state.callWS, request).then(
    (answer) => {
      step.asking = false;
      // An answer that comes once the tap is settled otherwise is left untaken.
      if (step.request === request && (step.lost === true || step.held !== undefined))
        took(state, step, answer);
      state.requestUpdate();
    },
    () => {
      step.asking = false;
      step.askedAt = state.waiting.version;
      state.requestUpdate();
    },
  );
}

// The children the step's change is of, as the window or the change sent names them; none for a
// change of a login's own.
function childrenOf(step: Step): readonly number[] {
  if (step.children) return step.children;
  if (!(step.error instanceof ChangeFailed)) return [];
  const { child_id: one, child_ids: many } = step.error.sent;
  return (Array.isArray(many) ? many : [one]).filter((id): id is number => typeof id === "number");
}

// Whether another change the step clashes with holds none of the step's children back any more:
// Aula Connect holds a change back per child, and a child found done or not done holds nothing.
// Of a change without children of the step's, the whole change decides.
function freed(step: Step, listed: ListedChange): boolean {
  const shared = childrenOf(step).filter((id) => listed.children.includes(id));
  return shared.length > 0 && shared.every((id) => listed.found[String(id)] !== undefined);
}

/**
 * Follows what holds `step` by what Aula Connect lists now: its own change found done makes it
 * done, and found not done offers it again; another change it clashes with offers it again once
 * that is settled or listed no more, or once each of the step's children it has is found done or
 * not done. Where its own change is listed no more, or the answer to its tap was lost, Aula
 * Connect is asked what became of the tap. The open window is kept open while it waits.
 */
export function follow(state: CardState, step: Step): void {
  if (step.done || step.busy) return;
  if (step.lost === true) {
    state.keep();
    ask(state, step);
    return;
  }
  const by = step.held;
  if (by === undefined) return;
  state.keep();
  const listed = state.waiting.get(by.id);
  if (listed !== undefined && !settled(listed) && (by.same || !freed(step, listed))) return;
  if (!by.same) release(step);
  else if (listed !== undefined) settleOwn(step, listed.status === "done" ? "done" : "not_done");
  else ask(state, step);
}

const FOUND: Readonly<Record<CheckResult, TextKey>> = {
  done: "kgChangeDone",
  not_done: "kgChangeNotDone",
  unknown: "kgChangeStillUnknown",
};

/** Says what reading back a change found, in the words of Coming and going's list. */
export function foundText(result: CheckResult, t: Translate): string {
  return t(FOUND[result]);
}

/**
 * Says what reading back a listed change found of each of the user's children of it, by name, as
 * `found` tells it; nothing where it found nothing of any.
 */
export function partsText(
  found: ListedChange["found"],
  state: Pick<CardState, "naming">,
  ctx: ViewContext,
): string {
  const { children, name } = state.naming();
  const named = (result: "done" | "not_done"): string[] =>
    Object.entries(found).flatMap(([id, part]) => {
      const child = children.find((each) => String(each.child_id) === id);
      return part === result && child ? [name(child)] : [];
    });
  return joinSentences(
    (["done", "not_done"] as const).flatMap((result) => {
      const names = named(result);
      return names.length === 0
        ? []
        : [
            ctx.t(result === "done" ? "kgFoundDoneFor" : "kgFoundNotDoneFor", {
              names: listOf(names, ctx),
            }),
          ];
    }),
  );
}

/** Says a listed change, in its own words, from what Aula Connect tells of it. */
export function listedWhat(
  state: Pick<CardState, "naming">,
  change: ListedChange,
  ctx: ViewContext,
): string {
  return listedWords(change, ctx, state.naming()) ?? "";
}

/**
 * Reads back the listed change `change`, sending nothing to Aula, and says through the live region
 * what was found; the list then tells where it stands.
 */
export async function checkListedChange(
  state: Pick<CardState, "callWS" | "waiting" | "naming" | "say" | "requestUpdate">,
  change: ListedChange,
  ctx: ViewContext,
): Promise<ListedCheck> {
  const found = await state.waiting.check(state.callWS, change.id);
  const parts = found.result === "unknown" ? partsText(found.found, state, ctx) : "";
  state.say(
    joinSentences([listedWhat(state, change, ctx), parts || foundText(found.result, ctx.t)]),
  );
  state.requestUpdate();
  return found;
}

// **Check again** of the listed change that is `step`'s own: read back and still unknown, the
// window says so in place of how its answer was lost.
function checkOf(state: CardState, step: Step, change: ListedChange, ctx: ViewContext): Check {
  return {
    checking: state.waiting.checking(change.id),
    run: () => {
      void checkListedChange(state, change, ctx).then(({ result }) => {
        if (result !== "unknown" || step.held?.id !== change.id) return;
        step.error = failureWith(step, "outcome_unknown");
        state.requestUpdate();
      });
    },
    go: whileOnline(state, WINDOW_WAIT),
  };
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

/**
 * Shows why `step`'s change failed: held by another change it clashes with, that change in its own
 * words; held as its own change, what was found of it, and **Check again**.
 */
export function stepFailure(
  state: CardState,
  step: Step,
  ctx: ViewContext,
  text?: string,
): TemplateResult | typeof nothing {
  forgetUnsent(state, step);
  const by = step.held;
  const listed = by && state.waiting.get(by.id);
  if (by === undefined || listed === undefined || settled(listed))
    return changeFailure(step.error, ctx.t, undefined, text);
  if (!by.same) return listedNote(state, listed, ctx);
  const parts = partsText(listed.found, state, ctx);
  return html`${parts === "" ? nothing : alert("info", parts)}${changeFailure(
    step.error,
    ctx.t,
    checkOf(state, step, listed, ctx),
    text,
  )}`;
}

/**
 * Says a listed change in its own words, as it stands: on its way; settled, with what was found
 * for the minute it stays listed; or not known done, with what was found of it so far.
 */
export function listedText(
  state: Pick<CardState, "naming">,
  change: ListedChange,
  ctx: ViewContext,
): string {
  const { t } = ctx;
  const what = listedWhat(state, change, ctx);
  if (change.status === "sending") return t("kgHeldAway", { what });
  if (settled(change))
    return joinSentences([what, foundText(change.status === "done" ? "done" : "not_done", t)]);
  const parts = partsText(change.found, state, ctx);
  return parts === "" ? t("kgHeldUnsure", { what }) : `${parts} ${t("kgHeldPartly", { what })}`;
}

/**
 * Shows a listed change in Aula a window's change may clash with, in its own words: on its way;
 * not known done, with what was found of it and **Check again**; or, for the minute it stays listed
 * once settled, what was found.
 */
export function listedNote(
  state: CardState,
  change: ListedChange,
  ctx: ViewContext,
): TemplateResult {
  const { t } = ctx;
  const said = listedText(state, change, ctx);
  if (change.status === "sending" || settled(change)) return alert("info", said);
  const go = whileOnline(state, WINDOW_WAIT);
  const checking = state.waiting.checking(change.id);
  return html`${alert("info", `${said} ${t("kgHeldWait")}`)}
    <div class="window-actions check-again">
      <button
        class="text-button"
        type="button"
        ?disabled=${checking}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${go.click(() => {
          void checkListedChange(state, change, ctx);
        })}
      >
        ${checking ? t("checking") : t("checkAgain")}
      </button>
    </div>`;
}

/**
 * Shows the listed changes `changes` that concern a window, each once, but those that hold
 * `steps`, which their failures show; keeps the window open while there is any.
 */
export function listedNotes(
  state: CardState,
  changes: readonly ListedChange[],
  ctx: ViewContext,
  ...steps: readonly Step[]
): unknown {
  // A step on its way shows its own change as being sent, not as a change listed.
  if (steps.some((step) => step.busy)) return nothing;
  const holding = new Set(steps.flatMap((step) => [step.held?.id, ...(step.own ?? [])]));
  const shown = [...new Map(changes.map((change) => [change.id, change])).values()].filter(
    (change) => !holding.has(change.id),
  );
  if (shown.length > 0) state.keep();
  return shown.map((change) => listedNote(state, change, ctx));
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
