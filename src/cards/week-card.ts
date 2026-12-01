/**
 * The week card, `custom:aula-connect-week-card`: each child's weeks day by day, for planning.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import { fetchOpeningHours } from "../core/api.ts";
import type { DayRange, HomeAssistant, OpeningHours } from "../core/types.ts";
import type { ConfigForm } from "../config/form.ts";
import {
  resolveWeekConfig,
  WEEK_CARD,
  weekConfigForm,
  type WeekCardConfig,
} from "../config/week.ts";
import type { Hold } from "../model/child.ts";
import { hoursPeriod } from "../model/hours.ts";
import type { DetailTarget } from "../model/details.ts";
import {
  childOfRow,
  extraWeeks,
  findInWeeks,
  weekCardView,
  type WeekCardView,
} from "../model/week-view.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { Loads } from "../ui/loads.ts";
import { base, blocks, details, familyRows, hoursStyles, weekStyles } from "../ui/styles.ts";
import { renderWeek, type WeekBrowser } from "../ui/week.ts";

/** The week card. */
export class AulaConnectWeekCard
  extends AulaCard<WeekCardConfig, WeekCardView>
  implements WeekBrowser
{
  /** The card's styles. */
  static override styles = base + blocks + details + weekStyles + familyRows + hoursStyles;
  protected override windows = [["begivenhed", 0]] as const;
  protected override browsesWeeks = true;
  #view: WeekCardView | undefined;

  /** Opens a lesson's or an event's window, the page's address naming it by its child and id. */
  override showDetail(target: DetailTarget, key: string): void {
    const child =
      target.kind === "event" ? target.child : this.#view && childOfRow(this.#view, target.row);
    const id = target.kind === "event" ? target.event.id : target.row.block.lesson.id;
    super.showDetail(
      target,
      key,
      child && { kind: "begivenhed", ids: [String(child.child_id), String(id)] },
    );
  }
  readonly #hours = new Loads<OpeningHours>(() => {
    this.requestUpdate();
  });

  /** Shows the week before (-1) or after (1), or with 0 the weeks the card shows by itself. */
  browse(step: -1 | 0 | 1): void {
    this.browseTo(step === 0 ? 0 : this.weekOffset() + step);
  }

  protected override extraDays = (config: WeekCardConfig): DayRange | undefined => {
    const range = this.aula.snapshot?.range;
    return range && extraWeeks(range, config.weeks, this.weekOffset());
  };

  protected override idle(): void {
    super.idle();
    this.browseTo(0);
  }

  /** Returns the form of the visual editor. */
  static getConfigForm(): ConfigForm {
    return weekConfigForm();
  }

  /** Returns a configuration that works as it is: the defaults follow later versions. */
  static getStubConfig(hass?: HomeAssistant): Promise<{ type: string }> {
    return stub(WEEK_CARD, hass);
  }

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 12, min_rows: 6 };
  }

  protected override resolve(raw: unknown): WeekCardConfig {
    return resolveWeekConfig(raw);
  }

  protected override view(
    snapshot: StoreSnapshot,
    config: WeekCardConfig,
    ctx: ViewContext,
    hold: Hold,
  ): WeekCardView {
    this.#view = weekCardView(snapshot, config, ctx, hold, this.weekOffset());
    return this.#view;
  }

  protected override content(
    view: WeekCardView,
    _config: WeekCardConfig,
    ctx: ViewContext,
  ): TemplateResult {
    // A child's hours are read once a day, through the first of its entries, as every guardian's
    // login tells the same institution's hours.
    const { start, end } = hoursPeriod(ctx.today);
    const hours = new Map<number, OpeningHours>();
    for (const { child } of view.children) {
      const { data } = this.#hours.get(
        `${child.entry_id}|${String(child.child_id)}`,
        ctx.today,
        () => fetchOpeningHours(this.callWS, child, start, end),
      );
      if (data) hours.set(child.child_id, data);
    }
    this.#follow(view);
    return renderWeek(view, ctx, this, hours);
  }

  // A lesson or an event the page's address names opens once the weeks shown have come.
  #follow(view: WeekCardView): void {
    this.follow((address) => {
      const [child = "", id = ""] = address.ids;
      if (!this.listedChildren().some((item) => String(item.child_id) === child)) {
        return "addressChild";
      }
      const found = findInWeeks(view, Number(child), id);
      if (found === "loading") return "wait";
      if (found === undefined) return "addressGone";
      return () => {
        this.showDetail(found, `address|${id}`);
      };
    });
  }

  protected override emptySize(config: WeekCardConfig | undefined): number {
    return 3 + 7 * (config?.weeks ?? 2);
  }
}
