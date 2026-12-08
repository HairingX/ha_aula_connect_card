/**
 * The Aula Connect dashboard's configuration: which parts it has, and the settings it gives every
 * card that has them, so that they are set once for the whole dashboard.
 *
 * @packageDocumentation
 */

import { configRecord, resolveCommon } from "./common.ts";
import { configForm, type ConfigForm } from "./form.ts";
import {
  CHILDREN_CARD,
  IMPORTANT_CARD,
  OVERVIEW_CARD,
  parseFlag,
  parseLookSettings,
  parsePeople,
  parseSickThreads,
  parseText,
  PRESENCE_CARD,
} from "./family.ts";
import { WEEK_CARD } from "./week.ts";

/** A key the dashboard gives the cards, as written in its configuration. */
export type SharedKey =
  | "subject_names"
  | "expand_abbreviations"
  | "people"
  | "sick_write"
  | "sick_message"
  | "sick_threads"
  | "sender"
  | "rows"
  | "columns"
  | "board"
  | "new_overview";

/** The keys each card of the dashboard takes from the dashboard's configuration. */
export const SHARED: Readonly<Record<string, readonly SharedKey[]>> = {
  [CHILDREN_CARD]: ["people"],
  [OVERVIEW_CARD]: [
    "subject_names",
    "expand_abbreviations",
    "sick_write",
    "sick_message",
    "sick_threads",
    "sender",
    "rows",
    "columns",
    "board",
    "new_overview",
  ],
  [IMPORTANT_CARD]: ["subject_names", "expand_abbreviations"],
  [WEEK_CARD]: ["subject_names", "expand_abbreviations"],
  [PRESENCE_CARD]: ["sick_write", "sick_message", "sick_threads", "sender"],
};

/** Returns the keys of `config` that `card` takes from the dashboard, as they are written. */
export function sharedWith(card: string, config: unknown): Record<string, unknown> {
  const raw = configRecord(config);
  return Object.fromEntries(
    (SHARED[card] ?? []).filter((key) => raw[key] !== undefined).map((key) => [key, raw[key]]),
  );
}

/**
 * Checks the dashboard's configuration as each card would.
 *
 * @throws Error naming the first invalid key.
 */
export function assertDashboardConfig(config: unknown, lenient = false): void {
  const raw = configRecord(config);
  resolveCommon(raw, lenient);
  parseFlag(raw.sick, "sick");
  parseFlag(raw.vacation, "vacation");
  parsePeople(raw.people, lenient);
  parseText(raw.sick_message, "sick_message");
  parseSickThreads(raw.sick_threads, lenient);
  parseFlag(raw.sick_write, "sick_write");
  parseText(raw.sender, "sender");
  parseLookSettings(raw.rows, "rows");
  parseLookSettings(raw.columns, "columns");
  parseLookSettings(raw.board, "board");
  parseFlag(raw.new_overview, "new_overview", false);
}

/** Returns the dashboard's form for the visual editor: the parts it has, then the cards' settings. */
export function dashboardForm(): ConfigForm {
  return configForm(
    [
      "children",
      "sick",
      "vacation",
      "new_overview",
      "board",
      "rows",
      "columns",
      "subject_names_group",
      "people",
      "sick_write",
      "sick_message",
      "sick_threads",
      "sender",
    ],
    assertDashboardConfig,
  );
}
