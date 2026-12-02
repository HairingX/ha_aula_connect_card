/**
 * The configuration keys the cards share: how each is checked, and its default. An error names
 * the key and what it must be; Home Assistant shows it as an error card, and the visual editor
 * falls back to YAML with it.
 *
 * @packageDocumentation
 */

import type { PackRule } from "../model/pack.ts";
import type { MergeMode, SubjectName } from "../model/subjects.ts";
import {
  EVERY_CHILD,
  REACH_KINDS,
  thingKey,
  withoutCycles,
  type Reach,
  type ReachKind,
  type Thing,
} from "../model/things.ts";

/** The switch time when none is configured: noon, in minutes since midnight. */
export const DEFAULT_SWITCH = 12 * 60;

/** What every card's configuration resolves to. */
export interface CommonConfig {
  /** The child ids to show; every child when empty. */
  readonly children: readonly number[];
  /** The switch time in minutes since midnight; null to keep today in focus all day. */
  readonly switchAt: number | null;
  /** Names for subjects, over the built-in ones. */
  readonly subjectNames: readonly SubjectName[];
  /** Whether the built-in names write the common abbreviations out. */
  readonly expandAbbreviations: boolean;
  /** The things to bring when a subject is on the timetable. */
  readonly packing: readonly PackRule[];
  /** The things defined once, by name. */
  readonly things: readonly Thing[];
  /** Icons for things to bring, by the thing in lower case, under the things' own. */
  readonly packIcons: Readonly<Record<string, string>>;
}

/** Tells whether a value is a mapping, as YAML writes one. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The visual editor writes an emptied field as an empty text or null.
function absent(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

function list(value: unknown, name: string, what: string): unknown[] {
  if (absent(value)) return [];
  if (!Array.isArray(value)) throw new Error(`${name}: must be a list of ${what}`);
  return value as unknown[];
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** Checks the configuration is a mapping. */
export function configRecord(config: unknown): Record<string, unknown> {
  if (!isRecord(config)) throw new Error("The configuration must be a mapping");
  return config;
}

/** Reads `children`, or the key `name` names: child ids, which are numbers. */
export function parseChildren(value: unknown, name = "children"): number[] {
  return list(value, name, "child ids").map((item) => {
    if (typeof item !== "number" || !Number.isSafeInteger(item) || item < 0) {
      throw new Error(
        `${name}: ${JSON.stringify(item)} is not a child id, which is a number such as 1001`,
      );
    }
    return item;
  });
}

/**
 * Reads the `for` and `children` of the row `name`: every child, only the children ticked, or
 * every child but those. Undefined where the row says neither.
 */
export function parseReach(row: Record<string, unknown>, name: string): Reach | undefined {
  const kind = text(row.for);
  if (kind !== undefined && !(REACH_KINDS as readonly string[]).includes(kind))
    throw new Error(`${name}.for: must be all, only or except`);
  const children = parseChildren(row.children, `${name}.children`);
  if (kind === undefined && absent(row.children)) return undefined;
  return { for: (kind ?? "all") as ReachKind, children };
}

/**
 * Reads `switch_time`: "HH:MM", "HH.MM" or "HH:MM:SS", seconds ignored, or "HH", a whole hour;
 * or a whole number: 0 to 23 an hour, 60 to 1439 minutes after midnight, as YAML 1.1 reads an
 * unquoted 12:00 (720), and 3600 to 86399 seconds, as it reads 12:00:00 (43200). Midnight turns
 * the switch off.
 */
export function parseSwitchTime(value: unknown): number | null {
  if (absent(value)) return DEFAULT_SWITCH;
  let minutes: number | undefined;
  if (typeof value === "string") {
    const match = /^(\d{1,2})(?:[:.](\d{2})(?::(\d{2}))?)?$/.exec(value.trim());
    if (match) {
      const hours = Number(match[1]);
      const mins = Number(match[2] ?? 0);
      if (hours < 24 && mins < 60 && Number(match[3] ?? 0) < 60) minutes = hours * 60 + mins;
    }
  } else if (typeof value === "number" && Number.isSafeInteger(value)) {
    if (value >= 0 && value < 24) minutes = value * 60;
    else if (value >= 60 && value < 1440) minutes = value;
    else if (value >= 3600 && value < 86_400) minutes = Math.floor(value / 60);
  }
  if (minutes === undefined) {
    throw new Error(`switch_time: ${JSON.stringify(value)} is not a time; write it as "12:00"`);
  }
  return minutes === 0 ? null : minutes;
}

/** Reads `expand_abbreviations`: true unless set to false. */
export function parseExpand(value: unknown): boolean {
  if (absent(value)) return true;
  if (typeof value !== "boolean") throw new Error("expand_abbreviations: must be true or false");
  return value;
}

function entry(value: unknown, name: string, keys: readonly string[]): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`${name}: must be a mapping`);
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      const named = `${keys.slice(0, -1).join(", ")} and ${String(keys.at(-1))}`;
      throw new Error(`${name}: unknown key "${key}"; the keys are ${named}`);
    }
  }
  return value;
}

/**
 * Reads `packing`: subjects and the things to bring for them, as a list or one text. `lenient`
 * leaves out a row without a subject or a thing, as the editor has while one is being added.
 */
export function parsePacking(value: unknown, lenient = false): PackRule[] {
  return list(value, "packing", "subjects and things").flatMap((item, index) => {
    const name = `packing[${String(index)}]`;
    const rule = entry(item, name, ["subject", "items", "for", "children"]);
    const reach = parseReach(rule, name);
    const subject = text(rule.subject);
    const raw =
      typeof rule.items === "string" ? [rule.items] : list(rule.items, `${name}.items`, "things");
    const items = raw
      .filter((thing) => !absent(thing))
      .map((thing) => {
        const value = text(thing);
        if (value === undefined) throw new Error(`${name}.items: must be things to bring`);
        return value;
      });
    // A row of the editor's list still being filled in is left out, while the editor stays; the
    // card itself says what it lacks.
    if (subject === undefined || items.length === 0) {
      if (lenient) return [];
      throw new Error(
        subject === undefined
          ? `${name}.subject: must be a subject`
          : `${name}.items: must name at least one thing`,
      );
    }
    return [reach === undefined ? { subject, items } : { subject, items, reach }];
  });
}

const ICON = /^mdi:[a-z0-9-]+$/;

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
    const valid = typeof icon === "string" && ICON.test(icon.trim());
    if (thing.trim() === "" || !valid) {
      if (lenient) continue;
      throw new Error(
        thing.trim() === ""
          ? `${name}.thing: must be a thing to bring, such as Idrætstaske`
          : `${name}: must be an icon, such as mdi:tshirt-crew-outline`,
      );
    }
    icons[thingKey(thing)] = icon.trim();
  }
  return icons;
}

function parts(value: unknown, name: string, lenient: boolean): Thing["contents"] {
  return list(value, name, "things").flatMap((item, index) => {
    const part = `${name}[${String(index)}]`;
    const row = entry(item, part, ["thing", "for", "children"]);
    const reach = parseReach(row, part) ?? EVERY_CHILD;
    const thing = text(row.thing);
    if (thing === undefined) {
      if (lenient) return [];
      throw new Error(`${part}.thing: must name a thing, such as Håndklæde`);
    }
    return [{ thing, reach }];
  });
}

/**
 * Reads `things`: each thing once, by a name no other has, ignoring case, with its icon, its
 * text and what it holds for which children. A thing that holds itself, at any depth, does not.
 * `lenient` leaves out a thing without a name, or named twice, and a part naming no thing, as
 * the editor has while one is being added.
 */
export function parseThings(value: unknown, lenient = false): Thing[] {
  const named = new Set<string>();
  const things = list(value, "things", "things").flatMap((item, index) => {
    const name = `things[${String(index)}]`;
    const row = entry(item, name, ["name", "icon", "text", "contents"]);
    const icon = absent(row.icon) ? undefined : text(row.icon);
    if (icon === undefined ? !absent(row.icon) : !ICON.test(icon))
      throw new Error(`${name}.icon: must be an icon, such as mdi:bag-personal`);
    if (!absent(row.text) && typeof row.text !== "string")
      throw new Error(`${name}.text: must be a text`);
    const contents = parts(row.contents, `${name}.contents`, lenient);
    const called = text(row.name);
    if (called === undefined || named.has(thingKey(called))) {
      if (lenient) return [];
      throw new Error(
        called === undefined
          ? `${name}.name: must be a name, such as Idrætstaske`
          : `${name}.name: another thing is named ${called}`,
      );
    }
    named.add(thingKey(called));
    return [{ name: called, icon, text: text(row.text), contents }];
  });
  return withoutCycles(things);
}

// A colour as a text such as "#e57373", or as the editor's colour picker gives it: [229, 115, 115].
// Written but empty, it takes the subject's colour away; left out, it keeps the built-in one.
function color(value: unknown, name: string): string | null | undefined {
  if (value === undefined) return undefined;
  if (absent(value)) return null;
  const hex = text(value)?.toLowerCase();
  if (hex && /^#[0-9a-f]{6}$/.test(hex)) return hex;
  if (Array.isArray(value) && value.length === 3) {
    const parts = value.map((part) => (typeof part === "number" ? Math.round(part) : -1));
    if (parts.every((part) => part >= 0 && part <= 255)) return `rgb(${parts.join(" ")})`;
  }
  throw new Error(`${name}.color: must be a colour such as "#e57373"`);
}

const MERGES: readonly MergeMode[] = ["overlap", "equal", "never"];

/**
 * Reads `subject_names`: lesson titles in Aula, and the name, colour and way of merging to give
 * them. `lenient` leaves out a row without a title, or with nothing to give it, as the editor has
 * while one is being added.
 */
export function parseSubjectNames(value: unknown, lenient = false): SubjectName[] {
  return list(value, "subject_names", "names").flatMap((item, index) => {
    const name = `subject_names[${String(index)}]`;
    const row = entry(item, name, ["aula", "name", "color", "merge"]);
    const aula = text(row.aula);
    const shown = text(row.name);
    const given = color(row.color, name);
    const merge = text(row.merge);
    if (merge !== undefined && !(MERGES as readonly string[]).includes(merge))
      throw new Error(`${name}.merge: must be overlap, equal or never`);
    if (aula === undefined || (shown === undefined && given === undefined && merge === undefined)) {
      if (lenient) return [];
      throw new Error(
        aula === undefined
          ? `${name}.aula: must be a lesson title`
          : `${name}: must give a name, a color or how it merges`,
      );
    }
    return [{ aula, name: shown, color: given, merge: merge as MergeMode | undefined }];
  });
}

/**
 * Reads the keys every card has. Keys the card does not know are left to Home Assistant.
 * `lenient` leaves out the rows the editor is still filling in.
 */
export function resolveCommon(config: Record<string, unknown>, lenient = false): CommonConfig {
  return {
    children: parseChildren(config.children),
    switchAt: parseSwitchTime(config.switch_time),
    subjectNames: parseSubjectNames(config.subject_names, lenient),
    expandAbbreviations: parseExpand(config.expand_abbreviations),
    packing: parsePacking(config.packing, lenient),
    things: parseThings(config.things, lenient),
    packIcons: parsePackIcons(config.pack_icons, lenient),
  };
}
