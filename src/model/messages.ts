/**
 * The messages: the threads of every login the children are read through that allows reading
 * them, each once, in Aula's order, as plain text.
 *
 * @packageDocumentation
 */

import { dayOf, instant } from "../core/dates.ts";
import { htmlToParagraphs } from "../core/text.ts";
import { woven } from "./order.ts";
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
  /** The children shown it is about; all of them for a thread about none. */
  readonly children: readonly Child[];
  /** The page of threads further back it was read on; absent for one among the newest. */
  readonly page?: number;
}

/** The messages. */
export interface MessagesView {
  /** The threads, in Aula's order. */
  readonly items: readonly MessagesItem[];
  /** How many of them are unread. */
  readonly unread: number;
  /** Whether a login's threads are still on their way, and none has come. */
  readonly loading: boolean;
  /** Why a login's threads could not be read. */
  readonly errors: readonly unknown[];
  /** Whether more than one child is shown, so that each thread says whom it is about. */
  readonly several: boolean;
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
  /** The pages of threads further back the threads not among the newest were read on, by id. */
  readonly pages?: ReadonlyMap<number, number>;
}

/**
 * Returns the newest threads followed by those read further back, each thread once: as the newest
 * tell it where they hold it, else as the page first holding it tells it.
 */
export function withOlder(
  newest: readonly MessageThread[],
  older: readonly MessageThread[],
): MessageThread[] {
  const seen = new Set<number>();
  return [...newest, ...older].filter((thread) => {
    if (seen.has(thread.id)) return false;
    seen.add(thread.id);
    return true;
  });
}

/**
 * Returns the messages of the logins' threads for the children shown: a thread two logins share
 * once, unread where either guardian has not read it. A thread about none of the children is for
 * every child.
 */
export function messagesView(
  loads: readonly ThreadsLoad[],
  zone: string,
  shown: readonly Child[],
): MessagesView {
  const byId = new Map<number, MessagesItem>();
  const timed = woven(
    loads.map((load) =>
      (load.data ?? []).flatMap((thread) => {
        const at = instant(thread.time);
        return at ? [{ item: { load, thread, at }, at: at.getTime() }] : [];
      }),
    ),
  );
  for (const {
    item: { load, thread, at },
  } of timed) {
    const known = byId.get(thread.id);
    const page = known ? known.page : load.pages?.get(thread.id);
    byId.set(thread.id, {
      thread: known?.thread ?? thread,
      text: thread.text === null ? "" : htmlToParagraphs(thread.text),
      day: dayOf(at, zone),
      at,
      unread: !thread.read || (known?.unread ?? false),
      entry: known?.entry ?? load.entry,
      children: shown.filter(
        (child) => thread.children.length === 0 || thread.children.includes(child.child_id),
      ),
      ...(page === undefined ? {} : { page }),
    });
  }
  const items = [...byId.values()].filter((item) => item.children.length > 0);
  return {
    items,
    unread: items.filter((item) => item.unread).length,
    loading: items.length === 0 && loads.some((load) => load.loading),
    errors: loads.flatMap((load) => (load.error !== undefined ? [load.error] : [])),
    several: shown.length > 1,
  };
}
