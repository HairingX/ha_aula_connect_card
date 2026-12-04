/**
 * The Fravær card, `custom:aula-connect-absence-card`: reporting a child sick and registering a
 * vacation, the vacation requests awaiting an answer, who is away from today on, and the requests
 * answered.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import { resolveActionConfig, type ActionConfig } from "../config/family.ts";
import { familyView, type FamilyView } from "../model/family.ts";
import { renderAbsence } from "../ui/absence.ts";
import { AbsenceReader } from "../ui/absence-reads.ts";
import { AulaCard } from "../ui/card.ts";
import { SickWindow, sickOpening, sickOptions } from "../ui/sick.ts";
import { base, blocks, details, family } from "../ui/styles.ts";
import { vacationOpening } from "../ui/vacation.ts";

/** The Fravær card. */
export class AulaConnectAbsenceCard extends AulaCard<ActionConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = ["anmodning", "sygemeld", "ferie"] as const;
  readonly #absence = new AbsenceReader(this.loads(), this.loads());
  readonly #sick = new SickWindow(this);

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
    const sick = sickOptions(config);
    this.follow((address) =>
      address.kind === "sygemeld"
        ? sickOpening(
            children.map(({ family }) => family),
            sick,
            this.#sick,
          )
        : vacationOpening(
            address,
            children,
            parts,
            children.some(({ requests }) => requests.loading),
            this,
          ),
    );
    return renderAbsence(children, ctx, this, parts, sick, this.#sick);
  }

  protected override emptySize(): number {
    return 3;
  }
}
