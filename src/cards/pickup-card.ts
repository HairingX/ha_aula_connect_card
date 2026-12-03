/**
 * The Henteansvarlige card, `custom:aula-connect-pickup-card`: who may collect each child, and the
 * windows that add and delete a name.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import { resolveActionConfig, type ActionConfig } from "../config/family.ts";
import { plansView, type PlansView } from "../model/plans.ts";
import { AulaCard } from "../ui/card.ts";
import { renderPickup } from "../ui/pickup.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The Henteansvarlige card. */
export class AulaConnectPickupCard extends AulaCard<ActionConfig, PlansView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override wantsPlans = true;

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 4, min_rows: 2 };
  }

  protected override resolve(raw: unknown): ActionConfig {
    return resolveActionConfig(raw);
  }

  protected override view(snapshot: StoreSnapshot, config: ActionConfig): PlansView {
    return plansView(snapshot, config.children, 0);
  }

  protected override content(
    view: PlansView,
    _config: ActionConfig,
    ctx: ViewContext,
  ): TemplateResult {
    // A name is changed through the entry it is read through, whose ids and custody it has.
    const children = view.children.map((item) => ({
      child: item.child,
      entry: item.child,
      data: item.plans?.data,
    }));
    const errors = view.children.flatMap((item) =>
      item.plans?.error === undefined || item.plans.data !== undefined ? [] : [item.plans.error],
    );
    return renderPickup(children, errors, ctx, this);
  }

  protected override emptySize(): number {
    return 3;
  }
}
