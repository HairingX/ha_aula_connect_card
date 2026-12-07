/**
 * Answering a change the way Aula Connect does once Aula answered it with an error, and reading
 * back what it found, in tests.
 *
 * @packageDocumentation
 */

import { ChangeFailed, type ChangeMessage, type CheckResult } from "../../src/core/api.ts";
import type { Keyed, Ledger } from "../../src/ui/ledger.ts";
import { lostCommand, wsError } from "../fake-hass.ts";

/**
 * How a change is answered: done, done though Aula answered with an error, found not done, not
 * known whether done, not answered as the connection to Home Assistant was lost on its way,
 * refused as the same change is not settled, or refused unsent as Aula Connect could not note it.
 */
export type Outcome =
  "ok" | "after" | "not_done" | "unknown" | "lost" | "unsettled" | "clash" | "not_written";

/** What the window says where Aula answered with an error and it was not done. */
export const NOT_DONE = "Aula svarede med en fejl, og det blev ikke gjort.";

/** What the window says where a change that had no answer was read back as not done. */
export const NOT_DONE_UNANSWERED = "Det blev ikke gjort i Aula.";

/** What the window says where it cannot be seen whether the change was done. */
export const UNKNOWN = "Aula svarer ikke lige nu, så vi kan ikke se, om det gik igennem.";

/** What the window says where the connection was lost after the change was sent. */
export const LOST =
  "Forbindelsen til Home Assistant blev afbrudt, så vi kan ikke se, om det gik igennem.";

/** What the window says where Aula answered with an error, but `what` was done. */
export function after(what: string): string {
  return `Aula svarede med en fejl, men ${what}.`;
}

// An error naming the listed change that holds the change, as Aula Connect's does.
function held(error: Error, named: Record<string, string>): Error {
  return Object.assign(error, { translation_placeholders: named });
}

/**
 * Answers a change with each outcome in turn, the last for every one after, with `answer`'s fields
 * where it is done.
 */
export function outcomes(
  script: readonly Outcome[],
  answer: Record<string, unknown> | null = null,
): () => unknown {
  let at = 0;
  return () => {
    const outcome = script[Math.min(at, script.length - 1)];
    at += 1;
    if (outcome === "not_done") throw wsError("not_done", "Aula answered with an error");
    if (outcome === "unknown")
      throw held(wsError("unknown", "Aula could not be read back"), { unsettled_id: "u-own" });
    if (outcome === "lost") throw lostCommand();
    if (outcome === "unsettled")
      throw held(wsError("unsettled", "The same change is not settled"), {
        unsettled_id: "u-own",
        same: "true",
      });
    if (outcome === "clash")
      throw held(wsError("unsettled", "Another change is not settled"), {
        unsettled_id: "u-other",
        same: "false",
      });
    if (outcome === "not_written")
      throw Object.assign(wsError("home_assistant_error", "Could not note the change"), {
        translation_key: "not_written",
      });
    return outcome === "after" ? { ...answer, after_error: true } : answer;
  };
}

/**
 * Answers `aula_connect/check` with each result in turn, the last for every one after; "fail"
 * fails the check itself.
 */
export function checks(
  script: readonly ("done" | "not_done" | "unknown" | "fail")[],
): () => unknown {
  let at = 0;
  return () => {
    const result = script[Math.min(at, script.length - 1)];
    at += 1;
    if (result === "fail") throw wsError("home_assistant_error", "Timeout");
    return { result };
  };
}

/** Returns the messages of a command of `aula_connect/`'s the card sent, in order. */
export function sentOf(
  hass: { readonly callWS: { readonly mock: { readonly calls: readonly (readonly unknown[])[] } } },
  kind: string,
): Record<string, unknown>[] {
  return hass.callWS.mock.calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${kind}`);
}

/** Returns the failure of the change `sent` that Aula Connect could not read back. */
export function unconfirmed(sent: ChangeMessage): ChangeFailed {
  return new ChangeFailed(wsError("unknown", "Unknown"), sent);
}

/**
 * Reads back the change `sent` a ledger holds, as **Tjek igen** does: through each login listing
 * it, each finding `result`.
 */
export function readBack<C extends Keyed>(
  ledger: Ledger<C>,
  sent: ChangeMessage,
  result: CheckResult,
): void {
  const check = ledger.checking(sent);
  const reads = (check.listing?.through ?? []).map((through) => ({ through, result }));
  ledger.checked(check, { result, reads });
}
