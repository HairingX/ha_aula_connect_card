/**
 * The week card's configuration.
 *
 * @packageDocumentation
 */

import { TIMETABLE_FIRST, type BlockId } from "../model/blocks.ts";
import { configRecord, resolveCommon, type CommonConfig } from "./common.ts";

/** The week card's element. */
export const WEEK_CARD = "aula-connect-week-card";

/** The week card's configuration, with its defaults filled in. */
export interface WeekCardConfig extends CommonConfig {
  /** The blocks an open day shows, in order: its timetable first. */
  readonly blocks: readonly BlockId[];
}

/**
 * Checks a week card's configuration and fills in its defaults; `lenient` leaves out the
 * rows the editor is still filling in.
 *
 * @throws Error naming the first invalid key.
 */
export function resolveWeekConfig(config: unknown, lenient = false): WeekCardConfig {
  return { ...resolveCommon(configRecord(config), lenient), blocks: TIMETABLE_FIRST };
}
