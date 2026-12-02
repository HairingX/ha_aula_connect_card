/**
 * Showing a text from Aula - a post, a message, a week plan's note, an event's description - with
 * the formatting Aula gave it.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import { richText, type Block, type Inline, type RichList } from "../core/rich.ts";
import { glue } from "../core/text.ts";

/**
 * Shows the paragraphs and lists of an HTML fragment from Aula, with its bold, italic,
 * underline, line breaks and links; each element is made here, and none of Aula's markup is.
 */
export function rich(fragment: string, ctx: ViewContext, cls = ""): TemplateResult {
  return html`<div class="rich ${cls}" lang=${ctx.lang === "da" ? nothing : "da"}>
    ${richBlocks(fragment)}
  </div>`;
}

/** Returns the paragraphs and lists `rich` shows, for an element of the caller's own. */
export function richBlocks(fragment: string): TemplateResult[] {
  return richText(fragment).map(block);
}

function block(shown: Block): TemplateResult {
  return shown.kind === "paragraph" ? html`<p>${shown.text.map(inline)}</p>` : list(shown);
}

function list(shown: RichList): TemplateResult {
  const items = shown.items.map((item) => html`<li>${item.blocks.map(block)}</li>`);
  return shown.ordered
    ? html`<ol start=${shown.start ?? nothing}>
        ${items}
      </ol>`
    : html`<ul>
        ${items}
      </ul>`;
}

function inline(shown: Inline): TemplateResult | string {
  if (typeof shown === "string") return glue(shown);
  switch (shown.kind) {
    case "break":
      return html`<br />`;
    case "strong":
      return html`<strong>${shown.children.map(inline)}</strong>`;
    case "em":
      return html`<em>${shown.children.map(inline)}</em>`;
    case "u":
      return html`<u>${shown.children.map(inline)}</u>`;
    case "link":
      return html`<a href=${shown.href} target="_blank" rel="noopener noreferrer"
        >${shown.children.map(inline)}</a
      >`;
  }
}
