/**
 * What a card asks Aula Connect for itself, outside the store: each answer kept by its key, and
 * asked again when what it depends on changes, and where it failed, a while after.
 *
 * @packageDocumentation
 */

/** How long after a request failed it is asked again, the next time it is wanted. */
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
  /** When the request failed; undefined where it did not. */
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
   * differs from the one it was asked for at, and where it failed, `LOAD_RETRY_MS` after. The
   * data that came stays while it is asked again, and so does why it failed, until it is answered.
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
        entry.failed = Date.now();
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

  /** Asks for every answer that failed again the next time it is wanted, as once back online. */
  retryFailed(): void {
    const failed = [...this.#entries.values()].filter((entry) => entry.failed !== undefined);
    for (const entry of failed) entry.failed = Number.NEGATIVE_INFINITY;
    if (failed.length > 0) this.#changed();
  }
}

function due(entry: Entry<unknown>): boolean {
  return entry.failed !== undefined && Date.now() - entry.failed >= LOAD_RETRY_MS;
}
