/**
 * The sheet's "Hvem henter": a combobox of the names that may collect the children chosen, the
 * parents first, then the names the family added, then, as the user types, the guardians of the
 * classes' contact lists, each saved as their child's family, and the name typed itself. A name
 * not saved for a child is added in Aula for it when the sheet saves.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import { SEARCHING_MS, STATUS_PAUSE_MS } from "./records.ts";
import type { ContactChild, PlansData } from "../core/types.ts";
import { parentValue } from "../model/plans.ts";
import { joinSentences, possessive, whoText } from "./plan-lines.ts";
import { icon, listOf } from "./primitives.ts";

/** What the combobox holds while the sheet is open. */
export interface Combo {
  /** The text typed; undefined while the list is closed. */
  query: string | undefined;
  /** The option the arrow keys are on; -1 for none. */
  active: number;
  /** The status the live region was last given. */
  said: string;
  /** Whether the focus given to the field now leaves its list closed. */
  quiet: boolean;
  /** A new name typed and left without being added; undefined where none is. */
  left: string | undefined;
}

/** A child chosen in the sheet, as the combobox sees it. */
export interface ComboKid {
  /** Its name. */
  readonly name: string;
  /** Who collects it now, as Aula's list writes it. */
  readonly own: string;
  /** Its coming and going, with who may collect it. */
  readonly data: PlansData;
  /** The names the family added who may collect it: Aula's, and those the sheet adds. */
  readonly others: readonly { readonly name: string }[];
  /** Whether the name chosen is added for it when the sheet saves. */
  readonly needs: boolean;
}

/** What the combobox is given at each render. */
export interface ComboOptions {
  /** A button set in the field, and what it opens under it. */
  readonly adorn: { readonly button: unknown; readonly list: unknown };
  /** A button set at the end of the field's label. */
  readonly action: unknown;
  /** What the combobox holds while the sheet is open, changed as the user types and moves. */
  readonly combo: Combo;
  /** The children chosen. */
  readonly kids: readonly ComboKid[];
  /** The name every child chosen has; empty where they differ. */
  readonly value: string;
  /** Whether the sheet changed the name. */
  readonly touched: boolean;
  /** The contact lists, where the user may read them. */
  readonly contacts:
    | {
        readonly loading: boolean;
        readonly failed: boolean;
        readonly list: readonly ContactChild[];
      }
    | undefined;
  /** The errors of the field, each a sentence. */
  readonly errors: readonly string[];
  /** Whether the sheet is saving, which disables the field. */
  readonly busy: boolean;
  /** Takes the name chosen as who collects. */
  readonly choose: (value: string) => void;
  /** Reads the contact lists again. */
  readonly retry: () => void;
  /** Renders the sheet again after `combo` changed. */
  readonly changed: () => void;
  /** Gives the live region a status, after `delay` milliseconds. */
  readonly say: (text: string, delay: number) => void;
  /** The user's settings and the time now. */
  readonly ctx: ViewContext;
}

interface Option {
  readonly kind: "parent" | "other" | "contact" | "add" | "retry";
  readonly value: string;
  readonly label: string;
  readonly hint: string | undefined;
  /** What the parent is to the child, "Far", by which it is found too. */
  readonly relation?: string;
}

const MAX_CONTACTS = 8;

function matches(text: string, query: string): boolean {
  return text.toLocaleLowerCase().includes(query.toLocaleLowerCase());
}

/** Returns the name the field shows for `value`: a parent's own name, else as Aula writes it. */
function shownOf(kids: readonly ComboKid[], value: string): string {
  const [first] = kids;
  if (!first || value === "") return "";
  const parent = first.data.pickup.parents.find((p) => parentValue(p) === value);
  return parent ? parent.name : whoText(value, first.data);
}

/** Returns what the user typed as a search, trimmed; undefined where nothing other than the name is. */
export function searched(
  combo: Combo,
  kids: readonly ComboKid[],
  value: string,
): string | undefined {
  const query = (combo.query ?? "").trim();
  return combo.query === undefined || query === "" || query === shownOf(kids, value)
    ? undefined
    : query;
}

/** Renders the combobox. */
export function comboField(options: ComboOptions): TemplateResult {
  const { combo, kids, ctx } = options;
  const { t } = ctx;
  const [first] = kids;
  const parentOf = first?.data.pickup.parents.find((p) => parentValue(p) === options.value);
  const shownValue = shownOf(kids, options.value);
  const open = combo.query !== undefined;
  const query = (combo.query ?? "").trim();
  const typed = searched(combo, kids, options.value) !== undefined;
  const names = (list: readonly ComboKid[]): string =>
    listOf(
      list.map((kid) => kid.name),
      ctx,
    );
  const parents = new Map<string, { label: string; hint: string; kids: ComboKid[] }>();
  const others = new Map<string, { label: string; kids: ComboKid[] }>();
  for (const kid of kids) {
    for (const parent of kid.data.pickup.parents) {
      const found = parents.get(parentValue(parent)) ?? {
        label: parent.name,
        hint: parent.relation,
        kids: [],
      };
      found.kids.push(kid);
      parents.set(parentValue(parent), found);
    }
    for (const other of kid.others) {
      const key = other.name.toLocaleLowerCase();
      const found = others.get(key) ?? { label: other.name, kids: [] };
      found.kids.push(kid);
      others.set(key, found);
    }
  }
  const can = (list: readonly ComboKid[]): string => t("kgCanCollect", { names: names(list) });
  const saved: Option[] = [
    ...[...parents].map(([value, item]) => ({
      kind: "parent" as const,
      value,
      label: item.label,
      hint: [item.hint, can(item.kids)].filter(Boolean).join(" · "),
      relation: item.hint,
    })),
    ...[...others.values()].map((item) => {
      const lacking = kids.filter((kid) => !item.kids.includes(kid));
      return {
        kind: "other" as const,
        value: item.label,
        label: item.label,
        hint: [
          can(item.kids),
          lacking.length > 0 ? t("kgAddedForHint", { names: names(lacking) }) : "",
        ]
          .filter(Boolean)
          .join(" · "),
      };
    }),
  ].filter(
    (option: Option) =>
      !typed || matches(option.label, query) || matches(option.relation ?? "", query),
  );
  const { contacts } = options;
  const searching = typed && contacts !== undefined && query.length >= 2;
  const found: Option[] = [];
  if (searching) {
    const seen = new Set<string>();
    for (const child of contacts.list)
      for (const contact of child.guardians) {
        if (!matches(contact.name, query) && !matches(child.name, query)) continue;
        const hint = contact.relation
          ? t("kgRelationTo", { relation: contact.relation, name: child.name })
          : child.name;
        const key = `${contact.name}|${hint}`;
        if (seen.has(key) || found.length >= MAX_CONTACTS) continue;
        seen.add(key);
        found.push({
          kind: "contact",
          value: t("kgFamily", { owner: possessive(child.name, ctx) }),
          label: contact.name,
          hint,
        });
      }
  }
  // A saved name typed out in full is that name, not a new one to add; so is what one parent
  // alone is to the child, "Far".
  const same = (text: string): boolean => text.toLocaleLowerCase() === query.toLocaleLowerCase();
  const related = saved.filter((option) => same(option.relation ?? ""));
  const exact = typed
    ? (saved.find((option) => same(option.label)) ??
      (related.length === 1 ? related[0] : undefined))
    : undefined;
  const extra: Option[] = [
    ...(searching && contacts.failed
      ? [{ kind: "retry" as const, value: "", label: t("kgContactsRetry"), hint: undefined }]
      : []),
    ...(typed && exact === undefined
      ? [
          {
            kind: "add" as const,
            value: query,
            label: t("kgAddName", { name: query }),
            hint: undefined,
          },
        ]
      : []),
  ];
  const all = [...saved, ...found, ...extra];
  const status = !open
    ? ""
    : typed && saved.length === 0
      ? [
          t("kgNoSaved", { name: query }),
          searching
            ? contacts.loading
              ? t("kgSearching")
              : contacts.failed
                ? t("kgContactsFailed")
                : t("kgContactsFound", { n: found.length })
            : "",
        ]
          .filter(Boolean)
          .join(" ")
      : t("kgSuggestions", { n: saved.length + found.length });
  if (status !== combo.said) {
    combo.said = status;
    if (status !== "")
      options.say(status, searching && contacts.loading ? SEARCHING_MS : STATUS_PAUSE_MS);
  }
  const before = new Set(kids.map((kid) => kid.own));
  const mixed = before.size > 1 && !options.touched;
  const adding = kids.filter((kid) => kid.needs);
  const pick = (option: Option): void => {
    if (option.kind === "retry") {
      options.retry();
      return;
    }
    combo.query = undefined;
    combo.left = undefined;
    combo.active = -1;
    options.choose(option.value);
  };
  const id = (index: number): string => `kg-who-${String(index)}`;
  const optionOf = (option: Option, index: number): TemplateResult =>
    html`<div
      id=${id(index)}
      class="kg-option"
      role="option"
      aria-selected=${index === combo.active ? "true" : "false"}
      @click=${() => {
        pick(option);
      }}
    >
      <span class="kg-option-label">${option.label}</span>${
        option.hint ? html`<span class="kg-option-hint">${option.hint}</span>` : nothing
      }
    </div>`;
  const group = (label: string, list: readonly Option[], offset: number, gid: string): unknown =>
    list.length === 0
      ? nothing
      : html`<div role="group" aria-labelledby=${gid}>
          <p class="kg-group" id=${gid}>${label}</p>
          ${list.map((option, index) => optionOf(option, offset + index))}
        </div>`;
  const parentsShown = saved.filter((option) => option.kind === "parent");
  const othersShown = saved.filter((option) => option.kind === "other");
  const help =
    combo.left !== undefined
      ? t("kgWhoLeft", { name: combo.left })
      : joinSentences(
          [
            mixed
              ? t("kgBefore", {
                  list: kids
                    .map(
                      (kid) =>
                        `${kid.name} – ${kid.own ? whoText(kid.own, kid.data) : t("kgNone")}`,
                    )
                    .join(" · "),
                })
              : "",
            mixed ? t("kgEmptyKeeps") : "",
            contacts ? t("kgSearchContacts") : "",
            adding.length > 0 && options.value !== ""
              ? kids.length === adding.length
                ? t("kgNewNameAll", { names: names(adding) })
                : t("kgAddedFor", { names: names(adding) })
              : "",
          ].filter(Boolean),
        );
  return html`<div class="kg-field kg-who">
    <div class="kg-label-row">
      <label class="field-label" for="kg-who">${t("kgWho")}</label>${options.action}
    </div>
    <div class="kg-adorned">
      <input
        id="kg-who"
        class="text-input"
        role="combobox"
        autocomplete="off"
        aria-autocomplete="list"
        aria-expanded=${open && all.length > 0 ? "true" : "false"}
        aria-controls="kg-who-list"
        aria-activedescendant=${open && combo.active >= 0 ? id(combo.active) : nothing}
        aria-describedby="kg-who-help kg-who-error"
        aria-invalid=${options.errors.length > 0 ? "true" : "false"}
        .value=${combo.query ?? combo.left ?? shownValue}
        ?disabled=${options.busy}
        @focus=${() => {
          if (combo.query === undefined && !combo.quiet) {
            combo.query = combo.left ?? shownValue;
            combo.left = undefined;
            options.changed();
          }
        }}
        @input=${(event: Event) => {
          combo.query = (event.target as HTMLInputElement).value;
          combo.active = -1;
          options.changed();
        }}
        @keydown=${(event: KeyboardEvent) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            combo.query ??= shownValue;
            const step = event.key === "ArrowDown" ? 1 : -1;
            combo.active = all.length === 0 ? -1 : (combo.active + step + all.length) % all.length;
            options.changed();
            const input = event.target as HTMLElement;
            const root = input.getRootNode() as ParentNode;
            root.querySelector(`#${id(combo.active)}`)?.scrollIntoView({ block: "nearest" });
          } else if (event.key === "Enter") {
            event.preventDefault();
            const chosen =
              all[combo.active] ?? exact ?? extra.find((option) => option.kind === "add");
            if (chosen) pick(chosen);
          } else if (event.key === "Escape" && combo.query !== undefined) {
            event.preventDefault();
            combo.query = undefined;
            combo.left = undefined;
            options.changed();
          }
        }}
        @blur=${() => {
          if (exact) {
            pick(exact);
            return;
          }
          // A new name is added only by its own choice, so one left unchosen stays to be seen.
          combo.left = typed ? query : undefined;
          combo.query = undefined;
          combo.active = -1;
          options.changed();
        }}
      />${options.adorn.button}${options.adorn.list}
    </div>
    <p class="field-help" id="kg-who-help" ?hidden=${!parentOf && help === ""}>
      ${
        parentOf && combo.left === undefined
          ? html`<span class="kg-who-hint">${parentOf.relation}</span>`
          : nothing
      }${parentOf && combo.left === undefined && help !== "" ? " · " : ""}${help}
    </p>
    ${open && status !== "" ? html`<p class="kg-status">${status}</p>` : nothing}
    <div
      id="kg-who-list"
      class="kg-list"
      role="listbox"
      aria-label=${t("kgWho")}
      ?hidden=${!open || all.length === 0}
      @mousedown=${(event: Event) => {
        event.preventDefault();
      }}
    >
      ${group(t("planParents"), parentsShown, 0, "kg-who-parents")}
      ${group(t("kgOthers"), othersShown, parentsShown.length, "kg-who-others")}
      ${group(t("kgFromContacts"), found, saved.length, "kg-who-contacts")}
      ${extra.map((option, index) => optionOf(option, saved.length + found.length + index))}
    </div>
    ${
      options.errors.length > 0
        ? html`<p class="kg-error" id="kg-who-error">
            ${icon("mdi:alert-circle")}<span>${options.errors.join(" ")}</span>
          </p>`
        : nothing
    }
  </div>`;
}
