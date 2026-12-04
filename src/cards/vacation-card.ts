/**
 * The Ferie/fri card, `custom:aula-connect-vacation-card`: the vacation requests awaiting an
 * answer, the vacations registered and not over yet, a vacation registered for the children chosen
 * or one deleted, and the requests answered; each change on its own tap and once confirmed.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import { resolveActionConfig, type ActionConfig } from "../config/family.ts";
import { familyView, type FamilyView } from "../model/family.ts";
import { AbsenceReader } from "../ui/absence-reads.ts";
import { AulaCard } from "../ui/card.ts";
import { base, blocks, details, family } from "../ui/styles.ts";
import { renderVacations, vacationOpening } from "../ui/vacation.ts";

/** The vacation card. */
export class AulaConnectVacationCard extends AulaCard<ActionConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = ["anmodning", "ferie"] as const;
  readonly #absence = new AbsenceReader(this.loads(), this.loads());

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 4, min_rows: 2 };
  }

  protected override wantsToday = true;

  protected override resolve(raw: unknown): ActionConfig {
    return resolveActionConfig(raw);
  }

  protected override view(snapshot: StoreSnapshot, config: ActionConfig): FamilyView {
    return familyView(snapshot, config.children);
  }

  protected override content(
    view: FamilyView,
    config: ActionConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const { children, parts } = this.#absence.read(
      view.children,
      config.sender,
      this.callWS,
      ctx.today,
    );
    this.follow((address) =>
      vacationOpening(
        address,
        children,
        parts,
        children.some(({ requests }) => requests.loading),
        this,
      ),
    );
    return renderVacations(children, ctx, this, parts);
  }

  protected override emptySize(): number {
    return 3;
  }
}
