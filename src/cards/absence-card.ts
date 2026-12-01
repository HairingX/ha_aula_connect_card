/**
 * The Fravær card, `custom:aula-connect-absence-card`: reporting a child sick and registering a
 * vacation, the vacation requests awaiting an answer, who is away from today on, and the requests
 * answered.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import { fetchVacationRequests, fetchVacations } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { HomeAssistant, Vacation, VacationRequest } from "../core/types.ts";
import {
  familyForm,
  resolveActionConfig,
  ABSENCE_CARD,
  type ActionConfig,
} from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { requestGroups } from "../model/absence.ts";
import { familyView, senderOf, type FamilyView } from "../model/family.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { Loads } from "../ui/loads.ts";
import { base, blocks, details, family } from "../ui/styles.ts";
import { renderAbsence } from "../ui/absence.ts";
import { sickOpening, sickOptions } from "../ui/sick.ts";
import { vacationOpening } from "../ui/vacation.ts";

/** The Fravær card. */
export class AulaConnectAbsenceCard extends AulaCard<ActionConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = [
    ["anmodning", 0],
    ["sygemeld", 0],
    ["ferie", 0],
  ] as const;
  readonly #vacations = new Loads<Vacation[]>(() => {
    this.requestUpdate();
  });
  readonly #requests = new Loads<VacationRequest[]>(() => {
    this.requestUpdate();
  });

  /** Returns the form of the visual editor. */
  static getConfigForm(): ConfigForm {
    return familyForm(ABSENCE_CARD);
  }

  /** Returns a configuration that works as it is: the defaults follow later versions. */
  static getStubConfig(hass?: HomeAssistant): Promise<{ type: string }> {
    return stub(ABSENCE_CARD, hass);
  }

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
    const children = view.children.map((item) => {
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

  protected override emptySize(): number {
    return 3;
  }
}
