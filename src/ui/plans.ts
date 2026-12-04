/**
 * Komme/gå's times: a child's week, one line a day, the window that plans a day or a series from
 * it, the one that deletes a series from a day, and the overview's line of the day that matters.
 * Nothing is sent without a tap, and no dialog asks again.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import {
  actionErrorText,
  addPickup,
  deletePlanRepeat,
  errorText,
  fetchGoHomeWith,
  fetchPlanOverlap,
  savePlan,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import {
  addDays,
  capitalize,
  formatDayRange,
  formatShortDate,
  formatWeekdayShortDate,
  weekNumber,
} from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import { glue } from "../core/text.ts";
import { rememberSender } from "../core/selection.ts";
import type {
  Child,
  Day,
  GoHomeWith,
  Plan,
  PlanDay,
  PlanLock,
  PlanOverlap,
  PlanRepeat,
  PlansData,
  PlanType,
} from "../core/types.ts";
import {
  canPlan,
  draftRepeat,
  draftRepeatTo,
  inSeries,
  overlapKey,
  overwritesFrom,
  parentValue,
  PICKUP_NAME_MAX,
  PLAN_AHEAD_WEEKS,
  PLAN_COMMENT_MAX,
  planDraft,
  planProblem,
  planRequest,
  weekDays,
  type PlanDraft,
  type PlanProblem,
  type PlansView,
} from "../model/plans.ts";
import type { CardState } from "./card.ts";
import { Loads } from "./loads.ts";
import { choice, field } from "./pack.ts";
import { apiError, clockText, faceImage, icon, label, loading, minis } from "./primitives.ts";
import { held, run, runEach, stepAfterError, stepFailure, type Step } from "./outcome.ts";
import { head, modal } from "./window.ts";

const LOCKS: Readonly<Record<PlanLock, TextKey>> = {
  past: "planLockPast",
  weekend: "planLockWeekend",
  vacation: "planLockVacation",
  closed: "planLockClosed",
  too_far: "planLockTooFar",
};

const TYPES: Readonly<Record<PlanType, TextKey>> = {
  picked_up_by: "planTypePickedUpBy",
  self_decider: "planTypeSelfDecider",
  send_home: "planTypeSendHome",
  go_home_with: "planTypeGoHomeWith",
};

const REPEATS: readonly (readonly [PlanRepeat, TextKey])[] = [
  ["never", "planRepeatNever"],
  ["weekly", "planRepeatWeekly"],
  ["every_2_weeks", "planRepeatEvery2Weeks"],
];

const PROBLEMS: Readonly<Record<PlanProblem, TextKey>> = {
  scope: "planProblemScope",
  type: "planProblemType",
  entry: "planProblemEntry",
  exit: "planProblemExit",
  order: "planProblemOrder",
  who: "planProblemWho",
  name: "planProblemName",
  with: "planProblemWith",
  interval: "planProblemInterval",
  intervalEntry: "planProblemIntervalEntry",
  spare: "planProblemSpare",
  end: "planProblemEnd",
};

/** A day to plan, and whom for: the child as shown, and the entry the change is made through. */
export interface PlanTarget {
  /** The child, as it is shown. */
  readonly child: Child;
  /** The entry the plan is saved through. */
  readonly entry: Child;
  /** The child's coming and going, as it was when the window opened. */
  readonly data: PlansData;
  /** The day. */
  readonly day: PlanDay;
}

/** Tells whether a day may be planned through `entry`: it allows it, and Aula does too. */
export function plannable(entry: Child, data: PlansData, day: PlanDay): boolean {
  return entry.allowed.includes("presence_plans") && canPlan(data, day);
}

// A parent is named by what they are to the child, as the family says it: "Mor".
function whoText(exitWith: string, data: PlansData): string {
  const parent = data.pickup.parents.find((found) => parentValue(found) === exitWith);
  return parent ? parent.relation || parent.name : exitWith;
}

function span(from: string, to: string, ctx: ViewContext): { from: string; to: string } {
  return { from: clockText(from, ctx), to: clockText(to, ctx) };
}

/** Returns how the child goes home by a plan, as "Hentes 15:30 af Mor"; undefined for nothing told. */
export function leaveText(plan: Plan, data: PlansData, ctx: ViewContext): string | undefined {
  const { t } = ctx;
  const at = plan.exit === null ? "" : clockText(plan.exit, ctx);
  const name = plan.exit_with === null ? "" : whoText(plan.exit_with, data);
  switch (plan.type) {
    case "picked_up_by":
      if (name === "") return at === "" ? t("planTypePickedUpBy") : t("planLeaves", { time: at });
      return at === "" ? t("planPickedUp", { name }) : t("planPickedUpAt", { time: at, name });
    case "self_decider":
      return plan.self_decider_start === null || plan.self_decider_end === null
        ? t("planTypeSelfDecider")
        : t("planSelfLine", span(plan.self_decider_start, plan.self_decider_end, ctx));
    case "send_home":
      return at === "" ? t("planTypeSendHome") : t("planSentHome", { time: at });
    case "go_home_with":
      return name === "" ? t("planTypeGoHomeWith") : t("planGoesWith", { name, time: at }).trim();
    default:
      return at === "" ? undefined : t("planLeaves", { time: at });
  }
}

/** Returns how a plan repeats, as "hver uge til 18. dec."; undefined for one day alone. */
export function repeatText(plan: Plan, day: Day, ctx: ViewContext): string | undefined {
  const { t } = ctx;
  if (plan.repeat === "never") return undefined;
  const how =
    plan.repeat === "weekly"
      ? t("planEveryWeek")
      : weekNumber(day) % 2 === 0
        ? t("planEvenWeeks")
        : t("planOddWeeks");
  return plan.repeat_to === null
    ? how
    : `${how} ${t("planRepeatUntil", { day: formatShortDate(plan.repeat_to, ctx.language) })}`;
}

/** Returns a day's plan in a line, as "Kommer 8:00 · Hentes 15:30 af Mor · hver uge". */
export function planLine(plan: Plan, data: PlansData, day: Day, ctx: ViewContext): string {
  const { t } = ctx;
  return [
    plan.entry === null ? undefined : t("planComes", { time: clockText(plan.entry, ctx) }),
    leaveText(plan, data, ctx),
    plan.spare_time && t("planSpareLine", span(plan.spare_time.start, plan.spare_time.end, ctx)),
    repeatText(plan, day, ctx),
    plan.outside_opening_hours ? t("planOutside") : undefined,
  ]
    .filter((part): part is string => part !== undefined && part !== null)
    .join(" · ");
}

/** What the window that plans a day holds. */
interface Draft extends PlanDraft, Step {
  /** What of it is saved already: `name`, the name typed as one who may collect the child, and `plan`. */
  readonly sent: Set<string>;
}

function dayTitle(day: Day, ctx: ViewContext): string {
  return capitalize(formatWeekdayShortDate(day, ctx.language), ctx.language);
}

// The repeat a series already has is not asked of again: only one the window changes.
function ownRepeat(plan: Plan | null): string | undefined {
  return plan === null || plan.repeat === "never"
    ? undefined
    : `${plan.repeat}|${plan.repeat_to ?? ""}`;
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
      <button class="filled-button" type="button" @click=${close}>${ctx.t("close2")}</button>
    </div>`;
}

/**
 * Opens the window that plans a child's day, or a series from it; `key` is the opening button's
 * `data-detail`. A name typed for who collects the child is saved as one who may first.
 */
export function openPlan(state: CardState, target: PlanTarget, key: string): void {
  const draft: Draft = {
    ...planDraft(target.day),
    sent: new Set(),
    busy: false,
    error: undefined,
    done: false,
  };
  const overlaps = new Loads<PlanOverlap | null>(() => {
    state.requestUpdate();
  });
  const goHome = new Loads<GoHomeWith[]>(() => {
    state.requestUpdate();
  });
  state.openModal(key, (ctx, close) =>
    modal(planWindow(state, target, draft, { overlaps, goHome }, key, ctx, close), close),
  );
}

interface Asks {
  readonly overlaps: Loads<PlanOverlap | null>;
  readonly goHome: Loads<GoHomeWith[]>;
}

function timeField(
  name: string,
  value: string,
  busy: boolean,
  set: (value: string) => void,
): TemplateResult {
  return html`<label class="date-field"
    ><span class="field-label">${name}</span
    ><input
      class="text-input"
      type="time"
      .value=${value}
      ?disabled=${busy}
      @input=${(event: Event) => {
        set((event.target as HTMLInputElement).value);
      }}
  /></label>`;
}

function comment(
  id: string,
  title: string,
  value: string,
  busy: boolean,
  set: (value: string) => void,
  ctx: ViewContext,
): TemplateResult {
  return html`<div class="field">
    <label class="field-label" for=${id}>${title}</label>
    <textarea
      id=${id}
      class="text-input"
      rows="2"
      maxlength=${PLAN_COMMENT_MAX}
      .value=${value}
      ?disabled=${busy}
      @input=${(event: Event) => {
        set((event.target as HTMLTextAreaElement).value);
      }}
    ></textarea>
    <span class="field-count" aria-live="polite"
      >${ctx.t("commentCount", { n: value.length })}</span
    >
  </div>`;
}

// Who collects the child: a parent, a name added before, or a name typed.
function whoField(
  draft: Draft,
  data: PlansData,
  ctx: ViewContext,
  update: () => void,
): TemplateResult {
  const { t } = ctx;
  const typed = draft.typed.trim() !== "";
  const pick = (value: string, text: string): TemplateResult =>
    choice(!typed && draft.who === value, draft.busy, text, () => {
      draft.who = value;
      draft.typed = "";
      update();
    });
  const { parents, others } = data.pickup;
  // A name the plan has that is no longer listed is offered still, as it is chosen.
  const listed = [...parents.map(parentValue), ...others.map((other) => other.name)];
  const kept = draft.who !== "" && !listed.includes(draft.who) ? [draft.who] : [];
  return html`${
      parents.length > 0
        ? field(
            "plan-parents",
            t("planParents"),
            parents.map((parent) =>
              pick(
                parentValue(parent),
                parent.relation ? `${parent.name} (${parent.relation})` : parent.name,
              ),
            ),
          )
        : nothing
    }
    ${
      others.length + kept.length > 0
        ? field("plan-others", t("planOthers"), [
            ...others.map((other) => pick(other.name, other.name)),
            ...kept.map((name) => pick(name, name)),
          ])
        : nothing
    }
    <label class="field"
      ><span class="field-label">${t("planTypeName")}</span
      ><input
        class="text-input plan-name"
        type="text"
        maxlength=${PICKUP_NAME_MAX}
        .value=${draft.typed}
        ?disabled=${draft.busy || draft.sent.has("name")}
        @input=${(event: Event) => {
          draft.typed = (event.target as HTMLInputElement).value;
          update();
        }}
    /></label>`;
}

// Whom the child goes home with: Aula's list, asked only once it is chosen.
function withField(
  target: PlanTarget,
  draft: Draft,
  asks: Asks,
  ctx: ViewContext,
  state: CardState,
): TemplateResult {
  const { t } = ctx;
  const { entry } = target;
  const load = asks.goHome.get(`${entry.entry_id}|${String(entry.child_id)}`, "", () =>
    fetchGoHomeWith(state.callWS, entry),
  );
  const values = (load.data ?? []).map((item) =>
    item.group === null ? item.name : `${item.name} (${item.group})`,
  );
  const kept = draft.withChild !== "" && !values.includes(draft.withChild) ? [draft.withChild] : [];
  const shown = [...kept, ...values];
  const list =
    load.data === undefined && load.error === undefined
      ? html`<p class="window-note" role="status">${t("planWithLoading")}</p>`
      : load.data === undefined
        ? html`<p class="window-note" role="alert">
              ${icon("mdi:alert-circle-outline")}<span
                >${t("planWithFailed")} ${errorText(load.error, t)}</span
              >
            </p>
            <button
              class="text-button"
              type="button"
              @click=${() => {
                asks.goHome.refresh();
              }}
            >
              ${t("planTryAgain")}
            </button>`
        : nothing;
  return html`${
    shown.length > 0
      ? field(
          "plan-with",
          t("planTypeGoHomeWith"),
          shown.map((value) =>
            choice(draft.withChild === value, draft.busy, value, () => {
              draft.withChild = value;
              state.requestUpdate();
            }),
          ),
        )
      : load.data === undefined
        ? nothing
        : html`<p class="window-note">${t("planWithNone")}</p>`
  }
  ${list}`;
}

// How a repeat runs, from the day's week: every week, or every other in its even or odd weeks.
function repeatsLine(repeat: PlanRepeat, day: Day, ctx: ViewContext): unknown {
  if (repeat === "never") return nothing;
  const n = weekNumber(day);
  const key: TextKey =
    repeat === "weekly" ? "planRepeatsWeekly" : n % 2 === 0 ? "planRepeatsEven" : "planRepeatsOdd";
  return html`<p class="info-line">${icon("mdi:repeat")}<span>${ctx.t(key, { n })}</span></p>`;
}

function repeatFields(
  draft: Draft,
  target: PlanTarget,
  ctx: ViewContext,
  update: () => void,
): TemplateResult {
  const { t } = ctx;
  const { date } = target.day;
  return html`${field(
    "plan-repeat",
    t("planRepeat"),
    REPEATS.map(([repeat, text]) =>
      choice(draft.repeat === repeat, draft.busy, t(text), () => {
        draft.repeat = repeat;
        update();
      }),
    ),
  )}
  ${repeatsLine(draft.repeat, date, ctx)}
  ${
    draft.repeat === "never"
      ? nothing
      : html`<label class="field date-field"
          ><span class="field-label">${t("planRepeatTo")}</span
          ><input
            class="text-input"
            type="date"
            min=${date}
            max=${addDays(date, 7 * PLAN_AHEAD_WEEKS)}
            .value=${draft.repeatTo}
            ?disabled=${draft.busy}
            @input=${(event: Event) => {
              draft.repeatTo = (event.target as HTMLInputElement).value;
              update();
            }}
          /><span class="field-count">${t("planRepeatToHelp")}</span></label
        >`
  }`;
}

// Where a repeat overwrites plans saved before, it is said before the tap.
function overlapLine(
  overlap: PlanOverlap | null | undefined,
  asking: boolean,
  failed: unknown,
  ctx: ViewContext,
  retry: () => void,
): unknown {
  const { t } = ctx;
  if (asking)
    return html`<p class="window-note" role="status">
      ${icon("mdi:timer-sand")}<span>${t("planOverlapAsking")}</span>
    </p>`;
  if (failed !== undefined)
    return html`<p class="window-note" role="alert">
        ${icon("mdi:alert-circle-outline")}<span>${t("planOverlapFailed")}</span>
      </p>
      <button class="text-button" type="button" @click=${retry}>${t("planTryAgain")}</button>`;
  if (!overlap) return nothing;
  const start = formatShortDate(overlap.start, ctx.language);
  const text =
    overlap.end === null
      ? t("planOverlapOpen", { start })
      : t("planOverlap", { start, end: formatShortDate(overlap.end, ctx.language) });
  return html`<p class="window-note overlap" role="alert">
    ${icon("mdi:alert-outline")}<span>${text}</span>
  </p>`;
}

function save(state: CardState, target: PlanTarget, draft: Draft): void {
  const { entry, data, day } = target;
  const request = planRequest(draft, data, day);
  const name = draft.typed.trim();
  const listed = data.pickup.others.some(
    (other) => other.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
  );
  // The name is saved first, as the plan names it; Aula's error is said only of the plan.
  const parts: readonly ("name" | "plan")[] =
    draft.type === "picked_up_by" && name !== "" && !listed ? ["name", "plan"] : ["plan"];
  runEach(
    state,
    draft,
    parts,
    {
      key: (part) => part,
      send: (part) =>
        part === "name"
          ? addPickup(state.callWS, entry.entry_id, [entry.child_id], name)
          : savePlan(state.callWS, entry, request),
      sent: draft.sent,
      says: (part) => part === "plan",
    },
    () => {
      rememberSender(entry.child_id, entry.entry_id);
    },
  );
}

function planWindow(
  state: CardState,
  target: PlanTarget,
  draft: Draft,
  asks: Asks,
  key: string,
  ctx: ViewContext,
  close: () => void,
): TemplateResult {
  const { t } = ctx;
  const { child, entry, data, day } = target;
  const face = state.face(child);
  const top = head(
    t("planWindowTitle", { name: face.name }),
    [dayTitle(day.date, ctx)],
    [],
    ctx,
    close,
    minis([face], ctx, "window-faces"),
  );
  if (draft.done)
    return finished(top, t("planSaved"), close, ctx, stepAfterError(draft, t("afterPlanSaved"), t));
  const update = (): void => {
    state.requestUpdate();
  };
  const { busy } = draft;
  const { fields } = data;
  const { plan } = day;
  const series = inSeries(plan);
  const choosing = draft.scope === null;
  const asked = overlapKey(draft, day);
  const overlap =
    asked === undefined || asked === ownRepeat(plan)
      ? undefined
      : asks.overlaps.get(`${entry.entry_id}|${String(entry.child_id)}|${day.date}`, asked, () =>
          fetchPlanOverlap(
            state.callWS,
            entry,
            day.date,
            draftRepeat(draft),
            draftRepeatTo(draft, day),
          ),
        );
  const asking = overlap?.loading === true;
  const failed = overlap?.data === undefined ? overlap?.error : undefined;
  const overwrites = overlap?.data && !asking ? overwritesFrom(overlap.data, day.date) : undefined;
  const problem = planProblem(draft, data, day);
  const ready = problem === undefined && !held(draft) && !asking && failed === undefined;
  const type = draft.type;
  const leaves = type !== "self_decider";
  return html`${top}
    ${
      series
        ? html`${field("plan-scope", t("planScope", { day: dayTitle(day.date, ctx) }), [
              choice(draft.scope === "day", busy, t("planScopeDay"), () => {
                draft.scope = "day";
                update();
              }),
              choice(draft.scope === "series", busy, t("planScopeSeries"), () => {
                draft.scope = "series";
                update();
              }),
            ])}
            <button
              class="text-button danger"
              type="button"
              ?disabled=${busy}
              @click=${() => {
                openDeleteRepeat(state, target, plan, key);
              }}
            >
              ${icon("mdi:delete-outline")}<span
                >${t("planDeleteRepeat", {
                  day: formatShortDate(day.date, ctx.language),
                })}</span
              >
            </button>`
        : nothing
    }
    ${
      choosing
        ? nothing
        : html`${
            data.types.length > 0
              ? field(
                  "plan-type",
                  t("planType"),
                  data.types.map((item) =>
                    choice(type === item, busy, t(TYPES[item]), () => {
                      draft.type = item;
                      update();
                    }),
                  ),
                )
              : nothing
          }
          ${
            fields.entry || (fields.exit && leaves)
              ? html`<div class="field date-fields">
                  ${
                    fields.entry
                      ? timeField(t("planEntry"), draft.entry, busy, (value) => {
                          draft.entry = value;
                          update();
                        })
                      : nothing
                  }
                  ${
                    fields.exit && leaves
                      ? timeField(t("planExit"), draft.exit, busy, (value) => {
                          draft.exit = value;
                          update();
                        })
                      : nothing
                  }
                </div>`
              : nothing
          }
          ${type === "picked_up_by" ? whoField(draft, data, ctx, update) : nothing}
          ${type === "go_home_with" ? withField(target, draft, asks, ctx, state) : nothing}
          ${
            type === "self_decider"
              ? html`<div class="field date-fields">
                  ${timeField(t("planSelfFrom"), draft.selfStart, busy, (value) => {
                    draft.selfStart = value;
                    update();
                  })}
                  ${timeField(t("planSelfTo"), draft.selfEnd, busy, (value) => {
                    draft.selfEnd = value;
                    update();
                  })}
                </div>`
              : nothing
          }
          ${comment(
            "plan-comment",
            t("planComment"),
            draft.comment,
            busy,
            (value) => {
              draft.comment = value;
              update();
            },
            ctx,
          )}
          ${
            fields.spare_time
              ? html`<div class="field">
                    ${choice(
                      draft.spare,
                      busy,
                      html`${icon("mdi:soccer")}<span>${t("planSpare")}</span>`,
                      () => {
                        draft.spare = !draft.spare;
                        update();
                      },
                    )}
                  </div>
                  ${
                    draft.spare
                      ? html`<div class="field date-fields">
                            ${timeField(t("planSpareFrom"), draft.spareStart, busy, (value) => {
                              draft.spareStart = value;
                              update();
                            })}
                            ${timeField(t("planSpareTo"), draft.spareEnd, busy, (value) => {
                              draft.spareEnd = value;
                              update();
                            })}
                          </div>
                          ${comment(
                            "plan-spare-comment",
                            t("planSpareComment"),
                            draft.spareComment,
                            busy,
                            (value) => {
                              draft.spareComment = value;
                              update();
                            },
                            ctx,
                          )}`
                      : nothing
                  }`
              : nothing
          }
          ${draft.scope === "day" ? nothing : repeatFields(draft, target, ctx, update)}
          ${overlapLine(overlap?.data, asking, failed, ctx, () => {
            asks.overlaps.refresh();
          })}
          ${
            problem === undefined || problem === "scope"
              ? nothing
              : html`<p class="window-note" role="alert">
                  ${icon("mdi:information-outline")}<span
                    >${t(PROBLEMS[problem], { name: face.name })}</span
                  >
                </p>`
          }`
    }
    ${
      draft.sent.has("name")
        ? html`<p class="info-line">
            ${icon("mdi:check")}<span>${t("planNameSaved", { name: draft.typed.trim() })}</span>
          </p>`
        : nothing
    }
    ${stepFailure(state, draft, t, actionErrorText(draft.error, t, "planFailed"))}
    <div class="window-actions">
      <button class="text-button" type="button" @click=${close}>${t("cancel")}</button>
      <button
        class="filled-button"
        type="button"
        ?disabled=${!ready}
        @click=${() => {
          save(state, target, draft);
        }}
      >
        ${
          busy
            ? t("planSaving")
            : overwrites
              ? t("planSaveOver", { day: formatShortDate(overwrites, ctx.language) })
              : t("planSave", { name: face.name })
        }
      </button>
    </div>`;
}

/**
 * Opens the window that deletes a series of plans from a day on, in place of the one it is opened
 * from; `key` is the button that opened that one.
 */
export function openDeleteRepeat(
  state: CardState,
  target: PlanTarget,
  plan: Plan & { readonly id: number },
  key: string,
): void {
  const step: Step = { busy: false, error: undefined, done: false };
  const { child, entry, day } = target;
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const face = state.face(child);
    const from = formatShortDate(day.date, ctx.language);
    const top = head(
      t("planDeleteRepeat", { day: from }),
      [face.name],
      [],
      ctx,
      close,
      minis([face], ctx, "window-faces"),
    );
    if (step.done)
      return modal(
        finished(
          top,
          t("planDeleted"),
          close,
          ctx,
          stepAfterError(step, t("afterRepeatDeleted"), t),
        ),
        close,
      );
    const says =
      plan.repeat_to === null
        ? t("planDeleteFrom", { name: face.name, day: from })
        : t("planDeleteFromTo", {
            name: face.name,
            day: from,
            to: formatShortDate(plan.repeat_to, ctx.language),
          });
    return modal(
      html`${top}
        <p class="info-line">${icon("mdi:repeat-off")}<span>${says}</span></p>
        ${stepFailure(state, step, t, actionErrorText(step.error, t, "planFailed"))}
        <div class="window-actions">
          <button class="text-button" type="button" @click=${close}>${t("cancel")}</button>
          <button
            class="filled-button danger"
            type="button"
            ?disabled=${held(step)}
            @click=${() => {
              run(
                state,
                step,
                () => deletePlanRepeat(state.callWS, entry, plan.id, day.date),
                () => {
                  rememberSender(entry.child_id, entry.entry_id);
                },
              );
            }}
          >
            ${step.busy ? t("sending") : t("planDeleteRepeat", { day: from })}
          </button>
        </div>`,
      close,
    );
  });
}

/** What the Tider card asks the element besides what is open: the week shown. */
export interface PlanBrowser extends CardState {
  /** Shows the week before (-1) or after (1), or with 0 this week. */
  browse(step: -1 | 0 | 1): void;
}

function nav(view: PlansView, ctx: ViewContext, browser: PlanBrowser): TemplateResult {
  const { t } = ctx;
  const { monday, offset } = view;
  const days = formatDayRange(monday, addDays(monday, 4), ctx.language, "short");
  return html`<nav class="week-nav plan-nav" aria-label=${t("weekNav")}>
    <span class="plan-week" aria-live="polite"
      >${t("planWeek", { n: weekNumber(monday), days })}</span
    >
    ${
      offset === 0
        ? nothing
        : html`<button
            class="nav-today"
            type="button"
            @click=${() => {
              browser.browse(0);
            }}
          >
            <span>${t("today")}</span>
          </button>`
    }
    <button
      class="nav-step"
      type="button"
      data-step="-1"
      aria-label=${t("previousWeek")}
      ?disabled=${offset === 0}
      @click=${() => {
        browser.browse(-1);
      }}
    >
      ${icon("mdi:chevron-left")}
    </button>
    <button
      class="nav-step"
      type="button"
      data-step="1"
      aria-label=${t("nextWeek")}
      ?disabled=${offset >= PLAN_AHEAD_WEEKS}
      @click=${() => {
        browser.browse(1);
      }}
    >
      ${icon("mdi:chevron-right")}
    </button>
  </nav>`;
}

function dayRow(
  target: PlanTarget,
  ctx: ViewContext,
  state: CardState,
  open: boolean,
): TemplateResult {
  const { t } = ctx;
  const { child, data, day } = target;
  const title = dayTitle(day.date, ctx);
  const line = day.plan ? glue(planLine(day.plan, data, day.date, ctx)) : t("planNone");
  const text = html`<span class="family-text">
    <span class="family-title">${title}</span>
    <span class="family-sub">${line}</span>
  </span>`;
  if (!open)
    return html`<li class="family-row plan-day">
      ${text}${day.locked === null ? nothing : label(t(LOCKS[day.locked]))}
    </li>`;
  const key = `plan|${String(child.child_id)}|${day.date}`;
  return html`<li>
    <button
      class="family-row plan-day"
      type="button"
      aria-haspopup="dialog"
      data-detail=${key}
      @click=${() => {
        openPlan(state, target, key);
      }}
    >
      ${text}${icon("mdi:pencil-outline", "plan-edit")}
    </button>
  </li>`;
}

/**
 * Renders the Tider card: the week browsed to, and each child's days in it, a day that may be
 * planned opening the window that plans it, one that may not saying why.
 */
export function renderPlans(
  view: PlansView,
  ctx: ViewContext,
  browser: PlanBrowser,
): TemplateResult {
  const { t } = ctx;
  return html`<section class="family-card" aria-label=${t("planTimes")}>
    <h2 class="block-head">${icon("mdi:clock-outline")}<span>${t("planTimes")}</span></h2>
    ${nav(view, ctx, browser)}
    ${view.children.map((item) => {
      const face = browser.face(item.child);
      // A plan is changed through the entry it is read through, whose ids and custody it has.
      const entry = item.child;
      const { plans } = item;
      const data = plans?.data;
      const allowed = entry.allowed.includes("presence_plans");
      const body =
        data === undefined
          ? plans?.error === undefined
            ? loading(t)
            : apiError(plans.error, t)
          : html`${plans?.error === undefined ? nothing : apiError(plans.error, t)}
              ${
                allowed && !data.custody
                  ? html`<p class="window-note">
                      ${icon("mdi:information-outline")}<span>${t("planNoCustody")}</span>
                    </p>`
                  : nothing
              }
              <ul class="family-rows">
                ${weekDays(data, view.monday).map((day) =>
                  dayRow(
                    { child: item.child, entry, data, day },
                    ctx,
                    browser,
                    plannable(entry, data, day),
                  ),
                )}
              </ul>`;
      return html`<h3 class="family-head plan-child">
          ${faceImage(face, "mini")}<span>${face.name}</span>
        </h3>
        ${body}`;
    })}
  </section>`;
}

/**
 * Shows the overview's line of the coming and going of the day that matters, as "Hentes 15:30 af
 * Mor", with the button that plans it where that is allowed; nothing for a day with no plan.
 */
export function overviewPlan(
  target: PlanTarget | undefined,
  ctx: ViewContext,
  state: CardState,
): unknown {
  const plan = target?.day.plan;
  if (!target || !plan) return nothing;
  const text =
    leaveText(plan, target.data, ctx) ??
    (plan.entry === null ? undefined : ctx.t("planComes", { time: clockText(plan.entry, ctx) }));
  if (text === undefined) return nothing;
  const key = `plan|${String(target.child.child_id)}|${target.day.date}`;
  return html`<p class="ov-plan">
    ${icon("mdi:human-male-child")}<span>${text}</span>
    ${
      plannable(target.entry, target.data, target.day)
        ? html`<button
            class="pack-edit"
            type="button"
            aria-haspopup="dialog"
            aria-label=${ctx.t("planWindowTitle", { name: state.face(target.child).name })}
            data-detail=${key}
            @click=${() => {
              openPlan(state, target, key);
            }}
          >
            ${icon("mdi:pencil-outline")}<span>${ctx.t("packEdit")}</span>
          </button>`
        : nothing
    }
  </p>`;
}
