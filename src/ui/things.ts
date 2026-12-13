/**
 * A thing to bring, marked where a change made it what it is: a tap on one that holds something,
 * says something or was changed opens its window, which lists what it holds for the child, each
 * with its icon, what it says, and the changes that touched it.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { packErrorText, setPackChangeIcon } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { PackItem } from "../core/types.ts";
import { broughtKey, touching } from "../model/pack.ts";
import { iconSuggestions, packIcon, thingKey } from "../model/things.ts";
import type { CardState, ModalRender } from "./card.ts";
import { iconChoice } from "./icon-choice.ts";
import { forgetUnsent, run, type Step } from "./outcome.ts";
import { canChange, changeList, packEdit, type PackScope } from "./pack.ts";
import { alert, aula, icon } from "./primitives.ts";
import { head, modal, section } from "./window.ts";

/** The icon set on a thing's changes: the one sent, until Aula Connect sends the day again. */
interface IconStep extends Step {
  /** The icon sent. */
  icon: string | null;
  /** The thing's icon as Aula Connect last sent it when the icon was sent. */
  before: string | null;
  /** Whether every icon is offered. */
  all: boolean;
}

const ICON_STEPS = new WeakMap<CardState, Map<string, IconStep>>();

function iconStep(state: CardState, key: string): IconStep {
  const steps = ICON_STEPS.get(state) ?? new Map<string, IconStep>();
  ICON_STEPS.set(state, steps);
  const step = steps.get(key) ?? {
    busy: false,
    error: undefined,
    done: false,
    icon: null,
    before: null,
    all: false,
  };
  steps.set(key, step);
  return step;
}

/**
 * Shows the choice of the icon of a thing the day's changes bring, where the child's entry allows
 * changes and the standard has no icon of its own for it: a tap sets it on each of those changes.
 */
function thingIcon(item: PackItem, scope: PackScope, key: string, ctx: ViewContext): unknown {
  const { child, content, state } = scope;
  const name = thingKey(item.name);
  const bringing = content.changes.filter((change) => broughtKey(change) === name);
  if (
    !canChange(child) ||
    bringing.length === 0 ||
    content.things.some((thing) => thingKey(thing.name) === name)
  )
    return nothing;
  const step = iconStep(state, `${child.entry_id}|${key}`);
  forgetUnsent(state, step);
  // Until the day comes again, the icon sent is shown, not the one it replaced.
  const sent = step.busy || (step.done && item.icon === step.before);
  const update = (): void => {
    state.requestUpdate();
  };
  return html`<div class="thing-icon-field">
    ${iconChoice(
      {
        id: "thing-icon",
        chosen: sent ? step.icon : item.icon,
        offered: iconSuggestions(
          item.name,
          content.used.flatMap((thing) => (thing.icon === null ? [] : [thing.icon])),
        ),
        all: step.all,
        busy: step.busy,
        pick: (chosen) => {
          step.icon = chosen;
          step.before = item.icon;
          run(
            state,
            step,
            async (callWS) => {
              for (const change of bringing)
                await setPackChangeIcon(callWS, child.entry_id, change.id, chosen);
            },
            () => undefined,
          );
        },
        toggle: () => {
          step.all = !step.all;
          update();
        },
      },
      ctx,
    )}
    ${step.error === undefined ? nothing : alert("error", packErrorText(step.error, ctx.t))}
  </div>`;
}

function thingWindow(item: PackItem, scope: PackScope, key: string, tiles: boolean): ModalRender {
  const { child, content, state } = scope;
  return (ctx, close) => {
    const { t } = ctx;
    const things = item.contents.map((thing) =>
      tiles
        ? html`<li>
            <span class="board-thing"
              >${icon(packIcon(thing.name, thing.icon))}<span>${aula(thing.name, ctx)}</span></span
            >
          </li>`
        : html`<li>
            ${icon(packIcon(thing.name, thing.icon))}<span>${aula(thing.name, ctx)}</span>
          </li>`,
    );
    const changes = changeList(
      touching(content.changes, item.name),
      child,
      content.namer,
      ctx,
      state,
      "thing",
    );
    const edit = packEdit(
      scope,
      { kind: "thing", name: item.name },
      `${key}|change`,
      ctx,
      "text-button pack-edit",
    );
    return modal(
      html`${head(
        aula(item.name, ctx),
        [t("thingFor", { name: state.face(child).name })],
        [],
        ctx,
        close,
        html`<span class="thing-icon">${icon(packIcon(item.name, item.icon))}</span>`,
      )}
      ${
        things.length > 0
          ? section(
              t("thingContents"),
              [],
              tiles
                ? html`<ul class="board-tiles">
                    ${things}
                  </ul>`
                : html`<ul class="thing-contents">
                    ${things}
                  </ul>`,
            )
          : nothing
      }
      ${item.text === null ? nothing : html`<p class="thing-text">${item.text}</p>`}
      ${thingIcon(item, scope, key, ctx)} ${section(t("packChanges"), [], changes)}
      ${edit === nothing ? nothing : html`<div class="window-actions">${edit}</div>`}`,
      close,
    );
  };
}

/**
 * Tells a screen reader that a change made a thing what it is; nothing on one as the standard has
 * it. Such a thing opens its window, which shows the change, so no mark is drawn beside its arrow.
 */
export function changedMark(item: PackItem, ctx: ViewContext): unknown {
  return item.changed ? html`<span class="sr"> (${ctx.t("packChanged")})</span>` : nothing;
}

/** Tells whether a thing to bring has a window: it holds something, says something or was changed. */
export function opensThing(item: PackItem, scope: PackScope): boolean {
  return (
    item.contents.length > 0 ||
    item.text !== null ||
    touching(scope.content.changes, item.name).length > 0
  );
}

/**
 * Shows a thing to bring, `content`, with the class `cls` and the style `style`, told to a screen
 * reader where a change made it what it is: as the button that opens its window where it holds something, says
 * something or was touched by a change, else as it is. `key` is its `data-detail`; with `tiles`,
 * the window shows what it holds as the board's tiles. An open window of it shows it as it is now.
 */
export function packThing(
  item: PackItem,
  content: unknown,
  cls: string,
  style: string,
  scope: PackScope,
  key: string,
  ctx: ViewContext,
  tiles = false,
): TemplateResult {
  const opens = opensThing(item, scope);
  const shown = html`${content}${changedMark(item, ctx)}`;
  if (!opens) return html`<span class=${cls} style=${style || nothing}>${shown}</span>`;
  const render = thingWindow(item, scope, key, tiles);
  scope.state.renew(key, render);
  return html`<button
    class="${cls} opens-thing"
    style=${style || nothing}
    type="button"
    aria-haspopup="dialog"
    data-detail=${key}
    @click=${(tap: Event) => {
      tap.stopPropagation();
      scope.state.openModal(key, render);
    }}
  >
    ${shown}${icon("mdi:chevron-right", "thing-more")}
  </button>`;
}
