/**
 * Reporting children sick, and writing a message about each, in one window and with one tap once
 * the children are chosen in it: each report goes along the route Aula Connect finds, once it has
 * checked that the child can be, and each message, where the family writes one, in the thread it
 * chooses. A message that fails after the report can be sent again.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import {
  actionErrorText,
  checkSick,
  fetchThreads,
  replyMessage,
  reportSick,
  undoSick,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { TextKey, Translate } from "../core/i18n.ts";
import { capitalize, dayOf, formatDay, formatShortDate, instant } from "../core/dates.ts";
import { rememberThreads } from "../core/memory.ts";
import { rememberSender } from "../core/selection.ts";
import type { Change, Child, SickCheck, Thread, ThreadList, TodayData } from "../core/types.ts";
import type { ActionConfig, SickThread } from "../config/family.ts";
import { allowing, senderOf, type FamilyChild, type FamilyView } from "../model/family.ts";
import type { Address } from "./address.ts";
import type { CardState, ModalRender, Opening } from "./card.ts";
import {
  alert,
  apiError,
  apiErrors,
  faceImage,
  icon,
  label,
  loading,
  turnedOff,
  guardianName,
} from "./primitives.ts";
import { changeFailure, doneAfterError, recheck, unsure } from "./outcome.ts";
import { head, modal } from "./window.ts";

/** How a child is reported sick and written about. */
export interface SickOptions {
  /** The message about the illness, `{name}` standing for the child's first name. */
  readonly message: string | undefined;
  /** The guardian to act as, by the name of the entry's guardian. */
  readonly sender: string | undefined;
  /** The thread each child is written about in, over the one last written in. */
  readonly threads: readonly SickThread[];
  /** Whether a report goes on to writing a message, rather than offering it. */
  readonly write: boolean;
}

/** Returns how a card's configuration has a child reported sick and written about. */
export function sickOptions(config: ActionConfig): SickOptions {
  return {
    message: config.sickMessage,
    sender: config.sender,
    threads: config.sickThreads,
    write: config.sickWrite,
  };
}

/** What reporting a child sick is about: the child, its entries and its day as it is now. */
export interface SickTarget extends SickOptions {
  /** The child, with its entries and day. */
  readonly family: FamilyChild;
}

/** What one child of the window holds: its report, its message, and how they went. */
interface Flow {
  /** Whether the child is reported sick here, or only written about. */
  mode: "report" | "write";
  entry: Child;
  /** Why the report, or taking it back, failed; undefined where it did not. */
  error: unknown;
  /** What is done where reading back finds the change that failed with `error` done after all. */
  found: (() => void) | undefined;
  /** Whether the report, or taking it back, is being read back. */
  checking: boolean;
  /** What was done though Aula answered with an error, of the report or taking it back. */
  afterError: TextKey | undefined;
  /** Whether a message is sent with the report. */
  withMessage: boolean;
  /** Whether the threads are listed to choose another. */
  picking: boolean;
  /** Whether the child was reported sick in this window. */
  reported: boolean;
  /** Whether a report was taken back in this window. */
  undone: boolean;
  /** The entry the check before a report was last asked for. */
  checked: Child | undefined;
  /** What that check answered, or its error; undefined while it runs. */
  check: SickCheck | { readonly error: unknown } | undefined;
  threads: ThreadList | undefined;
  /** The entry the threads were last asked of. */
  threadsOf: Child | undefined;
  threadsError: unknown;
  thread: string | number | undefined;
  /** Why the thread is to be chosen again: the one set is closed, or the one last used old. */
  threadNote: "gone" | "stale" | undefined;
  text: string;
  /** The thread the message was sent in; undefined until it is. */
  sentIn: Thread | undefined;
  /** The thread a message failed to go in, and why; undefined where none did. */
  failed: { readonly thread: Thread; readonly error: unknown } | undefined;
  /** Whether the message that failed is being read back. */
  failedChecking: boolean;
  /** Whether the message was sent though Aula answered with an error. */
  sentAfterError: boolean;
}

/** Fills a message's template in: `{name}` is the child's first name. */
export function fillMessage(template: string, child: Child): string {
  return template.replace(/\{name\}/g, child.first_name);
}

function may(family: FamilyChild, change: Change): boolean {
  return allowing(family, change).length > 0;
}

function since(today: TodayData | undefined, ctx: ViewContext): string | undefined {
  const day = today?.sick.since;
  return day && day < ctx.today ? day : undefined;
}

/** A child of the window, with what is asked about it. */
interface Item {
  readonly target: SickTarget;
  readonly flow: Flow;
  /** Asks the threads of the entry that writes, where not asked already. */
  readonly loadThreads: () => void;
  /** Checks that the child can be reported sick, where not checked for its sender. */
  readonly check: () => void;
  readonly entryFor: (change: Change) => Child;
  /** Sends the message in `thread`, keeping how it went. */
  readonly send: (thread: Thread) => Promise<void>;
  /** Reads back whether the message that failed, `failed`, went in after all. */
  readonly checkSent: (failed: NonNullable<Flow["failed"]>) => void;
  /** Reads back whether the report, or taking it back, that failed was done after all. */
  readonly checkError: () => void;
}

function item(state: CardState, target: SickTarget, ctx: ViewContext): Item {
  const { family } = target;
  const writes = may(family, "messages");
  const mode =
    family.today?.sick.today === true || !may(family, "sick_reports") ? "write" : "report";
  // A family that wrote the day before, or whose child was ill before today, has written
  // already: the message is left out until asked for.
  const wroteAlready =
    family.today?.sick.wrote_yesterday === true || (family.today?.sick.since ?? null) !== null;
  const flow: Flow = {
    mode,
    entry: senderOf(family, target.sender, mode === "write" ? "messages" : "sick_reports"),
    error: undefined,
    found: undefined,
    checking: false,
    afterError: undefined,
    withMessage: writes && (mode === "write" || (target.write && !wroteAlready)),
    picking: false,
    reported: false,
    undone: false,
    checked: undefined,
    check: undefined,
    threads: undefined,
    threadsOf: undefined,
    threadsError: undefined,
    thread: undefined,
    threadNote: undefined,
    text: fillMessage(target.message ?? ctx.t("sickMessageDefault"), family.child),
    sentIn: undefined,
    failed: undefined,
    failedChecking: false,
    sentAfterError: false,
  };
  const entryFor = (change: Change): Child =>
    flow.entry.allowed.includes(change) ? flow.entry : senderOf(family, target.sender, change);
  const loadThreads = (): void => {
    const entry = entryFor("messages");
    if (flow.threadsOf === entry) return;
    flow.threadsOf = entry;
    flow.threads = undefined;
    flow.threadsError = undefined;
    const set = target.threads.find((found) => found.child === family.child.child_id);
    fetchThreads(state.callWS, entry, set ? [set.thread] : []).then(
      (threads) => {
        if (flow.threadsOf !== entry) return;
        flow.threads = threads;
        rememberThreads(family.child.child_id, threads.threads);
        const open = (id: string | number | null): Thread | undefined =>
          threads.threads.find(
            (found) => String(found.thread_id) === String(id) && found.can_reply,
          );
        if (set) {
          flow.thread = open(set.thread)?.thread_id;
          flow.threadNote = flow.thread === undefined ? "gone" : undefined;
        } else {
          flow.thread = threads.remembered_stale ? undefined : open(threads.remembered)?.thread_id;
          flow.threadNote =
            threads.remembered_stale && threads.remembered !== null ? "stale" : undefined;
        }
        state.requestUpdate();
      },
      (error: unknown) => {
        if (flow.threadsOf !== entry) return;
        flow.threadsError = error;
        state.requestUpdate();
      },
    );
  };
  const checks = may(family, "sick_reports") && (family.today?.sick.route ?? "none") !== "none";
  // An answer for an entry no longer chosen is left unshown.
  const check = (): void => {
    if (!checks || flow.mode !== "report" || flow.checked === flow.entry) return;
    const entry = flow.entry;
    flow.checked = entry;
    flow.check = undefined;
    const settle = (answer: SickCheck | { readonly error: unknown }): void => {
      if (flow.checked !== entry) return;
      flow.check = answer;
      state.requestUpdate();
    };
    checkSick(state.callWS, entry).then(settle, (error: unknown) => {
      settle({ error });
    });
  };
  const sent = (thread: Thread, entry: Child, afterError: boolean): void => {
    rememberSender(family.child.child_id, entry.entry_id);
    flow.sentIn = thread;
    flow.failed = undefined;
    flow.sentAfterError = afterError;
  };
  const send = async (thread: Thread): Promise<void> => {
    const entry = entryFor("messages");
    try {
      const answer = await replyMessage(state.callWS, entry, thread.thread_id, flow.text.trim());
      sent(thread, entry, answer.afterError);
    } catch (error: unknown) {
      flow.failed = { thread, error };
    }
  };
  // Reading back sends nothing: what it finds is said, done or not.
  const checkSent = (failed: NonNullable<Flow["failed"]>): void => {
    const entry = entryFor("messages");
    flow.failedChecking = true;
    state.requestUpdate();
    void recheck(
      state.callWS,
      failed.error,
      () => {
        flow.failedChecking = false;
        sent(failed.thread, entry, true);
        state.requestUpdate();
      },
      (error) => {
        flow.failedChecking = false;
        flow.failed = { thread: failed.thread, error };
        state.requestUpdate();
      },
    );
  };
  const checkError = (): void => {
    flow.checking = true;
    state.requestUpdate();
    void recheck(
      state.callWS,
      flow.error,
      () => {
        flow.checking = false;
        flow.error = undefined;
        flow.found?.();
        state.requestUpdate();
      },
      (error) => {
        flow.checking = false;
        flow.error = error;
        state.requestUpdate();
      },
    );
  };
  return { target, flow, loadThreads, check, entryFor, send, checkSent, checkError };
}

/** What a child's part of the window would send, and whether it is ready to. */
interface Part {
  readonly view: unknown;
  /** Whether the child is to be reported sick. */
  readonly report: boolean;
  /** The thread a message goes in; undefined where none does. */
  readonly thread: Thread | undefined;
  /** Whether what it would send can be sent now. */
  readonly ready: boolean;
}

function senders(
  current: Item,
  entries: readonly Child[],
  ctx: ViewContext,
  state: CardState,
  busy: boolean,
): unknown {
  if (entries.length < 2) return nothing;
  const { flow } = current;
  const id = `sender-${String(current.target.family.child.child_id)}`;
  return html`<div class="field">
    <span class="field-label" id=${id}>${ctx.t("sendAs")}</span>
    <div class="choices" role="group" aria-labelledby=${id}>
      ${entries.map(
        (entry) =>
          html`<button
            class="choice"
            type="button"
            aria-pressed=${entry === flow.entry ? "true" : "false"}
            ?disabled=${busy}
            @click=${() => {
              flow.entry = entry;
              if (flow.withMessage) current.loadThreads();
              state.requestUpdate();
            }}
          >
            ${guardianName(entry)}
          </button>`,
      )}
    </div>
  </div>`;
}

function threadMeta(thread: Thread, ctx: ViewContext): string {
  const at = instant(thread.last_activity);
  return [
    ...thread.employees,
    ...(at ? [formatShortDate(dayOf(at, ctx.zone), ctx.language)] : []),
  ].join(" · ");
}

function threadPicker(
  current: Item,
  name: string,
  ctx: ViewContext,
  state: CardState,
  busy: boolean,
): unknown {
  const { t } = ctx;
  const { flow } = current;
  const threads = flow.threads;
  if (flow.threadsError !== undefined) return alert("error", actionErrorText(flow.threadsError, t));
  if (!threads) return loading(t);
  if (threads.threads.length === 0) return alert("info", t("noThreads", { name }));
  const chosen = threads.threads.find((found) => found.thread_id === flow.thread);
  // The thread set or last used is shown alone, the others a tap away.
  if (chosen && !flow.picking)
    return html`<div class="thread-chosen">
      <span class="thread-text"
        ><span class="thread-subject">${chosen.subject}</span
        ><span class="thread-meta">${threadMeta(chosen, ctx)}</span></span
      >
      <button
        class="text-button"
        type="button"
        ?disabled=${busy}
        @click=${() => {
          flow.picking = true;
          state.requestUpdate();
        }}
      >
        ${t("changeThread")}
      </button>
    </div>`;
  return html`${
      flow.threadNote === undefined
        ? nothing
        : alert("warning", t(flow.threadNote === "gone" ? "threadConfiguredGone" : "threadStale"))
    }
    <div class="threads" role="radiogroup" aria-label=${t("threadLabel")}>
      ${threads.threads.map(
        (thread) =>
          html`<label class="thread ${thread.can_reply ? "" : "closed"}">
            <input
              type="radio"
              name=${`thread-${String(current.target.family.child.child_id)}`}
              .checked=${thread.thread_id === flow.thread}
              ?disabled=${!thread.can_reply || busy}
              @change=${() => {
                flow.thread = thread.thread_id;
                flow.threadNote = undefined;
                state.requestUpdate();
              }}
            />
            <span class="thread-text"
              ><span class="thread-subject">${thread.subject}</span
              ><span class="thread-meta">${threadMeta(thread, ctx)}</span></span
            >
          </label>`,
      )}
    </div>`;
}

function messagePart(
  current: Item,
  name: string,
  ctx: ViewContext,
  state: CardState,
  busy: boolean,
  withReport: boolean,
): unknown {
  const { t } = ctx;
  const { flow } = current;
  const id = `sick-message-${String(current.target.family.child.child_id)}`;
  const toggle = withReport
    ? html`<button
        class="switch-row"
        type="button"
        role="switch"
        aria-checked=${flow.withMessage ? "true" : "false"}
        ?disabled=${busy}
        @click=${() => {
          flow.withMessage = !flow.withMessage;
          if (flow.withMessage) current.loadThreads();
          state.requestUpdate();
        }}
      >
        <span>${t("sendAlso")}</span><span class="switch" aria-hidden="true"></span>
      </button>`
    : nothing;
  if (withReport && !flow.withMessage) return toggle;
  return html`${toggle}
    <div class="field">
      <span class="field-label">${t("threadLabel")}</span>
      ${threadPicker(current, name, ctx, state, busy)}
    </div>
    <div class="field">
      <label class="field-label" for=${id}>${t("messageLabel")}</label>
      <textarea
        id=${id}
        class="text-input"
        rows="3"
        .value=${flow.text}
        ?disabled=${busy}
        @input=${(event: Event) => {
          flow.text = (event.target as HTMLTextAreaElement).value;
          state.requestUpdate();
        }}
      ></textarea>
    </div>`;
}

function part(
  current: Item,
  ctx: ViewContext,
  state: CardState,
  busy: boolean,
  undo: (current: Item) => void,
): Part {
  const { t } = ctx;
  const { target, flow } = current;
  const { family } = target;
  const { child, today } = family;
  const name = state.face(child).name;
  const route = today?.sick.route ?? "none";
  const reports = may(family, "sick_reports");
  const writes = may(family, "messages");
  const check = flow.check;
  const found = check !== undefined && !("error" in check) ? check : undefined;
  const sickToday =
    flow.reported || ((today?.sick.today === true || found?.sick_today === true) && !flow.undone);
  const reporting = flow.mode === "report" && reports;
  // The check speaks for this moment: a route it finds none on, or a child it cannot find, is no report.
  const cannot =
    route === "none" || (found !== undefined && (found.route === "none" || !found.child_found));
  const report = reporting && !sickToday && !cannot;
  // Until the check answers, and where it fails, the report waits: it may not reach the child.
  let summary: unknown = nothing;
  let ready = !report;
  if (sickToday)
    summary = doneLine(
      t("sickDone", { name }),
      route === "aula" && reports
        ? html`<button
            class="text-button"
            type="button"
            ?disabled=${busy}
            @click=${() => {
              undo(current);
            }}
          >
            ${t("undoReport")}
          </button>`
        : nothing,
    );
  else if (reporting && !cannot) {
    if (check === undefined) summary = loading(t);
    else if ("error" in check) summary = alert("error", actionErrorText(check.error, t));
    else {
      ready = true;
      const day = capitalize(formatDay(ctx.today, ctx.language), ctx.language);
      summary = html`<div class="sick-summary">
        ${icon("mdi:thermometer")}
        <span class="sick-summary-text"
          ><strong>${t("sickSummary", { name })}</strong
          ><span
            >${[day, t(route === "tabulex" ? "sickFinal" : "sickUndoable")].join(" · ")}</span
          ></span
        >
      </div>`;
    }
  }
  // The institution is said only where it tells the children shown apart.
  let routeLine: unknown = nothing;
  if (reporting && !sickToday && cannot)
    routeLine = html`<p class="route none">
      ${icon("mdi:information-outline")}<span>${t("sickRouteNone", { name })}</span>
    </p>`;
  else if (report && family.showsInstitution)
    routeLine = html`<p class="route ${route}">
      ${icon("mdi:check-circle-outline")}<span
        >${t("sickRoute", { institution: child.institution_name })}</span
      >
    </p>`;
  const earlier = since(today, ctx);
  const notes = html`${
    !report && earlier
      ? html`<p class="info-line">
          ${icon("mdi:thermometer")}<span
            >${t("sickSinceDay", { name, day: formatDay(earlier, ctx.language) })}</span
          >
        </p>`
      : nothing
  }${
    !report && today?.sick.wrote_yesterday
      ? html`<p class="info-line">
          ${icon("mdi:message-check-outline")}<span>${t("wroteYesterday")}</span>
        </p>`
      : nothing
  }`;
  // Where nothing is to be reported, the part is for the message alone.
  if (!report && writes && !flow.withMessage) {
    flow.withMessage = true;
    current.loadThreads();
  }
  const chosen = flow.threads?.threads.find((found) => found.thread_id === flow.thread);
  // A message with no thread to go in is no message: the report goes alone.
  const message =
    flow.withMessage &&
    writes &&
    flow.threadsError === undefined &&
    (flow.threads === undefined || flow.threads.threads.length > 0);
  const canWrite = chosen !== undefined && flow.text.trim() !== "";
  return {
    view: html`${flow.undone ? alert("info", t("undone")) : nothing} ${afterError(flow, t)}
    ${routeLine}
    ${senders(current, allowing(family, reporting ? "sick_reports" : "messages"), ctx, state, busy)}
    ${summary} ${notes} ${writes ? messagePart(current, name, ctx, state, busy, report) : nothing}
    ${flowFailure(current, t)}`,
    report,
    thread: message && canWrite ? chosen : undefined,
    ready:
      (report ? ready : true) &&
      (message ? canWrite : report) &&
      !flow.checking &&
      !unsure(flow.error),
  };
}

// What the report or taking it back did though Aula answered with an error.
function afterError(flow: Flow, t: Translate): unknown {
  return flow.afterError === undefined ? nothing : doneAfterError(t(flow.afterError), t);
}

// Why the report or taking it back failed, with the button that reads it back where it is unsure.
function flowFailure(current: Item, t: Translate): unknown {
  return changeFailure(current.flow.error, t, {
    checking: current.flow.checking,
    run: current.checkError,
  });
}

function doneLine(text: string, after: unknown = nothing): TemplateResult {
  return html`<p class="done-line">
    ${icon("mdi:check-circle-outline")}<span>${text}</span>${after}
  </p>`;
}

/** The key of the sick window a sick card opens, as its button's `data-detail`. */
const SICK_KEY = "sick";

const SICK_ADDRESS: Address = { kind: "sygemeld", ids: [] };

/**
 * The sick window open on a card: opened, and given at every render the children as the card
 * shows them then, as a child's day may come only after the window opened.
 */
export class SickWindow {
  readonly #state: CardState;
  #render: ((offered: readonly SickTarget[]) => ModalRender) | undefined;

  /** Keeps the window that `state` opens. */
  constructor(state: CardState) {
    this.#state = state;
  }

  /** The card the window opens on. */
  get state(): CardState {
    return this.#state;
  }

  /** Opens the window, as `openSick` does, for `offered`. */
  open(offered: readonly SickTarget[]): void {
    const render = sickWindow(this.#state);
    this.#render = render;
    this.#state.openModal(SICK_KEY, render(offered), SICK_ADDRESS, undefined, () => {
      if (this.#render === render) this.#render = undefined;
    });
  }

  /** Gives the open window `offered` as the card shows them now; nothing where it is closed. */
  show(offered: readonly SickTarget[]): void {
    if (this.#render) this.#state.renew(SICK_KEY, this.#render(offered));
  }
}

/**
 * Opens the window that reports a child sick and writes about it, with one tap, once the child is
 * chosen in it: none is chosen at first, so that nothing is sent by a tap alone, and one child at
 * a time. A child reported sick already, or one whose reports are turned off, is written about;
 * one none of whose entries allows reporting or writing is not offered. A child chosen before its
 * day has come waits for it. `key` is the opening button's `data-detail`.
 */
export function openSick(state: CardState, offered: readonly SickTarget[], key: string): void {
  state.openModal(key, sickWindow(state)(offered), SICK_ADDRESS);
}

// What the window has come to is kept while it is open; what it shows is rendered of the children
// given, as they stand.
function sickWindow(state: CardState): (offered: readonly SickTarget[]) => ModalRender {
  const items = new Map<number, Item>();
  const win: { busy: boolean; done: boolean; chosen: number | undefined } = {
    busy: false,
    done: false,
    chosen: undefined,
  };
  const run = (action: () => Promise<void>): void => {
    win.busy = true;
    state.requestUpdate();
    void action().then(() => {
      win.busy = false;
      state.requestUpdate();
    });
  };
  const undo = (current: Item): void => {
    const entry = current.entryFor("sick_reports");
    const { flow } = current;
    const undone = (after: boolean): void => {
      flow.entry = entry;
      flow.reported = false;
      flow.undone = true;
      flow.sentIn = undefined;
      flow.failed = undefined;
      flow.error = undefined;
      flow.afterError = after ? "afterSickUndone" : undefined;
      flow.mode = "report";
      win.done = false;
    };
    run(async () => {
      try {
        undone((await undoSick(state.callWS, entry)).afterError);
      } catch (error: unknown) {
        flow.error = error;
        flow.found = () => {
          undone(true);
        };
      }
    });
  };
  const write = (current: Item): void => {
    current.flow.withMessage = true;
    current.loadThreads();
    win.done = false;
    state.requestUpdate();
  };
  return (offered) => (ctx, close) => {
    const { t } = ctx;
    const day = capitalize(formatDay(ctx.today, ctx.language), ctx.language);
    const targets = offered.filter(
      (target) => may(target.family, "sick_reports") || may(target.family, "messages"),
    );
    const target = targets.find((found) => found.family.child.child_id === win.chosen);
    let current: Item | undefined;
    // What a child can be reported by, and how, is told by its day: until it has come, the
    // child waits.
    const waiting =
      target !== undefined &&
      !items.has(target.family.child.child_id) &&
      target.family.today === undefined &&
      target.family.error === undefined;
    if (target && !waiting) {
      const id = target.family.child.child_id;
      current = items.get(id);
      // A child taken without its day, which could not be had, is taken anew once it has come.
      const came = current?.target.family.today === undefined && target.family.today !== undefined;
      if (!current || (came && !win.busy)) {
        current = item(state, target, ctx);
        items.set(id, current);
        if (current.flow.withMessage) current.loadThreads();
      }
      current.check();
    }
    const name = current ? state.face(current.target.family.child).name : "";
    if (current && win.done)
      return modal(doneWindow(current, name, ctx, close, win.busy, { undo, run, write }), close);
    const own = current && part(current, ctx, state, win.busy, undo);
    let label = t("reportSickTitle");
    if (own?.report) label = t(own.thread === undefined ? "reportSick" : "reportAndSend");
    else if (own) label = t("sendMessage");
    const submit = (found: Item, ready: Part): void => {
      const { flow } = found;
      run(async () => {
        // The report first, then the message: a failed report sends nothing more.
        if (ready.report) {
          const entry = flow.entry;
          const reported = (after: boolean): void => {
            rememberSender(found.target.family.child.child_id, entry.entry_id);
            flow.reported = true;
            flow.undone = false;
            flow.error = undefined;
            flow.afterError = after ? "afterSickReported" : undefined;
          };
          try {
            reported((await reportSick(state.callWS, entry)).afterError);
          } catch (error: unknown) {
            flow.error = error;
            // Found reported after all, the message is left to be written from the done window.
            flow.found = () => {
              reported(true);
              win.done = true;
            };
            return;
          }
        }
        if (ready.thread) await found.send(ready.thread);
        win.done = true;
      });
    };
    return modal(
      html`${head(t("reportSickTitle"), [day], [], ctx, close)}
        <div class="field">
          <span class="field-label" id="sick-who">${t("whoIsSick")}</span>
          <div class="choices" role="group" aria-labelledby="sick-who">
            ${targets.map((option) => {
              const id = option.family.child.child_id;
              const face = state.face(option.family.child);
              return html`<button
                class="choice face-choice"
                type="button"
                aria-pressed=${id === win.chosen ? "true" : "false"}
                ?disabled=${win.busy}
                @click=${() => {
                  win.chosen = id;
                  state.requestUpdate();
                }}
              >
                ${faceImage(face, "mini")}<span>${face.name}</span>
              </button>`;
            })}
          </div>
        </div>
        ${waiting ? loading(t) : nothing}
        ${
          target?.family.today === undefined && target?.family.error !== undefined
            ? apiError(target.family.error, t)
            : nothing
        }
        ${own?.view ?? nothing}
        <div class="window-actions">
          <button class="text-button" type="button" @click=${close}>${t("cancel")}</button>
          <button
            class="filled-button"
            type="button"
            ?disabled=${win.busy || !own?.ready}
            @click=${
              current && own
                ? () => {
                    submit(current, own);
                  }
                : undefined
            }
          >
            ${win.busy ? t("sending") : label}
          </button>
        </div>`,
      close,
    );
  };
}

/** What the done window can do again: take a report back, send again, and write after a report. */
interface Actions {
  readonly undo: (current: Item) => void;
  readonly run: (action: () => Promise<void>) => void;
  readonly write: (current: Item) => void;
}

function doneWindow(
  current: Item,
  name: string,
  ctx: ViewContext,
  close: () => void,
  busy: boolean,
  actions: Actions,
): TemplateResult {
  const { undo, run, write } = actions;
  const { t } = ctx;
  const day = capitalize(formatDay(ctx.today, ctx.language), ctx.language);
  const { flow, target } = current;
  const { sentIn, failed } = flow;
  const sickToday = flow.reported || (target.family.today?.sick.today === true && !flow.undone);
  return html`${head(t("reportSickTitle"), [day], [], ctx, close)} ${flowFailure(current, t)}
    ${
      sickToday
        ? doneLine(
            t("sickDone", { name }),
            flow.reported && target.family.today?.sick.route === "aula"
              ? html`<button
                  class="text-button"
                  type="button"
                  ?disabled=${busy || flow.checking || unsure(flow.error)}
                  @click=${() => {
                    undo(current);
                  }}
                >
                  ${t("undoReport")}
                </button>`
              : nothing,
          )
        : nothing
    }
    ${afterError(flow, t)}
    ${
      sentIn
        ? html`<p class="done-line">
              ${icon("mdi:send-check-outline")}<span
                >${t("sentIn", { thread: sentIn.subject })}</span
              >
            </p>
            ${flow.sentAfterError ? doneAfterError(t("afterMessageSent"), t) : nothing}`
        : nothing
    }
    ${
      failed
        ? changeFailure(
            failed.error,
            t,
            {
              checking: flow.failedChecking,
              run: () => {
                current.checkSent(failed);
              },
            },
            `${t("messageFailed")} ${actionErrorText(failed.error, t)}`,
          )
        : nothing
    }
    <div class="window-actions">
      ${
        failed
          ? html`<button
              class="filled-button"
              type="button"
              ?disabled=${busy || flow.failedChecking || unsure(failed.error)}
              @click=${() => {
                run(() => current.send(failed.thread));
              }}
            >
              ${busy ? t("sending") : t("sendAgain")}
            </button>`
          : html`${
                sickToday && !sentIn && may(target.family, "messages")
                  ? html`<button
                      class="text-button"
                      type="button"
                      ?disabled=${busy}
                      @click=${() => {
                        write(current);
                      }}
                    >
                      ${t("writeMessage")}
                    </button>`
                  : nothing
              } <button class="filled-button" type="button" @click=${close}>${t("close2")}</button>`
      }
    </div>`;
}

/**
 * Says how long a child reported sick has been ill, or that it is not reported sick today; while
 * its day is on its way, that it is, and nothing where it could not be had.
 */
function sickState(family: FamilyChild, ctx: ViewContext): string | undefined {
  const { t } = ctx;
  if (family.today === undefined) return family.error === undefined ? t("loading") : undefined;
  if (!family.today.sick.today) return t("notSick");
  const earlier = since(family.today, ctx);
  return earlier ? t("sickSince", { day: formatDay(earlier, ctx.language) }) : undefined;
}

/** Shows a label saying a child is reported sick today, where it is. */
export function sickLabel(
  family: { readonly today: TodayData | undefined },
  ctx: ViewContext,
): unknown {
  return family.today?.sick.today
    ? label(html`${icon("mdi:thermometer")}${ctx.t("sickToday")}`, "warning")
    : nothing;
}

/**
 * Renders the sick card: a row for each child saying whether it is reported sick today, and the
 * button that opens the window to report sick, where any of the children can be reported or
 * written about.
 */
export function renderSickCard(
  view: FamilyView,
  ctx: ViewContext,
  sick: SickWindow,
  options: SickOptions,
): TemplateResult {
  const { t } = ctx;
  const { state } = sick;
  const offered = view.children.map((family) => ({ family, ...options }));
  sick.show(offered);
  const acts = view.children.some(
    (family) => may(family, "sick_reports") || may(family, "messages"),
  );
  const errors = view.children.flatMap((family) =>
    family.today === undefined && family.error !== undefined ? [family.error] : [],
  );
  return html`<section class="family-card" aria-label=${t("sickTitle")}>
    <h2 class="block-head">${icon("mdi:thermometer")}<span>${t("sickTitle")}</span></h2>
    ${apiErrors(errors, t)}
    <ul class="family-rows">
      ${view.children.map((family) => {
        const face = state.face(family.child);
        const sub = sickState(family, ctx);
        return html`<li class="family-row">
          ${faceImage(face)}
          <span class="family-text">
            <span class="family-title">${face.name}</span>
            ${sub ? html`<span class="family-sub">${sub}</span>` : nothing}
          </span>
          ${sickLabel(family, ctx)}
        </li>`;
      })}
    </ul>
    ${
      acts
        ? html`<div class="window-actions">
            <button
              class="filled-button"
              type="button"
              aria-haspopup="dialog"
              data-detail="sick"
              @click=${() => {
                sick.open(offered);
              }}
            >
              ${icon("mdi:thermometer")}<span>${t("reportSickTitle")}</span>
            </button>
          </div>`
        : html`${turnedOff("sickReportsOff", t)}${turnedOff("messagesOff", t)}`
    }
  </section>`;
}

/**
 * Returns how the sick window the page's address names is opened: at its first step, no child
 * chosen, for the children whose entries allow reporting or writing, once their days have come or
 * could not be had.
 */
export function sickOpening(
  families: readonly FamilyChild[],
  options: SickOptions,
  sick: SickWindow,
): Opening {
  const offered = families.filter(
    (family) => may(family, "sick_reports") || may(family, "messages"),
  );
  if (offered.length === 0) return "addressNotShared";
  if (offered.some((family) => family.today === undefined && family.error === undefined)) {
    return "wait";
  }
  return () => {
    sick.open(families.map((family) => ({ family, ...options })));
  };
}
