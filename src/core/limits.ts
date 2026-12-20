/**
 * The bounds Aula Connect holds requests to, as `aula_connect/info` tells them, and the kinds of
 * what is unread with whether their notifications are cleared.
 *
 * @packageDocumentation
 */

import { UNREAD_KINDS, type UnreadKind } from "./types.ts";

/** The names of the bounds the cards shape their inputs by. */
export const LIMIT_NAMES = [
  "comment",
  "vacation_request_comment",
  "pickup_name_max",
  "participants",
  "exit_with",
  "pack_text",
  "vacation_years",
  "plan_ahead_years",
] as const;

/** A bound the cards shape their inputs by. */
export type LimitName = (typeof LIMIT_NAMES)[number];

/** The bounds, by name. */
export type Limits = Readonly<Record<LimitName, number>>;

/**
 * The bounds of API 1, revision 1, held only until `aula_connect/info` has told its own: the
 * cards show nothing that takes an input before it has.
 */
export const DEFAULT_LIMITS: Limits = {
  comment: 250,
  vacation_request_comment: 1000,
  pickup_name_max: 100,
  participants: 20,
  exit_with: 200,
  pack_text: 200,
  vacation_years: 1,
  plan_ahead_years: 1,
};

/** Returns the bounds `aula_connect/info` tells; a bound it does not tell is the default's. */
export function limitsOf(value: unknown): Limits {
  const told = (typeof value === "object" && value !== null ? value : {}) as Partial<
    Record<string, unknown>
  >;
  return Object.fromEntries(
    LIMIT_NAMES.map((name) => {
      const bound = told[name];
      return [
        name,
        typeof bound === "number" && Number.isInteger(bound) && bound >= 0
          ? bound
          : DEFAULT_LIMITS[name],
      ];
    }),
  ) as Limits;
}

/** What clearing a kind's notifications does, as Aula Connect tells it. */
export interface NotificationKind {
  /** Whether Aula clears the kind's notifications at once. */
  readonly clearable: boolean;
  /** The kinds whose unread items clearing the kind clears with it, the kind itself among them. */
  readonly clears: readonly UnreadKind[];
}

/** Each kind of what is unread, as `aula_connect/info` tells it; a kind it does not tell is not clearable. */
export type NotificationKinds = Readonly<Record<UnreadKind, NotificationKind>>;

const NOT_CLEARABLE: NotificationKind = { clearable: false, clears: [] };

/** Returns the kinds `aula_connect/info` tells; one it does not tell is not clearable. */
export function notificationKindsOf(value: unknown): NotificationKinds {
  const told = (typeof value === "object" && value !== null ? value : {}) as Partial<
    Record<string, unknown>
  >;
  return Object.fromEntries(
    UNREAD_KINDS.map((kind) => {
      const item = told[kind] as Partial<Record<string, unknown>> | null | undefined;
      if (typeof item !== "object" || item === null) return [kind, NOT_CLEARABLE];
      const clears = Array.isArray(item.clears) ? (item.clears as unknown[]) : [];
      return [
        kind,
        {
          clearable: item.clearable === true,
          clears: UNREAD_KINDS.filter((known) => clears.includes(known)),
        },
      ];
    }),
  ) as NotificationKinds;
}

/** The kinds before `aula_connect/info` has told them: none is clearable. */
export const NO_NOTIFICATION_KINDS: NotificationKinds = notificationKindsOf({});
