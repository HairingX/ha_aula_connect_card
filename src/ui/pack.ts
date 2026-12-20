/**
 * The changes to what a child brings: the window that makes one for the children chosen, a change
 * said in a sentence with its days and who made it, and the button that deletes it. Nothing is
 * sent without a tap, and nothing of it goes to Aula: Aula Connect keeps the family's changes.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";
import type { DirectiveResult } from "lit/directive.js";
import { ref } from "lit/directives/ref.js";

import {
  addPackChanges,
  ChangeFailed,
  deletePackChange,
  packErrorText,
  previewPack,
  setThingIcon,
  updatePackStandard,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { capitalize, formatShortDate, formatWeekdayShortDate } from "../core/dates.ts";
import type {
  Child,
  Day,
  PackChange,
  PackChangeItem,
  PackContent,
  PackItem,
  PackPreview,
  PackThing,
  PackWhere,
} from "../core/types.ts";
import type { DayContent } from "../model/blocks.ts";
import {
  addedAt,
  addThings,
  editBrings,
  editKey,
  editOf,
  packPeriod,
  presentAt,
  samePlace,
  swapFor,
  takeOut,
  thingIcon,
  packKey,
  undoEdit,
  type PackPeriod,
  type PackUntil,
} from "../model/pack.ts";
import type { SubjectLabel, SubjectNamer } from "../model/subjects.ts";
import { iconSuggestions, packIcon, typedKey } from "../model/things.ts";
import type { CardState } from "./card.ts";
import { iconChoice } from "./icon-choice.ts";
import { Loads, type Load } from "./loads.ts";
import { alert, aula, doneSoFar, faceImage, icon, listOf } from "./primitives.ts";
import {
  forgetUnsent,
  run,
  unsure,
  waitNote,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  closeText,
  type Step,
  type WhileOnline,
} from "./outcome.ts";
import { focusDone, head, modal } from "./window.ts";

/** What a change to what a child brings on a day is made from. */
export interface PackScope {
  /** The child as its day is read: its changes are made and deleted through this entry. */
  readonly child: Child;
  /** The day, as the card shows it. */
  readonly content: DayContent;
  /** The children shown, whom a change may be made for too. */
  readonly children: readonly Child[];
  /** The card. */
  readonly state: CardState;
}

/** Tells whether what a child brings may be changed through the entry its day is read through. */
export function canChange(child: Child): boolean {
  return child.allowed.includes("pack_changes");
}

/** Returns the days a change applies to the child, as "Kun fredag 12. dec." or "Fra 1. nov.". */
export function changeDates(change: PackChange, ctx: ViewContext): string {
  const end = change.until;
  if (end === change.from)
    return ctx.t("packOnly", { day: formatWeekdayShortDate(change.from, ctx.language) });
  if (end === null) return ctx.t("packFrom", { day: formatShortDate(change.from, ctx.language) });
  return ctx.t("packFromTo", {
    from: formatShortDate(change.from, ctx.language),
    to: formatShortDate(end, ctx.language),
  });
}

/** The part of a change the sentence says. */
type Said = Pick<PackChange, "kind" | "where" | "thing" | "replaces">;

/** Returns what a change does, and where, as "Slippers instead of Shoes in PE". */
export function changeText(change: Said, namer: SubjectNamer, ctx: ViewContext): string {
  const thing = change.thing ?? "";
  const replaces = change.replaces ?? "";
  const what =
    change.kind === "replace"
      ? ctx.t("packInstead", { thing, replaces })
      : change.kind === "add"
        ? ctx.t("packAlso", { thing })
        : ctx.t("packNot", { thing: replaces });
  const name = change.where.name ?? "";
  const where =
    change.where.kind === "thing"
      ? ctx.t("packAtThing", { name })
      : change.where.kind === "subject"
        ? ctx.t("packAtSubject", { subject: namer(name).name })
        : ctx.t("packAtDay");
  return `${what} ${where}`;
}

// A change deleted stays away until Aula Connect sends the days without it; a failed delete keeps
// its error beside it, for the next tap. The steps are the card's, by entry and change.
const DELETES = new WeakMap<CardState, Map<string, Step>>();

function deleteStep(state: CardState, child: Child, change: PackChange): Step {
  const steps = DELETES.get(state) ?? new Map<string, Step>();
  DELETES.set(state, steps);
  const key = `${child.entry_id}|${change.id}`;
  const step = steps.get(key) ?? { busy: false, error: undefined, done: false };
  steps.set(key, step);
  return step;
}

function isDeleted(state: CardState, child: Child, change: PackChange): boolean {
  return DELETES.get(state)?.get(`${child.entry_id}|${change.id}`)?.done === true;
}

/** Shows a change: what it does, its days and who made it, and the button that deletes it where that is allowed. */
function changeRow(
  change: PackChange,
  child: Child,
  namer: SubjectNamer,
  ctx: ViewContext,
  state: CardState,
  go: WhileOnline,
): TemplateResult {
  const { t } = ctx;
  const step = deleteStep(state, child, change);
  forgetUnsent(state, step);
  const text = changeText(change, namer, ctx);
  return html`<li class="pack-change">
    <span class="pack-change-text">
      <span class="pack-change-title">${aula(text, ctx)}</span>
      <span class="pack-change-sub"
        >${changeDates(change, ctx)} ·
        ${change.author === null ? t("packAutomatic") : aula(change.author, ctx)}</span
      >
      ${step.error === undefined ? nothing : alert("error", packErrorText(step.error, t))}
    </span>
    ${
      canChange(child)
        ? html`<button
            class="text-button pack-delete"
            type="button"
            aria-label=${`${t("packDelete")}: ${text}`}
            ?disabled=${step.busy}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              run(
                state,
                step,
                () => deletePackChange(state.callWS, child.entry_id, change.id),
                () => undefined,
              );
            })}
          >
            ${icon("mdi:delete-outline")}<span>${t("packDelete")}</span>
          </button>`
        : nothing
    }
  </li>`;
}

/**
 * Shows a child's changes, those deleted left out; nothing where none is left. `place` tells apart
 * the lists of the same child on the page and in a window, as it names the note their buttons wait
 * by.
 */
export function changeList(
  changes: readonly PackChange[],
  child: Child,
  namer: SubjectNamer,
  ctx: ViewContext,
  state: CardState,
  place: string,
): unknown {
  const shown = changes.filter((change) => !isDeleted(state, child, change));
  if (shown.length === 0) return nothing;
  const note = `wait-pack-${place}-${String(child.child_id)}`;
  const go = whileOnline(state, note);
  return html`${canChange(child) ? waitNote(state, ctx.t, note) : nothing}
    <ul class="pack-changes">
      ${shown.map((change) => changeRow(change, child, namer, ctx, state, go))}
    </ul>`;
}

/**
 * Shows the button that opens the window changing what is brought on the day, at the thing named
 * where given, where the child's entry allows it; `key` is its `data-detail`.
 */
export function packEdit(
  scope: PackScope,
  thing: string | undefined,
  key: string,
  ctx: ViewContext,
  cls = "pack-edit",
  adding = false,
): unknown {
  if (!canChange(scope.child)) return nothing;
  return html`<button
    class=${cls}
    type="button"
    aria-haspopup="dialog"
    aria-label=${ctx.t("packChangeTitle")}
    data-detail=${key}
    @click=${(tap: Event) => {
      tap.stopPropagation();
      openPackChange(scope, thing, key, adding);
    }}
  >
    ${icon(adding ? "mdi:plus" : "mdi:pencil-outline")}<span
      >${ctx.t(adding ? "packAdd" : "packEdit")}</span
    >
  </button>`;
}

/** The picker the window shows in place of its list: what to add at a place, to swap a thing for, or another lesson. */
interface Picking {
  readonly mode: "add" | "swap" | "lesson";
  /** The place it adds at, or the thing swapped is at. */
  readonly where: PackWhere;
  /** The thing swapped. */
  readonly name: string;
  /** The title of the place, as the window shows it. */
  readonly title: string;
  /** The things chosen, by name. */
  chosen: string[];
  /** The name typed. */
  typed: string;
  /** The icon chosen for the thing typed; left out until one is chosen. */
  icon?: string | null | undefined;
  /** Whether every icon is offered for the thing typed, rather than the few likely. */
  allIcons: boolean;
  /** The `data-pick` of the button that opened it, which has the focus again when it closes. */
  readonly from: string;
}

/** What the window holds. */
interface Draft extends Step {
  /** The changes made in it, in the order they were made. */
  edits: PackChangeItem[];
  /** The icon chosen for each thing the window does not change, by the thing's key, with its name. */
  icons: Map<string, { readonly name: string; readonly icon: string | null }>;
  /** The line whose icon is being chosen, as `lineKey` names it. */
  iconing: string | undefined;
  /** Whether every icon is offered on that line, rather than the few likely. */
  allIcons: boolean;
  /** The subjects added to it from the day's other lessons. */
  lessons: SubjectLabel[];
  until: PackUntil;
  /** The last day, where the changes last to a date; empty until one is given. */
  date: string;
  chosen: Set<number>;
  /** The entries it is saved through already, where a save failed part-way. */
  saved: Set<string>;
  /** Whether a save may have been kept, so that the changes are no longer changed but sent again. */
  fixed: boolean;
  /** The key of the tap each entry's save was last sent with, by the entry. */
  keys: Map<string, string>;
  /** How many changes were saved, once they are. */
  count: number;
  picking: Picking | undefined;
  /** The `data-pick` of the button to give the focus at the next render. */
  focus: string | undefined;
  /** The key of the thing the window was opened at, which offers to add to it. */
  readonly at: string | undefined;
  /** What Aula Connect previews the changes make of the day. */
  readonly previews: Loads<Previewed>;
}

/** A preview, with the changes it was asked for. */
interface Previewed {
  readonly sent: readonly PackChangeItem[];
  readonly children: readonly PackPreview[];
}

/** What a thing holds, by its name, as Aula Connect told it; undefined where it has not told. */
type HoldsOf = (name: string) => readonly PackContent[] | undefined;

/** What the window shows of the day and its previews. */
interface Look {
  /**
   * What each thing would hold with the window's changes: as the newest preview tells it, else as
   * the day's list does.
   */
  readonly holdsOf: HoldsOf;
  /** The changes that would change nothing for another child chosen. */
  readonly idle: readonly { readonly child: Child; readonly edit: PackChangeItem }[];
  /** Whether a preview is on its way. */
  readonly loading: boolean;
  /** Whether a preview failed. */
  readonly failed: boolean;
}

function previewed(
  state: CardState,
  entryId: string,
  childIds: readonly number[],
  day: Day,
  sent: readonly PackChangeItem[],
  standard: boolean,
): Promise<Previewed> {
  return previewPack(state.callWS, entryId, childIds, day, sent, standard).then((children) => ({
    sent,
    children,
  }));
}

/**
 * Asks Aula Connect what the window's changes make of the day - as changes of the day, or of the
 * standard where they are always - what the things the child is brought anew hold, and, per entry,
 * which changes would change nothing for the other children chosen. An answer to changes since made
 * is kept until the newer one comes.
 */
function look(scope: PackScope, draft: Draft, chosen: readonly Child[]): Look {
  const { child: opened, state } = scope;
  const day = scope.content.view.day;
  const standard = draft.until === "always";
  const loads: Load<Previewed>[] = [];
  // What a thing holds does not depend on the changes inside things, which the window shows itself.
  const brings = draft.edits.filter(
    (edit) => edit.kind !== "remove" && edit.where.kind !== "thing",
  );
  let holds: Map<string, readonly PackContent[]> | undefined;
  if (brings.length > 0) {
    const load = draft.previews.get("list", JSON.stringify([brings, standard]), () =>
      previewed(state, opened.entry_id, [opened.child_id], day, brings, standard),
    );
    loads.push(load);
    const own = load.data?.children.find((child) => child.child_id === opened.child_id);
    if (own !== undefined) holds = new Map(own.pack.map((item) => [item.key, item.contents]));
  }
  const others = new Map<string, Child[]>();
  for (const child of chosen)
    if (child.child_id !== opened.child_id)
      others.set(child.entry_id, [...(others.get(child.entry_id) ?? []), child]);
  const idle: { child: Child; edit: PackChangeItem }[] = [];
  if (draft.edits.length > 0)
    for (const [entryId, kids] of others) {
      const ids = kids.map((child) => child.child_id);
      const edits = [...draft.edits];
      const load = draft.previews.get(
        `idle|${entryId}`,
        JSON.stringify([ids, edits, standard]),
        () => previewed(state, entryId, ids, day, edits, standard),
      );
      loads.push(load);
      const sent = load.data?.sent ?? [];
      for (const kid of kids) {
        const found = load.data?.children.find((child) => child.child_id === kid.child_id);
        const quiet = new Set(found?.idle.map((index) => JSON.stringify(sent[index])));
        for (const edit of draft.edits)
          if (quiet.has(JSON.stringify(edit))) idle.push({ child: kid, edit });
      }
    }
  const told = new Map(scope.content.view.pack.map((item) => [item.key, item.contents]));
  return {
    holdsOf: (name) => holds?.get(typedKey(name)) ?? told.get(typedKey(name)),
    idle,
    loading: loads.some((load) => load.loading),
    failed: loads.some((load) => !load.loading && load.error !== undefined),
  };
}

// A random key of 32 hex digits. `crypto.randomUUID` needs a secure context, and Home Assistant
// may be served over plain http.
function newRequestKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

const DAY: PackWhere = { kind: "day", name: null };

/** A part of the day's list: the day's own things, or a subject's. */
interface Part {
  readonly where: PackWhere;
  /** The subject; undefined for the day itself. */
  readonly subject: SubjectLabel | undefined;
  readonly items: readonly PackItem[];
}

/** Returns the day's list in parts: the day's own first, then each subject that brings something, then the lessons added. */
function parts(content: DayContent, lessons: readonly SubjectLabel[]): Part[] {
  const day: PackItem[] = [];
  const subjects = new Map<string, { subject: SubjectLabel; items: PackItem[] }>();
  const part = (subject: SubjectLabel): PackItem[] => {
    const known = subjects.get(packKey(subject)) ?? { subject, items: [] };
    subjects.set(packKey(subject), known);
    return known.items;
  };
  for (const row of content.pack)
    (row.subject === undefined ? day : part(row.subject)).push(...row.items);
  for (const subject of lessons) part(subject);
  return [
    { where: DAY, subject: undefined, items: day },
    ...[...subjects.values()].map(({ subject, items }) => ({
      where: { kind: "subject" as const, name: subject.raw },
      subject,
      items,
    })),
  ];
}

/**
 * Opens the window that changes what is brought on the day shown, for the child and any other
 * children chosen: the day's whole list, at the thing named where given, or with what to
 * add for the day open where `adding`. `key` is the opening button's `data-detail`.
 */
export function openPackChange(
  scope: PackScope,
  thing: string | undefined,
  key: string,
  adding = false,
): void {
  const { state } = scope;
  const draft: Draft = {
    edits: [],
    icons: new Map(),
    iconing: undefined,
    allIcons: false,
    lessons: [],
    until: "day",
    date: "",
    chosen: new Set([scope.child.child_id]),
    saved: new Set(),
    fixed: false,
    keys: new Map(),
    count: 0,
    picking: undefined,
    focus: thing === undefined ? undefined : `out|${typedKey(thing)}`,
    at: thing === undefined ? undefined : typedKey(thing),
    busy: false,
    error: undefined,
    done: false,
    previews: new Loads(() => {
      state.requestUpdate();
    }),
  };
  if (adding) draft.picking = picker("add", DAY, "", "", "add|day");
  state.openModal(key, (ctx, close) => modal(changeWindow(scope, draft, ctx, close), close));
}

function picker(
  mode: Picking["mode"],
  where: PackWhere,
  name: string,
  title: string,
  from: string,
): Picking {
  return { mode, where, name, title, chosen: [], typed: "", allIcons: false, from };
}

/** Shows a choice of a window, pressed where it is chosen; `pick` chooses it. */
export function choice(
  pressed: boolean,
  busy: boolean,
  content: unknown,
  pick: () => void,
  cls = "choice",
): TemplateResult {
  return html`<button
    class=${cls}
    type="button"
    aria-pressed=${pressed ? "true" : "false"}
    ?disabled=${busy}
    @click=${pick}
  >
    ${content}
  </button>`;
}

/** Shows a field of choices under its label; `id` names the label. */
export function field(id: string, title: string, content: unknown): TemplateResult {
  return html`<div class="field">
    <span class="field-label" id=${id}>${title}</span>
    <div class="choices" role="group" aria-labelledby=${id}>${content}</div>
  </div>`;
}

/**
 * Shows a field of the children a window is for, each chosen or not by a tap; `busy` says
 * which may not be changed.
 */
export function faceChoices(
  id: string,
  title: string,
  children: readonly Child[],
  chosen: Set<number>,
  busy: (child: Child) => boolean,
  state: CardState,
): TemplateResult {
  return field(
    id,
    title,
    children.map((child) => {
      const face = state.face(child);
      return choice(
        chosen.has(child.child_id),
        busy(child),
        html`${faceImage(face, "mini")}<span>${face.name}</span>`,
        () => {
          if (!chosen.delete(child.child_id)) chosen.add(child.child_id);
          state.requestUpdate();
        },
        "choice face-choice",
      );
    }),
  );
}

// Icons alone are set for no period: `period` is undefined only where the window changes nothing else.
function save(scope: PackScope, draft: Draft, period: PackPeriod | undefined): void {
  const { state } = scope;
  // Changes are made through one entry for the children in it: one request per guardian, and an
  // entry they were saved through already is not sent again.
  const byEntry = new Map<string, number[]>();
  for (const child of packers(scope)) {
    if (!draft.chosen.has(child.child_id) || draft.saved.has(child.entry_id)) continue;
    byEntry.set(child.entry_id, [...(byEntry.get(child.entry_id) ?? []), child.child_id]);
  }
  // A tap is a new decision, with a key of its own for each entry, as Aula Connect knows a key
  // across its entries. Once a save may have been kept, the window sends the same again under the
  // same keys, which Aula Connect keeps only once.
  if (!draft.fixed && draft.saved.size === 0) draft.keys = new Map();
  const sends = [...byEntry].map(([entryId, ids]) => {
    const key = draft.keys.get(entryId) ?? newRequestKey();
    draft.keys.set(entryId, key);
    return { entryId, ids, key };
  });
  const edits = [...draft.edits];
  const icons = [...draft.icons.values()];
  run(
    state,
    draft,
    async () => {
      // Setting an icon again sets nothing more, so a save sent again sends it again.
      for (const { name, icon: chosen } of icons)
        await setThingIcon(state.callWS, scope.child.entry_id, name, chosen);
      if (edits.length > 0 && period !== undefined)
        for (const { entryId, ids, key } of sends) {
          await (period.always
            ? updatePackStandard(state.callWS, entryId, ids, edits, key)
            : addPackChanges(state.callWS, entryId, ids, period, edits, key));
          draft.saved.add(entryId);
        }
      draft.count = edits.length + icons.length;
    },
    () => undefined,
    {
      failed: (error) => {
        if (unsure(error)) draft.fixed = true;
        // A refused save kept nothing: the next tap is a new decision, with new keys where none
        // was kept.
        else if (!draft.fixed)
          for (const entryId of draft.keys.keys())
            if (!draft.saved.has(entryId)) draft.keys.delete(entryId);
      },
    },
  );
}

// The children changes may be made for: the child first, then the others shown whose entry allows it.
function packers(scope: PackScope): Child[] {
  return [
    scope.child,
    ...scope.children.filter(
      (child) => child.child_id !== scope.child.child_id && canChange(child),
    ),
  ];
}

/** Gives the focus to the element once, where the window asked for it by its `data-pick`. */
function focusOnce(draft: Draft, id: string): DirectiveResult {
  return ref((element) => {
    if (draft.focus !== id || !(element instanceof HTMLElement)) return;
    draft.focus = undefined;
    focusDone(element);
  });
}

/**
 * Tells whether the icon of the thing `name` is chosen in the window: not for a thing of the
 * standard, which has its own, and only where the window's change or a kept change brings it.
 */
function iconable(content: DayContent, name: string, edited: boolean): boolean {
  const key = typedKey(name);
  const known = [...content.things, ...content.used].find((thing) => thing.key === key);
  if (key === "" || known?.icon_settable === false) return false;
  return edited || content.changes.some((change) => change.thing_key === key);
}

/** Returns the key of the line of the thing `name` at a place. */
function lineKey(where: PackWhere, name: string): string {
  return `${where.kind}|${where.name ?? ""}|${typedKey(name)}`;
}

/**
 * Shows a line's icon: as the button that opens the choice of it where `chosen` is given, and that
 * choice below the line while it is open.
 */
function lineIcon(
  name: string,
  shown: string | null,
  where: PackWhere,
  scope: PackScope,
  draft: Draft,
  ctx: ViewContext,
  busy: boolean,
  chosen: ((icon: string | null) => void) | undefined,
): { readonly lead: unknown; readonly below: unknown } {
  const lead = icon(packIcon(name, shown));
  if (chosen === undefined)
    return { lead: html`<span class="pack-line-lead">${lead}</span>`, below: nothing };
  const update = (): void => {
    scope.state.requestUpdate();
  };
  const id = lineKey(where, name);
  const open = draft.iconing === id && !busy;
  const { used } = scope.content;
  return {
    lead: html`<button
      class="pack-line-lead pack-line-icon"
      type="button"
      ?disabled=${busy}
      aria-label=${ctx.t("packIconFor", { name })}
      aria-expanded=${open ? "true" : "false"}
      @click=${() => {
        draft.iconing = open ? undefined : id;
        draft.allIcons = false;
        update();
      }}
    >
      ${lead}
    </button>`,
    below: open
      ? html`<li class="pack-line-icons">
          ${iconChoice(
            {
              id: "line-icon",
              chosen: shown,
              offered: iconSuggestions(
                name,
                used.flatMap((thing) => (thing.icon === null ? [] : [thing.icon])),
              ),
              all: draft.allIcons,
              busy,
              pick: (picked) => {
                chosen(picked);
                update();
              },
              toggle: () => {
                draft.allIcons = !draft.allIcons;
                update();
              },
            },
            ctx,
          )}
        </li>`
      : nothing,
  };
}

/** A line of the list: a thing brought at a place, or added there in the window. */
interface Line {
  readonly name: string;
  readonly icon: string | null;
  /** Whether the window added it. */
  readonly added: boolean;
}

/**
 * Shows what a thing brought holds: below its line, what it holds and what the window put in it,
 * with the button that adds to it; or, while it holds nothing, that button on its line alone.
 * Nothing where what it holds is not known.
 */
function holding(
  name: string,
  scope: PackScope,
  draft: Draft,
  ctx: ViewContext,
  busy: boolean,
  holdsOf: HoldsOf,
): { readonly inline: unknown; readonly below: unknown } {
  const holds = holdsOf(name);
  if (holds === undefined) return { inline: nothing, below: nothing };
  const inside: PackWhere = { kind: "thing", name };
  const adds = addedAt(draft.edits, inside);
  const id = `add|thing|${typedKey(name)}`;
  const title = ctx.t("packAddThing", { name });
  if (holds.length === 0 && adds.length === 0 && draft.at !== typedKey(name))
    return {
      inline: html`<button
        class="icon-button pack-in"
        type="button"
        data-pick=${id}
        ?disabled=${busy}
        aria-label=${title}
        ${focusOnce(draft, id)}
        @click=${() => {
          draft.picking = picker("add", inside, "", name, id);
          scope.state.requestUpdate();
        }}
      >
        ${icon("mdi:plus")}
      </button>`,
      below: nothing,
    };
  // What a thing holds is one level deep: what it holds holds nothing in turn.
  return {
    inline: nothing,
    below: html`<li class="pack-holds">
      <ul class="pack-list">
        ${holds.map((held) =>
          thingRow({ ...held, added: false }, inside, scope, draft, ctx, busy, undefined),
        )}
        ${adds.map((added) =>
          thingRow(
            { name: editBrings(added), icon: added.icon, added: true },
            inside,
            scope,
            draft,
            ctx,
            busy,
            undefined,
          ),
        )}
      </ul>
      ${addButton(title, inside, name, id, scope, draft, busy)}
    </li>`,
  };
}

/**
 * Shows a line of the list as the window's changes leave it - brought, taken out, swapped or added
 * - with what can be done to it, and what the thing it brings holds, where `holdsOf` tells it.
 */
function thingRow(
  line: Line,
  where: PackWhere,
  scope: PackScope,
  draft: Draft,
  ctx: ViewContext,
  busy: boolean,
  holdsOf: HoldsOf | undefined,
): TemplateResult {
  const { t } = ctx;
  const update = (): void => {
    scope.state.requestUpdate();
  };
  const { name } = line;
  const edit = line.added ? undefined : editOf(draft.edits, where, name);
  const undo = html`<button
    class="text-button pack-undo"
    type="button"
    ?disabled=${busy}
    aria-label=${`${t("packUndo")}: ${name}`}
    @click=${() => {
      draft.edits = undoEdit(draft.edits, where, name);
      update();
    }}
  >
    ${t("packUndo")}
  </button>`;
  if (edit?.kind === "remove") {
    const swap = `swap|${typedKey(name)}`;
    return html`<li class="pack-line gone">
      <span class="pack-line-lead">${icon(packIcon(name, line.icon))}</span
      ><span class="pack-line-text"
        ><span class="pack-line-name">${aula(name, ctx)}</span
        ><small>${t("packTakenOut")}</small></span
      ><button
        class="text-button pack-swap"
        type="button"
        data-pick=${swap}
        ?disabled=${busy}
        aria-label=${t("packSwapFor", { name })}
        ${focusOnce(draft, swap)}
        @click=${() => {
          draft.picking = picker("swap", where, name, name, swap);
          update();
        }}
      >
        ${t("packSwap")}</button
      >${undo}
    </li>`;
  }
  const brings = edit === undefined ? line : { name: editBrings(edit), icon: edit.icon };
  // The window's own change of the line, whose icon is its own; else the line as kept.
  const edited =
    edit ??
    (line.added
      ? addedAt(draft.edits, where).find((added) => editKey(added) === typedKey(name))
      : undefined);
  const key = typedKey(brings.name);
  const kept = draft.icons.get(key);
  const shown = edited !== undefined ? edited.icon : kept !== undefined ? kept.icon : line.icon;
  const look = lineIcon(
    brings.name,
    shown,
    where,
    scope,
    draft,
    ctx,
    busy,
    !iconable(scope.content, brings.name, edited !== undefined)
      ? undefined
      : edited !== undefined
        ? (picked) => {
            draft.edits = draft.edits.map((each) =>
              each === edited ? { ...each, icon: picked } : each,
            );
          }
        : (picked) => {
            if (picked === line.icon) draft.icons.delete(key);
            else draft.icons.set(key, { name: brings.name, icon: picked });
          },
  );
  const held =
    holdsOf === undefined
      ? { inline: nothing, below: nothing }
      : holding(brings.name, scope, draft, ctx, busy, holdsOf);
  const out = `out|${typedKey(name)}`;
  const end =
    edit !== undefined
      ? undo
      : line.added
        ? html`<button
            class="icon-button pack-out"
            type="button"
            ?disabled=${busy}
            aria-label=${t("packUndoAdd", { name })}
            @click=${() => {
              draft.edits = undoEdit(draft.edits, where, name);
              update();
            }}
          >
            ${icon("mdi:close")}
          </button>`
        : html`<button
            class="icon-button pack-out"
            type="button"
            data-pick=${out}
            ?disabled=${busy}
            aria-label=${t("packTakeOut", { name })}
            ${focusOnce(draft, out)}
            @click=${() => {
              draft.edits = takeOut(draft.edits, where, name);
              draft.focus = `swap|${typedKey(name)}`;
              update();
            }}
          >
            ${icon("mdi:close")}
          </button>`;
  const note =
    edit !== undefined
      ? html`<small>${t("packInsteadOf", { name })}</small>`
      : line.added
        ? html`<small>${t("packNew")}</small>`
        : nothing;
  const kind =
    edit !== undefined ? "pack-line swapped" : line.added ? "pack-line new" : "pack-line";
  return html`<li class=${kind}>
      ${look.lead}<span class="pack-line-text"><span>${aula(brings.name, ctx)}</span>${note}</span
      >${held.inline}${end}
    </li>
    ${look.below} ${held.below}`;
}

function addButton(
  text: string,
  where: PackWhere,
  title: string,
  id: string,
  scope: PackScope,
  draft: Draft,
  busy: boolean,
): TemplateResult {
  return html`<button
    class="pack-add-line"
    type="button"
    data-pick=${id}
    ?disabled=${busy}
    ${focusOnce(draft, id)}
    @click=${() => {
      draft.picking = picker("add", where, "", title, id);
      scope.state.requestUpdate();
    }}
  >
    ${icon("mdi:plus")}<span>${text}</span>
  </button>`;
}

/** Shows what can be chosen in the picker, and its buttons. */
function pickerView(
  scope: PackScope,
  draft: Draft,
  pick: Picking,
  holdsOf: HoldsOf,
  ctx: ViewContext,
  top: TemplateResult,
): TemplateResult {
  const { t } = ctx;
  const { content, state } = scope;
  const update = (): void => {
    state.requestUpdate();
  };
  const back = (): void => {
    draft.picking = undefined;
    draft.focus = pick.from;
    update();
  };
  if (pick.mode === "lesson") {
    const shown = new Set(
      parts(content, draft.lessons).flatMap((part) =>
        part.subject ? [packKey(part.subject)] : [],
      ),
    );
    return html`${top}
      <h3 class="pack-pick-title" tabindex="-1" ${ref(focusDone)}>${t("packAnotherLesson")}</h3>
      <p class="window-note">${t("packOtherLessons")}</p>
      <div class="choices" role="group" aria-label=${t("packAnotherLesson")}>
        ${content.subjects
          .filter((subject) => !shown.has(packKey(subject)))
          .map((subject) =>
            choice(false, false, aula(subject.name, ctx), () => {
              draft.lessons = [...draft.lessons, subject];
              draft.picking = undefined;
              draft.focus = `add|subject|${packKey(subject)}`;
              update();
            }),
          )}
      </div>
      <div class="window-actions">
        <button class="text-button" type="button" @click=${back}>${t("cancel")}</button>
      </div>`;
  }
  const swapping = pick.mode === "swap";
  const there = new Set([
    ...(pick.where.kind === "thing"
      ? (holdsOf(pick.title) ?? [])
      : presentAt(
          content.view.pack,
          parts(content, draft.lessons).find((part) => samePlace(part.where, pick.where))?.subject
            ?.key,
        )
    ).map((item) => typedKey(item.name)),
    ...addedAt(draft.edits, pick.where).map(editKey),
    typedKey(pick.name),
  ]);
  const offered: PackThing[] = [];
  for (const thing of [...content.things, ...content.used]) {
    if (there.has(thing.key) || offered.some((known) => known.key === thing.key)) continue;
    offered.push(thing);
  }
  const typed = pick.typed.trim();
  const typedIcon = thingIcon(typed, pick.icon, content.things, content.used);
  const chosen = [
    ...offered.filter((thing) => pick.chosen.includes(thing.name)),
    ...(typed === "" ? [] : [{ name: typed, icon: typedIcon }]),
  ].map((thing) => ({
    name: thing.name,
    icon: thingIcon(
      thing.name,
      thing.name === typed ? pick.icon : undefined,
      content.things,
      content.used,
    ),
  }));
  const newThing = typed !== "" && !content.things.some((thing) => thing.key === typedKey(typed));
  const title = swapping
    ? t("packSwapFor", { name: pick.title })
    : pick.where.kind === "day"
      ? t("packAddDay")
      : pick.where.kind === "thing"
        ? t("packAddThing", { name: pick.title })
        : t("packAddSubject", { subject: pick.title });
  const ready =
    typed.length <= ctx.limits.pack_text && (swapping ? chosen.length === 1 : chosen.length > 0);
  return html`${top}
    <h3 class="pack-pick-title" id="pack-pick" tabindex="-1" ${ref(focusDone)}>${title}</h3>
    <p class="window-note">${t(swapping ? "packChooseOne" : "packChooseMany")}</p>
    ${
      offered.length > 0
        ? html`<div class="choices" role="group" aria-labelledby="pack-pick">
            ${offered.map((thing) =>
              choice(
                pick.chosen.includes(thing.name),
                false,
                html`${icon(packIcon(thing.name, thing.icon))}<span
                    >${aula(thing.name, ctx)}</span
                  >`,
                () => {
                  if (swapping) {
                    pick.chosen = pick.chosen.includes(thing.name) ? [] : [thing.name];
                    pick.typed = "";
                  } else
                    pick.chosen = pick.chosen.includes(thing.name)
                      ? pick.chosen.filter((name) => name !== thing.name)
                      : [...pick.chosen, thing.name];
                  update();
                },
              ),
            )}
          </div>`
        : nothing
    }
    <label class="field"
      ><span class="field-label">${t("packType")}</span
      ><input
        class="text-input pack-name"
        type="text"
        autocomplete="off"
        maxlength=${ctx.limits.pack_text}
        .value=${pick.typed}
        @input=${(event: Event) => {
          pick.typed = (event.target as HTMLInputElement).value;
          if (swapping && pick.typed.trim() !== "") pick.chosen = [];
          update();
        }}
    /></label>
    ${
      newThing
        ? iconChoice(
            {
              id: "pack-icon",
              chosen: typedIcon,
              offered: iconSuggestions(
                typed,
                content.used.flatMap((thing) => (thing.icon === null ? [] : [thing.icon])),
              ),
              all: pick.allIcons,
              busy: false,
              pick: (icon) => {
                pick.icon = icon;
                update();
              },
              toggle: () => {
                pick.allIcons = !pick.allIcons;
                update();
              },
            },
            ctx,
          )
        : nothing
    }
    <div class="window-actions">
      <button class="text-button" type="button" @click=${back}>${t("cancel")}</button>
      <button
        class="filled-button pack-pick-done"
        type="button"
        ?disabled=${!ready}
        @click=${() => {
          draft.edits = swapping
            ? swapFor(draft.edits, pick.where, pick.name, chosen[0] as PackContent)
            : addThings(draft.edits, pick.where, chosen);
          back();
        }}
      >
        ${t(swapping ? "packSwap" : "packAdd")}
      </button>
    </div>`;
}

const UNTIL: readonly PackUntil[] = ["day", "always", "date"];

function changeWindow(
  scope: PackScope,
  draft: Draft,
  ctx: ViewContext,
  close: () => void,
): TemplateResult {
  const { t } = ctx;
  const { content, state } = scope;
  const { namer } = content;
  const from = content.view.day;
  const day = capitalize(formatWeekdayShortDate(from, ctx.language), ctx.language);
  const top = head(
    t("packChangeTitle"),
    [day],
    [],
    ctx,
    close,
    html`<span class="window-icon">${icon("mdi:bag-personal-outline")}</span>`,
  );
  const children = packers(scope);
  const names = (only: (child: Child) => boolean): string =>
    listOf(
      children
        .filter((child) => draft.chosen.has(child.child_id) && only(child))
        .map((child) => state.face(child).name),
      ctx,
    );
  if (draft.done)
    return html`${top}
      <p class="done-line">
        ${icon("mdi:check-circle-outline")}<span
          >${draft.count === 1 ? t("packSaved") : t("packSavedMany", { n: draft.count })}</span
        >
      </p>
      <div class="window-actions">
        <button class="filled-button" type="button" @click=${close} ${ref(focusDone)}>
          ${t("close2")}
        </button>
      </div>`;
  forgetUnsent(state, draft);
  // Once a save may have been kept, the window sends those same changes again, to the rest alone,
  // under the keys they were first sent with, which Aula Connect keeps only once.
  const busy = draft.busy || draft.fixed || draft.saved.size > 0;
  const chosen = children.filter((child) => draft.chosen.has(child.child_id));
  const seen = look(scope, draft, chosen);
  if (draft.picking !== undefined && !busy)
    return pickerView(scope, draft, draft.picking, seen.holdsOf, ctx, top);
  const update = (): void => {
    state.requestUpdate();
  };
  const period = packPeriod(draft.until, draft.date, from);
  const icons = [...draft.icons.values()];
  const count = draft.edits.length + icons.length;
  // Icons alone are set on the thing, for no child chosen and no period.
  const ready =
    count > 0 &&
    !draft.busy &&
    (draft.edits.length === 0 || (chosen.length > 0 && period !== undefined));
  const go = whileOnline(state, WINDOW_WAIT);
  const listed = parts(content, draft.lessons);
  const others = content.subjects.filter(
    (subject) => !listed.some((part) => packKey(part.subject) === packKey(subject)),
  );
  const title = (part: Part): unknown =>
    part.subject === undefined ? t("packWholeDay") : aula(part.subject.name, ctx);
  return html`${top}
    ${
      children.length > 1
        ? faceChoices("pack-for", t("packChildren"), children, draft.chosen, () => busy, state)
        : nothing
    }
    <div class="pack-parts" aria-busy=${seen.loading ? "true" : "false"}>
      ${listed.map(
        (part) =>
          html`<section class="pack-part" aria-label=${part.subject?.name ?? t("packWholeDay")}>
            <h3 class="field-label pack-part-title">${title(part)}</h3>
            <ul class="pack-list">
              ${part.items.map((item) =>
                thingRow(
                  { name: item.name, icon: item.icon, added: false },
                  part.where,
                  scope,
                  draft,
                  ctx,
                  busy,
                  seen.holdsOf,
                ),
              )}
              ${addedAt(draft.edits, part.where).map((added) =>
                thingRow(
                  { name: editBrings(added), icon: added.icon, added: true },
                  part.where,
                  scope,
                  draft,
                  ctx,
                  busy,
                  seen.holdsOf,
                ),
              )}
            </ul>
            ${addButton(
              part.subject === undefined
                ? t("packAddDay")
                : t("packAddSubject", { subject: part.subject.name }),
              part.where,
              part.subject?.name ?? "",
              part.subject === undefined ? "add|day" : `add|subject|${packKey(part.subject)}`,
              scope,
              draft,
              busy,
            )}
          </section>`,
      )}
      ${
        others.length > 0
          ? html`<button
              class="text-button pack-lesson"
              type="button"
              data-pick="lesson"
              ?disabled=${busy}
              ${focusOnce(draft, "lesson")}
              @click=${() => {
                draft.picking = picker("lesson", DAY, "", "", "lesson");
                update();
              }}
            >
              ${icon("mdi:plus")}<span>${t("packAnotherLesson")}</span>
            </button>`
          : nothing
      }
    </div>
    ${
      seen.failed
        ? html`<div class="pack-preview-failed">
            ${alert("error", t("packPreviewFailed"))}
            <button
              class="text-button pack-preview-retry"
              type="button"
              @click=${() => {
                draft.previews.retryFailed();
              }}
            >
              ${icon("mdi:refresh")}<span>${t("packTryAgain")}</span>
            </button>
          </div>`
        : nothing
    }
    ${
      count > 0
        ? html`<ul class="pack-summary">
            ${draft.edits.map((edit) => html`<li>${changeText(edit, namer, ctx)}</li>`)}
            ${icons.map(({ name }) => html`<li>${t("packIconFor", { name })}</li>`)}
            ${seen.idle.map(
              ({ child, edit }) =>
                html`<li class="pack-idle">
                  ${t("packIdle", {
                    name: state.face(child).name,
                    change: changeText(edit, namer, ctx),
                  })}
                </li>`,
            )}
          </ul>`
        : nothing
    }
    <div class="pack-period">
      <label class="field"
        ><span class="field-label">${t("packHowLong")}</span>
        <div class="kg-select">
          <select
            class="text-input pack-until"
            ?disabled=${busy}
            @change=${(event: Event) => {
              draft.until = (event.target as HTMLSelectElement).value as PackUntil;
              update();
            }}
          >
            ${UNTIL.map(
              (until) =>
                html`<option value=${until} ?selected=${draft.until === until}>
                  ${
                    until === "day"
                      ? t("packOnly", { day: formatWeekdayShortDate(from, ctx.language) })
                      : until === "always"
                        ? t("packAlways")
                        : t("packToDate")
                  }
                </option>`,
            )}
          </select>
          ${icon("mdi:chevron-down", "kg-select-chevron")}
        </div></label
      >
      ${
        draft.until !== "date"
          ? nothing
          : html`<label class="field date-field"
              ><span class="field-label">${t("packLastDay")}</span
              ><input
                class="text-input"
                type="date"
                min=${from}
                .value=${draft.date}
                ?disabled=${busy}
                @input=${(event: Event) => {
                  draft.date = (event.target as HTMLInputElement).value;
                  update();
                }}
            /></label>`
      }
    </div>
    ${
      draft.saved.size > 0
        ? doneSoFar(t("packSavedFor", { names: names((child) => draft.saved.has(child.entry_id)) }))
        : nothing
    }
    ${
      draft.error === undefined
        ? nothing
        : alert(
            "error",
            draft.error instanceof ChangeFailed && draft.error.unsent && draft.saved.size > 0
              ? t("packNotSentFor", { names: names((child) => !draft.saved.has(child.entry_id)) })
              : packErrorText(draft.error, t),
          )
    }
    ${windowWait(state, t)}
    <div class="window-actions">
      <button class="text-button" type="button" @click=${close}>
        ${closeText(t, [draft], draft.fixed || draft.saved.size > 0)}
      </button>
      <button
        class="filled-button pack-save"
        type="button"
        ?disabled=${!ready}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${
          !ready
            ? nothing
            : go.click(() => {
                save(scope, draft, period);
              })
        }
      >
        ${
          draft.busy
            ? t("packSaving")
            : count === 0
              ? t("packSaveNone")
              : count === 1
                ? t("packSaveOne")
                : t("packSaveMany", { n: count })
        }
      </button>
    </div>`;
}
