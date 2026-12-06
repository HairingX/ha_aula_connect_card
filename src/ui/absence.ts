/**
 * Fravær in one card: reporting a child sick and registering a vacation, the vacation requests
 * awaiting an answer, who is away from today on, and the requests answered.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";
import { ref } from "lit/directives/ref.js";

import { undoSick } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { capitalize, formatDay } from "../core/dates.ts";
import { ABSENCE_ICON } from "../config/family.ts";
import { answeredAway, vacationGroups } from "../model/absence.ts";
import { allowing, senderOf, type FamilyChild } from "../model/family.ts";
import type { CardState } from "./card.ts";
import { apiErrors, icon, label, loading, minis } from "./primitives.ts";
import { undoable, type SickOptions, type SickWindow } from "./sick.ts";
import {
  held,
  run,
  stepAfterError,
  stepFailure,
  whileOnline,
  windowWait,
  WINDOW_WAIT,
  waitNote,
  type Step,
} from "./outcome.ts";
import { openAddVacation, vacationRow, type VacationCardParts } from "./vacation.ts";
import type { ChildVacations } from "./vacation.ts";
import { requestRow } from "./vacation-requests.ts";
import { head, modal } from "./window.ts";

// The button that took the report back is gone with its step, which leaves the focus nowhere; the
// one that closes the window has it once it is on the page. One function for every render, so that
// it is called only when the button is new.
function focusDone(button: Element | undefined): void {
  if (!(button instanceof HTMLElement)) return;
  setTimeout(() => {
    button.focus();
  }, 0);
}

/**
 * Opens the window that takes a child's sick report of today back, with its one button; `key` is
 * the opening button's `data-detail`.
 */
export function openUndoSick(
  state: CardState,
  family: FamilyChild,
  key: string,
  sender: string | undefined,
): void {
  const step: Step = { busy: false, error: undefined, done: false };
  const entry = senderOf(family, sender, "sick_reports");
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const go = whileOnline(state, WINDOW_WAIT);
    const name = state.face(family.child).name;
    const day = capitalize(formatDay(ctx.today, ctx.language), ctx.language);
    const top = head(t("undoReport"), [name, day], [], ctx, close);
    if (step.done)
      return modal(
        html`${top}
          <p class="done-line">${icon("mdi:check-circle-outline")}<span>${t("undone")}</span></p>
          ${stepAfterError(step, t("afterSickUndone"), t)}
          <div class="window-actions">
            <button class="filled-button" type="button" @click=${close} ${ref(focusDone)}>
              ${t("close2")}
            </button>
          </div>`,
        close,
      );
    return modal(
      html`${top}
        <p class="info-line">${icon("mdi:thermometer")}<span>${t("sickDone", { name })}</span></p>
        ${stepFailure(state, step, t)} ${windowWait(state, t, step)}
        <div class="window-actions">
          <button class="text-button" type="button" @click=${close}>${t("cancel")}</button>
          <button
            class="filled-button"
            type="button"
            ?disabled=${held(step)}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              run(
                state,
                step,
                () => undoSick(state.callWS, entry),
                () => undefined,
              );
            })}
          >
            ${step.busy ? t("sending") : t("undoReport")}
          </button>
        </div>`,
      close,
    );
  });
}

function sickRow(
  family: FamilyChild,
  ctx: ViewContext,
  state: CardState,
  sender: string | undefined,
): TemplateResult {
  const go = whileOnline(state);
  const { t } = ctx;
  const face = state.face(family.child);
  const since = family.today?.sick.since;
  const key = `sick-undo|${String(family.child.child_id)}`;
  const canUndo = undoable(family);
  return html`<li class="family-row">
    ${minis([face], ctx, "family-faces")}
    <span class="family-text">
      <span class="family-title">${t("sickDone", { name: face.name })}</span>
      <span class="family-sub"
        >${
          since && since < ctx.today
            ? t("sickSince", { day: formatDay(since, ctx.language) })
            : capitalize(formatDay(ctx.today, ctx.language), ctx.language)
        }</span
      >
    </span>
    ${
      canUndo
        ? html`<button
            class="text-button"
            type="button"
            aria-haspopup="dialog"
            data-detail=${key}
            aria-disabled=${go.disabled}
            aria-describedby=${go.describedBy}
            @click=${go.click(() => {
              openUndoSick(state, family, key, sender);
            })}
          >
            ${t("undoShort")}
          </button>`
        : label(html`${icon("mdi:thermometer")}${t("sickToday")}`, "warning")
    }
  </li>`;
}

/**
 * Renders the Fravær card: the buttons that report a child sick and register a vacation, the
 * requests awaiting an answer, the children reported sick today and the vacations from today on,
 * and the requests answered, folded.
 */
export function renderAbsence(
  children: readonly ChildVacations[],
  ctx: ViewContext,
  state: CardState,
  parts: VacationCardParts,
  sick: SickOptions,
  sickWindow: SickWindow,
): TemplateResult {
  const go = whileOnline(state);
  const { t } = ctx;
  const { changed, answered } = parts;
  const families = children.map(({ family }) => family);
  const offered = families.map((family) => ({ family, ...sick }));
  sickWindow.show(offered);
  const reports = families.some(
    (family) =>
      allowing(family, "sick_reports").length > 0 || allowing(family, "messages").length > 0,
  );
  const allowed = children.filter(({ entry }) => entry.allowed.includes("vacations"));
  const waiting = children.some(({ load }) => load.data === undefined && load.error === undefined);
  const groups = vacationGroups(
    children.map(({ family, entry, load, answers }) => ({
      child: family.child,
      entry,
      data: load.data && [...load.data, ...answeredAway(answers, load.data)],
    })),
    ctx.today,
  );
  const ill = families.filter((family) => family.today?.sick.today === true);
  const failed = children.flatMap(({ load }) =>
    load.error !== undefined && load.data === undefined ? [load.error] : [],
  );
  const errors = [...parts.requestErrors, ...failed];
  const missing = parts.requests.filter((group) => group.missing);
  const answeredGroups = parts.requests.filter((group) => !group.missing);
  const away = ill.length + groups.length;
  return html`<section class="family-card" aria-label=${t("navAbsence")}>
    <h2 class="block-head">${icon(ABSENCE_ICON)}<span>${t("navAbsence")}</span></h2>
    ${reports || allowed.length > 0 ? waitNote(state, t) : nothing}
    <div class="absence-actions">
      ${
        reports
          ? html`<button
              class="filled-button"
              type="button"
              aria-haspopup="dialog"
              data-detail="sick"
              aria-disabled=${go.disabled}
              aria-describedby=${go.describedBy}
              @click=${go.click(() => {
                sickWindow.open(offered);
              })}
            >
              ${icon("mdi:thermometer")}<span>${t("reportSickTitle")}</span>
            </button>`
          : nothing
      }
      ${
        allowed.length > 0
          ? html`<button
              class="filled-button tonal"
              type="button"
              aria-haspopup="dialog"
              data-detail="vacation-add"
              aria-disabled=${go.disabled}
              aria-describedby=${go.describedBy}
              @click=${go.click(() => {
                openAddVacation(state, allowed, "vacation-add", changed);
              })}
            >
              ${icon("mdi:island")}<span>${t("addVacation")}</span>
            </button>`
          : nothing
      }
    </div>
    ${apiErrors(errors, t)}
    ${
      missing.length > 0
        ? html`<h3 class="family-head">${t("missingAnswer")}</h3>
            <ul class="family-rows">
              ${missing.map((group) => requestRow(group, ctx, state, answered, t("answerAction")))}
            </ul>`
        : nothing
    }
    <h3 class="family-head">${t("awayAhead")}</h3>
    ${
      away > 0
        ? html`<ul class="family-rows">
            ${ill.map((family) => sickRow(family, ctx, state, sick.sender))}
            ${groups.map((group) => vacationRow(group, ctx, state, changed))}
          </ul>`
        : waiting
          ? loading(t)
          : html`<p class="empty-line">
              ${icon("mdi:calendar-check-outline")}<span>${t("noAbsence")}</span>
            </p>`
    }
    ${
      answeredGroups.length > 0
        ? html`<details class="family-fold">
            <summary>
              <span>${t("requestsAnswered", { n: answeredGroups.length })}</span
              >${icon("mdi:chevron-down", "chevron")}
            </summary>
            <ul class="family-rows">
              ${answeredGroups.map((group) => requestRow(group, ctx, state, answered))}
            </ul>
          </details>`
        : nothing
    }
  </section>`;
}
