/**
 * What a card follows of what Aula Connect reads when it is looked at: one subscription for each
 * entry and kind, which tells each change, so that the card asks again only then.
 *
 * @packageDocumentation
 */

import { subscribeChanges, type Feed } from "../core/api.ts";
import type { HassConnection, Unsubscribe } from "../core/types.ts";

interface Followed {
  changes: number;
  refused: boolean;
  stop: Unsubscribe | undefined;
}

/** The kinds a card follows, by entry. */
export class Changes {
  readonly #followed = new Map<string, Followed>();
  readonly #changed: () => void;

  /** Follows changes; `changed` is called at each. */
  constructor(changed: () => void) {
    this.#changed = changed;
  }

  /**
   * Returns a version of `feed` of the entry `entryId` that changes when it does, following it on
   * `connection` from the first call. Without a connection, or where the integration refuses the
   * subscription as an older Aula Connect does, `fallback` is the version, as the card then asks
   * on its own.
   */
  version(
    connection: HassConnection | undefined,
    entryId: string,
    feed: Feed,
    fallback: string,
  ): string {
    const key = `${entryId}|${feed}`;
    let followed = this.#followed.get(key);
    if (followed === undefined && connection !== undefined) {
      followed = { changes: 0, refused: false, stop: undefined };
      this.#follow(connection, entryId, feed, key, followed);
    }
    if (followed === undefined || followed.refused) return fallback;
    return `changes|${String(followed.changes)}`;
  }

  /** Stops following every kind, until a version is asked for again. */
  close(): void {
    for (const followed of this.#followed.values()) void followed.stop?.();
    this.#followed.clear();
  }

  #follow(
    connection: HassConnection,
    entryId: string,
    feed: Feed,
    key: string,
    followed: Followed,
  ): void {
    this.#followed.set(key, followed);
    subscribeChanges(
      connection,
      entryId,
      [feed],
      () => {
        followed.changes += 1;
        this.#changed();
      },
      () => {
        // The entry was reloaded or removed: followed anew the next time it is asked for.
        if (this.#followed.get(key) === followed) this.#followed.delete(key);
        void followed.stop?.();
        this.#changed();
      },
    ).then(
      (stop) => {
        if (this.#followed.get(key) !== followed) {
          void stop();
          return;
        }
        followed.stop = stop;
      },
      () => {
        // Refused, as by an older Aula Connect: kept, so that the fallback stays the version.
        followed.refused = true;
        this.#changed();
      },
    );
  }
}
