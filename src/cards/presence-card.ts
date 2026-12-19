/**
 * Coming and going, `custom:aula-connect-presence-card`: the children's coming and going, their absence
 * and who may collect them, each a tab of one card. Times shows the day that matters and the days
 * coming, and opens the sheet that changes them; Absence reports a child sick and registers a
 * vacation; Pickup people adds and deletes a name. The snackbar says how a save went on every tab.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import { selection } from "../core/selection.ts";
import type { PlansState, StoreSnapshot } from "../core/store.ts";
import type { Child, Day, DayRange, OpeningHours } from "../core/types.ts";
import { resolvePresenceConfig, type PresenceConfig } from "../config/family.ts";
import type { HoursOf } from "../model/child.ts";
import { familyView, sourceOf, type FamilyView } from "../model/family.ts";
import { dayHours } from "../model/hours.ts";
import { plansFor, type ChildPickup } from "../model/plans.ts";
import { nextSchoolDay } from "../model/presence.ts";
import { renderAbsence } from "../ui/absence.ts";
import { AbsenceReader } from "../ui/absence-reads.ts";
import { currentAddress, type WindowKind } from "../ui/address.ts";
import { AulaCard } from "../ui/card.ts";
import { renderPickup } from "../ui/pickup.ts";
import { padForSnackbar, placeRegion, settleFocus } from "../ui/presence-dom.ts";
import { checkListedChange } from "../ui/outcome.ts";
import { followSaves } from "../ui/plan-check.ts";
import {
  applyTheme,
  childTimes,
  hoursAround,
  nextShownDay,
  openDay,
  RecordsLink,
  renderTider,
  rowsFor,
  sheetHost,
  marksOf,
  placedDay,
  shownWeeks,
  snackbar,
  tiderShownDay,
  timesOver,
  type TiderView,
  type DayOf,
  type DayRow,
} from "../ui/presence.ts";
import type { PlanRecords } from "../ui/records.ts";
import type { SheetChild, SheetHost } from "../ui/sheet.ts";
import { SickWindow, renderSickCard, sickOpening, sickOptions } from "../ui/sick.ts";
import { base, blocks, details, family, presence } from "../ui/styles.ts";
import { renderVacations, vacationOpening } from "../ui/vacation.ts";

/** Coming and going's tabs, in Aula's order. */
type Tab = "times" | "absence" | "pickup";

const TAB_TEXT = { times: "kgTabTimes", absence: "kgTabAbsence", pickup: "kgTabPickup" } as const;

/** Coming and going. */
export class AulaConnectPresenceCard extends AulaCard<PresenceConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family + presence;
  protected override windows: readonly WindowKind[] = ["request", "sick", "vacation"];
  // Every child's times are read, as a child the children's bar hides is offered in the sheet.
  protected override followsSelection = false;
  protected override wantsToday = true;
  protected override wantsPlans = true;
  readonly #absence = new AbsenceReader(this.loads(), this.loads());
  readonly #sick = new SickWindow(this);
  readonly #hours = this.loads<OpeningHours>();
  #tab: Tab = "times";
  // The day chosen with the switch, and the date it was chosen on: a choice of another date goes.
  #chosen: { readonly day: Day; readonly on: Day } | undefined;
  #weeks = 1;
  // The first day Times shows, and the day it was shown on, from which nothing is gone by.
  #first: { readonly day: Day; readonly today: Day } | undefined;
  // The children Times shows, whose days alone bring a week beyond the next into sight.
  #own = new Set<number>();
  // The focus **Vis** asked for, once taken; and whether its row is still to come.
  #taken: PlanRecords["focus"];
  #focusWaits = false;
  #days = "";
  #theme = "";
  // Coming and going's memory is the connection's, and every card of it is told when it changes.
  readonly #link = new RecordsLink(() => {
    this.#syncDays();
    this.requestUpdate();
  });

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 4, min_rows: 3 };
  }

  protected override planDays = (): readonly DayRange[] => {
    const range = this.aula.snapshot?.range;
    if (!range || this.#first === undefined) return [];
    return shownWeeks(
      range,
      this.#first.day,
      this.#weeks,
      marksOf(this.#link.of(this.connection), this.#first.today, this.#own, this.waiting.list()),
    );
  };

  protected override resolve(raw: unknown): PresenceConfig {
    return resolvePresenceConfig(raw);
  }

  protected override view(snapshot: StoreSnapshot, config: PresenceConfig): FamilyView {
    return familyView(snapshot, config.children);
  }

  protected override idle(): void {
    super.idle();
    this.#chosen = undefined;
    this.#weeks = 1;
  }

  // A live region taken off the page with a window would say nothing more.
  protected override windowLeaving(): void {
    this.#link.records?.leave(this.renderRoot);
  }

  override disconnectedCallback(): void {
    this.#link.close();
    super.disconnectedCallback();
  }

  #tabs(config: PresenceConfig): Tab[] {
    return ["times", ...(config.sick || config.vacation ? (["absence"] as const) : []), "pickup"];
  }

  protected override content(
    view: FamilyView,
    config: PresenceConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const { t } = ctx;
    const records = this.#link.of(this.connection);
    // A save that may have gone through is followed wherever Coming and going's days are shown.
    followSaves(this, records, ctx, () => {
      this.#hours.refresh();
    });
    const tabs = this.#tabs(config);
    const address = currentAddress();
    if (address && this.windows.includes(address.kind) && tabs.includes("absence"))
      this.#tab = "absence";
    this.#take(view, records, ctx.today);
    if (!tabs.includes(this.#tab)) this.#tab = "times";
    const { hidden } = selection();
    const shown = view.children.filter((item) => !hidden.includes(item.child.child_id));
    const panel =
      this.#tab === "absence"
        ? this.#absenceTab(view, shown, config, ctx, records)
        : this.#tab === "pickup"
          ? this.#pickupTab(view, shown, ctx)
          : this.#timesTab(view, config, ctx, records);
    const select = (tab: Tab, focus: boolean): void => {
      this.#tab = tab;
      this.requestUpdate();
      if (focus)
        void this.updateComplete.then(() => {
          this.renderRoot.querySelector<HTMLElement>(`#kg-tab-${tab}`)?.focus();
        });
    };
    return html`<section class="family-card kg-card" aria-label=${t("navPresence")}>
      <div class="kg-tabs" role="tablist" aria-label=${t("navPresence")}>
        ${tabs.map(
          (tab, index) =>
            html`<button
              class="kg-tab"
              id=${`kg-tab-${tab}`}
              role="tab"
              type="button"
              aria-selected=${tab === this.#tab ? "true" : "false"}
              aria-controls=${tab === this.#tab ? `kg-panel-${tab}` : nothing}
              tabindex=${tab === this.#tab ? "0" : "-1"}
              @click=${() => {
                select(tab, false);
              }}
              @keydown=${(event: KeyboardEvent) => {
                const step =
                  event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : undefined;
                const to =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : step === undefined
                        ? undefined
                        : (index + step + tabs.length) % tabs.length;
                const next = to === undefined ? undefined : tabs[to];
                if (next === undefined) return;
                event.preventDefault();
                select(next, true);
              }}
            >
              ${t(TAB_TEXT[tab])}
            </button>`,
        )}
      </div>
      <div
        class="kg-panel"
        id=${`kg-panel-${this.#tab}`}
        role="tabpanel"
        aria-labelledby=${`kg-tab-${this.#tab}`}
      >
        ${panel}
      </div>
      ${this.#snackbar(records, ctx)}
    </section>`;
  }

  #snackbar(records: PlanRecords, ctx: ViewContext): unknown {
    return snackbar(records, ctx, {
      show: (record) => {
        this.#show(records, record);
      },
      name: (child) => this.face(child).name,
      settle: (at) => {
        settleFocus(this.renderRoot, [
          `[data-row="${String(at.childId)}|${at.day}"]`,
          `#kg-tab-${this.#tab}`,
        ]);
      },
    });
  }

  // **Vis** brings the first day not saved into sight on Times.
  #show(records: PlanRecords, record: DayOf): void {
    records.focus = { childId: record.childId, day: record.day };
    this.requestUpdate();
  }

  // A focus asked for, here or on another page, shows Times once, at the day on the switch where
  // it is one of its two, else among the days coming, unfolded.
  #take(view: FamilyView, records: PlanRecords, today: Day): void {
    const { focus } = records;
    if (!focus || focus === this.#taken) return;
    this.#taken = focus;
    this.#tab = "times";
    const rows = rowsFor(
      this.#items(view),
      this.aula.snapshot,
      records,
      today,
      [],
      this.#hoursOn(today),
    );
    if (focus.day === today || focus.day === nextShownDay(rows, today))
      this.#chosen = { day: focus.day, on: today };
    else if (!this.isOpen("kg-coming", true)) this.toggle("kg-coming", true);
  }

  // What each child's institution tells of its hours on a day, as far as it has been read.
  #hoursOn(today: Day): HoursOf {
    return (child, day) => {
      const { data } = hoursAround(this.#hours, this.callWS, child, day, today);
      return data && dayHours(data, day);
    };
  }

  #items(view: FamilyView): SheetChild[] {
    const { hidden } = selection();
    return view.children.map((item) => ({
      family: item,
      entry: item.child,
      hidden: hidden.includes(item.child.child_id),
    }));
  }

  // An open sheet reads the children as the card last rendered them, so that it shows a child's
  // day as it is now, such as a sick report taken back.
  #sheetItems: SheetChild[] = [];

  #sheetHost(
    view: FamilyView,
    config: PresenceConfig,
    records: PlanRecords,
    today: Day,
  ): SheetHost {
    this.#sheetItems = this.#items(view);
    const contacts = sourceOf(view.children, "contacts");
    const sick = sickOptions(config);
    return sheetHost({
      state: this,
      records,
      snapshot: () => this.aula.snapshot,
      children: () => this.#sheetItems,
      hours: this.#hours,
      contacts: () =>
        contacts && {
          entry: contacts,
          groups: () => this.feeds.get(this.connection, contacts.entry_id, "contact_groups"),
          retry: () => {
            this.feeds.retry(contacts.entry_id, "contact_groups");
          },
        },
      sick: () =>
        config.sick
          ? this.#sheetItems
              .filter((item) => !item.hidden)
              .map(({ family: child }) => ({ family: child, ...sick }))
          : undefined,
      sender: config.sender,
      root: () => this.renderRoot,
      today: () => today,
    });
  }

  #timesTab(
    view: FamilyView,
    config: PresenceConfig,
    ctx: ViewContext,
    records: PlanRecords,
  ): TemplateResult {
    const { t } = ctx;
    const host = this.#sheetHost(view, config, records, ctx.today);
    const items = this.#items(view);
    const shown = items.filter((item) => !item.hidden);
    const listed = this.waiting.list();
    const rows = rowsFor(
      items,
      this.aula.snapshot,
      records,
      ctx.today,
      listed,
      this.#hoursOn(ctx.today),
    );
    this.#own = new Set(items.map((item) => item.family.child.child_id));
    const marked = marksOf(records, ctx.today, this.#own, listed).length > 0;
    const snapshot = this.aula.snapshot;
    const states = shown.map((item) => snapshot && plansFor(snapshot, item.family.child));
    const failed = states.some((state) => state?.error !== undefined && state.data === undefined);
    const { focus } = records;
    // A day's rows are drawn once every child's times of it have come.
    this.#focusWaits =
      focus !== undefined && !failed && rows(focus.day).some((row) => row.on === undefined);
    if (shown.length === 0 && !marked) return html`<p class="window-note">${t("allHidden")}</p>`;
    const received = states.reduce<number | undefined>(
      (oldest, state) =>
        state?.received === undefined ? oldest : Math.min(oldest ?? state.received, state.received),
      undefined,
    );
    const flash = records.flash(Date.now());
    const chosen = this.#chosen;
    const tider: TiderView = {
      rows,
      host,
      chosenDay: chosen?.on === ctx.today ? chosen.day : undefined,
      choose: (day) => {
        this.#chosen = day === undefined ? undefined : { day, on: ctx.today };
        this.requestUpdate();
      },
      weeks: this.#weeks,
      unfold: (weeks) => {
        this.#weeks = weeks;
        this.#syncDays();
        this.requestUpdate();
      },
      failed,
      retry: () => {
        this.aula.store?.relist();
      },
      received,
      hours: (child, day) => hoursAround(this.#hours, this.callWS, child, day, ctx.today),
      own: this.#own,
    };
    const result = renderTider(tider, ctx, {
      records,
      online: snapshot?.online !== false,
      flash: flash?.keys ?? new Set(),
      open: (day, ids, key) => {
        openDay(host, day, ids, key);
      },
      check: (change) => {
        const day = placedDay(change.about, ctx.today);
        void checkListedChange(this, change, ctx).then(() => {
          // A row read back may be a line now, on a day that cannot be planned.
          settleFocus(this.renderRoot, [
            ...change.children.map((id) => `[data-row="${String(id)}|${String(day)}"]`),
            `#kg-tab-${this.#tab}`,
          ]);
        });
      },
      state: this,
    });
    this.#first = { day: nextSchoolDay(tiderShownDay(tider, ctx)), today: ctx.today };
    this.#syncDays();
    return result;
  }

  // The weeks of the days coming are read as they are unfolded, and those a day not saved is in.
  #syncDays(): void {
    const days = JSON.stringify(this.planDays());
    if (days === this.#days) return;
    this.#days = days;
    this.aula.configChanged();
  }

  #absenceTab(
    view: FamilyView,
    shown: FamilyView["children"],
    config: PresenceConfig,
    ctx: ViewContext,
    records: PlanRecords,
  ): TemplateResult {
    // A child reported sick may have its times of the coming days changed, as it stays home.
    const host = this.#sheetHost(view, config, records, ctx.today);
    const rows = rowsFor(
      this.#items(view),
      this.aula.snapshot,
      records,
      ctx.today,
      [],
      this.#hoursOn(ctx.today),
    );
    const sick = {
      ...sickOptions(config),
      times: (child: Child) => {
        const own = (day: Day): DayRow[] =>
          rows(day).filter((row) => row.item.family.child.child_id === child.child_id);
        const coming = nextShownDay(own, ctx.today);
        return timesOver(this, childTimes(rows, child, coming, ctx), (key) => {
          openDay(host, coming, [child.child_id], key);
        });
      },
    };
    if (!config.vacation) {
      this.follow(() => sickOpening(shown, sick, this.#sick));
      return renderSickCard({ ...view, children: shown }, ctx, this.#sick, sick);
    }
    const { children, parts } = this.#absence.read(shown, config.sender, this.callWS, ctx.today);
    this.follow((address) =>
      address.kind === "sick"
        ? config.sick
          ? sickOpening(shown, sick, this.#sick)
          : "addressTurnedOff"
        : vacationOpening(
            address,
            children,
            parts,
            children.some(({ requests }) => requests.loading),
            this,
          ),
    );
    return config.sick
      ? renderAbsence(children, ctx, this, parts, sick, this.#sick)
      : renderVacations(children, ctx, this, parts);
  }

  #pickupTab(view: FamilyView, shown: FamilyView["children"], ctx: ViewContext): TemplateResult {
    const states = (): { child: Child; state: PlansState | undefined }[] => {
      const snapshot = this.aula.snapshot;
      return shown.map(({ child }) => ({ child, state: snapshot && plansFor(snapshot, child) }));
    };
    // A name is changed through the entry it is read through, whose ids and custody it has.
    const now = (): ChildPickup[] =>
      states().map(({ child, state }) => ({ child, entry: child, data: state?.data }));
    const errors = states().flatMap(({ state }) =>
      state?.error === undefined || state.data !== undefined ? [] : [state.error],
    );
    return renderPickup(
      now,
      view.children.map((item) => item.child),
      errors,
      ctx,
      this,
    );
  }

  protected override rendered(): void {
    this.#theme = applyTheme(this, this.#theme);
    const records = this.#link.records;
    if (!records) return;
    placeRegion(records, this.renderRoot);
    padForSnackbar(this.renderRoot);
    const { focus } = records;
    if (!focus) return;
    const row = this.renderRoot.querySelector<HTMLElement>(
      `[data-row="${String(focus.childId)}|${focus.day}"]`,
    );
    // A row still to come is waited for; one Times does not draw is given up.
    if (!row && this.#focusWaits) return;
    records.focus = undefined;
    row?.scrollIntoView({ block: "center" });
    row?.focus();
  }

  protected override emptySize(): number {
    return 3 + 5;
  }
}
