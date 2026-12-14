/**
 * How the overview's board shows the school hours.
 *
 * @packageDocumentation
 */

/** How the board shows the school hours. */
export interface BoardSettings {
  /** The school hours as times only, or on a clock too. */
  readonly clock: "digital" | "analog";
}

/** The board as set where nothing is said of it. */
export const BOARD_DEFAULTS: BoardSettings = { clock: "digital" };
