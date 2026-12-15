/**
 * The changes to what a child brings: the window that makes one for the children chosen, a change
 * said in a sentence with its days and who made it, and the button that deletes it. Nothing is
 * sent without a tap, and nothing of it goes to Aula: Aula Connect keeps the family's changes.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";
import { ref } from "lit/directives/ref.js";

import { addPackChange, ChangeFailed, deletePackChange, packErrorText } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { capitalize, formatShortDate, formatWeekdayShortDate } from "../core/dates.ts";
import type {
  Child,
  PackChange,
  PackChangeKind,
  PackChangeRequest,
  PackWhere,
} from "../core/types.ts";
import type { DayContent } from "../model/blocks.ts";
import {
  changeEnd,
  chosenIcon,
  packRequest,
  presentAt,
  type PackDraft,
  type PackUntil,
} from "../model/pack.ts";
import type { SubjectNamer } from "../model/subjects.ts";
import { iconSuggestions, packIcon, thingKey } from "../model/things.ts";
import type { CardState } from "./card.ts";
import { iconChoice } from "./icon-choice.ts";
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
  const end = changeEnd(change);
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
 * Shows the button that opens the window changing what is brought at `where` on the day, where
 * the child's entry allows it; `key` is its `data-detail`.
 */
export function packEdit(
  scope: PackScope,
  where: PackWhere | undefined,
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
      openPackChange(scope, where, key);
    }}
  >
    ${icon(adding ? "mdi:plus" : "mdi:pencil-outline")}<span
      >${ctx.t(adding ? "packAdd" : "packEdit")}</span
    >
  </button>`;
}

/** What the window that makes a change holds. */
interface Draft extends PackDraft, Step {
  chosen: Set<number>;
  /** The entries it is saved through already, where a save failed part-way. */
  saved: Set<string>;
  /** Whether a save may have been kept, so that the change is no longer changed but sent again. */
  fixed: boolean;
  /** The key every save of the window is sent with, so that Aula Connect keeps it only once. */
  readonly requestKey: string;
  /** Whether every icon is offered for the thing brought, rather than the few likely. */
  allIcons: boolean;
}

// A random key of 32 hex digits. `crypto.randomUUID` needs a secure context, and Home Assistant
// may be served over plain http.
function newRequestKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// From Remember, the first subject that brings something, else the day.
function firstWhere(content: DayContent): PackWhere {
  const keys = new Set(content.pack.flatMap((row) => (row.subject ? [row.subject.key] : [])));
  const subject = content.subjects.find((item) => keys.has(item.key));
  return subject === undefined
    ? { kind: "day", name: null }
    : { kind: "subject", name: subject.raw };
}

/**
 * Opens the window that changes what is brought from the day shown, for the child and any other
 * children chosen: at a thing, a subject or the whole day, `where` given, else the first that
 * brings something. `key` is the opening button's `data-detail`.
 */
export function openPackChange(scope: PackScope, given: PackWhere | undefined, key: string): void {
  const { content, state } = scope;
  const where = given ?? firstWhere(content);
  const present = presentAt(where, content.view.pack, content.namer);
  const draft: Draft = {
    where,
    kind: present.length > 0 ? "replace" : "add",
    replaces: "",
    thing: "",
    until: "day",
    date: "",
    chosen: new Set([scope.child.child_id]),
    saved: new Set(),
    fixed: false,
    requestKey: newRequestKey(),
    allIcons: false,
    busy: false,
    error: undefined,
    done: false,
  };
  state.openModal(key, (ctx, close) => modal(changeWindow(scope, draft, ctx, close), close));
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

const KINDS: readonly (readonly [PackChangeKind, "packReplace" | "packAdd" | "packRemove"])[] = [
  ["replace", "packReplace"],
  ["add", "packAdd"],
  ["remove", "packRemove"],
];

const UNTIL: readonly (readonly [PackUntil, "packSameDay" | "packOpen" | "packToDate"])[] = [
  ["day", "packSameDay"],
  ["open", "packOpen"],
  ["date", "packToDate"],
];

function save(scope: PackScope, draft: Draft, request: PackChangeRequest): void {
  const { state } = scope;
  // A change is made through one entry for the children in it: one request per guardian, and an
  // entry it was saved through already is not sent again.
  const byEntry = new Map<string, number[]>();
  for (const child of packers(scope)) {
    if (!draft.chosen.has(child.child_id) || draft.saved.has(child.entry_id)) continue;
    byEntry.set(child.entry_id, [...(byEntry.get(child.entry_id) ?? []), child.child_id]);
  }
  run(
    state,
    draft,
    async () => {
      for (const [entryId, ids] of byEntry) {
        await addPackChange(state.callWS, entryId, ids, request, draft.requestKey);
        draft.saved.add(entryId);
      }
    },
    () => undefined,
    {
      failed: (error) => {
        if (unsure(error)) draft.fixed = true;
      },
    },
  );
}

// The children a change may be made for: the child first, then the others shown whose entry allows it.
function packers(scope: PackScope): Child[] {
  return [
    scope.child,
    ...scope.children.filter(
      (child) => child.child_id !== scope.child.child_id && canChange(child),
    ),
  ];
}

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
      <p class="done-line">${icon("mdi:check-circle-outline")}<span>${t("packSaved")}</span></p>
      <div class="window-actions">
        <button class="filled-button" type="button" @click=${close} ${ref(focusDone)}>
          ${t("close2")}
        </button>
      </div>`;
  const update = (): void => {
    state.requestUpdate();
  };
  forgetUnsent(state, draft);
  // Once a save may have been kept, the window sends that same change again, to the rest alone,
  // under the window's request, which Aula Connect keeps a change for only once.
  const busy = draft.busy || draft.fixed || draft.saved.size > 0;
  const place = draft.where.name ?? "";
  const present = presentAt(draft.where, content.view.pack, namer);
  const typed =
    draft.kind !== "remove" &&
    draft.thing.trim() !== "" &&
    !content.things.some((thing) => thingKey(thing.name) === thingKey(draft.thing));
  const chosenIconNow = chosenIcon(draft, content.things, content.used);
  const request = packRequest(draft, from, chosenIconNow);
  const chosen = children.filter((child) => draft.chosen.has(child.child_id));
  const ready = chosen.length > 0 && !draft.busy ? request : undefined;
  const go = whileOnline(state, WINDOW_WAIT);
  const thingChoice = (
    name: string,
    sent: string | null,
    which: "thing" | "replaces",
  ): TemplateResult =>
    choice(
      thingKey(draft[which]) === thingKey(name),
      busy,
      html`${icon(packIcon(name, sent))}<span>${aula(name, ctx)}</span>`,
      () => {
        draft[which] = name;
        if (which === "thing") draft.icon = undefined;
        update();
      },
    );
  return html`${top}
    ${
      children.length > 1
        ? field(
            "pack-for",
            t("packChildren"),
            children.map((child) => {
              const face = state.face(child);
              return choice(
                draft.chosen.has(child.child_id),
                busy,
                html`${faceImage(face, "mini")}<span>${face.name}</span>`,
                () => {
                  if (!draft.chosen.delete(child.child_id)) draft.chosen.add(child.child_id);
                  update();
                },
                "choice face-choice",
              );
            }),
          )
        : nothing
    }
    ${
      draft.where.kind === "thing"
        ? html`<div class="field">
            <span class="field-label">${t("packWhere")}</span>
            <p class="pack-fixed">
              ${icon(packIcon(place, null))}<span>${t("packInThing", { name: place })}</span>
            </p>
          </div>`
        : field("pack-where", t("packWhere"), [
            ...content.subjects.map((subject) =>
              choice(
                draft.where.kind === "subject" && namer(place).key === subject.key,
                busy,
                aula(subject.name, ctx),
                () => {
                  draft.where = { kind: "subject", name: subject.raw };
                  draft.replaces = "";
                  update();
                },
              ),
            ),
            choice(draft.where.kind === "day", busy, t("packWholeDay"), () => {
              draft.where = { kind: "day", name: null };
              draft.replaces = "";
              update();
            }),
          ])
    }
    ${field(
      "pack-what",
      t("packWhat"),
      KINDS.map(([kind, text]) =>
        choice(draft.kind === kind, busy, t(text), () => {
          draft.kind = kind;
          update();
        }),
      ),
    )}
    ${
      draft.kind === "add"
        ? nothing
        : present.length === 0
          ? html`<div class="field">
              <span class="field-label">${t("packOut")}</span>
              <p class="window-note">${t("packNothingHere")}</p>
            </div>`
          : field(
              "pack-out",
              t("packOut"),
              present.map((item) => thingChoice(item.name, item.icon, "replaces")),
            )
    }
    ${
      draft.kind === "remove"
        ? nothing
        : html`${field(
              "pack-in",
              t("packIn"),
              [...content.things, ...content.used].map((item) =>
                thingChoice(item.name, item.icon, "thing"),
              ),
            )}
            <label class="field"
              ><span class="field-label">${t("packType")}</span
              ><input
                class="text-input pack-name"
                type="text"
                .value=${draft.thing}
                ?disabled=${busy}
                @input=${(event: Event) => {
                  draft.thing = (event.target as HTMLInputElement).value;
                  update();
                }}
            /></label>
            ${
              typed
                ? iconChoice(
                    {
                      id: "pack-icon",
                      chosen: chosenIconNow,
                      offered: iconSuggestions(
                        draft.thing,
                        content.used.flatMap((thing) => (thing.icon === null ? [] : [thing.icon])),
                      ),
                      all: draft.allIcons,
                      busy,
                      pick: (chosen) => {
                        draft.icon = chosen;
                        update();
                      },
                      toggle: () => {
                        draft.allIcons = !draft.allIcons;
                        update();
                      },
                    },
                    ctx,
                  )
                : nothing
            }`
    }
    <div class="field">
      <span class="field-label">${t("packFromLabel")}</span>
      <p class="pack-fixed">${icon("mdi:calendar-start")}<span>${day}</span></p>
    </div>
    ${field(
      "pack-until",
      t("packUntil"),
      UNTIL.map(([until, text]) =>
        choice(draft.until === until, busy, t(text), () => {
          draft.until = until;
          update();
        }),
      ),
    )}
    ${
      draft.until !== "date"
        ? nothing
        : html`<label class="date-field"
            ><span class="field-label">${t("packUntil")}</span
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
    ${
      request !== undefined && chosen.length > 0
        ? html`<p class="info-line">
            ${icon("mdi:bag-checked")}<span
              >${changeText(request, namer, ctx)} · ${names(() => true)}</span
            >
          </p>`
        : nothing
    }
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
        class="filled-button"
        type="button"
        ?disabled=${ready === undefined}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${
          ready === undefined
            ? nothing
            : go.click(() => {
                save(scope, draft, ready);
              })
        }
      >
        ${draft.busy ? t("packSaving") : t("packSave")}
      </button>
    </div>`;
}
