/**
 * The data every card on a page shares: one store per websocket connection lists the children
 * and holds one subscription per child for this week and next, whatever the number of cards and
 * previews that show the child, and one per child for other days a card browses to; the same for
 * the children's dates and their coming and going, where a card shows them. Data is kept in memory only, never in the browser's storage, as a
 * shared screen must not keep a child's data.
 *
 * @packageDocumentation
 */

import { isConnectionLost } from "home-assistant-js-websocket";

import {
  errorCode,
  ApiMismatch,
  checkApi,
  subscribeChildren,
  sendThrough,
  subscribeDays,
  subscribePlans,
  subscribeWeek,
  INSTITUTIONS_ZONE,
} from "./api.ts";
import { selectChildren } from "./children.ts";
import { addDays, localTime, startOfWeek } from "./dates.ts";
import { entriesCollection, type Entries } from "./feeds.ts";
import {
  DEFAULT_LIMITS,
  NO_NOTIFICATION_KINDS,
  type Limits,
  type NotificationKinds,
} from "./limits.ts";
import { rememberChildren, rememberSubjects } from "./memory.ts";
import {
  childKey,
  type CallWS,
  type ChangeGroups,
  type Child,
  type ChildKey,
  type Day,
  type DayRange,
  type DaysData,
  type HassConnection,
  type HomeAssistant,
  type PlansData,
  type Unsubscribe,
  type WeekData,
} from "./types.ts";

/** The days a store subscribes for: this week and next. */
export const RANGE_DAYS = 14;

/** How long a subscription no card wants is kept, for the editor's preview and view switches. */
export const LINGER_MS = 60_000;

/** The waits before each new listing while one fails or lacks a child; the last repeats. */
export const RETRY_DELAYS_MS: readonly number[] = [5_000, 15_000, 30_000, 60_000];

/** How long listings follow `RETRY_DELAYS_MS` before an error shows and missing children drop. */
export const RETRY_WINDOW_MS = 600_000;

/** The wait between listings once the window is over: they go on while a card watches. */
export const RETRY_SLOW_MS = 300_000;

/**
 * How long an unknown command waits before it shows, while there is nothing else to show:
 * Home Assistant answers so until the integration has loaded at a start.
 */
export const STARTING_MS = 30_000;

/** The key of a child's data for days beyond the range: `extraKey(childKey, days)`. */
export type ExtraKey = `${ChildKey}@${Day}/${Day}`;

/** Returns the key the data of a child's days beyond the range is held by. */
export function extraKey(key: ChildKey, days: DayRange): ExtraKey {
  return `${key}@${days.start}/${days.end}`;
}

/** How many days a child's dates are asked for beyond the range, where none of it after today is attended. */
export const FURTHER_DAYS = 21;

/** How many days before today a child's dates are read once, for the last date attended. */
export const EARLIER_DAYS = 21;

/** Returns the days before `today` a child's dates are read once for. */
export function earlierRange(today: Day): DayRange {
  return { start: addDays(today, -EARLIER_DAYS), end: today };
}

/**
 * The key of a child's dates: `daysKey(childKey)` for this week and next, and
 * `daysKey(childKey, days)` for other days.
 */
export type DaysKey = `${ChildKey}#days` | `${ChildKey}#days@${Day}/${Day}`;

/** Returns the key a child's dates are held by: for `days`, else this week and next. */
export function daysKey(key: ChildKey, days?: DayRange): DaysKey {
  return days ? `${key}#days@${days.start}/${days.end}` : `${key}#days`;
}

/**
 * The key of a child's coming and going: `plansKey(childKey)` for this week and next, and
 * `plansKey(childKey, days)` for other days.
 */
export type PlansKey = `${ChildKey}#plans` | `${ChildKey}#plans@${Day}/${Day}`;

/** Returns the key a child's coming and going is held by: for `days`, else this week and next. */
export function plansKey(key: ChildKey, days?: DayRange): PlansKey {
  return days ? `${key}#plans@${days.start}/${days.end}` : `${key}#plans`;
}

type Key = ChildKey | ExtraKey | DaysKey | PlansKey;

function childOf(key: Key): ChildKey {
  return key.replace(/[@#].*/, "") as ChildKey;
}

function isDays(key: Key): key is DaysKey {
  return key.includes("#days");
}

function isPlans(key: Key): key is PlansKey {
  return key.includes("#plans");
}

/** Returns the days a store subscribes for on `today`: from the Monday of its week, 14 days. */
export function rangeFor(today: Day): DayRange {
  const start = startOfWeek(today);
  return { start, end: addDays(start, RANGE_DAYS) };
}

/** The children Aula Connect lists. */
export interface ChildrenState {
  /** The children, once listed; a child listed before stays while listings are retried. */
  readonly list: readonly Child[] | undefined;
  /** Why the children could not be listed, when there is nothing to show or retries are over. */
  readonly error: unknown;
  /** Whether the store is listing the children again, as after an entry was reloaded. */
  readonly refreshing: boolean;
}

/** A child's data. */
export interface ChildData {
  /** The range last subscribed for. */
  readonly range: DayRange;
  /** The last data; its own `start` and `end` say which days it covers. */
  readonly data: WeekData | undefined;
  /** Why the subscription was refused. */
  readonly error: unknown;
  /** Whether the data is being renewed. */
  readonly stale: boolean;
}

/** What a store holds at one moment; a new one is made at every change. */
export interface StoreSnapshot {
  /** The days subscribed for. */
  readonly range: DayRange;
  /** The children. */
  readonly children: ChildrenState;
  /** Each child's data, by its key, and the data of other days by their `extraKey`. */
  readonly data: ReadonlyMap<ChildKey | ExtraKey, ChildData>;
  /** Each child's dates, by its `daysKey`, for the children a card wants them of. */
  readonly days: ReadonlyMap<DaysKey, DaysState>;
  /** Each child's coming and going, by its `plansKey`, for the children a card wants it of. */
  readonly plans: ReadonlyMap<PlansKey, PlansState>;
  /** Whether the connection to Home Assistant is up, as far as the store has been told. */
  readonly online: boolean;
  /** The change groups of each command, as Aula Connect last told them; none before it has. */
  readonly changeGroups: ChangeGroups;
  /** The time zone Aula Connect counts days in, which today is of. */
  readonly timeZone: string;
  /** The bounds Aula Connect holds requests to, as it last told them. */
  readonly limits: Limits;
  /** Each kind of what is unread, as Aula Connect last told it; none clearable before it has. */
  readonly notificationKinds: NotificationKinds;
}

/** A child's coming and going in a range. */
export interface PlansState {
  /** The range subscribed for. */
  readonly range: DayRange;
  /** The last data; undefined until it has come. */
  readonly data: PlansData | undefined;
  /** Why the subscription was refused. */
  readonly error: unknown;
  /** Whether the data is being renewed. */
  readonly stale: boolean;
  /** When the data last came, in milliseconds since the epoch; undefined until it has. */
  readonly received?: number;
}

/** A child's dates in a range. */
export interface DaysState {
  /** The range subscribed for. */
  readonly range: DayRange;
  /** The last data; undefined until it has come. */
  readonly data: DaysData | undefined;
  /** Why the subscription was refused. */
  readonly error: unknown;
  /** Whether the data is being renewed. */
  readonly stale: boolean;
}

/** What a card watches. */
export interface WatchOptions {
  /** The child ids the card shows; every child when empty. */
  readonly children: readonly number[];
  /** Days beyond the range the card also shows, for its children, at most 21. */
  readonly extra?: DayRange | undefined;
  /** Whether the card also shows the children's dates: this week and next, and its days beyond. */
  readonly days?: boolean;
  /** Whether the card also shows what the dates before today tell, read once. */
  readonly earlier?: boolean;
  /** Whether the card also shows the children's coming and going this week and next. */
  readonly plans?: boolean;
  /** Other days the card shows the children's coming and going of, each at most 21. */
  readonly planDays?: readonly DayRange[];
  /** Called, once per microtask at most, when the snapshot has changed. */
  readonly onChange: () => void;
}

interface Watcher {
  /** The child ids wanted; every child when empty. */
  readonly children: readonly number[];
  readonly extra: DayRange | undefined;
  readonly days: boolean;
  readonly earlier: boolean;
  readonly plans: boolean;
  readonly planDays: readonly DayRange[];
  readonly onChange: () => void;
}

interface Wanted {
  readonly child: Child;
  readonly range: DayRange;
  /** Whether it is read once, then let go of. */
  readonly once?: boolean;
}

interface Subscription {
  readonly range: DayRange;
  /** Whether it is for other days than the range, which it keeps when the range moves. */
  readonly extra: boolean;
  /** Whether it is ended once its first event has come, its data kept as it came. */
  readonly once: boolean;
  /** False once the subscription ended, was replaced or was lost: nothing of it counts then. */
  alive: boolean;
  /**
   * Whether it was refused in a way a new subscription may get past; it is made again only after
   * the children are listed again.
   */
  retry: boolean;
  unsubscribe: Promise<Unsubscribe | undefined>;
  linger: ReturnType<typeof setTimeout> | undefined;
}

function sameRange(a: DayRange, b: DayRange): boolean {
  return a.start === b.start && a.end === b.end;
}

/** The data of one websocket connection, shared by every card on the page. */
export class AulaStore {
  readonly #connection: HassConnection;
  #callWS: CallWS;
  #zone: string;
  #range: DayRange;
  readonly #watchers = new Set<Watcher>();
  readonly #subscriptions = new Map<Key, Subscription>();
  readonly #data = new Map<ChildKey | ExtraKey, ChildData>();
  readonly #days = new Map<DaysKey, DaysState>();
  readonly #plans = new Map<PlansKey, PlansState>();
  #list: Child[] | undefined;
  #listError: unknown;
  #refreshing = false;
  /** Whether the list was confirmed since the connection or a subscription was last lost. */
  #listed = true;
  /** Whether the last listing failed. */
  #listFailed = false;
  /** Children an earlier listing had and the last lacks: kept for the window, awaited after it. */
  readonly #missing = new Map<ChildKey, Child>();
  /** Children whose subscription was refused, until data comes for them. */
  readonly #refused = new Set<Key>();
  /** Counts listings, so that the answer of one replaced by a newer is ignored. */
  #listing = 0;
  /** When the listings began to retry, for the window. */
  #retryStart: number | undefined;
  #retries = 0;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #attached = false;
  /** Stops following Aula Connect's entries. */
  #unwatchEntries: (() => void) | undefined;
  /** How many times each entry had become loaded at the last listing. */
  #loads = new Map<string, number>();
  /** Whether the last listing was made before the entries were known. */
  #loadsUnknown = false;
  /** The subscription to the children, while one is made or holds. */
  #childSubscription: Promise<Unsubscribe | undefined> | undefined;
  /** The children it last sent; undefined until it has sent. */
  #latest: Child[] | undefined;
  #snapshotCache: StoreSnapshot | undefined;
  #notifying = false;
  #listQueued = false;
  #online = true;
  #changeGroups: ChangeGroups = {};
  #limits: Limits = DEFAULT_LIMITS;
  #notificationKinds: NotificationKinds = NO_NOTIFICATION_KINDS;

  /**
   * Makes the store of `connection`, sending commands with `callWS` and keeping days in the time
   * zone Aula Connect counts them in.
   */
  constructor(connection: HassConnection, callWS: CallWS) {
    this.#connection = connection;
    this.#callWS = callWS;
    this.#zone = INSTITUTIONS_ZONE;
    this.#range = rangeFor(localTime(new Date(), this.#zone).day);
  }

  /** What the store holds now; the same object until something changes. */
  get snapshot(): StoreSnapshot {
    this.#snapshotCache ??= {
      range: this.#range,
      children: { list: this.#list, error: this.#listError, refreshing: this.#refreshing },
      data: new Map(this.#data),
      days: new Map(this.#days),
      plans: new Map(this.#plans),
      online: this.#online,
      changeGroups: this.#changeGroups,
      timeZone: this.#zone,
      limits: this.#limits,
      notificationKinds: this.#notificationKinds,
    };
    return this.#snapshotCache;
  }

  /** Takes the newest `callWS`. */
  configure(callWS: CallWS): void {
    this.#callWS = callWS;
  }

  /**
   * Lists the children again now, as on a tap of **Try again**: a subscription that was refused
   * is made again once they are.
   */
  relist(): void {
    this.#listChildren();
  }

  /** Moves the range to this week and next as of `now`, subscribing anew when it changed. */
  touch(now: Date): void {
    const range = rangeFor(localTime(now, this.#zone).day);
    if (sameRange(range, this.#range)) return;
    this.#range = range;
    this.#changed();
    this.#reconcile();
  }

  /**
   * Watches the children a card shows, and the days beyond the range it shows, until the returned
   * function is called. The first watcher of an idle store lists the children; a subscription
   * outlives its last watcher by `LINGER_MS`, so a card made again at once finds its data.
   */
  watch(options: WatchOptions): () => void {
    return this.#add({
      children: [...options.children],
      extra: options.extra,
      days: options.days ?? false,
      earlier: options.earlier ?? false,
      plans: options.plans ?? false,
      planDays: options.planDays ?? [],
      onChange: options.onChange,
    });
  }

  #add(watcher: Watcher): () => void {
    const idle = this.#idle();
    this.#watchers.add(watcher);
    if (idle) {
      this.#attach();
      this.touch(new Date());
      // Listed again on waking: the integration may have been reloaded while nothing watched.
      this.#listChildren();
    } else this.#retry();
    this.#reconcile();
    let watching = true;
    return () => {
      if (!watching) return;
      watching = false;
      this.#watchers.delete(watcher);
      this.#reconcile();
    };
  }

  #idle(): boolean {
    return this.#watchers.size === 0 && this.#subscriptions.size === 0;
  }

  #changed(): void {
    this.#snapshotCache = undefined;
    if (this.#notifying) return;
    this.#notifying = true;
    queueMicrotask(() => {
      this.#notifying = false;
      for (const watcher of [...this.#watchers]) watcher.onChange();
    });
  }

  #attach(): void {
    if (this.#attached) return;
    this.#attached = true;
    // The connection may have come back while nothing listened to it.
    this.#online = this.#connection.connected !== false;
    this.#connection.addEventListener("ready", this.#onReady);
    this.#connection.addEventListener("disconnected", this.#onDisconnected);
    this.#unwatchEntries = entriesCollection(this.#connection).subscribe(this.#onEntries);
  }

  #detach(): void {
    this.#attached = false;
    this.#connection.removeEventListener("ready", this.#onReady);
    this.#connection.removeEventListener("disconnected", this.#onDisconnected);
    this.#unwatchEntries?.();
    this.#unwatchEntries = undefined;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = undefined;
    this.#stopRetrying();
    this.#listing++;
    this.#dropChildren();
  }

  /** Ends the subscription to the children, as one that is lost or no longer needed. */
  #dropChildren(): void {
    const subscription = this.#childSubscription;
    this.#childSubscription = undefined;
    this.#latest = undefined;
    // An unsubscribe that fails, or of a subscription that was never made, changes nothing.
    void subscription?.then((unsubscribe) => unsubscribe?.()).catch(() => undefined);
  }

  // Home Assistant drops every subscription of a lost connection; they are made again once the
  // children are listed again, as the integration may have been reloaded meanwhile.
  readonly #onReady = (): void => {
    this.#online = true;
    this.#changed();
    this.#listChildren();
  };

  // An entry loaded anew, as after a reload or at a start, may have other children: they are listed
  // again, and their subscriptions made anew.
  readonly #onEntries = (entries: Entries): void => {
    const loads = new Map([...entries].map(([id, entry]) => [id, entry.loads]));
    // Listed before the entries were known, the listing stands for them as they were first told.
    if (this.#loadsUnknown) {
      this.#loadsUnknown = false;
      this.#loads = loads;
      return;
    }
    if ([...loads].some(([id, count]) => count > (this.#loads.get(id) ?? 0))) this.#listChildren();
  };

  readonly #onDisconnected = (): void => {
    this.#online = false;
    this.#changed();
    for (const [key, subscription] of this.#subscriptions) {
      subscription.alive = false;
      clearTimeout(subscription.linger);
      this.#markStale(key);
    }
    this.#subscriptions.clear();
    // Home Assistant drops the subscription to the children with the connection.
    this.#childSubscription = undefined;
    this.#latest = undefined;
    this.#listed = false;
    if (this.#idle()) this.#detach();
  };

  #markStale(key: Key): void {
    if (isDays(key)) {
      const days = this.#days.get(key);
      if (!days || days.stale) return;
      this.#days.set(key, { ...days, stale: true });
      this.#changed();
      return;
    }
    if (isPlans(key)) {
      const plans = this.#plans.get(key);
      if (!plans || plans.stale) return;
      this.#plans.set(key, { ...plans, stale: true });
      this.#changed();
      return;
    }
    const current = this.#data.get(key);
    if (!current || current.stale) return;
    this.#data.set(key, { ...current, stale: true });
    this.#changed();
  }

  #wanted(): Map<Key, Wanted> {
    const result = new Map<Key, Wanted>();
    if (!this.#list) return result;
    for (const watcher of this.#watchers) {
      for (const child of selectChildren(this.#list, watcher.children).shown) {
        const key = childKey(child);
        result.set(key, { child, range: this.#range });
        if (watcher.days) this.#wantDays(result, child, watcher);
        if (watcher.plans) result.set(plansKey(key), { child, range: this.#range });
        for (const days of watcher.planDays)
          result.set(plansKey(key, days), { child, range: days });
        if (watcher.extra)
          result.set(extraKey(key, watcher.extra), { child, range: watcher.extra });
      }
    }
    return result;
  }

  /**
   * Adds a child's dates to what is wanted: the range; the end of a break of its from today on
   * that ends beyond it, else the days beyond it, where none of it after today is attended; the
   * watcher's days beyond the range; and the days before today, where the watcher asks for them or
   * the range holds none of them attended, until they are read once.
   */
  #wantDays(result: Map<Key, Wanted>, child: Child, watcher: Watcher): void {
    const key = childKey(child);
    result.set(daysKey(key), { child, range: this.#range });
    const today = localTime(new Date(), this.#zone).day;
    const held = this.#days.get(daysKey(key))?.data?.days;
    // Aula Connect follows a break to its end, so that the date it ends on is all there is to ask.
    const end = held
      ?.map((day) =>
        day.date >= today && day.days_off?.weekend === false ? day.days_off.end : null,
      )
      .find((day) => day !== null && day >= this.#range.end);
    if (end != null) {
      const after = { start: end, end: addDays(end, 1) };
      result.set(daysKey(key, after), { child, range: after });
    } else if (held?.every((day) => day.date <= today || day.attends !== true) === true) {
      // Asked before today is over, so that the next date attended is held once it is.
      const further = { start: this.#range.end, end: addDays(this.#range.end, FURTHER_DAYS) };
      result.set(daysKey(key, further), { child, range: further });
    }
    if (watcher.extra) result.set(daysKey(key, watcher.extra), { child, range: watcher.extra });
    const earlier = earlierRange(today);
    const behind = held?.some((day) => day.date < today && day.attends === true) === false;
    if ((watcher.earlier || behind) && this.#days.get(daysKey(key, earlier))?.data === undefined)
      result.set(daysKey(key, earlier), { child, range: earlier, once: true });
  }

  /** Brings the subscriptions in line with what the watchers want and the range. */
  #reconcile(): void {
    const wanted = this.#wanted();
    for (const [key, { child, range, once = false }] of wanted) {
      const current = this.#subscriptions.get(key);
      if (current && sameRange(current.range, range)) {
        clearTimeout(current.linger);
        current.linger = undefined;
        continue;
      }
      if (current) this.#end(key, current);
      if (this.#listed && !this.#missing.has(childOf(key)))
        this.#subscribe(key, child, range, once);
    }
    for (const [key, subscription] of this.#subscriptions) {
      if (wanted.has(key)) continue;
      if (!subscription.extra && !sameRange(subscription.range, this.#range))
        this.#end(key, subscription);
      else
        subscription.linger ??= setTimeout(() => {
          this.#end(key, subscription);
          if (this.#idle()) this.#detach();
        }, LINGER_MS);
    }
    if (this.#idle()) this.#detach();
  }

  #subscribe(key: Key, child: Child, range: DayRange, once: boolean): void {
    const subscription: Subscription = {
      range,
      extra: key.includes("@"),
      once,
      alive: true,
      retry: false,
      unsubscribe: Promise.resolve(undefined),
      linger: undefined,
    };
    this.#subscriptions.set(key, subscription);
    this.#markStale(key);
    if (isDays(key)) {
      this.#subscribeDays(key, child, range, subscription);
      return;
    }
    if (isPlans(key)) {
      this.#subscribePlans(key, child, range, subscription);
      return;
    }
    subscription.unsubscribe = subscribeWeek(
      this.#connection,
      child,
      range,
      (data) => {
        if (!subscription.alive) return;
        rememberSubjects((data.lessons ?? []).map((lesson) => lesson.title));
        this.#data.set(key, { range, data, error: undefined, stale: false });
        this.#changed();
        if (this.#refused.delete(key)) this.#retry();
      },
      () => {
        this.#ended(key, subscription);
      },
    ).catch((error: unknown) => {
      if (subscription.alive) {
        subscription.alive = false;
        subscription.retry = true;
        const current = this.#data.get(key);
        this.#data.set(key, {
          range,
          data: current?.data,
          error,
          stale: current?.data !== undefined,
        });
        this.#refused.add(key);
        this.#changed();
        // A refused subscription is made again after the next listing.
        this.#retry();
      }
      return undefined;
    });
  }

  #subscribeDays(key: DaysKey, child: Child, range: DayRange, subscription: Subscription): void {
    subscription.unsubscribe = subscribeDays(
      this.#connection,
      child,
      range,
      (data) => {
        if (!subscription.alive) return;
        this.#days.set(key, { range, data, error: undefined, stale: false });
        this.#changed();
        if (this.#refused.delete(key)) this.#retry();
        // Read once, the days before today are let go of: a past range keeps Aula read.
        if (subscription.once) this.#end(key, subscription);
        // Where none of the range is attended, the days beyond it are asked for.
        this.#reconcile();
      },
      () => {
        this.#ended(key, subscription);
      },
    ).catch((error: unknown) => {
      if (subscription.alive) {
        subscription.alive = false;
        subscription.retry = true;
        const current = this.#days.get(key);
        this.#days.set(key, {
          range,
          data: current?.data,
          error,
          stale: current?.data !== undefined,
        });
        this.#changed();
        this.#refused.add(key);
        this.#retry();
      }
      return undefined;
    });
  }

  #subscribePlans(key: PlansKey, child: Child, range: DayRange, subscription: Subscription): void {
    subscription.unsubscribe = subscribePlans(
      this.#connection,
      child,
      range,
      (data) => {
        if (!subscription.alive) return;
        this.#plans.set(key, { range, data, error: undefined, stale: false, received: Date.now() });
        this.#changed();
        if (this.#refused.delete(key)) this.#retry();
      },
      () => {
        this.#ended(key, subscription);
      },
    ).catch((error: unknown) => {
      if (subscription.alive) {
        subscription.alive = false;
        subscription.retry = true;
        const current = this.#plans.get(key);
        this.#plans.set(key, {
          ...current,
          range,
          data: current?.data,
          error,
          stale: current?.data !== undefined,
        });
        this.#changed();
        this.#refused.add(key);
        this.#retry();
      }
      return undefined;
    });
  }

  #end(key: Key, subscription: Subscription): void {
    subscription.alive = false;
    clearTimeout(subscription.linger);
    subscription.linger = undefined;
    this.#subscriptions.delete(key);
    // An unsubscribe that fails, or of a subscription that was never made, changes nothing.
    void subscription.unsubscribe.then((unsubscribe) => unsubscribe?.()).catch(() => undefined);
    if (!subscription.once) this.#markStale(key);
  }

  // The integration ends a subscription when its entry is unloaded, and when the child's device is
  // disabled, which Home Assistant reloads no entry for: the children are listed again at once.
  #ended(key: Key, subscription: Subscription): void {
    if (!subscription.alive) return;
    this.#end(key, subscription);
    this.#refreshing = true;
    this.#listed = false;
    this.#changed();
    this.#listSoon();
  }

  // The subscriptions of an entry end together: they are listed for once, where a card still watches.
  #listSoon(): void {
    if (this.#listQueued) return;
    this.#listQueued = true;
    queueMicrotask(() => {
      this.#listQueued = false;
      if (this.#watchers.size > 0) this.#listChildren();
      else if (this.#idle()) this.#detach();
    });
  }

  #listChildren(): void {
    const entries = entriesCollection(this.#connection).state;
    this.#loadsUnknown = entries === undefined;
    this.#loads = new Map([...(entries ?? [])].map(([id, entry]) => [id, entry.loads]));
    clearTimeout(this.#retryTimer);
    this.#retryTimer = undefined;
    // The subscription sends each change of the children by itself: a listing while it holds
    // takes its last list again, so that what was refused is made again; one on its way answers
    // for this listing too.
    if (this.#childSubscription !== undefined) {
      const latest = this.#latest;
      if (latest === undefined) return;
      const listing = ++this.#listing;
      void Promise.resolve().then(() => {
        if (listing === this.#listing) this.#onListed(latest);
      });
      return;
    }
    this.#listing++;
    const subscription: Promise<Unsubscribe | undefined> = checkApi(this.#callWS)
      .then(({ changeGroups, timeZone, limits, notificationKinds }) => {
        // A listing a newer one replaced while the API was asked subscribes to nothing.
        if (this.#childSubscription !== subscription) return undefined;
        // Told before the children are listed, so that every window has them once it shows.
        this.#changeGroups = changeGroups;
        this.#limits = limits;
        this.#notificationKinds = notificationKinds;
        if (timeZone !== this.#zone) {
          this.#zone = timeZone;
          this.touch(new Date());
        }
        return subscribeChildren(this.#connection, (children) => {
          if (this.#childSubscription !== subscription) return;
          this.#latest = children;
          this.#listing++;
          this.#onListed(children);
        });
      })
      .catch((error: unknown) => {
        // Only the subscription that holds says the children could not be listed: one dropped
        // meanwhile was replaced, or let go with the connection.
        if (this.#childSubscription === subscription) {
          this.#childSubscription = undefined;
          this.#onListFailed(error);
        }
        return undefined;
      });
    this.#childSubscription = subscription;
  }

  /** Tells whether a card wants a child id the list lacks, as an entry not loaded yet has. */
  #lacking(list: readonly Child[]): boolean {
    return [...this.#watchers].some(
      (watcher) => selectChildren(list, watcher.children).missing.length > 0,
    );
  }

  /**
   * Tells whether something a card waits for is missing: the last listing failed, lacked a child
   * listed before or one a card names, or listed none, or a wanted child's subscription was
   * refused.
   */
  #unresolved(): boolean {
    const list = this.#list ?? [];
    if (this.#listFailed || this.#missing.size > 0 || list.length === 0 || this.#lacking(list))
      return true;
    const wanted = this.#wanted();
    return [...this.#refused].some((key) => wanted.has(key));
  }

  /** Returns how long listings have been retried, counting from the first retry. */
  #retrying(): number {
    const now = Date.now();
    this.#retryStart ??= now;
    return now - this.#retryStart;
  }

  /** Tells whether the window is open; it opens when listings begin to retry. */
  #inWindow(): boolean {
    return this.#retrying() < RETRY_WINDOW_MS;
  }

  // While a card watches, a listing follows until nothing is missing: quickly for the window,
  // then every few minutes, as an entry can load long after Home Assistant has started.
  #retry(): void {
    if (this.#watchers.size === 0 || !this.#unresolved()) {
      clearTimeout(this.#retryTimer);
      this.#retryTimer = undefined;
      this.#stopRetrying();
      return;
    }
    if (this.#retryTimer !== undefined) return;
    const delay = this.#inWindow()
      ? RETRY_DELAYS_MS[Math.min(this.#retries, RETRY_DELAYS_MS.length - 1)]
      : RETRY_SLOW_MS;
    this.#retries++;
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = undefined;
      this.#listChildren();
    }, delay);
  }

  #stopRetrying(): void {
    this.#retryStart = undefined;
    this.#retries = 0;
  }

  // While Home Assistant starts, the integration answers with an empty list until its entry has
  // loaded, and an entry being reloaded lacks its children until it is back: a listing that
  // lacks a child listed before or named by a card, or that lists none, is retried, keeping what
  // was shown.
  #onListed(children: Child[]): void {
    rememberChildren(children);
    const keys = new Set(children.map(childKey));
    const before = [...(this.#list ?? []), ...this.#missing.values()];
    this.#listed = true;
    this.#listFailed = false;
    this.#listError = undefined;
    // A refused subscription is made again; its linger must not end the one made in its place.
    for (const [key, subscription] of this.#subscriptions) {
      if (!subscription.retry) continue;
      clearTimeout(subscription.linger);
      this.#subscriptions.delete(key);
    }
    this.#missing.clear();
    // A loaded entry that lists a child no more has left it out, as for its disabled device; one
    // not loaded is waited for, as while it is reloaded.
    const entries = entriesCollection(this.#connection).state;
    for (const child of before) {
      if (!keys.has(childKey(child)) && entries?.get(child.entry_id)?.loaded !== true)
        this.#missing.set(childKey(child), child);
    }
    if (
      (this.#missing.size > 0 || children.length === 0 || this.#lacking(children)) &&
      this.#inWindow()
    ) {
      const kept = (this.#list ?? []).filter(
        (child) => keys.has(childKey(child)) || this.#missing.has(childKey(child)),
      );
      const known = new Set(kept.map(childKey));
      this.#list = [...kept, ...children.filter((child) => !known.has(childKey(child)))];
      this.#refreshing = true;
    } else {
      this.#list = children;
      this.#refreshing = false;
      for (const key of [...this.#data.keys()]) if (!keys.has(childOf(key))) this.#data.delete(key);
      for (const key of [...this.#days.keys()]) if (!keys.has(childOf(key))) this.#days.delete(key);
      for (const key of [...this.#plans.keys()])
        if (!keys.has(childOf(key))) this.#plans.delete(key);
    }
    this.#changed();
    this.#reconcile();
    this.#retry();
  }

  #onListFailed(error: unknown): void {
    // Lost with the connection, the children are listed again once it is back.
    if (isConnectionLost(error)) return;
    this.#listFailed = true;
    // Aula Connect speaks another API: nothing it lists can be shown, only which side to update.
    if (error instanceof ApiMismatch) this.#list = undefined;
    const inWindow = this.#inWindow();
    if (this.#list === undefined) {
      const starting = errorCode(error) === "unknown_command" && this.#retrying() < STARTING_MS;
      this.#listError = starting ? undefined : error;
      this.#refreshing = false;
    } else if (inWindow) {
      this.#listError = undefined;
      this.#refreshing = true;
    } else {
      this.#listError = error;
      this.#refreshing = false;
      this.#list = this.#list.filter((child) => !this.#missing.has(childKey(child)));
    }
    this.#changed();
    this.#retry();
  }
}

const stores = new WeakMap<HassConnection, AulaStore>();

/** Returns the store of `hass`'s connection, made on first use, configured with `hass`'s `callWS`. */
export function storeFor(hass: HomeAssistant): AulaStore {
  const callWS = sendThrough(hass);
  let store = stores.get(hass.connection);
  if (store) store.configure(callWS);
  else {
    store = new AulaStore(hass.connection, callWS);
    stores.set(hass.connection, store);
  }
  return store;
}
