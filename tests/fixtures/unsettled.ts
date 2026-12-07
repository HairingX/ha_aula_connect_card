/**
 * Changes Aula Connect lists as not settled, made up for the tests.
 *
 * @packageDocumentation
 */

import type { UnsettledChange } from "../../src/core/types.ts";

/** What a listed change is made of, its children, `whole` and `untold` told only where they differ. */
export type ListedFields = Omit<UnsettledChange, "children" | "whole" | "untold"> &
  Partial<Pick<UnsettledChange, "children" | "whole" | "untold">>;

/**
 * Returns `fields` as Aula Connect lists a change through the login that sent it: for the children
 * its arguments name, read back whole, and told every field.
 */
export function listedChange(fields: ListedFields): UnsettledChange {
  const args = fields.arguments;
  const named = [args.child_ids, args.child_id]
    .flat()
    .filter((id): id is number => typeof id === "number");
  return { children: named, whole: true, untold: [], ...fields };
}
