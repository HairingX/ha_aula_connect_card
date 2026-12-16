/**
 * The sheet that changes Coming and going's times of a day, for one child or several at once: whom for,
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
  ChangeFailed,
  deletePlanRepeat,
  errorCode,
  fetchContacts,
  fetchGoHomeWith,
  fetchPlanOverlap,
  FORGOTTEN,
  NOT_READY,
  savePlan,
} from "../core/api.ts";
import type { Stacked, ViewContext } from "../core/context.ts";
import { glue } from "../core/text.ts";
import {
  capitalize,
  formatDay,
  formatShortDate,
  formatWeekday,
  formatWeekdayShortDate,
  weekNumber,
} from "../core/dates.ts";
import type { TextKey } from "../core/i18n.ts";
import { rememberSender } from "../core/selection.ts";
import { deletedSeries, failedRecord, failedStatus, failureOf, notSentText } from "./plan-check.ts";
import {
  dayWait,
  hasName,
  recordKey,
  type DayTouch,
  type PlanRecord,
  type RecordStatus,
  type PlanRecords,
} from "./records.ts";
import {
  attempt,
  follow,
  held,
  listedNotes,
  stepFailure,
  unsure,
  windowWait,
  anyGone,
  type Step,
} from "./outcome.ts";
import { concerning, covers, settled } from "./waiting.ts";
import {
  PLAN_REPEATS,
  PLAN_TYPES,
  type Child,
  type ContactChild,
  type ContactGroup,
  type Day,
  type GoHomeWith,
  type OpeningHours,
  type Plan,
  type PlanDay,
  type PlanLock,
  type PlanOverlap,
  type PlanRepeat,
  type PlanRequest,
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
  parseDay,
  planOf,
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
import {
  clockSpan,
  clockText,
  faceImage,
  icon,
  listOf,
  readClock,
  whenText,
} from "./primitives.ts";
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
  /** Coming and going's memory of the connection. */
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
  readonly chosen: boolean;
  readonly own: PlanValues;
  readonly scope: PlanScope | undefined;
  readonly values: PlanValues;
  readonly changed: boolean;
  readonly hours: { readonly open: string; readonly close: string } | undefined;
}

/** The step that deletes a child's series, and whether it is shown in place of the form. */
interface Deleting {
  readonly id: number;
  readonly plan: Plan & { readonly id: number };
  readonly step: Step;
  open: boolean;
}

/** A name's add the times waited for, which failed. */
interface Added {
  readonly step: Step;
  readonly name: string;
  /** The children it was for. */
  readonly ids: readonly number[];
  /** The children it was for, by name. */
  readonly names: readonly string[];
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

/** A part of the day, as the foot says what changed in it. */
type PartKey = "entry" | "home" | "who" | "comment" | "repeat" | "spare";
const PARTS: readonly PartKey[] = ["entry", "home", "who", "comment", "repeat", "spare"];

const PART_LABELS: Readonly<Record<PartKey, TextKey>> = {
  entry: "kgPartEntry",
  home: "kgPartHome",
  who: "kgPartWho",
  comment: "planComment",
  repeat: "planRepeat",
  spare: "kgSpare",
};

/** A step of the rarer choices, shown in place of the day. */
type StepKey = "repeat" | "spare" | "comment";

const STEP_LABELS: Readonly<Record<StepKey, TextKey>> = {
  repeat: "planRepeat",
  spare: "kgSpare",
  comment: "planComment",
};

/** The step a field is in; undefined for a field of the day itself. */
function stepOf(field: string): StepKey | undefined {
  if (field === "repeatTo") return "repeat";
  if (field === "comment") return "comment";
  return field.startsWith("spare") ? "spare" : undefined;
}

/** The times held to the institution's hours. */
const CLAMPED: readonly TimeField[] = ["entry", "exit", "selfStart", "selfEnd"];

/** What is said of a time or a day written that cannot be read. */
const FORMATS: ReadonlySet<TextKey> = new Set(["kgDateFormat", "kgTimeFormat"]);

/** How many of the times used most a time's field offers. */
const PICKS = 4;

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
// What the sheet says of a time it set to the hours' edge.
function clampedText(
  clamped: { readonly time: string; readonly edge: "open" | "close" },
  ctx: ViewContext,
): string {
  const time = clockText(clamped.time, ctx);
  return ctx.t(clamped.edge === "open" ? "kgClampedOpen" : "kgClampedClose", { time });
}

// Of two summaries of a part, the items only one of them has, in their order.
function changedOf(from: string, to: string): { from: string; to: string } {
  const before = from.split(" · ");
  const after = to.split(" · ");
  return {
    from: before.filter((item) => !after.includes(item)).join(" · "),
    to: after.filter((item) => !before.includes(item)).join(" · "),
  };
}

/** A child's line in what the sheet says was done. */
interface ReceiptLine {
  readonly child: Child;
  readonly name: string;
  /** Where its save is while the sheet saves; none once saved. */
  readonly state?: "waiting" | "saving" | undefined;
  /** The plan saved, with what the child's plans say of how it goes home; none for a delete. */
  readonly saved?: { readonly plan: Plan; readonly data: PlansData };
}

/** What the sheet says was done, once every change it sent is done. */
interface Receipt {
  readonly lines: readonly ReceiptLine[];
  readonly note: string | undefined;
}

class Sheet {
  readonly #host: SheetHost;
  readonly #day: Day;
  readonly #chosen: Set<number>;
  #touched: Touched = {};
  readonly #raw = new Map<string, string>();
  readonly #withs = new Map<number, string>();
  readonly #scopes = new Map<number, PlanScope>();
  readonly #visited = new Set<string>();
  // Each field's label as the last render showed it, to name a field whose text cannot be read.
  readonly #labels = new Map<string, string>();
  // The fields of a time or a day the render draws, so that the text of one gone goes with it.
  readonly #drawn = new Set<string>();
  readonly #saved = new Set<number>();
  // What each change done says it did, by child, shown once every change is done.
  readonly #finished = new Map<number, ReceiptLine>();
  #receipt: Receipt | undefined;
  // The children being saved, in the order they are sent, while the sheet saves.
  #progress: ReceiptLine[] | undefined;
  #tried = false;
  /** The step of the rarer choices shown in place of the day; undefined for the day. */
  #step: StepKey | undefined;
  /** Each time set to its institution's hours as it was left, and the edge it was set to. */
  readonly #clamped = new Map<
    TimeField,
    { readonly time: string; readonly edge: "open" | "close" }
  >();
  /** The field whose values used most are listed under it; undefined where none is. */
  #suggesting: string | undefined;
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
  // The names the sheet added, so that it adds none twice before the plans list it.
  #added: {
    readonly name: string;
    readonly ids: readonly number[];
    readonly names: string[];
    /** Whether Aula answered its add with an error, though it was added. */
    readonly afterError: boolean;
  }[] = [];
  #adds: Added[] = [];
  /** The names added from the window over the sheet, for the children they were added for. */
  readonly #named: { readonly name: string; readonly ids: readonly number[] }[] = [];
  readonly #combo: Combo = {
    query: undefined,
    active: -1,
    said: "",
    quiet: false,
    left: undefined,
  };
  readonly #overlaps: Loads<PlanOverlap | null>;
  readonly #goHome: Loads<GoHomeWith[]>;
  readonly #contacts: Loads<ContactChild[]>;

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
        // A child whose save may have gone through waits for it to be settled; a change listed on
        // its day is Aula Connect's to hold back where it clashes.
        const wait = dayWait(record);
        const lock =
          on === undefined
            ? undefined
            : on.day.locked !== null
              ? ctx.t(LOCKS[on.day.locked])
              : !on.data.custody
                ? ctx.t("kgNoCustody")
                : wait === "saving"
                  ? ctx.t("kgSavingShort")
                  : wait === "unsure"
                    ? ctx.t("kgCheckFirst")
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

  // The names that may collect a child: Aula's, and those the sheet added for it, until Aula's
  // plans list them.
  #namesOf(kid: Ready): readonly { readonly name: string }[] {
    const id = kid.child.child_id;
    const listed = kid.on.data.pickup.others;
    return [
      ...listed,
      ...[...this.#added, ...this.#named]
        .filter((added) => added.ids.includes(id) && !hasName(listed, added.name))
        .map(({ name }) => ({ name })),
    ];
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

  // A time or an end day written that cannot be read is a problem of every child.
  #formats(ctx: ViewContext): Problem[] {
    return [...this.#raw].flatMap(([field, text]): Problem[] => {
      if (field === "repeatTo")
        return parseDay(text, this.#day) === undefined
          ? [{ field, key: "kgDateFormat", values: {} }]
          : [];
      return readClock(text, ctx) === undefined ? [{ field, key: "kgTimeFormat", values: {} }] : [];
    });
  }

  /** Renders the sheet. */
  render(ctx: ViewContext, close: () => void): TemplateResult {
    this.#close = close;
    this.#stacked = ctx.stacked;
    this.#drawn.clear();
    this.#follow(this.#kids(ctx), ctx);
    const kids = this.#kids(ctx);
    this.#last = kids;
    const chosen = kids.filter(ready);
    const targets = chosen.filter((kid) => kid.changed);
    const problems = [...this.#formats(ctx), ...targets.flatMap((kid) => this.#problems(kid, ctx))];
    // The step stays with its child while its delete is on its way, which keeps the child.
    const deleting = kids.find(
      (kid): kid is Ready => kid.on !== undefined && kid.child.child_id === this.#deleting?.id,
    );
    const content = this.#receipt
      ? this.#receiptView(this.#receipt, kids, ctx)
      : this.#progress
        ? this.#receiptView({ lines: this.#progress, note: undefined }, kids, ctx)
        : deleting && this.#deleting?.open === true
          ? this.#deleteStep(deleting, this.#deleting, ctx)
          : this.#edit(kids, chosen, targets, problems, ctx);
    // A field gone takes what was written in it along, and the sheet is drawn again without it;
    // with no child chosen, every field waits for one.
    const gone = [...this.#raw.keys()].filter((field) => !this.#drawn.has(field));
    const whoGone = this.#combo.left !== undefined && !this.#drawn.has("who");
    if (chosen.length > 0 && (gone.length > 0 || whoGone)) {
      for (const field of gone) this.#raw.delete(field);
      this.#combo.left = undefined;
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
    const day = whenText(this.#day, ctx);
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

  // What the sheet's changes did, child by child, until the user closes it or changes more; while
  // it saves, the same list says how far each child is, so that the sheet keeps one view.
  #receiptView(receipt: Receipt, kids: readonly Kid[], ctx: ViewContext): TemplateResult {
    const { t } = ctx;
    const day = whenText(this.#day, ctx);
    const busy = this.#progress !== undefined && receipt.lines === this.#progress;
    const at = receipt.lines.findIndex((line) => line.state === "saving");
    const current = receipt.lines[at];
    return html`${this.#head(kids, ctx)}
      <div class="kg-receipt" aria-busy=${busy ? "true" : "false"}>
        <p class="kg-receipt-title" role="status">
          ${
            busy
              ? html`${icon("mdi:progress-upload")}<span>${t("kgSavingInAula")}</span>`
              : html`${icon("mdi:check-circle")}<span>${t("kgSavedInAula")}</span>`
          }
        </p>
        <ul class="kg-receipt-list">
          ${receipt.lines.map(
            ({ child, name, saved, state }) =>
              html`<li
                class=${state === "waiting" ? "is-waiting" : state === "saving" ? "is-saving" : ""}
              >
                ${faceImage(this.#host.state.face(child))}
                <span class="kg-receipt-text">
                  <span class="kg-receipt-who"
                    >${
                      saved === undefined
                        ? name
                        : t(saved.plan.repeat === "never" ? "kgReceiptDay" : "kgReceiptFrom", {
                            name,
                            day,
                          })
                    }</span
                  >
                  <span
                    >${
                      saved === undefined
                        ? t("kgDeleted", {
                            name: possessive(name, ctx),
                            day: formatWeekdayShortDate(this.#day, ctx.language),
                          })
                        : dayLine(saved.plan, saved.data, this.#day, ctx)
                    }</span
                  >
                </span>
                ${
                  busy
                    ? html`<span class="kg-receipt-state"
                        >${
                          state === undefined
                            ? html`${icon("mdi:check")}<span>${t("kgSavedMark")}</span>`
                            : html`<span
                                >${t(state === "saving" ? "kgSavingShort" : "kgWaiting")}</span
                              >`
                        }</span
                      >`
                    : nothing
                }
              </li>`,
          )}
        </ul>
        ${receipt.note ? html`<p class="window-note">${receipt.note}</p>` : nothing}
      </div>
      ${busy ? this.#savingFoot(current, at, receipt.lines.length, ctx) : this.#receiptFoot(ctx)}`;
  }

  // While the sheet saves, it can be closed: the saves go on, and their end is said.
  #savingFoot(
    current: ReceiptLine | undefined,
    at: number,
    total: number,
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    return html`<div class="kg-foot">
      ${
        current
          ? html`<p class="window-note">
              ${t("kgSavingProgress", { name: current.name, index: at + 1, total })}
            </p>`
          : nothing
      }
      <p class="field-help">${t("kgCloseWhileSaving")}</p>
      <div class="window-actions">
        <button
          class="filled-button kg-done"
          type="button"
          @click=${() => {
            this.#close?.();
          }}
        >
          ${t("close")}
        </button>
      </div>
    </div>`;
  }

  #receiptFoot(ctx: ViewContext): TemplateResult {
    const { t } = ctx;
    return html`<div class="kg-foot">
      <div class="window-actions">
        <button
          class="text-button kg-again"
          type="button"
          @click=${() => {
            this.#receipt = undefined;
            this.#update();
            this.#focusLater("#kg-title");
          }}
        >
          ${t("kgChangeAgain")}
        </button>
        <button
          class="filled-button kg-done"
          type="button"
          @click=${() => {
            this.#close?.();
          }}
        >
          ${t("close")}
        </button>
      </div>
    </div>`;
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
    // A step no child chosen has any longer gives way to the day.
    if (this.#step !== undefined && !this.#steps(chosen).includes(this.#step))
      this.#step = undefined;
    const step = this.#step;
    return html`${this.#head(kids, ctx, chosen)}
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
                day: whenText(this.#day, ctx),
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
    ${
      step === undefined
        ? html`${this.#sickChips(kids, ctx)}
          ${loading ? html`<p class="window-note">${t("kgLoading")}</p>` : nothing}
          ${this.#forChips(kids, ctx, problems)} ${chosen.map((kid) => this.#scopeLine(kid, ctx))}
          ${chosen.length > 0 ? this.#fields(chosen, problems, ctx) : nothing}`
        : this.#stepView(step, kids, chosen, problems, ctx)
    }
    ${this.#foot(kids, chosen, targets, problems, ctx)}`;
  }

  #head(kids: readonly Kid[], ctx: ViewContext, chosen: readonly Ready[] = []): TemplateResult {
    const { t } = ctx;
    const today = this.#day === ctx.today;
    const date = capitalize(formatDay(this.#day, ctx.language), ctx.language);
    const scope = this.#scopeButton(chosen, ctx);
    const meta =
      scope?.meta ??
      (today
        ? t("kgTodayDate", { day: ctx.lang === "da" ? date.toLocaleLowerCase(ctx.language) : date })
        : date);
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
        <div class="detail-titles">
          <h2 id="kg-title" class="detail-title" tabindex="-1">${t("kgEditTitle")}</h2>
        </div>
        <div class="kg-meta-row">
          <p class="detail-meta" id="kg-meta">${meta}</p>
          ${scope?.button ?? nothing}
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

  // A day of a series is changed alone, as most often; the head's one button changes the whole
  // series instead, of every child chosen whose day is one, and the line under the title says which.
  #scopeButton(
    chosen: readonly Ready[],
    ctx: ViewContext,
  ): { button: TemplateResult; meta: string | undefined } | undefined {
    const plans = chosen.flatMap((kid) => {
      const plan = kid.on.day.plan;
      return inSeries(plan) ? [{ kid, plan }] : [];
    });
    if (plans.length === 0) return undefined;
    const series = plans.map(({ kid }) => kid);
    const { t } = ctx;
    // While a child's delete may have gone, its series is not offered to be changed.
    const free = series.filter((kid) => this.#deletePending(kid, ctx) === undefined);
    const whole = series.some((kid) => kid.scope === "series");
    const day = whenText(this.#day, ctx);
    const from = formatWeekdayShortDate(this.#day, ctx.language);
    const texts = new Set(
      plans
        .filter(({ kid }) => kid.scope === "series")
        .map(({ plan }) => seriesText(plan, this.#day, ctx)),
    );
    const [only = ""] = texts;
    return {
      meta: whole
        ? texts.size === 1
          ? t("kgSeriesMeta", { day: from, series: only })
          : t("kgSeriesMetaEach", { day: from })
        : undefined,
      button: html`<button
        class="text-button kg-scope-toggle"
        type="button"
        aria-label=${whole ? t("kgToDay", { day }) : t("kgToSeries", { day: capitalize(day, ctx.language) })}
        ?disabled=${this.#saving || (!whole && free.length === 0)}
        @click=${() => {
          for (const kid of whole ? series : free)
            this.#scopes.set(kid.child.child_id, whole ? "day" : "series");
          this.#update();
        }}
      >
        <span>${whole ? t("kgScopeSeries") : capitalize(day, ctx.language)}</span
        >${icon("mdi:pencil-outline")}
      </button>`,
    };
  }

  // A child's series delete that may have gone through, said where its series was chosen.
  #scopeLine(kid: Ready, ctx: ViewContext): unknown {
    const pending = this.#deletePending(kid, ctx);
    return pending === undefined ? nothing : html`<div class="kg-scope">${pending}</div>`;
  }

  // Deleting a series is offered only while nothing is written, so that it takes nothing else,
  // and only one delete that may have gone through is followed at a time.
  #deleteOpen(kid: Ready, kids: readonly Kid[], ctx: ViewContext): unknown {
    const plan = kid.on.day.plan;
    const unwritten =
      Object.values(this.#touched).every((value) => value === undefined) &&
      this.#withs.size === 0 &&
      kids.every((each) => !each.record);
    if (
      !inSeries(plan) ||
      !unwritten ||
      (this.#deleting !== undefined && held(this.#deleting.step))
    )
      return nothing;
    const id = kid.child.child_id;
    return html`<button
      class="text-button danger kg-delete-open"
      type="button"
      @click=${() => {
        this.#deleting = {
          id,
          plan,
          step: { busy: false, error: undefined, done: false },
          open: true,
        };
        this.#update();
        this.#focusLater("#kg-title");
      }}
    >
      ${icon("mdi:delete-outline")}<span
        >${ctx.t("kgDeleteSeries", {
          name: possessive(kid.name, ctx),
          day: formatWeekdayShortDate(this.#day, ctx.language),
        })}</span
      >
    </button>`;
  }

  // The sheet reads as the day is changed: its times, how it ends and who that takes, then the
  // rarer choices a tap away.
  #fields(
    chosen: readonly Ready[],
    problems: readonly Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const shown = this.#shown(problems);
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
    const hours = hoursLine(
      chosen.flatMap((kid) => (kid.hours ? [{ name: kid.name, ...kid.hours }] : [])),
      ctx,
    );
    const help = [
      hours === undefined ? undefined : `${hours}.`,
      type === "self_decider" ? t("kgSelfHelp", { names, n: chosen.length }) : undefined,
      type === null && types.length > 0 && chosen.some((kid) => kid.on.data.fields.exit)
        ? t("kgEndFirst")
        : undefined,
    ].filter((line): line is string => line !== undefined);
    const typeNotes = [
      typeLine === undefined ? "" : "kg-type-help",
      shown("type").length > 0 ? "kg-type-error" : "",
    ]
      .filter(Boolean)
      .join(" ");
    const entry = chosen.some((kid) => hasField(kid.on.data, "entry"));
    const end =
      type === null
        ? nothing
        : type === "self_decider"
          ? html`${this.#time("selfStart", t("kgFrom"), chosen, shown, ctx)}${this.#time(
              "selfEnd",
              t("kgTo"),
              chosen,
              shown,
              ctx,
            )}`
          : this.#time("exit", t(EXIT_LABELS[type]), chosen, shown, ctx);
    return html`<section class="kg-section" aria-labelledby="kg-times-title">
        <h3 class="sr" id="kg-times-title">${t("kgTimes")}</h3>
        <div class="kg-times">
          ${entry ? this.#time("entry", t("planEntry"), chosen, shown, ctx) : nothing}${end}
        </div>
        ${help.length > 0 ? html`<p class="field-help kg-times-help">${glue(joinSentences(help))}</p>` : nothing}
      </section>
      <div class="kg-section">
        ${
          types.length > 0
            ? html`<div class="kg-field kg-type-field">
                <label class="field-label" for="kg-type"
                  >${several ? t("kgHowTheyGo") : t("kgHowGoes", { name: names })}</label
                >
                <div class="kg-select">
                  <select
                    id="kg-type"
                    class="text-input"
                    aria-invalid=${shown("type").length > 0 ? "true" : "false"}
                    aria-describedby=${typeNotes || nothing}
                    ?disabled=${this.#saving}
                    @change=${(event: Event) => {
                      const value = (event.target as HTMLSelectElement).value as PlanType;
                      this.#touched = { ...this.#touched, type: value };
                      this.#update();
                    }}
                  >
                    ${
                      type === null
                        ? html`<option value="" disabled .selected=${true}>
                            ${t("kgChoose")}
                          </option>`
                        : nothing
                    }
                    ${types.map((value) => {
                      const lacking = chosen.filter((kid) => !kid.on.data.types.includes(value));
                      return html`<option
                        value=${value}
                        .selected=${type === value}
                        ?disabled=${lacking.length > 0}
                      >
                        ${t(TYPES[value])}${
                          lacking.length > 0
                            ? ` (${t("kgNotOffered", {
                                names: listOf(
                                  lacking.map((kid) => kid.name),
                                  ctx,
                                ),
                              })})`
                            : ""
                        }
                      </option>`;
                    })}
                  </select>
                  ${icon("mdi:chevron-down", "kg-select-chevron")}
                </div>
                ${typeLine ? html`<p class="field-help" id="kg-type-help">${glue(typeLine)}</p>` : nothing}
                ${this.#errors(shown("type"), ctx, "kg-type-error")}
              </div>`
            : nothing
        }
        ${type === "picked_up_by" ? this.#who(chosen, shown("who"), ctx) : nothing}
        ${type === "go_home_with" ? chosen.map((kid) => this.#with(kid, shown, ctx)) : nothing}
      </div>
      ${this.#rows(chosen, problems, ctx)}`;
  }

  // The problems of a field the sheet shows: once it was left, or Save was tried.
  #shown(problems: readonly Problem[]): (field: string) => Problem[] {
    return (field) =>
      problems.filter(
        (problem) =>
          problem.field === field &&
          (this.#tried || this.#visited.has(field) || problem.key === "kgDateFormat"),
      );
  }

  // The steps the day's rarer choices are made in, each a row saying what it is now.
  #steps(chosen: readonly Ready[]): StepKey[] {
    return [
      ...(chosen.some((kid) => kid.scope !== "day") ? (["repeat"] as const) : []),
      ...(chosen.some((kid) => kid.on.data.fields.spare_time) ? (["spare"] as const) : []),
      "comment",
    ];
  }

  #rows(chosen: readonly Ready[], problems: readonly Problem[], ctx: ViewContext): unknown {
    const steps = this.#steps(chosen);
    const { t } = ctx;
    return html`<div class="kg-step-rows">
      ${steps.map((step) => {
        const failing = this.#tried && problems.some((problem) => stepOf(problem.field) === step);
        return html`<button
          class="kg-step-row"
          type="button"
          data-step=${step}
          aria-describedby=${failing ? `kg-step-${step}-error` : nothing}
          @click=${() => {
            this.#suggesting = undefined;
            this.#step = step;
            this.#update();
            this.#focusLater("#kg-step-title");
          }}
        >
          <span class="kg-step-label">${t(STEP_LABELS[step])}</span
          ><span class="kg-step-value"
            >${capitalize(
              this.#stepValue(step, chosen, (kid) => kid.values, ctx),
              ctx.language,
            )}</span
          >${icon("mdi:chevron-right", "chevron")}
          ${
            failing
              ? html`<span class="kg-step-error" id=${`kg-step-${step}-error`}
                  >${icon("mdi:alert-circle")}${t("kgStepFix")}</span
                >`
              : nothing
          }
        </button>`;
      })}
    </div>`;
  }

  // What a step's row says it is now.
  #stepValue(
    step: StepKey,
    chosen: readonly Ready[],
    pick: (kid: Ready) => PlanValues,
    ctx: ViewContext,
  ): string {
    const { t } = ctx;
    if (step === "comment") {
      const comments = new Set(chosen.map((kid) => pick(kid).comment.trim()));
      if (comments.size > 1) return t("kgEach");
      const [comment = ""] = comments;
      return comment === "" ? t("kgNone") : comment;
    }
    if (step === "spare") {
      const spare = chosen.filter((kid) => kid.on.data.fields.spare_time && pick(kid).spare);
      if (spare.length === 0) return t("kgNone");
      const times = new Set(
        spare.map((kid) => clockSpan(pick(kid).spareStart, pick(kid).spareEnd, ctx)),
      );
      return times.size === 1 ? [...times].join("") : t("kgEach");
    }
    const repeating = chosen.filter((kid) => kid.scope !== "day");
    const repeat = common<PlanRepeat | undefined>(
      repeating.map((kid) => pick(kid).repeat),
      undefined,
    );
    if (repeat === undefined) return t("kgEach");
    if (repeat === "never") return t("kgOnlyThisDay");
    const to = common(
      repeating.map((kid) => pick(kid).repeatTo),
      "",
    );
    return to === ""
      ? t(REPEAT_CHOICES[repeat])
      : t("kgRepeatUntil", {
          repeat: t(REPEAT_CHOICES[repeat]),
          day: formatWeekdayShortDate(to, ctx.language),
        });
  }

  // A step of the rarer choices in place of the day, with the way back to it.
  #stepView(
    step: StepKey,
    kids: readonly Kid[],
    chosen: readonly Ready[],
    problems: readonly Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const shown = this.#shown(problems);
    const back = (): void => {
      this.#step = undefined;
      this.#update();
      this.#focusLater(`.kg-step-row[data-step="${step}"]`);
    };
    const spare = chosen.filter((kid) => kid.on.data.fields.spare_time);
    return html`<section
      class="kg-step"
      aria-labelledby="kg-step-title"
      @keydown=${(event: KeyboardEvent) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        back();
      }}
    >
      <div class="kg-step-head">
        <button class="text-button kg-step-back" type="button" @click=${back}>
          ${icon("mdi:arrow-left")}<span>${t("kgBack")}</span>
        </button>
        <h3 class="kg-section-title" id="kg-step-title" tabindex="-1">${t(STEP_LABELS[step])}</h3>
      </div>
      ${
        step === "spare"
          ? this.#spare(chosen, spare, shown, ctx)
          : step === "comment"
            ? this.#comment(chosen, shown, ctx)
            : html`${this.#repeat(
                chosen.filter((kid) => kid.scope !== "day"),
                chosen,
                shown,
                ctx,
              )}${chosen
                .filter((kid) => kid.scope !== "day")
                .map((kid) => this.#deleteOpen(kid, kids, ctx))}`
      }
      <button class="text-button kg-step-done" type="button" @click=${back}>
        ${t("kgStepDone")}
      </button>
    </section>`;
  }

  // A button in a field that offers the values used most, as a short list under it.
  #suggest(
    key: string,
    field: string,
    items: readonly string[],
    shownAs: (value: string) => string,
    choose: (value: string) => void,
    ctx: ViewContext,
  ): { readonly button: unknown; readonly list: unknown } {
    if (items.length === 0) return { button: nothing, list: nothing };
    const { t } = ctx;
    const open = this.#suggesting === key;
    const id = `kg-suggest-${key}`;
    return {
      button: html`<button
        class="icon-button kg-suggest-open"
        type="button"
        data-suggest=${key}
        aria-label=${t("kgSuggestFor", { field })}
        aria-expanded=${open ? "true" : "false"}
        aria-controls=${id}
        ?disabled=${this.#saving}
        @click=${() => {
          this.#suggesting = open ? undefined : key;
          this.#update();
          if (!open) this.#focusLater(`#${id} .kg-suggest-item`);
        }}
      >
        ${icon("mdi:creation")}
      </button>`,
      list: open
        ? html`<div
            class="kg-suggest"
            id=${id}
            role="group"
            aria-label=${t("kgOftenUsed")}
            @mousedown=${(event: Event) => {
              // Safari focuses no button on a tap: the focus would leave the field, closing the
              // list before the tap is taken.
              event.preventDefault();
            }}
            @keydown=${(event: KeyboardEvent) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              event.stopPropagation();
              this.#suggesting = undefined;
              this.#update();
              this.#focusLater(`.kg-suggest-open[data-suggest="${key}"]`);
            }}
          >
            <p class="kg-suggest-title" aria-hidden="true">${t("kgOftenUsed")}</p>
            ${items.map(
              (value) =>
                html`<button
                  class="kg-suggest-item"
                  type="button"
                  @click=${() => {
                    this.#suggesting = undefined;
                    choose(value);
                  }}
                >
                  ${shownAs(value)}
                </button>`,
            )}
          </div>`
        : nothing,
    };
  }

  // The list of what is used most goes once the focus leaves the field it belongs to.
  #leaveSuggest(key: string): (event: FocusEvent) => void {
    return (event) => {
      if (this.#suggesting !== key) return;
      const field = event.currentTarget as HTMLElement;
      if (event.relatedTarget instanceof Node && field.contains(event.relatedTarget)) return;
      this.#suggesting = undefined;
      this.#update();
    };
  }

  // What each part of the day says it is, of the values `pick` takes from each child chosen.
  #summaries(
    chosen: readonly Ready[],
    pick: (kid: Ready) => PlanValues,
    ctx: ViewContext,
  ): Record<PartKey, string> {
    const { t } = ctx;
    const clock = (field: "entry" | "exit" | "selfStart" | "selfEnd"): string => {
      const having = chosen.filter((kid) => hasField(kid.on.data, field));
      const values = new Set(having.map((kid) => pick(kid)[field]));
      if (values.size > 1) return t("kgEach");
      const [value = ""] = values;
      if (value === "") return "";
      // A time some of the children's institutions set themselves is said as the others' alone.
      return having.length < chosen.length
        ? `${clockText(value, ctx)} (${t("kgOnly", {
            names: listOf(
              having.map((kid) => kid.name),
              ctx,
            ),
          })})`
        : clockText(value, ctx);
    };
    const types = new Set(chosen.map((kid) => pick(kid).type));
    const [type = null] = types;
    const notSet = (text: string): string => (text === "" ? t("kgNotSet") : text);
    const home =
      types.size > 1
        ? t("kgEach")
        : type === null
          ? t("kgNotSet")
          : type === "self_decider"
            ? `${t(TYPES[type])} · ${
                clock("selfStart") === "" && clock("selfEnd") === ""
                  ? t("kgNotSet")
                  : `${clock("selfStart")}–${clock("selfEnd")}`
              }`
            : type === "go_home_with"
              ? `${t(TYPES[type])} · ${notSet(
                  common(
                    chosen.map((kid) => pick(kid).with),
                    t("kgEach"),
                  ),
                )}`
              : `${t(TYPES[type])} · ${notSet(clock("exit"))}`;
    const who = new Set(chosen.map((kid) => pick(kid).who));
    const [name = ""] = who;
    const comments = new Set(chosen.map((kid) => pick(kid).comment.trim()));
    const [comment = ""] = comments;
    const steps = this.#steps(chosen);
    return {
      entry: notSet(clock("entry")),
      home,
      who: who.size > 1 ? t("kgEach") : notSet(name),
      comment:
        comments.size > 1
          ? t("kgEach")
          : comment === ""
            ? t("kgNone")
            : t("kgQuoted", { text: comment }),
      repeat: steps.includes("repeat") ? this.#stepValue("repeat", chosen, pick, ctx) : "",
      spare: steps.includes("spare") ? this.#stepValue("spare", chosen, pick, ctx) : "",
    };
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
                (kid) => `${kid.name} – ${clockText(String(kid.own[shared]), ctx) || t("kgNone")}`,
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
      ...lacking.map((kid) =>
        t(field === "entry" ? "kgSetsEntry" : "kgSetsExit", { name: possessive(kid.name, ctx) }),
      ),
      this.#clampedNote(field, value, ctx),
    ].filter((note): note is string => note !== undefined);
    const suggest =
      field === "entry" || field === "exit"
        ? this.#timeSuggest(field, having, value, label, ctx)
        : { button: nothing, list: nothing };
    return html`<div class="kg-field kg-time-field" @focusout=${this.#leaveSuggest(field)}>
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
      <div class="kg-adorned">
        <input
          id=${id}
          class="text-input kg-time"
          type="text"
          inputmode=${ctx.amPm ? "text" : "decimal"}
          autocomplete="off"
          spellcheck="false"
          aria-invalid=${errors.length > 0 ? "true" : "false"}
          aria-describedby=${`${id}-notes ${id}-error`}
          .value=${raw ?? clockText(value, ctx)}
          ?disabled=${this.#saving}
          @input=${(event: Event) => {
            this.#clamped.delete(field);
            const text = (event.target as HTMLInputElement).value;
            this.#setTime(field, text, readClock(text, ctx), mixed);
          }}
          @blur=${() => {
            // A time is held to the hours, and written as Home Assistant writes it, only once it
            // is left, so that what is typed is not changed under the finger.
            this.#visited.add(field);
            const written = this.#raw.get(field);
            if (written !== undefined && readClock(written, ctx) !== undefined)
              this.#raw.delete(field);
            this.#clamp(field, having, ctx);
            this.#update();
          }}
        />${suggest.button}${suggest.list}
      </div>
      <p class="field-help" id=${`${id}-notes`}>${glue(joinSentences(notes))}</p>
      ${this.#errors(errors, ctx, `${id}-error`)}
    </div>`;
  }

  // The other times the children came or went most, within their hours.
  #timeSuggest(
    field: "entry" | "exit",
    having: readonly Ready[],
    value: string,
    label: string,
    ctx: ViewContext,
  ): { readonly button: unknown; readonly list: unknown } {
    const limits = this.#limits(having);
    const times = [...new Set(having.flatMap((kid) => kid.on.data.often[field]))]
      .filter(
        (time) =>
          time !== value && (limits === undefined || (time >= limits.open && time <= limits.close)),
      )
      .slice(0, PICKS);
    return this.#suggest(
      field,
      label,
      times,
      (time) => clockText(time, ctx),
      (time) => {
        this.#raw.delete(field);
        this.#clamped.delete(field);
        this.#touched = { ...this.#touched, [field]: time };
        this.#visited.add(field);
        this.#update();
        this.#focusLater(`#kg-${field}`);
      },
      ctx,
    );
  }

  // The hours every child having the field shares: the latest opening and the earliest closing.
  #limits(having: readonly Ready[]): { readonly open: string; readonly close: string } | undefined {
    const hours = having.flatMap((kid) => (kid.hours ? [kid.hours] : []));
    if (hours.length === 0) return undefined;
    return {
      open: hours.map((each) => each.open).reduce((a, b) => (a > b ? a : b)),
      close: hours.map((each) => each.close).reduce((a, b) => (a < b ? a : b)),
    };
  }

  // A time of coming or going written outside the hours is set to the hours' edge, as Aula's
  // portal holds it there, and the sheet says so.
  #clamp(field: TimeField, having: readonly Ready[], ctx: ViewContext): void {
    const limits = CLAMPED.includes(field) ? this.#limits(having) : undefined;
    const value = this.#touched[field];
    if (limits === undefined || typeof value !== "string" || value === "") return;
    const edge = value < limits.open ? "open" : value > limits.close ? "close" : undefined;
    if (edge === undefined) return;
    const time = limits[edge];
    this.#touched = { ...this.#touched, [field]: time };
    this.#clamped.set(field, { time, edge });
    this.#host.records.status(clampedText({ time, edge }, ctx));
  }

  #clampedNote(field: TimeField, value: string, ctx: ViewContext): string | undefined {
    const clamped = this.#clamped.get(field);
    return clamped?.time === value ? clampedText(clamped, ctx) : undefined;
  }

  #setTime(
    field: TimeField | "repeatTo",
    text: string,
    value: string | undefined,
    mixed: boolean,
  ): void {
    this.#raw.set(field, text);
    const kept = value === undefined || (value === "" && mixed) ? undefined : value;
    this.#touched = { ...this.#touched, [field]: kept };
    this.#update();
  }

  #who(chosen: readonly Ready[], errors: readonly Problem[], ctx: ViewContext): TemplateResult {
    this.#drawn.add("who");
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
    const wanted = (searched(this.#combo, value) ?? "").length >= 2;
    const groups = source && wanted ? source.groups() : undefined;
    const contacts = source
      ? (groups?.data ?? []).map((group) =>
          this.#contacts.get(`${source.entry.entry_id}|${String(group.id)}`, "", () =>
            fetchContacts(this.#host.state.callWS, source.entry.entry_id, group.id),
          ),
        )
      : undefined;
    const often = [...new Set(chosen.flatMap((kid) => kid.on.data.often.picked_up_by))].filter(
      (name) => name !== value,
    );
    const suggest = this.#suggest(
      "who",
      ctx.t("kgWho"),
      often,
      (name) => name,
      (who) => {
        this.#touched = { ...this.#touched, who };
        this.#visited.add("who");
        this.#update();
        // A name just taken from the list used most is not offered again in a list of its own.
        setTimeout(() => {
          this.#combo.quiet = true;
          this.#host.root().querySelector<HTMLElement>("#kg-who")?.focus();
          this.#combo.quiet = false;
        }, 0);
      },
      ctx,
    );
    const field = comboField({
      adorn: suggest,
      action: this.#addName(chosen, ctx),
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
    return html`<div class="kg-suggest-scope" @focusout=${this.#leaveSuggest("who")}>
      ${field}
    </div>`;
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
      aria-label=${ctx.t("pickupAdd")}
      aria-disabled=${this.#host.online() ? "false" : "true"}
      @click=${() => {
        if (this.#host.online())
          openAddPickup(this.#nested(), items, "kg-pickup", (name, ids) => {
            this.#named.push({ name, ids });
          });
      }}
    >
      ${icon("mdi:plus")}<span>${ctx.t("pickupAddShort")}</span>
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

  // The remarks, of every child chosen alike.
  #comment(
    chosen: readonly Ready[],
    shown: (field: string) => Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const comment = common(
      chosen.map((kid) => kid.values.comment),
      "",
    );
    const withComment = chosen.filter((kid) => kid.own.comment.trim() !== "");
    return html`<div class="kg-field">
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
    </div>`;
  }

  // How the day repeats, for the children whose day may repeat.
  #repeat(
    repeating: readonly Ready[],
    chosen: readonly Ready[],
    shown: (field: string) => Problem[],
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const repeatValue = common<PlanRepeat | undefined>(
      repeating.map((kid) => kid.values.repeat),
      undefined,
    );
    const alone = chosen.filter((kid) => kid.scope === "day");
    return html`<fieldset class="kg-field kg-repeat" aria-labelledby="kg-step-title">
      <p class="field-help">
        ${t(alone.length > 0 ? "kgRepeatOnly" : "kgRepeatFor", {
          names: listOf(
            repeating.map((kid) => kid.name),
            ctx,
          ),
          others: listOf(
            alone.map((kid) => possessive(kid.name, ctx)),
            ctx,
          ),
          day: formatWeekdayShortDate(this.#day, ctx.language),
        })}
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
      ${repeatValue !== undefined && repeatValue !== "never" ? this.#end(repeating, repeatValue, shown, ctx) : nothing}
    </fieldset>`;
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
              const text = (event.target as HTMLInputElement).value;
              this.#setTime("repeatTo", text, parseDay(text, this.#day), values.size > 1);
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
                : values.size > 1
                  ? `${t("kgBefore", {
                      list: repeating
                        .map(
                          (kid) =>
                            `${kid.name} – ${
                              kid.values.repeatTo === ""
                                ? t("kgNone")
                                : formatShortDate(kid.values.repeatTo, ctx.language)
                            }`,
                        )
                        .join(" · "),
                    })} ${t("kgEmptyKeeps")}`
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
    const day = whenText(this.#day, ctx);
    const overlaps = this.#overlapsOf(targets);
    const asking = overlaps.filter(({ load }) => load.loading);
    const failed = overlaps.filter(({ load }) => !load.loading && load.error !== undefined);
    const found = overlaps.flatMap(({ kid, load }) =>
      !load.loading && load.data ? [{ kid, overlap: load.data }] : [],
    );
    const refused = targets.filter(
      (kid) =>
        (kid.record?.status === "refused" ||
          kid.record?.status === "outside" ||
          kid.record?.status === "locked") &&
        JSON.stringify(kid.values) === JSON.stringify(kid.record.values),
    );
    // A text that cannot be read changes nothing yet, but Save shows where it is.
    const [unreadable] = problems.flatMap((problem) => {
      const label = FORMATS.has(problem.key) ? this.#labels.get(problem.field) : undefined;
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
    // Before anything is written, the button already names what the scope chosen saves.
    const scoped = targets.length > 0 ? targets : chosen;
    const seriesKid = scoped.length === 1 && scoped[0]?.scope === "series" ? scoped[0] : undefined;
    // Where the children's repeats differ, each save still starts on the day.
    const saves =
      this.#when(
        scoped.map((kid) =>
          requestOf(kid.values, kid.on.data, this.#day, kid.scope, kid.on.day.plan),
        ),
        ctx,
      ) ?? t("kgFromDay", { day });
    const label = firstOverlap
      ? t("kgSaveOver", {
          names,
          day: formatWeekdayShortDate(
            firstOverlap.overlap.start > this.#day ? firstOverlap.overlap.start : this.#day,
            ctx.language,
          ),
        })
      : seriesKid !== undefined
        ? t("kgSaveSeries", {
            name: possessive(seriesKid.name, ctx),
            day: formatWeekdayShortDate(this.#day, ctx.language),
          })
        : family || targets.length === 0
          ? t(again ? "kgSaveAgainDay" : "kgSaveDay", { day: saves })
          : targets.length > 2
            ? t("kgSaveMany", { n: targets.length, day: saves })
            : t(again ? "kgSaveAgainFor" : "kgSaveFor", { names, day: saves });
    // The times wait for a name's add that may be in Aula, so that it is never sent twice.
    const adding = this.#adds.find((add) => held(add.step));
    // No child is left to choose while each waits for its own Check again.
    const checkFirst =
      kids.every((kid) => kid.lock !== undefined) &&
      kids.some((kid) => kid.record?.status === "unsure");
    const reason = !online
      ? t("kgWaitSave")
      : adding
        ? t("kgWaitPickup", { who: adding.name })
        : this.#combo.left !== undefined && this.#drawn.has("who")
          ? t("kgWhoLeftSave")
          : chosen.length === 0
            ? t(checkFirst ? "kgHeldWait" : "kgChooseOne")
            : targets.length === 0
              ? unreadable
                ? `${t("kgCannotRead", { field: t("kgQuoted", { text: unreadable.label }) })} ${problemText(unreadable.problem, this.#day, ctx)}`
                : t("kgNothingChanged")
              : refused.length > 0
                ? t("kgFixToSave", {
                    name: possessive(
                      listOf(
                        refused.map((kid) => kid.name),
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
    const discardable = records.filter((kid) => kid.chosen && kid.record?.status !== "saving");
    const steps = [
      ...kids.flatMap((kid) => (kid.record?.followed ? [kid.record.followed.step] : [])),
      ...this.#adds.map(({ step }) => step),
      ...(this.#deleting ? [this.#deleting.step] : []),
    ];
    const listed = concerning(this.#host.state.waiting.list(), {
      commands: ["plan/save", "pickup/add"],
      children: kids.map((kid) => kid.child.child_id),
      about: (about) => covers(about, this.#day),
    });
    // Each Check again is described, while the connection is down, by the one note it waits with.
    const unsureStep = steps.find((step) => unsure(step.error));
    const checks =
      unsureStep !== undefined ||
      listed.some((change) => change.status !== "sending" && !settled(change));
    const before = this.#summaries(chosen, (kid) => kid.own, ctx);
    const after = this.#summaries(chosen, (kid) => kid.values, ctx);
    const changes = PARTS.flatMap((key) =>
      before[key] === after[key] ? [] : [{ key, ...changedOf(before[key], after[key]) }],
    );
    return html`<div class="kg-foot">
      ${
        changes.length > 0
          ? html`<ul class="kg-changes">
              ${changes.map(
                ({ key, from, to }) =>
                  html`<li>
                    ${
                      from === ""
                        ? t("kgChangedPartTo", { part: t(PART_LABELS[key]), to })
                        : t("kgChangedPart", {
                            part: t(PART_LABELS[key]),
                            from,
                            to,
                          })
                    }
                  </li>`,
              )}
            </ul>`
          : nothing
      }
      ${this.#results(kids, ctx)}${listedNotes(this.#host.state, listed, ctx, ...steps)}
      ${checks ? windowWait(this.#host.state, t, unsureStep) : nothing}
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
              this.#step = stepOf(first.field);
              this.#suggesting = undefined;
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

  // What each child's save came to: kept with its day where surely not done, else followed by the
  // sheet as Aula Connect lists it, with its Check again; the name's add the times waited for, and
  // the series' delete that may have gone through, likewise.
  #results(kids: readonly Kid[], ctx: ViewContext): unknown {
    const { t } = ctx;
    const { state } = this.#host;
    const saved = kids.filter((kid) => this.#saved.has(kid.child.child_id) && !kid.record);
    const lines: string[] = [];
    if (saved.length > 0 && kids.some((kid) => kid.record))
      lines.push(
        t("kgSavedForShort", {
          names: listOf(
            saved.map((kid) => kid.name),
            ctx,
          ),
        }),
      );
    for (const added of this.#added) {
      lines.push(t("kgPickupAdded", { name: added.name, names: listOf(added.names, ctx) }));
      if (added.afterError)
        lines.push(t("doneAfterError", { what: t("afterPickupAdded", { name: added.name }) }));
    }
    // A child whose own name was not added has its times' fate said by the add.
    const unadded = new Set(this.#adds.flatMap((add) => add.ids));
    for (const kid of kids) {
      const record = kid.record;
      if (!record || record.status === "saving" || record.status === "unsure") continue;
      if (record.reason === "stopped" && unadded.has(kid.child.child_id)) continue;
      const name = kid.name;
      const owner = possessive(name, ctx);
      switch (record.status) {
        case "notSent":
          lines.push(notSentText(record, name, ctx));
          break;
        case "forgotten":
          lines.push(t("kgForgottenFor", { name, owner, day: whenText(this.#day, ctx) }));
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
                  open: clockText(kid.hours.open, ctx),
                  close: clockText(kid.hours.close, ctx),
                  day: formatWeekdayShortDate(this.#day, ctx.language),
                })
              : t("kgRefusedFor", { name: owner }),
          );
          break;
        default:
          lines.push(t("kgRefusedFor", { name: owner }));
      }
    }
    const day = whenText(this.#day, ctx);
    const steps = kids.flatMap((kid) => {
      const step = kid.record?.followed?.step;
      if (step === undefined) return [];
      const name = kid.name;
      const owner = possessive(name, ctx);
      return html`<div class="kg-result kg-held">
        ${stepFailure(
          state,
          step,
          ctx,
          errorCode(step.error) === "unsettled"
            ? t("changeUnsettled")
            : t(step.lost === true ? "kgLostFor" : "kgUnknownFor", { name, owner, day }),
        )}
      </div>`;
    });
    const adds = this.#adds.map(
      ({ step, name, names }) =>
        html`<div class="kg-result kg-held">
          ${stepFailure(
            state,
            step,
            ctx,
            t(failedKey(step.error, ADD_FAILED), { who: name, names: listOf(names, ctx) }),
          )}
        </div>`,
    );
    // A child the sheet does not draw the series of has its delete said here.
    const deletes = kids.flatMap((kid) => {
      const pending = ready(kid) ? undefined : this.#deletePending(kid, ctx);
      return pending === undefined
        ? []
        : [html`<div class="kg-result kg-delete-result">${pending}</div>`];
    });
    return html`${lines.length > 0 ? html`<div class="kg-result"><p>${lines.join(" ")}</p></div>` : nothing}${steps}${adds}${deletes}`;
  }

  // A result that comes while the sheet is open closes it only where that loses nothing written.
  #nothingUntried(ctx: ViewContext): boolean {
    return !this.#kids(ctx).some((kid) => ready(kid) && kid.changed && !kid.record);
  }

  // A child's day as the sheet keeps it, in `status`, with what is written for it now.
  #recordOf(kid: Ready, status: RecordStatus, more: Partial<PlanRecord> = {}): PlanRecord {
    return {
      child: kid.child,
      entry: kid.item.entry,
      day: this.#day,
      values: kid.values,
      scope: kid.scope,
      status,
      progress: undefined,
      hidden: false,
      lost: false,
      lock: undefined,
      touch: touchOf(kid, this.#day),
      ...more,
    };
  }

  // A save surely not done is kept with its day as its failure says, offered again.
  #failed(kid: Ready, error: unknown): void {
    const record = failedRecord(this.#recordOf(kid, "notSent"), error);
    if (record.status === "outside" || record.lock === "closed") this.#host.refreshHours();
    this.#host.records.set(record);
  }

  // A child's day saved: what was kept of it, and of the series' days it covers, goes.
  #done(kid: Ready, request: PlanRequest): void {
    const { records } = this.#host;
    rememberSender(kid.child.child_id, kid.item.entry.entry_id);
    records.forget(this.#recordOf(kid, "saving"));
    if (request.repeat !== "never")
      records.deleteCovered(kid.child, this.#day, (other) =>
        seriesCovers(request.repeat, request.repeat_to, this.#day, other),
      );
    this.#saved.add(kid.child.child_id);
    this.#finished.set(kid.child.child_id, {
      child: kid.child,
      name: kid.name,
      saved: { plan: planOf(request), data: kid.on.data },
    });
  }

  // Follows the changes that may have gone through, by what Aula Connect lists: a save found done
  // is marked saved; an add found done is the name added; a delete found done deletes the series.
  #follow(kids: readonly Kid[], ctx: ViewContext): void {
    const { state } = this.#host;
    // The card showing the days follows the saves kept with them: the sheet tells by their steps.
    const saved = this.#last.flatMap((kid) => {
      const followed = kid.record?.followed;
      return kid.on !== undefined && followed?.step.done === true
        ? [{ kid, on: kid.on, request: followed.request }]
        : [];
    });
    for (const { kid, on, request } of saved) {
      this.#saved.add(kid.child.child_id);
      this.#finished.set(kid.child.child_id, {
        child: kid.child,
        name: kid.name,
        saved: { plan: planOf(request), data: on.data },
      });
    }
    if (saved.length > 0) this.#closeIfDone(ctx);
    // A name found added is taken in by its step, once, and may be named for the times when
    // they are saved again.
    for (const add of this.#adds) follow(state, add.step);
    this.#adds = this.#adds.filter((add) => !add.step.done);
    const deleting = this.#deleting;
    if (deleting === undefined) return;
    follow(state, deleting.step);
    const kid = kids.find((each) => each.child.child_id === deleting.id);
    if (deleting.step.done && kid) this.#deleted(kid, deleting.plan, deleting.step, ctx);
  }

  // The sheet says what was done once a change found done leaves nothing written untried and no
  // child's save failed; not while it renders.
  #closeIfDone(ctx: ViewContext, note?: string): void {
    void Promise.resolve().then(() => {
      if (
        this.#open &&
        !this.#saving &&
        this.#nothingUntried(ctx) &&
        !this.#kids(ctx).some((kid) => kid.record)
      )
        this.#showReceipt(note);
    });
  }

  // What was done stays in the sheet until the user closes it or changes the day again.
  #showReceipt(note: string | undefined): void {
    this.#receipt = { lines: [...this.#finished.values()], note };
    this.#finished.clear();
    // Changed again, the day starts from what Aula has now.
    this.#touched = {};
    this.#raw.clear();
    this.#withs.clear();
    this.#scopes.clear();
    this.#visited.clear();
    this.#clamped.clear();
    this.#step = undefined;
    this.#suggesting = undefined;
    this.#update();
    this.#focusLater("#kg-title");
  }

  // When the saves take effect, as one: the day, or the repeat from it; none where they differ.
  #when(requests: readonly PlanRequest[], ctx: ViewContext): string | undefined {
    const repeats = new Set(requests.map((request) => request.repeat));
    if (repeats.size !== 1) return undefined;
    const [repeat] = repeats;
    if (repeat === "never") return whenText(this.#day, ctx);
    const { t, language } = ctx;
    return t(repeat === "weekly" ? "kgEveryWeekdayFrom" : "kgEveryOtherWeekdayFrom", {
      weekday: formatWeekday(this.#day, language).toLocaleLowerCase(language),
      day: this.#day === ctx.today ? t("kgToday") : formatShortDate(this.#day, language),
    });
  }

  // Each child is sent once, one after the other, a new name who collects first, each with a key
  // of its own. A save surely not done is kept with its day, whether the sheet stays open or not;
  // one that may have been done is Aula Connect's to list, and the sheet follows it while open.
  // Nothing more is sent once the connection is down, as it could not be told whether it went.
  async #save(targets: readonly Ready[], ctx: ViewContext): Promise<void> {
    const { records, state } = this.#host;
    const { t } = ctx;
    const day = whenText(this.#day, ctx);
    const total = targets.length;
    const plans = targets.map((kid) => ({
      kid,
      request: requestOf(kid.values, kid.on.data, this.#day, kid.scope, kid.on.day.plan),
    }));
    const when = this.#when(
      plans.map(({ request }) => request),
      ctx,
    );
    this.#saving = true;
    this.#saved.clear();
    this.#finished.clear();
    this.#adds = [];
    this.#progress = plans.map(({ kid, request }) => ({
      child: kid.child,
      name: kid.name,
      state: "waiting",
      saved: { plan: planOf(request), data: kid.on.data },
    }));
    const progress = (kid: Ready, state: ReceiptLine["state"]): void => {
      this.#progress = this.#progress?.map((line) =>
        line.child.child_id === kid.child.child_id ? { ...line, state } : line,
      );
    };
    records.say(
      when === undefined
        ? t("kgSavingForShort", {
            names: listOf(
              targets.map((kid) => kid.name),
              ctx,
            ),
          })
        : t("kgSavingFor", {
            names: listOf(
              targets.map((kid) => kid.name),
              ctx,
            ),
            day: when,
          }),
    );
    const stop = (): void => {
      this.#saving = false;
      this.#progress = undefined;
      this.#update();
    };
    // What a child's day had kept gives way to what is saved now, of the day or of a series.
    for (const kid of targets) {
      if (kid.record) records.forget(kid.record);
      records.set(this.#recordOf(kid, "saving", { progress: { index: 0, total } }));
    }
    const names = new Map<string, { entry: string; name: string; kids: Ready[] }>();
    for (const kid of targets.filter((each) => this.#needsName(each))) {
      const name = kid.values.who.trim();
      const entry = kid.item.entry.entry_id;
      const key = `${entry}|${name.toLocaleLowerCase()}`;
      const found = names.get(key);
      if (found) found.kids.push(kid);
      else names.set(key, { entry, name, kids: [kid] });
    }
    // A change Aula answered with an error is read back by Aula Connect, and said done only so.
    const notes: string[] = [];
    for (const { entry, name, kids } of names.values()) {
      const pickupFor = listOf(
        kids.map((kid) => kid.name),
        ctx,
      );
      // The times wait for the name: where it is not added, none of them is sent.
      const stopped = (lost: boolean): void => {
        for (const kid of targets)
          records.set(this.#recordOf(kid, "notSent", { reason: "stopped", lost }));
      };
      const ids = kids.map((kid) => kid.child.child_id);
      const step: Step = { busy: false, error: undefined, done: false };
      const added = (): void => {
        const afterError = step.afterError === true;
        this.#added.push({ name, ids, names: kids.map((kid) => kid.name), afterError });
        if (afterError) notes.push(t("doneAfterError", { what: t("afterPickupAdded", { name }) }));
      };
      if (await attempt(state, step, (callWS) => addPickup(callWS, entry, ids, name), added))
        continue;
      stopped(failureOf(step.error).lost);
      this.#adds.push({ step, name, ids, names: kids.map((kid) => kid.name) });
      records.say(t(failedKey(step.error, ADD_FAILED), { who: name, names: pickupFor }));
      stop();
      return;
    }
    const saved: Ready[] = [];
    const failed: Ready[] = [];
    const open: Ready[] = [];
    let answeredWithError = false;
    const savedRequests: PlanRequest[] = [];
    for (const [index, { kid, request }] of plans.entries()) {
      if (!this.#host.online()) {
        for (const rest of targets.slice(index)) {
          records.set(this.#recordOf(rest, "notSent", { lost: true }));
          failed.push(rest);
        }
        break;
      }
      records.set(this.#recordOf(kid, "saving", { progress: { index: index + 1, total } }));
      progress(kid, "saving");
      this.#update();
      const step: Step = { busy: false, error: undefined, done: false };
      const done = await attempt(
        state,
        step,
        (callWS) => savePlan(callWS, kid.item.entry, request),
        () => undefined,
        { found: () => true },
      );
      if (done) {
        answeredWithError ||= step.afterError === true;
        this.#done(kid, request);
        progress(kid, undefined);
        saved.push(kid);
        savedRequests.push(request);
        continue;
      }
      records.forget(this.#recordOf(kid, "saving"));
      // A save held by another change is followed as one that may have gone through, offered
      // again once that change lets it go.
      if (unsure(step.error)) {
        records.set(this.#recordOf(kid, "unsure", { followed: { step, request } }));
        (clashed(step.error) ? failed : open).push(kid);
      } else {
        this.#failed(kid, step.error);
        failed.push(kid);
      }
    }
    this.#saving = false;
    this.#progress = undefined;
    this.#tried = false;
    const savedWhen = this.#when(savedRequests, ctx);
    const savedNames = listOf(
      saved.map((kid) => kid.name),
      ctx,
    );
    if (answeredWithError) notes.push(t("doneAfterError", { what: t("afterPlanSaved") }));
    const savedText = [
      savedWhen === undefined
        ? t("kgSavedForShort", { names: savedNames })
        : t("kgSavedFor", { names: savedNames, day: savedWhen }),
      ...notes,
    ].join(" ");
    if (saved.length > 0)
      records.saved(new Set(saved.map((kid) => recordKey(kid.child, this.#day))), savedText);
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
        saved.length > 0 ? savedText : notes.join(" "),
        said("kgNotSavedSay", failed),
        said("kgNotConfirmedSay", open),
      ]
        .filter(Boolean)
        .join(" "),
    );
    if (failed.length === 0 && open.length === 0 && this.#open) {
      this.#showReceipt(notes.length > 0 ? notes.join(" ") : undefined);
      return;
    }
    this.#touched = {};
    this.#raw.clear();
    this.#withs.clear();
    this.#update();
  }

  // A series deleted is settled wherever the sheet is; the sheet closes only where that loses
  // nothing written.
  #deleted(kid: Kid, plan: Plan, step: Step, ctx: ViewContext): void {
    deletedSeries(
      this.#host.records,
      { child: kid.child, plan, day: this.#day },
      step.afterError === true,
      ctx,
      kid.name,
    );
    this.#deleting = undefined;
    this.#finished.set(kid.child.child_id, { child: kid.child, name: kid.name });
    this.#closeIfDone(
      ctx,
      step.afterError === true
        ? ctx.t("doneAfterError", { what: ctx.t("afterRepeatDeleted") })
        : undefined,
    );
    this.#update();
  }

  // Sends the delete once, with a key of its own; one that may have gone through is followed.
  async #sendDelete(kid: Ready, deleting: Deleting, ctx: ViewContext): Promise<void> {
    const { plan, step } = deleting;
    step.busy = true;
    this.#update();
    const done = await attempt(
      this.#host.state,
      step,
      (callWS) => deletePlanRepeat(callWS, kid.item.entry, plan.id, this.#day),
      () => undefined,
      { found: () => true },
    );
    step.busy = false;
    if (done) {
      this.#deleted(kid, plan, step, ctx);
      return;
    }
    this.#host.records.say(
      ctx.t(failedKey(step.error, DELETE_FAILED), { name: possessive(kid.name, ctx) }),
    );
    this.#update();
  }

  // A delete of a child's series on its way or not confirmed, out of its step, with its Check again.
  #deletePending(kid: Kid, ctx: ViewContext): unknown {
    const deleting = this.#deleting;
    if (deleting?.id !== kid.child.child_id || deleting.open || !held(deleting.step))
      return undefined;
    const name = possessive(kid.name, ctx);
    if (deleting.step.busy)
      return html`<p class="window-note">${ctx.t("kgDeletingNow", { name })}</p>`;
    return stepFailure(
      this.#host.state,
      deleting.step,
      ctx,
      ctx.t(failedKey(deleting.step.error, DELETE_FAILED), { name }),
    );
  }

  // Deleting a series from the day is a step of its own, offered while nothing is written.
  #deleteStep(kid: Ready, deleting: Deleting, ctx: ViewContext): TemplateResult {
    const { t } = ctx;
    const { state } = this.#host;
    const { plan, step } = deleting;
    const name = possessive(kid.name, ctx);
    const day = formatWeekdayShortDate(this.#day, ctx.language);
    const online = this.#host.online();
    // A delete that may have gone through is kept, and followed, at its child's series choice;
    // one that did not go back to the repeat it was opened from.
    const back = (): void => {
      if (held(step)) {
        deleting.open = false;
        this.#step = undefined;
      } else this.#deleting = undefined;
      this.#update();
      this.#focusLater(".kg-scope .check-again button", ".kg-delete-open", ".kg-scope-open");
    };
    const note = !online ? t("kgWaitDelete") : undefined;
    const listed = concerning(state.waiting.list(), {
      commands: ["plan/delete_repeat"],
      children: [kid.child.child_id],
      about: (about) => covers(about, this.#day),
    });
    return html`<header class="detail-head kg-head">
        <button class="detail-back text-button" type="button" @click=${back}>
          ${icon("mdi:arrow-left")}<span>${t("kgBack")}</span>
        </button>
        <div class="detail-titles">
          <h2 id="kg-title" class="detail-title" tabindex="-1">${t("kgDeleteTitle")}</h2>
          <p class="detail-meta">${kid.name}, ${formatDay(this.#day, ctx.language)}</p>
        </div>
      </header>
      <p>${t("kgDeleteSays", { name, day, line: planLine(plan, kid.on.data, this.#day, ctx) })}</p>
      <p class="window-note">${t("kgCannotUndo")}</p>
      ${step.busy ? html`<p class="window-note">${t("kgDeletingNow", { name })}</p>` : nothing}
      ${
        step.error === undefined
          ? nothing
          : stepFailure(state, step, ctx, t(failedKey(step.error, DELETE_FAILED), { name }))
      }
      ${listedNotes(state, listed, ctx, step)}
      ${note ? html`<p class="window-note" id="kg-delete-note">${note}</p>` : nothing}
      ${
        unsure(step.error) ||
        listed.some((change) => change.status !== "sending" && !settled(change))
          ? windowWait(state, t, step)
          : nothing
      }
      <div class="window-actions">
        <button class="text-button" type="button" @click=${back}>
          ${t(anyGone([step]) ? "kgBack" : "cancel")}
        </button>
        <button
          class="filled-button danger kg-delete"
          type="button"
          ?disabled=${held(step)}
          aria-disabled=${note ? "true" : "false"}
          aria-describedby=${note ? "kg-delete-note" : nothing}
          @click=${() => {
            if (!note) void this.#sendDelete(kid, deleting, ctx);
          }}
        >
          ${t("kgDeleteFrom", { day })}
        </button>
      </div>`;
  }
}

// What a save of what is written for a child touches: the day, or the series from it.
function touchOf(kid: Ready, day: Day): DayTouch {
  const request = requestOf(kid.values, kid.on.data, day, kid.scope, kid.on.day.plan);
  return request.repeat === "never"
    ? { kind: "day", day: request.date }
    : { kind: "series", day: request.date, repeat: request.repeat, to: request.repeat_to };
}

// The name written as the one who collects a child, or "" where none is.
function writtenName(kid: Ready): string {
  return kid.values.type === "picked_up_by" ? kid.values.who.trim() : "";
}

// Whether a save that failed is held by a change Aula Connect lists: another change it clashes
// with, which it was surely not sent for, rather than one that may have gone through.
function clashed(error: unknown): boolean {
  return error instanceof ChangeFailed && error.held?.same === false;
}

/** What a change of the sheet says where it failed, by how. */
interface FailKeys {
  /** The answer was lost, so that it may have gone through. */
  readonly lost: TextKey;
  /** It may have gone through. */
  readonly unknown: TextKey;
  /** It was found not done. */
  readonly notDone: TextKey;
  /** The connection was down: it was not sent. */
  readonly offline: TextKey;
  /** Aula could not be reached: it was not sent. */
  readonly notSent: TextKey;
  /** Aula refused it. */
  readonly refused: TextKey;
}

// The words for how a change failed: may have gone, held by the same change, not sent, or refused.
function failedKey(error: unknown, keys: FailKeys): TextKey {
  const failure = failureOf(error);
  if (failure.code === "unsettled") return "changeUnsettled";
  if (failure.unsure) return failure.lost ? keys.lost : keys.unknown;
  if (failure.notWritten) return "changeNotWritten";
  if (failure.code === NOT_READY) return "changeNotReady";
  if (failure.code === FORGOTTEN) return "changeForgotten";
  if (failure.code === "not_done") return keys.notDone;
  if (failure.lost) return keys.offline;
  return failedStatus(failure) === "notSent" ? keys.notSent : keys.refused;
}

const ADD_FAILED: FailKeys = {
  lost: "kgPickupLost",
  unknown: "kgPickupUnknown",
  notDone: "kgPickupNotDone",
  offline: "kgPickupOffline",
  notSent: "kgPickupNotSent",
  refused: "kgPickupRefused",
};

const DELETE_FAILED: FailKeys = {
  lost: "kgDeleteLost",
  unknown: "kgDeleteUnknown",
  notDone: "kgDeleteNotDone",
  offline: "kgDeleteOffline",
  notSent: "kgDeleteNotSent",
  refused: "kgDeleteRefused",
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

// A field's own control has the focus where it is a problem.
function focusOf(field: string): string {
  return `#kg-${field}`;
}

/** Returns the text of a problem of the sheet, its times and days as the user reads them. */
export function problemText(problem: Problem, day: Day, ctx: ViewContext): string {
  const { values } = problem;
  const text: Record<string, string | number> = { ...values };
  if (typeof values.open === "string" && typeof values.close === "string") {
    text.open = clockText(values.open, ctx);
    text.close = clockText(values.close, ctx);
    text.day = formatWeekdayShortDate(day, ctx.language);
  }
  if (typeof values.name === "string") text.owner = possessive(values.name, ctx);
  if (typeof values.exit === "string") text.exit = ctx.t(EXIT_LABELS[values.exit as PlanType]);
  if (problem.key === "kgTimeFormat") text.example = clockText("14:30", ctx);
  if (problem.key === "kgEndBefore" || problem.key === "kgEndFar")
    text.day = formatWeekdayShortDate(String(values.day), ctx.language);
  return ctx.t(problem.key, text);
}
