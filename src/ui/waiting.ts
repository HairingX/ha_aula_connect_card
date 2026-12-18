/**
 * What Aula Connect lists to the user as sent to Aula and not settled yet, for every card of one
 * connection: the list as its one subscription sends it, the changes read back from here now, and
 * a count that grows at each change of either. Aula Connect decides what a change is, which
 * changes clash, who is told of one and what of it; the cards only show it, each window the
 * changes that concern it.
 *
 * @packageDocumentation
 */

import { checkListed, type ListedCheck } from "../core/api.ts";
import { daysBetween } from "../core/dates.ts";
import { unsettledCollection } from "../core/feeds.ts";
import type {
  CallWS,
  HassConnection,
  ListedAbout,
  ListedChange,
  PlanRepeat,
} from "../core/types.ts";

/**
 * The kinds of thing each change in Aula touches there, as Aula Connect groups them: two changes
 * can clash only where they share one.
 */
const KINDS: Readonly<Record<string, readonly string[]>> = {
  "sick/report": ["sick"],
  "sick/undo": ["sick"],
  "vacation/create": ["vacation"],
  "vacation/delete": ["vacation"],
  "vacation_request/answer": ["request"],
  "event/answer": ["answer"],
  "meeting/book": ["meeting"],
  "meeting/move": ["meeting"],
  "meeting/decline": ["meeting"],
  "message/reply": ["reply", "read"],
  "thread/reply": ["reply", "read"],
  "thread/read": ["read"],
  "thread/mark_read": ["read"],
  "thread/unread": ["read"],
  "thread/mark_unread": ["read"],
  "post/seen": ["post"],
  "post/mark_seen": ["post"],
  "album/seen": ["album"],
  "album/mark_seen": ["album"],
  "notifications/clear": ["notifications"],
  "notification/clear": ["notifications"],
  "plan/save": ["plan", "pickup"],
  "plan/repeat/delete": ["plan"],
  "pickup/create": ["pickup"],
  "pickup/delete": ["pickup"],
};

/** Tells whether a listed change has its outcome: found done or not done, for the minute it stays. */
export function settled(change: Pick<ListedChange, "status">): boolean {
  return change.status === "done" || change.status === "not_done";
}

/** What a window would change in Aula, by which it is told the listed changes that concern it. */
export interface Concern {
  /** The commands the window sends, without `aula_connect/`. */
  readonly commands: readonly string[];
  /** The children it changes; a listed change of children concerns it only where it has one. */
  readonly children?: readonly number[];
  /** The login it sends through; a change of a login's own concerns it only where it is this. */
  readonly entryId?: string;
  /** Tells whether what a listed change is about concerns it; every one where not given. */
  readonly about?: (about: ListedAbout) => boolean;
}

/**
 * Returns the listed changes of `list` that concern a window: of a command that can clash with one
 * of its own, then of one of its children, or of its login for a change of a login's own, then
 * about what it is about.
 */
export function concerning(
  list: readonly ListedChange[],
  concern: Concern,
): readonly ListedChange[] {
  const kinds = new Set(concern.commands.flatMap((command) => KINDS[command] ?? []));
  return list.filter(
    (change) =>
      (KINDS[change.command] ?? []).some((kind) => kinds.has(kind)) &&
      (change.children.length > 0
        ? concern.children === undefined ||
          change.children.some((child) => concern.children?.includes(child))
        : concern.entryId === undefined || change.entry_id === concern.entryId) &&
      (concern.about?.(change.about) ?? true),
  );
}

// How many days lie between two days of a series, by how it repeats; one that does not repeat
// has its first day alone.
const REPEAT_DAYS: Readonly<Record<PlanRepeat, number>> = {
  never: 0,
  weekly: 7,
  every_2_weeks: 14,
};

/**
 * Tells whether `day` is one of a listed change's days: from its first, to its last where it has
 * one, and of a change of a child's plans that repeats only the days it repeats on, every day
 * where it does not tell; a change without days covers every day.
 */
export function covers(about: ListedAbout, day: string): boolean {
  if (about.from === null) return true;
  if (day < about.from || (about.to !== null && day > about.to)) return false;
  const step = about.repeat ? REPEAT_DAYS[about.repeat] : 1;
  return step === 0 ? day === about.from : daysBetween(about.from, day) % step === 0;
}

/** Tells whether the days `from` to `to` meet a listed change's, either without days meeting all. */
export function meetsDays(about: ListedAbout, from: string, to: string): boolean {
  return about.from === null || about.to === null || (about.from <= to && from <= about.to);
}

/**
 * The changes Aula Connect lists to the user of one connection, shared by every card on it, and
 * the ones read back from here now.
 */
export class Waiting {
  #list: readonly ListedChange[] = [];
  readonly #checking = new Set<string>();
  #version = 0;
  readonly #listeners = new Set<() => void>();

  /** A count that grows at every list sent and every read back begun or ended. */
  get version(): number {
    return this.#version;
  }

  /** Takes the list as the subscription sends it. */
  take(list: readonly ListedChange[]): void {
    this.#list = list;
    this.#changed();
  }

  /** Returns the listed changes, the oldest first. */
  list(): readonly ListedChange[] {
    return this.#list;
  }

  /** Returns the listed change `id`, where it is listed. */
  get(id: string): ListedChange | undefined {
    return this.#list.find((change) => change.id === id);
  }

  /** Tells whether the listed change `id` is read back now, from here or anywhere. */
  checking(id: string): boolean {
    return this.#checking.has(id) || this.get(id)?.status === "checking";
  }

  /**
   * Reads back the listed change `id`, sending nothing to Aula but a read, and returns what was
   * found; a second read of it while one is on its way waits for that one.
   */
  async check(callWS: CallWS, id: string): Promise<ListedCheck> {
    this.#checking.add(id);
    this.#changed();
    try {
      return await checkListed(callWS, id);
    } finally {
      this.#checking.delete(id);
      this.#changed();
    }
  }

  /** Calls `listener` at every change until the returned function is called. */
  onChange(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  #changed(): void {
    this.#version += 1;
    for (const listener of [...this.#listeners]) listener();
  }
}

const memory = new WeakMap<HassConnection, Waiting>();
// A card Home Assistant has given no connection yet has a list of its own, always empty.
const unconnected = new Waiting();

/**
 * Returns what Aula Connect lists to the user of `connection`, its subscription made at first use
 * and kept while the connection lasts.
 */
export function waitingFor(connection: HassConnection | undefined): Waiting {
  if (!connection) return unconnected;
  let waiting = memory.get(connection);
  if (!waiting) {
    const made = new Waiting();
    waiting = made;
    memory.set(connection, made);
    unsettledCollection(connection).subscribe((list) => {
      made.take(list);
    });
  }
  return waiting;
}
