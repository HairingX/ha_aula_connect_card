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
  errorKey,
  fetchThreads,
  replyMessage,
  reportSick,
  undoSick,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { Translate } from "../core/i18n.ts";
import { capitalize, dayOf, formatDay, formatShortDate, instant } from "../core/dates.ts";
import { rememberThreads } from "../core/memory.ts";
import { rememberSender } from "../core/selection.ts";
import type {
  Change,
  Child,
  ChildDay,
  ListedChange,
  SickCheck,
  Thread,
  ThreadList,
  SickReport,
} from "../core/types.ts";
import type { ActionConfig, SickThread } from "../config/family.ts";
import { lastAttended } from "../model/facts.ts";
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
import {
  follow,
  sendStep,
  held,
  listedNotes,
  stepAfterError,
  stepFailure,
  unsure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  waitNote,
  closeText,
  type Step,
} from "./outcome.ts";
import { meetsDays } from "./waiting.ts";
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
  /**
   * Opens a child's times of the coming days over the window, given the opening button's
   * `data-detail`; undefined where they may not be changed now, and missing where not from here.
   */
  readonly times?: (child: Child) => ((key: string) => void) | undefined;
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
  /** The report, or taking it back, whichever was sent last. */
  readonly report: Step;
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
  thread: number | undefined;
  /** Why the thread is to be chosen again: the one set is closed, or the one last used old. */
  threadNote: "gone" | "stale" | undefined;
  text: string;
  /** The message, with the thread it was last sent in; undefined until it is. */
  message: Step & { thread: Thread | undefined };
}

// The thread chosen to write in, once the threads have come.
function chosenOf(flow: Flow): Thread | undefined {
  return flow.threads?.threads.find((found) => found.thread_id === flow.thread);
}

/** Fills a message's template in: `{name}` is the child's first name. */
export function fillMessage(template: string, child: Child): string {
  return template.replace(/\{name\}/g, child.first_name);
}

function may(family: FamilyChild, change: Change): boolean {
  return allowing(family, change).length > 0;
}

/** Tells whether a child may be reported sick, or written about, through one of its entries. */
export function reportable(target: SickTarget): boolean {
  return may(target.family, "sick_reports") || may(target.family, "messages");
}

/** Tells whether a child's sick report can be taken back, as Aula Connect tells it, through an entry allowing it. */
export function undoAllowed(family: FamilyChild): boolean {
  return family.child.sick_report?.can_undo === true && may(family, "sick_reports");
}

// The first day of the sickness today is in, where it began before today.
function since(today: ChildDay | undefined, ctx: ViewContext): string | undefined {
  const day = today?.presence.state === "sick" ? today.presence.since : null;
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
  /** The threads the message would go in: the one chosen, and the one it was sent in last. */
  readonly threads: () => readonly number[];
}

// A step not taken yet, with no thread.
function untaken(): Step & { thread: Thread | undefined } {
  return { busy: false, error: undefined, done: false, thread: undefined };
}

function item(state: CardState, target: SickTarget, ctx: ViewContext): Item {
  const { family } = target;
  const writes = may(family, "messages");
  const mode =
    family.child.sick_report?.reported === true || !may(family, "sick_reports")
      ? "write"
      : "report";
  // A family that wrote on the last date the child attended, or whose child was ill then, has
  // written already: the message is left out until asked for.
  const before = lastAttended(family.dates, ctx.today);
  const wroteAlready = before?.wrote === true || before?.presence.state === "sick";
  const flow: Flow = {
    mode,
    entry: senderOf(family, target.sender, mode === "write" ? "messages" : "sick_reports"),
    report: untaken(),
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
    message: untaken(),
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
    const asks = [set?.thread].filter((id) => typeof id === "number");
    fetchThreads(state.callWS, entry, asks).then(
      (threads) => {
        if (flow.threadsOf !== entry) return;
        flow.threads = threads;
        rememberThreads(family.child.child_id, threads.threads);
        const open = (id: number | null): Thread | undefined =>
          threads.threads.find((found) => found.thread_id === id && found.can_reply);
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
  const checks = may(family, "sick_reports") && (family.child.sick_route ?? "none") !== "none";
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
  const send = async (thread: Thread): Promise<void> => {
    const entry = entryFor("messages");
    flow.message.thread = thread;
    const text = flow.text.trim();
    await sendStep(
      state,
      flow.message,
      (callWS) => replyMessage(callWS, entry, thread.thread_id, text),
      () => {
        rememberSender(family.child.child_id, entry.entry_id);
      },
    );
  };
  const threads = (): number[] =>
    [...new Set([flow.thread, flow.message.thread?.thread_id])].filter((id) => id !== undefined);
  return { target, flow, loadThreads, check, entryFor, send, threads };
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
  if (flow.threadsError !== undefined) return apiError(flow.threadsError, t);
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

// The button that takes a child's report today back, waiting for the connection while it is down.
function undoButton(
  current: Item,
  busy: boolean,
  state: CardState,
  ctx: ViewContext,
  undo: (current: Item) => void,
): TemplateResult {
  const go = whileOnline(state, WINDOW_WAIT);
  return html`<button
    class="text-button"
    type="button"
    ?disabled=${busy || held(current.flow.report)}
    aria-disabled=${go.disabled}
    aria-describedby=${go.describedBy}
    @click=${go.click(() => {
      undo(current);
    })}
  >
    ${ctx.t("undoReport")}
  </button>`;
}

function foundOf(flow: Flow): SickCheck | undefined {
  const { check } = flow;
  return check !== undefined && !("error" in check) ? check : undefined;
}

// Whether the child can be reported sick, or the report taken back, now: as the entry reporting it
// tells it since a report was sent or taken back here, else as the check found it.
function reportOf({ flow, target }: Item): SickReport | null {
  const entry = target.family.entries.find((each) => each.entry_id === flow.entry.entry_id);
  const told = (entry ?? flow.entry).sick_report;
  return flow.reported || flow.undone ? told : (foundOf(flow)?.sick_report ?? told);
}

// Whether the child stands reported sick: reported in this window, or as Aula Connect tells it,
// and not taken back here since.
function reportedNow(current: Item): boolean {
  return current.flow.reported || (reportOf(current)?.reported === true && !current.flow.undone);
}

// Whether the report can be taken back, as Aula Connect tells it, through an entry allowing it.
function canUndo(current: Item): boolean {
  return reportOf(current)?.can_undo === true && may(current.target.family, "sick_reports");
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
  const route = foundOf(flow)?.route ?? child.sick_route ?? "none";
  const reports = may(family, "sick_reports");
  const writes = may(family, "messages");
  const check = flow.check;
  const sickToday = reportedNow(current);
  const reporting = flow.mode === "report" && reports;
  // The check speaks for this moment, else the entry: a child that cannot be reported is no report.
  const cannot = route === "none" || reportOf(current)?.can_report === false;
  const report = reporting && !sickToday && !cannot;
  // Until the check answers, and where it fails, the report waits: it may not reach the child.
  let summary: unknown = nothing;
  let ready = !report;
  if (sickToday)
    summary = doneLine(
      t("sickDone", { name }),
      canUndo(current) ? undoButton(current, busy, state, ctx, undo) : nothing,
    );
  else if (reporting && !cannot) {
    if (check !== undefined && "error" in check) summary = apiError(check.error, t);
    else {
      // The summary stands while the check runs, so that the window keeps its height when it
      // answers: only its second line waits for it.
      const checking = check === undefined;
      ready = !checking;
      const day = capitalize(formatDay(ctx.today, ctx.language), ctx.language);
      summary = html`<div class="sick-summary">
        ${icon("mdi:thermometer")}
        <span class="sick-summary-text"
          ><strong>${t("sickSummary", { name })}</strong
          ><span role=${checking ? "status" : nothing} aria-busy=${checking ? "true" : nothing}
            >${
              checking
                ? t("loading")
                : [day, t(route === "tabulex" ? "sickFinal" : "sickUndoable")].join(" · ")
            }</span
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
    !report && lastAttended(family.dates, ctx.today)?.wrote === true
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
  const chosen = chosenOf(flow);
  // A message with no thread to go in is no message: the report goes alone.
  const message =
    flow.withMessage &&
    writes &&
    flow.threadsError === undefined &&
    (flow.threads === undefined || flow.threads.threads.length > 0);
  const canWrite = chosen !== undefined && flow.text.trim() !== "";
  const thread = message && canWrite ? chosen : undefined;
  return {
    view: html`${flow.undone ? alert("info", t("undone")) : nothing} ${afterError(flow, t)}
    ${routeLine}
    ${senders(current, allowing(family, reporting ? "sick_reports" : "messages"), ctx, state, busy)}
    ${summary} ${notes} ${writes ? messagePart(current, name, ctx, state, busy, report) : nothing}
    ${stepFailure(state, flow.report, ctx)} ${messageFailure(state, flow.message, ctx)}
    ${listedNotes(state, concerns(state, current, ctx), ctx, flow.report, flow.message)}`,
    report,
    thread,
    ready:
      (report ? ready : true) &&
      (message ? canWrite : report) &&
      !held(flow.report) &&
      !(thread !== undefined && held(flow.message)),
  };
}

// The listed changes the child's part of the window could clash with: a report of its day or
// taking it back, through any login, and a message in a thread it would go in.
function concerns(state: CardState, current: Item, ctx: ViewContext): ListedChange[] {
  const threads = current.threads();
  return [
    ...state.waiting.concerning({
      commands: ["sick/report", "sick/undo"],
      children: [current.target.family.child.child_id],
      about: (about) => meetsDays(about, ctx.today, ctx.today),
    }),
    ...state.waiting.concerning({
      commands: ["thread/reply"],
      entryId: current.entryFor("messages").entry_id,
      about: (about) => threads.some((id) => id === about.thread_id),
    }),
  ];
}

// Why the message failed; where it cannot be seen whether it went, it is not said that it did not.
// A thread Aula no longer has is one to choose another for, as this window chooses the thread.
function messageFailure(state: CardState, message: Step, ctx: ViewContext): unknown {
  const { t } = ctx;
  const why =
    errorKey(message.error) === "thread_not_found"
      ? t("sickThreadNotFound")
      : actionErrorText(message.error, t);
  return stepFailure(
    state,
    message,
    ctx,
    unsure(message.error) ? undefined : `${t("messageFailed")} ${why}`,
  );
}

// What the report or taking it back did though Aula answered with an error.
function afterError(flow: Flow, t: Translate): unknown {
  return stepAfterError(flow.report, t(flow.undone ? "afterSickUndone" : "afterSickReported"), t);
}

function doneLine(text: string, after: unknown = nothing): TemplateResult {
  return html`<p class="done-line">
    ${icon("mdi:check-circle-outline")}<span>${text}</span>${after}
  </p>`;
}

/** The key of the sick window a sick card opens, as its button's `data-detail`. */
const SICK_KEY = "sick";

const SICK_ADDRESS: Address = { kind: "sick", ids: [] };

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
  const undone = (flow: Flow): void => {
    flow.reported = false;
    flow.undone = true;
    flow.message = untaken();
    flow.mode = "report";
    win.done = false;
  };
  const undo = (current: Item): void => {
    const entry = current.entryFor("sick_reports");
    const { flow } = current;
    run(async () => {
      await sendStep(
        state,
        flow.report,
        (callWS) => undoSick(callWS, entry),
        () => {
          flow.entry = entry;
          undone(flow);
        },
      );
    });
  };
  // The child's report or taking it back, and its message, each follow the listed change that
  // holds them.
  const hold = (current: Item): void => {
    follow(state, current.flow.report);
    follow(state, current.flow.message);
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
    const targets = offered.filter(reportable);
    const target = targets.find((found) => found.family.child.child_id === win.chosen);
    let current: Item | undefined;
    // What a child can be reported by, and how, is told by its day, and whether it was written
    // about by the last date it attended: until both have come, the child waits.
    const waiting =
      target !== undefined &&
      !items.has(target.family.child.child_id) &&
      (target.family.today === undefined || target.family.earlierComing) &&
      target.family.error === undefined;
    if (target && !waiting) {
      const id = target.family.child.child_id;
      current = items.get(id);
      // A child taken without its day, which could not be had, is taken anew once it has come.
      const came = current?.target.family.today === undefined && target.family.today !== undefined;
      if (!current || (came && !win.busy)) {
        current = item(state, target, ctx);
        if (current.flow.withMessage) current.loadThreads();
      } else current = { ...current, target };
      items.set(id, current);
      current.check();
      hold(current);
    }
    const name = current ? state.face(current.target.family.child).name : "";
    if (current && win.done)
      return modal(
        doneWindow(current, name, ctx, close, win.busy, { state, undo, run, write }),
        close,
      );
    const go = whileOnline(state, WINDOW_WAIT);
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
          const reported = (): void => {
            rememberSender(found.target.family.child.child_id, entry.entry_id);
            flow.reported = true;
            flow.undone = false;
          };
          const sent = await sendStep(
            state,
            flow.report,
            (callWS) => reportSick(callWS, entry),
            reported,
            {
              // Found reported after all, the message is left to be written from the done window.
              found: () => {
                reported();
                win.done = true;
                return true;
              },
            },
          );
          if (!sent) return;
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
        ${own?.view ?? nothing} ${windowWait(state, t, current?.flow.report)}
        <div class="window-actions">
          <button class="text-button" type="button" @click=${close}>
            ${closeText(
              t,
              [...items.values()].flatMap(({ flow }) => [flow.report, flow.message]),
            )}
          </button>
          <button
            class="filled-button"
            type="button"
            ?disabled=${win.busy || !own?.ready}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${
              current && own
                ? go.click(() => {
                    submit(current, own);
                  })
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
  readonly state: CardState;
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
  const { state, undo, run, write } = actions;
  const { t } = ctx;
  const go = whileOnline(state, WINDOW_WAIT);
  const day = capitalize(formatDay(ctx.today, ctx.language), ctx.language);
  const { flow, target } = current;
  const { message } = flow;
  const sentIn = message.done ? message.thread : undefined;
  // Tried and not done, the message failed or is being sent again.
  const failed = message.done ? undefined : message.thread;
  const sickToday = reportedNow(current);
  return html`${head(t("reportSickTitle"), [day], [], ctx, close)}
    ${stepFailure(state, flow.report, ctx)}
    ${
      sickToday
        ? doneLine(
            t("sickDone", { name }),
            canUndo(current) ? undoButton(current, busy, state, ctx, undo) : nothing,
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
            ${stepAfterError(message, t("afterMessageSent"), t)}`
        : nothing
    }
    ${messageFailure(state, message, ctx)}
    ${windowWait(state, t, unsure(flow.report.error) ? flow.report : message)}
    <div class="window-actions">
      ${
        failed
          ? html`<button
              class="filled-button"
              type="button"
              ?disabled=${busy || held(message)}
              aria-disabled=${go.disabled}
              aria-describedby=${go.describedBy}
              @click=${go.click(() => {
                run(() => current.send(failed));
              })}
            >
              ${busy ? t("sending") : t("sendAgain")}
            </button>`
          : html`${sickToday ? comingTimes(target, ctx) : nothing}${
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

// A child reported sick may have its times of the coming days changed, as it stays home.
function comingTimes(target: SickTarget, ctx: ViewContext): unknown {
  const open = target.times?.(target.family.child);
  if (!open) return nothing;
  const key = `sick-times|${String(target.family.child.child_id)}`;
  return html`<button
    class="text-button"
    type="button"
    aria-haspopup="dialog"
    data-detail=${key}
    @click=${() => {
      open(key);
    }}
  >
    ${ctx.t("sickPlanComing")}
  </button>`;
}

/**
 * Says how long a child reported sick has been ill, or that it is not reported sick today; while
 * its day is on its way, that it is, and nothing where it could not be had.
 */
function sickState(family: FamilyChild, ctx: ViewContext): string | undefined {
  const { t } = ctx;
  if (family.today === undefined) return family.error === undefined ? t("loading") : undefined;
  if (family.child.sick_report?.reported !== true) return t("notSick");
  const earlier = since(family.today, ctx);
  return earlier ? t("sickSince", { day: formatDay(earlier, ctx.language) }) : undefined;
}

/** Shows a label saying a child is reported sick today, where it is. */
export function sickLabel(family: { readonly child: Child }, ctx: ViewContext): unknown {
  return family.child.sick_report?.reported === true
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
  const go = whileOnline(state);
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
    ${apiErrors(errors, t)}${acts ? waitNote(state, t) : nothing}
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
              aria-disabled=${go.disabled}
              aria-describedby=${go.describedBy}
              @click=${go.click(() => {
                sick.open(offered);
              })}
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
