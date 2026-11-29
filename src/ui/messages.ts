/**
 * The messages' template: the threads a line each, the unread marked, and a thread's messages in
 * its window, read as a conversation, with a reply to everyone in it and marking it read each on
 * its own button.
 *
 * @packageDocumentation
 */

import { ref } from "lit/directives/ref.js";
import { html, nothing, type TemplateResult } from "lit/html.js";

import { actionErrorText, fetchThread, markThreadRead, replyAll } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { dayOf, formatTime, instant } from "../core/dates.ts";
import { htmlToParagraphs } from "../core/text.ts";
import type { TextKey } from "../core/i18n.ts";
import { viewing } from "../core/selection.ts";
import type { Child, ThreadMessage } from "../core/types.ts";
import type { MessagesItem, MessagesView } from "../model/messages.ts";
import { readStatus } from "../model/family.ts";
import type { CardState } from "./card.ts";
import {
  alert,
  apiError,
  agoText,
  aula,
  readLine,
  guardianName,
  icon,
  label,
  loading,
  minis,
  names,
  turnedOff,
  whose,
} from "./primitives.ts";
import { run, type Step } from "./vacation.ts";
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

/** What a thread's window holds while it is open. */
interface ThreadWindow {
  /** The thread's newest messages, the newest first; undefined until they have come. */
  messages: ThreadMessage[] | undefined;
  /** Why they could not be read. */
  error: unknown;
  /** Marking the thread read. */
  read: Step;
  /** Replying to everyone in it. */
  reply: Step;
  /** The reply being written. */
  text: string;
  /** Whether the newest message has been brought into view since the messages last came. */
  scrolled: boolean;
  /** The guardians who have not read the thread, as far as the window knows. */
  unreadFor: readonly Child[];
  /** The guardian chosen to reply as, by their entry's id; undefined for the one offered first. */
  sender: string | undefined;
}

function load(item: MessagesItem, reader: Child, open: ThreadWindow, state: CardState): void {
  fetchThread(state.callWS, reader.entry_id, item.thread.id).then(
    (messages) => {
      open.messages = messages;
      open.error = undefined;
      open.scrolled = false;
      state.requestUpdate();
    },
    (error: unknown) => {
      open.error = error;
      state.requestUpdate();
    },
  );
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
    <span class="msg-text">${aula(htmlToParagraphs(message.html), ctx)}</span>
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

function replyPart(
  item: MessagesItem,
  open: ThreadWindow,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): Part {
  const { t } = ctx;
  const able = item.logins.filter((entry) => entry.allowed.includes("messages"));
  const viewer = viewing();
  const sender =
    able.find((entry) => entry.entry_id === open.sender) ??
    able.find((entry) => entry.entry_id === viewer) ??
    able[0];
  if (!sender) return DONE;
  const step = open.reply;
  if (step.done) {
    return {
      above: done(t("replyAllSent")),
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
  const id = `reply-as-${String(item.thread.id)}`;
  return {
    above: html`${
        able.length > 1
          ? html`<div class="field">
              <span class="field-label" id=${id}>${t("sendAs")}</span>
              <div class="choices" role="group" aria-labelledby=${id}>
                ${able.map(
                  (entry) =>
                    html`<button
                      class="choice"
                      type="button"
                      aria-pressed=${entry === sender ? "true" : "false"}
                      ?disabled=${step.busy}
                      @click=${() => {
                        open.sender = entry.entry_id;
                        state.requestUpdate();
                      }}
                    >
                      ${guardianName(entry)}
                    </button>`,
                )}
              </div>
            </div>`
          : nothing
      }<textarea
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
      ${step.error === undefined ? nothing : alert("error", actionErrorText(step.error, t))}`,
    action: html`<button
      class="filled-button"
      type="button"
      ?disabled=${step.busy || open.messages === undefined || open.text.trim() === ""}
      @click=${() => {
        const text = open.text.trim();
        run(
          state,
          step,
          async () => {
            const read = await replyAll(state.callWS, sender.entry_id, item.thread.id, text);
            if (read) open.unreadFor = open.unreadFor.filter((entry) => entry !== sender);
          },
          () => {
            open.text = "";
            load(item, sender, open, state);
            changed();
          },
        );
      }}
    >
      ${icon("mdi:reply-all")}<span>${step.busy ? t("sending") : t("replyAllSend")}</span>
    </button>`,
  };
}

function readPart(
  item: MessagesItem,
  open: ThreadWindow,
  state: CardState,
  ctx: ViewContext,
  changed: () => void,
): Part {
  const step = open.read;
  // Each guardian who has not read it, where their login may mark it, as on the wall it is read
  // for everyone together.
  const logins = open.unreadFor.filter(
    (entry) => entry.allowed.includes("read_messages") && !entry.locked?.includes("read_messages"),
  );
  if (logins.length === 0 && !step.done) return DONE;
  const { t } = ctx;
  // The answer takes the button's place, so that nothing below it moves.
  if (step.done) return { above: nothing, action: done(t("markedSeen")) };
  return {
    above: step.error === undefined ? nothing : alert("error", actionErrorText(step.error, t)),
    action: html`<button
      class="filled-button tonal"
      type="button"
      ?disabled=${step.busy || open.messages === undefined}
      @click=${() => {
        run(
          state,
          step,
          async () => {
            for (const entry of logins) {
              await markThreadRead(state.callWS, entry.entry_id, item.thread.id);
            }
            open.unreadFor = [];
          },
          changed,
        );
      }}
    >
      ${icon("mdi:check")}<span>${step.busy ? t("sending") : t("markSeen")}</span>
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
  changed: () => void,
): unknown {
  const reply = replyPart(item, open, state, ctx, changed);
  const read = readPart(item, open, state, ctx, changed);
  // Where the user may neither reply nor mark it read, nothing stands under the messages; a part
  // says something above only beside its action.
  if (read.action === nothing && reply.action === nothing) return nothing;
  return html`<div class="msg-composer">
    ${reply.above} ${read.above}
    <div class="window-actions">${read.action} ${reply.action}</div>
  </div>`;
}

/**
 * Opens a thread's window: its newest messages, the oldest of them first, as a conversation, a
 * reply to everyone in it where the login allows replying, and the button that marks it read. A thread marked sensitive is not read: its window says to read it
 * in Aula. `key` is the opening row's `data-detail`; `changed` is called once it is marked read or replied in.
 */
export function openThread(
  item: MessagesItem,
  view: MessagesView,
  state: CardState,
  key: string,
  changed: () => void,
): void {
  const open: ThreadWindow = {
    messages: undefined,
    error: undefined,
    read: { busy: false, error: undefined, done: false },
    reply: { busy: false, error: undefined, done: false },
    text: "",
    scrolled: false,
    unreadFor: item.from,
    sender: undefined,
  };
  // A login the thread may be read through; none where its text is kept from the user signed in.
  const reader = item.logins.find((entry) => !entry.locked?.includes("read_messages"));
  if (!item.thread.sensitive && reader) load(item, reader, open, state);
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const meta = [
      ...(view.several ? [names(item.children, ctx)] : []),
      ...(item.thread.from ? [aula(item.thread.from, ctx)] : []),
      ...[readLine(readStatus(item.logins, open.unreadFor), state, ctx)].filter(Boolean),
    ];
    const marks = item.thread.sensitive ? [label(t("messageSensitive"), "warning")] : [];
    let body: unknown;
    if (item.thread.sensitive) {
      body = html`<p class="window-note">
        ${icon("mdi:lock-outline")}<span>${t("messageSensitiveNote")}</span>
      </p>`;
    } else if (!reader) {
      body = html`<p class="window-note">
        ${icon("mdi:cellphone-lock")}<span>${t("lockedOpenOwn")}</span>
      </p>`;
    } else if (open.error !== undefined) {
      body = apiError(open.error, t);
    } else if (open.messages === undefined) {
      body = loading(t);
    } else {
      // The window opens at the newest message, as a conversation does.
      const newest = (element?: Element): void => {
        if (!element || open.scrolled) return;
        open.scrolled = true;
        element.scrollIntoView({ block: "end" });
      };
      body = html`<ol class="msg-list">
        ${[...open.messages].reverse().map((message) => messageRow(message, ctx))}
        <li class="msg-end" aria-hidden="true" ${ref(newest)}></li>
      </ol>`;
    }
    return modal(
      html`${head(aula(item.thread.subject, ctx), meta, marks, ctx, close)} ${body}
      ${item.thread.sensitive ? nothing : actions(item, open, state, ctx, changed)}`,
      close,
    );
  });
}

/**
 * Renders the messages: the threads, the one with the newest message first, the unread marked,
 * each opened on a tap; where no login allows reading messages, that it is turned off.
 */
export function renderMessages(
  view: MessagesView | undefined,
  ctx: ViewContext,
  state: CardState,
  changed: () => void,
): TemplateResult {
  const { t } = ctx;
  if (!view) {
    return html`<section class="news" aria-label=${t("navMessages")}>
      ${turnedOff("read_messages", t)}
    </section>`;
  }
  return html`<section class="news" aria-label=${t("navMessages")}>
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
            class="news-item ${item.unread ? "is-new" : ""}"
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
                  item.unread ? html` ${label(t("messageUnread"), "news-new")}` : nothing
                }${view.guardians && item.unread ? html` ${whose(item.from, state, ctx)}` : nothing}${
                  item.thread.sensitive
                    ? html` ${label(t("messageSensitive"), "warning")}`
                    : nothing
                }</span
              >
              ${
                item.text
                  ? html`<span class="news-excerpt"
                      >${aula(item.text.replace(/\s*\n+\s*/g, " "), ctx)}</span
                    >`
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
  </section>`;
}
