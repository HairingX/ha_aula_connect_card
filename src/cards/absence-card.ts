/**
 * The Fravær card, `custom:aula-connect-absence-card`: reporting a child sick and registering a
 * vacation, the vacation requests awaiting an answer, who is away from today on, and the requests
 * answered.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { ActionConfig } from "../config/family.ts";
import type { WindowKind } from "../ui/address.ts";
import { renderAbsence } from "../ui/absence.ts";
import { sickOpening, sickOptions } from "../ui/sick.ts";
import { vacationOpening, type VacationCardParts } from "../ui/vacation.ts";
import { AulaConnectVacationCard, type ChildAbsence } from "./vacation-card.ts";

/** The Fravær card: the vacation card's, with reporting sick and who is ill. */
export class AulaConnectAbsenceCard extends AulaConnectVacationCard {
  protected override windows: readonly WindowKind[] = ["anmodning", "sygemeld", "ferie"];

  protected override present(
    children: readonly ChildAbsence[],
    parts: VacationCardParts,
    config: ActionConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const sick = sickOptions(config);
    this.follow((address) =>
      address.kind === "sygemeld"
        ? sickOpening(
            children.map(({ family }) => family),
            sick,
            this,
          )
        : vacationOpening(
            address,
            children,
            parts,
            children.some(({ requests }) => requests.loading),
            this,
          ),
    );
    return renderAbsence(children, ctx, this, parts, sick);
  }
}
