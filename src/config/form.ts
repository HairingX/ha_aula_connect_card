/**
 * The visual editor, as schemas for Home Assistant's own form. Home Assistant builds the form
 * without `hass` or the configuration, so the choices come from what the cards on the page have
 * seen: the children, the language, and the subjects.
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
import { DEFAULT_GUARDIAN_RESET } from "../core/selection.ts";
import { translator, type TextKey, type Translate } from "../core/i18n.ts";
import type { Child, Thread } from "../core/types.ts";
import { BLOCKS, ORDERED, type BlockId } from "../model/blocks.ts";
import { subjectNamer } from "../model/subjects.ts";
import { configRecord } from "./common.ts";
import { LOOK_DEFAULTS, MAX_NOTES, type LookSettings } from "./looks.ts";

/** A field or group of Home Assistant's form, as far as the cards use them. */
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

/** What a card's static `getConfigForm` returns. */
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
  /** Throws for a configuration the form cannot edit, with the reason: the card's own check. */
  readonly assertConfig: (config: unknown) => void;
}

/** The block names in the editor. */
export const BLOCK_LABELS: Readonly<Record<BlockId, TextKey>> = {
  task: "blockTask",
  pack: "blockPack",
  timetable: "blockTimetable",
  comment: "blockComment",
  events: "blockEvents",
  birthdays: "blockBirthdays",
};

// Every field has a label: Home Assistant shows the key's name in place of an empty one.
const LABELS: Readonly<Record<string, TextKey>> = {
  children: "editorChildren",
  weeks: "editorWeeks",
  order: "editorOrder",
  timetable: "editorTimetable",
  info_lines: "editorInfoLines",
  switch_time: "editorSwitch",
  size: "editorSize",
  notes: "editorNotes",
  group_by: "editorGroupBy",
  packing: "editorPackingList",
  pack_icons: "editorPackIcons",
  subject_names: "editorSubjectNamesList",
  expand_abbreviations: "editorExpand",
  people: "editorPeople",
  guardians: "editorGuardians",
  guardian_reset: "editorGuardianReset",
  look: "editorLook",
  important: "editorImportant",
  important_max: "editorImportantMax",
  clock: "editorClock",
  look_switch: "editorLookSwitch",
  sick_message: "editorSickMessage",
  sick_write: "editorSickWrite",
  sick_threads: "editorSickThreads",
  sender: "editorSender",
  sick: "editorDashboardSick",
  vacation: "editorDashboardVacation",
};

const HELPERS: Readonly<Record<string, TextKey>> = {
  children: "editorChildrenHelper",
  weeks: "editorWeeksHelper",
  order: "editorOrderHelper",
  timetable: "editorTimetableHelper",
  info_lines: "editorInfoLinesHelper",
  switch_time: "editorSwitchHelper",
  size: "editorSizeHelper",
  notes: "editorNotesHelper",
  group_by: "editorGroupByHelper",
  packing_group: "editorPackingHelper",
  pack_icons: "editorPackIconsHelper",
  subject_names_group: "editorSubjectNamesHelper",
  people: "editorPeopleHelper",
  guardians: "editorGuardiansHelper",
  guardian_reset: "editorGuardianResetHelper",
  look: "editorLookHelper",
  important: "editorImportantHelper",
  important_max: "editorImportantMaxHelper",
  clock: "editorClockHelper",
  sick_message: "editorSickMessageHelper",
  sick_write: "editorSickWriteHelper",
  sick_threads: "editorSickThreadsHelper",
  sender: "editorSenderHelper",
};

// A block's switch shares its name with a field of its own, such as the timetable's, whose label
// and help are not the switch's.
const isSwitch = (schema: { selector?: Readonly<Record<string, unknown>> }): boolean =>
  schema.selector !== undefined && "boolean" in schema.selector;

/** The editor's fields, by name. */
export type FieldName =
  | "children"
  | "weeks"
  | "order"
  | "show"
  | "timetable"
  | "info_lines"
  | "switch_time"
  | "size"
  | "notes"
  | "group_by"
  | "group_by_day"
  | "packing_group"
  | "subject_names_group"
  | "people"
  | "guardians"
  | "guardian_reset"
  | "look"
  | "rows"
  | "columns"
  | "board"
  | "look_switch"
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

function fields(t: Translate): Record<FieldName, FormSchema> {
  const children = knownChildren();
  const namer = subjectNamer([]);
  const subjects = [
    ...new Set([...knownLessonTitles().map((title) => namer(title).name), ...knownNoteSubjects()]),
  ].sort((a, b) => a.localeCompare(b, "da"));
  return {
    children: {
      name: "children",
      selector: {
        select: {
          multiple: true,
          mode: "list",
          // Numbers, as YAML has them: Home Assistant's checkboxes tick the option equal to it.
          options: children.map((child) => ({
            value: child.child_id,
            label: `${child.first_name} · ${child.institution_name}`,
          })),
        },
      },
    },
    weeks: {
      name: "weeks",
      selector: {
        select: {
          mode: "list",
          // Text: Home Assistant's radio list turns the value into text before it ticks the option
          // equal to it, and gives back text.
          options: [
            { value: "1", label: t("editorWeeksOne") },
            { value: "2", label: t("editorWeeksTwo") },
          ],
        },
      },
    },
    order: {
      name: "order",
      selector: {
        select: {
          multiple: true,
          reorder: true,
          // Husk is Vigtigt's, birthdays are said in the day's header and events in the
          // timetable: none is a block that could move.
          options: ORDERED.map((id) => ({
            value: id,
            label: t(BLOCK_LABELS[id]),
          })),
        },
      },
    },
    show: {
      name: "show",
      type: "expandable",
      flatten: false,
      title: t("editorShow"),
      icon: "mdi:eye-outline",
      schema: BLOCKS.map((id) => ({ name: id, default: true, selector: { boolean: {} } })),
    },
    timetable: {
      name: "timetable",
      selector: {
        select: {
          mode: "list",
          options: [
            { value: "compact", label: t("editorTimetableCompact") },
            { value: "full", label: t("editorTimetableFull") },
          ],
        },
      },
    },
    info_lines: { name: "info_lines", selector: { number: { min: 0, max: 50, mode: "box" } } },
    switch_time: { name: "switch_time", selector: { time: { no_second: true } } },
    size: {
      name: "size",
      selector: {
        select: {
          mode: "list",
          options: [
            { value: "normal", label: t("editorSizeNormal") },
            { value: "large", label: t("editorSizeLarge") },
          ],
        },
      },
    },
    notes: {
      name: "notes",
      selector: {
        select: {
          mode: "list",
          options: [
            { value: "tasks", label: t("notesTasks") },
            { value: "comments", label: t("notesComments") },
            { value: "all", label: t("notesAll") },
          ],
        },
      },
    },
    group_by: {
      name: "group_by",
      selector: {
        select: {
          mode: "list",
          options: [
            { value: "child", label: t("groupByChild") },
            { value: "block", label: t("groupByBlock") },
          ],
        },
      },
    },
    group_by_day: {
      name: "group_by",
      selector: {
        select: {
          mode: "list",
          options: [
            { value: "child", label: t("groupByChild") },
            { value: "day", label: t("groupByDay") },
          ],
        },
      },
    },
    packing_group: {
      name: "packing_group",
      type: "expandable",
      flatten: true,
      title: t("editorPacking"),
      icon: "mdi:bag-personal-outline",
      schema: [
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
                  selector: { text: { multiple: true } },
                },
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
    guardians: {
      name: "guardians",
      selector: {
        object: {
          multiple: true,
          label_field: "guardian",
          fields: {
            guardian: {
              label: t("editorGuardiansGuardian"),
              required: true,
              selector: {
                select: {
                  mode: "dropdown",
                  custom_value: true,
                  options: [...new Set(children.map((child) => child.guardian).filter(Boolean))],
                },
              },
            },
            user: {
              label: t("editorGuardiansUser"),
              selector: { text: {} },
            },
            person: {
              label: t("editorGuardiansPerson"),
              selector: { entity: { filter: { domain: "person" } } },
            },
          },
        },
      },
    },
    guardian_reset: {
      name: "guardian_reset",
      default: DEFAULT_GUARDIAN_RESET,
      selector: { number: { min: 0, max: 1440, step: 1, mode: "box", unit_of_measurement: "min" } },
    },
    look: {
      name: "look",
      selector: {
        select: {
          mode: "list",
          options: [
            { value: "rows", label: t("lookRows") },
            { value: "columns", label: t("lookColumns") },
            { value: "board", label: t("lookBoard") },
          ],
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
    look_switch: { name: "look_switch", default: true, selector: { boolean: {} } },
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
 * Returns a card's form: the named fields, in order, checked by the card's own `resolve`, which
 * leaves out the rows the editor is still filling in.
 */
export function configForm(
  names: readonly FieldName[],
  resolve: (config: unknown, lenient: boolean) => unknown,
): ConfigForm {
  const t = translator(rememberedLanguage());
  const all = fields(t);
  return {
    schema: names.map((name) => all[name]),
    computeLabel: (schema) => {
      const key = isSwitch(schema)
        ? (BLOCK_LABELS as Readonly<Record<string, TextKey | undefined>>)[schema.name]
        : undefined;
      const label = key ?? LABELS[schema.name];
      return label === undefined ? undefined : t(label);
    },
    computeHelper: (schema) => {
      const key = isSwitch(schema) ? undefined : HELPERS[schema.name];
      return key === undefined ? undefined : t(key);
    },
    assertConfig: (config) => {
      resolve(config, true);
      assertShown(configRecord(config));
    },
  };
}
