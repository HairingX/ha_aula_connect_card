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
import { detailView, type DetailTarget, type EventLoad } from "../model/details.ts";
import { extraWeeks, findInWeeks, weekCardView, type WeekCardView } from "../model/week-view.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { openChoices, openEventById, type Choice } from "../ui/event-window.ts";
import { Loads } from "../ui/loads.ts";
import { base, blocks, details, familyRows, hoursStyles, weekStyles } from "../ui/styles.ts";
import { renderWeek, type WeekBrowser } from "../ui/week.ts";

const NO_LOAD: EventLoad = { details: undefined, loading: false, error: undefined };

/** The week card. */
export class AulaConnectWeekCard
  extends AulaCard<WeekCardConfig, WeekCardView>
  implements WeekBrowser
{
  /** The card's styles. */
  static override styles = base + blocks + details + weekStyles + familyRows + hoursStyles;
  protected override windows = [["begivenhed", 0]] as const;
  protected override browsesWeeks = true;

  /** Opens a lesson's or an event's window, the page's address naming it by its id. */
  override showDetail(target: DetailTarget, key: string): void {
    const id = target.kind === "event" ? target.event.id : target.row.block.lesson.id;
    super.showDetail(target, key, { kind: "begivenhed", ids: [String(id)] });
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
    return weekCardView(snapshot, config, ctx, hold, this.weekOffset());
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

  // A lesson the page's address names is found in the weeks shown, once they have come; an event is
  // read by its id, also beyond them, and what else they give with an id Aula has no event by is
  // found in them.
  #follow(view: WeekCardView): void {
    this.follow((address) => {
      const [id = ""] = address.ids;
      const found = view.children.map((item) => ({
        child: item.child,
        target: findInWeeks(item, id),
      }));
      if (found.some((item) => item.target === "loading")) return "wait";
      const choices = (lessons: boolean): Choice[] =>
        found.flatMap(({ child, target }) =>
          target === undefined || target === "loading" || (target.kind === "lesson") !== lessons
            ? []
            : [{ child, detail: (zone: string) => detailView(target, NO_LOAD, zone) }],
        );
      const key = `address|${id}`;
      const listed = this.listedChildren();
      const [first] = listed;
      const asked = Number(id);
      const shown = choices(true);
      if (shown.length === 0 && first && /^\d+$/.test(id) && Number.isSafeInteger(asked)) {
        return () => {
          openEventById(this, first.entry_id, asked, listed, key, address);
        };
      }
      if (shown.length === 0) shown.push(...choices(false));
      if (shown.length === 0) return "addressGone";
      return () => {
        openChoices(this, key, address, shown);
      };
    });
  }

  protected override emptySize(config: WeekCardConfig | undefined): number {
    return 3 + 7 * (config?.weeks ?? 2);
  }
}
