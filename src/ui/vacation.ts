/**
 * The vacations: those registered for each child and not over yet, the window that registers one
 * for children chosen, and the one that deletes one. Nothing is sent without a tap.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { addVacation, deleteVacation } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { addDays, formatDayRange } from "../core/dates.ts";
import { rememberSender } from "../core/selection.ts";
import type { Child, Vacation, VacationRequest } from "../core/types.ts";
import type { RequestGroup, VacationFor, VacationGroup } from "../model/absence.ts";
import { answeredAway, vacationGroups } from "../model/absence.ts";
import type { FamilyChild } from "../model/family.ts";
import {
  COMMENT_MAX,
  VACATION_AHEAD_DAYS,
  vacationProblem,
  vacationValid,
} from "../model/vacation.ts";
import type { Address } from "./address.ts";
import type { CardState, Opening } from "./card.ts";
import type { Load } from "./loads.ts";
import { vacationAddChange, vacationDeleteChange } from "./aula-changes.ts";
import { sameChange, type AulaChange } from "./ledger.ts";
import {
  held,
  heldBy,
  ledgered,
  runEach,
  stepAfterError,
  stepFailure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  waitNote,
  type Step,
} from "./outcome.ts";
import {
  apiErrors,
  doneSoFar,
  faceImage,
  icon,
  label,
  listOf,
  loading,
  minis,
} from "./primitives.ts";
import { openRequestGroup, requestRow } from "./vacation-requests.ts";
import { head, modal } from "./window.ts";

/** A child's vacations, and the entry they are asked and registered from. */
export interface ChildVacations {
  /** The child, with its entries and day. */
  readonly family: FamilyChild;
  /** The entry acted from. */
  readonly entry: Child;
  /** The vacations, as they stand. */
  readonly load: Load<Vacation[]>;
  /** The child's vacation requests as they stand, whose answers say days it does not come. */
  readonly answers: readonly VacationRequest[];
}

/** What the window that registers a vacation holds. */
interface Draft extends Step {
  chosen: Set<number>;
  start: string;
  end: string;
  comment: string;
  /** The entries it is registered through already, where registering failed part-way. */
  saved: Set<string>;
}

function finished(
  top: TemplateResult,
  text: string,
  close: () => void,
  ctx: ViewContext,
  after: unknown,
): TemplateResult {
  return html`${top}
    <p class="done-line">${icon("mdi:check-circle-outline")}<span>${text}</span></p>
    ${after}
    <div class="window-actions">
      <button class="filled-button" type="button" @click=${close}>${ctx.t("close2")}</button>
    </div>`;
}

// The vacations the draft registers, one for each entry, of the children chosen not saved yet.
function addGroups(
  draft: Draft,
  children: readonly ChildVacations[],
  state: CardState,
): { readonly entry: Child; readonly change: AulaChange; readonly items: ChildVacations[] }[] {
  const byEntry = new Map<string, { readonly entry: Child; readonly items: ChildVacations[] }>();
  for (const item of children) {
    if (!draft.chosen.has(item.family.child.child_id) || draft.saved.has(item.entry.entry_id))
      continue;
    const group = byEntry.get(item.entry.entry_id);
    if (group) group.items.push(item);
    else byEntry.set(item.entry.entry_id, { entry: item.entry, items: [item] });
  }
  return [...byEntry.values()].map(({ entry, items }) => ({
    entry,
    items,
    change: vacationAddChange(
      entry,
      items.map((item) => item.entry.child_id),
      {
        start: draft.start,
        end: draft.end,
        comment: draft.comment.trim(),
        names: items.map((item) => state.face(item.family.child).name).join(", "),
      },
    ),
  }));
}

/**
 * Opens the window that registers a vacation for the children chosen, all of them at first, from
 * `day` to `day` where one is given; `key` is the opening button's `data-detail`, and `changed` is
 * called once it is registered.
 */
export function openAddVacation(
  state: CardState,
  children: readonly ChildVacations[],
  key: string,
  changed: () => void,
  day = "",
): void {
  // Opened from a vacation that may have gone, the window is filled with it.
  const asked = state.changes.take((entry) => entry.action === "vacation/add")?.message;
  const askedIds = asked && Array.isArray(asked.child_ids) ? asked.child_ids : undefined;
  const text = (value: unknown, fallback: string): string =>
    typeof value === "string" ? value : fallback;
  const draft: Draft = {
    chosen: new Set(
      children
        .map((item) => item.family.child.child_id)
        .filter((id) => askedIds?.includes(id) ?? true),
    ),
    start: text(asked?.start, day),
    end: text(asked?.end, day),
    comment: text(asked?.comment, ""),
    saved: new Set(),
    busy: false,
    error: undefined,
    done: false,
  };
  const finish = (): void => {
    for (const item of children)
      if (draft.chosen.has(item.family.child.child_id))
        rememberSender(item.entry.child_id, item.entry.entry_id);
    changed();
  };
  const add = (): void => {
    // A vacation is registered from one entry for the children in it: one request per guardian.
    const groups = addGroups(draft, children, state);
    runEach(
      state,
      draft,
      groups,
      {
        key: (group) => group.entry.entry_id,
        send: (group) =>
          ledgered(state, [group.change], () =>
            addVacation(
              state.callWS,
              group.entry.entry_id,
              group.items.map((item) => item.entry.child_id),
              draft.start,
              draft.end,
              draft.comment.trim(),
            ),
          )(),
        sent: draft.saved,
      },
      finish,
      changed,
    );
  };
  state.openModal(
    key,
    (ctx, close) => {
      const groups = addGroups(draft, children, state);
      heldBy(
        state,
        draft,
        groups.map((group) => group.change),
        (entry) => {
          // The same vacation, whichever login sent it, is the group's that would send it.
          for (const group of groups)
            if (group.change.same === entry.same) draft.saved.add(group.entry.entry_id);
          draft.done = addGroups(draft, children, state).length === 0;
          if (draft.done) finish();
          else changed();
        },
      );
      return modal(addWindow(draft, children, ctx, close, state, add), close);
    },
    { kind: "ferie", ids: [] },
  );
}

const PROBLEMS = { past: "vacationPast", order: "vacationOrder", ahead: "vacationAhead" } as const;

// Nothing is said of the days while they can be sent; where they cannot, why.
function daysProblem(draft: Draft, ctx: ViewContext): unknown {
  const problem = vacationProblem(draft.start, draft.end, ctx.today);
  return problem === undefined
    ? nothing
    : html`<p class="window-note" role="alert">
        ${icon("mdi:information-outline")}<span>${ctx.t(PROBLEMS[problem])}</span>
      </p>`;
}

function addWindow(
  draft: Draft,
  children: readonly ChildVacations[],
  ctx: ViewContext,
  close: () => void,
  state: CardState,
  add: () => void,
): TemplateResult {
  const { t } = ctx;
  // With one child there is no choice of children to show whom it is for: the head names it.
  const [only] = children;
  const top = head(
    t("addVacation"),
    children.length === 1 && only ? [state.face(only.family.child).name] : [],
    [],
    ctx,
    close,
    html`<span class="window-icon">${icon("mdi:beach")}</span>`,
  );
  if (draft.done)
    return finished(
      top,
      t("vacationAdded"),
      close,
      ctx,
      stepAfterError(draft, t("afterVacationAdded"), t),
    );
  const last = addDays(ctx.today, VACATION_AHEAD_DAYS);
  const valid = vacationValid(draft.start, draft.end, ctx.today);
  const chosen = children.filter((item) => draft.chosen.has(item.family.child.child_id));
  const ready = valid && chosen.length > 0 && !held(draft);
  const go = whileOnline(state, WINDOW_WAIT);
  // Once it is registered for some, the rest is registered for the same days.
  const fixed = draft.busy || draft.saved.size > 0;
  const saved = (item: ChildVacations): boolean => draft.saved.has(item.entry.entry_id);
  const date = (which: "start" | "end", name: string, min: string): TemplateResult =>
    html`<label class="date-field"
      ><span class="field-label">${name}</span
      ><input
        class="text-input"
        type="date"
        min=${min}
        max=${last}
        .value=${draft[which]}
        ?disabled=${fixed}
        @input=${(event: Event) => {
          draft[which] = (event.target as HTMLInputElement).value;
          if (which === "start" && (draft.end === "" || draft.end < draft.start))
            draft.end = draft.start;
          state.requestUpdate();
        }}
    /></label>`;
  return html`${top}
    ${
      children.length > 1
        ? html`<div class="field">
            <span class="field-label" id="vacation-for">${t("vacationFor")}</span>
            <div class="choices" role="group" aria-labelledby="vacation-for">
              ${children.map((item) => {
                const id = item.family.child.child_id;
                const face = state.face(item.family.child);
                return html`<button
                  class="choice face-choice"
                  type="button"
                  aria-pressed=${draft.chosen.has(id) ? "true" : "false"}
                  ?disabled=${draft.busy || saved(item)}
                  @click=${() => {
                    if (!draft.chosen.delete(id)) draft.chosen.add(id);
                    state.requestUpdate();
                  }}
                >
                  ${faceImage(face, "mini")}<span>${face.name}</span>
                </button>`;
              })}
            </div>
          </div>`
        : nothing
    }
    <div class="field date-fields">
      ${date("start", t("vacationFrom"), ctx.today)}
      ${date("end", t("vacationTo"), draft.start === "" ? ctx.today : draft.start)}
    </div>
    ${daysProblem(draft, ctx)}
    <div class="field">
      <label class="field-label" for="vacation-comment">${t("commentLabel")}</label>
      <textarea
        id="vacation-comment"
        class="text-input"
        rows="2"
        maxlength=${COMMENT_MAX}
        .value=${draft.comment}
        ?disabled=${fixed}
        @input=${(event: Event) => {
          draft.comment = (event.target as HTMLTextAreaElement).value;
          state.requestUpdate();
        }}
      ></textarea>
      <span class="field-count" aria-live="polite"
        >${t("commentCount", { n: draft.comment.length })}</span
      >
    </div>
    ${
      valid && chosen.length > 0
        ? html`<p class="info-line">
            ${icon("mdi:calendar-check-outline")}<span
              >${t("vacationSummary", {
                names: listOf(
                  chosen.map((item) => state.face(item.family.child).name),
                  ctx,
                ),
                days: formatDayRange(draft.start, draft.end, ctx.language, "long"),
              })}</span
            >
          </p>`
        : nothing
    }
    ${
      draft.saved.size > 0
        ? doneSoFar(
            t("vacationAddedFor", {
              names: listOf(
                chosen.filter(saved).map((item) => state.face(item.family.child).name),
                ctx,
              ),
            }),
          )
        : nothing
    }
    ${stepFailure(state, draft, ctx)} ${windowWait(state, t, draft)}
    <div class="window-actions">
      <button class="text-button" type="button" @click=${close}>${t("cancel")}</button>
      <button
        class="filled-button"
        type="button"
        ?disabled=${!ready}
        aria-disabled=${go.disabled}
        aria-describedby=${go.describedBy}
        @click=${go.click(add)}
      >
        ${draft.busy ? t("sending") : t("addVacation")}
      </button>
    </div>`;
}

/**
 * Opens the window that deletes a vacation for the children chosen of those it is registered for,
 * all of them at first, once confirmed; `key` is the opening button's `data-detail`, and `changed`
 * is called once it is deleted.
 */
export function openDeleteVacation(
  state: CardState,
  group: VacationGroup,
  key: string,
  changed: () => void,
): void {
  const items = group.items.filter(
    (item) => item.vacation.editable && item.entry.allowed.includes("vacations"),
  );
  const chosen = new Set(items.map((item) => item.child.child_id));
  const step: Step = { busy: false, error: undefined, done: false };
  // What is deleted already, where deleting failed part-way: it is not asked again.
  const deleted = new Set<string>();
  const idOf = (item: VacationFor): string => `${item.entry.entry_id}|${String(item.vacation.id)}`;
  const changeOf = (item: VacationFor): AulaChange => {
    const same = items.filter((found) => idOf(found) === idOf(item));
    return vacationDeleteChange(
      item.entry,
      item.vacation.id,
      same.map((found) => found.child.child_id),
      {
        start: item.vacation.start,
        end: item.vacation.end,
        names: same.map((found) => state.face(found.child).name).join(", "),
      },
    );
  };
  // A vacation registered for several children may be one in Aula: it is deleted once.
  const waiting = (): VacationFor[] => {
    const ids = new Map<string, VacationFor>();
    for (const item of items.filter((found) => chosen.has(found.child.child_id)))
      if (!deleted.has(idOf(item))) ids.set(idOf(item), item);
    return [...ids.values()];
  };
  const remove = (): void => {
    runEach(
      state,
      step,
      waiting(),
      {
        key: idOf,
        send: (item) =>
          ledgered(state, [changeOf(item)], () =>
            deleteVacation(state.callWS, item.entry.entry_id, item.vacation.id),
          )(),
        sent: deleted,
      },
      changed,
      changed,
    );
  };
  state.openModal(key, (ctx, close) => {
    const left = waiting();
    heldBy(state, step, left.map(changeOf), (entry) => {
      for (const item of left) if (sameChange(changeOf(item), entry)) deleted.add(idOf(item));
      step.done = waiting().length === 0;
      changed();
    });
    const go = whileOnline(state, WINDOW_WAIT);
    const { t } = ctx;
    const faces = items.map((item) => state.face(item.child));
    const days = formatDayRange(group.start, group.end, ctx.language, "long");
    const top = head(
      t("deleteVacationTitle", {
        name: listOf(
          faces.map((face) => face.name),
          ctx,
        ),
      }),
      [days],
      [],
      ctx,
      close,
      minis(faces, ctx, "window-faces"),
    );
    return modal(
      step.done
        ? finished(
            top,
            t("vacationDeleted"),
            close,
            ctx,
            stepAfterError(step, t("afterVacationDeleted"), t),
          )
        : html`${top}
            ${group.comment ? html`<p class="window-note">${icon("mdi:comment-text-outline")}<span>${group.comment}</span></p>` : nothing}
            ${
              items.length > 1
                ? html`<div class="field">
                    <span class="field-label" id="delete-for">${t("vacationFor")}</span>
                    <div class="choices" role="group" aria-labelledby="delete-for">
                      ${items.map((item) => {
                        const id = item.child.child_id;
                        const face = state.face(item.child);
                        return html`<button
                          class="choice face-choice"
                          type="button"
                          aria-pressed=${chosen.has(id) ? "true" : "false"}
                          ?disabled=${step.busy || deleted.has(idOf(item))}
                          @click=${() => {
                            if (!chosen.delete(id)) chosen.add(id);
                            state.requestUpdate();
                          }}
                        >
                          ${faceImage(face, "mini")}<span>${face.name}</span>
                        </button>`;
                      })}
                    </div>
                  </div>`
                : nothing
            }
            ${
              deleted.size > 0
                ? doneSoFar(
                    t("vacationDeletedFor", {
                      names: listOf(
                        items
                          .filter((item) => deleted.has(idOf(item)))
                          .map((item) => state.face(item.child).name),
                        ctx,
                      ),
                    }),
                  )
                : nothing
            }
            ${stepFailure(state, step, ctx)} ${windowWait(state, t, step)}
            <div class="window-actions">
              <button class="text-button" type="button" @click=${close}>${t("cancel")}</button>
              <button
                class="filled-button danger"
                type="button"
                ?disabled=${held(step) || chosen.size === 0}
                aria-disabled=${go.disabled}
                aria-describedby=${go.describedBy}
                @click=${go.click(remove)}
              >
                ${step.busy ? t("sending") : t("deleteVacation")}
              </button>
            </div>`,
      close,
    );
  });
}

/** Shows a vacation's row, with the button that deletes it where that is allowed. */
export function vacationRow(
  group: VacationGroup,
  ctx: ViewContext,
  state: CardState,
  changed: () => void,
): TemplateResult {
  const go = whileOnline(state);
  const { t } = ctx;
  const faces = group.items.map((item) => state.face(item.child));
  const days = formatDayRange(group.start, group.end, ctx.language, "long");
  const deletable = group.items.some(
    (item) => item.vacation.editable && item.entry.allowed.includes("vacations"),
  );
  const key = `vacation|${group.key}`;
  return html`<li class="family-row">
    ${minis(faces, ctx, "family-faces")}
    <span class="family-text">
      <span class="family-title">${days}</span>
      <span class="family-sub"
        >${[
          listOf(
            faces.map((face) => face.name),
            ctx,
          ),
          group.comment,
        ]
          .filter(Boolean)
          .join(" · ")}</span
      >
    </span>
    ${group.start <= ctx.today ? label(t("vacationOngoing")) : nothing}
    ${
      deletable
        ? html`<button
            class="icon-button"
            type="button"
            aria-haspopup="dialog"
            aria-label=${`${t("deleteVacation")}: ${days}`}
            data-detail=${key}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              openDeleteVacation(state, group, key, changed);
            })}
          >
            ${icon("mdi:delete-outline")}
          </button>`
        : nothing
    }
  </li>`;
}

/** What the Ferie/fri card shows besides the vacations. */
export interface VacationCardParts {
  /** The vacation requests that can still be answered, once for every child they are asked of. */
  readonly requests: readonly RequestGroup[];
  /** Why a child's requests could not be had, where they could not. */
  readonly requestErrors: readonly unknown[];
  /** Called once a vacation is registered or deleted. */
  readonly changed: () => void;
  /** Called once a request is answered. */
  readonly answered: () => void;
}

/**
 * Renders the Ferie/fri card: the requests awaiting an answer, the vacations registered, the
 * buttons that register one, and the requests answered, folded.
 */
export function renderVacations(
  children: readonly ChildVacations[],
  ctx: ViewContext,
  state: CardState,
  parts: VacationCardParts,
): TemplateResult {
  const go = whileOnline(state);
  const { t } = ctx;
  const { changed, answered } = parts;
  const waiting = children.some(({ load }) => load.data === undefined && load.error === undefined);
  const allowed = children.filter(({ entry }) => entry.allowed.includes("vacations"));
  const groups = vacationGroups(
    children.map(({ family, entry, load, answers }) => ({
      child: family.child,
      entry,
      data: load.data && [...load.data, ...answeredAway(answers, load.data)],
    })),
    ctx.today,
  );
  const failed = children.flatMap(({ load }) =>
    load.error !== undefined && load.data === undefined ? [load.error] : [],
  );
  const errors = [...parts.requestErrors, ...failed];
  const missing = parts.requests.filter((group) => group.missing);
  const answeredGroups = parts.requests.filter((group) => !group.missing);
  return html`<section class="family-card" aria-label=${t("vacations")}>
    <h2 class="block-head">
      ${icon("mdi:island")}<span>${t("vacations")}</span>
      ${groups.length > 0 ? label(t("vacationsCount", { n: groups.length }), "count") : nothing}
    </h2>
    ${apiErrors(errors, t)}${allowed.length > 0 ? waitNote(state, t) : nothing}
    ${
      missing.length > 0
        ? html`<h3 class="family-head">${t("missingAnswer")}</h3>
            <ul class="family-rows">
              ${missing.map((group) => requestRow(group, ctx, state, answered))}
            </ul>`
        : nothing
    }
    ${
      groups.length > 0
        ? html`<h3 class="family-head">${t("vacationsRegistered")}</h3>
            <ul class="family-rows">
              ${groups.map((group) => vacationRow(group, ctx, state, changed))}
            </ul>`
        : waiting
          ? loading(t)
          : missing.length > 0
            ? nothing
            : html`<p class="empty-line">
                ${icon("mdi:calendar-blank-outline")}<span>${t("noVacations")}</span>
              </p>`
    }
    ${
      allowed.length === 0
        ? nothing
        : html`<div class="window-actions">
            <button
              class="text-button"
              type="button"
              aria-haspopup="dialog"
              data-detail="vacation-today"
              aria-disabled=${go.disabled}
              aria-describedby=${go.describedBy}
              @click=${go.click(() => {
                openAddVacation(state, allowed, "vacation-today", changed, ctx.today);
              })}
            >
              ${t("dayOffToday")}
            </button>
            <button
              class="filled-button"
              type="button"
              aria-haspopup="dialog"
              data-detail="vacation-add"
              aria-disabled=${go.disabled}
              aria-describedby=${go.describedBy}
              @click=${go.click(() => {
                openAddVacation(state, allowed, "vacation-add", changed);
              })}
            >
              ${icon("mdi:plus")}<span>${t("addVacation")}</span>
            </button>
          </div>`
    }
    ${
      answeredGroups.length > 0
        ? html`<details class="family-fold">
            <summary>
              <span>${t("requestsAnswered", { n: answeredGroups.length })}</span
              >${icon("mdi:chevron-down", "chevron")}
            </summary>
            <ul class="family-rows">
              ${answeredGroups.map((group) => requestRow(group, ctx, state, answered))}
            </ul>
          </details>`
        : nothing
    }
  </section>`;
}

/**
 * Returns how the window of the Fravær the page's address names is opened: a vacation request's,
 * found among the children's once they have come, or the one that registers a vacation, for the
 * children whose entry allows it.
 */
export function vacationOpening(
  address: Address,
  children: readonly ChildVacations[],
  parts: VacationCardParts,
  requestsWaiting: boolean,
  state: CardState,
): Opening {
  if (address.kind === "ferie") {
    const allowed = children.filter(({ entry }) => entry.allowed.includes("vacations"));
    if (allowed.length === 0) return "addressNotShared";
    return () => {
      openAddVacation(state, allowed, "vacation-add", parts.changed);
    };
  }
  const group = parts.requests.find((found) =>
    found.items.some((item) => String(item.request.id) === address.ids[0]),
  );
  if (!group) return requestsWaiting ? "wait" : "addressGone";
  return () => {
    openRequestGroup(state, group, `request|${group.key}`, parts.answered);
  };
}
