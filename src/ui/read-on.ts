/**
 * Reading on in the messages: the threads further back than the newest, a page at a time as the
 * foot of the list nears the screen, kept only while the list is shown.
 *
 * @packageDocumentation
 */

import { ref } from "lit/directives/ref.js";
import { html, nothing, type TemplateResult } from "lit/html.js";

import { fetchThreadPage } from "../core/api.ts";
import type { Translate } from "../core/i18n.ts";
import type { CallWS, MessageThread } from "../core/types.ts";
import { alert } from "./primitives.ts";

/** What reading on needs of the card. */
export interface ReadOnHost {
  /** Calls Aula Connect's websocket API. */
  readonly callWS: CallWS;
  /** Renders the card again. */
  requestUpdate(): void;
}

// About a screen ahead, so that the next page has come before the reader reaches the foot.
const AHEAD = "0px 0px 100% 0px";

/** The threads of one login read further back than its newest, and reading the next page. */
export class ReadOn {
  readonly #host: ReadOnHost;
  #entry: string | undefined;
  #older: MessageThread[] = [];
  #pages = new Map<number, number>();
  #page = 1;
  #more: boolean | undefined;
  #busy = false;
  #error: unknown;
  #observer: IntersectionObserver | undefined;
  // A page that comes after the threads were forgotten is not theirs.
  #reads = 0;

  /** Reads on through `host`. */
  constructor(host: ReadOnHost) {
    this.#host = host;
  }

  /**
   * Returns the threads read further back than the newest of the login `entryId`; reading on
   * starts again where the login is another than the last.
   */
  older(entryId: string): readonly MessageThread[] {
    if (entryId !== this.#entry) {
      this.forget();
      this.#entry = entryId;
    }
    return this.#older;
  }

  /** The pages the threads read further back were read on, the first holding each, by id. */
  get pages(): ReadonlyMap<number, number> {
    return this.#pages;
  }

  /** Forgets the threads read further back, and stops reading on, as for a list shown anew. */
  forget(): void {
    this.#reads += 1;
    this.#entry = undefined;
    this.#older = [];
    this.#pages = new Map();
    this.#page = 1;
    this.#more = undefined;
    this.#busy = false;
    this.#error = undefined;
    this.#observer?.disconnect();
  }

  /** Marks a thread read further back read or unread, as its window has told Aula. */
  mark(threadId: number, read: boolean): void {
    this.#older = this.#older.map((thread) =>
      thread.id === threadId ? { ...thread, read } : thread,
    );
  }

  /**
   * Renders the foot of the list: what watches for it nearing the screen while more follow, the
   * next page on its way, why it could not be read with a button to read it again, or that there
   * is no more. `newest` is whether more follow the newest threads.
   */
  foot(newest: boolean | undefined, t: Translate): TemplateResult | typeof nothing {
    const more = this.#page === 1 ? newest : this.#more;
    if (this.#busy) {
      return html`<p class="read-on-status status" role="status" aria-busy="true">
        <span class="pulse" aria-hidden="true"></span>${t("threadsLoadingMore")}
      </p>`;
    }
    if (this.#error !== undefined) {
      return html`<div class="read-on-failed">
        ${alert("error", t("threadsMoreFailed"))}
        <button
          class="text-button"
          type="button"
          @click=${() => {
            this.#read();
          }}
        >
          ${t("threadsTryAgain")}
        </button>
      </div>`;
    }
    if (more === false) return html`<p class="read-on-end">${t("threadsNoMore")}</p>`;
    if (more === true)
      return html`<div class="read-on" aria-hidden="true" ${ref(this.#watch)}></div>`;
    return nothing;
  }

  // Each render of the foot is a new element, observed anew, so that a page too short to fill
  // the screen is followed by the next at once.
  readonly #watch = (foot?: Element): void => {
    this.#observer?.disconnect();
    if (!foot) return;
    this.#observer ??= new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) this.#read();
      },
      { rootMargin: AHEAD },
    );
    this.#observer.observe(foot);
  };

  #read(): void {
    const entry = this.#entry;
    if (entry === undefined || this.#busy) return;
    const reads = this.#reads;
    this.#busy = true;
    this.#error = undefined;
    this.#host.requestUpdate();
    fetchThreadPage(this.#host.callWS, entry, this.#page).then(
      (list) => {
        if (reads !== this.#reads) return;
        this.#older = [...this.#older, ...list.threads];
        for (const thread of list.threads)
          if (!this.#pages.has(thread.id)) this.#pages.set(thread.id, this.#page);
        this.#page += 1;
        this.#more = list.more === true;
        this.#busy = false;
        this.#host.requestUpdate();
      },
      (error: unknown) => {
        if (reads !== this.#reads) return;
        this.#busy = false;
        this.#error = error;
        this.#host.requestUpdate();
      },
    );
  }
}
