/**
 * The Ferie/fri card, `custom:aula-connect-vacation-card`: the vacation requests awaiting an
 * answer, the vacations registered and not over yet, a vacation registered for the children chosen
 * or one deleted, and the requests answered; each change on its own tap and once confirmed.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import { fetchVacationRequests, fetchVacations } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { Child, Vacation, VacationRequest } from "../core/types.ts";
import { resolveActionConfig, type ActionConfig } from "../config/family.ts";
import { requestGroups } from "../model/absence.ts";
import { familyView, senderOf, type FamilyView } from "../model/family.ts";
import type { WindowKind } from "../ui/address.ts";
import { AulaCard } from "../ui/card.ts";
import type { Load } from "../ui/loads.ts";
import { base, blocks, details, family } from "../ui/styles.ts";
import {
  renderVacations,
  vacationOpening,
  type ChildVacations,
  type VacationCardParts,
} from "../ui/vacation.ts";

/** A child's vacations, and its vacation requests with the entry they are asked from. */
export interface ChildAbsence extends ChildVacations {
  /** The entry the requests are asked from. */
  readonly asked: Child;
  /** The requests, as they stand. */
  readonly requests: Load<VacationRequest[]>;
}

/** The vacation card. */
export class AulaConnectVacationCard extends AulaCard<ActionConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows: readonly WindowKind[] = ["anmodning", "ferie"];
  readonly #vacations = this.loads<Vacation[]>();
  readonly #requests = this.loads<VacationRequest[]>();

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
    const children = view.children.map((item): ChildAbsence => {
      const id = String(item.child.child_id);
      // The requests are read each day, and again when the number awaiting an answer changes;
      // the vacations each day, as a wall screen stays for days.
      const asked = senderOf(item, config.sender, "vacation_requests");
      const requests = this.#requests.get(
        `${asked.entry_id}|${id}`,
        `${String(item.today?.vacation_requests_pending)}|${ctx.today}`,
        () => fetchVacationRequests(this.callWS, asked),
      );
      const entry = senderOf(item, config.sender, "vacations");
      const load = this.#vacations.get(`${entry.entry_id}|${id}`, ctx.today, () =>
        fetchVacations(this.callWS, entry),
      );
      return { family: item, entry, load, answers: requests.data ?? [], asked, requests };
    });
    const parts = {
      requests: requestGroups(
        children.map(({ family, asked, requests }) => ({
          child: family.child,
          entry: asked,
          data: requests.data,
        })),
        ctx.today,
      ),
      requestErrors: children.flatMap(({ requests }) =>
        requests.error !== undefined && requests.data === undefined ? [requests.error] : [],
      ),
      changed: () => {
        this.#vacations.refresh();
      },
      answered: () => {
        this.#requests.refresh();
      },
    };
    return this.present(children, parts, config, ctx);
  }

  /** Renders the children's vacations and requests, and follows the windows the address names. */
  protected present(
    children: readonly ChildAbsence[],
    parts: VacationCardParts,
    _config: ActionConfig,
    ctx: ViewContext,
  ): TemplateResult {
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
