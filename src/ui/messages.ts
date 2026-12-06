/**
 * The messages' template: the threads a line each, the unread marked, and a thread's messages in
 * its window, read as a conversation, with a reply to everyone in it and marking it read each on
 * its own button.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { errorCode, fetchThread, markThreadRead, markThreadUnread, replyAll } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { dayOf, formatTime, instant } from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import { safeLink } from "../core/rich.ts";
import type {
  Child,
  MessageAttachment,
  MessageThread,
  ThreadMessage,
  ThreadPage,
} from "../core/types.ts";
import type { MessagesItem, MessagesView } from "../model/messages.ts";
import { oneLine } from "../model/notes.ts";
import type { Address } from "./address.ts";
import type { CardState } from "./card.ts";
import {
  apiError,
  agoText,
  aula,
  icon,
  label,
  loading,
  minis,
  names,
  turnedOff,
  refreshButton,
  type Refresh,
} from "./primitives.ts";
import { threadMarkChange, threadReplyChange, type ThreadAsked } from "./aula-changes.ts";
import {
  held,
  heldBy,
  ledgered,
  run,
  stepAfterError,
  stepFailure,
  unsure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  type Step,
} from "./outcome.ts";
import { identity, type AulaChange, type Pending } from "./ledger.ts";
import { rich } from "./rich.ts";
import { head, modal } from "./window.ts";

const ROLES: Readonly<Record<string, TextKey>> = {
  employee: "senderEmployee",
  guardian: "senderGuardian",
  child: "senderChild",
};

function sender(message: ThreadMessage, ctx: ViewContext): string {
  if (message.from.own) return ctx.t("senderYou");
  if (message.from.name) return message.from.name;
  return ctx.t(ROLES[message.from.role] ?? "senderSomeone");
}

/** Called with a thread's id and whether it is read, once its window marked it or replied in it. */
export type Changed = (threadId: number, read: boolean) => void;

/** What a thread's window holds while it is open. */
interface ThreadWindow {
  /** The thread, as the list gives it or, opened by its id, as Aula Connect tells it. */
  item: MessagesItem;
  /** Whether the thread is known: it is listed, or Aula Connect has told it. */
  found: boolean;
  /** Whether Aula has no thread by the id it was opened by. */
  gone: boolean;
  /** The children shown, for a thread opened by its id to say whom it is about. */
  shown: readonly Child[];
  /** The thread's newest messages, the newest first; undefined until they have come. */
  messages: ThreadMessage[] | undefined;
  /** Why they could not be read. */
  error: unknown;
  /** Marking the thread read. */
  read: Step;
  /** Marking the thread unread. */
  unmark: Step;
  /** Replying to everyone in it. */
  reply: Step;
  /** The reply being written. */
  text: string;
  /** The change not settled that holds the reply, which the read mark need not say again. */
  replyHeld?: Pending<AulaChange> | undefined;
  /** Whether the thread is unread, as far as the window knows. */
  unread: boolean;
  /** Whether the window knows whether the thread is read: it is listed, or Aula Connect told it. */
  told: boolean;
  /** The oldest of the messages not yet read, by the thread's read mark as it opened. */
  firstUnread: string | undefined;
}

/**
 * The oldest message of a page not yet read: the one after the message the thread was read to,
 * or the oldest on the page where that is further back or none was.
 */
export function firstUnread({ thread, messages, lastRead }: ThreadPage): string | undefined {
  if (!thread || thread.read || lastRead === undefined) return undefined;
  const at = messages.findIndex((message) => message.id === lastRead);
  return messages[(at < 0 ? messages.length : at) - 1]?.id;
}

function load(item: MessagesItem, open: ThreadWindow, state: CardState): void {
  fetchThread(state.callWS, item.entry.entry_id, item.thread.id, item.page).then(
    (page) => {
      const { thread, messages } = page;
      if (!open.found) found(open, thread, messages[0]?.time);
      open.messages = messages;
      open.firstUnread = firstUnread(page);
      open.error = undefined;
      state.requestUpdate();
    },
    (error: unknown) => {
      if (!open.found) {
        const code = errorCode(error);
        open.gone = code === "not_found";
        if (code === "not_supported") {
          open.item = { ...open.item, thread: { ...open.item.thread, sensitive: true } };
          open.found = true;
        }
      }
      open.error = error;
      state.requestUpdate();
    },
  );
}

// A thread opened by its id is what Aula Connect tells of it, and its newest message.
function found(open: ThreadWindow, thread: ThreadPage["thread"], time: string | undefined): void {
  const known = thread ?? { ...open.item.thread, read: true };
  const at = time === undefined ? undefined : instant(time);
  open.item = {
    ...open.item,
    thread: { ...open.item.thread, ...known, ...(time === undefined ? {} : { time }) },
    unread: !known.read,
    children: open.shown.filter(
      (child) => known.children.length === 0 || known.children.includes(child.child_id),
    ),
    ...(at ? { at } : {}),
  };
  open.unread = !known.read;
  open.told = thread !== null;
  open.found = true;
}

function messageRow(message: ThreadMessage, ctx: ViewContext): TemplateResult {
  const at = instant(message.time);
  const time = at
    ? `${agoText(dayOf(at, ctx.zone), ctx)} ${formatTime(at, ctx.language, ctx.zone, ctx.amPm)}`
    : "";
  if (!["Message", "MessageEdited", "AutoReply"].includes(message.kind)) {
    const key = message.kind === "MessageDeleted" ? "messageDeleted" : "messageRecipients";
    return html`<li class="msg-note">${[ctx.t(key), time].filter(Boolean).join(" · ")}</li>`;
  }
  return html`<li class="msg ${message.from.own ? "is-own" : ""}">
    <span class="msg-head"
      ><span class="msg-from">${aula(sender(message, ctx), ctx)}</span
      ><span class="msg-time">${time}</span></span
    >
    ${rich(message.html, ctx, "msg-text")}
    ${
      message.attachments.length === 0
        ? nothing
        : html`<ul class="news-files msg-files">
            ${message.attachments.map((attached) => attachmentRow(attached, ctx))}
          </ul>`
    }
  </li>`;
}

const ATTACHMENT_ICONS: Readonly<Record<string, string>> = {
  media: "mdi:image-outline",
  link: "mdi:link-variant",
  document: "mdi:file-document-outline",
};

// What is attached opens where Aula has it available, at an address of the web, an email address
// or a phone number; a document opens in Aula alone.
function attachmentRow(attached: MessageAttachment, ctx: ViewContext): TemplateResult {
  const name = aula(attached.name, ctx);
  const href = safeLink(attached.url);
  return html`<li>
    ${icon(ATTACHMENT_ICONS[attached.kind] ?? "mdi:file-outline")}
    ${href ? html`<a href=${href} target="_blank" rel="noopener noreferrer">${name}</a>` : name}
    ${
      attached.kind === "document"
        ? html`<span class="msg-files-note">${ctx.t("messageAttachmentInAula")}</span>`
        : nothing
    }
  </li>`;
}

/** A part of a thread's window: what goes above its buttons, and its button. */
interface Part {
  readonly above: unknown;
  readonly action: unknown;
}

const DONE: Part = { above: nothing, action: nothing };

function done(text: string): TemplateResult {
  return html`<p class="done-line done-action">
    ${icon("mdi:check-circle-outline")}<span>${text}</span>
  </p>`;
}

// The thread as a change in it names it.
function threadOf(item: MessagesItem): ThreadAsked {
  return {
    id: item.thread.id,
    subject: item.thread.subject,
    ...(item.page === undefined ? {} : { page: item.page }),
  };
}

function replyPart(
  item: MessagesItem,
  open: ThreadWindow,
  state: CardState,
  ctx: ViewContext,
  changed: Changed,
): Part {
  const { t } = ctx;
  if (!item.entry.allowed.includes("messages")) return DONE;
  const step = open.reply;
  const replied = (): void => {
    open.text = "";
    load(item, open, state);
    changed(item.thread.id, !open.unread);
  };
  const text = open.text.trim();
  const changes = text === "" ? [] : [threadReplyChange(item.entry, threadOf(item), text)];
  open.replyHeld = heldBy(state, step, changes, replied);
  const go = whileOnline(state, WINDOW_WAIT);
  if (step.done) {
    return {
      above: html`${done(t("replyAllSent"))}${stepAfterError(step, t("afterMessageSent"), t)}`,
      action: html`<button
        class="text-button"
        type="button"
        @click=${() => {
          open.reply = { busy: false, error: undefined, done: false };
          state.requestUpdate();
        }}
      >
        ${t("replyAgain")}
      </button>`,
    };
  }
  return {
    above: html`<textarea
        class="text-input msg-input"
        rows="2"
        aria-label=${t("replyAllLabel")}
        placeholder=${t("replyAllPlaceholder")}
        .value=${open.text}
        ?disabled=${step.busy}
        @input=${(event: Event) => {
          open.text = (event.target as HTMLTextAreaElement).value;
          state.requestUpdate();
        }}
      ></textarea>
      ${stepFailure(state, step, ctx)}`,
    action: html`<button
      class="filled-button"
      type="button"
      ?disabled=${held(step) || open.messages === undefined || open.text.trim() === ""}
      aria-disabled=${go.disabled}
      aria-describedby=${go.describedBy}
      @click=${go.click(() => {
        run(
          state,
          step,
          ledgered(state, changes, async () => {
            const answer = await replyAll(
              state.callWS,
              item.entry.entry_id,
              item.thread.id,
              text,
              item.page,
            );
            if (answer.read) open.unread = false;
            return answer;
          }),
          replied,
        );
      })}
    >
      ${icon("mdi:reply-all")}<span>${step.busy ? t("sending") : t("replyAllSend")}</span>
    </button>`,
  };
}

// An unread thread is marked read, and a read one unread, as Aula's one button toggles them.
function readPart(
  item: MessagesItem,
  open: ThreadWindow,
  state: CardState,
  ctx: ViewContext,
  changed: Changed,
): Part {
  const { t } = ctx;
  // The answer takes the button's place, so that nothing below it moves.
  if (open.read.done)
    return {
      above: stepAfterError(open.read, t("afterThreadRead"), t),
      action: done(t("markedSeen")),
    };
  if (open.unmark.done)
    return {
      above: stepAfterError(open.unmark, t("afterThreadUnread"), t),
      action: done(t("markedUnread")),
    };
  const unread = open.unread;
  if (!item.entry.allowed.includes("read_messages")) return DONE;
  const step = unread ? open.read : open.unmark;
  const marked = (): void => {
    open.unread = !unread;
    changed(item.thread.id, !open.unread);
  };
  const changes = [
    threadMarkChange(unread ? "thread/read" : "thread/unread", item.entry, threadOf(item)),
  ];
  heldBy(state, step, changes, marked);
  // A read thread offers to be marked unread only once marked read here; a read mark not settled
  // is said all the same.
  const offered = unread || open.told;
  if (!offered && !held(step)) return DONE;
  const go = whileOnline(state, WINDOW_WAIT);
  const { blocked } = step;
  const told =
    blocked !== undefined &&
    open.replyHeld !== undefined &&
    identity(blocked) === identity(open.replyHeld);
  return {
    above: told ? nothing : stepFailure(state, step, ctx),
    action: !offered
      ? nothing
      : html`<button
          class="filled-button tonal"
          type="button"
          ?disabled=${held(step) || open.messages === undefined}
          aria-disabled=${go.disabled}
          aria-describedby=${go.describedBy}
          @click=${go.click(() => {
            run(
              state,
              step,
              ledgered(state, changes, () => {
                const { entry, thread, page } = item;
                return unread
                  ? markThreadRead(state.callWS, entry.entry_id, thread.id, page)
                  : markThreadUnread(state.callWS, entry.entry_id, thread.id, page);
              }),
              marked,
            );
          })}
        >
          ${icon(unread ? "mdi:check" : "mdi:email-mark-as-unread")}<span
            >${step.busy ? t("sending") : t(unread ? "markSeen" : "markUnread")}</span
          >
        </button>`,
  };
}

// Replying and marking read stay at the foot of the window, under the conversation, as in a
// messaging app; the reply's button last, as the main one.
function actions(
  item: MessagesItem,
  open: ThreadWindow,
  state: CardState,
  ctx: ViewContext,
  changed: Changed,
): unknown {
  const reply = replyPart(item, open, state, ctx, changed);
  const read = readPart(item, open, state, ctx, changed);
  // Where the user may neither reply nor mark it read, nothing stands under the messages; a part
  // says something above only beside its action.
  if (read.action === nothing && reply.action === nothing) return nothing;
  return html`<div class="msg-composer">
    ${reply.above} ${read.above}
    ${windowWait(
      state,
      ctx.t,
      [open.reply, open.read, open.unmark].find((step) => unsure(step.error)),
    )}
    <div class="window-actions">${read.action} ${reply.action}</div>
  </div>`;
}

/**
 * Opens a thread's window: its newest messages, the oldest of them first, as a conversation, a
 * reply to everyone in it where the login allows replying, and the button that marks it read. A thread marked sensitive is not read: its window says to read it
 * in Aula. `key` is the opening row's `data-detail`; `changed` is called once it is marked read
 * or unread, or replied in.
 */
export function openThread(
  item: MessagesItem,
  view: MessagesView,
  state: CardState,
  key: string,
  changed: Changed,
): void {
  openWindow(windowOf(item, true, []), view, state, key, changed);
}

/**
 * Opens the window of a thread by its id alone, read through a login, as for one no longer among
 * the newest: as a listed one's, once Aula Connect has told it, about those of `shown` it names;
 * it says so where Aula has none.
 */
export function openThreadById(
  entry: Child,
  threadId: number,
  view: MessagesView,
  shown: readonly Child[],
  state: CardState,
  key: string,
  changed: Changed,
): void {
  const thread: MessageThread = {
    id: threadId,
    subject: "",
    time: "",
    text: null,
    read: true,
    sensitive: false,
    children: [],
    from: null,
  };
  const item: MessagesItem = {
    thread,
    text: "",
    day: "",
    at: new Date(0),
    unread: false,
    entry,
    children: shown,
  };
  openWindow(windowOf(item, false, shown), view, state, key, changed);
}

function windowOf(item: MessagesItem, known: boolean, shown: readonly Child[]): ThreadWindow {
  return {
    item,
    found: known,
    gone: false,
    shown,
    messages: undefined,
    error: undefined,
    read: { busy: false, error: undefined, done: false },
    unmark: { busy: false, error: undefined, done: false },
    reply: { busy: false, error: undefined, done: false },
    text: "",
    unread: item.unread,
    told: known,
    firstUnread: undefined,
  };
}

function openWindow(
  open: ThreadWindow,
  view: MessagesView,
  state: CardState,
  key: string,
  changed: Changed,
): void {
  if (!open.item.thread.sensitive) load(open.item, open, state);
  // Opened from a reply that may have gone, the window is filled with it.
  const asked = state.changes.take(
    (entry) => entry.action === "thread/reply" && entry.message.thread_id === open.item.thread.id,
  )?.message.text;
  if (typeof asked === "string") open.text = asked;
  const address: Address = { kind: "traad", ids: [String(open.item.thread.id)] };
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      const { item } = open;
      if (open.gone) {
        return modal(
          html`${head(t("addressTitle"), [], [], ctx, close)}
            <p class="window-note">${t("addressGone")}</p>`,
          close,
        );
      }
      if (!open.found) {
        return modal(
          html`${head(t("navMessages"), [], [], ctx, close)}${
            open.error === undefined ? loading(t) : apiError(open.error, t)
          }`,
          close,
        );
      }
      const meta = [
        ...(view.several ? [names(item.children, ctx)] : []),
        ...(item.thread.from ? [aula(item.thread.from, ctx)] : []),
      ];
      const marks = item.thread.sensitive ? [label(t("messageSensitive"), "warning")] : [];
      let body: unknown;
      if (item.thread.sensitive) {
        body = html`<p class="window-note">
          ${icon("mdi:lock-outline")}<span>${t("messageSensitiveNote")}</span>
        </p>`;
      } else if (open.error !== undefined) {
        body = apiError(open.error, t);
      } else if (open.messages === undefined) {
        body = loading(t);
      } else {
        // The window opens where the unread messages start, as Aula marks them, or else at the
        // newest message, as a conversation does, and again at a reply.
        const unreadFrom = open.unread ? open.firstUnread : undefined;
        body = html`<ol class="msg-list">
          ${[...open.messages].reverse().map(
            (message) =>
              html`${
                message.id === unreadFrom
                  ? html`<li
                      class="msg-unread-from"
                      role="separator"
                      data-opens-at=${`unread-${message.id}`}
                    >
                      <span>${t("messageUnread")}</span>
                    </li>`
                  : nothing
              }${messageRow(message, ctx)}`,
          )}
          <li
            class="msg-end"
            aria-hidden="true"
            data-opens-at=${unreadFrom === undefined ? (open.messages[0]?.id ?? "") : nothing}
          ></li>
        </ol>`;
      }
      return modal(
        html`${head(aula(item.thread.subject, ctx), meta, marks, ctx, close)} ${body}
        ${item.thread.sensitive ? nothing : actions(item, open, state, ctx, changed)}`,
        close,
      );
    },
    address,
  );
}

/**
 * Renders the messages: the threads, the one with the newest message first, the unread marked,
 * each opened on a tap, and `foot` under them; where no login allows reading messages, that it is
 * turned off.
 */
export function renderMessages(
  view: MessagesView | undefined,
  ctx: ViewContext,
  state: CardState,
  changed: Changed,
  refresh: Refresh,
  foot: unknown,
): TemplateResult {
  const { t } = ctx;
  if (!view) {
    return html`<section class="news" aria-label=${t("navMessages")}>
      ${turnedOff("readMessagesOff", t)}
    </section>`;
  }
  return html`<section class="news" aria-label=${t("navMessages")}>
    ${refreshButton(refresh, t)}
    ${view.errors.length > 0 && view.items.length === 0 ? apiError(view.errors[0], t) : nothing}
    ${view.loading ? loading(t) : nothing}
    ${
      !view.loading && view.items.length === 0 && view.errors.length === 0
        ? html`<p class="empty">${t("messagesNone")}</p>`
        : nothing
    }
    <ul class="news-list">
      ${view.items.map((item) => {
        const key = `thread|${String(item.thread.id)}`;
        return html`<li>
          <button
            class="news-item ${item.unread ? "is-unread" : ""}"
            type="button"
            aria-haspopup="dialog"
            data-detail=${key}
            @click=${() => {
              openThread(item, view, state, key, changed);
            }}
          >
            <span class="news-when">${agoText(item.day, ctx)}</span>
            <span class="news-main">
              <span class="news-title"
                >${aula(item.thread.subject, ctx)}${
                  item.unread ? html` ${label(t("messageUnread"), "news-unread")}` : nothing
                }${
                  item.thread.sensitive
                    ? html` ${label(t("messageSensitive"), "warning")}`
                    : nothing
                }</span
              >
              ${
                item.text
                  ? html`<span class="news-excerpt">${aula(oneLine(item.text), ctx)}</span>`
                  : nothing
              }
              ${
                view.several || item.thread.from
                  ? html`<span class="news-by"
                      >${
                        view.several
                          ? minis(
                              item.children.map((child) => state.face(child)),
                              ctx,
                              "news-faces",
                            )
                          : nothing
                      }<span
                        >${aula(
                          [
                            ...(view.several ? [names(item.children, ctx)] : []),
                            ...(item.thread.from ? [item.thread.from] : []),
                          ].join(" · "),
                          ctx,
                        )}</span
                      ></span
                    >`
                  : nothing
              }
            </span>
            ${icon("mdi:chevron-right", "chevron-end")}
          </button>
        </li>`;
      })}
    </ul>
    ${view.items.length === 0 ? nothing : foot}
  </section>`;
}
