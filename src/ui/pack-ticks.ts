/**
 * What a child brings on a day, wherever it is shown: a row for each subject, each thing ticked as
 * it is packed, and a thing that holds something, says something or was changed opening its window
 * by a button of its own. Nothing of a tick goes to Aula, and every user may tick.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { tickPacked } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { Child, PackItem } from "../core/types.ts";
import type { PackRow } from "../model/pack.ts";
import type { SubjectLabel } from "../model/subjects.ts";
import { packIcon, thingKey } from "../model/things.ts";
import { subjectColor } from "./blocks.ts";
import type { CardState } from "./card.ts";
import type { PackScope } from "./pack.ts";
import { aula, icon } from "./primitives.ts";
import { thingMore } from "./things.ts";
import { isTicked, tickErrors, tickGo, tickMark, tickTap, type Tick } from "./ticks.ts";

/**
 * Returns the tick of a thing a child brings on a day, in the list whose note `wait` names, unique
 * on the page.
 */
export function packTick(
  child: Child,
  day: string,
  thing: PackItem,
  state: CardState,
  wait: string,
): Tick {
  return {
    key: `pack|${child.entry_id}|${String(child.child_id)}|${day}|${thingKey(thing.name)}`,
    done: thing.packed,
    send: (done) => tickPacked(state.callWS, child.entry_id, child.child_id, day, thing.name, done),
    wait,
  };
}

/** Returns the ticks of a day's things, in the order of its rows, as shown by `prefix`'s list. */
export function packTicks(scope: PackScope, rows: readonly PackRow[], prefix: string): Tick[] {
  const { child, content, state } = scope;
  return rows.flatMap((row) =>
    row.items.map((thing) => packTick(child, content.view.day, thing, state, waitOf(prefix))),
  );
}

// The note a list of a day's things waits by, named by the prefix that keeps its windows.
function waitOf(prefix: string): string {
  return `wait|${prefix}`;
}

function chip(
  thing: PackItem,
  subject: SubjectLabel | undefined,
  tick: Tick,
  scope: PackScope,
  key: string,
  ctx: ViewContext,
): TemplateResult {
  const { state } = scope;
  const ticked = isTicked(state, tick);
  return html`<li
    class="nx-chip ${ticked ? "is-packed" : ""} ${thing.contents.length > 0 ? "is-bag" : ""}"
    style=${subject ? subjectColor(subject) : ""}
  >
    <button
      class="nx-chip-tick"
      type="button"
      aria-pressed=${ticked ? "true" : "false"}
      aria-disabled=${tickGo(state, tick).disabled}
      aria-describedby=${tickGo(state, tick).describedBy}
      data-tick=${tick.key}
      @click=${tickTap(state, tick, ctx)}
    >
      ${tickMark(ticked)}${icon(packIcon(thing.name, thing.icon), "nx-chip-icon")}<span
        class="nx-chip-text"
        ><span class="nx-chip-name">${aula(thing.name, ctx)}</span>${
          thing.contents.length > 0
            ? html`<span class="nx-chip-holds"
                >${aula(thing.contents.map((held) => held.name).join(" · "), ctx)}</span
              >`
            : nothing
        }</span
      >
    </button>
    ${thingMore(thing, scope, key, "nx-chip-more", ctx, false)}
  </li>`;
}

/**
 * Returns a day's things in rows, each named by its subject or as the day's, every thing ticked as
 * it is packed, and what a tick of them was not kept with. A thing's window is kept by `prefix`
 * and its name.
 */
export function packRowsView(
  scope: PackScope,
  rows: readonly PackRow[],
  prefix: string,
  ctx: ViewContext,
): TemplateResult {
  const { child, content, state } = scope;
  const ticked = rows.map((row) => ({
    row,
    things: row.items.map((thing) => ({
      thing,
      tick: packTick(child, content.view.day, thing, state, waitOf(prefix)),
    })),
  }));
  return html`${ticked.map(
    ({ row, things }) =>
      html`<div class="nx-pack-row" style=${row.subject ? subjectColor(row.subject) : ""}>
        <span class="nx-pack-for"
          >${row.subject ? aula(row.subject.name, ctx) : ctx.t("packDay")}</span
        >
        <ul class="nx-chips">
          ${things.map(({ thing, tick }) =>
            chip(thing, row.subject, tick, scope, `${prefix}|${thing.name}`, ctx),
          )}
        </ul>
      </div>`,
  )}
  ${tickErrors(
    state,
    ticked.flatMap(({ things }) => things.map(({ tick }) => tick)),
    ctx,
  )}`;
}
