/**
 * The messages' template: the threads a line each, the unread marked, and a thread's messages in
 * its window, read as a conversation, with a reply to everyone in it; the user closing it marks it
 * read.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import {
  errorCode,
  fetchThread,
  gone,
  markThreadRead,
  markThreadUnread,
  replyAll,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { dayOf, formatTime, instant } from "../core/dates.ts";
import type { TextKey, Translate } from "../core/i18n.ts";
import type {
  Child,
  ListedChange,
  MessageThread,
  ThreadMessage,
  ThreadPage,
} from "../core/types.ts";
import type { MessagesItem, MessagesView } from "../model/messages.ts";
import { oneLine } from "../model/notes.ts";
import type { Address } from "./address.ts";
import { Attachments } from "./attachments.ts";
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
import {
  held,
  follow,
  listedNotes,
  run,
  stepAfterError,
  stepFailure,
  unsure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  type Step,
} from "./outcome.ts";
import { itemButton, kindClass, kindTile, writer } from "./kinds.ts";
import { isRead, markRead, threadKey, unreadAgain } from "./read-marks.ts";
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
  /** Marking the thread unread. */
  unmark: Step;
  /** Replying to everyone in it. */
  reply: Step;
  /** The reply being written. */
  text: string;
  /** Whether the thread is unread, as far as the window knows. */
  unread: boolean;
  /** Whether the user marked it unread here, so that leaving it does not mark it read. */
  kept: boolean;
  /** The oldest of the messages not yet read, as Aula Connect told it as the thread opened. */
  firstUnread: string | undefined;
  /** What is attached in it to open once the messages have come, as the page's address names it. */
  file: string | undefined;
}

/** The oldest message of a page, the newest first, that Aula Connect says is not read. */
export function firstUnread({ messages }: ThreadPage): string | undefined {
  return messages.findLast((message) => message.unread)?.id;
}

const windowAddress = (id: number): Address => ({ kind: "thread", ids: [String(id)] });

function load(
  item: MessagesItem,
  open: ThreadWindow,
  state: CardState,
  attached?: Attachments,
): void {
  fetchThread(state.callWS, item.entry.entry_id, item.thread.id, item.page).then(
    (page) => {
      const { thread, messages } = page;
      if (!open.found) found(open, thread, messages[0]?.time);
      open.messages = messages;
      open.firstUnread = firstUnread(page);
      open.error = undefined;
      if (open.file !== undefined && attached?.openNamed(open.file) === false) {
        state.readdress(windowAddress(item.thread.id));
      }
      open.file = undefined;
      state.requestUpdate();
    },
    (error: unknown) => {
      const code = errorCode(error);
      // A listed thread may have been marked sensitive in Aula since the list was read.
      if (code === "not_supported") {
        open.item = { ...open.item, thread: { ...open.item.thread, sensitive: true } };
        open.found = true;
      } else if (!open.found) {
        open.gone = gone(error);
      }
      // Reading again after a change only refreshes: the messages shown stay where it fails.
      if (open.messages === undefined) open.error = error;
      state.requestUpdate();
    },
  );
}

// A thread opened by its id is what Aula Connect tells of it, and its newest message.
function found(open: ThreadWindow, thread: ThreadPage["thread"], time: string | undefined): void {
  const at = time === undefined ? undefined : instant(time);
  open.item = {
    ...open.item,
    thread: { ...open.item.thread, ...thread, ...(time === undefined ? {} : { time }) },
    unread: !thread.read,
    children: open.shown.filter((child) => thread.children.includes(child.child_id)),
    ...(at ? { at } : {}),
  };
  open.unread = !thread.read;
  open.found = true;
}

// The notes of what happened in a thread; any other message, one of a kind not known included, is
// shown as written, with its text and sender.
const NOTES: Partial<Record<ThreadMessage["kind"], "messageDeleted" | "messageRecipients">> = {
  message_deleted: "messageDeleted",
  recipients_added: "messageRecipients",
  recipients_removed: "messageRecipients",
};

function messageRow(
  message: ThreadMessage,
  attached: Attachments,
  ctx: ViewContext,
): TemplateResult {
  const at = instant(message.time);
  const time = at
    ? `${agoText(dayOf(at, ctx.zone), ctx)} ${formatTime(at, ctx.language, ctx.zone, ctx.amPm)}`
    : "";
  const note = NOTES[message.kind];
  if (note) {
    return html`<li class="msg-note">${[ctx.t(note), time].filter(Boolean).join(" · ")}</li>`;
  }
  return html`<li class="msg-line ${message.from.own ? "is-own" : ""}">
    ${message.from.own ? nothing : writer(message.from.name, message.from.picture)}
    <div class="msg ${message.from.own ? "is-own" : ""}">
      <span class="msg-head"
        ><span class="msg-from">${aula(sender(message, ctx), ctx)}</span
        ><span class="msg-time">${time}</span></span
      >
      ${rich(message.html, ctx, "msg-text")}
      ${
        message.attachments.length === 0
          ? nothing
          : html`<div class="msg-files">${attached.list(message.attachments, ctx)}</div>`
      }
    </div>
  </li>`;
}

/** A part of a thread's window: what goes above its buttons, and its button. */
interface Part {
  readonly above: unknown;
  readonly action: unknown;
}

const NONE: Part = { above: nothing, action: nothing };

function done(text: string): TemplateResult {
  return html`<p class="done-line done-action">
    ${icon("mdi:check-circle-outline")}<span>${text}</span>
  </p>`;
}

const REPLIES = ["thread/reply"];
const READ_MARKS = ["thread/mark_read", "thread/mark_unread"];

// The listed changes of `commands` in the thread through the login it is read through, each said
// once: a reply by the reply, a read mark by the read mark.
function listedIn(
  state: CardState,
  item: MessagesItem,
  commands: readonly string[],
): readonly ListedChange[] {
  return state.waiting
    .concerning({
      commands,
      entryId: item.entry.entry_id,
      about: (about) => about.thread_id === item.thread.id,
    })
    .filter((change) => commands.includes(change.command));
}

function replyPart(
  item: MessagesItem,
  open: ThreadWindow,
  state: CardState,
  ctx: ViewContext,
  changed: Changed,
): Part {
  const { t } = ctx;
  if (!item.entry.allowed.includes("messages")) return NONE;
  const step = open.reply;
  const replied = (): void => {
    open.text = "";
    load(item, open, state);
    changed(item.thread.id, !open.unread);
  };
  const text = open.text.trim();
  follow(state, step);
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
    above: html`${stepFailure(state, step, ctx)}
    ${listedNotes(state, listedIn(state, item, REPLIES), ctx, step, open.unmark)}`,
    action: html`<textarea
        class="text-input msg-input"
        rows="1"
        aria-label=${t("replyAllLabel")}
        placeholder=${t("replyAllPlaceholder")}
        .value=${open.text}
        ?disabled=${step.busy}
        @input=${(event: Event) => {
          open.text = (event.target as HTMLTextAreaElement).value;
          state.requestUpdate();
        }}
      ></textarea>
      <button
        class="msg-send"
        type="button"
        title=${t("replyAllSend")}
        ?disabled=${held(step) || open.messages === undefined || open.text.trim() === ""}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${go.click(() => {
          run(
            state,
            step,
            async (callWS) => {
              const answer = await replyAll(
                callWS,
                item.entry.entry_id,
                item.thread.id,
                text,
                item.page,
              );
              if (answer.read) open.unread = false;
              return answer;
            },
            replied,
          );
        })}
      >
        ${icon(step.busy ? "mdi:loading" : "mdi:send", step.busy ? "is-turning" : "")}<span
          class="sr"
          >${step.busy ? t("sending") : t("replyAllSend")}</span
        >
      </button>`,
  };
}

// A read thread is marked unread again, as Aula's own button does: a tool in the window's head, as
// it is seldom needed, and what came of it under the messages.
function unmarkPart(
  item: MessagesItem,
  open: ThreadWindow,
  state: CardState,
  ctx: ViewContext,
  changed: Changed,
): Part {
  const { t } = ctx;
  const step = open.unmark;
  if (step.done)
    return {
      above: html`${done(t("markedUnread"))}${stepAfterError(step, t("afterThreadUnread"), t)}`,
      action: nothing,
    };
  if (!item.entry.allowed.includes("read_messages") || item.thread.sensitive) return NONE;
  follow(state, step);
  const go = whileOnline(state, WINDOW_WAIT);
  const above = html`${stepFailure(state, step, ctx)}${listedNotes(
    state,
    listedIn(state, item, READ_MARKS),
    ctx,
    step,
  )}`;
  // One unread is marked read as it is left, and has nothing to be marked unread from.
  if (open.unread) return { above, action: nothing };
  return {
    above,
    action: html`<button
      class="head-tool"
      type="button"
      title=${t("markUnread")}
      ?disabled=${held(step) || held(open.reply) || open.messages === undefined}
      aria-disabled=${go.disabled}
      aria-describedby=${go.describedBy}
      @click=${go.click(() => {
        unreadAgain(threadKey(item.thread.id));
        run(
          state,
          step,
          (callWS) => markThreadUnread(callWS, item.entry.entry_id, item.thread.id, item.page),
          () => {
            open.unread = true;
            open.kept = true;
            changed(item.thread.id, false);
          },
        );
      })}
    >
      ${icon("mdi:email-mark-as-unread")}<span class="sr"
        >${step.busy ? t("sending") : t("markUnread")}</span
      >
    </button>`,
  };
}

// The reply stays at the foot of the window, under the conversation, as in a messaging app: what
// is written, and the button that sends it.
function composer(
  open: ThreadWindow,
  reply: Part,
  unmark: Part,
  state: CardState,
  ctx: ViewContext,
): unknown {
  return html`<div class="msg-composer">
    ${reply.above} ${unmark.above}
    ${windowWait(
      state,
      ctx.t,
      [open.reply, open.unmark].find((step) => unsure(step.error)),
    )}
    ${reply.action === nothing ? nothing : html`<div class="msg-write">${reply.action}</div>`}
  </div>`;
}

// A thread the user read and left is marked read in Aula; not one whose messages never came, one
// marked unread again here, or one a reply on its way marks read.
function left(open: ThreadWindow, state: CardState, words: Translate, changed: Changed): void {
  const { entry, thread, page } = open.item;
  if (
    !open.unread ||
    open.kept ||
    open.messages === undefined ||
    thread.sensitive ||
    open.reply.busy ||
    !entry.allowed.includes("read_messages") ||
    isRead(threadKey(thread.id))
  )
    return;
  markRead(state.callWS, {
    key: threadKey(thread.id),
    words: {
      said: words("threadRead"),
      undo: words("undoRead"),
      failed: words("threadReadFailed"),
    },
    sends: [(callWS) => markThreadRead(callWS, entry.entry_id, thread.id, page)],
    done: () => {
      changed(thread.id, true);
    },
  });
}

/**
 * Opens a thread's window: its newest messages, the oldest of them first, as a conversation, a
 * reply to everyone in it where the login allows replying. It is marked read once the user closes it
 * or goes on from it, and not where the window closes by itself or the page goes. A thread marked
 * sensitive is not read: its window says to read it in Aula. `key` is the opening row's
 * `data-detail`; `changed` is called once it is marked read or unread, or replied in.
 */
export function openThread(
  item: MessagesItem,
  view: MessagesView,
  state: CardState,
  key: string,
  changed: Changed,
  file?: string,
): void {
  openWindow(windowOf(item, true, [], file), view, state, key, changed);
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
  file?: string,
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
  openWindow(windowOf(item, false, shown, file), view, state, key, changed);
}

function windowOf(
  item: MessagesItem,
  known: boolean,
  shown: readonly Child[],
  file: string | undefined,
): ThreadWindow {
  return {
    item,
    found: known,
    gone: false,
    shown,
    messages: undefined,
    error: undefined,
    unmark: { busy: false, error: undefined, done: false },
    reply: { busy: false, error: undefined, done: false },
    text: "",
    unread: item.unread,
    kept: false,
    firstUnread: undefined,
    file,
  };
}

function openWindow(
  open: ThreadWindow,
  view: MessagesView,
  state: CardState,
  key: string,
  changed: Changed,
): void {
  const address = windowAddress(open.item.thread.id);
  const attached = new Attachments(state, address, "threadfile", () =>
    (open.messages ?? []).map((message) => message.attachments),
  );
  if (!open.item.thread.sensitive) load(open.item, open, state, attached);
  const shell = `${kindClass("messages")} is-item`;
  let words: Translate | undefined;
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      words = t;
      const { item } = open;
      if (open.gone) {
        return modal(
          html`${head(t("addressTitle"), [], [], ctx, close, kindTile("messages"))}
            <p class="window-note">${t("addressGone")}</p>`,
          close,
          "",
          shell,
        );
      }
      if (!open.found) {
        return modal(
          html`${head(t("navMessages"), [], [], ctx, close, kindTile("messages"))}${
            open.error === undefined ? loading(t) : apiError(open.error, t)
          }`,
          close,
          "",
          shell,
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
              }${messageRow(message, attached, ctx)}`,
          )}
          <li
            class="msg-end"
            aria-hidden="true"
            data-opens-at=${unreadFrom === undefined ? (open.messages[0]?.id ?? "") : nothing}
          ></li>
        </ol>`;
      }
      const reply = item.thread.sensitive ? NONE : replyPart(item, open, state, ctx, changed);
      const unmark = unmarkPart(item, open, state, ctx, changed);
      // Where the user may neither reply nor mark it unread, nothing stands under the messages.
      const foot =
        reply === NONE && unmark === NONE ? nothing : composer(open, reply, unmark, state, ctx);
      return html`${modal(
        html`${head(aula(item.thread.subject, ctx), meta, marks, ctx, close, kindTile("messages"), unmark.action)}
        ${body} ${foot}`,
        close,
        "",
        shell,
      )}${attached.over(ctx)}`;
    },
    open.file === undefined ? address : attached.address(open.file),
    (named) => attached.follows(named),
    (byUser) => {
      attached.leave();
      if (byUser && words) left(open, state, words, changed);
    },
  );
}

/** Shows a thread's row: who started it, its subject and its newest message's first lines, and whom it is about. */
export function threadRow(
  item: MessagesItem,
  several: boolean,
  ctx: ViewContext,
  state: CardState,
  key: string,
  open: () => void,
): TemplateResult {
  const { thread, children } = item;
  return itemButton(
    {
      kind: "messages",
      lead: writer(thread.from),
      title: html`<span>${aula(thread.subject, ctx)}</span>${
          thread.sensitive ? html` ${label(ctx.t("messageSensitive"), "warning")}` : nothing
        }`,
      when: agoText(item.day, ctx),
      excerpt: item.text ? aula(oneLine(item.text), ctx) : undefined,
      by:
        several || thread.from
          ? html`<span class="news-by"
              >${
                several
                  ? minis(
                      children.map((child) => state.face(child)),
                      ctx,
                      "news-faces",
                    )
                  : nothing
              }<span
                >${aula(
                  [
                    ...(several ? [names(children, ctx)] : []),
                    ...(thread.from ? [thread.from] : []),
                  ].join(" · "),
                  ctx,
                )}</span
              ></span
            >`
          : nothing,
      unread: item.unread ? ctx.t("messageUnread") : undefined,
    },
    key,
    open,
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
          ${threadRow(item, view.several, ctx, state, key, () => {
            openThread(item, view, state, key, changed);
          })}
        </li>`;
      })}
    </ul>
    ${view.items.length === 0 ? nothing : foot}
  </section>`;
}
