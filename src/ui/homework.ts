/**
 * A day's homework, wherever it is shown: ticked done by a tap, and once done one line saying what
 * it was, which a tap takes back. Nothing of a tick goes to Aula, and every user may tick.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { tickTask } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { Child } from "../core/types.ts";
import { oneLine, type NoteView } from "../model/notes.ts";
import type { CardState } from "./card.ts";
import { aula } from "./primitives.ts";
import { tickGo, tickMark, tickTap, type Tick } from "./ticks.ts";

/**
 * Returns the tick of a child's homework on its day, in the list whose note `wait` names, unique on
 * the page.
 */
export function homeworkTick(
  child: Child,
  day: string,
  task: NoteView,
  state: CardState,
  wait: string,
): Tick {
  const { note } = task;
  return {
    key: `task|${child.entry_id}|${String(child.child_id)}|${day}|${String(note.id)}`,
    done: note.done,
    send: (done) => tickTask(state.callWS, child.entry_id, child.child_id, note.id, day, done),
    wait,
  };
}

/** Returns the button that ticks homework done. */
export function homeworkTickButton(
  task: NoteView,
  tick: Tick,
  ctx: ViewContext,
  state: CardState,
): TemplateResult {
  const what = task.subject?.name ?? task.title ?? oneLine(task.text);
  return html`<button
    class="nx-task-tick"
    type="button"
    aria-pressed="false"
    aria-label=${ctx.t("taskDoneLabel", { what })}
    aria-disabled=${tickGo(state, tick).disabled}
    aria-describedby=${tickGo(state, tick).describedBy}
    data-tick=${tick.key}
    @click=${tickTap(state, tick, ctx)}
  >
    ${tickMark(false)}
  </button>`;
}

/**
 * Returns homework done as one line saying what it was, which a tap takes back, after `lead`, such
 * as whose it is.
 */
export function homeworkDoneLine(
  task: NoteView,
  tick: Tick,
  ctx: ViewContext,
  state: CardState,
  lead: unknown = nothing,
): TemplateResult {
  const rest = [task.title, oneLine(task.text)].filter((part) => part !== undefined && part !== "");
  const subject = task.subject?.name;
  return html`<li class="nx-done-line">
    ${lead}
    <button
      class="nx-done-tick"
      type="button"
      aria-pressed="true"
      aria-disabled=${tickGo(state, tick).disabled}
      aria-describedby=${tickGo(state, tick).describedBy}
      data-tick=${tick.key}
      @click=${tickTap(state, tick, ctx)}
    >
      ${tickMark(true)}<span class="nx-done-text"
        >${subject ? html`<strong>${aula(subject, ctx)}</strong>` : nothing}${subject && rest.length > 0 ? " · " : ""}${
          subject || rest.length > 0 ? aula(rest.join(" · "), ctx) : ctx.t("homework")
        }</span
      >
    </button>
  </li>`;
}
