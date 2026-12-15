/**
 * A fake `hass` with a fake websocket connection, for testing the card without Home Assistant.
 *
 * @packageDocumentation
 */

import { vi } from "vitest";

import type {
  Child,
  ConnectionEvent,
  HomeAssistant,
  ListedChange,
  PlanRepeat,
  Unsubscribe,
} from "../src/core/types.ts";
import { listed } from "./fixtures/listed.ts";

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

  /** What Aula Connect lists to the user as not settled, as the fake keeps it. */
  unsettled: ListedChange[] = [];

  /** Sends what is listed as not settled to every subscription of it. */
  listUnsettled(): void {
    for (const each of this.subscriptions)
      if (each.message.type === "aula_connect/unsettled/subscribe")
        each.callback({ changes: this.unsettled });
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
   * `aula_connect/sick/check` finds the child, not reported sick, and `aula_connect/pack/preview`
   * tells nothing of any child, unless told otherwise.
   */
  commands?: Readonly<Record<string, (message: Record<string, unknown>) => unknown>>;
  /** Home Assistant's entities' states, by entity id. */
  states?: HomeAssistant["states"];
}

/** A fake `hass`, its connection and its `callWS`. */
export type FakeHass = HomeAssistant & {
  connection: FakeConnection;
  callWS: ReturnType<typeof vi.fn<(message: Record<string, unknown>) => Promise<unknown>>>;
  /** The key of the tap each change was sent with, which `callWS` records without, in order. */
  requests: { readonly type: unknown; readonly request: unknown }[];
};

// The commands whose `request` is their own, rather than the key of the tap that sends a change.
const OWN_REQUEST = new Set(["aula_connect/request", "aula_connect/pack/changes/add"]);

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
  // The tap's key of the change being answered, and whether a lost answer lists it.
  let keyedBy: { request: unknown; listsLost: boolean } | undefined;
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
        const result = command(message);
        if (message.type === "aula_connect/check" && "unsettled_id" in message)
          checkedListed(connection, message, result);
        const keyed = keyedBy;
        // A command answered later lists what it failed with as one answered at once does.
        return keyed === undefined || !(result instanceof Promise)
          ? Promise.resolve(result)
          : result.catch((error: unknown) => {
              heldListed(connection, message, keyed.request, error, keyed.listsLost);
              throw error;
            });
      } catch (error) {
        if (keyedBy !== undefined)
          heldListed(connection, message, keyedBy.request, error, keyedBy.listsLost);
        return error instanceof Error ? Promise.reject(error) : rejectedWith(error);
      }
    }
    if (message.type === "aula_connect/sick/check")
      return Promise.resolve(sickCheck(connection, message));
    if (message.type === "aula_connect/pack/preview") return Promise.resolve({ children: [] });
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
  const requests: FakeHass["requests"] = [];
  const callWS = new Proxy(answer, {
    apply(target, self, [message]: [Record<string, unknown>]) {
      const { request, ...rest } = message;
      const keyed = request !== undefined && !OWN_REQUEST.has(String(message.type));
      if (keyed) requests.push({ type: message.type, request });
      const handed = keyed ? rest : { ...message };
      commandId += 1;
      message.id = commandId;
      const asks = options.commands?.["aula_connect/request"] !== undefined;
      if (message.type === "aula_connect/request") {
        const { age } = message;
        // Aula Connect's schema requires the tap's age, in seconds, not below nothing.
        if (typeof age !== "number" || age < 0)
          return rejectedWith(wsError("invalid_format", "required key not provided @ data['age']"));
        if (!asks) return Promise.resolve(asked(connection, requests, message.request, age));
      }
      keyedBy = keyed ? { request, listsLost: !asks } : undefined;
      try {
        return Reflect.apply<unknown, [Record<string, unknown>], Promise<unknown>>(target, self, [
          handed,
        ]);
      } finally {
        keyedBy = undefined;
      }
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
    requests,
    ...(options.states === undefined ? {} : { states: options.states }),
  } as FakeHass;
}

// The listed change a refusal names, if any: its own, where it cannot be seen whether it went.
function namedHeld(error: unknown): string | undefined {
  const named = (error as { translation_placeholders?: Record<string, unknown> } | null)
    ?.translation_placeholders;
  return typeof named?.unsettled_id === "string" ? named.unsettled_id : undefined;
}

// What a listed change of Coming and going is about, and whom it names, as Aula Connect tells them: a
// plan's days, its series' to its end, and how it repeats, a series deleted as the fixtures' are,
// weekly; a name's add by the name. A name's delete names none here,
// as Aula Connect reads it from the plans.
function toldOf(message: Record<string, unknown>): Pick<ListedChange, "about" | "title"> {
  const day = typeof message.date === "string" ? message.date : null;
  const to = typeof message.repeat_to === "string" ? message.repeat_to : null;
  switch (message.type) {
    case "aula_connect/plan/save":
      return {
        about: {
          from: day,
          to: message.repeat === "never" ? day : to,
          repeat: message.repeat as PlanRepeat,
        },
        title: null,
      };
    case "aula_connect/plan/delete_repeat":
      return { about: { from: day, to: null, repeat: "weekly" }, title: null };
    case "aula_connect/pickup/add":
      return { about: { from: null, to: null }, title: String(message.name) };
    default:
      return { about: { from: null, to: null }, title: null };
  }
}

// Lists a change it cannot be seen went through, as Aula Connect does: one it names as its own,
// and, unless the test answers `aula_connect/request` itself, one whose answer the connection
// lost, under the id `u-own`.
function heldListed(
  connection: FakeConnection,
  message: Record<string, unknown>,
  request: unknown,
  error: unknown,
  listsLost: boolean,
): void {
  const code = (error as { code?: unknown } | null)?.code;
  const lost =
    listsLost && code === undefined && (error as { error?: { code?: unknown } }).error?.code === 3;
  const id = code === "unknown" ? namedHeld(error) : lost ? "u-own" : undefined;
  if (id === undefined || connection.unsettled.some((each) => each.id === id)) return;
  const childIds = Array.isArray(message.child_ids) ? message.child_ids : [message.child_id];
  connection.unsettled.push({
    ...listed({ id, command: String(message.type).replace("aula_connect/", "") }),
    ...toldOf(message),
    entry_id: String(message.entry_id),
    children: childIds.filter((each): each is number => typeof each === "number"),
    same: String(request),
  });
  queueMicrotask(() => {
    connection.listUnsettled();
  });
}

// Settles a listed change read back as done or not done, as Aula Connect does.
function checkedListed(
  connection: FakeConnection,
  message: Record<string, unknown>,
  result: unknown,
): void {
  const found = (result as { result?: unknown } | null)?.result;
  if (found !== "done" && found !== "not_done") return;
  const at = connection.unsettled.findIndex((each) => each.id === message.unsettled_id);
  const change = connection.unsettled[at];
  if (change === undefined) return;
  connection.unsettled[at] = { ...change, status: found };
  connection.listUnsettled();
}

/** How long Aula Connect keeps what became of a tap, in seconds. */
export const KEPT_SECONDS = 24 * 60 * 60;

// What Aula Connect answers of the tap `request`, made `age` seconds ago: the listed change it
// made, else that it never had it, or, older than it keeps a tap, that it cannot tell.
function asked(
  connection: FakeConnection,
  requests: FakeHass["requests"],
  request: unknown,
  age: number,
): Record<string, unknown> {
  const known = requests.some((each) => each.request === request);
  const held = connection.unsettled.find((each) => each.same === String(request));
  if (!known || held === undefined) return { status: age > KEPT_SECONDS ? "forgotten" : "unknown" };
  return { status: "unsettled", unsettled_id: held.id, same: true, change: held.status };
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
