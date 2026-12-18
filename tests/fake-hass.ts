/**
 * A fake `hass` with a fake websocket connection, for testing the card without Home Assistant.
 *
 * @packageDocumentation
 */

import { vi } from "vitest";

import { CHANGE_RIGHTS, READ_RIGHTS, readStrictly } from "../src/core/api.ts";
import { addDays } from "../src/core/dates.ts";
import type {
  Child,
  ConnectionEvent,
  HomeAssistant,
  ListedChange,
  PlanRepeat,
  Unsubscribe,
} from "../src/core/types.ts";
import {
  CONTRACT,
  SENT,
  checkAnswer,
  checkError,
  isPending,
  refusalOf,
  transcript,
  withoutEnvelope,
  type WebsocketError,
} from "./contract.ts";
import { listed } from "./fixtures/listed.ts";

/** The commands the fake refused as core does, each with its type, in order. */
export const REFUSALS: (WebsocketError & { readonly type: string })[] = [];

/** What the fake answered outside the contract, in order: each a test's own mistake. */
export const VIOLATIONS: string[] = [];

// The error core refuses `message` with, recorded; undefined where it passes. A command the card
// does not send in its final shape yet is not held to the contract.
function refusalFor(message: Record<string, unknown>): WebsocketError | undefined {
  const type = String(message.type);
  if (!type.startsWith("aula_connect/") || isPending(type)) return undefined;
  const refusal = refusalOf(message);
  if (refusal) REFUSALS.push({ type, ...refusal });
  return refusal;
}

// Whether the running test sends what is outside the contract on purpose.
let offContract = false;

/**
 * Lets the running test send the card what is outside the contract, read tolerantly as a browser
 * reads it, to show how the card reads odd data.
 */
export function sendingOffContract(): void {
  offContract = true;
  readStrictly(false);
}

/** Holds every answer to the contract again, and reads it strictly, as each test starts. */
export function holdingToContract(): void {
  offContract = false;
  readStrictly(true);
}

// Tells whether a command can be refused with an error: one of core's, one the command lists, or
// any where the command is not held to the contract yet.
function mayRefuse(type: string, error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== "string" || CORE_CODES.has(code) || !type.startsWith("aula_connect/"))
    return true;
  if (isPending(type)) return true;
  return (CONTRACT.commands[type]?.errors ?? []).some(([listed]) => listed === code);
}

// Checks an answer against the contract, recording what it refuses before throwing it on.
function held(check: () => void): void {
  if (offContract) return;
  try {
    check();
  } catch (error) {
    VIOLATIONS.push(error instanceof Error ? error.message : String(error));
    throw error;
  }
}

// The translation key an error of `code` carries where a test names none: the first the command
// lists for the code, else the code's own.
function keyFor(type: string, code: string): string {
  const listed = CONTRACT.commands[type]?.errors.find(([listedCode]) => listedCode === code);
  if (listed) return listed[1];
  return DEFAULT_KEYS[code] ?? code;
}

const DEFAULT_KEYS: Readonly<Record<string, string>> = {
  not_found: "entry_not_loaded",
  not_allowed: "right_missing",
  home_assistant_error: "cannot_connect",
  service_validation_error: "invalid_request",
};

// Codes core answers with by itself, with no translation.
const CORE_CODES = new Set([
  "unknown_command",
  "invalid_format",
  "unauthorized",
  "timeout",
  "unknown_error",
  "id_reuse",
]);

/**
 * Gives a refusal of `type` the translation Aula Connect raises it with, where it has none, and
 * holds it to the contract.
 */
function translated(type: string, error: unknown): unknown {
  if (typeof error !== "object" || error === null) return error;
  const fields = error as Record<string, unknown>;
  const { code } = fields;
  if (typeof code === "string" && !CORE_CODES.has(code))
    Object.assign(error, {
      translation_key: fields.translation_key ?? keyFor(type, code),
      translation_domain: "aula_connect",
      translation_placeholders: fields.translation_placeholders ?? null,
    });
  if (type.startsWith("aula_connect/"))
    held(() => {
      checkError(type, error);
    });
  return error;
}

/** Returns a child as `aula_connect/child/subscribe` sends it, with the rights its reads and changes take. */
export function wireChild(child: Child): Record<string, unknown> {
  const { reads, allowed, ...rest } = child;
  return {
    ...rest,
    institution_name: rest.institution_name === "" ? null : rest.institution_name,
    rights: [
      ...Object.entries(READ_RIGHTS)
        .filter(([read]) => (reads as readonly string[]).includes(read))
        .map(([, right]) => right),
      ...Object.entries(CHANGE_RIGHTS)
        .filter(([change]) => (allowed as readonly string[]).includes(change))
        .map(([, right]) => right),
    ],
  };
}

type Wire = Record<string, unknown>;

function wireList(value: unknown, encode: (item: Wire) => Wire): unknown {
  return Array.isArray(value)
    ? value.map((item: unknown) =>
        typeof item === "object" && item !== null ? encode(item as Wire) : item,
      )
    : value;
}

// The day after a last day: the end Aula Connect sends; null stays null.
function endAfter(last: unknown): unknown {
  return typeof last === "string" ? addDays(last, 1) : last;
}

/** Returns a change to what is brought as Aula Connect sends it, from one as the cards read it. */
export function wirePackChange(change: Wire): Wire {
  if (!("from" in change)) return change;
  const { from, to, children, ends, ...rest } = change;
  return { ...rest, child_ids: children, start: from, end: endAfter(to), ends: endAfter(ends) };
}

/**
 * Returns a week as `aula_connect/week/subscribe` sends it, from one as the cards read it: a
 * lesson told nothing of as `normal`, a task's id as text, the changes' ranges by their ends.
 */
export function wireWeek(data: Wire, message: Wire = {}): Wire {
  if (data.ended === true) return data;
  const filled: Wire = {
    start: message.start,
    end: message.end,
    week_plan: false,
    lessons: [],
    events: [],
    tasks: [],
    birthdays: [],
    pack: {},
    changes: [],
    things: [],
    used: [],
    ...data,
  };
  const pack = filled.pack as Record<string, Wire[]> | null;
  return {
    ...filled,
    // The cards hold a lesson told nothing of as null, which Aula Connect sends as `normal`.
    lessons: wireList(filled.lessons, (lesson) => ({
      ...lesson,
      status: lesson.status ?? "normal",
    })),
    events: wireList(filled.events, (event) => ({ occurrence: null, ...event })),
    tasks: wireList(filled.tasks, (task) => ({
      done: false,
      ...task,
      id: typeof task.id === "number" ? String(task.id) : task.id,
    })),
    pack:
      pack &&
      Object.fromEntries(
        Object.entries(pack).map(([day, things]) => [
          day,
          // What a thing's text is told by is the pack window's, not moved yet; a test that
          // shows one sends it off the contract.
          wireList(things, ({ text, ...thing }) => (offContract ? { text, ...thing } : thing)),
        ]),
      ),
    changes: wireList(filled.changes, wirePackChange),
    used: wireList(filled.used, (thing) => ({ last_used: "2026-10-28T08:00:00+00:00", ...thing })),
  };
}

/** Returns a plan as Aula Connect sends it, from one as the cards read it. */
export function wirePlan(plan: Wire): Wire {
  const { type, ...typed } = plan;
  const named = "type" in plan ? { exit_type: type, ...typed } : plan;
  if (!("repeat_from" in named)) return named;
  const { repeat_from: start, repeat_to: last, ...rest } = named;
  return { ...rest, repeat_start: start, repeat_end: endAfter(last) };
}

/** Returns a child's plans as `aula_connect/plan/subscribe` sends them, from what the cards read. */
export function wirePlans(data: Wire, message: Wire = {}): Wire {
  if (data.ended === true) return data;
  return {
    ...{
      start: message.start,
      end: message.end,
      days: [],
      types: [],
      fields: { entry: true, exit: true, spare_time: true },
      custody: true,
      pickup: { parents: [], others: [] },
      often: { entry: [], exit: [], picked_up_by: [] },
      ...data,
    },
    days: wireList(data.days ?? [], (day) => ({
      presence: null,
      locked: null,
      ...day,
      plan: day.plan === null ? null : wirePlan(day.plan as Wire),
    })),
  };
}

// Encodes what a test gives as the cards read it the way Aula Connect sends it; what is sent
// already as Aula Connect sends it passes as it is.
const ENCODERS: Readonly<Record<string, (data: Wire, message: Wire) => Wire>> = {
  "aula_connect/week/subscribe": wireWeek,
  "aula_connect/plan/subscribe": wirePlans,
  "aula_connect/today/subscribe": wireToday,
  "aula_connect/unsettled/subscribe": (data) => ({
    ...data,
    changes: wireList(data.changes, (change) =>
      "children" in change ? wireListed(change as unknown as ListedChange) : change,
    ),
  }),
};

function encoded(type: string, event: unknown, message: Wire): unknown {
  const encode = ENCODERS[type];
  return encode && typeof event === "object" && event !== null && !Array.isArray(event)
    ? encode(event as Wire, message)
    : event;
}

/** Returns a child's day as `aula_connect/today/subscribe` sends it, every key told. */
export function wireToday(data: Wire): Wire {
  if (data.ended === true) return data;
  const presence = data.presence as Wire | null | undefined;
  return {
    vacation_requests_pending: 0,
    ...data,
    presence:
      presence === null || presence === undefined
        ? null
        : {
            check_in: null,
            check_out: null,
            planned_entry: null,
            planned_exit: null,
            exit_with: null,
            ...presence,
          },
    sick: {
      route: "aula",
      today: false,
      since: null,
      wrote_yesterday: false,
      ...(data.sick as Wire),
    },
  };
}

/** Returns a listed change as `aula_connect/unsettled/subscribe` sends it. */
export function wireListed(change: ListedChange): Record<string, unknown> {
  const { about, children, found, ...rest } = change;
  return {
    ...rest,
    about: {
      start: about.from,
      end: about.to === null ? null : addDays(about.to, 1),
      repeat: about.repeat ?? null,
      event_id: about.event_id ?? null,
      occurrence: about.occurrence ?? null,
      thread_id: about.thread_id ?? null,
      post_id: about.post_id ?? null,
      album_id: about.album_id ?? null,
      vacation_request_id: about.request_id ?? null,
      kind: about.kind ?? null,
    },
    child_ids: children,
    found: Object.entries(found).map(([id, status]) => ({ child_id: Number(id), status })),
  };
}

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
  /**
   * Every subscription made, in order, but those to `config_entries/subscribe` and
   * `aula_connect/child/subscribe`.
   */
  readonly subscriptions: FakeSubscription[] = [];
  /** Every subscription to `config_entries/subscribe`, in order. */
  readonly entryFollowers: FakeSubscription[] = [];
  /** Every subscription to `aula_connect/child/subscribe`, in order. */
  readonly childFollowers: FakeSubscription[] = [];
  /** The listeners of each connection event; one added twice is called twice, as Home Assistant's. */
  readonly listeners = new Map<ConnectionEvent, (() => void)[]>();
  /**
   * The error the next subscriptions are refused with, if any: each that can be refused with it,
   * as core can refuse any.
   */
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
  /** Answers `aula_connect/child/subscribe` where `feeds` does not; one that throws refuses it. */
  children: ((message: Record<string, unknown>) => unknown) | undefined = undefined;

  /** Records a subscription, or refuses it with `refuse`. */
  subscribeMessage(
    callback: (message: unknown) => void,
    message: Record<string, unknown>,
    options?: { resubscribe?: boolean },
  ): Promise<Unsubscribe> {
    const type = String(message.type);
    const refusal = refusalFor(message);
    if (refusal) return rejectedWith(wsError(refusal.code, refusal.message));
    if (type !== "config_entries/subscribe") SENT.add(type);
    const toChildren = type === "aula_connect/child/subscribe";
    if (this.refuse !== undefined && mayRefuse(type, this.refuse))
      return rejectedWith(translated(type, this.refuse));
    const feed = this.feeds[type] ?? (toChildren ? this.children : undefined);
    let answer: unknown;
    try {
      answer = feed?.(message);
    } catch (error) {
      const refused = translated(type, error);
      return Promise.reject(refused instanceof Error ? refused : new Error(String(refused)));
    }
    const unsubscribe = vi.fn<Unsubscribe>(() => Promise.resolve());
    if (type === "config_entries/subscribe") {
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
    // Every event the fake sends, a test's own included, is held to the contract.
    const checked = (event: unknown): void => {
      const sent = encoded(type, event, message);
      held(() => {
        checkAnswer(type, "event", sent);
      });
      callback(sent);
    };
    (toChildren ? this.childFollowers : this.subscriptions).push({
      message,
      options,
      callback: checked,
      unsubscribe,
    });
    if (feed) {
      queueMicrotask(() => {
        if (answer !== undefined) checked(answer);
      });
      return Promise.resolve(unsubscribe);
    }
    const respond = this.respond;
    if (respond) {
      queueMicrotask(() => {
        const answer = respond(message);
        if (answer !== undefined) checked(answer);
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

  /** Sends the children to every subscription of them, as Aula Connect does when they change. */
  listChildren(children: readonly Child[]): void {
    for (const each of this.childFollowers)
      if (each.unsubscribe.mock.calls.length === 0)
        each.callback({ children: children.map(wireChild) });
  }

  /** Returns the last subscription of a type. */
  last(type: string): FakeSubscription {
    return present(
      [...this.entryFollowers, ...this.childFollowers, ...this.subscriptions].findLast(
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
  /** The children `aula_connect/child/subscribe` sends. */
  children?: Child[];
  /** The error `aula_connect/child/subscribe` is refused with, if any. */
  childrenError?: Error;
  /**
   * What `aula_connect/info` answers, as another API than the contract's may: unchecked, Aula
   * Connect's API 1 by default; one that throws refuses it with what it threw.
   */
  info?: () => unknown;
  /** The connection; a new one by default. */
  connection?: FakeConnection;
  /**
   * Display preferences besides the defaults; Home Assistant also gives the user's first weekday,
   * which the card does not use.
   */
  locale?: Partial<HomeAssistant["locale"]> & { first_weekday?: string };
  /** Home Assistant's time zone, Copenhagen's by default. */
  timeZone?: string;
  /** What `aula_connect/event/get` answers, by the event's id; any other id is not found. */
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

/** What became of a tap's change, as Aula Connect keeps it by the tap's key. */
export type RequestOutcome =
  | { readonly status: "preparing" }
  | { readonly status: "done"; readonly result: unknown }
  | { readonly status: "failed"; readonly error: Readonly<Record<string, unknown>> };

/** A fake `hass`, its connection and its `callWS`. */
export type FakeHass = HomeAssistant & {
  connection: FakeConnection;
  callWS: ReturnType<typeof vi.fn<(message: Record<string, unknown>) => Promise<unknown>>>;
  /** The key of the tap each change was sent with, which `callWS` records without, in order. */
  requests: { readonly type: unknown; readonly request: unknown }[];
  /**
   * What became of each tap, by its key, as `aula_connect/request/get` answers it: each change
   * answered keeps what it answered or the error Aula Connect refused it with; a test may set
   * one, as a change made ready, or one done whose answer the connection lost.
   */
  outcomes: Map<unknown, RequestOutcome>;
};

// Tells whether a request matches one a transcript recorded, whose `<...>` values stand for any.
function matches(recorded: unknown, sent: unknown): boolean {
  if (typeof recorded === "string" && /^<.*>$/.test(recorded)) return true;
  if (Array.isArray(recorded))
    return (
      Array.isArray(sent) &&
      recorded.length === sent.length &&
      recorded.every((item, index) => matches(item, sent[index]))
    );
  if (typeof recorded === "object" && recorded !== null) {
    if (typeof sent !== "object" || sent === null || Array.isArray(sent)) return false;
    const keys = Object.keys(recorded);
    return (
      keys.length === Object.keys(sent).length &&
      keys.every((key) =>
        matches((recorded as Record<string, unknown>)[key], (sent as Record<string, unknown>)[key]),
      )
    );
  }
  return recorded === sent;
}

/**
 * Returns a command of `commands` answering as the integration's golden transcript of `command`
 * recorded `name`: each request it recorded with what it answered then; any other is refused.
 */
export function replaying(
  command: string,
  name: string,
): (message: Record<string, unknown>) => Promise<unknown> {
  const exchanges = transcript(command)[name] ?? [];
  return (message) => {
    const fields = withoutEnvelope(message);
    const exchange = exchanges.find((each) => matches(each.request, fields));
    const answer = exchange?.answers[0];
    if (answer === undefined) return rejectedWith(new Error(`${command} not in "${name}"`));
    if (answer.success === true) return Promise.resolve(answer.result);
    const error = answer.error as { code: string; message: string };
    return rejectedWith(Object.assign(new Error(error.message), error));
  };
}

/** What `aula_connect/info` answers by default: the contract's API and revision. */
export function infoAnswer(): Record<string, unknown> {
  return {
    api: CONTRACT.api,
    revision: CONTRACT.revision,
    version: "1.0.0",
    change_groups: CONTRACT.groups,
    deprecated: [],
  };
}

/** Returns a fake `hass` in Danish with times in Copenhagen's time zone unless told otherwise. */
export function fakeHass(options: FakeHassOptions = {}): FakeHass {
  const language = options.language ?? "da";
  const connection = options.connection ?? new FakeConnection();
  connection.children = () => {
    if (options.childrenError !== undefined) throw options.childrenError;
    return { children: (options.children ?? []).map(wireChild) };
  };
  connection.feeds = Object.fromEntries(
    Object.entries(options.commands ?? {}).filter(([type]) => type.endsWith("/subscribe")),
  );
  connection.entries = [...new Set((options.children ?? []).map((child) => child.entry_id))].map(
    (id) => ({ entry_id: id }),
  );
  // The tap's key of the change being answered, and whether a lost answer lists it.
  let keyedBy: { request: unknown; listsLost: boolean } | undefined;
  const answer = vi.fn((message: Record<string, unknown>): Promise<unknown> => {
    if (message.type === "aula_connect/event/get") {
      const event = options.events?.[Number(message.event_id)];
      return event === undefined
        ? Promise.reject(wsError("not_found", "Event not found", "event_not_found"))
        : Promise.resolve({ event });
    }
    const command = options.commands?.[String(message.type)];
    if (command) {
      try {
        const result = command(message);
        if (message.type === "aula_connect/unsettled/check" && "unsettled_id" in message)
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
    return Promise.reject(new Error("unexpected command"));
  });
  // Home Assistant's connection writes the command's id into the very message it is handed; the
  // mock records, and answers, the message as it was handed.
  let commandId = 0;
  const requests: FakeHass["requests"] = [];
  const outcomes: FakeHass["outcomes"] = new Map();
  const callWS = new Proxy(answer, {
    apply(target, self, [message]: [Record<string, unknown>]) {
      const type = String(message.type);
      const refusal = refusalFor(message);
      if (refusal) return rejectedWith(wsError(refusal.code, refusal.message));
      SENT.add(type);
      const { request_key: request, ...rest } = message;
      const keyed = request !== undefined && type !== "aula_connect/request/get";
      if (keyed) requests.push({ type, request });
      const handed = keyed ? rest : { ...message };
      commandId += 1;
      message.id = commandId;
      // Every connection asks first which API Aula Connect speaks, whatever a test answers else.
      if (type === "aula_connect/info") {
        if (!options.info) return checkedAnswer(type, Promise.resolve(infoAnswer()));
        try {
          return Promise.resolve(options.info());
        } catch (error) {
          return rejectedWith(error);
        }
      }
      const asks = options.commands?.["aula_connect/request/get"] !== undefined;
      if (type === "aula_connect/request/get" && !asks)
        return checkedAnswer(
          type,
          Promise.resolve(
            asked(connection, requests, outcomes, message.request_key, Number(message.age)),
          ),
        );
      keyedBy = keyed ? { request, listsLost: !asks } : undefined;
      try {
        const answered = checkedAnswer(
          type,
          Reflect.apply<unknown, [Record<string, unknown>], Promise<unknown>>(target, self, [
            handed,
          ]),
        );
        if (keyed) keepOutcome(outcomes, request, answered);
        return answered;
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
    outcomes,
    ...(options.states === undefined ? {} : { states: options.states }),
  } as FakeHass;
}

// Tells whether a command's answer always says whether it was found done after an error.
function reportsError(type: string): boolean {
  if (isPending(type)) return false;
  const result = (CONTRACT.commands[type] as { result?: { required?: string[] } } | undefined)
    ?.result;
  return result?.required?.includes("after_error") === true;
}

// Tells whether a command answers an empty object, as one that only says it was done.
function answersNothing(type: string): boolean {
  if (isPending(type)) return false;
  const result = (CONTRACT.commands[type] as { result?: { properties?: object } } | undefined)
    ?.result;
  return result?.properties !== undefined && Object.keys(result.properties).length === 0;
}

// What a change answers beside `after_error` where a test does not say: done as asked, and
// nothing more.
const DONE: Record<string, Wire> = {
  "aula_connect/sick/report": { route: "aula" },
  "aula_connect/sick/undo": { route: "aula" },
  "aula_connect/thread/reply": { read: true },
  "aula_connect/thread/mark_read": { changed: true },
  "aula_connect/thread/mark_unread": { changed: true },
  "aula_connect/post/mark_seen": { notifications_deleted: 0 },
  "aula_connect/album/mark_seen": { notifications_deleted: 0 },
  "aula_connect/notification/clear": { cleared: [], threads_unread: null },
};

// What a test leaves out of an answer that Aula Connect always sends: a change's `after_error`
// and what it did, what a sick report's check could not tell, the keys of
// `aula_connect/request/get` that do not apply, and what a check found; nothing at all, where the
// command answers nothing.
function completed(type: string, result: unknown): unknown {
  const fields = typeof result === "object" && result !== null ? (result as Wire) : undefined;
  if (reportsError(type) && (fields !== undefined || result === undefined || result === null))
    return { after_error: false, ...DONE[type], ...fields };
  if (
    (type === "aula_connect/album/mark_opened" || type === "aula_connect/media/mark_seen") &&
    (result === null || result === undefined)
  )
    return { notifications_deleted: 0 };
  if ((result === null || result === undefined) && answersNothing(type)) return {};
  if (type === "aula_connect/sick/check" && fields)
    return { same_institution: true, sick_today: null, ...fields };
  if (type === "aula_connect/request/get" && fields) {
    const error = fields.error as Wire | null | undefined;
    return {
      result: null,
      unsettled_id: null,
      same: null,
      change: null,
      ...fields,
      error:
        error === null || error === undefined
          ? null
          : {
              translation_key: keyFor("", String(error.code)),
              translation_placeholders: null,
              ...error,
            },
    };
  }
  if (type === "aula_connect/unsettled/check" && fields) {
    const found = fields.found;
    return {
      ...fields,
      found:
        typeof found === "object" && found !== null && !Array.isArray(found)
          ? Object.entries(found as Record<string, unknown>).map(([id, status]) => ({
              child_id: Number(id),
              status,
            }))
          : (found ?? []),
    };
  }
  return result;
}

// Holds what a command answers, or is refused with, to the contract.
function checkedAnswer(type: string, answer: Promise<unknown>): Promise<unknown> {
  return answer.then(
    (answered) => {
      const result = completed(type, answered);
      held(() => {
        checkAnswer(type, "result", result);
      });
      return result;
    },
    (error: unknown) => {
      throw translated(type, error);
    },
  );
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
  const to = typeof message.repeat_end === "string" ? addDays(message.repeat_end, -1) : null;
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
    case "aula_connect/plan/repeat/delete":
      return { about: { from: day, to: null, repeat: "weekly" }, title: null };
    case "aula_connect/pickup/create":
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
  const id = code === "outcome_unknown" ? namedHeld(error) : lost ? "u-own" : undefined;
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

// Keeps what became of the tap `key`'s change, as Aula Connect does once it has answered: what it
// answered, or the error it refused it with. A change it holds as listed is told by the listing, and
// one whose answer the connection lost tells nothing of what Aula Connect did.
function keepOutcome(
  outcomes: FakeHass["outcomes"],
  key: unknown,
  answered: Promise<unknown>,
): void {
  answered.then(
    (result) => {
      outcomes.set(key, { status: "done", result });
    },
    (error: unknown) => {
      const fields = (typeof error === "object" && error !== null ? error : {}) as Record<
        string,
        unknown
      >;
      const code = fields.code;
      if (typeof code !== "string" || CORE_CODES.has(code) || namedHeld(error) !== undefined)
        return;
      outcomes.set(key, {
        status: "failed",
        error: {
          code,
          message: String(fields.message),
          translation_key: fields.translation_key,
          translation_placeholders: fields.translation_placeholders ?? null,
        },
      });
    },
  );
}

/** How long Aula Connect keeps what became of a tap, in seconds. */
export const KEPT_SECONDS = 24 * 60 * 60;

// What Aula Connect answers of the tap `request`, made `age` seconds ago: what it kept of it, else
// the listed change it made, else that it never had it, or, older than it keeps a tap, that it
// cannot tell.
function asked(
  connection: FakeConnection,
  requests: FakeHass["requests"],
  outcomes: FakeHass["outcomes"],
  request: unknown,
  age: number,
): Record<string, unknown> {
  const none = { result: null, error: null, unsettled_id: null, same: null, change: null };
  const kept = outcomes.get(request);
  if (kept !== undefined) return { ...none, ...kept };
  const known = requests.some((each) => each.request === request);
  const listedAs = connection.unsettled.find((each) => each.same === String(request));
  if (!known || listedAs === undefined)
    return { ...none, status: age > KEPT_SECONDS ? "forgotten" : "not_sent" };
  return {
    ...none,
    status: "unsettled",
    unsettled_id: listedAs.id,
    same: true,
    change: listedAs.status,
  };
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
 * object with a code and a message, made an Error here only to be thrown. An error Aula Connect
 * raises also has its translation: `key`, or where none is given, the first the command lists for
 * the code, filled in as the fake refuses the command.
 */
export function wsError(
  code: string,
  message: string,
  key?: string,
  placeholders?: Readonly<Record<string, string>>,
): Error & { code: string } {
  const error = Object.assign(new Error(message), { code });
  if (key === undefined) return error;
  return Object.assign(error, {
    translation_key: key,
    translation_domain: "aula_connect",
    translation_placeholders: placeholders ?? null,
  });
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
