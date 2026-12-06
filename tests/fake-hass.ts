/**
 * A fake `hass` with a fake websocket connection, for testing the card without Home Assistant.
 *
 * @packageDocumentation
 */

import { vi } from "vitest";

import type { Child, ConnectionEvent, HomeAssistant, Unsubscribe } from "../src/core/types.ts";

/** A subscription the card made. */
export interface FakeSubscription {
  /** The message subscribed with. */
  message: Record<string, unknown>;
  /** The options subscribed with. */
  options: { resubscribe?: boolean } | undefined;
  /** Sends the card an event. */
  callback: (message: unknown) => void;
  /** Ends the subscription. */
  unsubscribe: ReturnType<typeof vi.fn<Unsubscribe>>;
}

/** A websocket connection that records subscriptions and can send events and connection states. */
export class FakeConnection {
  /** Every subscription made, in order, but those to `config_entries/subscribe`. */
  readonly subscriptions: FakeSubscription[] = [];
  /** Every subscription to `config_entries/subscribe`, in order. */
  readonly entryFollowers: FakeSubscription[] = [];
  /** The listeners of each connection event; one added twice is called twice, as Home Assistant's. */
  readonly listeners = new Map<ConnectionEvent, (() => void)[]>();
  /** The error the next subscriptions are refused with, if any. */
  refuse: unknown = undefined;
  /** Answers each subscription, after a microtask, with what this gives for its message, if anything. */
  respond: ((message: Record<string, unknown>) => unknown) | undefined = undefined;
  /**
   * Answers the subscriptions of their type, before `respond`, after a microtask with what they
   * give; one that throws refuses the subscription with what it threw.
   */
  feeds: Readonly<Record<string, (message: Record<string, unknown>) => unknown>> = {};
  /**
   * The entries `config_entries/subscribe` lists, each loaded unless told otherwise; undefined
   * lists none, as before Home Assistant has answered.
   */
  entries: readonly { entry_id: string; domain?: string; state?: string }[] | undefined = [];

  /** Records a subscription, or refuses it with `refuse`. */
  subscribeMessage(
    callback: (message: unknown) => void,
    message: Record<string, unknown>,
    options?: { resubscribe?: boolean },
  ): Promise<Unsubscribe> {
    if (this.refuse !== undefined) return rejectedWith(this.refuse);
    const feed = this.feeds[String(message.type)];
    let answer: unknown;
    try {
      answer = feed?.(message);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const unsubscribe = vi.fn<Unsubscribe>(() => Promise.resolve());
    if (message.type === "config_entries/subscribe") {
      this.entryFollowers.push({ message, options, callback, unsubscribe });
      const listed = this.entries?.map((entry) => ({
        type: null,
        entry: { domain: "aula_connect", state: "loaded", ...entry },
      }));
      queueMicrotask(() => {
        if (listed) callback(listed);
      });
      return Promise.resolve(unsubscribe);
    }
    this.subscriptions.push({ message, options, callback, unsubscribe });
    if (feed) {
      queueMicrotask(() => {
        if (answer !== undefined) callback(answer);
      });
      return Promise.resolve(unsubscribe);
    }
    const respond = this.respond;
    if (respond) {
      queueMicrotask(() => {
        const answer = respond(message);
        if (answer !== undefined) callback(answer);
      });
    }
    return Promise.resolve(unsubscribe);
  }

  /** Adds a listener of a connection event. */
  addEventListener(event: ConnectionEvent, callback: () => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), callback]);
  }

  /** Removes a listener of a connection event. */
  removeEventListener(event: ConnectionEvent, callback: () => void): void {
    const list = this.listeners.get(event) ?? [];
    const index = list.indexOf(callback);
    if (index >= 0) list.splice(index, 1);
  }

  /** Whether the socket is open, as Home Assistant's connection tells it. */
  connected = true;

  /** Calls the listeners of a connection event, the socket open or closed as it says. */
  emit(event: ConnectionEvent): void {
    this.connected = event === "ready";
    for (const callback of [...(this.listeners.get(event) ?? [])]) callback();
  }

  /** Returns the last subscription of a type. */
  last(type: string): FakeSubscription {
    return present(
      [...this.entryFollowers, ...this.subscriptions].findLast(
        (item) => item.message.type === type,
      ),
    );
  }

  /** Tells every follower of `config_entries/subscribe` that an entry of Aula Connect changed. */
  entryChanged(entryId: string, state: string, type: string | null = "updated"): void {
    for (const follower of this.entryFollowers) {
      follower.callback([{ type, entry: { entry_id: entryId, domain: "aula_connect", state } }]);
    }
  }

  /** Tells every follower that an entry of Aula Connect was reloaded. */
  reloaded(entryId: string): void {
    this.entryChanged(entryId, "not_loaded");
    this.entryChanged(entryId, "loaded");
  }

  /** The subscriptions not yet ended. */
  get active(): FakeSubscription[] {
    return this.subscriptions.filter((item) => item.unsubscribe.mock.calls.length === 0);
  }
}

/** Options of a fake `hass`. */
export interface FakeHassOptions {
  /** The language, Danish by default. */
  language?: string;
  /** The children `aula_connect/children` lists. */
  children?: Child[];
  /** The error `aula_connect/children` is refused with, if any. */
  childrenError?: Error;
  /** The connection; a new one by default. */
  connection?: FakeConnection;
  /**
   * Display preferences besides the defaults; Home Assistant also gives the user's first weekday,
   * which the card does not use.
   */
  locale?: Partial<HomeAssistant["locale"]> & { first_weekday?: string };
  /** Home Assistant's time zone, Copenhagen's by default. */
  timeZone?: string;
  /** What `aula_connect/event` answers, by the event's id; any other id is not found. */
  events?: Readonly<Record<number, unknown>>;
  /**
   * What other commands answer, by their type; a function may also throw or reject.
   * `aula_connect/sick/check` finds the child, not reported sick, unless told otherwise.
   */
  commands?: Readonly<Record<string, (message: Record<string, unknown>) => unknown>>;
  /** Home Assistant's entities' states, by entity id. */
  states?: HomeAssistant["states"];
}

/** A fake `hass`, its connection and its `callWS`. */
export type FakeHass = HomeAssistant & {
  connection: FakeConnection;
  callWS: ReturnType<typeof vi.fn<(message: Record<string, unknown>) => Promise<unknown>>>;
};

/** Returns a fake `hass` in Danish with times in Copenhagen's time zone unless told otherwise. */
export function fakeHass(options: FakeHassOptions = {}): FakeHass {
  const language = options.language ?? "da";
  const connection = options.connection ?? new FakeConnection();
  connection.feeds = Object.fromEntries(
    Object.entries(options.commands ?? {}).filter(([type]) => type.endsWith("/subscribe")),
  );
  connection.entries = [...new Set((options.children ?? []).map((child) => child.entry_id))].map(
    (id) => ({ entry_id: id }),
  );
  const answer = vi.fn((message: Record<string, unknown>): Promise<unknown> => {
    if (message.type === "aula_connect/event") {
      const event = options.events?.[Number(message.event_id)];
      return event === undefined
        ? Promise.reject(wsError("not_found", "Event not found"))
        : Promise.resolve(event);
    }
    const command = options.commands?.[String(message.type)];
    if (command) {
      try {
        return Promise.resolve(command(message));
      } catch (error) {
        return error instanceof Error ? Promise.reject(error) : rejectedWith(error);
      }
    }
    if (message.type === "aula_connect/sick/check")
      return Promise.resolve(sickCheck(connection, message));
    if (message.type !== "aula_connect/children") {
      return Promise.reject(new Error("unexpected command"));
    }
    if (options.childrenError !== undefined) {
      return Promise.reject(options.childrenError);
    }
    return Promise.resolve({ children: options.children ?? [] });
  });
  // Home Assistant's connection writes the command's id into the very message it is handed; the
  // mock records, and answers, the message as it was handed.
  let commandId = 0;
  const callWS = new Proxy(answer, {
    apply(target, self, [message]: [Record<string, unknown>]) {
      const handed = { ...message };
      commandId += 1;
      message.id = commandId;
      return Reflect.apply(target, self, [handed]);
    },
  });
  return {
    language,
    locale: {
      language,
      time_format: "language",
      time_zone: "server",
      ...options.locale,
    },
    config: { time_zone: options.timeZone ?? "Europe/Copenhagen" },
    connection,
    callWS,
    ...(options.states === undefined ? {} : { states: options.states }),
  } as FakeHass;
}

/**
 * Answers `aula_connect/sick/check` as for a child the route knows and has not reported sick
 * today, along the route the child's day gives, or Aula's.
 */
function sickCheck(connection: FakeConnection, message: Record<string, unknown>): unknown {
  const day = connection.respond?.({
    type: "aula_connect/today/subscribe",
    entry_id: message.entry_id,
    child_id: message.child_id,
  }) as { sick?: { route?: unknown } } | undefined;
  return {
    route: day?.sick?.route ?? "aula",
    child_found: true,
    same_institution: true,
    sick_today: false,
    would_send: null,
  };
}

/**
 * What Home Assistant's connection rejects a command lost with the connection with: the command's
 * whole error result, a plain object, no `Error`.
 */
export function lostCommand(): unknown {
  return { type: "result", success: false, error: { code: 3, message: "Connection lost" } };
}

/** Returns a promise rejected with `error` as it is, as Home Assistant rejects a command. */
export function rejectedWith(error: unknown): Promise<never> {
  return Promise.resolve().then(() => {
    throw error;
  });
}

/**
 * Returns an error as Home Assistant's websocket API rejects a command with: it gives a plain
 * object with a code and a message, made an Error here only to be thrown.
 */
export function wsError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

/** Lets pending promises, and the card's updates they cause, run; timers may be fake. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

/** Returns a value that a test knows is there, failing the test when it is not. */
export function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("expected a value");
  return value;
}
