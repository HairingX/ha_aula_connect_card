/**
 * What the user read and left: marked read in Aula a moment after its window was closed, so that
 * one opened by mistake can be kept unread. It is shown as read at once, and nothing is sent where
 * the page goes before the moment has passed.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { newTap, withRequest } from "../core/api.ts";
import type { CallWS, MessageThread, Post, Unread, UnreadItem } from "../core/types.ts";
import { unsure } from "./outcome.ts";
import { pageHeld } from "./page-hold.ts";

/** How long marking read waits for the user to take it back, in milliseconds. */
export const UNDO_MS = 6000;

/** How long what was marked is shown as read while what is unread is read anew, in milliseconds. */
export const SETTLE_MS = 60_000;

/** The words a mark is said with. */
export interface MarkWords {
  /** That it is marked read. */
  readonly said: string;
  /** The button that takes it back. */
  readonly undo: string;
  /** That it could not be marked. */
  readonly failed: string;
}

/** What is marked read. */
export interface ReadMark {
  /** Names what was read: `postKey` or `threadKey`. */
  readonly key: string;
  /** The words it is said with. */
  readonly words: MarkWords;
  /** Sends the marks, each through the `callWS` it is given in turn. */
  readonly sends: readonly ((callWS: CallWS) => Promise<unknown>)[];
  /** Called once Aula was told. */
  readonly done: () => void;
}

interface Pending {
  readonly mark: ReadMark;
  readonly callWS: CallWS;
  readonly timer: ReturnType<typeof setTimeout>;
  /** When it is sent, in milliseconds since the epoch. */
  readonly until: number;
  /** Whether Home Assistant's message says it, rather than a window open. */
  toasted: boolean;
}

const read = new Set<string>();
const settling = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();
let pending: Pending | undefined;

/** Names a post among what is read. */
export function postKey(id: number): string {
  return `post|${String(id)}`;
}

/** Names a thread among what is read. */
export function threadKey(id: number): string {
  return `thread|${String(id)}`;
}

/** Tells whether what `key` names was read here and is marked, or about to be. */
export function isRead(key: string): boolean {
  return read.has(key);
}

/** Calls `changed` each time what is read here changes; the returned function stops it. */
export function onReadMarks(changed: () => void): () => void {
  listeners.add(changed);
  return () => {
    listeners.delete(changed);
  };
}

function tell(): void {
  for (const changed of [...listeners]) changed();
}

function settle(key: string, after: number): void {
  clearTimeout(settling.get(key));
  settling.set(
    key,
    setTimeout(() => {
      settling.delete(key);
      read.delete(key);
      tell();
    }, after),
  );
}

// Home Assistant's own message at the foot of the page, which stays as the page changes.
function toast(detail: Record<string, unknown>): void {
  document
    .querySelector("home-assistant")
    ?.dispatchEvent(
      new CustomEvent("hass-notification", { detail: { id: "aula-read", ...detail } }),
    );
}

async function send({ mark, callWS }: Pending): Promise<void> {
  try {
    for (const each of mark.sends) await each(withRequest(callWS, newTap().key));
  } catch (error: unknown) {
    // Where it cannot be seen whether it went, Aula Connect lists it until it is settled, and what
    // is unread tells what came of it.
    if (!unsure(error)) {
      read.delete(mark.key);
      tell();
      toast({ message: mark.words.failed });
      return;
    }
  }
  settle(mark.key, SETTLE_MS);
  mark.done();
}

/** Sends the mark that waits, if any, at once. */
export function sendNow(): void {
  const waiting = pending;
  if (!waiting) return;
  clearTimeout(waiting.timer);
  pending = undefined;
  void send(waiting);
  tell();
}

/** Takes the mark that waits back, so that nothing is sent and it is unread as before. */
export function undoRead(): void {
  if (!pending) return;
  clearTimeout(pending.timer);
  read.delete(pending.mark.key);
  pending = undefined;
  tell();
}

/**
 * Marks what was read once the user has had the time to take it back; one that waits already is
 * sent at once.
 */
export function markRead(callWS: CallWS, mark: ReadMark): void {
  sendNow();
  clearTimeout(settling.get(mark.key));
  settling.delete(mark.key);
  read.add(mark.key);
  pending = {
    mark,
    callWS,
    timer: setTimeout(sendNow, UNDO_MS),
    until: Date.now() + UNDO_MS,
    toasted: false,
  };
  tell();
}

/**
 * Says the mark that waits where it can be taken back: at the foot of the window open, as Home
 * Assistant's message lies out of reach under it, else by that message, which stays as the page
 * changes.
 */
export function sayUndo(): void {
  if (pending?.toasted !== pageHeld()) return;
  const { mark } = pending;
  pending.toasted = !pending.toasted;
  if (!pending.toasted) {
    toast({ duration: 0 });
    return;
  }
  toast({
    message: mark.words.said,
    duration: Math.max(1, pending.until - Date.now()),
    action: {
      text: mark.words.undo,
      action: () => {
        // The message may stay a little longer than the mark waits, and another may wait by then.
        if (pending?.mark === mark) undoRead();
      },
    },
  });
}

/**
 * Shows the mark that waits and the button that takes it back, for a window open, which keeps Home
 * Assistant's message under it from a finger; nothing where none waits.
 */
export function undoBar(): TemplateResult | typeof nothing {
  if (!pending) return nothing;
  const { words } = pending.mark;
  return html`<div class="undo-bar" role="status">
    <span>${words.said}</span>
    <button class="text-button" type="button" @click=${undoRead}>${words.undo}</button>
  </div>`;
}

/** Forgets that the thread was read here, as it is marked unread again; a mark that waits is not sent. */
export function unreadAgain(key: string): void {
  if (pending?.mark.key === key) undoRead();
  clearTimeout(settling.get(key));
  settling.delete(key);
  if (read.delete(key)) tell();
}

/** Returns the posts with those read here read. */
export function readPosts(posts: readonly Post[] | undefined): readonly Post[] | undefined {
  return posts?.map((post) =>
    post.unread && isRead(postKey(post.id)) ? { ...post, unread: false } : post,
  );
}

/** Returns the threads with those read here read. */
export function readThreads(
  threads: readonly MessageThread[] | undefined,
): readonly MessageThread[] | undefined {
  return threads?.map((thread) =>
    !thread.read && isRead(threadKey(thread.id)) ? { ...thread, read: true } : thread,
  );
}

/** Tells whether what an unread item is about was read here. */
export function readHere({ post_id: post, thread_id: thread }: UnreadItem): boolean {
  return (post !== null && isRead(postKey(post))) || (thread !== null && isRead(threadKey(thread)));
}

/** Returns what is unread without what was read here, its counts with it. */
export function stillUnread(unread: Unread | undefined): Unread | undefined {
  if (!unread || read.size === 0) return unread;
  const posts = unread.posts.filter((item) => !readHere(item));
  const messages = unread.messages.filter((item) => !readHere(item));
  const gone = new Set(
    unread.posts.filter((item) => !posts.includes(item)).map((item) => item.post_id),
  );
  return {
    ...unread,
    posts,
    messages,
    counts: {
      ...unread.counts,
      posts: Math.max(0, unread.counts.posts - gone.size),
      messages: Math.max(0, unread.counts.messages - (unread.messages.length - messages.length)),
    },
  };
}

/** Forgets what was read here and what waits, as a page loaded anew does. */
export function forgetReadMarks(): void {
  if (pending) clearTimeout(pending.timer);
  for (const timer of settling.values()) clearTimeout(timer);
  pending = undefined;
  settling.clear();
  read.clear();
}
