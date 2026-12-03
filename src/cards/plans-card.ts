/**
 * The Tider card, `custom:aula-connect-plans-card`: each child's coming and going a week at a
 * time, browsed from this week to a year ahead, and the window that plans a day.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { DayRange } from "../core/types.ts";
import { resolveActionConfig, type ActionConfig } from "../config/family.ts";
import { planOffset, plansView, planWeek, type PlansView } from "../model/plans.ts";
import { AulaCard } from "../ui/card.ts";
import { renderPlans, type PlanBrowser } from "../ui/plans.ts";
import { base, blocks, details, family, weekStyles } from "../ui/styles.ts";

/** The Tider card. */
export class AulaConnectPlansCard extends AulaCard<ActionConfig, PlansView> implements PlanBrowser {
  /** The card's styles. */
  static override styles = base + blocks + details + weekStyles + family;
  protected override browsesWeeks = true;
  protected override wantsPlans = true;

  /** Shows the week before (-1) or after (1), or with 0 this week. */
  browse(step: -1 | 0 | 1): void {
    this.browseTo(step === 0 ? 0 : planOffset(this.weekOffset() + step));
  }

  protected override planDays = (): DayRange | undefined => {
    const range = this.aula.snapshot?.range;
    return range && planWeek(range, planOffset(this.weekOffset()));
  };

  protected override idle(): void {
    super.idle();
    this.browseTo(0);
  }

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 4, min_rows: 3 };
  }

  protected override resolve(raw: unknown): ActionConfig {
    return resolveActionConfig(raw);
  }

  protected override view(snapshot: StoreSnapshot, config: ActionConfig): PlansView {
    return plansView(snapshot, config.children, this.weekOffset());
  }

  protected override content(
    view: PlansView,
    _config: ActionConfig,
    ctx: ViewContext,
  ): TemplateResult {
    return renderPlans(view, ctx, this);
  }

  protected override emptySize(): number {
    return 3 + 5;
  }
}
