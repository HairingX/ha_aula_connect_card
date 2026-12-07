/**
 * Komme/gå's pickup people: those who may collect each child, the parents first, the window that
 * adds a name for the children chosen, and the one that deletes one. Nothing is sent without a
 * tap.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";
import { ref } from "lit/directives/ref.js";

import { addPickup, ChangeFailed, deletePickup, type ChangeMessage } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { rememberSender } from "../core/selection.ts";
import { glue } from "../core/text.ts";
import type { Child } from "../core/types.ts";
import {
  PICKUP_NAME_MAX,
  PICKUP_NAME_MIN,
  pickupGroups,
  type ChildPickup,
  type PickupGroup,
} from "../model/plans.ts";
import type { CardState } from "./card.ts";
import { choice, field } from "./pack.ts";
import {
  alert,
  apiError,
  doneSoFar,
  faceImage,
  icon,
  listOf,
  loading,
  minis,
} from "./primitives.ts";
import {
  held,
  runEach,
  answeredWithError,
  changeFailure,
  forgetUnsent,
  stepAfterError,
  unsure,
  whileOnline,
  waitNote,
  WINDOW_WAIT,
  type Step,
} from "./outcome.ts";
import { heldButton, heldCheck, settleWindow, shownName } from "./held.ts";
import {
  Blocked,
  nameChange,
  nameDeleteChange,
  sendOnce,
  type Change,
  type Unsettled,
} from "./ledger.ts";
import { checkItem, checkPending, foundText, itemText, pendingText } from "./plan-check.ts";
import { settleFocus } from "./presence-dom.ts";
import { changeKey, hasName, nameIds, type PlanRecords } from "./records.ts";
import { focusDone, head, modal } from "./window.ts";

/** Tells whether a child's pickup people may be changed: its entry allows it, and Aula does too. */
export function changesPickup(item: ChildPickup): boolean {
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
  /** Whether reading back found that the name was not added. */
  notAdded: boolean;
  /** What reading back another change of the name found, in its own words. */
  heard: string | undefined;
}

// A window's change not confirmed stands only while the ledger holds it: settled elsewhere, by the
// plans or a read-back, it is done where `done` finds it so, and else not done.
function followLedger(
  step: Step,
  records: PlanRecords,
  done: (sent: ChangeMessage) => boolean,
): void {
  const { error } = step;
  if (
    !(error instanceof ChangeFailed) ||
    !unsure(error) ||
    records.ledger.of(error.sent).length > 0
  )
    return;
  step.error = undefined;
  if (done(error.sent)) step.found?.();
  else step.error = error.withCode("not_done");
}

// Whether `entry` is the change a window's step sent and failed with.
function ownChange(error: unknown, entry: Unsettled): error is ChangeFailed {
  return error instanceof ChangeFailed && JSON.stringify(error.sent) === JSON.stringify(entry.sent);
}

/**
 * Opens the window that adds a name who may collect the children chosen, all of them at first;
 * `key` is the opening button's `data-detail`. The add is entered in `records`' ledger, and is not
 * offered while a change of the same name for a child chosen is not settled.
 */
export function openAddPickup(
  state: CardState,
  children: readonly ChildPickup[],
  key: string,
  records: PlanRecords,
): void {
  const draft: Draft = {
    name: "",
    chosen: new Set(children.map((item) => item.child.child_id)),
    saved: new Set(),
    notAdded: false,
    heard: undefined,
    busy: false,
    error: undefined,
    done: false,
  };
  const chosenOf = (): ChildPickup[] =>
    children.filter((item) => draft.chosen.has(item.child.child_id));
  // A child the name is known to be added for is not sent it again.
  const waiting = (name: string): ChildPickup[] =>
    chosenOf().filter(
      ({ entry }) =>
        !draft.saved.has(entry.entry_id) &&
        !hasName(records.names(entry.entry_id, entry.child_id), name),
    );
  const finish = (): void => {
    for (const { entry } of chosenOf()) rememberSender(entry.child_id, entry.entry_id);
  };
  const add = (): void => {
    // A name is saved through one entry for the children in it: one request per guardian.
    const byEntry = new Map<string, number[]>();
    const name = draft.name.trim();
    for (const { entry } of waiting(name))
      byEntry.set(entry.entry_id, [...(byEntry.get(entry.entry_id) ?? []), entry.child_id]);
    draft.notAdded = false;
    runEach(
      state,
      draft,
      [...byEntry],
      {
        key: ([entryId]) => entryId,
        send: async ([entryId, ids]) => {
          const answer = await sendOnce(
            records.ledger,
            ids.map((id) => nameChange(entryId, id, name)),
            () => addPickup(state.callWS, entryId, ids, name),
          );
          records.addName(entryId, ids, name);
          return answer;
        },
        sent: draft.saved,
      },
      finish,
    );
  };
  // The window's own add found done is its own done; another change of the name read back is
  // said in its own words, and offers the add again.
  const read = async (ctx: ViewContext, entry: Unsettled, root: ShadowRoot): Promise<void> => {
    const name = draft.name.trim();
    const { error } = draft;
    const own = ownChange(error, entry);
    const result = await checkPending(records, entry, state.callWS, ctx, shownName(state));
    settleWindow(root);
    if (!own) {
      if (result) draft.heard = foundText(entry, result, ctx);
      state.requestUpdate();
      return;
    }
    // Read back, a change whose answer was lost is one that cannot be seen, however it failed.
    draft.error = result === "unknown" ? error.withCode("unknown") : undefined;
    draft.notAdded = result === "not_done";
    if (result === "done") {
      // Aula answered the add with an error, though it was done; one lost had no answer.
      draft.afterError = answeredWithError(error);
      const rest = waiting(name);
      for (const { entry } of chosenOf())
        if (!rest.some((item) => item.entry.entry_id === entry.entry_id))
          draft.saved.add(entry.entry_id);
      if (rest.length === 0) {
        draft.done = true;
        finish();
      }
    }
    state.requestUpdate();
  };
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const go = whileOnline(state, WINDOW_WAIT);
    forgetUnsent(state, draft);
    followLedger(draft, records, (sent) =>
      chosenOf()
        .filter(({ entry }) => entry.entry_id === sent.entry_id)
        .every(({ entry }) =>
          hasName(records.names(entry.entry_id, entry.child_id), draft.name.trim()),
        ),
    );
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
    const blocker =
      name === ""
        ? undefined
        : chosen
            .map(({ entry }) =>
              records.ledger.blocking(nameChange(entry.entry_id, entry.child_id, name)),
            )
            .find((found) => found !== undefined);
    // What was sent is read back as it was sent: the name and the children wait for it.
    const locked = draft.busy || draft.saved.size > 0 || unsure(draft.error);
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
              else {
                draft.name = input.value;
                draft.heard = undefined;
              }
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
        ${
          draft.heard
            ? html`<p class="info-line">
                ${icon("mdi:information-outline")}<span>${draft.heard}</span>
              </p>`
            : nothing
        }
        ${
          blocker && blocker.status !== "sending"
            ? draft.error instanceof ChangeFailed && ownChange(draft.error, blocker)
              ? html`${changeFailure(draft.error, t)}
                  <div class="window-actions check-again">
                    ${heldButton(blocker, ctx, state.online(), (root) => void read(ctx, blocker, root), WINDOW_WAIT)}
                  </div>`
              : heldCheck(
                  blocker,
                  pendingText(records, blocker, ctx, shownName(state)),
                  ctx,
                  state.online(),
                  (root) => void read(ctx, blocker, root),
                  WINDOW_WAIT,
                )
            : blocker && !draft.busy
              ? html`<p class="window-note">
                  ${icon("mdi:information-outline")}<span>${t("kgNameBusy", { who: name })}</span>
                </p>`
              : html`${
                  draft.notAdded
                    ? html`<p class="info-line">
                        ${icon("mdi:information-outline")}<span
                          >${t("kgNameNotAdded", { who: name })}</span
                        >
                      </p>`
                    : nothing
                }${
                  draft.error instanceof Blocked
                    ? alert("error", t("kgPickupWaits", { who: name, names: names(() => true) }))
                    : changeFailure(draft.error, t)
                }`
        }
        ${waitNote(
          state,
          t,
          WINDOW_WAIT,
          blocker && blocker.status !== "sending" ? t("kgWaitCheck") : undefined,
        )}
        <div class="window-actions">
          <button class="text-button" type="button" @click=${close}>${t("cancel")}</button>
          <button
            class="filled-button"
            type="button"
            ?disabled=${!valid || chosen.length === 0 || held(draft) || blocker !== undefined}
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

/**
 * Opens the window that deletes a name for the children chosen of those it may collect, all of them
 * at first; `key` is the opening button's `data-detail`.
 */
export function openDeletePickup(
  state: CardState,
  group: PickupGroup,
  changeable: ReadonlySet<string>,
  key: string,
  records: PlanRecords,
): void {
  const items = group.items.filter((item) => changeable.has(item.entry.entry_id));
  const chosen = new Set(items.map((item) => item.child.child_id));
  const step: Step = { busy: false, error: undefined, done: false };
  const deleted = new Set<string>();
  // What reading back another change of the name found, in its own words.
  let found: string | undefined;
  const read = async (ctx: ViewContext, entry: Unsettled, root: ShadowRoot): Promise<void> => {
    const { error } = step;
    const own = ownChange(error, entry);
    const result = await checkPending(records, entry, state.callWS, ctx, shownName(state));
    // The window's own delete is said by its step, as the ledger settles it.
    if (result && !own) found = foundText(entry, result, ctx);
    // Read back, a delete whose answer was lost is one that cannot be seen, however it failed.
    if (own && result === "unknown" && step.error === error) step.error = error.withCode("unknown");
    settleWindow(root);
    state.requestUpdate();
  };
  // Aula's ids of the name for a child, as the card knows them now: Aula may have given it others
  // since the window opened, or none yet to a name added again. A child without the name is
  // deleted for, and not offered it again.
  const idsOf = (item: (typeof items)[number]): (number | null)[] =>
    nameIds(records.names(item.entry.entry_id, item.entry.child_id), group.name);
  const gone = (item: (typeof items)[number]): boolean => idsOf(item).length === 0;
  const listing = (item: (typeof items)[number]): boolean => idsOf(item).includes(null);
  const changeOf = (entryId: string, childId: number): Change =>
    nameDeleteChange(entryId, childId, group.name);
  // Each child's name has an id of its own: each is deleted once, and every one of them is.
  const namesOf = (
    left: readonly (typeof items)[number][],
  ): { readonly entryId: string; readonly childId: number; readonly id: number }[] =>
    left.flatMap((item) =>
      idsOf(item)
        .filter((id): id is number => id !== null)
        .map((id) => ({ entryId: item.entry.entry_id, childId: item.entry.child_id, id })),
    );
  const remove = (names: ReturnType<typeof namesOf>): void => {
    runEach(
      state,
      step,
      names,
      {
        key: (name) => `${name.entryId}|${String(name.id)}`,
        send: async (name) => {
          const answer = await sendOnce(
            records.ledger,
            [changeOf(name.entryId, name.childId)],
            () => deletePickup(state.callWS, name.entryId, name.id),
          );
          records.nameDeleted(name.entryId, name.childId, name.id, group.name);
          return answer;
        },
        sent: deleted,
      },
      () => undefined,
    );
  };
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const go = whileOnline(state, WINDOW_WAIT);
    forgetUnsent(state, step);
    followLedger(
      step,
      records,
      (sent) =>
        !items.some(
          (item) =>
            item.entry.entry_id === sent.entry_id &&
            records
              .names(item.entry.entry_id, item.entry.child_id)
              .some((name) => name.id === sent.pickup_id),
        ),
    );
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
    // Done is what the names say, not the step: the name may be listed again, under another id.
    // The name is deleted only where no child has it, whichever were chosen.
    if (shown.length > 0 && left.length === 0)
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
    const [mine] =
      step.error instanceof ChangeFailed ? records.ledger.of(step.error.sent) : [undefined];
    // Once a delete went, or may have, the children it is for stay chosen: unticking one left
    // would make the window say it finished what it did not.
    const locked = held(step) || deleted.size > 0 || mine !== undefined;
    const listed = !left.some(listing);
    const names = namesOf(left);
    const blocker = held(step)
      ? undefined
      : left
          .map(({ entry }) => records.ledger.blocking(changeOf(entry.entry_id, entry.child_id)))
          .find((found) => found !== undefined);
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
        ${
          listed
            ? nothing
            : html`<p class="window-note">${t("pickupDeleteListing", { name: group.name })}</p>`
        }
        ${
          found
            ? html`<p class="info-line">${icon("mdi:information-outline")}<span>${found}</span></p>`
            : nothing
        }
        ${
          blocker?.status === "sending"
            ? alert("error", t("kgNameBusy", { who: group.name }))
            : blocker
              ? heldCheck(
                  blocker,
                  pendingText(records, blocker, ctx, shownName(state)),
                  ctx,
                  state.online(),
                  (root) => void read(ctx, blocker, root),
                  WINDOW_WAIT,
                )
              : mine
                ? html`${changeFailure(step.error, t)}
                    <div class="window-actions check-again">
                      ${heldButton(mine, ctx, state.online(), (root) => void read(ctx, mine, root), WINDOW_WAIT)}
                    </div>`
                : step.error instanceof Blocked
                  ? alert("error", t("kgPickupDeleteWaits", { who: group.name }))
                  : changeFailure(step.error, t)
        }
        ${waitNote(
          state,
          t,
          WINDOW_WAIT,
          mine || (blocker && blocker.status !== "sending") ? t("kgWaitCheck") : undefined,
        )}
        <div class="window-actions">
          <button class="text-button" type="button" @click=${close}>${t("cancel")}</button>
          <button
            class="filled-button danger"
            type="button"
            ?disabled=${held(step) || names.length === 0 || !listed || blocker !== undefined}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              remove(names);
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
  records: PlanRecords,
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
              openDeletePickup(state, group, changeable, key, records);
            })}
          >
            ${icon("mdi:delete-outline")}
          </button>`
        : nothing
    }
  </li>`;
}

/**
 * Renders a line for each change of a name of `every` child not settled, each once, however it
 * was sent: from here, or as the add a day's times wait for. One not confirmed has its **Tjek
 * igen**, where it stays until it is settled; an add not done stays while times wait for it.
 */
function heldNames(
  every: readonly Child[],
  ctx: ViewContext,
  state: CardState,
  records: PlanRecords,
): unknown {
  const entries = new Set(every.map((child) => child.entry_id));
  const seen = new Set<string>();
  const held = records.pending(ctx.today).filter((item) => {
    const { holder } = item;
    const entry =
      holder.kind === "add"
        ? holder.add.entryId
        : holder.kind === "entry" && item.touch.kind === "name"
          ? holder.entry.entryId
          : undefined;
    const key = changeKey(item);
    if (entry === undefined || !entries.has(entry) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (held.length === 0) return nothing;
  const name = shownName(state);
  return html`<div class="kg-result kg-held pickup-held">
    ${held.map((item) => {
      const text = itemText(item, ctx, name);
      if (item.found === "done") return html`<p class="kg-found">${text}</p>`;
      return item.status === "failed"
        ? html`<p class="kg-error">${icon("mdi:alert-circle")}<span>${text}</span></p>`
        : heldCheck(item, text, ctx, state.online(), (root) => {
            void checkItem(records, item, state.callWS, ctx, name).then(() => {
              settleFocus(root, [
                ".pickup-held .kg-check-held",
                '[data-detail="pickup-add"]',
                ".family-card .block-head",
              ]);
            });
          });
    })}
  </div>`;
}

/**
 * Renders the Henteansvarlige card: who may collect the children, the parents first, a name the
 * family added with the button that deletes it, each change of a name not confirmed with its
 * **Tjek igen**, and the button that adds one, where allowed. The changes not confirmed are those
 * of `every` child, a child the children's bar hides as well, so that each stays reachable.
 */
export function renderPickup(
  children: readonly ChildPickup[],
  every: readonly Child[],
  errors: readonly unknown[],
  ctx: ViewContext,
  state: CardState,
  records: PlanRecords,
): TemplateResult {
  const go = whileOnline(state);
  const { t } = ctx;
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
                      ${parents.map((group) => pickupRow(group, changeable, ctx, state, records))}
                    </ul>`
                : nothing
            }
            <h3 class="family-head">${t("planOthers")}</h3>
            ${
              others.length > 0
                ? html`<ul class="family-rows">
                    ${others.map((group) => pickupRow(group, changeable, ctx, state, records))}
                  </ul>`
                : html`<p class="empty-line">
                    ${icon("mdi:account-outline")}<span>${t("pickupNone")}</span>
                  </p>`
            }`
    }
    ${heldNames(every, ctx, state, records)}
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
                openAddPickup(state, changing, "pickup-add", records);
              })}
            >
              ${icon("mdi:plus")}<span>${t("pickupAdd")}</span>
            </button>
          </div>`
    }
  </section>`;
}
