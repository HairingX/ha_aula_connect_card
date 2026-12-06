/**
 * A family's vacations and vacation requests, as a card reads them for itself: each child's
 * through the entry acted from, the requests again when the number awaiting an answer changes, and
 * both again each day, as a wall screen stays for days.
 *
 * @packageDocumentation
 */

import { fetchVacationRequests, fetchVacations } from "../core/api.ts";
import type { CallWS, Child, Day, Vacation, VacationRequest } from "../core/types.ts";
import { requestGroups } from "../model/absence.ts";
import { senderOf, type FamilyChild } from "../model/family.ts";
import type { Load, Loads } from "./loads.ts";
import type { ChildVacations, VacationCardParts } from "./vacation.ts";

/** A child as a card has it: the child, its entries and its day. */
export type AbsenceChild = Pick<FamilyChild, "child" | "entries" | "today">;

/** A child's vacations, and its vacation requests with the entry they are asked from. */
export interface ChildAbsence<C extends AbsenceChild = FamilyChild> extends Omit<
  ChildVacations,
  "family"
> {
  /** The child, with its entries and day. */
  readonly family: C;
  /** The entry the requests are asked from. */
  readonly asked: Child;
  /** The requests, as they stand. */
  readonly requests: Load<VacationRequest[]>;
}

/** The children's vacations and requests as they stand, and what the cards' windows are given. */
export interface AbsenceRead<C extends AbsenceChild> {
  /** Each child's, in the order given. */
  readonly children: readonly ChildAbsence<C>[];
  /** The requests grouped, why they could not be had, and what a change asks again. */
  readonly parts: VacationCardParts;
}

/** Reads a family's vacations and vacation requests into answers kept by the card. */
export class AbsenceReader {
  readonly #vacations: Loads<Vacation[]>;
  readonly #requests: Loads<VacationRequest[]>;
  readonly #read: (child: Child, vacations: Vacation[]) => void;

  /** Keeps the answers in `vacations` and `requests`, and tells `read` each child's vacations read. */
  constructor(
    vacations: Loads<Vacation[]>,
    requests: Loads<VacationRequest[]>,
    read: (child: Child, vacations: Vacation[]) => void,
  ) {
    this.#vacations = vacations;
    this.#requests = requests;
    this.#read = read;
  }

  /** Returns each child's vacations and requests as they stand, asking for what is due. */
  read<C extends AbsenceChild>(
    items: readonly C[],
    sender: string | undefined,
    callWS: CallWS,
    today: Day,
  ): AbsenceRead<C> {
    const children = items.map((item): ChildAbsence<C> => {
      const id = String(item.child.child_id);
      const asked = senderOf(item, sender, "vacation_requests");
      const pending = item.today?.vacation_requests_pending ?? 0;
      const requests = this.#requests.get(
        `${asked.entry_id}|${id}`,
        `${String(pending)}|${today}`,
        () => fetchVacationRequests(callWS, asked),
      );
      const entry = senderOf(item, sender, "vacations");
      const load = this.#vacations.get(`${entry.entry_id}|${id}`, today, async () => {
        const vacations = await fetchVacations(callWS, entry);
        this.#read(entry, vacations);
        return vacations;
      });
      return { family: item, entry, load, answers: requests.data ?? [], asked, requests };
    });
    return {
      children,
      parts: {
        requests: requestGroups(
          children.map(({ family, asked, requests }) => ({
            child: family.child,
            entry: asked,
            data: requests.data,
          })),
          today,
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
      },
    };
  }
}
