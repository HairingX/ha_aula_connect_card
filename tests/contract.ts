/**
 * Aula Connect's API as the copy in `contract/` states it, and the checks that hold the card's
 * side to it: what each command the card sends may hold, and what each answer, event and error
 * the fake sends back may be.
 *
 * @packageDocumentation
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";

// The tests run from the repository's root.
const ROOT = "contract";

/** A command of the contract, as far as the tests read it. */
export interface ContractCommand {
  /** A command, a subscription or a change. */
  readonly kind: "command" | "subscription" | "change";
  /** The revision that added it. */
  readonly since: number;
  /** The codes and translation keys it may be refused with. */
  readonly errors: readonly (readonly [string, string])[];
}

/** The contract, as far as the tests read it. */
export interface Contract {
  /** Its major API. */
  readonly api: number;
  /** Its revision. */
  readonly revision: number;
  /** Each change command's groups, without `aula_connect/`. */
  readonly groups: Readonly<Record<string, readonly string[]>>;
  /** Its commands, by their whole name. */
  readonly commands: Readonly<Record<string, ContractCommand>>;
}

/** The contract the card is held to. */
export const CONTRACT = JSON.parse(
  readFileSync(join(ROOT, "aula_connect.api.json"), "utf8"),
) as Contract;

/** A golden transcript: each case's exchanges, the request and then what was answered. */
export type Transcript = Readonly<
  Record<
    string,
    readonly {
      readonly request: Readonly<Record<string, unknown>>;
      readonly answers: readonly Readonly<Record<string, unknown>>[];
    }[]
  >
>;

/** Returns the golden transcript of `command`, as the integration recorded it. */
export function transcript(command: string): Transcript {
  const file = `${command.replace("aula_connect/", "").replaceAll("/", ".")}.json`;
  return JSON.parse(readFileSync(join(ROOT, "transcripts", file), "utf8")) as Transcript;
}

/**
 * The commands the card does not send in their final shape yet, by their name in the contract,
 * each with the name it sends now, null where it sends none: what they send and are answered is
 * not held to the contract until they leave this.
 */
export const PENDING: Readonly<Record<string, string | null>> = {
  "aula_connect/thread/subscribe": "aula_connect/messages/subscribe",
  "aula_connect/thread/list": "aula_connect/threads/page",
  "aula_connect/child/thread/list": "aula_connect/threads",
  "aula_connect/thread/get": "aula_connect/thread",
  "aula_connect/thread/reply": "aula_connect/thread/reply",
  "aula_connect/thread/mark_read": "aula_connect/thread/read",
  "aula_connect/thread/mark_unread": "aula_connect/thread/unread",
  "aula_connect/post/subscribe": "aula_connect/posts/subscribe",
  "aula_connect/post/mark_seen": "aula_connect/post/seen",
  "aula_connect/album/subscribe": "aula_connect/albums/subscribe",
  "aula_connect/album/get": "aula_connect/album",
  "aula_connect/album/mark_seen": "aula_connect/album/seen",
  "aula_connect/album/mark_opened": "aula_connect/album/opened",
  "aula_connect/media/mark_seen": "aula_connect/media/shown",
  "aula_connect/contact_group/subscribe": "aula_connect/contact_groups/subscribe",
  "aula_connect/contact_group/get": "aula_connect/contacts",
  "aula_connect/unread/subscribe": "aula_connect/unread/subscribe",
  "aula_connect/notification/list": "aula_connect/notifications/items",
  "aula_connect/notification/clear": "aula_connect/notifications/clear",
  "aula_connect/refresh": "aula_connect/refresh",
  "aula_connect/pack/change/create": "aula_connect/pack/changes/add",
  "aula_connect/pack/standard/update": null,
  "aula_connect/pack/thing/update": "aula_connect/pack/change/icon",
  "aula_connect/pack/preview": "aula_connect/pack/preview",
};

/** The commands the card sends now that the contract no longer has, beside those of `PENDING`. */
export const RETIRING: ReadonlySet<string> = new Set(["aula_connect/message/reply"]);

/**
 * The commands of the contract the card never sends, out of `PENDING`: each a choice, as the
 * card has no use for it.
 */
export const UNSENT: ReadonlySet<string> = new Set<string>();

const pendingNames = new Set(
  Object.values(PENDING).filter((name): name is string => name !== null),
);

/** Tells whether the card sends `type` in a shape the contract does not hold yet. */
export function isPending(type: string): boolean {
  return pendingNames.has(type) || RETIRING.has(type);
}

/** Tells whether `type` is a command of the contract in its final shape. */
export function isFinal(type: string): boolean {
  return type in CONTRACT.commands && !(type in PENDING);
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
// The contract's patterns say what a day and an instant are; the formats add nothing to them.
ajv.addFormat("date", true);
ajv.addFormat("date-time", true);
ajv.addSchema(CONTRACT, "contract");

const compiled = new Map<string, ValidateFunction>();

function validator(pointer: string): ValidateFunction {
  let found = compiled.get(pointer);
  if (!found) {
    found = ajv.compile({ $ref: `contract#${pointer}` });
    compiled.set(pointer, found);
  }
  return found;
}

function pointerOf(type: string, part: string): string {
  return `/commands/${type.replaceAll("~", "~0").replaceAll("/", "~1")}/${part}`;
}

function problems(validate: ValidateFunction): string {
  return ajv.errorsText(validate.errors, { dataVar: "message" });
}

/** An error as Home Assistant's websocket answers a refused command with. */
export interface WebsocketError {
  /** Its code. */
  readonly code: string;
  /** Its message. */
  readonly message: string;
}

/** The fields of a message, without the `type` and `id` every message carries. */
export function withoutEnvelope(
  message: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(message).filter(([key]) => key !== "type" && key !== "id"),
  );
}

/**
 * Returns the error Home Assistant refuses `message` with, as core sends it without a
 * translation: `unknown_command` for a command the contract does not have, `invalid_format` for
 * one its request schema refuses, a key it does not list among them; undefined where it passes.
 */
export function refusalOf(message: Readonly<Record<string, unknown>>): WebsocketError | undefined {
  const type = String(message.type);
  if (!(type in CONTRACT.commands)) return { code: "unknown_command", message: "Unknown command." };
  const fields = withoutEnvelope(message);
  const validate = validator(pointerOf(type, "request"));
  return validate(fields) ? undefined : { code: "invalid_format", message: problems(validate) };
}

/**
 * Checks what the fake answers `type` with against the contract: its result, or the subscription's
 * event, `{"ended": true}` included for a subscription.
 *
 * @throws An Error naming what the contract refuses.
 */
export function checkAnswer(type: string, part: "result" | "event", payload: unknown): void {
  if (!isFinal(type)) return;
  if (part === "event" && JSON.stringify(payload) === JSON.stringify({ ended: true })) return;
  const validate = validator(pointerOf(type, part));
  if (!validate(payload))
    throw new Error(`${type} ${part} outside the contract: ${problems(validate)}`);
}

const coreCodes = new Set([
  "unknown_command",
  "invalid_format",
  "unauthorized",
  "timeout",
  "unknown_error",
  "id_reuse",
]);

/**
 * Checks an error the fake refuses `type` with against the contract: core's own, without a
 * translation, or one the command lists, with its translation.
 *
 * @throws An Error naming what the contract refuses.
 */
export function checkError(type: string, error: unknown): void {
  if (!isFinal(type) || typeof error !== "object" || error === null) return;
  const fields = error as Record<string, unknown>;
  const code = fields.code;
  // Home Assistant's own error of a lost connection is no answer of the command, and an error
  // with no code at all is a test's own failure, not an answer.
  if (typeof code === "number" || code === undefined) return;
  const key = fields.translation_key;
  if (key === undefined && typeof code === "string" && coreCodes.has(code)) {
    const validate = validator("/$defs/core_error");
    if (!validate({ code, message: fields.message }))
      throw new Error(`${type} error outside the contract: ${problems(validate)}`);
    return;
  }
  const validate = validator("/$defs/error");
  const shape = {
    code,
    message: fields.message,
    translation_key: key,
    translation_domain: fields.translation_domain,
    translation_placeholders: fields.translation_placeholders,
  };
  if (!validate(shape))
    throw new Error(`${type} error outside the contract: ${problems(validate)}`);
  const listed = CONTRACT.commands[type]?.errors ?? [];
  if (!listed.some(([listedCode, listedKey]) => listedCode === code && listedKey === key))
    throw new Error(`${type} is never refused with ${JSON.stringify(code)} ${JSON.stringify(key)}`);
}

/** The commands the card sent in this file that core took, by the name it sent them under. */
export const SENT = new Set<string>();
