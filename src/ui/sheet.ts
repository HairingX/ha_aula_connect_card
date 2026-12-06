/**
 * The sheet that changes Komme/gå's times of a day, for one child or several at once: whom for,
 * how they go home and when, who collects them, and what more; each child's own value where they
 * differ. Saving sends each child whose plan changes once, one after the other, a new name who
 * collects first; how each went stays with the child's day until it is settled. Nothing is sent
 * without a tap, and nothing again by itself.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import {
  addPickup,
  pickupAddMessage,
  deletePlanRepeat,
  fetchContacts,
  fetchGoHomeWith,
  fetchPlanOverlap,
  refusalText,
  savePlan,
} from "../core/api.ts";
import type { Stacked, ViewContext } from "../core/context.ts";
import { glue } from "../core/text.ts";
import {
  capitalize,
  formatDay,
  formatWeekday,
  formatWeekdayShortDate,
  weekNumber,
} from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import { rememberSender } from "../core/selection.ts";
import { settleFocus } from "./presence-dom.ts";
import {
  checkDelete,
  checkPending,
  checkRecord,
  deletedSeries,
  failedStatus,
  failureOf,
  lockOf,
  notSentText,
  pendingText,
  reasonOf,
  checkAdd,
  nameAddText,
  unsure,
  unsureDelete,
} from "./plan-check.ts";
import {
  addUnsure,
  hasName,
  recordKey,
  type NameAdd,
  type KeptAdd,
  type DeleteRecord,
  type PickupName,
  type PlanRecord,
  type PlanRecords,
  type RecordStatus,
} from "./records.ts";
import { heldCheck, shownName } from "./held.ts";
import {
  Blocked,
  deleteChange,
  deleteTouch,
  nameChange,
  planTouch,
  saveChange,
  sendOnce,
  type Change,
  type DayTouch,
  type Pending,
  type Touch,
  type Unsettled,
} from "./ledger.ts";
import {
  PLAN_REPEATS,
  PLAN_TYPES,
  type Child,
  type Contact,
  type ContactGroup,
  type Day,
  type GoHomeWith,
  type OpeningHours,
  type Plan,
  type PlanDay,
  type PlanLock,
  type PlanOverlap,
  type PlanRepeat,
  type PlansData,
  type PlanType,
} from "../core/types.ts";
import type { FamilyChild } from "../model/family.ts";
import { inSeries, parentValue, PLAN_COMMENT_MAX } from "../model/plans.ts";
import {
  common,
  effective,
  EXIT_LABELS,
  hasField,
  lastPlanDay,
  parseClock,
  parseDay,
  problemsOf,
  requestOf,
  sameRequest,
  seriesCovers,
  valuesOf,
  type PlanScope,
  type PlanValues,
  type Problem,
  type SharedField,
  type TimeField,
  type Touched,
} from "../model/presence.ts";
import { openUndoSick } from "./absence.ts";
import type { CardState, ModalRender } from "./card.ts";
import { comboField, searched, type Combo } from "./combobox.ts";
import type { Load } from "./loads.ts";
import { Loads } from "./loads.ts";
import {
  dayLine,
  dayWord,
  fieldClock,
  hoursLine,
  LOCKS,
  planLine,
  joinSentences,
  possessive,
  seriesText,
  TYPES,
} from "./plan-lines.ts";
import { nestedState } from "./nested.ts";
import { openAddPickup } from "./pickup.ts";
import { faceImage, icon, listOf } from "./primitives.ts";
import { reportable, SickWindow, undoable, type SickTarget } from "./sick.ts";

/** A child of the family as the sheet may offer it. */
export interface SheetChild {
  /** The child, its entries and its day. */
  readonly family: FamilyChild;
  /** The entry its plans are saved through. */
  readonly entry: Child;
  /** Whether the children's bar hides it: it is offered, but not chosen at first. */
  readonly hidden: boolean;
}

/** A child's coming and going of a day, as the store holds it. */
export interface PlanOn {
  /** All the store holds of it for the days around. */
  readonly data: PlansData;
  /** The day. */
  readonly day: PlanDay;
}

/** Where the contact lists come from: the login they are read through, and its groups. */
export interface ContactSource {
  /** The login. */
  readonly entry: Child;
  /** Its groups, as their subscription sends them, followed from the first call. */
  groups(): Load<readonly ContactGroup[]>;
  /** Subscribes to the groups again where Aula Connect refused it. */
  retry(): void;
}

/** What the sheet asks the card it opens on, each time it renders. */
export interface SheetHost {
  /** The card. */
  readonly state: CardState;
  /** Komme/gå's memory of the connection. */
  readonly records: PlanRecords;
  /** Whether the connection to Home Assistant is up. */
  online(): boolean;
  /** The family's children, in the children's bar's order. */
  children(): readonly SheetChild[];
  /** A child's coming and going of a day; undefined until it has come. */
  planOn(child: Child, day: Day): PlanOn | undefined;
  /** A child's institution's hours of the days around a day. */
  hours(child: Child, day: Day): Load<OpeningHours>;
  /** Reads the institutions' hours again. */
  refreshHours(): void;
  /** Where the contact lists come from; undefined where the user may read none. */
  contacts(): ContactSource | undefined;
  /** Who is offered in the sick window, where sickness is reported from the card. */
  sick(): readonly SickTarget[] | undefined;
  /** The guardian a sick report is undone as. */
  readonly sender: string | undefined;
  /** The card's shadow root, where the sheet is rendered, to find its fields in. */
  root(): ShadowRoot;
}

/** A child of the sheet, as it stands at a render. */
interface Kid {
  readonly item: SheetChild;
  readonly child: Child;
  readonly name: string;
  readonly on: PlanOn | undefined;
  readonly record: PlanRecord | undefined;
  /** Why it cannot be chosen; undefined where it can. */
  readonly lock: string | undefined;
  /** The change not settled that locks it, as it touches what its day as saved touches. */
  readonly blocker: Pending | undefined;
  /** The change not settled that what is written for it touches, which holds back Save. */
  readonly held: Pending | undefined;
  readonly chosen: boolean;
  readonly own: PlanValues;
  readonly scope: PlanScope | undefined;
  readonly values: PlanValues;
  readonly changed: boolean;
  readonly hours: { readonly open: string; readonly close: string } | undefined;
}

/**
 * The step that deletes a series, and how its last send failed where Aula surely did not delete
 * it; a delete on its way or not confirmed is kept with the series.
 */
interface Deleting {
  readonly id: number;
  readonly plan: Plan & { readonly id: number };
  status: "ready" | "notSent" | "offline" | "notDone" | "waits" | "notWritten";
}

/** A window open over the sheet. */
interface Inner {
  readonly key: string;
  render: ModalRender;
  readonly closed: (() => void) | undefined;
}

/** A kid that can be saved: chosen, with its plans. */
type Ready = Kid & { readonly on: PlanOn };

const ready = (kid: Kid): kid is Ready => kid.chosen && kid.on !== undefined;

// The key of a child's undo-sick window, which is also its button's, so that closing it focuses it.
const UNDO = "undo|";

/** Opens the sheet of `day` for the children `chosen`; `key` is the opening button's `data-detail`. */
export function openSheet(host: SheetHost, day: Day, chosen: readonly number[], key: string): void {
  const sheet = new Sheet(host, day, chosen);
  host.state.openModal(
    key,
    (ctx, close) => sheet.render(ctx, close),
    undefined,
    undefined,
    () => {
      sheet.closed();
    },
  );
}

/** The sheet's own state, which lives while it is open. */
class Sheet {
  readonly #host: SheetHost;
  readonly #day: Day;
  readonly #chosen: Set<number>;
  #touched: Touched = {};
  readonly #raw = new Map<string, string>();
  readonly #withs = new Map<number, string>();
  readonly #scopes = new Map<number, PlanScope>();
  readonly #scopeOpen = new Set<number>();
  readonly #visited = new Set<string>();
  // Each field's label as the last render showed it, to name a field whose text cannot be read.
  readonly #labels = new Map<string, string>();
  // The fields of a time or a day the render draws, so that the text of one gone goes with it.
  readonly #drawn = new Set<string>();
  readonly #saved = new Set<number>();
  #tried = false;
  #saving = false;
  #open = true;
  #close: (() => void) | undefined;
  /** The ways out of the sheet where it was opened from another window. */
  #stacked: Stacked | undefined;
  /** How the sheet goes once the question whether to discard is answered, where not by `#close`. */
  #leaving: (() => void) | undefined;
  #confirm: { readonly kids: readonly number[]; readonly discard: boolean } | undefined;
  #deleting: Deleting | undefined;
  #last: readonly Kid[] = [];
  #returnTo: HTMLElement | undefined;
  #lastFocus: HTMLElement | undefined;
  #inner: Inner | undefined;
  #sickWindow: SickWindow | undefined;
  #added: { readonly name: string; readonly names: readonly string[] }[] = [];
  readonly #combo: Combo = { query: undefined, active: -1, said: "" };
  readonly #overlaps: Loads<PlanOverlap | null>;
  readonly #goHome: Loads<GoHomeWith[]>;
  readonly #contacts: Loads<Contact[]>;

  constructor(host: SheetHost, day: Day, chosen: readonly number[]) {
    this.#host = host;
    this.#day = day;
    this.#chosen = new Set(chosen);
    const changed = (): void => {
      host.state.requestUpdate();
    };
    this.#overlaps = new Loads(changed);
    this.#goHome = new Loads(changed);
    this.#contacts = new Loads(changed);
  }

  /** Keeps what was written for a child with a record in its record, as the sheet goes. */
  closed(): void {
    this.#keep(this.#last);
    this.#open = false;
    this.#inner?.closed?.();
    this.#inner = undefined;
    this.#host.records.place(undefined);
  }

  #update(): void {
    this.#host.state.requestUpdate();
  }

  // A child's day is read as it stands: what was written for a record, else Aula's plan.
  #kids(ctx: ViewContext): Kid[] {
    const { records } = this.#host;
    return this.#host
      .children()
      .filter(({ entry }) => entry.allowed.includes("presence_plans"))
      .map((item) => {
        const { child } = item.family;
        const on = this.#host.planOn(child, this.#day);
        const record = records.get(child, this.#day);
        const plan = on?.day.plan ?? null;
        const series = inSeries(plan);
        const scope = series
          ? (this.#scopes.get(child.child_id) ?? record?.scope ?? "day")
          : undefined;
        const own = record?.values ?? valuesOf(plan);
        const values = on
          ? effective(own, this.#touched, on.data, this.#withs.get(child.child_id))
          : own;
        const request = on && requestOf(values, on.data, this.#day, scope, plan);
        const change = (touch: Touch): Change => ({
          action: "plan/save",
          entryId: item.entry.entry_id,
          childId: child.child_id,
          touch,
        });
        // A child whose day as saved a change not settled touches is locked meanwhile; one that
        // only what is written touches keeps its form, so that it can be written otherwise.
        const blocker = records.ledger.blocking(change(savedTouch(plan, this.#day)));
        const lock =
          on === undefined
            ? undefined
            : on.day.locked !== null
              ? ctx.t(LOCKS[on.day.locked])
              : !on.data.custody
                ? ctx.t("kgNoCustody")
                : record?.status === "saving"
                  ? ctx.t("kgSavingShort")
                  : blocker
                    ? ctx.t(pendingLock(blocker))
                    : undefined;
        const held =
          lock === undefined && request
            ? records.ledger.blocking(change(planTouch(request, plan)))
            : undefined;
        const chosen = lock === undefined && on !== undefined && this.#chosen.has(child.child_id);
        const changed =
          on !== undefined &&
          !sameRequest(
            requestOf(values, on.data, this.#day, scope, plan),
            requestOf(valuesOf(plan), on.data, this.#day, scope, plan),
          );
        const hours = on && this.#hoursOf(child);
        return {
          item,
          child,
          name: this.#host.state.face(child).name,
          on,
          record,
          lock,
          blocker,
          held,
          chosen,
          own,
          scope,
          values,
          changed,
          hours,
        };
      });
  }

  #hoursOf(child: Child): Kid["hours"] {
    const found = this.#host.hours(child, this.#day).data?.days.find((d) => d.date === this.#day);
    return found && !found.closed && found.open !== null && found.close !== null
      ? { open: found.open, close: found.close }
      : undefined;
  }

  // A name the family writes is added for each child it collects that has it not, once.
  #needsName(kid: Ready): boolean {
    const name = writtenName(kid);
    if (name === "") return false;
    if (kid.on.data.pickup.parents.some((parent) => parentValue(parent) === name)) return false;
    return !hasName(this.#namesOf(kid), name);
  }

  #namesOf(kid: Ready): readonly PickupName[] {
    return this.#host.records.names(kid.item.entry.entry_id, kid.child.child_id);
  }

  #problems(kid: Ready, ctx: ViewContext): Problem[] {
    return problemsOf(kid.values, kid.on.data, {
      name: kid.name,
      id: kid.child.child_id,
      day: this.#day,
      today: ctx.today,
      hours: kid.hours,
      scope: kid.scope,
      newName: this.#needsName(kid),
    });
  }

  // The fields whose text cannot be read as a time or a day are a problem of every child.
  #formats(): Problem[] {
    return [...this.#raw]
      .filter(([field, text]) =>
        field === "repeatTo"
          ? parseDay(text, this.#day) === undefined
          : parseClock(text) === undefined,
      )
      .map(([field]) => ({
        field,
        key: field === "repeatTo" ? ("kgDateFormat" as const) : ("kgTimeFormat" as const),
        values: {},
      }));
  }

  /** Renders the sheet. */
  render(ctx: ViewContext, close: () => void): TemplateResult {
    this.#close = close;
    this.#stacked = ctx.stacked;
    this.#drawn.clear();
    const kids = this.#kids(ctx);
    this.#last = kids;
    const chosen = kids.filter(ready);
    const targets = chosen.filter((kid) => kid.changed);
    const problems = [...this.#formats(), ...targets.flatMap((kid) => this.#problems(kid, ctx))];
    // The step stays with its child while its delete is on its way, which keeps the child.
    const deleting = kids.find(
      (kid): kid is Ready => kid.on !== undefined && kid.child.child_id === this.#deleting?.id,
    );
    const content =
      deleting && this.#deleting
        ? this.#deleteStep(deleting, this.#deleting, ctx)
        : this.#edit(kids, chosen, targets, problems, ctx);
    // A field gone takes what was written in it along, and the sheet is drawn again without it;
    // with no child chosen, every field waits for one.
    const gone = [...this.#raw.keys()].filter((field) => !this.#drawn.has(field));
    if (chosen.length > 0 && gone.length > 0) {
      for (const field of gone) this.#raw.delete(field);
      return this.render(ctx, close);
    }
    return html`<dialog
      class="detail kg-sheet"
      aria-labelledby="kg-title"
      @close=${(event: Event) => {
        if (event.target === event.currentTarget) this.#ask(kids);
      }}
      @click=${(tap: Event) => {
        if (tap.target === tap.currentTarget) this.#ask(kids);
      }}
      @focusin=${(event: FocusEvent) => {
        const { target } = event;
        if (target instanceof HTMLElement && !target.closest(".kg-confirm"))
          this.#lastFocus = target;
      }}
    >
      <div class="detail-body kg-body">${content}</div>
      ${this.#inner ? this.#innerWindow(this.#inner, ctx) : nothing}${this.#confirmWindow(kids, ctx)}
    </dialog>`;
  }

  // A window over the sheet goes back to it, by Tilbage and as it closes by itself; its close
  // button closes the sheet as well, as the sheet's own does.
  #innerWindow(inner: Inner, ctx: ViewContext): unknown {
    const sick = this.#host.sick();
    if (this.#sickWindow && sick) this.#sickWindow.show(sick);
    const back = (): void => {
      if (this.#inner !== inner) return;
      this.#inner = undefined;
      inner.closed?.();
      this.#host.records.leave(this.#host.root());
      this.#update();
      const undo = inner.key.startsWith(UNDO) ? [`[data-undo="${inner.key}"]`] : [];
      this.#focusLater(
        ...undo,
        `.kg-sheet [data-detail="${inner.key}"]`,
        ".kg-sick-button",
        "#kg-title",
      );
    };
    return inner.render(
      {
        ...ctx,
        stacked: {
          back,
          closeAll: () => {
            back();
            this.#ask(this.#last, true);
          },
        },
      },
      back,
    );
  }

  // A window over the sheet opens and closes inside it, leaving the sheet as it is.
  #nested(): CardState {
    return nestedState(this.#host.state, {
      open: (key, render, closed) => {
        this.#host.records.leave(this.#host.root());
        this.#inner = { key, render, closed };
        this.#update();
      },
      renew: (key, render) => {
        if (this.#inner?.key === key) this.#inner.render = render;
      },
    });
  }

  // The first of `selectors` on the page has the focus: a button may be gone, as Fortryd once the
  // report is taken back.
  #focusLater(...selectors: string[]): void {
    setTimeout(() => {
      const root = this.#host.root();
      for (const selector of selectors) {
        const found = root.querySelector<HTMLElement>(selector);
        if (found) {
          found.focus();
          return;
        }
      }
    }, 0);
  }

  // Closing keeps what was written for each child with a record in it; what no save has tried is
  // discarded only once the user says so. With `all`, every window goes with the sheet.
  #ask(kids: readonly Kid[], all = false): void {
    if (this.#inner || this.#confirm) {
      this.#update();
      return;
    }
    this.#leaving = all ? this.#stacked?.closeAll : undefined;
    const untried = this.#saving
      ? []
      : kids.filter((kid) => ready(kid) && kid.changed && !kid.record);
    if (untried.length === 0) {
      this.#keep(kids);
      this.#finish();
      return;
    }
    this.#askConfirm({ kids: untried.map((kid) => kid.child.child_id), discard: false });
  }

  // The question is asked over the sheet; once answered with the sheet left open, the focus goes
  // back where it last was in the sheet, or to the sheet's title where that is gone. Escape closes
  // the dialog before the question is asked, which has moved the focus out of it by then.
  #askConfirm(confirm: { readonly kids: readonly number[]; readonly discard: boolean }): void {
    this.#returnTo = this.#lastFocus;
    this.#confirm = confirm;
    this.#update();
  }

  // The sheet goes as it was asked to: with every window, or back to the one it was opened from.
  #finish(): void {
    const leave = this.#leaving ?? this.#close;
    this.#leaving = undefined;
    leave?.();
  }

  #answered(): void {
    this.#leaving = undefined;
    this.#confirm = undefined;
    this.#update();
    const back = this.#returnTo;
    this.#returnTo = undefined;
    setTimeout(() => {
      if (back?.isConnected) back.focus();
      else this.#host.root().querySelector<HTMLElement>("#kg-title")?.focus();
    }, 0);
  }

  // What is kept is kept for what it would now save: the day, or the series from it.
  #keep(kids: readonly Kid[]): void {
    for (const kid of kids)
      if (ready(kid) && kid.record && kid.record.status !== "saving")
        this.#host.records.update(kid.child, this.#day, {
          values: kid.values,
          scope: kid.scope,
          touch: touchOf(kid, this.#day),
        });
  }

  #confirmWindow(kids: readonly Kid[], ctx: ViewContext): unknown {
    const confirm = this.#confirm;
    if (!confirm) return nothing;
    const { t } = ctx;
    // Only children chosen with their plans are asked about.
    const named = kids.filter(ready).filter((kid) => confirm.kids.includes(kid.child.child_id));
    const names = listOf(
      named.map((kid) => kid.name),
      ctx,
    );
    const day = dayWord(this.#day, ctx);
    const others = kids.filter(
      (kid) => kid.chosen && kid.record !== undefined && !confirm.kids.includes(kid.child.child_id),
    );
    const keep = (): void => {
      this.#answered();
    };
    const title = confirm.discard
      ? t("kgDiscardFor", { names })
      : others.length > 0
        ? t("kgDiscardQuestionFor", { names })
        : t("kgDiscardQuestion");
    const says = confirm.discard
      ? named.map((kid) =>
          t("kgDiscardKeeps", {
            name: possessive(kid.name, ctx),
            day,
            line: dayLine(kid.on.day.plan, kid.on.data, this.#day, ctx),
          }),
        )
      : others.length > 0
        ? [
            t("kgOthersStay", {
              names: listOf(
                others.map((kid) => kid.name),
                ctx,
              ),
            }),
          ]
        : [t("kgNotSaved", { names, day })];
    return html`<dialog
      class="detail kg-confirm"
      role="alertdialog"
      aria-labelledby="kg-confirm-title"
      aria-describedby="kg-confirm-text"
      @close=${keep}
    >
      <div class="detail-body">
        <h2 id="kg-confirm-title" class="detail-title">${title}</h2>
        <p id="kg-confirm-text" class="window-note">${says.join(" ")}</p>
        <div class="window-actions">
          <button class="text-button kg-keep" type="button" @click=${keep}>${t("kgKeep")}</button>
          <button
            class="filled-button kg-discard"
            type="button"
            @click=${() => {
              this.#confirm = undefined;
              if (confirm.discard) {
                for (const kid of named) {
                  this.#host.records.delete(kid.child, this.#day);
                  this.#chosen.delete(kid.child.child_id);
                }
                if (kids.some((kid) => kid.chosen && !confirm.kids.includes(kid.child.child_id)))
                  this.#answered();
                else this.#finish();
                return;
              }
              this.#keep(kids);
              this.#finish();
            }}
          >
            ${t("kgDiscard")}
          </button>
        </div>
      </div>
    </dialog>`;
  }

  #edit(
    kids: readonly Kid[],
    chosen: readonly Ready[],
    targets: readonly Ready[],
    problems: readonly Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const online = this.#host.online();
    const loading = kids.some((kid) => kid.on === undefined);
    const kept = chosen.filter((kid) => kid.record !== undefined && kid.record.status !== "saving");
    const fresh = chosen.filter((kid) => kid.record === undefined);
    return html`${this.#head(kids, ctx)}
    ${online ? nothing : html`<p class="kg-banner">${icon("mdi:lan-disconnect")}<span>${t("kgOfflineSheet")}</span></p>`}
    ${
      kept.length > 0
        ? html`<p class="kg-banner">
            ${icon("mdi:alert-circle-outline")}<span
              >${t("kgReopened", {
                names: listOf(
                  kept.map((kid) => possessive(kid.name, ctx)),
                  ctx,
                ),
                day: dayWord(this.#day, ctx),
                others:
                  fresh.length > 0
                    ? t("kgReopenedOthers", {
                        names: listOf(
                          fresh.map((kid) => possessive(kid.name, ctx)),
                          ctx,
                        ),
                      })
                    : "",
              }).trim()}</span
            >
          </p>`
        : nothing
    }
    ${this.#sickChips(kids, ctx)}
    ${loading ? html`<p class="window-note">${t("kgLoading")}</p>` : nothing}
    ${this.#forChips(kids, ctx, problems)} ${chosen.map((kid) => this.#scopeLine(kid, kids, ctx))}
    ${chosen.length > 0 ? this.#fields(chosen, problems, ctx) : nothing}
    ${this.#foot(kids, chosen, targets, problems, ctx)}`;
  }

  #head(kids: readonly Kid[], ctx: ViewContext): TemplateResult {
    const { t } = ctx;
    const today = this.#day === ctx.today;
    const date = capitalize(formatDay(this.#day, ctx.language), ctx.language);
    const meta = today
      ? t("kgTodayDate", { day: ctx.lang === "da" ? date.toLocaleLowerCase(ctx.language) : date })
      : date;
    const sick = today ? this.#host.sick()?.filter(reportable) : undefined;
    const online = this.#host.online();
    return html`<header class="detail-head kg-head">
        ${
          this.#stacked
            ? html`<button
                class="detail-back text-button"
                type="button"
                @click=${() => {
                  this.#ask(kids);
                }}
              >
                ${icon("mdi:arrow-left")}<span>${t("kgBack")}</span>
              </button>`
            : nothing
        }
        <button
          class="detail-close"
          type="button"
          aria-label=${t("close")}
          @click=${() => {
            this.#ask(kids, true);
          }}
        >
          ${icon("mdi:close")}
        </button>
        <div class="detail-titles">
          <h2 id="kg-title" class="detail-title" tabindex="-1">${t("kgEditTitle")}</h2>
          <p class="detail-meta">${meta}</p>
        </div>
        ${
          sick && sick.length > 0
            ? html`<button
                class="text-button kg-sick-button"
                type="button"
                aria-haspopup="dialog"
                aria-disabled=${online ? "false" : "true"}
                aria-describedby=${online ? nothing : "kg-sick-note"}
                @click=${() => {
                  if (!this.#host.online()) return;
                  this.#sickWindow = new SickWindow(this.#nested());
                  this.#sickWindow.open(sick);
                }}
              >
                ${t("reportSickTitle")}
              </button>`
            : nothing
        }
      </header>
      ${
        sick && sick.length > 0 && !online
          ? html`<p id="kg-sick-note" class="window-note">${t("kgWaitSick")}</p>`
          : nothing
      }`;
  }

  #sickChips(kids: readonly Kid[], ctx: ViewContext): unknown {
    if (this.#day !== ctx.today || this.#host.sick() === undefined) return nothing;
    const sick = kids.filter((kid) => kid.item.family.today?.sick.today === true);
    if (sick.length === 0) return nothing;
    const online = this.#host.online();
    return html`<ul class="kg-sick">
      ${sick.map(
        (kid) =>
          html`<li>
            ${faceImage(this.#host.state.face(kid.child))}<span
              >${kid.name} · ${ctx.t("sickToday")}</span
            >
            ${
              undoable(kid.item.family)
                ? html`<button
                    class="text-button"
                    type="button"
                    data-undo=${`${UNDO}${String(kid.child.child_id)}`}
                    aria-disabled=${online ? "false" : "true"}
                    @click=${() => {
                      if (!this.#host.online()) return;
                      openUndoSick(
                        this.#nested(),
                        kid.item.family,
                        `${UNDO}${String(kid.child.child_id)}`,
                        this.#host.sender,
                      );
                    }}
                  >
                    ${ctx.t("undoShort")}
                  </button>`
                : nothing
            }
          </li>`,
      )}
    </ul>`;
  }

  #forChips(kids: readonly Kid[], ctx: ViewContext, problems: readonly Problem[]): TemplateResult {
    const { t } = ctx;
    const none = kids.every((kid) => !kid.chosen);
    const hidden = kids.filter((kid) => kid.item.hidden && !kid.chosen);
    const error = none && (this.#tried || problems.length > 0) ? t("kgChooseOne") : undefined;
    return html`<fieldset
      class="kg-field kg-for"
      id="kg-for"
      tabindex="-1"
      aria-describedby=${error ? "kg-for-error" : nothing}
    >
      <legend class="field-label">${t("pickupFor")}</legend>
      <div class="choices">
        ${kids.map((kid) => {
          const saved = this.#saved.has(kid.child.child_id) && !kid.chosen;
          const label = kid.lock ? `${kid.name} · ${kid.lock}` : kid.name;
          return html`<button
            class="choice face-choice"
            type="button"
            aria-pressed=${kid.chosen ? "true" : "false"}
            ?disabled=${kid.lock !== undefined || kid.on === undefined || this.#saving}
            @click=${() => {
              const id = kid.child.child_id;
              if (this.#chosen.has(id)) this.#chosen.delete(id);
              else this.#chosen.add(id);
              this.#update();
            }}
          >
            ${faceImage(this.#host.state.face(kid.child))}<span>${label}</span>${
              saved ? html`<span class="kg-mark">${t("kgSavedMark")}</span>` : nothing
            }
          </button>`;
        })}
      </div>
      ${
        hidden.length > 0
          ? html`<p class="field-help">
              ${t("kgHidden", {
                names: listOf(
                  hidden.map((kid) => kid.name),
                  ctx,
                ),
                n: hidden.length,
              })}
            </p>`
          : nothing
      }
      ${error ? html`<p class="kg-error" id="kg-for-error">${icon("mdi:alert-circle")}<span>${error}</span></p>` : nothing}
    </fieldset>`;
  }

  // A day of a series is changed alone unless the user chooses the series from it.
  #scopeLine(kid: Ready, kids: readonly Kid[], ctx: ViewContext): unknown {
    const plan = kid.on.day.plan;
    if (!inSeries(plan)) return nothing;
    const { t } = ctx;
    const id = kid.child.child_id;
    const weekday = formatWeekdayShortDate(this.#day, ctx.language);
    const short = formatWeekday(this.#day, ctx.language);
    const scope = kid.scope === "series" ? "series" : "day";
    const pending = this.#deletePending(kid, plan, ctx, "scope");
    const open = this.#scopeOpen.has(id) || scope === "series" || pending !== undefined;
    const series = seriesText(plan, this.#day, ctx);
    if (!open)
      return html`<p class="kg-scope-line">
        <span
          >${t("kgScopeLine", {
            name: kid.name,
            series,
            day: short,
          })}</span
        >
        <button
          class="text-button kg-scope-open"
          type="button"
          data-scope=${String(id)}
          @click=${() => {
            this.#scopeOpen.add(id);
            this.#update();
            this.#focusLater(`input[name="kg-scope-${String(id)}"]:checked`);
          }}
        >
          ${t("kgChange")}
        </button>
      </p>`;
    // Deleting the series is offered only while nothing is written, so that it takes nothing else.
    const unwritten =
      Object.values(this.#touched).every((value) => value === undefined) &&
      this.#withs.size === 0 &&
      kids.every((each) => !each.record);
    const set = (value: PlanScope): void => {
      this.#scopes.set(id, value);
      this.#update();
    };
    return html`<fieldset class="kg-field kg-scope">
      <legend class="field-label">
        ${t("kgScopeTitle", { name: possessive(kid.name, ctx), day: short })}
      </legend>
      ${
        scope === "day"
          ? html`<button
              class="text-button kg-scope-close"
              type="button"
              @click=${() => {
                this.#scopeOpen.delete(id);
                this.#update();
                this.#focusLater(`.kg-scope-open[data-scope="${String(id)}"]`);
              }}
            >
              ${t("kgHide")}
            </button>`
          : nothing
      }
      <p class="kg-scope-plan">
        ${faceImage(this.#host.state.face(kid.child))}<span
          >${planLine(plan, kid.on.data, this.#day, ctx)}</span
        >
      </p>
      ${(["day", "series"] as const).map(
        (value) =>
          html`<label class="kg-radio">
            <input
              type="radio"
              name=${`kg-scope-${String(id)}`}
              .checked=${scope === value}
              @change=${() => {
                set(value);
              }}
            />
            <span
              >${
                value === "day"
                  ? t("kgOnlyDay", { name: possessive(kid.name, ctx), day: short })
                  : t("kgWholeSeries", { name: possessive(kid.name, ctx), day: weekday })
              }</span
            >
          </label>`,
      )}
      ${
        pending ??
        (unwritten
          ? html`<button
              class="text-button kg-delete-open"
              type="button"
              @click=${() => {
                this.#deleting = { id, plan, status: "ready" };
                this.#update();
                this.#focusLater("#kg-title");
              }}
            >
              ${t("kgDeleteSeries", { name: possessive(kid.name, ctx), day: weekday })}
            </button>`
          : nothing)
      }
    </fieldset>`;
  }

  #fields(
    chosen: readonly Ready[],
    problems: readonly Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const shown = (field: string): Problem[] =>
      problems.filter(
        (problem) =>
          problem.field === field &&
          (this.#tried ||
            this.#visited.has(field) ||
            problem.key === "kgTimeFormat" ||
            problem.key === "kgDateFormat"),
      );
    const types = PLAN_TYPES.filter((type) =>
      chosen.some((kid) => kid.on.data.types.includes(type)),
    );
    const type = common(
      chosen.map((kid) => kid.values.type),
      null,
    );
    const names = listOf(
      chosen.map((kid) => kid.name),
      ctx,
    );
    const several = chosen.length > 1;
    const typeBefore = new Set(chosen.map((kid) => kid.own.type));
    const typeLine =
      typeBefore.size > 1 && this.#touched.type === undefined
        ? t("kgTypeBefore", {
            list: chosen
              .map((kid) => `${kid.name} – ${kid.own.type ? t(TYPES[kid.own.type]) : t("kgNone")}`)
              .join(" · "),
          })
        : undefined;
    const exits = type !== null && type !== "self_decider";
    const open = hoursLine(
      chosen.flatMap((kid) => (kid.hours ? [{ name: kid.name, ...kid.hours }] : [])),
      ctx,
    );
    // A field's help is whole sentences; the hours alone stand as a line of their own elsewhere.
    const hours = open === undefined ? undefined : `${open}.`;
    const typeError = shown("type").length > 0 ? "kg-type-error" : nothing;
    return html`${
      types.length > 0
        ? html`<fieldset
            class="kg-field kg-types"
            id="kg-type"
            tabindex="-1"
            aria-describedby=${typeError}
          >
            <legend class="field-label">
              ${several ? t("kgHowTheyGo") : t("kgHowGoes", { name: names })}
            </legend>
            ${types.map((value) => {
              const lacking = chosen.filter((kid) => !kid.on.data.types.includes(value));
              return html`<label class="kg-radio">
                <input
                  type="radio"
                  name="kg-type"
                  aria-describedby=${typeError}
                  .checked=${type === value}
                  ?disabled=${lacking.length > 0 || this.#saving}
                  @change=${() => {
                    this.#touched = { ...this.#touched, type: value };
                    this.#update();
                  }}
                />
                <span>${t(TYPES[value])}</span>
                ${
                  lacking.length > 0
                    ? html`<span class="kg-tag"
                        >${t("kgNotOffered", {
                          names: listOf(
                            lacking.map((kid) => kid.name),
                            ctx,
                          ),
                        })}</span
                      >`
                    : nothing
                }
              </label>`;
            })}
            ${typeLine ? html`<p class="field-help">${glue(typeLine)}</p>` : nothing}
            ${this.#errors(shown("type"), ctx, "kg-type-error")}
          </fieldset>`
        : nothing
    }
    ${
      exits
        ? this.#time("exit", t(EXIT_LABELS[type]), chosen, shown, ctx, hours)
        : type === "self_decider"
          ? html`${this.#time("selfStart", t("kgFrom"), chosen, shown, ctx)}${this.#time(
                "selfEnd",
                t("kgTo"),
                chosen,
                shown,
                ctx,
                hours,
              )}
              <p class="field-help">${t("kgSelfHelp", { names, n: chosen.length })}</p>`
          : nothing
    }
    ${type === "picked_up_by" ? html`${this.#who(chosen, shown("who"), ctx)}${this.#addName(chosen, ctx)}` : nothing}
    ${type === "go_home_with" ? chosen.map((kid) => this.#with(kid, shown, ctx)) : nothing}
    ${this.#time("entry", t("planEntry"), chosen, shown, ctx, exits || type === "self_decider" ? undefined : hours)}
    ${this.#more(chosen, shown, ctx)}`;
  }

  #errors(found: readonly Problem[], ctx: ViewContext, id: string): unknown {
    const texts = [...new Set(found.map((problem) => problemText(problem, this.#day, ctx)))];
    return texts.length === 0
      ? nothing
      : html`<p class="kg-error" id=${id}>
          ${icon("mdi:alert-circle")}<span>${texts.join(" ")}</span>
        </p>`;
  }

  // A time field holds every child's time where they agree, and is empty where they differ.
  #time(
    field: TimeField,
    label: string,
    chosen: readonly Ready[],
    shown: (field: string) => Problem[],
    ctx: ViewContext,
    hours?: string,
  ): unknown {
    const shared = field as SharedField;
    const having = chosen.filter((kid) => hasField(kid.on.data, shared));
    if (having.length === 0) return nothing;
    const { t } = ctx;
    const lacking = chosen.filter((kid) => !hasField(kid.on.data, shared));
    const value = String(
      common(
        having.map((kid) => kid.values[shared]),
        "",
      ),
    );
    const before = new Set(having.map((kid) => kid.own[shared]));
    const mixed = before.size > 1;
    const touched = this.#touched[shared] !== undefined;
    const raw = this.#raw.get(field);
    const id = `kg-${field}`;
    const errors = shown(field);
    this.#labels.set(field, label);
    this.#drawn.add(field);
    const notes = [
      mixed
        ? t("kgBefore", {
            list: having
              .map(
                (kid) => `${kid.name} – ${fieldClock(String(kid.own[shared]), ctx) || t("kgNone")}`,
              )
              .join(" · "),
          })
        : undefined,
      mixed && !touched ? t("kgEmptyKeeps") : undefined,
      having.length > 1 && (touched || !mixed)
        ? t("kgSameFor", {
            names: listOf(
              having.map((kid) => kid.name),
              ctx,
            ),
          })
        : undefined,
      hours,
      ...lacking.map((kid) =>
        t(field === "entry" ? "kgSetsEntry" : "kgSetsExit", { name: possessive(kid.name, ctx) }),
      ),
    ].filter((note): note is string => note !== undefined);
    return html`<div class="kg-field">
      <label class="field-label" for=${id}
        >${label}${
          lacking.length > 0
            ? html` <span class="kg-tag"
                >${t("kgOnly", {
                  names: listOf(
                    having.map((kid) => kid.name),
                    ctx,
                  ),
                })}</span
              >`
            : nothing
        }</label
      >
      <input
        id=${id}
        class="text-input kg-time"
        inputmode="decimal"
        autocomplete="off"
        placeholder=${mixed && !touched ? t("kgEach") : ""}
        aria-invalid=${errors.length > 0 ? "true" : "false"}
        aria-describedby=${`${id}-notes ${id}-error`}
        .value=${raw ?? fieldClock(value, ctx)}
        ?disabled=${this.#saving}
        @input=${(event: Event) => {
          this.#setTime(field, (event.target as HTMLInputElement).value, mixed);
        }}
        @change=${() => {
          this.#visited.add(field);
          const text = this.#raw.get(field);
          if (text !== undefined && parseClock(text) !== undefined) this.#raw.delete(field);
          this.#update();
        }}
      />
      <p class="field-help" id=${`${id}-notes`}>${glue(joinSentences(notes))}</p>
      ${this.#errors(errors, ctx, `${id}-error`)}
    </div>`;
  }

  #setTime(field: TimeField | "repeatTo", text: string, mixed: boolean): void {
    this.#raw.set(field, text);
    const value = field === "repeatTo" ? parseDay(text, this.#day) : parseClock(text);
    const kept = value === undefined || (value === "" && mixed) ? undefined : value;
    this.#touched = { ...this.#touched, [field]: kept };
    this.#update();
  }

  #who(chosen: readonly Ready[], errors: readonly Problem[], ctx: ViewContext): TemplateResult {
    const value = common(
      chosen.map((kid) => kid.values.who),
      "",
    );
    const source = this.#host.contacts();
    const kids = chosen.map((kid) => ({
      name: kid.name,
      own: kid.own.who,
      data: kid.on.data,
      others: this.#namesOf(kid),
      needs: this.#needsName(kid),
    }));
    // The contact lists are read only once a search is typed, as most choose a name saved.
    const wanted = (searched(this.#combo, kids, value) ?? "").length >= 2;
    const groups = source && wanted ? source.groups() : undefined;
    const contacts = source
      ? (groups?.data ?? []).map((group) =>
          this.#contacts.get(`${source.entry.entry_id}|${String(group.id)}`, "", () =>
            fetchContacts(this.#host.state.callWS, source.entry.entry_id, group.id),
          ),
        )
      : undefined;
    return comboField({
      combo: this.#combo,
      kids,
      value,
      touched: this.#touched.who !== undefined,
      contacts:
        source && contacts
          ? {
              loading:
                groups === undefined || groups.loading || contacts.some((load) => load.loading),
              failed:
                (groups?.data === undefined && groups?.error !== undefined) ||
                contacts.some((load) => load.data === undefined && load.error !== undefined),
              list: contacts.flatMap((load) => load.data ?? []),
            }
          : undefined,
      errors: [...new Set(errors.map((problem) => problemText(problem, this.#day, ctx)))],
      busy: this.#saving,
      choose: (who) => {
        this.#touched = { ...this.#touched, who };
        this.#visited.add("who");
        this.#update();
      },
      retry: () => {
        source?.retry();
        this.#contacts.retryFailed();
      },
      changed: () => {
        this.#update();
      },
      say: (text, delay) => {
        this.#host.records.status(text, delay);
      },
      ctx,
    });
  }

  // A name not yet among those who may collect is added in its own window over the sheet; once
  // added, it is offered among the names, and chosen only by a tap. A child chosen here may be
  // planned for, which is the right to change who collects it too.
  #addName(chosen: readonly Ready[], ctx: ViewContext): unknown {
    const items = chosen.map((kid) => ({
      child: kid.child,
      entry: kid.item.entry,
      data: kid.on.data,
    }));
    // Offline, the sheet's banner says why it waits.
    return html`<button
      class="text-button kg-add-name"
      type="button"
      aria-haspopup="dialog"
      data-detail="kg-pickup"
      aria-disabled=${this.#host.online() ? "false" : "true"}
      @click=${() => {
        if (this.#host.online())
          openAddPickup(this.#nested(), items, "kg-pickup", this.#host.records);
      }}
    >
      ${icon("mdi:plus")}<span>${ctx.t("pickupAdd")}</span>
    </button>`;
  }

  // Whom a child goes home with is chosen of its own list in Aula, one field for each child.
  #with(kid: Ready, shown: (field: string) => Problem[], ctx: ViewContext): TemplateResult {
    const { t } = ctx;
    const id = `with-${String(kid.child.child_id)}`;
    const load = this.#goHome.get(`${kid.child.entry_id}|${String(kid.child.child_id)}`, "", () =>
      fetchGoHomeWith(this.#host.state.callWS, kid.item.entry),
    );
    const list = (load.data ?? []).map((item) =>
      item.group === null ? item.name : `${item.name} (${item.group})`,
    );
    const value = kid.values.with;
    const options = value !== "" && !list.includes(value) ? [value, ...list] : list;
    const errors = shown(id);
    const help = load.loading
      ? t("kgWithLoading", { name: possessive(kid.name, ctx) })
      : load.error !== undefined && load.data === undefined
        ? t("planWithFailed")
        : list.length === 0
          ? t("kgWithNone", { name: kid.name })
          : t("kgWithFrom", { name: possessive(kid.name, ctx) });
    return html`<div class="kg-field">
      <label class="field-label" for=${`kg-${id}`}>${t("kgGoesWith", { name: kid.name })}</label>
      <select
        id=${`kg-${id}`}
        class="text-input"
        aria-invalid=${errors.length > 0 ? "true" : "false"}
        aria-describedby=${`kg-${id}-help kg-${id}-error`}
        ?disabled=${this.#saving || options.length === 0}
        @change=${(event: Event) => {
          this.#withs.set(kid.child.child_id, (event.target as HTMLSelectElement).value);
          this.#visited.add(id);
          this.#update();
        }}
      >
        <option value="" ?selected=${value === ""}>${t("kgChoose")}</option>
        ${options.map((option) => html`<option value=${option} ?selected=${option === value}>${option}</option>`)}
      </select>
      <p class="field-help" id=${`kg-${id}-help`}>${help}</p>
      ${
        load.error !== undefined && load.data === undefined
          ? html`<button
              class="text-button"
              type="button"
              @click=${() => {
                this.#goHome.retryFailed();
              }}
            >
              ${t("planTryAgain")}
            </button>`
          : nothing
      }
      ${this.#errors(errors, ctx, `kg-${id}-error`)}
      ${
        list.length === 0 && !load.loading && load.data !== undefined
          ? html`<p class="field-help">${t("kgWithOther", { name: kid.name })}</p>`
          : nothing
      }
    </div>`;
  }

  #more(
    chosen: readonly Ready[],
    shown: (field: string) => Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const spare = chosen.filter((kid) => kid.on.data.fields.spare_time);
    const repeating = chosen.filter((kid) => kid.scope !== "day");
    const commentSame = new Set(chosen.map((kid) => kid.values.comment)).size === 1;
    const comment = common(
      chosen.map((kid) => kid.values.comment),
      "",
    );
    const summary = [
      commentSame
        ? comment.trim() === ""
          ? t("kgNoComment")
          : t("kgCommentIs", { text: comment.trim() })
        : t("kgComments", {
            list: chosen
              .map(
                (kid) =>
                  `${kid.name} – ${kid.values.comment.trim() ? t("kgQuoted", { text: kid.values.comment.trim() }) : t("kgNone")}`,
              )
              .join(" · "),
          }),
      spare.some((kid) => kid.values.spare)
        ? t("kgSpareIs", {
            list: spare
              .filter((kid) => kid.values.spare)
              .map(
                (kid) =>
                  `${kid.name} ${fieldClock(kid.values.spareStart, ctx)}–${fieldClock(kid.values.spareEnd, ctx)}`,
              )
              .join(" · "),
          })
        : t("kgNoSpare"),
      chosen.every((kid) => kid.scope !== "day" && kid.values.repeat === "never")
        ? t("kgNoRepeat")
        : t("kgRepeats", {
            list: chosen
              .map(
                (kid) =>
                  `${kid.name} ${
                    kid.scope === "day"
                      ? t("kgOnlyOn", { day: formatWeekdayShortDate(this.#day, ctx.language) })
                      : t(REPEAT_WORDS[kid.values.repeat])
                  }`,
              )
              .join(" · "),
          }),
    ].join(" · ");
    const opened =
      this.#host.state.isOpen("kg-more", false) ||
      (this.#tried &&
        ["comment", "spareStart", "spareEnd", "spareComment", "repeatTo"].some(
          (field) => shown(field).length > 0,
        ));
    const repeatValue = common<PlanRepeat | undefined>(
      repeating.map((kid) => kid.values.repeat),
      undefined,
    );
    const alone = chosen.filter((kid) => kid.scope === "day");
    const day = formatWeekdayShortDate(this.#day, ctx.language);
    const withComment = chosen.filter((kid) => kid.own.comment.trim() !== "");
    return html`<details
      class="kg-more"
      .open=${opened}
      @toggle=${this.#host.state.toggled("kg-more", false)}
    >
      <summary>
        <span class="kg-more-text"
          ><span class="kg-more-title">${t("kgMore")}</span
          ><span class="kg-more-sum">${glue(summary)}</span></span
        >${icon("mdi:chevron-down", "chevron")}
      </summary>
      <div class="kg-field">
        <label class="field-label" for="kg-comment">${t("planComment")}</label>
        <textarea
          id="kg-comment"
          class="text-input"
          rows="2"
          aria-describedby="kg-comment-help kg-comment-error"
          aria-invalid=${shown("comment").length > 0 ? "true" : "false"}
          .value=${comment}
          ?disabled=${this.#saving}
          @input=${(event: Event) => {
            this.#touched = {
              ...this.#touched,
              comment: (event.target as HTMLTextAreaElement).value,
            };
            this.#update();
          }}
        ></textarea>
        <p class="field-help" id="kg-comment-help">
          ${
            this.#touched.comment === "" && withComment.length > 0
              ? html`${t("kgRemovedFor", {
                  names: listOf(
                    withComment.map((kid) => kid.name),
                    ctx,
                  ),
                })} `
              : nothing
          }${t("kgCount", { n: comment.length, max: PLAN_COMMENT_MAX })}
        </p>
        ${
          withComment.length > 0 && this.#touched.comment !== ""
            ? html`<button
                class="text-button kg-remove"
                type="button"
                @click=${() => {
                  this.#touched = { ...this.#touched, comment: "" };
                  this.#update();
                }}
              >
                ${t("kgRemoveFor", {
                  names: listOf(
                    chosen.map((kid) => kid.name),
                    ctx,
                  ),
                })}
              </button>`
            : nothing
        }
        ${this.#errors(shown("comment"), ctx, "kg-comment-error")}
      </div>
      ${spare.length > 0 ? this.#spare(chosen, spare, shown, ctx) : nothing}
      <fieldset class="kg-field kg-repeat">
        <legend class="field-label">${t("planRepeat")}</legend>
        ${
          repeating.length === 0
            ? html`<p class="field-help">
                ${t("kgRepeatOff", {
                  names: listOf(
                    alone.map((kid) => possessive(kid.name, ctx)),
                    ctx,
                  ),
                  day: dayWord(this.#day, ctx),
                })}
              </p>`
            : html`<p class="field-help">
                  ${
                    alone.length > 0
                      ? t("kgRepeatOnly", {
                          names: listOf(
                            repeating.map((kid) => kid.name),
                            ctx,
                          ),
                          others: listOf(
                            alone.map((kid) => possessive(kid.name, ctx)),
                            ctx,
                          ),
                          day,
                        })
                      : t("kgRepeatFor", {
                          names: listOf(
                            repeating.map((kid) => kid.name),
                            ctx,
                          ),
                        })
                  }
                </p>
                ${PLAN_REPEATS.map(
                  (value) =>
                    html`<label class="kg-radio">
                      <input
                        type="radio"
                        name="kg-repeat"
                        .checked=${repeatValue === value}
                        ?disabled=${this.#saving}
                        @change=${() => {
                          this.#touched = { ...this.#touched, repeat: value };
                          this.#update();
                        }}
                      />
                      <span>${t(REPEAT_CHOICES[value])}</span>
                    </label>`,
                )}
                ${repeatValue !== undefined && repeatValue !== "never" ? this.#end(repeating, repeatValue, shown, ctx) : nothing}`
        }
      </fieldset>
    </details>`;
  }

  #spare(
    chosen: readonly Ready[],
    spare: readonly Ready[],
    shown: (field: string) => Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const lacking = chosen.filter((kid) => !kid.on.data.fields.spare_time);
    const on = spare.every((kid) => kid.values.spare);
    return html`<div class="kg-field kg-spare">
      <label class="kg-tick">
        <input
          type="checkbox"
          .checked=${on}
          ?disabled=${this.#saving}
          @change=${(event: Event) => {
            this.#touched = { ...this.#touched, spare: (event.target as HTMLInputElement).checked };
            this.#update();
          }}
        />
        <span>${t("planSpare")}</span>
        ${
          lacking.length > 0
            ? html`<span class="kg-tag"
                >${t("kgOnly", {
                  names: listOf(
                    spare.map((kid) => kid.name),
                    ctx,
                  ),
                })}</span
              >`
            : nothing
        }
      </label>
      ${lacking.map((kid) => html`<p class="field-help">${t("kgNoSpareThere", { name: possessive(kid.name, ctx) })}</p>`)}
      ${
        on
          ? html`${this.#time("spareStart", t("planSpareFrom"), spare, shown, ctx)}${this.#time(
                "spareEnd",
                t("planSpareTo"),
                spare,
                shown,
                ctx,
              )}
              <div class="kg-field">
                <label class="field-label" for="kg-spareComment">${t("planSpareComment")}</label>
                <textarea
                  id="kg-spareComment"
                  class="text-input"
                  aria-describedby="kg-spareComment-error"
                  aria-invalid=${shown("spareComment").length > 0 ? "true" : "false"}
                  rows="2"
                  .value=${common(
                    spare.map((kid) => kid.values.spareComment),
                    "",
                  )}
                  ?disabled=${this.#saving}
                  @input=${(event: Event) => {
                    this.#touched = {
                      ...this.#touched,
                      spareComment: (event.target as HTMLTextAreaElement).value,
                    };
                    this.#update();
                  }}
                ></textarea>
                ${this.#errors(shown("spareComment"), ctx, "kg-spareComment-error")}
              </div>`
          : nothing
      }
    </div>`;
  }

  #end(
    repeating: readonly Ready[],
    repeat: PlanRepeat,
    shown: (field: string) => Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const values = new Set(repeating.map((kid) => kid.values.repeatTo));
    const value = common([...values], "");
    const raw = this.#raw.get("repeatTo");
    const week = weekNumber(this.#day);
    const last = lastPlanDay(ctx.today);
    const shownDate = (day: Day): string =>
      new Intl.DateTimeFormat(ctx.language, {
        timeZone: "UTC",
        weekday: "long",
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(`${day}T12:00:00Z`));
    // Browsers draw a date input each their own way, so it is hidden and a button opens its picker;
    // without showPicker() the date is only written.
    const picking = "showPicker" in HTMLInputElement.prototype;
    this.#labels.set("repeatTo", t("planRepeatTo"));
    this.#drawn.add("repeatTo");
    return html`<p class="field-help">
        ${t(repeat === "weekly" ? "planRepeatsWeekly" : week % 2 === 0 ? "planRepeatsEven" : "planRepeatsOdd", { n: week })}
      </p>
      <div class="kg-field">
        <label class="field-label" for="kg-repeatTo">${t("planRepeatTo")}</label>
        <div class="kg-date">
          <input
            id="kg-repeatTo"
            class="text-input"
            autocomplete="off"
            aria-describedby="kg-repeatTo-help kg-repeatTo-error"
            aria-invalid=${shown("repeatTo").length > 0 ? "true" : "false"}
            .value=${raw ?? (value === "" ? "" : `${value.slice(8, 10)}.${value.slice(5, 7)}.${value.slice(0, 4)}`)}
            ?disabled=${this.#saving}
            @input=${(event: Event) => {
              this.#setTime("repeatTo", (event.target as HTMLInputElement).value, values.size > 1);
            }}
            @change=${() => {
              this.#visited.add("repeatTo");
              this.#update();
            }}
          />
          ${
            picking
              ? html`<span class="kg-pick-wrap">
                  <button
                    class="icon-button kg-pick"
                    type="button"
                    aria-label=${t("kgPickDate")}
                    ?disabled=${this.#saving}
                    @click=${() => {
                      this.#host.root().querySelector<HTMLInputElement>(".kg-picker")?.showPicker();
                    }}
                  >
                    ${icon("mdi:calendar")}
                  </button>
                  <input
                    class="kg-picker"
                    type="date"
                    tabindex="-1"
                    aria-hidden="true"
                    min=${this.#day}
                    max=${last}
                    .value=${value}
                    @change=${(event: Event) => {
                      const day = (event.target as HTMLInputElement).value;
                      this.#raw.delete("repeatTo");
                      this.#touched = { ...this.#touched, repeatTo: day };
                      this.#update();
                    }}
                  />
                </span>`
              : nothing
          }
        </div>
        <p class="field-help" id="kg-repeatTo-help">
          ${joinSentences(
            [
              // While its text is not a date, the field says no date the help could repeat.
              raw !== undefined && parseDay(raw, this.#day) === undefined
                ? ""
                : value === ""
                  ? t("planRepeatToHelp")
                  : shownDate(value),
              t(picking ? "kgEndHelp" : "kgEndHelpWrite"),
            ].filter(Boolean),
          )}
        </p>
        ${
          value !== ""
            ? html`<button
                class="text-button"
                type="button"
                @click=${() => {
                  this.#raw.delete("repeatTo");
                  this.#touched = { ...this.#touched, repeatTo: "" };
                  this.#update();
                }}
              >
                ${t("kgNoEnd")}
              </button>`
            : nothing
        }
        ${this.#errors(shown("repeatTo"), ctx, "kg-repeatTo-error")}
      </div>`;
  }

  // The overlap a repeat has with the days saved before is asked for each child whose repeat the
  // sheet changes, and saving waits for it.
  #overlapsOf(targets: readonly Ready[]): { kid: Ready; load: Load<PlanOverlap | null> }[] {
    return targets.flatMap((kid) => {
      const plan = kid.on.day.plan;
      const request = requestOf(kid.values, kid.on.data, this.#day, kid.scope, plan);
      if (request.repeat === "never") return [];
      if (plan !== null && plan.repeat === request.repeat && plan.repeat_to === request.repeat_to)
        return [];
      const key = `${String(kid.child.child_id)}|${request.repeat}|${request.repeat_to ?? ""}`;
      return [
        {
          kid,
          load: this.#overlaps.get(key, "", () =>
            fetchPlanOverlap(
              this.#host.state.callWS,
              kid.item.entry,
              this.#day,
              request.repeat,
              request.repeat_to,
            ),
          ),
        },
      ];
    });
  }

  #foot(
    kids: readonly Kid[],
    chosen: readonly Ready[],
    targets: readonly Ready[],
    problems: readonly Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const online = this.#host.online();
    const day = dayWord(this.#day, ctx);
    const overlaps = this.#overlapsOf(targets);
    const asking = overlaps.filter(({ load }) => load.loading);
    const failed = overlaps.filter(({ load }) => !load.loading && load.error !== undefined);
    const found = overlaps.flatMap(({ kid, load }) =>
      !load.loading && load.data ? [{ kid, overlap: load.data }] : [],
    );
    const held = targets.filter(
      (kid) =>
        (kid.record?.status === "refused" ||
          kid.record?.status === "outside" ||
          kid.record?.status === "locked") &&
        JSON.stringify(kid.values) === JSON.stringify(kid.record.values),
    );
    const heldName = this.#heldName(targets);
    const [heldKid] = targets.flatMap((kid) =>
      kid.held ? [{ name: kid.name, by: kid.held }] : [],
    );
    // A text that cannot be read changes nothing yet, but Save shows where it is.
    const [unreadable] = problems.flatMap((problem) => {
      const label =
        problem.key === "kgTimeFormat" || problem.key === "kgDateFormat"
          ? this.#labels.get(problem.field)
          : undefined;
      return label === undefined ? [] : [{ problem, label }];
    });
    const fixFirst = targets.length === 0 && unreadable !== undefined;
    const unchanged = chosen.filter((kid) => !kid.changed);
    const family = kids.length === 1;
    const names = listOf(
      targets.map((kid) => kid.name),
      ctx,
    );
    const again = targets.length > 0 && targets.every((kid) => kid.record !== undefined);
    const firstOverlap = found[0];
    const label = firstOverlap
      ? t("kgSaveOver", {
          names,
          day: formatWeekdayShortDate(
            firstOverlap.overlap.start > this.#day ? firstOverlap.overlap.start : this.#day,
            ctx.language,
          ),
        })
      : targets.length === 1 && targets[0]?.scope === "series"
        ? t("kgSaveSeries", {
            name: possessive(names, ctx),
            day: formatWeekdayShortDate(this.#day, ctx.language),
          })
        : family || targets.length === 0
          ? t(again ? "kgSaveAgainDay" : "kgSaveDay", { day })
          : targets.length > 2
            ? t("kgSaveMany", { n: targets.length, day })
            : t(again ? "kgSaveAgainFor" : "kgSaveFor", { names, day });
    const reason = !online
      ? t("kgWaitSave")
      : this.#saving
        ? undefined
        : chosen.length === 0
          ? t("kgChooseOne")
          : targets.length === 0
            ? unreadable
              ? `${t("kgCannotRead", { field: t("kgQuoted", { text: unreadable.label }) })} ${problemText(unreadable.problem, this.#day, ctx)}`
              : t("kgNothingChanged")
            : heldName
              ? t(nameHeld(heldName.by), { who: heldName.who })
              : heldKid
                ? t(heldKid.by.status === "sending" ? "kgHeldBusy" : "kgHeldEdit", {
                    name: possessive(heldKid.name, ctx),
                  })
                : held.length > 0
                  ? t("kgFixToSave", {
                      name: possessive(
                        listOf(
                          held.map((kid) => kid.name),
                          ctx,
                        ),
                        ctx,
                      ),
                    })
                  : asking.length > 0
                    ? t("kgOverlapWait")
                    : failed.length > 0
                      ? t("kgOverlapFailedWait")
                      : undefined;
    const first = problems[0];
    const records = kids.flatMap((kid) => (kid.record ? [kid] : []));
    const saving = records.find((kid) => kid.record?.status === "saving");
    // A day not confirmed is read back before anything is done with it.
    const discardable = records.filter(
      (kid) =>
        kid.chosen &&
        kid.record?.status !== "saving" &&
        !(
          kid.record &&
          (unsure(kid.record) || (kid.record.heldBy && addUnsure(kid.record.heldBy)))
        ),
    );
    return html`<div class="kg-foot">
      ${this.#results(kids, ctx)}${this.#heldChecks(kids, targets, heldName?.by, ctx)}
      ${
        unchanged.length > 0 && targets.length > 0
          ? html`<p class="field-help">
              ${t("kgUnchanged", {
                names: listOf(
                  unchanged.map((kid) => possessive(kid.name, ctx)),
                  ctx,
                ),
              })}
            </p>`
          : nothing
      }
      ${
        targets.some((kid) => this.#needsName(kid))
          ? html`<p class="field-help">
              ${t("kgNewName", {
                names: listOf(
                  targets.filter((kid) => this.#needsName(kid)).map((kid) => kid.name),
                  ctx,
                ),
              })}
            </p>`
          : nothing
      }
      ${asking.map(({ kid }) => html`<p class="window-note">${t("kgOverlapAsking", { name: kid.name })}</p>`)}
      ${failed.map(
        ({ kid }) =>
          html`<p class="kg-error">
              ${icon("mdi:alert-circle")}<span>${t("kgOverlapFailed", { name: kid.name })}</span>
            </p>
            <button
              class="text-button"
              type="button"
              aria-disabled=${online ? "false" : "true"}
              @click=${() => {
                if (this.#host.online()) this.#overlaps.retryFailed();
              }}
            >
              ${t("planTryAgain")}
            </button>`,
      )}
      ${found.map(
        ({ kid, overlap }) =>
          html`<p class="kg-warning">
            ${icon("mdi:alert-outline")}<span
              >${t(overlap.end === null ? "kgOverlapOpen" : "kgOverlap", {
                name: kid.name,
                start: formatWeekdayShortDate(
                  overlap.start > this.#day ? overlap.start : this.#day,
                  ctx.language,
                ),
                end: overlap.end === null ? "" : formatWeekdayShortDate(overlap.end, ctx.language),
              })}</span
            >
          </p>`,
      )}
      ${
        first && (this.#tried || this.#visited.has(first.field))
          ? html`<p class="kg-error kg-summary">
              ${icon("mdi:alert-circle")}<span
                >${problemText(first, this.#day, ctx)}${problems.length > 1 ? ` ${t("kgMoreErrors", { n: problems.length - 1 })}` : ""}</span
              >
            </p>`
          : nothing
      }
      ${
        saving?.record?.progress
          ? html`<p class="window-note">
                ${t("kgSavingProgress", { name: saving.name, index: saving.record.progress.index, total: saving.record.progress.total })}
              </p>
              <p class="field-help">${t("kgCloseWhileSaving")}</p>`
          : nothing
      }
      ${reason ? html`<p class="window-note" id="kg-save-note">${reason}</p>` : nothing}
      <div class="window-actions">
        ${
          discardable.length > 0 && !this.#saving
            ? html`<button
                class="text-button kg-discard-open"
                type="button"
                @click=${() => {
                  this.#askConfirm({
                    kids: discardable.map((kid) => kid.child.child_id),
                    discard: true,
                  });
                }}
              >
                ${t("kgDiscardWritten", {
                  names: listOf(
                    discardable.map((kid) => kid.name),
                    ctx,
                  ),
                })}
              </button>`
            : nothing
        }
        <button
          class="filled-button kg-save"
          type="button"
          aria-disabled=${(reason !== undefined && !fixFirst) || this.#saving ? "true" : "false"}
          aria-describedby=${reason ? "kg-save-note" : nothing}
          @click=${() => {
            if ((reason !== undefined && !fixFirst) || this.#saving) return;
            if (first) {
              this.#tried = true;
              this.#update();
              this.#focusLater(focusOf(first.field));
              return;
            }
            void this.#save(targets, ctx);
          }}
        >
          ${label}
        </button>
      </div>
    </div>`;
  }

  // What each child's save came to, as its record holds it, and how it is settled.
  #results(kids: readonly Kid[], ctx: ViewContext): unknown {
    const { t } = ctx;
    const online = this.#host.online();
    const saved = kids.filter((kid) => this.#saved.has(kid.child.child_id) && !kid.record);
    const lines: unknown[] = [];
    if (saved.length > 0 && kids.some((kid) => kid.record))
      lines.push(
        t("kgSavedForShort", {
          names: listOf(
            saved.map((kid) => kid.name),
            ctx,
          ),
        }),
      );
    for (const added of this.#added)
      lines.push(t("kgPickupAdded", { name: added.name, names: listOf(added.names, ctx) }));
    const checks: TemplateResult[] = [];
    const faceName = (child: Child): string => this.#host.state.face(child).name;
    // Tjek igen of a change not confirmed, described by what it reads back, or offline, by why it
    // waits.
    let shown = 0;
    const check = (checking: boolean, read: () => void, help: string): TemplateResult => {
      const id = `kg-check-help-${String((shown += 1))}`;
      return html`<button
          class="text-button kg-check"
          type="button"
          aria-disabled=${online && !checking ? "false" : "true"}
          aria-describedby=${id}
          @click=${() => {
            if (this.#host.online() && !checking) read();
          }}
        >
          ${t("kgCheck")}
        </button>
        <p class="field-help" id=${id}>${online ? help : t("kgWaitCheck")}</p>`;
    };
    const adds = new Set<number>();
    for (const kid of kids) {
      const record = kid.record;
      if (!record || record.status === "saving") continue;
      const name = kid.name;
      const owner = possessive(name, ctx);
      const day = dayWord(this.#day, ctx);
      // Times held back by a name's add say the add, once for every child of it.
      const add = record.heldBy;
      if (add) {
        if (adds.has(add.id)) continue;
        adds.add(add.id);
        lines.push(nameAddText(add, faceName, ctx));
        if (addUnsure(add))
          checks.push(
            check(
              add.status === "checking",
              () => void this.#checkAdd(add, ctx),
              t("kgCheckPickupHelp", {
                name: possessive(listOf(add.children.map(faceName), ctx), ctx),
              }),
            ),
          );
        continue;
      }
      switch (record.status) {
        case "notSent":
          lines.push(notSentText(record, name, ctx));
          break;
        case "locked":
          lines.push(
            record.lock
              ? t(LOCKED_TEXTS[record.lock], {
                  name,
                  owner,
                  day: formatWeekdayShortDate(this.#day, ctx.language),
                })
              : t("kgRefusedFor", { name: owner }),
          );
          break;
        case "outside":
          lines.push(
            kid.hours
              ? t("kgOutsideFor", {
                  name,
                  owner,
                  open: fieldClock(kid.hours.open, ctx),
                  close: fieldClock(kid.hours.close, ctx),
                  day: formatWeekdayShortDate(this.#day, ctx.language),
                })
              : t("kgRefusedFor", { name: owner }),
          );
          break;
        case "refused":
          lines.push(t("kgRefusedFor", { name: owner }));
          break;
        // A child's own times are a change of their own, sent for that child alone.
        default: {
          lines.push(
            record.checked === "unknown"
              ? t("kgStillUnknown", { name: owner })
              : record.reason === "unsettled"
                ? refusalText("unsettled", t)
                : t(record.lost ? "kgLostFor" : "kgUnknownFor", { name, owner, day }),
          );
          checks.push(
            check(
              record.status === "checking",
              () => void this.#check(kid, record, ctx),
              t("kgCheckHelp", { name: owner }),
            ),
          );
        }
      }
    }
    const deletes = kids.flatMap((kid) => {
      const plan = kid.on?.day.plan ?? null;
      const pending = inSeries(plan) ? this.#deletePending(kid, plan, ctx, "results") : undefined;
      return pending === undefined
        ? []
        : [html`<div class="kg-result kg-delete-result">${pending}</div>`];
    });
    // A check is offered only with the line saying why.
    if (lines.length === 0) return deletes;
    return html`<div class="kg-result">
        <p>${lines.join(" ")}</p>
        ${checks}
      </div>
      ${deletes}`;
  }

  async #check(kid: Kid, record: PlanRecord, ctx: ViewContext): Promise<void> {
    const { records } = this.#host;
    const result = await checkRecord(records, record, this.#host.state.callWS, ctx, this.#named());
    if (result === "done") {
      this.#saved.add(kid.child.child_id);
      if (
        this.#open &&
        this.#nothingUntried(ctx) &&
        !records
          .all(ctx.today)
          .some((each) => each.day === this.#day && this.#chosen.has(each.child.child_id))
      ) {
        this.#close?.();
        return;
      }
      this.#update();
    }
    this.#settle();
  }

  async #checkAdd(add: NameAdd, ctx: ViewContext): Promise<void> {
    await checkAdd(this.#host.records, add, this.#host.state.callWS, ctx);
    this.#update();
    this.#settle();
  }

  // A name a change not settled touches waits for it, on its way or read back first, whether the
  // plans list it or not: the change may have added or deleted it meanwhile.
  #heldName(targets: readonly Ready[]): { readonly who: string; readonly by: Pending } | undefined {
    for (const kid of targets) {
      const who = writtenName(kid);
      if (who === "") continue;
      const by = this.#host.records.ledger.blocking(
        nameChange(kid.item.entry.entry_id, kid.child.child_id, who),
      );
      if (by) return { who, by };
    }
    return undefined;
  }

  // The changes not settled that lock a child or hold back Save, each once with its Tjek igen,
  // but for those the sheet says with the day's own record or the series delete.
  #heldChecks(
    kids: readonly Kid[],
    targets: readonly Ready[],
    name: Pending | undefined,
    ctx: ViewContext,
  ): unknown {
    const { records } = this.#host;
    const said = new Set<string>();
    for (const kid of kids) {
      const plan = kid.on?.day.plan ?? null;
      const pending = inSeries(plan) ? records.deleting(kid.child, plan.id) : undefined;
      for (const sent of [kid.record?.sent, kid.record?.heldBy?.sent, pending?.sent])
        said.add(JSON.stringify(sent));
    }
    const found = new Map<string, Unsettled>();
    for (const entry of [
      ...kids.map((kid) => kid.blocker),
      ...targets.map((kid) => kid.held),
      name,
    ]) {
      if (entry === undefined || entry.status === "sending") continue;
      const message = JSON.stringify(entry.sent);
      if (!said.has(message)) found.set(message, entry);
    }
    if (found.size === 0) return nothing;
    const online = this.#host.online();
    return html`<div class="kg-result kg-held">
      ${[...found.values()].map((entry) =>
        heldCheck(entry, pendingText(records, entry, ctx, this.#named()), ctx, online, () => {
          void this.#checkHeld(entry, ctx);
        }),
      )}
    </div>`;
  }

  async #checkHeld(entry: Unsettled, ctx: ViewContext): Promise<void> {
    await checkPending(this.#host.records, entry, this.#host.state.callWS, ctx, this.#named());
    this.#update();
    this.#settle();
  }

  // The button read back with may be gone with what it read back; the focus stays in the sheet.
  #settle(): void {
    if (this.#open)
      settleFocus(this.#host.root(), [
        ".kg-check-delete",
        ".kg-check",
        ".kg-check-held",
        ".kg-save",
        "#kg-title",
      ]);
  }

  // A result that comes while the sheet is open closes it only where that loses nothing written.
  #nothingUntried(ctx: ViewContext): boolean {
    return !this.#kids(ctx).some((kid) => ready(kid) && kid.changed && !kid.record);
  }

  // Each child is sent once, one after the other, a new name who collects first; how each went
  // is kept with its day, whether the sheet stays open or not. Nothing more is sent once the
  // connection is down, as it could not be told whether it went.
  async #save(targets: readonly Ready[], ctx: ViewContext): Promise<void> {
    const { records } = this.#host;
    const { callWS } = this.#host.state;
    const { t } = ctx;
    const day = dayWord(this.#day, ctx);
    const total = targets.length;
    this.#saving = true;
    this.#saved.clear();
    this.#added = [];
    records.say(
      t("kgSavingFor", {
        names: listOf(
          targets.map((kid) => kid.name),
          ctx,
        ),
        day,
      }),
    );
    const recordOf = (
      kid: Ready,
      status: RecordStatus,
      more: Partial<PlanRecord> = {},
    ): PlanRecord => ({
      child: kid.child,
      entry: kid.item.entry,
      day: this.#day,
      values: kid.values,
      scope: kid.scope,
      status,
      sent: undefined,
      progress: undefined,
      hidden: false,
      checked: undefined,
      lost: false,
      lock: undefined,
      touch: touchOf(kid, this.#day),
      ...more,
    });
    const stop = (): void => {
      this.#saving = false;
      this.#update();
    };
    // What a child's day had kept gives way to what is saved now, of the day or of a series.
    for (const kid of targets) {
      if (kid.record) records.forget(kid.record);
      records.set(recordOf(kid, "saving", { progress: { index: 0, total } }));
    }
    const names = new Map<string, { entry: string; name: string; kids: [Ready, ...Ready[]] }>();
    for (const kid of targets.filter((each) => this.#needsName(each))) {
      const name = kid.values.who.trim();
      const entry = kid.item.entry.entry_id;
      const key = `${entry}|${name.toLocaleLowerCase()}`;
      const found = names.get(key);
      if (found) found.kids.push(kid);
      else names.set(key, { entry, name, kids: [kid] });
    }
    for (const { entry, name, kids } of names.values()) {
      const pickupFor = listOf(
        kids.map((kid) => kid.name),
        ctx,
      );
      const [first, ...rest] = kids;
      const childIds = kids.map((kid) => kid.child.child_id);
      // The add is a change of its own, kept before it is sent, so that whatever settles it finds
      // it; the times of the children that needed the name point to it, and the others' times are
      // only not sent, as the save stopped.
      const id = records.newAdd({
        entryId: entry,
        name,
        children: [first.child, ...rest.map((kid) => kid.child)],
        sent: pickupAddMessage(entry, childIds, name),
        outcome: undefined,
        notDone: false,
        lost: false,
        waits: false,
      });
      const hold = (
        settled: Partial<Pick<KeptAdd, "outcome" | "notDone" | "lost" | "waits" | "refusal">>,
        others: Partial<PlanRecord>,
      ): void => {
        const lost = settled.lost === true;
        for (const kid of kids)
          records.set(recordOf(kid, "notSent", { reason: "stopped", add: id, lost }));
        for (const kid of targets)
          if (!kids.includes(kid)) records.set(recordOf(kid, "notSent", others));
        records.settleAdd(id, settled);
      };
      if (!this.#host.online()) {
        hold({ outcome: "notSent", lost: true }, { lost: true });
        records.say(t("kgPickupOffline", { who: name, names: pickupFor }));
        stop();
        return;
      }
      try {
        await sendOnce(
          records.ledger,
          childIds.map((child) => nameChange(entry, child, name)),
          () => addPickup(callWS, entry, childIds, name),
        );
        records.addName(entry, childIds, name);
        records.settleAdd(id, { outcome: "done" });
        this.#added.push({ name, names: kids.map((kid) => kid.name) });
      } catch (error: unknown) {
        if (error instanceof Blocked) {
          hold({ outcome: "notSent", waits: true }, { reason: "stopped" });
          records.say(t("kgPickupWaits", { who: name, names: pickupFor }));
          stop();
          return;
        }
        // The plans may have shown it done as its answer came: then it is done, as if answered so.
        if (records.addStatus(id) === "done") {
          this.#added.push({ name, names: kids.map((kid) => kid.name) });
          continue;
        }
        const failure = failureOf(error);
        const { refusal } = failure;
        const unknown = failure.unsure !== undefined;
        const notDone = failure.code === "not_done";
        hold(
          unknown
            ? { lost: failure.lost, refusal }
            : { outcome: "notSent", lost: failure.lost, notDone, refusal },
          { reason: "stopped" },
        );
        records.say(
          refusal
            ? refusalText(refusal, t)
            : t(
                failure.lost
                  ? unknown
                    ? "kgPickupLost"
                    : "kgPickupOffline"
                  : unknown
                    ? "kgPickupUnknown"
                    : notDone
                      ? "kgPickupNotDone"
                      : "kgPickupNotSent",
                { who: name, names: pickupFor },
              ),
        );
        stop();
        return;
      }
    }
    const saved: Ready[] = [];
    const failed: Ready[] = [];
    let answeredWithError = false;
    for (const [index, kid] of targets.entries()) {
      if (!this.#host.online()) {
        for (const rest of targets.slice(index)) {
          records.set(recordOf(rest, "notSent", { lost: true }));
          failed.push(rest);
        }
        break;
      }
      records.set(recordOf(kid, "saving", { progress: { index: index + 1, total } }));
      this.#update();
      const plan = kid.on.day.plan;
      const request = requestOf(kid.values, kid.on.data, this.#day, kid.scope, plan);
      try {
        const change = saveChange(kid.item.entry.entry_id, kid.child.child_id, request, plan);
        const { afterError } = await sendOnce(records.ledger, [change], () =>
          savePlan(callWS, kid.item.entry, request),
        );
        answeredWithError ||= afterError;
        rememberSender(kid.child.child_id, kid.item.entry.entry_id);
        records.forget(recordOf(kid, "saving"));
        if (request.repeat !== "never")
          records.deleteCovered(kid.child, this.#day, (other) =>
            seriesCovers(request.repeat, request.repeat_to, this.#day, other),
          );
        saved.push(kid);
        this.#saved.add(kid.child.child_id);
      } catch (error: unknown) {
        if (error instanceof Blocked) {
          records.set(recordOf(kid, "notSent", { waits: true }));
          failed.push(kid);
          continue;
        }
        const failure = failureOf(error);
        const status = failedStatus(failure);
        const lock = lockOf(failure);
        if (status === "outside" || lock === "closed") this.#host.refreshHours();
        records.set(
          recordOf(kid, status, {
            sent: failure.unsure,
            lost: failure.lost,
            lock,
            reason: reasonOf(failure),
          }),
        );
        failed.push(kid);
      }
    }
    this.#saving = false;
    this.#tried = false;
    const savedText = [
      t("kgSavedFor", {
        names: listOf(
          saved.map((kid) => kid.name),
          ctx,
        ),
        day,
      }),
      // A change Aula answered with an error is read back by Aula Connect, and said done only so.
      answeredWithError ? t("doneAfterError", { what: t("afterPlanSaved") }) : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (saved.length > 0)
      records.saved(new Set(saved.map((kid) => recordKey(kid.child, this.#day))), savedText);
    // A day that may have been saved is said apart from one surely not saved.
    const open = failed.filter((kid) => {
      const record = records.get(kid.child, this.#day);
      return record !== undefined && unsure(record);
    });
    const notSaved = failed.filter((kid) => !open.includes(kid));
    const said = (key: "kgNotSavedSay" | "kgNotConfirmedSay", kids: readonly Ready[]): string =>
      kids.length === 0
        ? ""
        : t(key, {
            names: listOf(
              kids.map((kid) => kid.name),
              ctx,
            ),
            day,
          });
    records.say(
      [
        saved.length > 0 ? savedText : "",
        said("kgNotSavedSay", notSaved),
        said("kgNotConfirmedSay", open),
      ]
        .filter(Boolean)
        .join(" "),
    );
    if (failed.length === 0 && this.#open) {
      this.#close?.();
      return;
    }
    this.#touched = {};
    this.#raw.clear();
    this.#withs.clear();
    this.#update();
  }

  #named(): (child: Child) => string {
    return shownName(this.#host.state);
  }

  // A series deleted is settled wherever the sheet is; the sheet closes only where that loses
  // nothing written.
  #deleted(
    kid: Kid,
    deleted: Pick<DeleteRecord, "planId" | "plan" | "day">,
    afterError: boolean,
    ctx: ViewContext,
  ): void {
    deletedSeries(
      this.#host.records,
      { ...deleted, child: kid.child },
      afterError,
      ctx,
      this.#named(),
    );
    if (this.#deleting?.id === kid.child.child_id) this.#deleting = undefined;
    if (this.#open && this.#nothingUntried(ctx)) this.#close?.();
    else this.#update();
  }

  // Sends the delete once; how it went is kept with the series, past the step and the sheet.
  async #sendDelete(kid: Ready, deleting: Deleting, ctx: ViewContext): Promise<void> {
    const { records } = this.#host;
    const { plan } = deleting;
    const name = possessive(kid.name, ctx);
    const pending = {
      child: kid.child,
      planId: plan.id,
      plan,
      day: this.#day,
      sent: undefined,
      lost: false,
      checked: false,
      hidden: false,
    };
    const change = deleteChange(kid.item.entry.entry_id, kid.child.child_id, plan, this.#day);
    try {
      const { afterError } = await sendOnce(records.ledger, [change], () => {
        records.setDeleting(kid.child, plan.id, { ...pending, status: "sending" });
        deleting.status = "ready";
        this.#update();
        return deletePlanRepeat(this.#host.state.callWS, kid.item.entry, plan.id, this.#day);
      });
      this.#deleted(kid, pending, afterError, ctx);
    } catch (error: unknown) {
      if (error instanceof Blocked) {
        deleting.status = "waits";
        records.say(ctx.t(DELETE_FAILED.waits, { name }));
        this.#update();
        return;
      }
      const failure = failureOf(error);
      const sent = failure.unsure;
      if (sent) {
        const record = { ...pending, status: "unknown", sent, lost: failure.lost } as const;
        records.setDeleting(kid.child, plan.id, { ...record, refusal: failure.refusal });
        records.say(ctx.t(unsureDelete({ ...record, refusal: failure.refusal }), { name }));
      } else {
        records.setDeleting(kid.child, plan.id, undefined);
        deleting.status =
          failure.refusal === "notWritten"
            ? "notWritten"
            : failure.code === "not_done"
              ? "notDone"
              : failure.lost
                ? "offline"
                : "notSent";
        records.say(ctx.t(DELETE_FAILED[deleting.status], { name }));
      }
      this.#update();
    }
  }

  // Reads back a delete not confirmed, sending nothing; found not done, it may be sent again.
  async #checkDelete(kid: Kid, pending: DeleteRecord, ctx: ViewContext): Promise<void> {
    if (!this.#host.online()) return;
    const result = await checkDelete(
      this.#host.records,
      pending,
      this.#host.state.callWS,
      ctx,
      this.#named(),
    );
    if (result === "done") {
      if (this.#deleting?.id === kid.child.child_id) this.#deleting = undefined;
      if (this.#open && this.#nothingUntried(ctx)) {
        this.#close?.();
        return;
      }
    } else if (result === "not_done") {
      this.#scopeOpen.add(kid.child.child_id);
      if (this.#deleting) this.#deleting.status = "notDone";
    }
    this.#update();
    this.#settle();
  }

  // A delete on its way or not confirmed, in place of the button that sends it. `place` tells
  // apart the places one child's is shown in at once, as it names the note its button is read by.
  #deletePending(
    kid: Kid,
    plan: Plan & { readonly id: number },
    ctx: ViewContext,
    place: string,
  ): unknown {
    const pending = this.#host.records.deleting(kid.child, plan.id);
    if (!pending) return undefined;
    const { t } = ctx;
    const name = possessive(kid.name, ctx);
    if (pending.status === "sending")
      return html`<p class="window-note">${t("kgDeletingNow", { name })}</p>`;
    const online = this.#host.online();
    const ready = online && pending.status === "unknown";
    const help = `kg-check-delete-help-${place}-${String(kid.child.child_id)}`;
    return html`<p class="kg-error">
        ${icon("mdi:alert-circle")}<span>${t(unsureDelete(pending), { name })}</span>
      </p>
      <button
        class="text-button kg-check-delete"
        type="button"
        aria-disabled=${ready ? "false" : "true"}
        aria-describedby=${help}
        @click=${() => {
          void this.#checkDelete(kid, pending, ctx);
        }}
      >
        ${t("kgCheck")}
      </button>
      <p class="field-help" id=${help}>
        ${online ? t("kgCheckDaysHelp", { name }) : t("kgWaitCheck")}
      </p>`;
  }

  // Deleting a series from the day is a step of its own, offered while nothing is written.
  #deleteStep(kid: Ready, deleting: Deleting, ctx: ViewContext): TemplateResult {
    const { t } = ctx;
    const { plan, status } = deleting;
    const name = possessive(kid.name, ctx);
    const day = formatWeekdayShortDate(this.#day, ctx.language);
    const online = this.#host.online();
    const back = (): void => {
      this.#deleting = undefined;
      this.#update();
      this.#focusLater(".kg-delete-open, .kg-check-delete, .kg-scope-open");
    };
    const pending = this.#deletePending(kid, plan, ctx, "step");
    const error = status === "ready" ? undefined : t(DELETE_FAILED[status], { name });
    const { records } = this.#host;
    const blocker = pending
      ? undefined
      : records.ledger.blocking(
          deleteChange(kid.item.entry.entry_id, kid.child.child_id, plan, this.#day),
        );
    const note = !online
      ? t("kgWaitDelete")
      : blocker
        ? t(blocker.status === "sending" ? "kgHeldBusy" : "kgHeldCheck", { name })
        : undefined;
    return html`<header class="detail-head kg-head">
        <button class="detail-close" type="button" aria-label=${t("kgBack")} @click=${back}>
          ${icon("mdi:arrow-left")}
        </button>
        <div class="detail-titles">
          <h2 id="kg-title" class="detail-title" tabindex="-1">${t("kgDeleteTitle")}</h2>
          <p class="detail-meta">${kid.name}, ${formatDay(this.#day, ctx.language)}</p>
        </div>
      </header>
      <p>${t("kgDeleteSays", { name, day, line: planLine(plan, kid.on.data, this.#day, ctx) })}</p>
      <p class="window-note">${t("kgCannotUndo")}</p>
      ${error ? html`<p class="kg-error">${icon("mdi:alert-circle")}<span>${error}</span></p>` : nothing}
      ${
        pending ??
        html`${note ? html`<p class="window-note" id="kg-delete-note">${note}</p>` : nothing}
          ${
            blocker && blocker.status !== "sending"
              ? heldCheck(
                  blocker,
                  pendingText(records, blocker, ctx, this.#named()),
                  ctx,
                  online,
                  () => {
                    void this.#checkHeld(blocker, ctx);
                  },
                )
              : nothing
          }
          <div class="window-actions">
            <button class="text-button" type="button" @click=${back}>${t("cancel")}</button>
            <button
              class="filled-button danger kg-delete"
              type="button"
              aria-disabled=${note ? "true" : "false"}
              aria-describedby=${note ? "kg-delete-note" : nothing}
              @click=${() => {
                if (!note) void this.#sendDelete(kid, deleting, ctx);
              }}
            >
              ${t("kgDeleteFrom", { day })}
            </button>
          </div>`
      }`;
  }
}

// What a save of what is written for a child touches: the day, or the series from it.
function touchOf(kid: Ready, day: Day): DayTouch {
  const plan = kid.on.day.plan;
  return planTouch(requestOf(kid.values, kid.on.data, day, kid.scope, plan), plan);
}

// The name written as the one who collects a child, or "" where none is.
function writtenName(kid: Ready): string {
  return kid.values.type === "picked_up_by" ? kid.values.who.trim() : "";
}

// What a child's day as saved touches: the day, and its series from it where it has one.
function savedTouch(plan: Plan | null, day: Day): Touch {
  return inSeries(plan) ? deleteTouch(plan, day) : { kind: "day", day, planId: plan?.id ?? null };
}

// What a day says while a change that touches it is not settled.
function pendingLock(blocker: Pending): TextKey {
  if (blocker.status !== "sending") return "kgCheckFirst";
  return blocker.action === "plan/delete_repeat" ? "kgDeletingShort" : "kgSavingShort";
}

// Why Save waits for a change of the name written: on its way, read back now, or not confirmed,
// by what it does.
function nameHeld(by: Pending): TextKey {
  if (by.status === "sending") return "kgNameBusy";
  if (by.status === "checking") return "kgNameChecking";
  return by.action === "pickup/delete" ? "kgNameDeleteCheckFirst" : "kgNameCheckFirst";
}

const DELETE_FAILED: Readonly<Record<Exclude<Deleting["status"], "ready">, TextKey>> = {
  notSent: "kgDeleteNotSent",
  offline: "kgDeleteOffline",
  notDone: "kgDeleteNotDone",
  waits: "kgDeleteWaits",
  notWritten: "changeNotWritten",
};

const LOCKED_TEXTS: Readonly<Record<PlanLock, TextKey>> = {
  past: "kgLockedPast",
  weekend: "kgLockedWeekend",
  vacation: "kgLockedVacation",
  closed: "kgLockedClosed",
  too_far: "kgLockedTooFar",
};

const REPEAT_CHOICES: Readonly<Record<PlanRepeat, TextKey>> = {
  never: "planRepeatNever",
  weekly: "planRepeatWeekly",
  every_2_weeks: "planRepeatEvery2Weeks",
};

const REPEAT_WORDS: Readonly<Record<PlanRepeat, TextKey>> = {
  never: "kgRepeatsNot",
  weekly: "planEveryWeek",
  every_2_weeks: "kgEveryOtherWeek",
};

// A field's own control has the focus where it is a problem; the first way home a child has for its type.
function focusOf(field: string): string {
  if (field === "type") return 'input[name="kg-type"]:not(:disabled)';
  return `#kg-${field}`;
}

/** Returns the text of a problem of the sheet, its times and days as the user reads them. */
export function problemText(problem: Problem, day: Day, ctx: ViewContext): string {
  const { values } = problem;
  const text: Record<string, string | number> = { ...values };
  if (typeof values.open === "string" && typeof values.close === "string") {
    text.open = fieldClock(values.open, ctx);
    text.close = fieldClock(values.close, ctx);
    text.day = formatWeekdayShortDate(day, ctx.language);
  }
  if (typeof values.name === "string") text.owner = possessive(values.name, ctx);
  if (typeof values.exit === "string") text.exit = ctx.t(EXIT_LABELS[values.exit as PlanType]);
  if (problem.key === "kgEndBefore" || problem.key === "kgEndFar")
    text.day = formatWeekdayShortDate(String(values.day), ctx.language);
  return ctx.t(problem.key, text);
}
