/**
 * What Aula Connect sends by its subscriptions of what an entry keeps - the news, the albums, the
 * threads, the groups of the contact lists, what is unread and the changes not settled - as one
 * collection for each
 * connection, entry and kind, shared by every card on the screen. A collection's state carries
 * its status beside its data, as home-assistant-js-websocket's collections pass no errors on.
 *
 * A subscription ends when its entry is unloaded, and is refused while the entry is not loaded: it
 * is made again once Home Assistant's `config_entries/subscribe` tells the entry is loaded anew,
 * and after a lost connection once the connection is ready.
 *
 * What a subscription sent last is kept in memory, for `KEPT_MS`: a collection made again, as
 * when the page was hidden and its cards left it, shows it at once until the subscription sends,
 * and a subscription that sends the same again changes nothing. What is kept of an entry is
 * forgotten once Aula Connect ends or refuses its subscription, or Home Assistant tells the entry
 * was unloaded, loaded anew or removed, as the user's rights or the children may have changed.
 *
 * @packageDocumentation
 */

import { getCollection, isConnectionLost, type Connection } from "home-assistant-js-websocket";

import {
  albumsOf,
  errorCode,
  groupsOf,
  postsOf,
  threadsPageOf,
  listedOf,
  unreadOf,
} from "./api.ts";
import type {
  Album,
  ContactGroup,
  HassConnection,
  ListedChange,
  Post,
  ThreadsPage,
  Unread,
  Unsubscribe,
} from "./types.ts";

/** The domain of Aula Connect's entries. */
export const DOMAIN = "aula_connect";

/** The kinds of what an entry keeps that Aula Connect sends by a subscription. */
export type FeedKind = "posts" | "albums" | "messages" | "contact_groups" | "unread";

/** What each kind's subscription sends, as the cards read it. */
export interface FeedData {
  /** The newest posts of the news feed, the newest first. */
  readonly posts: readonly Post[];
  /** The newest albums of the gallery, the newest first. */
  readonly albums: readonly Album[];
  /** The newest threads, the one with the newest message first, and whether more follow them. */
  readonly messages: ThreadsPage;
  /** The groups the children are in, for their contact lists. */
  readonly contact_groups: readonly ContactGroup[];
  /** What Aula's notifications leave unread, by kind. */
  readonly unread: Unread;
}

/**
 * Where a subscription stands: `ready` once it has sent, `unavailable` while its entry is not
 * loaded or Aula Connect does not know it, `error` when Aula Connect refused it otherwise, and
 * `ended` once Aula Connect ended it as its entry was unloaded.
 */
export type FeedStatus = "ready" | "unavailable" | "error" | "ended";

/** A collection's state: its status, the data last sent, and why it was refused. */
export interface FeedState<T> {
  /** Where the subscription stands. */
  readonly status: FeedStatus;
  /** What was sent last; it stays while the subscription is made again. */
  readonly data: T | undefined;
  /** Why the subscription was refused, while its status is `unavailable` or `error`. */
  readonly error: unknown;
}

/** What Home Assistant tells of an entry of Aula Connect. */
export interface EntryState {
  /** Whether it is loaded. */
  readonly loaded: boolean;
  /** How many times it was seen to become loaded; it grows at each load, as after a reload. */
  readonly loads: number;
}

/** Aula Connect's entries, by id. */
export type Entries = ReadonlyMap<string, EntryState>;

/** A state shared by every card of a connection, and told to each subscriber as it changes. */
export interface Collection<State> {
  /** The state; undefined until the subscription has sent. */
  readonly state: State | undefined;
  /** Calls `subscriber` with each new state until the returned function is called. */
  subscribe(subscriber: (state: State) => void): () => void;
}

interface Store<State> {
  readonly state: State | undefined;
  setState(state: State, overwrite: true): void;
}

// The noun of each kind's subscription, `aula_connect/<noun>/subscribe`.
const NOUNS: Readonly<Record<FeedKind, string>> = {
  posts: "post",
  albums: "album",
  messages: "thread",
  contact_groups: "contact_group",
  unread: "unread",
};

const PARSE: { readonly [K in FeedKind]: (message: unknown) => FeedData[K] } = {
  posts: postsOf,
  albums: albumsOf,
  messages: threadsPageOf,
  contact_groups: groupsOf,
  unread: unreadOf,
};

// Home Assistant's connection is home-assistant-js-websocket's own; its collections use only what
// HassConnection declares of it, and the property they keep themselves under.
function collection<State>(
  connection: HassConnection,
  key: string,
  follow: (store: Store<State>) => Unsubscribe,
): Collection<State> {
  return getCollection<State | undefined>(
    connection as unknown as Connection,
    key,
    undefined,
    (_connection, store) => Promise.resolve(follow(store as Store<State>)),
  ) as Collection<State>;
}

/**
 * Makes a subscription each time `subscribe` is called, ending the one made before, and again
 * when the connection is ready after it was lost, as Home Assistant drops a lost connection's
 * subscriptions; the returned function ends it.
 */
function renewed(
  connection: HassConnection,
  subscribe: (current: () => boolean) => Promise<Unsubscribe | undefined>,
): { readonly renew: () => void; readonly stop: Unsubscribe } {
  let made: Promise<Unsubscribe | undefined> = Promise.resolve(undefined);
  let attempt = 0;
  let stopped = false;
  const end = (): void => {
    // An unsubscribe that fails, as of a subscription Aula Connect ended, changes nothing.
    void made.then((unsubscribe) => unsubscribe?.()).catch(() => undefined);
  };
  const renew = (): void => {
    end();
    const mine = ++attempt;
    made = subscribe(() => !stopped && mine === attempt);
  };
  connection.addEventListener("ready", renew);
  return {
    renew,
    stop: () => {
      stopped = true;
      connection.removeEventListener("ready", renew);
      end();
      return Promise.resolve();
    },
  };
}

/**
 * Returns Aula Connect's entries as `config_entries/subscribe` tells them, at once and at each
 * change; every user may subscribe to it. Home Assistant tells every integration's entries, and
 * only Aula Connect's are kept.
 */
export function applyEntries(previous: Entries | undefined, message: unknown): Entries {
  const changes = Array.isArray(message) ? (message as unknown[]) : [];
  const next = new Map(previous);
  // The first message lists every entry, each with no type of change.
  const listing = changes.some((change) => (change as { type?: unknown } | null)?.type === null);
  if (listing) next.clear();
  for (const change of changes) {
    const { type, entry } = (change ?? {}) as { type?: unknown; entry?: unknown };
    const { entry_id: id, domain, state } = (entry ?? {}) as Record<string, unknown>;
    if (domain !== DOMAIN || typeof id !== "string") continue;
    if (type === "removed") {
      next.delete(id);
      continue;
    }
    const before = previous?.get(id);
    const loaded = state === "loaded";
    const loads = (before?.loads ?? 0) + (loaded && before?.loaded !== true ? 1 : 0);
    next.set(id, { loaded, loads });
  }
  return next;
}

/**
 * Returns the collection of what Aula Connect lists to the user as sent to Aula and not yet
 * settled, through every entry, as its one subscription without an entry sends it, made again
 * once the connection is ready after it was lost; its state is undefined until it has answered,
 * and stays so where it is refused.
 */
export function unsettledCollection(
  connection: HassConnection,
): Collection<readonly ListedChange[]> {
  return collection<readonly ListedChange[]>(connection, "_aula_connect:unsettled", (store) => {
    const followed = renewed(connection, (current) =>
      connection
        .subscribeMessage(
          (message) => {
            if (!current()) return;
            const ended = (message as { ended?: unknown } | null)?.ended === true;
            store.setState(ended ? [] : listedOf(message), true);
          },
          { type: "aula_connect/unsettled/subscribe" },
          { resubscribe: false },
        )
        .catch(() => undefined),
    );
    followed.renew();
    return followed.stop;
  });
}

/** Returns the collection of Aula Connect's entries on `connection`. */
export function entriesCollection(connection: HassConnection): Collection<Entries> {
  return collection<Entries>(connection, "_aula_connect:entries", (store) => {
    const followed = renewed(connection, (current) =>
      connection
        .subscribeMessage(
          (message) => {
            if (!current()) return;
            const before = store.state;
            const after = applyEntries(before, message);
            for (const [id, entry] of before ?? []) {
              const now = after.get(id);
              if (!now || (entry.loaded && !now.loaded) || now.loads > entry.loads)
                forgetEntry(connection, id);
            }
            store.setState(after, true);
          },
          { type: "config_entries/subscribe" },
          { resubscribe: false },
        )
        // Refused, the entries are not followed; a subscription refused for want of its entry
        // is then made again only after a lost connection.
        .catch(() => undefined),
    );
    followed.renew();
    return followed.stop;
  });
}

const retries = new WeakMap<HassConnection, Map<string, () => void>>();

/**
 * How long what a subscription sent is kept in memory, in milliseconds, from when it came. Aula's
 * links to the posts' files expire within the hour, and Aula Connect sends what it read up to 45
 * minutes before, without saying when: what is kept 15 minutes has links at most an hour old.
 */
export const KEPT_MS = 15 * 60 * 1000;

interface Kept {
  readonly state: FeedState<unknown>;
  readonly sent: string;
  readonly at: number;
}

const kept = new WeakMap<HassConnection, Map<string, Kept>>();

const forgetting = new Set<(entryId: string) => void>();

/**
 * Calls `listener` with an entry's id each time what is kept in memory of the entry is to be
 * forgotten, until the returned function is called.
 */
export function onEntryForgotten(listener: (entryId: string) => void): () => void {
  forgetting.add(listener);
  return () => {
    forgetting.delete(listener);
  };
}

function forgetEntry(connection: HassConnection, entryId: string): void {
  const byKey = kept.get(connection) ?? new Map<string, Kept>();
  for (const key of [...byKey.keys()])
    if (key.startsWith(`_aula_connect:${entryId}:`)) byKey.delete(key);
  for (const listener of [...forgetting]) listener(entryId);
}

// What the subscription of `key` sent last on `connection`, while it is kept.
function keptOf(connection: HassConnection, key: string): Kept | undefined {
  const found = kept.get(connection)?.get(key);
  if (found && Date.now() - found.at < KEPT_MS) return found;
  kept.get(connection)?.delete(key);
  return undefined;
}

function feedKey(entryId: string, kind: FeedKind): string {
  return `_aula_connect:${entryId}:${kind}`;
}

// Refused for want of its entry, a subscription waits for the entry to load.
function refusedStatus(error: unknown): FeedStatus {
  return errorCode(error) === "not_found" ? "unavailable" : "error";
}

/**
 * Returns the collection of what Aula Connect sends of `kind` for the entry `entryId` on
 * `connection`, made on first use and shared by every card of the connection.
 */
export function feedCollection<K extends FeedKind>(
  connection: HassConnection,
  entryId: string,
  kind: K,
): Collection<FeedState<FeedData[K]>> {
  const key = feedKey(entryId, kind);
  return collection<FeedState<FeedData[K]>>(connection, key, (store) => {
    const entries = entriesCollection(connection);
    const before = keptOf(connection, key);
    if (store.state === undefined && before)
      store.setState(before.state as FeedState<FeedData[K]>, true);
    let sent = before?.sent;
    // Whether what is shown came from memory rather than from this subscription.
    let remembered = before !== undefined;
    let since = 0;
    const set = (status: FeedStatus, data: FeedData[K] | undefined, error: unknown): void => {
      store.setState({ status, data, error }, true);
    };
    // Made again once the entry has loaded since it was made, at once where it already has.
    const again = (): void => {
      const entry = entries.state?.get(entryId);
      if (entry?.loaded === true && entry.loads > since) followed.renew();
    };
    const followed = renewed(connection, (current) => {
      since = entries.state?.get(entryId)?.loads ?? 0;
      return connection
        .subscribeMessage(
          (message) => {
            if (!current()) return;
            if ((message as { ended?: unknown } | null)?.ended === true) {
              forgetEntry(connection, entryId);
              set("ended", store.state?.data, undefined);
              again();
              return;
            }
            const text = JSON.stringify(message);
            remembered = false;
            if (text === sent && store.state?.status === "ready") return;
            sent = text;
            set("ready", PARSE[kind](message), undefined);
            const byKey = kept.get(connection) ?? new Map<string, Kept>();
            kept.set(connection, byKey);
            byKey.set(key, {
              state: store.state as FeedState<unknown>,
              sent: text,
              at: Date.now(),
            });
          },
          { type: `aula_connect/${NOUNS[kind]}/subscribe`, entry_id: entryId },
          { resubscribe: false },
        )
        .catch((error: unknown) => {
          // The connection's own loss is not the subscription's: it is made again once ready.
          if (current() && !isConnectionLost(error)) {
            kept.get(connection)?.delete(key);
            // What memory showed is not shown where the subscription is refused.
            set(refusedStatus(error), remembered ? undefined : store.state?.data, error);
            remembered = false;
            again();
          }
          return undefined;
        });
    });
    const unwatch = entries.subscribe(() => {
      if (store.state !== undefined && store.state.status !== "ready") again();
    });
    const byKey = retries.get(connection) ?? new Map<string, () => void>();
    retries.set(connection, byKey);
    byKey.set(key, followed.renew);
    followed.renew();
    return () => {
      unwatch();
      byKey.delete(key);
      return followed.stop();
    };
  });
}

/**
 * Makes the subscription of `kind` for the entry `entryId` again where Aula Connect refused it
 * with an error, as on a tap of **Refresh**; nothing where it stands otherwise.
 */
export function retryFeed(connection: HassConnection, entryId: string, kind: FeedKind): void {
  const state = feedCollection(connection, entryId, kind).state;
  if (state?.status === "error") retries.get(connection)?.get(feedKey(entryId, kind))?.();
}
