/**
 * The dashboard's visual editor, as schemas for Home Assistant's own form. The choices come from
 * what has been seen on the page: the children, the language, the threads, and the lessons.
 *
 * @packageDocumentation
 */

import {
  knownChildren,
  knownLessonTitles,
  knownThreads,
  rememberedLanguage,
} from "../core/memory.ts";
import { translator, type TextKey, type Translate } from "../core/i18n.ts";
import type { Child, Thread } from "../core/types.ts";
import { configRecord } from "./common.ts";
import { BOARD_DEFAULTS } from "./looks.ts";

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
  subject_names: "editorSubjectNamesList",
  expand_abbreviations: "editorExpand",
  people: "editorPeople",
  clock: "editorClock",
  sick_message: "editorSickMessage",
  sick_write: "editorSickWrite",
  sick_threads: "editorSickThreads",
  sender: "editorSender",
  sick: "editorDashboardSick",
  vacation: "editorDashboardVacation",
  tabs: "editorTabs",
};

const HELPERS: Readonly<Record<string, TextKey>> = {
  children: "editorChildrenHelper",
  subject_names_group: "editorSubjectNamesHelper",
  people: "editorPeopleHelper",
  clock: "editorClockHelper",
  sick_message: "editorSickMessageHelper",
  sick_threads: "editorSickThreadsHelper",
  sender: "editorSenderHelper",
  tabs: "editorTabsHelper",
};

/** The editor's fields, by name. */
export type FieldName =
  | "children"
  | "subject_names_group"
  | "people"
  | "board"
  | "sick_message"
  | "sick_write"
  | "sick_threads"
  | "sender"
  | "sick"
  | "vacation"
  | "tabs";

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

function fields(t: Translate): Record<FieldName, FormSchema> {
  const children = knownChildren();
  return {
    children: { name: "children", selector: childrenSelector(children) },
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
    board: {
      name: "board",
      type: "expandable",
      flatten: false,
      title: t("lookBoard"),
      icon: "mdi:view-grid-outline",
      schema: [
        {
          name: "clock",
          default: BOARD_DEFAULTS.clock,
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
      ],
    },
    sick: { name: "sick", default: true, selector: { boolean: {} } },
    vacation: { name: "vacation", default: true, selector: { boolean: {} } },
    tabs: { name: "tabs", default: false, selector: { boolean: {} } },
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

/** Throws for a colour the form's colour picker cannot show. */
function assertShown(raw: Record<string, unknown>): void {
  // The colour picker shows a colour given as [r, g, b], or none, only.
  const names = Array.isArray(raw.subject_names) ? (raw.subject_names as unknown[]) : [];
  const written = (row: unknown): unknown => (row as { color?: unknown } | null)?.color;
  if (names.map(written).some((color) => typeof color === "string" && color !== "")) {
    throw new Error("subject_names: write a colour as [229, 115, 115] to set it here");
  }
}

/**
 * Returns a form of the named fields, in order, checked by `resolve`, which leaves out the rows the
 * editor is still filling in.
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
