/**
 * The week card, `custom:aula-connect-week-card`: each child's weeks day by day, for planning.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import { fetchOpeningHours } from "../core/api.ts";
import type { DayRange, OpeningHours } from "../core/types.ts";
import { resolveWeekConfig, type WeekCardConfig } from "../config/week.ts";
import type { Hold } from "../model/child.ts";
import { hoursPeriod } from "../model/hours.ts";
import { detailView, type DetailTarget, type EventLoad } from "../model/details.ts";
import { extraWeeks, findInWeeks, weekCardView, type WeekCardView } from "../model/week-view.ts";
import { AulaCard } from "../ui/card.ts";
import { openChoices, openEvent, type Choice } from "../ui/event-window.ts";
import {
  base,
  blocks,
  details,
  family,
  familyRows,
  hoursStyles,
  weekStyles,
} from "../ui/styles.ts";
import { renderWeek, type WeekBrowser } from "../ui/week.ts";

const NO_LOAD: EventLoad = { details: undefined, loading: false, error: undefined };

/** The week card. */
export class AulaConnectWeekCard
  extends AulaCard<WeekCardConfig, WeekCardView>
  implements WeekBrowser
{
  /** The card's styles. */
  static override styles = base + blocks + details + weekStyles + familyRows + hoursStyles + family;
  protected override windows = ["event"] as const;
  protected override browsesWeeks = true;
  protected override wantsDays = true;

  /**
   * Opens a lesson's or an event's window, the page's address naming it by its id, and a repeating
   * event's by its occurrence too.
   */
  override showDetail(target: DetailTarget, key: string): void {
    const ids =
      target.kind === "event"
        ? [String(target.event.id), ...(target.event.occurrence ? [target.event.occurrence] : [])]
        : [String(target.row.block.lesson.id)];
    super.showDetail(target, key, { kind: "event", ids });
  }
  readonly #hours = this.loads<OpeningHours>();

  /** Shows the week before (-1) or after (1), or with 0 the weeks the card shows by itself. */
  browse(step: -1 | 0 | 1): void {
    this.browseTo(step === 0 ? 0 : this.weekOffset() + step);
  }

  protected override extraDays = (): DayRange | undefined => {
    const range = this.aula.snapshot?.range;
    return range && extraWeeks(range, 2, this.weekOffset());
  };

  protected override idle(): void {
    super.idle();
    this.browseTo(0);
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
  // read from Aula by its number, also beyond them, and anything else is found in them.
  #follow(view: WeekCardView): void {
    this.follow((address) => {
      const [id = "", occurrence = null] = address.ids;
      const found = view.children.map((item) => ({
        child: item.child,
        target: findInWeeks(item, id, occurrence),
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
        // An event the weeks show is shown as they have it while Aula is asked for the rest of it.
        const [inWeeks] = found.flatMap(({ child, target }) =>
          typeof target === "object" && target.kind === "event"
            ? [{ child, known: target.event }]
            : [],
        );
        return () => {
          openEvent(this, inWeeks?.child ?? first, asked, listed, key, {
            address,
            occurrence,
            ...inWeeks,
          });
        };
      }
      if (shown.length === 0) shown.push(...choices(false));
      if (shown.length === 0) return "addressGone";
      return () => {
        openChoices(this, key, address, shown);
      };
    });
  }

  protected override emptySize(): number {
    return 3 + 7 * 2;
  }
}
