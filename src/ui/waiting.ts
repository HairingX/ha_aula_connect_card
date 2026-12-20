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
import { unsettledCollection } from "../core/feeds.ts";
import type {
  CallWS,
  ChangeGroups,
  HassConnection,
  ListedAbout,
  ListedChange,
} from "../core/types.ts";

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
 * Returns the listed changes of `list` that concern a window: of a change group Aula Connect puts
 * one of its commands in, by `groups`, then of one of its children, or of its login for a change of
 * a login's own, then about what it is about. None before the groups are told.
 */
export function concerning(
  list: readonly ListedChange[],
  concern: Concern,
  groups: ChangeGroups,
): readonly ListedChange[] {
  const own = new Set(concern.commands.flatMap((command) => groups[command] ?? []));
  return list.filter(
    (change) =>
      change.groups.some((group) => own.has(group)) &&
      (change.children.length > 0
        ? concern.children === undefined ||
          change.children.some((child) => concern.children?.includes(child))
        : concern.entryId === undefined || change.entry_id === concern.entryId) &&
      (concern.about?.(change.about) ?? true),
  );
}

/**
 * Tells whether a listed change is about `day`: one without days is about every day, a change of a
 * child's times about the dates Aula Connect tells it covers.
 */
export function aboutDay(about: ListedAbout, day: string): boolean {
  return about.from === null || (about.days ?? []).includes(day);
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
  #groups: ChangeGroups = {};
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

  /**
   * Takes the change groups of each command as Aula Connect tells them, telling no listener: what
   * tells them is a change of its own.
   */
  know(groups: ChangeGroups): void {
    this.#groups = groups;
  }

  /** Returns the listed changes that concern a window, by the change groups last told. */
  concerning(concern: Concern): readonly ListedChange[] {
    return concerning(this.#list, concern, this.#groups);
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
