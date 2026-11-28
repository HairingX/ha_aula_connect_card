/**
 * The configuration of the family's cards: the children's bar, the overview, the Important page,
 * and the cards that act on Aula for the family.
 *
 * @packageDocumentation
 */

import { DEFAULT_GUARDIAN_RESET, LOOKS, type Look } from "../core/selection.ts";
import { configRecord, isRecord, resolveCommon, type CommonConfig } from "./common.ts";
import { configForm, type ConfigForm, type FieldName } from "./form.ts";
import { LOOK_DEFAULTS, MAX_NOTES, type BoardSettings, type LookSettings } from "./looks.ts";

/** The children's bar's element. */
export const CHILDREN_CARD = "aula-connect-children-card";
/** The overview's element. */
export const OVERVIEW_CARD = "aula-connect-overview-card";
/** The Important page's element. */
export const IMPORTANT_CARD = "aula-connect-important-card";
/** The news feed's element. */
export const NEWS_CARD = "aula-connect-news-card";
/** The hours and closed days of the children's institutions. */
export const HOURS_CARD = "aula-connect-hours-card";
/** The card that reports a child sick. */
export const SICK_CARD = "aula-connect-sick-card";
/** Ferie/fri: the vacations and the vacation requests. */
export const VACATION_CARD = "aula-connect-vacation-card";
/** The messages' threads. */
export const MESSAGES_CARD = "aula-connect-messages-card";
/** The gallery's albums and pictures. */
export const GALLERY_CARD = "aula-connect-gallery-card";
/** The contact lists' element. */
export const CONTACTS_CARD = "aula-connect-contacts-card";
/** Fravær: sickness, vacations and vacation requests in one card. */
export const ABSENCE_CARD = "aula-connect-absence-card";

/** A person whose name and picture stand in for a child's. */
export interface PersonFor {
  /** The child's id. */
  readonly child: number;
  /** The `person` entity. */
  readonly person: string;
}

/**
 * The views the overview's tiles go to, relative to the dashboard unless they begin with "/";
 * null for a tile left out.
 */
export interface Paths {
  /** The Important page. */
  readonly important: string | null;
  /** The week plan. */
  readonly weekplan: string | null;
  /** The week. */
  readonly week: string | null;
  /** Fravær: sickness, vacations and vacation requests. */
  readonly absence: string | null;
  /** The news feed. */
  readonly news: string | null;
  /** The gallery. */
  readonly gallery: string | null;
  /** The messages. */
  readonly messages: string | null;
  /** The contact lists. */
  readonly contacts: string | null;
}

/** Fravær's icon, on the overview's tile and the dashboard's view. */
export const ABSENCE_ICON = "mdi:calendar-account-outline";

/** The messages' icon, on the overview's tile and the dashboard's view. */
export const MESSAGES_ICON = "mdi:email-outline";

/** The contact lists' icon, on the overview's tile and the dashboard's view. */
export const CONTACTS_ICON = "mdi:card-account-phone-outline";

/** The gallery's icon, on the overview's tile and the dashboard's view. */
export const GALLERY_ICON = "mdi:image-multiple-outline";

/** The news feed's icon, on the overview's tile and the dashboard's view. */
export const NEWS_ICON = "mdi:newspaper-variant-outline";

/** The views the dashboard strategy makes, and the overview goes to by default. */
export const DEFAULT_PATHS: { readonly [key in keyof Paths]: string } = {
  important: "vigtigt",
  weekplan: "ugeplan",
  week: "uge",
  absence: "fravaer",
  news: "nyheder",
  gallery: "billeder",
  messages: "beskeder",
  contacts: "kontakter",
};

/** A guardian, the Home Assistant user that is them, and the `person` entity with their picture. */
export interface GuardianFor {
  /** The guardian, by the name Aula Connect gives their entry. */
  readonly guardian: string;
  /** The Home Assistant user that is the guardian, by name or id; undefined for none. */
  readonly user: string | undefined;
  /** The `person` entity with the guardian's picture; undefined for none. */
  readonly person: string | undefined;
}

/** The children's bar's configuration. */
export interface ChildrenBarConfig extends CommonConfig {
  /** People standing in for children. */
  readonly people: readonly PersonFor[];
  /** The guardians, the Home Assistant users that are them, and their pictures. */
  readonly guardians: readonly GuardianFor[];
  /**
   * The minutes without a touch after which a guardian chosen goes back to the one the cards show
   * for by themselves; 0 or less keeps the one chosen.
   */
  readonly guardianReset: number;
  /** Whether the bar has the switch between the overview's looks. */
  readonly lookSwitch: boolean;
}

/** The overview's configuration. */
export interface OverviewConfig extends ActionConfig {
  /** The look, where the card keeps one of its own; undefined to follow the children's bar. */
  readonly look: Look | undefined;
  /** The views its tiles go to. */
  readonly paths: Paths;
  /** Icons for things to bring, by the thing, over the built-in ones. */
  readonly packIcons: Readonly<Record<string, string>>;
  /** How the rows show what is important. */
  readonly rows: LookSettings;
  /** How the columns show what is important. */
  readonly columns: LookSettings;
  /** How the board shows what is important, and the school hours. */
  readonly board: BoardSettings;
}

/** The thread a child's illness is written about in. */
export interface SickThread {
  /** The child's id. */
  readonly child: number;
  /** Aula's id of the thread. */
  readonly thread: number;
}

/** The configuration of the cards that act on Aula: the sick, vacation and requests cards. */
export interface ActionConfig extends CommonConfig {
  /** The message about the illness, `{name}` standing for the child's first name. */
  readonly sickMessage: string | undefined;
  /** The thread each child's illness is written about in, over the one last written in. */
  readonly sickThreads: readonly SickThread[];
  /** Whether a report goes on to writing a message, rather than offering it. */
  readonly sickWrite: boolean;
  /** The guardian to act as, by the name Aula Connect gives the entry; undefined for the last used. */
  readonly sender: string | undefined;
}

// The visual editor writes an emptied field as an empty text or null.
function absent(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/** Reads `people`: children and the `person` entities standing in for them. */
export function parsePeople(value: unknown, lenient = false): PersonFor[] {
  if (absent(value)) return [];
  if (!Array.isArray(value)) throw new Error("people: must be a list of children and people");
  return (value as unknown[]).flatMap((item, index) => {
    const name = `people[${String(index)}]`;
    if (!isRecord(item)) throw new Error(`${name}: must be a mapping of child and person`);
    const child = typeof item.child === "string" ? Number(item.child) : item.child;
    const person = typeof item.person === "string" ? item.person.trim() : "";
    if (
      typeof child !== "number" ||
      !Number.isSafeInteger(child) ||
      !/^person\.\w+$/.test(person)
    ) {
      if (lenient) return [];
      throw new Error(
        typeof child !== "number" || !Number.isSafeInteger(child)
          ? `${name}.child: must be a child id, such as 1001`
          : `${name}.person: must be a person, such as person.ida`,
      );
    }
    return [{ child, person }];
  });
}

/** Reads `guardians`: the guardians, the Home Assistant users that are them, and their pictures. */
export function parseGuardians(value: unknown, lenient = false): GuardianFor[] {
  if (absent(value)) return [];
  if (!Array.isArray(value)) throw new Error("guardians: must be a list of guardians");
  return (value as unknown[]).flatMap((item, index) => {
    const name = `guardians[${String(index)}]`;
    if (!isRecord(item)) throw new Error(`${name}: must be a mapping of guardian, user and person`);
    const text = (field: unknown): string | undefined =>
      typeof field === "string" && field.trim() !== "" ? field.trim() : undefined;
    const guardian = text(item.guardian);
    const person = text(item.person);
    if (guardian === undefined || (person !== undefined && !/^person\.\w+$/.test(person))) {
      if (lenient) return [];
      throw new Error(
        guardian === undefined
          ? `${name}.guardian: must be a guardian, as Aula Connect names their entry`
          : `${name}.person: must be a person, such as person.pat`,
      );
    }
    return [{ guardian, user: text(item.user), person }];
  });
}

/** Reads `guardian_reset`: minutes, 0 or less to keep a guardian chosen. */
export function parseGuardianReset(value: unknown): number {
  if (absent(value)) return DEFAULT_GUARDIAN_RESET;
  const minutes = typeof value === "string" ? Number(value) : value;
  if (typeof minutes !== "number" || !Number.isFinite(minutes))
    throw new Error("guardian_reset: must be a number of minutes, 0 or less to keep the choice");
  return minutes;
}

/** Reads `sick_threads`: the thread each child's illness is written about in. */
export function parseSickThreads(value: unknown, lenient = false): SickThread[] {
  if (absent(value)) return [];
  if (!Array.isArray(value))
    throw new Error("sick_threads: must be a list of children and threads");
  return (value as unknown[]).flatMap((item, index) => {
    const name = `sick_threads[${String(index)}]`;
    if (!isRecord(item)) throw new Error(`${name}: must be a mapping of child and thread`);
    // The editor's choices are text; YAML has numbers.
    const [child, thread] = [item.child, item.thread].map((id) =>
      typeof id === "string" && id.trim() !== "" ? Number(id) : id,
    );
    const valid = (id: unknown): id is number =>
      typeof id === "number" && Number.isSafeInteger(id) && id > 0;
    if (!valid(child) || !valid(thread)) {
      if (lenient) return [];
      throw new Error(
        valid(child)
          ? `${name}.thread: must be a thread's id, such as 12345`
          : `${name}.child: must be a child id, such as 1001`,
      );
    }
    return [{ child, thread }];
  });
}

/** Reads `look`: rows, columns or board; undefined to follow the children's bar. */
export function parseLook(value: unknown): Look | undefined {
  if (absent(value)) return undefined;
  const look = LOOKS.find((item) => item === value);
  if (look === undefined) throw new Error("look: must be rows, columns or board");
  return look;
}

/** Reads a true or false that is true unless set to false. */
export function parseFlag(value: unknown, name: string): boolean {
  if (absent(value)) return true;
  if (typeof value !== "boolean") throw new Error(`${name}: must be true or false`);
  return value;
}

// The week plan has no tile unless it is given a path, as the week shows its notes.
const DEFAULT_TILES: Paths = { ...DEFAULT_PATHS, weekplan: null };

/** Reads `paths`: the views the overview's tiles go to. */
export function parsePaths(value: unknown): Paths {
  if (absent(value)) return DEFAULT_TILES;
  if (!isRecord(value))
    throw new Error(
      "paths: must be a mapping of important, weekplan, week, absence, news, gallery, messages and contacts",
    );
  const paths: { -readonly [key in keyof Paths]: string | null } = { ...DEFAULT_TILES };
  for (const [key, path] of Object.entries(value)) {
    if (!(key in DEFAULT_PATHS))
      throw new Error(
        `paths: unknown key "${key}"; the keys are important, weekplan, week, absence, news, gallery, messages and contacts`,
      );
    if (absent(path)) continue;
    if (path === false) paths[key as keyof Paths] = null;
    else if (typeof path !== "string")
      throw new Error(`paths.${key}: must be a view's path, or false to leave the tile out`);
    else paths[key as keyof Paths] = path.trim();
  }
  return paths;
}

function oneOf<T extends string>(
  value: unknown,
  name: string,
  values: readonly [T, T],
  fallback: T,
): T {
  if (absent(value)) return fallback;
  const found = values.find((item) => item === value);
  if (found === undefined) throw new Error(`${name}: must be ${values[0]} or ${values[1]}`);
  return found;
}

/**
 * Reads how a look of the overview, `look`, is set: `important` and `important_max`, and the
 * board's `clock`; what is left out is the look's default.
 */
export function parseLookSettings(value: unknown, look: "rows" | "columns"): LookSettings;
export function parseLookSettings(value: unknown, look: "board"): BoardSettings;
export function parseLookSettings(
  value: unknown,
  look: "rows" | "columns" | "board",
): LookSettings | BoardSettings {
  const defaults: LookSettings & Partial<BoardSettings> = LOOK_DEFAULTS[look];
  if (absent(value)) return defaults;
  if (!isRecord(value)) throw new Error(`${look}: must be a mapping of its settings`);
  const keys =
    defaults.clock === undefined
      ? ["important", "important_max"]
      : ["important", "important_max", "clock"];
  const unknown = Object.keys(value).find((key) => !keys.includes(key));
  if (unknown !== undefined)
    throw new Error(`${look}: unknown key "${unknown}"; the keys are ${keys.join(", ")}`);
  const max = value.important_max;
  if (
    !absent(max) &&
    (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > MAX_NOTES)
  )
    throw new Error(`${look}.important_max: must be a whole number from 1 to ${String(MAX_NOTES)}`);
  const settings: LookSettings = {
    important: oneOf(value.important, `${look}.important`, ["list", "button"], defaults.important),
    max: typeof max === "number" ? max : defaults.max,
  };
  return defaults.clock === undefined
    ? settings
    : {
        ...settings,
        clock: oneOf(value.clock, `${look}.clock`, ["digital", "analog"], defaults.clock),
      };
}

/**
 * Reads `pack_icons`: things to bring and their mdi icons, as a list of `thing` and `icon`, or a
 * mapping of things to icons. With `lenient`, an entry still being filled in is left out.
 */
export function parsePackIcons(value: unknown, lenient = false): Record<string, string> {
  if (absent(value)) return {};
  let entries: [string, unknown, string][];
  if (Array.isArray(value))
    entries = (value as unknown[]).map((item, index) => {
      const name = `pack_icons[${String(index)}]`;
      if (!isRecord(item)) throw new Error(`${name}: must be a mapping of thing and icon`);
      return [typeof item.thing === "string" ? item.thing : "", item.icon, name];
    });
  else if (isRecord(value))
    entries = Object.entries(value).map(([thing, icon]) => [thing, icon, `pack_icons.${thing}`]);
  else throw new Error("pack_icons: must be a list of things and icons");
  const icons: Record<string, string> = {};
  for (const [thing, icon, name] of entries) {
    const valid = typeof icon === "string" && /^mdi:[a-z0-9-]+$/.test(icon.trim());
    if (thing.trim() === "" || !valid) {
      if (lenient) continue;
      throw new Error(
        thing.trim() === ""
          ? `${name}.thing: must be a thing to bring, such as Idrætstaske`
          : `${name}: must be an icon, such as mdi:tshirt-crew-outline`,
      );
    }
    icons[thing.trim().toLowerCase()] = icon.trim();
  }
  return icons;
}

/** Reads an optional text: undefined when it is absent or blank. */
export function parseText(value: unknown, name: string): string | undefined {
  if (absent(value)) return undefined;
  if (typeof value !== "string") throw new Error(`${name}: must be a text`);
  return value.trim() === "" ? undefined : value.trim();
}

/**
 * Checks the children's bar's configuration and fills in its defaults.
 *
 * @throws Error naming the first invalid key.
 */
export function resolveChildrenConfig(config: unknown, lenient = false): ChildrenBarConfig {
  const raw = configRecord(config);
  return {
    ...resolveCommon(raw, lenient),
    people: parsePeople(raw.people, lenient),
    guardians: parseGuardians(raw.guardians, lenient),
    guardianReset: parseGuardianReset(raw.guardian_reset),
    lookSwitch: parseFlag(raw.look_switch, "look_switch"),
  };
}

/**
 * Checks the overview's configuration and fills in its defaults.
 *
 * @throws Error naming the first invalid key.
 */
export function resolveOverviewConfig(config: unknown, lenient = false): OverviewConfig {
  const raw = configRecord(config);
  return {
    ...resolveActionConfig(raw, lenient),
    look: parseLook(raw.look),
    paths: parsePaths(raw.paths),
    packIcons: parsePackIcons(raw.pack_icons, lenient),
    rows: parseLookSettings(raw.rows, "rows"),
    columns: parseLookSettings(raw.columns, "columns"),
    board: parseLookSettings(raw.board, "board"),
  };
}

/**
 * Checks the Important page's configuration and fills in its defaults.
 *
 * @throws Error naming the first invalid key.
 */
export function resolveImportantConfig(config: unknown, lenient = false): CommonConfig {
  return resolveCommon(configRecord(config), lenient);
}

/**
 * Checks the configuration of a card that acts on Aula and fills in its defaults.
 *
 * @throws Error naming the first invalid key.
 */
export function resolveActionConfig(config: unknown, lenient = false): ActionConfig {
  const raw = configRecord(config);
  return {
    ...resolveCommon(raw, lenient),
    sickMessage: parseText(raw.sick_message, "sick_message"),
    sickThreads: parseSickThreads(raw.sick_threads, lenient),
    sickWrite: parseFlag(raw.sick_write, "sick_write"),
    sender: parseText(raw.sender, "sender"),
  };
}

/** One of the family's cards, by its element. */
export type FamilyCard =
  | typeof CHILDREN_CARD
  | typeof OVERVIEW_CARD
  | typeof IMPORTANT_CARD
  | typeof NEWS_CARD
  | typeof HOURS_CARD
  | typeof SICK_CARD
  | typeof VACATION_CARD
  | typeof ABSENCE_CARD
  | typeof GALLERY_CARD
  | typeof MESSAGES_CARD
  | typeof CONTACTS_CARD;

const FORMS: Readonly<Record<FamilyCard, readonly FieldName[]>> = {
  [CHILDREN_CARD]: ["children", "people", "guardians", "guardian_reset", "look_switch", "size"],
  [OVERVIEW_CARD]: [
    "children",
    "look",
    "rows",
    "columns",
    "board",
    "switch_time",
    "size",
    "sick_write",
    "sick_message",
    "sick_threads",
    "sender",
    "packing_group",
    "subject_names_group",
  ],
  [IMPORTANT_CARD]: ["children", "size", "subject_names_group"],
  [NEWS_CARD]: ["children", "size"],
  [HOURS_CARD]: ["children", "size"],
  [SICK_CARD]: ["children", "sick_write", "sick_message", "sick_threads", "sender", "size"],
  [VACATION_CARD]: ["children", "sender", "size"],
  [ABSENCE_CARD]: ["children", "sick_write", "sick_message", "sick_threads", "sender", "size"],
  [GALLERY_CARD]: ["children", "size"],
  [MESSAGES_CARD]: ["children", "size"],
  [CONTACTS_CARD]: ["children", "size"],
};

const RESOLVE: Readonly<Record<FamilyCard, (config: unknown, lenient: boolean) => unknown>> = {
  [CHILDREN_CARD]: resolveChildrenConfig,
  [OVERVIEW_CARD]: resolveOverviewConfig,
  [IMPORTANT_CARD]: resolveImportantConfig,
  [NEWS_CARD]: resolveImportantConfig,
  [HOURS_CARD]: resolveImportantConfig,
  [SICK_CARD]: resolveActionConfig,
  [VACATION_CARD]: resolveActionConfig,
  [ABSENCE_CARD]: resolveActionConfig,
  [GALLERY_CARD]: resolveImportantConfig,
  [MESSAGES_CARD]: resolveImportantConfig,
  [CONTACTS_CARD]: resolveImportantConfig,
};

/** Returns the form of one of the family's cards, by its element. */
export function familyForm(card: FamilyCard): ConfigForm {
  return configForm(FORMS[card], RESOLVE[card]);
}
