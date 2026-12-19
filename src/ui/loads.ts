/**
 * What a card asks Aula Connect for itself, outside the store: each answer kept by its key, and
 * asked again when what it depends on changes, and where it failed in a way that may pass, a while
 * after.
 *
 * @packageDocumentation
 */

import { isConnectionLost } from "home-assistant-js-websocket";

import { errorCode } from "../core/api.ts";

/**
 * How long after a request failed, where the connection was lost or Home Assistant failed, it is
 * asked again, the next time it is wanted.
 */
export const LOAD_RETRY_MS = 3 * 60_000;

/** An answer as it stands: what came, or why it did not, and whether it is on its way. */
export interface Load<T> {
  /** What came last; undefined until something has. */
  readonly data: T | undefined;
  /** Why the last request failed; undefined when it did not. */
  readonly error: unknown;
  /** Whether a request is on its way. */
  readonly loading: boolean;
}

interface Entry<T> {
  version: string;
  data: T | undefined;
  error: unknown;
  loading: boolean;
  /**
   * When the request failed, infinitely late where waiting cannot help; undefined where it did not.
   */
  failed: number | undefined;
}

/** The answers a card asked for, by key. */
export class Loads<T> {
  readonly #entries = new Map<string, Entry<T>>();
  readonly #changed: () => void;
  #generation = 0;

  /** Keeps answers; `changed` is called whenever one comes. */
  constructor(changed: () => void) {
    this.#changed = changed;
  }

  /**
   * Returns the answer for `key`, asking for it with `fetch` the first time, whenever `version`
   * differs from the one it was asked for at, and where the connection was lost or Home Assistant
   * failed, `LOAD_RETRY_MS` after; any other failure is given up until `retryFailed`. The data that
   * came stays while it is asked again, and so does why it failed, until it is answered.
   */
  get(key: string, version: string, fetch: () => Promise<T>): Load<T> {
    const wanted = `${String(this.#generation)}|${version}`;
    const known = this.#entries.get(key);
    const same = known?.version === wanted;
    if (same && !due(known)) return known;
    const entry: Entry<T> = {
      version: wanted,
      data: known?.data,
      error: same ? known.error : undefined,
      loading: true,
      failed: undefined,
    };
    this.#entries.set(key, entry);
    fetch().then(
      (data) => {
        if (this.#entries.get(key) !== entry) return;
        entry.data = data;
        entry.error = undefined;
        entry.loading = false;
        this.#changed();
      },
      (error: unknown) => {
        if (this.#entries.get(key) !== entry) return;
        entry.error = error;
        entry.loading = false;
        entry.failed = mayPass(error) ? Date.now() : Number.POSITIVE_INFINITY;
        this.#changed();
      },
    );
    return entry;
  }

  /** Asks for every answer again the next time it is wanted. */
  refresh(): void {
    this.#generation += 1;
    this.#changed();
  }

  /**
   * Lets go of every answer and of every request on its way, whose answer is then dropped: each is
   * asked anew the next time it is wanted.
   */
  forget(): void {
    this.#entries.clear();
    this.#generation += 1;
  }

  /** Asks for every answer that failed again the next time it is wanted, as once back online. */
  retryFailed(): void {
    const failed = [...this.#entries.values()].filter((entry) => entry.failed !== undefined);
    for (const entry of failed) entry.failed = Number.NEGATIVE_INFINITY;
    if (failed.length > 0) this.#changed();
  }
}

// A command Aula Connect lacks, a right not given, or what is not there will not change by waiting.
function mayPass(error: unknown): boolean {
  return isConnectionLost(error) || errorCode(error) === "home_assistant_error";
}

function due(entry: Entry<unknown>): boolean {
  return entry.failed !== undefined && Date.now() - entry.failed >= LOAD_RETRY_MS;
}
