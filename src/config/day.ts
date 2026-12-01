/**
 * The school day card's configuration.
 *
 * @packageDocumentation
 */

import { DEFAULT_ORDER, type BlockId } from "../model/blocks.ts";
import { configRecord, resolveCommon, type CommonConfig } from "./common.ts";

/** The school day card's element. */
export const DAY_CARD = "aula-connect-day-card";

/** The school day card's configuration, with its defaults filled in. */
export interface DayCardConfig extends CommonConfig {
  /** The blocks shown, in order. */
  readonly blocks: readonly BlockId[];
  /** Whether each child's blocks follow in a column of its own, or each block holds every child. */
  readonly groupBy: "block" | "child";
}

/** Reads `group_by`: block or child, child by default. */
export function parseGroupBy(value: unknown): "block" | "child" {
  if (value === undefined || value === null || value === "") return "child";
  if (value !== "block" && value !== "child") throw new Error("group_by: must be block or child");
  return value;
}

/**
 * Checks a school day card's configuration and fills in its defaults; `lenient` leaves out the
 * rows the editor is still filling in.
 *
 * @throws Error naming the first invalid key.
 */
export function resolveDayConfig(config: unknown, lenient = false): DayCardConfig {
  const raw = configRecord(config);
  return {
    ...resolveCommon(raw, lenient),
    blocks: DEFAULT_ORDER,
    groupBy: parseGroupBy(raw.group_by),
  };
}
