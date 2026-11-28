/**
 * The messages: the threads of every login the children are read through that allows reading
 * them, each once, the one with the newest message first, as plain text.
 *
 * @packageDocumentation
 */

import { dayOf, instant } from "../core/dates.ts";
import { htmlToParagraphs } from "../core/text.ts";
import type { Child, Day, MessageThread } from "../core/types.ts";

/** A thread as the list of messages shows it. */
export interface MessagesItem {
  /** The thread as Aula Connect gives it. */
  readonly thread: MessageThread;
  /** Its newest message's text, without HTML; empty for a thread marked sensitive. */
  readonly text: string;
  /** The day its newest message was sent, in the time zone shown. */
  readonly day: Day;
  /** When its newest message was sent. */
  readonly at: Date;
  /** Whether a guardian has not read it. */
  readonly unread: boolean;
  /** A login it was read through, as one of its children. */
  readonly entry: Child;
  /** Every login it was read through, each once, as one of its children. */
  readonly logins: readonly Child[];
  /** The logins whose guardian has not read it, each once. */
  readonly from: readonly Child[];
  /** The children shown it is about; all of them for a thread about none. */
  readonly children: readonly Child[];
}

/** The messages. */
export interface MessagesView {
  /** The threads, the one with the newest message first. */
  readonly items: readonly MessagesItem[];
  /** How many of them are unread. */
  readonly unread: number;
  /** Whether a login's threads are still on their way, and none has come. */
  readonly loading: boolean;
  /** Why a login's threads could not be read. */
  readonly errors: readonly unknown[];
  /** Whether more than one child is shown, so that each thread says whom it is about. */
  readonly several: boolean;
  /** Whether the threads are read through more than one guardian, so that each says whose it is unread. */
  readonly guardians: boolean;
}

/** What came of one login's threads. */
export interface ThreadsLoad {
  /** The login, as one of its children. */
  readonly entry: Child;
  /** The threads that came; undefined until some have. */
  readonly data: readonly MessageThread[] | undefined;
  /** Why the last request failed. */
  readonly error: unknown;
  /** Whether a request is on its way. */
  readonly loading: boolean;
}

/**
 * Returns the messages of the logins' threads for the children shown: a thread two logins share
 * once, unread where either guardian has not read it, saying whose. A thread about none of the children is for
 * every child.
 */
export function messagesView(
  loads: readonly ThreadsLoad[],
  zone: string,
  shown: readonly Child[],
): MessagesView {
  const byId = new Map<number, MessagesItem>();
  for (const load of loads) {
    for (const thread of load.data ?? []) {
      const at = instant(thread.time);
      if (!at) continue;
      const known = byId.get(thread.id);
      byId.set(thread.id, {
        thread: known?.thread ?? thread,
        text: thread.text === null ? "" : htmlToParagraphs(thread.text),
        day: dayOf(at, zone),
        at,
        unread: !thread.read || (known?.unread ?? false),
        entry: known?.entry ?? load.entry,
        logins: [...(known?.logins ?? []), load.entry],
        from: [...(known?.from ?? []), ...(thread.read ? [] : [load.entry])],
        children: shown.filter(
          (child) => thread.children.length === 0 || thread.children.includes(child.child_id),
        ),
      });
    }
  }
  const items = [...byId.values()]
    .filter((item) => item.children.length > 0)
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  return {
    items,
    unread: items.filter((item) => item.unread).length,
    loading: items.length === 0 && loads.some((load) => load.loading),
    errors: loads.flatMap((load) => (load.error !== undefined ? [load.error] : [])),
    several: shown.length > 1,
    guardians: new Set(loads.map((load) => load.entry.entry_id)).size > 1,
  };
}
