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
  parsePackIcons,
  parseGuardianReset,
  parseGuardians,
  parsePeople,
  parseSickThreads,
  parseText,
  SICK_CARD,
  VACATION_CARD,
  ABSENCE_CARD,
} from "./family.ts";
import { WEEK_CARD } from "./week.ts";
import { WEEKPLAN_CARD } from "./weekplan.ts";

/** A key the dashboard gives the cards, as written in its configuration. */
export type SharedKey =
  | "switch_time"
  | "packing"
  | "pack_icons"
  | "subject_names"
  | "expand_abbreviations"
  | "people"
  | "guardians"
  | "guardian_reset"
  | "sick_write"
  | "sick_message"
  | "sick_threads"
  | "sender"
  | "rows"
  | "columns"
  | "board";

/** The keys each card of the dashboard takes from the dashboard's configuration. */
export const SHARED: Readonly<Record<string, readonly SharedKey[]>> = {
  [CHILDREN_CARD]: ["people", "guardians", "guardian_reset"],
  [OVERVIEW_CARD]: [
    "switch_time",
    "packing",
    "pack_icons",
    "subject_names",
    "expand_abbreviations",
    "sick_write",
    "sick_message",
    "sick_threads",
    "sender",
    "rows",
    "columns",
    "board",
  ],
  [IMPORTANT_CARD]: ["switch_time", "subject_names", "expand_abbreviations"],
  [WEEKPLAN_CARD]: ["switch_time", "subject_names", "expand_abbreviations"],
  [WEEK_CARD]: ["switch_time", "packing", "subject_names", "expand_abbreviations"],
  [SICK_CARD]: ["sick_write", "sick_message", "sick_threads", "sender"],
  [VACATION_CARD]: ["sender"],
  [ABSENCE_CARD]: ["sick_write", "sick_message", "sick_threads", "sender"],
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
  parseGuardians(raw.guardians, lenient);
  parseGuardianReset(raw.guardian_reset);
  parsePackIcons(raw.pack_icons, lenient);
  parseText(raw.sick_message, "sick_message");
  parseSickThreads(raw.sick_threads, lenient);
  parseFlag(raw.sick_write, "sick_write");
  parseText(raw.sender, "sender");
  parseLookSettings(raw.rows, "rows");
  parseLookSettings(raw.columns, "columns");
  parseLookSettings(raw.board, "board");
}

/** Returns the dashboard's form for the visual editor: the parts it has, then the cards' settings. */
export function dashboardForm(): ConfigForm {
  return configForm(
    [
      "children",
      "sick",
      "vacation",
      "board",
      "rows",
      "columns",
      "packing_group",
      "subject_names_group",
      "switch_time",
      "people",
      "guardians",
      "guardian_reset",
      "sick_write",
      "sick_message",
      "sick_threads",
      "sender",
    ],
    assertDashboardConfig,
  );
}
