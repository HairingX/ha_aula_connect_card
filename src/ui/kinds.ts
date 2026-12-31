/**
 * How each kind of what Aula holds looks wherever it is shown: its colour and its icon, on the
 * button that opens it, its rows and its window, so that it is known before it is read.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { UnreadKind } from "../core/types.ts";
import { ABSENCE_ICON, GALLERY_ICON, MESSAGES_ICON, NEWS_ICON } from "../config/family.ts";
import { aula, icon, settle } from "./primitives.ts";

/** A kind with a colour of its own; `other` has none. */
export type Kind = "messages" | "news" | "gallery" | "calendar" | "other";

const ICONS: Readonly<Record<Kind, string>> = {
  messages: MESSAGES_ICON,
  news: NEWS_ICON,
  gallery: GALLERY_ICON,
  calendar: "mdi:calendar-outline",
  other: ABSENCE_ICON,
};

const KINDS: Readonly<Record<UnreadKind, Kind>> = {
  messages: "messages",
  posts: "news",
  pictures: "gallery",
  calendar: "calendar",
  schedule: "calendar",
  presence: "calendar",
  documents: "other",
  administration: "other",
  file_scanning: "other",
};

/** Returns the kind whose colour what is unread of `kind` has. */
export function kindOf(kind: UnreadKind): Kind {
  return KINDS[kind];
}

/** Returns the class that gives an element and what is in it the kind's colour. */
export function kindClass(kind: Kind): string {
  return `k-${kind}`;
}

/** Shows a kind's icon on a tile of its colour; `name` is another icon of the same kind. */
export function kindTile(kind: Kind, name = ICONS[kind]): TemplateResult {
  return html`<span class="kind-tile ${kindClass(kind)}" aria-hidden="true">${icon(name)}</span>`;
}

// The first letters of the first and the last name.
function initials(name: string): string {
  const words = name.split(/\s+/).filter((word) => /^\p{L}/u.test(word));
  const [first = ""] = words;
  const last = words.slice(1).at(-1) ?? "";
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

// The picture lies over the initials, which stand where it has not come, or cannot be read.
function portrait(picture: string | null): unknown {
  return picture === null
    ? nothing
    : html`<img src=${picture} alt="" loading="lazy" @load=${settle} @error=${settle} />`;
}

/**
 * Shows a person as Aula has them: their picture, else their initials in a round of the same size;
 * an icon where no name of theirs has any.
 */
export function person(name: string, picture: string | null, cls = ""): TemplateResult {
  return html`<span class="person ${cls}" aria-hidden="true"
    >${initials(name) || icon("mdi:account")}${portrait(picture)}</span
  >`;
}

/** Shows a person's small face and name in a line. */
export function byPerson(name: string, picture: string | null, ctx: ViewContext): TemplateResult {
  return html`<span class="by-person"
    >${person(name, picture, "is-small")}<span>${aula(name, ctx)}</span></span
  >`;
}

/**
 * Shows who wrote, by their picture, else by their initials in a round, as a messaging app does;
 * the kind's icon where no one is named.
 */
export function writer(name: string | null, picture: string | null = null): TemplateResult {
  return html`<span class="writer ${kindClass("messages")}" aria-hidden="true"
    >${initials(name ?? "") || icon(MESSAGES_ICON)}${portrait(picture)}</span
  >`;
}

/** What a row of a list shows. */
export interface ItemRow {
  /** The kind, whose colour it has. */
  readonly kind: Kind;
  /** What leads it: a tile, a writer or nothing. */
  readonly lead: unknown;
  /** What it is. */
  readonly title: unknown;
  /** When it is from. */
  readonly when?: unknown;
  /** Its first lines. */
  readonly excerpt?: unknown;
  /** Whom it is for and from. */
  readonly by?: unknown;
  /** What stands at its end, as a picture. */
  readonly end?: unknown;
  /** What it is said to be to a screen reader where it is unread; undefined where it is read. */
  readonly unread?: string | undefined;
}

/** Shows what a row holds, the same wherever the row stands. */
export function itemContent(row: ItemRow): TemplateResult {
  return html`${row.lead}
    <span class="news-main">
      <span class="news-top"
        ><span class="news-title"
          >${row.title}${row.unread === undefined ? nothing : html`<span class="sr">, ${row.unread}</span>`}</span
        >${row.when ? html`<span class="news-when">${row.when}</span>` : nothing}</span
      >
      ${row.excerpt ? html`<span class="news-excerpt">${row.excerpt}</span>` : nothing} ${row.by}
    </span>
    ${row.end}`;
}

/** Shows a row that opens a window on a tap; `key` is its `data-detail`. */
export function itemButton(row: ItemRow, key: string, open: () => void): TemplateResult {
  return html`<button
    class="news-item ${kindClass(row.kind)} ${row.unread === undefined ? "" : "is-unread"}"
    type="button"
    aria-haspopup="dialog"
    data-detail=${key}
    @click=${open}
  >
    ${itemContent(row)}
  </button>`;
}
