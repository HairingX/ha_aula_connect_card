/**
 * Changes Aula Connect lists to the user as not settled, made up for the tests.
 *
 * @packageDocumentation
 */

import type { ListedChange } from "../../src/core/types.ts";
import { CONTRACT } from "../contract.ts";

/** What a listed change is made of: its id and command, and what differs from the defaults. */
export type ListedFields = Pick<ListedChange, "id" | "command"> & Partial<ListedChange>;

/**
 * Returns a listed change, by default sent through `entry-a` on the fixtures' Thursday, not known
 * done, in its command's groups, of no child, about nothing, and told every field.
 */
export function listed(fields: ListedFields): ListedChange {
  return {
    groups: CONTRACT.groups[fields.command] ?? [],
    entry_id: "entry-a",
    status: "unknown",
    sent: "2026-10-29T09:00:00+01:00",
    about: { from: null, to: null },
    fingerprint: fields.id,
    children: [],
    found: {},
    title: null,
    comment: null,
    text: null,
    untold: [],
    ...fields,
  };
}

/** Returns what `aula_connect/unsettled/subscribe` sends of `changes`. */
export function listing(...changes: ListedFields[]): { changes: ListedChange[] } {
  return { changes: changes.map(listed) };
}
