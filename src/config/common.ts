/**
 * The configuration keys the cards share: how each is checked, and its default. An error names
 * the key and what it must be; Home Assistant shows it as an error card, and the visual editor
 * falls back to YAML with it.
 *
 * @packageDocumentation
 */

import type { MergeMode, SubjectName } from "../model/subjects.ts";

/** What every card's configuration resolves to. */
export interface CommonConfig {
  /** The child ids to show; every child when empty. */
  readonly children: readonly number[];
  /** Names for subjects, over the built-in ones. */
  readonly subjectNames: readonly SubjectName[];
  /** Whether the built-in names write the common abbreviations out. */
  readonly expandAbbreviations: boolean;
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
    subjectNames: parseSubjectNames(config.subject_names, lenient),
    expandAbbreviations: parseExpand(config.expand_abbreviations),
  };
}
