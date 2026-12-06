/**
 * What a card shows of Aula Connect's subscriptions: it follows the shared collection of each
 * entry and kind it asks for while it renders them, and stops following those it no longer asks
 * for.
 *
 * @packageDocumentation
 */

import {
  feedCollection,
  retryFeed,
  type FeedData,
  type FeedKind,
  type FeedState,
} from "../core/feeds.ts";
import type { HassConnection } from "../core/types.ts";
import type { Load } from "./loads.ts";

interface Followed {
  readonly connection: HassConnection;
  readonly state: () => FeedState<unknown> | undefined;
  readonly stop: () => void;
}

const WAITING: Load<never> = { data: undefined, error: undefined, loading: true };

/** Returns what a collection's state shows: its data, and why it is not ready where it is not. */
export function loadOf<T>(state: FeedState<T> | undefined): Load<T> {
  if (state === undefined) return WAITING;
  switch (state.status) {
    case "ready":
      return { data: state.data, error: undefined, loading: false };
    case "ended":
      return { data: state.data, error: undefined, loading: true };
    default:
      return { data: state.data, error: state.error, loading: false };
  }
}

/** The collections a card follows. */
export class Feeds {
  readonly #followed = new Map<string, Followed>();
  readonly #asked = new Set<string>();
  readonly #changed: () => void;

  /** Follows collections; `changed` is called each time one of them changes. */
  constructor(changed: () => void) {
    this.#changed = changed;
  }

  /**
   * Returns what the collection of `kind` for the entry `entryId` shows, following it from the
   * first call; waiting without a connection.
   */
  get<K extends FeedKind>(
    connection: HassConnection | undefined,
    entryId: string,
    kind: K,
  ): Load<FeedData[K]> {
    if (connection === undefined) return WAITING;
    const key = `${entryId}|${kind}`;
    this.#asked.add(key);
    let followed = this.#followed.get(key);
    if (followed?.connection !== connection) {
      followed?.stop();
      const collection = feedCollection(connection, entryId, kind);
      followed = {
        connection,
        state: () => collection.state,
        stop: collection.subscribe(() => {
          this.#changed();
        }),
      };
      this.#followed.set(key, followed);
    }
    return loadOf(followed.state() as FeedState<FeedData[K]> | undefined);
  }

  /** Returns what each collection of `kind` followed shows, by the entry it is of. */
  followed<K extends FeedKind>(kind: K): [string, Load<FeedData[K]>][] {
    const suffix = `|${kind}`;
    return [...this.#followed]
      .filter(([key]) => key.endsWith(suffix))
      .map(([key, followed]) => [
        key.slice(0, -suffix.length),
        loadOf(followed.state() as FeedState<FeedData[K]> | undefined),
      ]);
  }

  /**
   * Makes the subscription of `kind` for the entry `entryId` again where it is followed and Aula
   * Connect refused it with an error.
   */
  retry(entryId: string, kind: FeedKind): void {
    const followed = this.#followed.get(`${entryId}|${kind}`);
    if (followed) retryFeed(followed.connection, entryId, kind);
  }

  /** Stops following what was not asked for since the last sweep. */
  sweep(): void {
    for (const [key, followed] of this.#followed) {
      if (this.#asked.has(key)) continue;
      followed.stop();
      this.#followed.delete(key);
    }
    this.#asked.clear();
  }

  /** Stops following every collection. */
  close(): void {
    for (const followed of this.#followed.values()) followed.stop();
    this.#followed.clear();
    this.#asked.clear();
  }
}
