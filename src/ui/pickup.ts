/**
 * Coming and going's pickup people: those who may collect each child, the parents first, the window that
 * adds a name for the children chosen, and the one that deletes one. Nothing is sent without a
 * tap.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";
import { ref } from "lit/directives/ref.js";

import { addPickup, deletePickup } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { rememberSender } from "../core/selection.ts";
import { glue } from "../core/text.ts";
import type { Child, ListedChange, PlansData } from "../core/types.ts";
import {
  PICKUP_NAME_MAX,
  PICKUP_NAME_MIN,
  pickupGroups,
  type ChildPickup,
  type PickupGroup,
} from "../model/plans.ts";
import type { CardState } from "./card.ts";
import { choice, field } from "./pack.ts";
import { apiError, doneSoFar, faceImage, icon, listOf, loading, minis } from "./primitives.ts";
import {
  follow,
  held,
  listedNote,
  listedNotes,
  runEach,
  stepAfterError,
  stepFailure,
  whileOnline,
  waitNote,
  windowWait,
  WINDOW_WAIT,
  closeText,
  type Step,
} from "./outcome.ts";
import { hasName } from "./records.ts";
import { concerning } from "./waiting.ts";
import { focusDone, head, modal } from "./window.ts";

/** A child whose pickup people have come. */
export type ReadPickup = ChildPickup & { readonly data: PlansData };

/** Tells whether a child's pickup people may be changed: its entry allows it, and Aula does too. */
function changesPickup(item: ChildPickup): item is ReadPickup {
  return item.entry.allowed.includes("presence_plans") && item.data?.custody === true;
}

function finished(
  top: TemplateResult,
  text: string,
  close: () => void,
  ctx: ViewContext,
  after: unknown,
) {
  return html`${top}
    <p class="done-line">${icon("mdi:check-circle-outline")}<span>${text}</span></p>
    ${after}
    <div class="window-actions">
      <button class="filled-button" type="button" @click=${close} ${ref(focusDone)}>
        ${ctx.t("close2")}
      </button>
    </div>`;
}

function faceChoices(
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

/** What the window that adds a pickup person holds. */
interface Draft extends Step {
  name: string;
  chosen: Set<number>;
  /** The entries the name is saved through already, where a save failed part-way. */
  saved: Set<string>;
}

/**
 * Returns the listed changes of a name that concern a window for the children `ids`: of the name
 * `name`, every one where it is empty, and every one whose name is not told.
 */
function nameChanges(
  state: CardState,
  ids: readonly number[],
  name: string,
): readonly ListedChange[] {
  return concerning(state.waiting.list(), { commands: ["pickup/add"], children: ids }).filter(
    (change) => name === "" || change.title === null || hasName([{ name: change.title }], name),
  );
}

/**
 * Opens the window that adds a name who may collect the children chosen, all of them at first;
 * `key` is the opening button's `data-detail`. Each guardian's children are sent the name once,
 * with a key of their own, and a change of the name Aula Connect lists for a child chosen is shown.
 * `added` is told the name and the children once it is added for every one of them.
 */
export function openAddPickup(
  state: CardState,
  children: readonly ReadPickup[],
  key: string,
  added?: (name: string, ids: readonly number[]) => void,
): void {
  const draft: Draft = {
    name: "",
    chosen: new Set(children.map((item) => item.child.child_id)),
    saved: new Set(),
    busy: false,
    error: undefined,
    done: false,
  };
  const chosenOf = (): ReadPickup[] =>
    children.filter((item) => draft.chosen.has(item.child.child_id));
  // A child Aula lists the name for already is not sent it again.
  const waiting = (name: string): ReadPickup[] =>
    chosenOf().filter(
      ({ entry, data }) => !draft.saved.has(entry.entry_id) && !hasName(data.pickup.others, name),
    );
  const finish = (): void => {
    for (const { entry } of chosenOf()) rememberSender(entry.child_id, entry.entry_id);
    added?.(
      draft.name.trim(),
      chosenOf().map((item) => item.child.child_id),
    );
  };
  const add = (): void => {
    // A name is saved through one entry for the children in it: one request per guardian.
    const byEntry = new Map<string, number[]>();
    const name = draft.name.trim();
    for (const { entry } of waiting(name))
      byEntry.set(entry.entry_id, [...(byEntry.get(entry.entry_id) ?? []), entry.child_id]);
    runEach(
      state,
      draft,
      [...byEntry],
      {
        key: ([entryId]) => entryId,
        send: ([entryId, ids], callWS) => addPickup(callWS, entryId, ids, name),
        sent: draft.saved,
      },
      finish,
    );
  };
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const go = whileOnline(state, WINDOW_WAIT);
    follow(state, draft);
    const top = head(
      t("pickupAdd"),
      [],
      [],
      ctx,
      close,
      html`<span class="window-icon">${icon("mdi:account-plus-outline")}</span>`,
    );
    const name = draft.name.trim();
    if (draft.done)
      return modal(
        finished(
          top,
          t("pickupAdded", { name }),
          close,
          ctx,
          stepAfterError(draft, t("afterPickupAdded", { name }), t),
        ),
        close,
      );
    const chosen = chosenOf();
    // What was sent is followed as it was sent: the name and the children wait for it.
    const locked = held(draft) || draft.saved.size > 0;
    const valid = name.length >= PICKUP_NAME_MIN && name.length <= PICKUP_NAME_MAX;
    const names = (only: (item: ChildPickup) => boolean): string =>
      listOf(
        chosen.filter(only).map((item) => state.face(item.child).name),
        ctx,
      );
    return modal(
      html`${top}
        ${
          children.length > 1
            ? faceChoices(
                "pickup-for",
                t("pickupFor"),
                children.map((item) => item.child),
                draft.chosen,
                (child) =>
                  locked ||
                  children.some(
                    (item) =>
                      item.child.child_id === child.child_id &&
                      draft.saved.has(item.entry.entry_id),
                  ),
                state,
              )
            : nothing
        }
        <label class="field"
          ><span class="field-label">${t("pickupName")}</span
          ><input
            class="text-input pickup-name"
            type="text"
            maxlength=${PICKUP_NAME_MAX}
            .value=${draft.name}
            ?disabled=${locked}
            @input=${(event: Event) => {
              const input = event.target as HTMLInputElement;
              if (locked) input.value = draft.name;
              else draft.name = input.value;
              state.requestUpdate();
            }}
        /></label>
        ${
          name !== "" && !valid
            ? html`<p class="window-note" role="alert">
                ${icon("mdi:information-outline")}<span>${t("planProblemName")}</span>
              </p>`
            : nothing
        }
        ${
          draft.saved.size > 0
            ? doneSoFar(
                t("pickupAddedFor", {
                  names: names((item) => draft.saved.has(item.entry.entry_id)),
                }),
              )
            : nothing
        }
        ${stepFailure(state, draft, ctx)}
        ${listedNotes(
          state,
          nameChanges(
            state,
            chosen.map((item) => item.child.child_id),
            valid ? name : "",
          ),
          ctx,
          draft,
        )}
        ${windowWait(state, t, draft)}
        <div class="window-actions">
          <button class="text-button" type="button" @click=${close}>
            ${closeText(t, [draft], draft.saved.size > 0)}
          </button>
          <button
            class="filled-button"
            type="button"
            ?disabled=${!valid || chosen.length === 0 || held(draft)}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(add)}
          >
            ${draft.busy ? t("sending") : t("pickupAdd")}
          </button>
        </div>`,
      close,
    );
  });
}

/** A child a name the family added is deleted for, with Aula's id of it when the window opened. */
type Item = PickupGroup["items"][number] & { readonly id: number };

/** One of Aula's ids of a name for a child. */
interface Named {
  readonly item: Item;
  readonly id: number;
}

/**
 * Opens the window that deletes a name for the children chosen of those it may collect, all of them
 * at first; `key` is the opening button's `data-detail`, and `now` the children's pickup people as
 * the card reads them now. Each child's name has an id of its own, as Aula gives it now: each is
 * deleted once, with a key of its own.
 */
export function openDeletePickup(
  state: CardState,
  group: PickupGroup,
  changeable: ReadonlySet<string>,
  key: string,
  now: () => readonly ChildPickup[],
): void {
  const items = group.items.filter(
    (item): item is Item => item.id !== null && changeable.has(item.entry.entry_id),
  );
  const chosen = new Set(items.map((item) => item.child.child_id));
  const step: Step = { busy: false, error: undefined, done: false };
  const deleted = new Set<string>();
  // Aula may list the name under another id since the window opened, as when it was deleted and
  // added anew, or no longer: a child without it has it deleted.
  const namesOf = (item: Item): Named[] => {
    const data = now().find(
      (each) =>
        each.child.child_id === item.child.child_id && each.entry.entry_id === item.entry.entry_id,
    )?.data;
    const ids =
      data === undefined
        ? [item.id]
        : data.pickup.others.filter((other) => hasName([other], group.name)).map(({ id }) => id);
    return ids.map((id) => ({ item, id }));
  };
  const keyOf = ({ item, id }: Named): string => `${item.entry.entry_id}|${String(id)}`;
  const gone = (item: Item): boolean => namesOf(item).every((named) => deleted.has(keyOf(named)));
  const remove = (left: readonly Item[]): void => {
    runEach(
      state,
      step,
      left.flatMap(namesOf),
      {
        key: keyOf,
        send: ({ item, id }, callWS) => deletePickup(callWS, item.entry.entry_id, id),
        sent: deleted,
      },
      () => undefined,
    );
  };
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const go = whileOnline(state, WINDOW_WAIT);
    follow(state, step);
    const faces = items.map((item) => state.face(item.child));
    const top = head(
      t("pickupDelete"),
      [group.name],
      [],
      ctx,
      close,
      minis(faces, ctx, "window-faces"),
    );
    const shown = items.filter((item) => chosen.has(item.child.child_id));
    const left = shown.filter((item) => !gone(item));
    const goneFor = (): string =>
      t("pickupDeletedFor", {
        names: listOf(
          items.filter(gone).map((item) => state.face(item.child).name),
          ctx,
        ),
      });
    // The name is deleted only where no child has it, whichever were chosen; the window is done
    // once no child chosen has it, by its delete or as Aula lists it no more.
    if (shown.length > 0 && left.length === 0 && !held(step))
      return modal(
        finished(
          top,
          items.every(gone) ? t("pickupDeleted", { name: group.name }) : goneFor(),
          close,
          ctx,
          stepAfterError(step, t("afterPickupDeleted", { name: group.name }), t),
        ),
        close,
      );
    // Once a delete went, or may have, the children it is for stay chosen: unticking one left
    // would make the window say it finished what it did not.
    const locked = held(step) || deleted.size > 0;
    return modal(
      html`${top}
        ${
          items.length > 1
            ? faceChoices(
                "pickup-delete-for",
                t("pickupFor"),
                items.map((item) => item.child),
                chosen,
                (child) =>
                  locked ||
                  items.some((item) => item.child.child_id === child.child_id && gone(item)),
                state,
              )
            : nothing
        }
        ${left.length < shown.length ? doneSoFar(goneFor()) : nothing}
        ${
          left.length > 0
            ? html`<p class="info-line">
                ${icon("mdi:account-remove-outline")}<span
                  >${t("pickupDeleteSays", {
                    name: group.name,
                    names: listOf(
                      left.map((item) => state.face(item.child).name),
                      ctx,
                    ),
                  })}</span
                >
              </p>`
            : nothing
        }
        ${stepFailure(state, step, ctx)}
        ${listedNotes(
          state,
          nameChanges(
            state,
            items.map((item) => item.child.child_id),
            group.name,
          ),
          ctx,
          step,
        )}
        ${windowWait(state, t, step)}
        <div class="window-actions">
          <button class="text-button" type="button" @click=${close}>
            ${closeText(t, [step], deleted.size > 0)}
          </button>
          <button
            class="filled-button danger"
            type="button"
            ?disabled=${held(step) || left.length === 0}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              remove(left);
            })}
          >
            ${step.busy ? t("sending") : t("pickupDelete")}
          </button>
        </div>`,
      close,
    );
  });
}

function pickupRow(
  group: PickupGroup,
  changeable: ReadonlySet<string>,
  ctx: ViewContext,
  state: CardState,
  now: () => readonly ChildPickup[],
): TemplateResult {
  const go = whileOnline(state);
  const { t } = ctx;
  const faces = group.items.map((item) => state.face(item.child));
  const deletable =
    group.relation === null && group.items.some((item) => changeable.has(item.entry.entry_id));
  const key = `pickup|${group.name}`;
  return html`<li class="family-row">
    ${minis(faces, ctx, "family-faces")}
    <span class="family-text">
      <span class="family-title">${group.name}</span>
      <span class="family-sub"
        >${glue(
          [
            group.relation ?? t("planOthers"),
            listOf(
              faces.map((face) => face.name),
              ctx,
            ),
          ].join(" · "),
        )}</span
      >
    </span>
    ${
      deletable
        ? html`<button
            class="icon-button"
            type="button"
            aria-haspopup="dialog"
            aria-label=${`${t("pickupDelete")}: ${group.name}`}
            data-detail=${key}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              openDeletePickup(state, group, changeable, key, now);
            })}
          >
            ${icon("mdi:delete-outline")}
          </button>`
        : nothing
    }
  </li>`;
}

/** The commands that change a name, which the card lists: a plan naming one changes the times. */
const NAME_COMMANDS: ReadonlySet<string> = new Set(["pickup/add", "pickup/delete"]);

/**
 * Renders each change of a name of `every` child Aula Connect lists, in its own words: on its way,
 * found, or not confirmed with its **Check again**, where it stays until it is settled.
 */
function listedNames(every: readonly Child[], ctx: ViewContext, state: CardState): unknown {
  const listed = concerning(state.waiting.list(), {
    commands: ["pickup/add"],
    children: every.map((child) => child.child_id),
  }).filter((change) => NAME_COMMANDS.has(change.command));
  if (listed.length === 0) return nothing;
  return html`<div class="kg-result kg-held pickup-held">
    ${listed.map((change) => listedNote(state, change, ctx))}
  </div>`;
}

/**
 * Renders the Pickup people card: who may collect the children, the parents first, a name the
 * family added with the button that deletes it, each change of a name Aula Connect lists, and the
 * button that adds one, where allowed. `now` reads the children's pickup people as they are now.
 * The changes listed are those of `every` child, a child the children's bar hides as well, so
 * that each stays reachable.
 */
export function renderPickup(
  now: () => readonly ChildPickup[],
  every: readonly Child[],
  errors: readonly unknown[],
  ctx: ViewContext,
  state: CardState,
): TemplateResult {
  const go = whileOnline(state);
  const { t } = ctx;
  const children = now();
  const changing = children.filter(changesPickup);
  const changeable = new Set(changing.map((item) => item.entry.entry_id));
  const groups = pickupGroups(children);
  const parents = groups.filter((group) => group.relation !== null);
  const others = groups.filter((group) => group.relation === null);
  const waiting = children.some((item) => item.data === undefined) && errors.length === 0;
  return html`<section class="family-card" aria-label=${t("pickupTitle")}>
    <h2 class="block-head">${icon("mdi:account-child-outline")}<span>${t("pickupTitle")}</span></h2>
    ${errors.map((error) => apiError(error, t))}
    ${changing.length > 0 ? waitNote(state, t) : nothing}
    ${
      groups.length === 0 && waiting
        ? loading(t)
        : html`${
              parents.length > 0
                ? html`<h3 class="family-head">${t("planParents")}</h3>
                    <ul class="family-rows">
                      ${parents.map((group) => pickupRow(group, changeable, ctx, state, now))}
                    </ul>`
                : nothing
            }
            <h3 class="family-head">${t("planOthers")}</h3>
            ${
              others.length > 0
                ? html`<ul class="family-rows">
                    ${others.map((group) => pickupRow(group, changeable, ctx, state, now))}
                  </ul>`
                : html`<p class="empty-line">
                    ${icon("mdi:account-outline")}<span>${t("pickupNone")}</span>
                  </p>`
            }`
    }
    ${listedNames(every, ctx, state)}
    ${
      changing.length === 0
        ? nothing
        : html`<div class="window-actions">
            <button
              class="filled-button"
              type="button"
              aria-haspopup="dialog"
              data-detail="pickup-add"
              aria-disabled=${go.disabled}
              aria-describedby=${go.describedBy}
              @click=${go.click(() => {
                openAddPickup(state, changing, "pickup-add");
              })}
            >
              ${icon("mdi:plus")}<span>${t("pickupAdd")}</span>
            </button>
          </div>`
    }
  </section>`;
}
