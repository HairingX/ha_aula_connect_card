/**
 * The dashboard's visual editor, as schemas for Home Assistant's own form. The choices come from
 * what has been seen on the page: the children, the language, the threads, and the subjects.
 *
 * @packageDocumentation
 */

import {
  knownChildren,
  knownLessonTitles,
  knownNoteSubjects,
  knownThreads,
  rememberedLanguage,
} from "../core/memory.ts";
import { translator, type TextKey, type Translate } from "../core/i18n.ts";
import type { Child, Thread } from "../core/types.ts";
import { subjectNamer } from "../model/subjects.ts";
import { REACH_KINDS, thingKey } from "../model/things.ts";
import { configRecord, isRecord } from "./common.ts";
import { LOOK_DEFAULTS, MAX_NOTES, type LookSettings } from "./looks.ts";

/** A field or group of Home Assistant's form, as far as the editor uses them. */
export type FormSchema =
  | {
      /** The configuration key the field edits. */
      readonly name: string;
      /** Whether the field must have a value. */
      readonly required?: boolean;
      /** The value shown while the key is absent. */
      readonly default?: unknown;
      /** When the field is shown, as Home Assistant's form conditions say. */
      readonly visible?: Readonly<Record<string, unknown>>;
      /** Home Assistant's selector of the field. */
      readonly selector: Readonly<Record<string, unknown>>;
    }
  | {
      /** The group's name; with `flatten`, its fields are the configuration's own. */
      readonly name: string;
      /** A group that opens and closes. */
      readonly type: "expandable";
      /** The group's title. */
      readonly title: string;
      /** The group's mdi icon. */
      readonly icon?: string;
      /** Whether the group's fields edit the configuration itself, not a mapping in it. */
      readonly flatten: boolean;
      /** The group's fields. */
      readonly schema: readonly FormSchema[];
    };

/** A form for Home Assistant's `ha-form`: its fields, their labels and help, and its check. */
export interface ConfigForm {
  /** The form's fields, top to bottom. */
  readonly schema: readonly FormSchema[];
  /** Returns a field's label; Home Assistant's own when undefined. */
  readonly computeLabel: (schema: {
    name: string;
    selector?: Readonly<Record<string, unknown>>;
  }) => string | undefined;
  /** Returns a field's help text, if any; an expandable's becomes a paragraph in it. */
  readonly computeHelper: (schema: {
    name: string;
    selector?: Readonly<Record<string, unknown>>;
  }) => string | undefined;
  /** Throws for a configuration the form cannot edit, with the reason: the cards' own check. */
  readonly assertConfig: (config: unknown) => void;
}

// Every field has a label: Home Assistant shows the key's name in place of an empty one.
const LABELS: Readonly<Record<string, TextKey>> = {
  children: "editorChildren",
  switch_time: "editorSwitch",
  packing: "editorPackingList",
  things: "editorThings",
  pack_icons: "editorPackIcons",
  subject_names: "editorSubjectNamesList",
  expand_abbreviations: "editorExpand",
  people: "editorPeople",
  important: "editorImportant",
  important_max: "editorImportantMax",
  clock: "editorClock",
  sick_message: "editorSickMessage",
  sick_write: "editorSickWrite",
  sick_threads: "editorSickThreads",
  sender: "editorSender",
  sick: "editorDashboardSick",
  vacation: "editorDashboardVacation",
};

const HELPERS: Readonly<Record<string, TextKey>> = {
  children: "editorChildrenHelper",
  switch_time: "editorSwitchHelper",
  packing_group: "editorPackingHelper",
  things: "editorThingsHelper",
  pack_icons: "editorPackIconsHelper",
  subject_names_group: "editorSubjectNamesHelper",
  people: "editorPeopleHelper",
  important: "editorImportantHelper",
  important_max: "editorImportantMaxHelper",
  clock: "editorClockHelper",
  sick_message: "editorSickMessageHelper",
  sick_threads: "editorSickThreadsHelper",
  sender: "editorSenderHelper",
};

/** The editor's fields, by name. */
export type FieldName =
  | "children"
  | "switch_time"
  | "packing_group"
  | "subject_names_group"
  | "people"
  | "rows"
  | "columns"
  | "board"
  | "sick_message"
  | "sick_write"
  | "sick_threads"
  | "sender"
  | "sick"
  | "vacation";

// The threads the children can be written about in that can be replied in, each named by its
// children, its subject and the first of its staff.
function threadChoices(children: readonly Child[]): { value: string; label: string }[] {
  const found = new Map<string, { names: string[]; thread: Thread }>();
  for (const child of children)
    for (const thread of knownThreads().get(child.child_id) ?? []) {
      if (!thread.can_reply) continue;
      const id = String(thread.thread_id);
      const known = found.get(id) ?? { names: [], thread };
      if (!known.names.includes(child.first_name)) known.names.push(child.first_name);
      found.set(id, known);
    }
  return [...found].map(([value, { names, thread }]) => ({
    value,
    label: [names.join(", "), thread.subject, ...thread.employees.slice(0, 2)]
      .filter(Boolean)
      .join(" · "),
  }));
}

// A look of the overview's own settings, in a group that edits the mapping named after the look.
function lookGroup(
  name: "rows" | "columns" | "board",
  title: string,
  icon: string,
  defaults: LookSettings,
  t: Translate,
  more: readonly FormSchema[] = [],
): FormSchema {
  return {
    name,
    type: "expandable",
    flatten: false,
    title,
    icon,
    schema: [
      {
        name: "important",
        default: defaults.important,
        selector: {
          select: {
            mode: "list",
            options: [
              { value: "list", label: t("importantList") },
              { value: "button", label: t("importantButton") },
            ],
          },
        },
      },
      {
        name: "important_max",
        default: defaults.max,
        selector: { number: { min: 1, max: MAX_NOTES, mode: "box" } },
      },
      ...more,
    ],
  };
}

const REACH_LABELS = { all: "reachAll", only: "reachOnly", except: "reachExcept" } as const;

function rows(config: unknown, key: string): unknown[] {
  return isRecord(config) && Array.isArray(config[key]) ? (config[key] as unknown[]) : [];
}

function nameOf(thing: unknown): string {
  return isRecord(thing) && typeof thing.name === "string" ? thing.name.trim() : "";
}

/** Returns the names of the things written in a configuration, each once, in order. */
export function thingNames(config: unknown): string[] {
  const names = new Map<string, string>();
  for (const name of rows(config, "things").map(nameOf))
    if (name !== "" && !names.has(thingKey(name))) names.set(thingKey(name), name);
  return [...names.values()];
}

/**
 * Returns the configuration `after` an edit of `before`, where the edit renamed one thing, with
 * every other thing's part and every packing rule's thing naming it by its new name. An edit that
 * renames no thing, or several, as moving one does, is returned as it is.
 */
export function followRename(
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const old = rows(before, "things").map(nameOf);
  const now = rows(after, "things").map(nameOf);
  const changed = now.flatMap((name, index) => (name === old[index] ? [] : [index]));
  const [at] = changed;
  if (old.length !== now.length || at === undefined || changed.length > 1) return after;
  const from = thingKey(String(old[at]));
  const to = String(now[at]);
  // A name another thing still has, or one that was empty, is no thing renamed.
  if (
    from === "" ||
    to === "" ||
    now.some((name, index) => index !== at && thingKey(name) === from)
  )
    return after;
  const rename = (name: unknown): unknown =>
    typeof name === "string" && thingKey(name) === from ? to : name;
  const things = rows(after, "things").map((thing) =>
    isRecord(thing) && Array.isArray(thing.contents)
      ? {
          ...thing,
          contents: (thing.contents as unknown[]).map((part) =>
            isRecord(part) && rename(part.thing) !== part.thing ? { ...part, thing: to } : part,
          ),
        }
      : thing,
  );
  const packing = rows(after, "packing").map((rule) =>
    isRecord(rule) && rule.items !== undefined
      ? {
          ...rule,
          items: Array.isArray(rule.items)
            ? (rule.items as unknown[]).map(rename)
            : rename(rule.items),
        }
      : rule,
  );
  return { ...after, things, ...(Array.isArray(after.packing) ? { packing } : {}) };
}

// The children to tick, by their ids as numbers, as YAML has them: Home Assistant's checkboxes
// tick the option equal to it.
function childrenSelector(children: readonly Child[]): Readonly<Record<string, unknown>> {
  return {
    select: {
      multiple: true,
      mode: "list",
      options: children.map((child) => ({
        value: child.child_id,
        label: `${child.first_name} · ${child.institution_name}`,
      })),
    },
  };
}

// "Gælder for": every child, only those ticked, or all but those, with the children to tick.
function reachFields(
  children: readonly Child[],
  t: Translate,
): Readonly<Record<string, Readonly<Record<string, unknown>>>> {
  return {
    for: {
      label: t("editorReach"),
      default: "all",
      selector: {
        select: {
          mode: "list",
          options: REACH_KINDS.map((kind) => ({ value: kind, label: t(REACH_LABELS[kind]) })),
        },
      },
    },
    children: { label: t("editorReachChildren"), selector: childrenSelector(children) },
  };
}

function fields(t: Translate, config: unknown): Record<FieldName, FormSchema> {
  const children = knownChildren();
  const things = thingNames(config);
  const reach = reachFields(children, t);
  const namer = subjectNamer([]);
  const subjects = [
    ...new Set([...knownLessonTitles().map((title) => namer(title).name), ...knownNoteSubjects()]),
  ].sort((a, b) => a.localeCompare(b, "da"));
  return {
    children: { name: "children", selector: childrenSelector(children) },
    switch_time: { name: "switch_time", selector: { time: { no_second: true } } },
    packing_group: {
      name: "packing_group",
      type: "expandable",
      flatten: true,
      title: t("editorPacking"),
      icon: "mdi:bag-personal-outline",
      schema: [
        {
          name: "things",
          selector: {
            object: {
              multiple: true,
              label_field: "name",
              description_field: "text",
              fields: {
                name: { label: t("editorThingName"), required: true, selector: { text: {} } },
                icon: { label: t("editorPackIcon"), selector: { icon: {} } },
                text: { label: t("editorThingText"), selector: { text: { multiline: true } } },
                contents: {
                  label: t("editorThingContents"),
                  selector: {
                    object: {
                      multiple: true,
                      label_field: "thing",
                      fields: {
                        thing: {
                          label: t("editorThingPart"),
                          required: true,
                          // Chosen, never typed: a thing is linked to another by its name.
                          selector: { select: { mode: "dropdown", options: things } },
                        },
                        ...reach,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        {
          name: "packing",
          selector: {
            object: {
              multiple: true,
              label_field: "subject",
              description_field: "items",
              fields: {
                subject: {
                  label: t("editorPackingSubject"),
                  required: true,
                  selector: { select: { mode: "dropdown", custom_value: true, options: subjects } },
                },
                items: {
                  label: t("editorPackingItems"),
                  required: true,
                  // A thing written before things were defined stays as it is written.
                  selector: { select: { multiple: true, custom_value: true, options: things } },
                },
                ...reach,
              },
            },
          },
        },
        {
          name: "pack_icons",
          selector: {
            object: {
              multiple: true,
              label_field: "thing",
              fields: {
                thing: {
                  label: t("editorPackIconThing"),
                  required: true,
                  selector: { text: {} },
                },
                icon: {
                  label: t("editorPackIcon"),
                  required: true,
                  selector: { icon: {} },
                },
              },
            },
          },
        },
      ],
    },
    people: {
      name: "people",
      selector: {
        object: {
          multiple: true,
          label_field: "person",
          fields: {
            child: {
              label: t("editorPeopleChild"),
              required: true,
              selector: {
                select: {
                  mode: "dropdown",
                  options: children.map((child) => ({
                    value: String(child.child_id),
                    label: child.first_name,
                  })),
                },
              },
            },
            person: {
              label: t("editorPeoplePerson"),
              required: true,
              selector: { entity: { filter: { domain: "person" } } },
            },
          },
        },
      },
    },
    rows: lookGroup("rows", t("lookRows"), "mdi:view-agenda-outline", LOOK_DEFAULTS.rows, t),
    columns: lookGroup(
      "columns",
      t("lookColumns"),
      "mdi:view-column-outline",
      LOOK_DEFAULTS.columns,
      t,
    ),
    board: lookGroup("board", t("lookBoard"), "mdi:view-grid-outline", LOOK_DEFAULTS.board, t, [
      {
        name: "clock",
        default: LOOK_DEFAULTS.board.clock,
        selector: {
          select: {
            mode: "list",
            options: [
              { value: "digital", label: t("clockDigital") },
              { value: "analog", label: t("clockAnalog") },
            ],
          },
        },
      },
    ]),
    sick: { name: "sick", default: true, selector: { boolean: {} } },
    vacation: { name: "vacation", default: true, selector: { boolean: {} } },
    sick_message: { name: "sick_message", selector: { text: { multiline: true } } },
    sick_write: { name: "sick_write", default: true, selector: { boolean: {} } },
    sick_threads: {
      name: "sick_threads",
      selector: {
        object: {
          multiple: true,
          label_field: "thread",
          fields: {
            child: {
              label: t("editorPeopleChild"),
              required: true,
              selector: {
                select: {
                  mode: "dropdown",
                  options: children.map((child) => ({
                    value: String(child.child_id),
                    label: child.first_name,
                  })),
                },
              },
            },
            thread: {
              label: t("editorSickThread"),
              required: true,
              selector: {
                select: {
                  mode: "dropdown",
                  custom_value: true,
                  // Text, as the choice comes back so; a thread about several children once.
                  options: threadChoices(children),
                },
              },
            },
          },
        },
      },
    },
    sender: {
      name: "sender",
      selector: {
        select: {
          mode: "dropdown",
          custom_value: true,
          options: [...new Set(children.map((child) => child.guardian).filter(Boolean))],
        },
      },
    },
    subject_names_group: {
      name: "subject_names_group",
      type: "expandable",
      flatten: true,
      title: t("editorSubjectNames"),
      icon: "mdi:school-outline",
      schema: [
        { name: "expand_abbreviations", default: true, selector: { boolean: {} } },
        {
          name: "subject_names",
          selector: {
            object: {
              multiple: true,
              label_field: "name",
              description_field: "aula",
              fields: {
                aula: {
                  label: t("editorSubjectAula"),
                  required: true,
                  selector: {
                    select: { mode: "dropdown", custom_value: true, options: knownLessonTitles() },
                  },
                },
                name: { label: t("editorSubjectName"), selector: { text: {} } },
                color: { label: t("editorSubjectColor"), selector: { color_rgb: {} } },
                merge: {
                  label: t("editorSubjectMerge"),
                  selector: {
                    select: {
                      mode: "dropdown",
                      options: [
                        { value: "overlap", label: t("mergeOverlap") },
                        { value: "equal", label: t("mergeEqual") },
                        { value: "never", label: t("mergeNever") },
                      ],
                    },
                  },
                },
              },
            },
          },
        },
      ],
    },
  };
}

/** Throws for a time the form's time field cannot show, which shows only a time written as one. */
function assertShown(raw: Record<string, unknown>): void {
  if (typeof raw.switch_time === "number" || /^\s*\d+\s*$/.test(String(raw.switch_time))) {
    throw new Error('switch_time: write the time as "12:00" to set it here');
  }
  // The colour picker shows a colour given as [r, g, b], or none, only.
  const names = Array.isArray(raw.subject_names) ? (raw.subject_names as unknown[]) : [];
  const written = (row: unknown): unknown => (row as { color?: unknown } | null)?.color;
  if (names.map(written).some((color) => typeof color === "string" && color !== "")) {
    throw new Error("subject_names: write a colour as [229, 115, 115] to set it here");
  }
}

/**
 * Returns a form of the named fields, in order, checked by `resolve`, which leaves out the rows the
 * editor is still filling in. The things of `config` are what a thing is chosen from.
 */
export function configForm(
  names: readonly FieldName[],
  resolve: (config: unknown, lenient: boolean) => unknown,
  config: unknown = {},
): ConfigForm {
  const t = translator(rememberedLanguage());
  const all = fields(t, config);
  return {
    schema: names.map((name) => all[name]),
    computeLabel: (schema) => {
      const label = LABELS[schema.name];
      return label === undefined ? undefined : t(label);
    },
    computeHelper: (schema) => {
      const key = HELPERS[schema.name];
      return key === undefined ? undefined : t(key);
    },
    assertConfig: (config) => {
      resolve(config, true);
      assertShown(configRecord(config));
    },
  };
}
