/**
 * The cards' styles, made only from Home Assistant's design tokens, each with a literal fallback.
 * The theme's primary colour fills marks beside words that say the same, and never colours text:
 * no common primary colour is readable as small text on both light and dark cards.
 *
 * @packageDocumentation
 */

// Each sheet is one template without expressions, so that the build can minify it.
const css = (strings: TemplateStringsArray, ...parts: string[]): string =>
  strings.reduce((out, text, index) => out + text + (parts[index] ?? ""), "");

/** The tokens, the card's frame, and what every card shares. */
export const base = css`
  :host {
    display: block;
  }

  ha-card {
    height: 100%;
    box-sizing: border-box;
    overflow-y: auto;
  }

  .aula {
    --aula-text: var(--primary-text-color, #212121);
    --aula-text-2: var(--secondary-text-color, #727272);
    --aula-fill-faint: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.04);
    --aula-fill-muted: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.08);
    --aula-fill-strong: rgba(var(--rgb-primary-text-color, 33, 33, 33), 0.15);
    --aula-line: var(--divider-color, rgba(0, 0, 0, 0.12));
    --aula-surface: var(--ha-card-background, var(--card-background-color, #fff));
    --aula-accent: var(--primary-color, #009ac7);
    --aula-warning: var(--warning-color, #ffa600);
    --aula-warning-fill: rgba(var(--rgb-warning-color, 255, 166, 0), 0.15);
    --aula-success: var(--success-color, #43a047);
    --aula-success-fill: rgba(var(--rgb-success-color, 67, 160, 71), 0.15);
    --aula-font-xs: var(--ha-font-size-xs, 10px);
    --aula-font-s: var(--ha-font-size-s, 12px);
    --aula-font-m: var(--ha-font-size-m, 14px);
    --aula-font-l: var(--ha-font-size-l, 16px);
    --aula-font-xl: var(--ha-font-size-xl, 20px);
    --aula-font-2xl: var(--ha-font-size-2xl, 24px);
    --aula-space-1: var(--ha-space-1, 4px);
    --aula-space-2: var(--ha-space-2, 8px);
    --aula-space-3: var(--ha-space-3, 12px);
    --aula-space-4: var(--ha-space-4, 16px);
    --aula-space-6: var(--ha-space-6, 24px);
    --aula-space-8: var(--ha-space-8, 32px);
    --aula-target: 48px;
    --aula-normal: var(--ha-font-weight-normal, 400);
    --aula-medium: var(--ha-font-weight-medium, 500);
    --aula-bold: var(--ha-font-weight-bold, 700);
    --aula-condensed: var(--ha-line-height-condensed, 1.2);
    --aula-paragraph: var(--ha-line-height-normal, 1.6);
    --aula-radius: var(--ha-border-radius-md, 8px);
    --aula-icon: 18px;
    container: aula / inline-size;
    color: var(--aula-text);
    font-size: var(--aula-font-m);
    line-height: var(--aula-condensed);
  }

  /* Each kind of what Aula holds has a colour of its own, mixed with the text's so that it is read
     on a light and a dark theme alike, and faint as a ground. */
  .k-messages {
    --kind-hue: var(--blue-color, #2196f3);
  }
  .k-news {
    --kind-hue: var(--purple-color, #926bc7);
  }
  .k-gallery {
    --kind-hue: var(--teal-color, #009688);
  }
  .k-calendar {
    --kind-hue: var(--deep-orange-color, #ff6f22);
  }
  .k-other {
    --kind-hue: var(--aula-text-2);
  }
  :is(.k-messages, .k-news, .k-gallery, .k-calendar, .k-other) {
    --kind: color-mix(in srgb, var(--kind-hue) 62%, var(--aula-text));
    --kind-fill: color-mix(in srgb, var(--kind-hue) 18%, transparent);
  }
  .kind-tile,
  .writer {
    display: grid;
    flex: none;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: var(--kind-fill);
    color: var(--kind);
    --mdc-icon-size: 22px;
  }
  :is(.kind-tile, .writer, .attn-chip, .msg-send) ha-icon {
    color: inherit;
  }
  .writer {
    border-radius: 50%;
    font-size: var(--aula-font-m);
    font-weight: var(--aula-bold);
  }
  /* A person Aula names: their initials in a round, and their picture over them once it has come. */
  .person {
    --person: 40px;
    display: grid;
    flex: none;
    place-items: center;
    width: var(--person);
    height: var(--person);
    border-radius: 50%;
    background: var(--aula-fill-strong);
    font-size: calc(var(--person) * 0.36);
    font-weight: var(--aula-bold);
    line-height: 1;
    --mdc-icon-size: calc(var(--person) * 0.6);
  }
  .person.is-small {
    --person: 22px;
  }
  .person.is-large {
    --person: 144px;
  }
  :is(.person, .writer) {
    position: relative;
    overflow: hidden;
  }
  :is(.person, .writer) > img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    /* As Aula shows a picture of someone: an upright school photo has the face near its top. */
    object-position: 50% 4%;
  }
  :is(.person, .writer) > img[data-loaded="loaded"] {
    background: var(--aula-surface);
  }
  :is(.person, .writer) > img[data-loaded="failed"] {
    display: none;
  }
  .person-button {
    display: grid;
    flex: none;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .person-button:has(> .is-large) {
    justify-self: center;
    align-self: center;
    margin-inline: auto;
  }
  .by-person {
    display: inline-flex;
    align-items: center;
    gap: var(--aula-space-1);
    min-width: 0;
    vertical-align: middle;
  }

  .body {
    padding: var(--aula-space-4);
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-4);
  }
  @container aula (max-width: 359px) {
    .body {
      padding: var(--aula-space-3);
    }
  }

  h2,
  h3,
  h4,
  h5,
  p {
    margin: 0;
    font: inherit;
  }
  ol,
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  /* A text from Aula, with the formatting Aula gave it, in every card that shows one. */
  .rich {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .rich :where(p, ul, ol) {
    margin: 0;
  }
  /* Margins rather than a gap, as a text cut short to its first lines is a -webkit-box. */
  .rich > * + * {
    margin-top: 0.75em;
  }
  .rich ul,
  .rich ol {
    padding-inline-start: 1.4em;
  }
  .rich ul {
    list-style: disc;
  }
  .rich ol {
    list-style: decimal;
  }
  .rich ul ul {
    list-style: circle;
  }
  /* A link is told by its line, in the text's own colour, as the theme's colour marks, never words. */
  .rich a {
    color: inherit;
    text-decoration: underline;
  }
  ha-icon {
    --mdc-icon-size: var(--aula-icon);
    flex: none;
    color: var(--aula-text-2);
  }
  time,
  .tabular {
    font-variant-numeric: tabular-nums;
  }
  time,
  .span {
    white-space: nowrap;
  }
  .period {
    font-size: 0.8em;
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  /* The text colour: the primary colour is too faint a ring on light themes with a light one. */
  :focus-visible {
    outline: 2px solid var(--aula-text);
    outline-offset: -2px;
  }
  /* A title the window moves the focus to is read out; nothing is done with it, so no ring. */
  [tabindex="-1"]:focus-visible {
    outline: none;
  }
  .quiet,
  .empty,
  .not-yet {
    color: var(--aula-text-2);
  }
  /* A week plan not yet in Aula: what is important in it is unknown, said as plainly as nothing important. */
  .empty.missing {
    display: flex;
    gap: var(--aula-space-2);
    color: var(--aula-text);
    font-weight: var(--aula-medium);
  }
  .missing ha-icon {
    color: var(--aula-warning);
  }

  .status {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .pulse {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--aula-accent);
    animation: pulse 1.2s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.3;
    }
  }
  .alert {
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-2);
    padding: var(--aula-space-2);
    border-radius: var(--ha-border-radius-sm, 4px);
    background: rgba(var(--rgb-info-color, 3, 155, 229), 0.12);
    line-height: var(--aula-paragraph);
  }
  .alert ha-icon {
    --mdc-icon-size: 24px;
    color: var(--info-color, #039be5);
  }
  .alert.error {
    background: rgba(var(--rgb-error-color, 219, 68, 55), 0.12);
  }
  .alert.error ha-icon {
    color: var(--error-color, #db4437);
  }
  .alert.warning {
    background: var(--aula-warning-fill);
  }
  .alert.warning ha-icon {
    color: var(--aula-warning);
  }

  /* A container query cannot style its container, so the frame is one and the grid within. */
  .kids {
    container: kids / inline-size;
  }
  .children {
    display: grid;
    gap: var(--aula-space-6) var(--aula-space-8);
  }
  .child {
    container: child / inline-size;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-4);
    min-width: 0;
  }
  .children > .child + .child {
    border-top: 1px solid var(--aula-line);
    padding-top: var(--aula-space-6);
  }
  /*
   * Children apart each have a column of their own, alike, as many side by side as there is
   * room for and the rest below in the same columns.
   */
  .several {
    --aula-column: 280px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, var(--aula-column)), 1fr));
  }
  .children.several > .child {
    padding-top: var(--aula-space-4);
    border-top: 1px solid var(--aula-line);
  }

  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-4);
  }

  /* Parts of a line; a dot belongs to the part after it and is cut off at a line's start. */
  .segs {
    display: block;
    overflow: hidden;
    min-width: 0;
  }
  .segs-in {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    margin-inline-start: -1em;
  }
  .seg {
    margin-inline-start: 1em;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .seg + .seg::before {
    content: "·";
    content: "·" / "";
    display: inline-block;
    width: 1em;
    margin-inline-start: -1em;
    text-align: center;
  }

  .who {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  .avatar {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--aula-fill-strong);
    font-size: var(--aula-font-xs);
    font-weight: var(--aula-bold);
  }
  .who-name {
    font-weight: var(--aula-medium);
  }
  .who-meta {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }

  .label {
    display: inline-flex;
    align-items: center;
    gap: var(--aula-space-1);
    min-height: 20px;
    padding: 0 var(--aula-space-2);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-strong);
    color: var(--aula-text);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
    line-height: var(--aula-condensed);
    white-space: nowrap;
    vertical-align: middle;
  }
  .label ha-icon {
    --mdc-icon-size: 14px;
  }
  .label.warning,
  .label.subject {
    white-space: normal;
    overflow-wrap: anywhere;
  }
  /* A note's subject in its colour, as on the day's bar; the theme's own where it has none. */
  .label.subject {
    background: var(--subject, var(--aula-fill-muted));
    color: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0);
    font-weight: var(--aula-bold);
  }
  .label.warning {
    background: var(--aula-warning-fill);
  }
  .label.warning ha-icon {
    color: var(--aula-warning);
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--aula-accent);
  }

  /* No fill: nothing on a card that only shows may look as if it could be tapped. A line each,
     so that several events never run together; a fact that wraps keeps its icon by its first
     line. */
  .facts {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--aula-space-1);
  }
  .facts > li:has(> .opens) {
    position: relative;
  }
  /* Its target reaches past its line, which keeps the height of the lines around it. */
  .facts .more {
    margin-block: calc(-1 * var(--aula-space-3));
  }
  .fact,
  .hours {
    display: inline-flex;
    align-items: flex-start;
    gap: var(--aula-space-1);
    font-weight: var(--aula-medium);
    overflow-wrap: anywhere;
  }
  .fact .seg + .seg {
    color: var(--aula-text-2);
  }
  .fact ha-icon,
  .hours ha-icon {
    --mdc-icon-size: 16px;
  }
  .hours {
    align-items: center;
    white-space: nowrap;
  }

  details > summary {
    list-style: none;
    cursor: pointer;
    border-radius: var(--aula-radius);
    -webkit-tap-highlight-color: transparent;
  }
  details > summary::-webkit-details-marker {
    display: none;
  }
  .chevron {
    --mdc-icon-size: 20px;
    transition: transform var(--ha-animation-duration-fast, 150ms) cubic-bezier(0.4, 0, 0.2, 1);
  }
  details[open] > summary .chevron,
  .more[aria-expanded="true"] .chevron {
    transform: rotate(180deg);
  }
  /* A row's text lines up with the headers; its fill reaches into the card's padding. */
  .fold > summary {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-height: var(--aula-target);
    padding: 0 var(--aula-space-3);
    margin-inline: calc(-1 * var(--aula-space-3));
    color: var(--aula-text-2);
  }
  .fold > summary .chevron {
    margin-inline-start: auto;
  }
  @media (hover: hover) {
    details > summary:hover,
    .more:hover {
      background: var(--aula-fill-muted);
    }
  }
  details > summary:active,
  .more:active {
    background: var(--aula-fill-strong);
  }
  @media (prefers-reduced-motion: reduce) {
    .pulse {
      animation: none;
    }
    .chevron {
      transition: none;
    }
  }
`;

/** A day's header and its blocks. */
export const blocks = css`
  .tile {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    width: 52px;
    height: 56px;
    border-radius: var(--ha-border-radius-lg, 12px);
    background: var(--aula-fill-muted);
    overflow: hidden;
    --mdc-icon-size: 28px;
  }
  .weekday {
    color: var(--aula-text-2);
    font-size: var(--aula-font-xs);
    font-weight: var(--aula-bold);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .tile .number {
    font-size: var(--aula-font-xl);
    font-weight: var(--aula-medium);
    font-variant-numeric: tabular-nums;
  }
  .hero-text {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    min-width: 0;
    flex: 1;
  }
  .heading {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
  }
  .title {
    display: block;
    font-size: var(--aula-font-2xl);
    font-weight: var(--aula-normal);
    letter-spacing: -0.012em;
    overflow-wrap: anywhere;
  }
  .date-line {
    color: var(--aula-text-2);
  }
  @container aula (min-width: 900px) {
    .tile {
      width: 64px;
      height: 68px;
    }
    .tile .number {
      font-size: var(--aula-font-2xl);
    }
  }

  .blocks {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-6);
  }
  .block {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  .block-head {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-height: 24px;
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
    --mdc-icon-size: 20px;
  }
  .cols {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-4) var(--aula-space-8);
  }
  .cols > * {
    min-width: 0;
  }
  .part {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }

  /* Never clamped: what is important is what the family acts on. */
  .important {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--aula-line);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-faint);
  }
  .hw {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    padding: var(--aula-space-3);
    min-width: 0;
  }
  .hw + .hw,
  .important > * + .nx-done-line,
  .important > .nx-done-line + .hw {
    border-top: 1px solid var(--aula-line);
  }
  .hw-task {
    flex-direction: row;
    align-items: center;
    padding-block: var(--aula-space-2);
  }
  .hw-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--aula-space-1);
    min-width: 0;
  }
  .important > .nx-done-line {
    padding: var(--aula-space-1) var(--aula-space-3);
  }
  .note-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-1) var(--aula-space-2);
  }
  .note-title {
    font-weight: var(--aula-medium);
  }
  .note-text {
    line-height: var(--aula-paragraph);
    overflow-wrap: anywhere;
  }

  /* Remember heads Important: each thing in its subject's colour, as its part of the day's bar. */
  .note-pack {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-2);
    overflow-wrap: anywhere;
  }
  .pack-label,
  .pack-none {
    color: var(--aula-text-2);
  }
  .pack-head {
    display: flex;
    flex-basis: 100%;
    align-items: center;
    gap: var(--aula-space-2);
  }
  /* A thing that holds something, or says something, opens its window: a chevron says so. */
  button.opens-thing {
    margin: 0;
    border: 0;
    font-family: inherit;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  /* Important's box is named by a flag in its corner, not a heading over it. */
  .vital {
    position: relative;
  }
  .vital-flag {
    position: absolute;
    top: var(--aula-space-3);
    inset-inline-end: var(--aula-space-3);
    color: var(--aula-text-2);
    --mdc-icon-size: 16px;
  }
  .vital .hw:first-child {
    padding-inline-end: calc(var(--aula-space-3) * 2 + 16px);
  }
  /*
   * After the timetable, Important has no box: Remember follows the bar it comes from, with a line
   * below it, and what the plan marks follows in rows beside one flag.
   */
  [data-block="timetable"] + [data-block="task"] .vital {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--aula-space-3);
  }
  [data-block="timetable"] + [data-block="task"] .important {
    display: contents;
  }
  [data-block="timetable"] + [data-block="task"] .vital-flag {
    position: static;
  }
  [data-block="timetable"] + [data-block="task"] .vital > :is(.window-note, .nx-tick-error) {
    grid-column: 2;
  }
  [data-block="timetable"] + [data-block="task"] .hw {
    grid-column: 2;
    padding: 0;
    border: 0;
  }
  [data-block="timetable"] + [data-block="task"] .note-pack {
    order: -1;
    grid-column: 1 / -1;
    padding-bottom: var(--aula-space-3);
    border-bottom: 1px solid var(--aula-line);
  }
  [data-block="comment"] .block-head {
    min-height: 0;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    --mdc-icon-size: 16px;
  }
  /* Ret stands quietly at the end of Remember's line, out of the way of the things. */
  .pack-edit:not(.text-button) {
    display: inline-flex;
    align-items: center;
    gap: var(--aula-space-1);
    min-height: 32px;
    margin: 0;
    margin-inline-start: auto;
    padding: 0 var(--aula-space-2);
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--aula-text-2);
    font: inherit;
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
    letter-spacing: normal;
    text-transform: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --mdc-icon-size: 16px;
  }
  @media (hover: hover) {
    .pack-edit:not(.text-button):hover {
      background: var(--aula-fill-muted);
    }
  }
  /* A change to what is brought: what it does over its days and who made it, Slet at its end. */
  .pack-changes {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .pack-change {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
  }
  .pack-change-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .pack-change-sub {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .pack-change .alert {
    margin-top: var(--aula-space-1);
  }
  .text-button.pack-delete {
    flex: none;
    min-height: 40px;
    padding: 0 var(--aula-space-3);
    color: var(--aula-text-2);
    font-weight: var(--aula-normal);
    --mdc-icon-size: 18px;
  }

  .lessons {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    column-gap: var(--aula-space-3);
    row-gap: var(--aula-space-2);
  }
  .lesson {
    position: relative;
  }
  .lesson,
  .break {
    grid-column: 1 / -1;
    display: grid;
    /* Where subgrid is unknown, each row sizes its own time column. */
    grid-template-columns: max-content minmax(0, 1fr);
    grid-template-columns: subgrid;
    column-gap: var(--aula-space-3);
  }
  /* The compact timetable: the day's lanes in the subjects' colours over the hours. */
  .bar-lanes {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .lane {
    position: relative;
    height: 28px;
  }
  .lane.thin {
    height: 18px;
  }
  button.bar-item {
    margin: 0;
    border: 0;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  @media (hover: hover) {
    button.bar-item:hover {
      filter: brightness(1.08);
    }
  }
  .bar-item {
    position: absolute;
    top: 0;
    bottom: 0;
    display: flex;
    align-items: center;
    gap: 2px;
    box-sizing: border-box;
    padding: 0 var(--aula-space-1);
    overflow: hidden;
    white-space: nowrap;
    border-radius: 6px;
    background: var(--subject, var(--aula-fill-strong));
    /* Black or white, whichever reads better on the subject (alike at lightness 49.4). */
    color: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
    --mdc-icon-size: 1em;
  }
  .bar-item ha-icon {
    color: inherit;
  }
  .bar-item > span {
    text-box: trim-both cap alphabetic;
  }
  /* Its name where it has room, else its abbreviation, else its colour alone. */
  .bar-short,
  .bar-item[data-fit="short"] > .bar-name,
  .bar-item[data-fit="none"] > span {
    display: none;
  }
  .bar-item[data-fit="short"] > .bar-short {
    display: inline;
  }
  /* A changed lesson, such as one with a substitute, shows its change's icon after its subject
     where there is room, else a mark in a corner; its window says what changed. */
  .bar-item[data-mark="corner"] > ha-icon {
    display: none;
  }
  .bar-item.changed[data-mark="corner"]::after {
    content: "";
    position: absolute;
    top: 0;
    right: 0;
    width: 11px;
    height: 11px;
    background: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0);
    clip-path: polygon(0 0, 100% 0, 100% 100%);
  }
  .bar-item.ev {
    background: none;
    box-shadow: inset 0 0 0 1px var(--aula-text-2);
    color: var(--aula-text);
    font-weight: var(--aula-normal);
  }
  .bar-item.all-day {
    background: repeating-linear-gradient(
      135deg,
      var(--aula-fill-strong) 0 6px,
      var(--aula-fill-muted) 6px 12px
    );
    box-shadow: none;
  }
  .hour {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 1px;
    background: var(--aula-line);
  }
  .now-mark {
    position: absolute;
    z-index: 1;
    top: -3px;
    bottom: -3px;
    width: 2px;
    margin-inline-start: -1px;
    border-radius: 1px;
    background: var(--aula-text);
  }
  /* Each time where it falls; those that would touch another are hidden by the card. */
  .ticks {
    position: relative;
    height: calc(var(--aula-font-s) * var(--aula-condensed));
    margin-top: var(--aula-space-1);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    line-height: var(--aula-condensed);
    white-space: nowrap;
  }
  .ticks time {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
  }
  .ticks .first {
    transform: none;
  }
  .ticks .last {
    transform: translateX(-100%);
  }
  .lesson-time {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    white-space: nowrap;
  }
  .lesson-time .start {
    font-weight: var(--aula-medium);
  }
  .lesson-time .end {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .lesson-main {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    border-inline-start: 3px solid var(--subject, var(--aula-line));
    padding-inline-start: var(--aula-space-3);
  }
  .lesson.now .lesson-main {
    border-inline-start: 4px solid var(--aula-accent);
    padding-inline-start: calc(var(--aula-space-3) - 2px);
  }
  .lesson-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-1) var(--aula-space-2);
  }
  .subject {
    font-weight: var(--aula-medium);
    overflow-wrap: anywhere;
  }
  .lesson-meta {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    overflow-wrap: anywhere;
  }
  .lesson.past .lesson-time,
  .lesson.past .subject {
    color: var(--aula-text-2);
  }
  .break-main {
    grid-column: 2;
    border-inline-start: 2px dashed var(--aula-line);
    padding-inline-start: var(--aula-space-3);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  abbr {
    text-decoration: none;
  }

  .plan {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .plan-note {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-inline-start: 2px solid var(--aula-line);
    padding-inline-start: var(--aula-space-3);
    min-width: 0;
  }
  .plan-subject {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
  }
  .plan-text {
    color: var(--aula-text-2);
    line-height: var(--aula-paragraph);
    overflow-wrap: anywhere;
  }
  .plan-text.clamp {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--lines);
    overflow: hidden;
  }
  .more {
    display: flex;
    align-items: center;
    gap: var(--aula-space-1);
    min-height: var(--aula-target);
    padding: 0 var(--aula-space-3);
    /* The target stays 48 px; the space below its words is no wider than between blocks. */
    margin: 0 calc(-1 * var(--aula-space-3)) calc(-1 * var(--aula-space-3));
    border: 0;
    border-radius: var(--aula-radius);
    background: none;
    color: var(--aula-text-2);
    font: inherit;
    font-weight: var(--aula-medium);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  /*
   * The timetable folds at a tap anywhere on it, so its button is only a small mark at its end,
   * unlike the chevrons that open rows, its words left to a screen reader.
   */
  [data-block="timetable"]:has(> .cols + .more) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    column-gap: var(--aula-space-2);
  }
  .unfolds {
    cursor: pointer;
  }
  .cols + .more {
    justify-content: center;
    width: 24px;
    min-height: 24px;
    margin: 0;
    padding: 0;
  }

  /* An event in the timetable: its icon before its title, its time where a lesson's is. */
  .event-row .lesson-head {
    display: flex;
    flex-wrap: nowrap;
    align-items: baseline;
    gap: var(--aula-space-2);
    --mdc-icon-size: 18px;
  }
  .event-row ha-icon {
    flex: none;
    align-self: center;
  }
  .event-text {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .event-place {
    display: block;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }

  /*
   * A lesson or an event opens its window at a tap anywhere on its row: its button's target is
   * the row, reaching a little past it, and its state shows there.
   */
  .opens {
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .opens::after {
    content: "";
    position: absolute;
    inset: calc(-1 * var(--aula-space-1)) calc(-1 * var(--aula-space-2));
    border-radius: var(--aula-radius);
  }
  .opens:focus-visible {
    outline: none;
  }
  .opens:focus-visible::after {
    outline: 2px solid var(--aula-text);
  }
  @media (hover: hover) {
    .opens:hover::after {
      background: var(--aula-fill-muted);
    }
  }
  .opens:active::after {
    background: var(--aula-fill-strong);
  }
  /* A tick's circle wears the colour of what it is for, filled green once ticked. */
  .nx-mark {
    display: grid;
    flex: none;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--aula-surface);
    box-shadow: inset 0 0 0 2px var(--subject, var(--aula-text-2));
  }
  .nx-mark ha-icon {
    --mdc-icon-size: 15px;
    color: #fff;
  }
  .nx-mark.is-ticked {
    background: var(--aula-success);
    box-shadow: none;
  }
  .nx-tick-error {
    display: flex;
    gap: var(--aula-space-2);
    margin: 0;
    color: var(--error-color, #db4437);
    font-size: var(--aula-font-s);
    --mdc-icon-size: 16px;
  }
  /* Homework is ticked done by the same button wherever it is shown. */
  .nx-task-tick,
  .nx-done-tick {
    display: grid;
    flex: none;
    place-items: center;
    min-width: var(--aula-target);
    min-height: var(--aula-target);
    border: 0;
    background: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .nx-task-tick .nx-mark {
    width: 28px;
    height: 28px;
  }
  /* Done, the mark stays where the circle of the homework still to do was. */
  .nx-done-line {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
  }
  .nx-done-tick {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-2);
    min-width: 0;
    min-height: 36px;
    padding: 0 calc(var(--aula-space-2) + (var(--aula-target) - 22px) / 2) 0 0;
    color: var(--aula-text-2);
    font: inherit;
    text-align: start;
  }
  .nx-done-text {
    display: -webkit-box;
    min-width: 0;
    overflow: hidden;
    overflow-wrap: anywhere;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }
  .nx-done-text > strong {
    font-weight: var(--aula-bold);
  }
  /* What is brought is ticked by the same chips wherever it is shown. Text is centred by its
     capitals, as a font's line box leaves more room under the letters than over them. */
  :is(.nx-chip-name, .nx-chip-holds, .nx-pack-for) {
    text-box: trim-both cap alphabetic;
  }
  /* Each subject's things under its name, the same however many there are. */
  .nx-pack-row {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  /* A subject's things are told by a dot in its colour before its name. */
  .nx-pack-for {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--subject, var(--aula-text-2));
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
  }
  .nx-pack-for::before {
    content: "";
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--subject, var(--aula-text-2));
  }
  .nx-chips,
  .nx-tiles,
  .nx-tasks {
    display: flex;
    flex-wrap: wrap;
    gap: var(--aula-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .nx-chip {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    max-width: 100%;
    min-width: 0;
    border-radius: 18px;
    background: var(--aula-fill-faint);
    box-shadow: inset 0 0 0 1.5px
      color-mix(in srgb, var(--subject, var(--aula-text-2)) 45%, transparent);
  }
  .nx-chip-tick {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: var(--aula-space-2);
    min-height: 40px;
    padding: 6px 8px 6px 14px;
    border: 0;
    border-radius: 18px;
    background: none;
    color: var(--aula-text);
    min-width: 0;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .nx-chip-icon {
    flex: none;
    color: var(--aula-text);
    --mdc-icon-size: 24px;
  }
  .nx-chip.is-packed .nx-chip-icon {
    color: var(--aula-text-2);
  }
  .nx-chip-text {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .nx-chip:has(.nx-chip-more) .nx-chip-tick {
    padding-inline-end: 0;
  }
  .nx-chip-name {
    font-weight: var(--aula-medium);
  }
  /* Clipped with room above and below, as the line is trimmed to its capitals and would cut the
     descenders; Safari has no clip margin. */
  .nx-chip-holds {
    overflow: clip;
    padding-block: 0.3em;
    margin-block: -0.3em;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .nx-chip.is-packed .nx-chip-name {
    color: var(--aula-text-2);
    text-decoration: line-through;
  }
  .nx-chip.is-packed {
    opacity: 0.7;
  }
  .nx-chip-more,
  .nx-tile-more {
    display: grid;
    flex: none;
    place-items: center;
    min-width: 36px;
    min-height: 40px;
    border: 0;
    background: none;
    color: var(--aula-text-2);
    cursor: pointer;
  }
  .nx-chips {
    min-width: 0;
    max-width: 100%;
  }
`;

/**
 * The window of a lesson or an event, in Home Assistant's dialogs' look: above the page, its
 * width a phone's, scrolled within where it is longer than the screen.
 */
export const details = css`
  .detail {
    box-sizing: border-box;
    width: min(calc(100vw - 2 * var(--aula-space-4)), 480px);
    max-width: none;
    max-height: calc(100dvh - 2 * var(--aula-space-4));
    margin: auto;
    padding: 0;
    border: 0;
    border-radius: var(--ha-dialog-border-radius, var(--ha-border-radius-3xl, 24px));
    background: var(
      --ha-dialog-surface-background,
      var(--mdc-theme-surface, var(--card-background-color, #fff))
    );
    box-shadow: var(--ha-box-shadow-l, 0 16px 32px -6px rgba(0, 0, 0, 0.2));
    color: var(--aula-text);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* On a phone the window is a sheet from the bottom, in reach of the thumb. */
  @media (max-width: 600px) {
    .detail {
      width: 100vw;
      max-height: calc(100dvh - var(--aula-space-8));
      margin: auto 0 0;
      border-radius: var(--ha-dialog-border-radius, var(--ha-border-radius-3xl, 24px))
        var(--ha-dialog-border-radius, var(--ha-border-radius-3xl, 24px)) 0 0;
    }
  }
  .detail::backdrop {
    background: rgba(0, 0, 0, 0.55);
  }
  /* A window of what Aula holds: the lists and what is opened from them, larger than one that asks. */
  @media (min-width: 601px) {
    .detail:is(.is-list, .is-item) {
      width: min(calc(100vw - 2 * var(--aula-space-4)), 600px);
    }
  }
  /* On a phone it takes the screen it needs to be seen: a list over half, one of its own nearly all. */
  @media (max-width: 600px) {
    .detail.is-list {
      min-height: 62dvh;
    }
    .detail.is-item {
      height: calc(100dvh - var(--aula-space-8));
    }
  }
  .detail:is(.is-list, .is-item)[open] {
    display: flex;
    flex-direction: column;
  }
  :is(.is-list, .is-item) > .detail-body {
    flex: 1 0 auto;
  }
  .detail-grab {
    display: none;
  }
  @media (max-width: 600px) {
    .detail-grab {
      position: sticky;
      top: 0;
      z-index: 2;
      display: block;
      height: 0;
      touch-action: none;
    }
    .detail-grab::before {
      content: "";
      position: absolute;
      top: 6px;
      left: 50%;
      width: 36px;
      height: 4px;
      border-radius: 2px;
      background: var(--aula-fill-strong);
      transform: translateX(-50%);
    }
    .detail-head {
      touch-action: none;
    }
  }
  /* A window comes in from where it stands: a sheet from below, another from its middle. One that
     takes another's place is there already, and only what it shows comes in. */
  @media (prefers-reduced-motion: no-preference) {
    .detail[open]:not([data-swapped]) {
      animation: window-in 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .detail[open]:not([data-swapped])::backdrop {
      animation: scrim-in 0.22s ease-out;
    }
    @media (max-width: 600px) {
      .detail[open]:not([data-swapped]) {
        animation: sheet-in 0.32s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
    }
    .detail[data-swapped] > .detail-body {
      animation: content-in 0.22s ease-out;
    }
  }
  @keyframes window-in {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
  }
  @keyframes sheet-in {
    from {
      transform: translateY(100%);
    }
  }
  @keyframes scrim-in {
    from {
      background: transparent;
    }
  }
  @keyframes content-in {
    from {
      opacity: 0.4;
    }
  }
  /* What was marked read stays at the window's foot while it can be taken back. */
  .undo-bar {
    position: sticky;
    bottom: var(--aula-space-4);
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-3);
    margin-top: auto;
    padding: var(--aula-space-1) var(--aula-space-2) var(--aula-space-1) var(--aula-space-4);
    border-radius: var(--aula-radius);
    background: var(--aula-text);
    color: var(--aula-surface);
  }
  .undo-bar .text-button {
    color: inherit;
    font-weight: var(--aula-bold);
  }
  .detail-body {
    --detail-pad: var(--aula-space-6);
    --detail-foot: var(--aula-space-6);
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-4);
    padding: var(--aula-space-4) var(--detail-pad) var(--detail-foot);
  }
  /* A phone's screen is rounded at its corners and may have a home bar: a sheet ends clear of both. */
  @media (max-width: 600px) {
    .detail-body {
      --detail-foot: calc(var(--aula-space-8) + env(safe-area-inset-bottom, 0px));
    }
  }
  @media (max-width: 400px) {
    .detail-body {
      --detail-pad: var(--aula-space-4);
    }
  }
  .detail-cols,
  .detail-col {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-4);
  }
  /* The head stays in sight while the window scrolls, so that it is always clear whose it is. */
  .detail-head {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-3);
    margin: calc(-1 * var(--aula-space-4)) calc(-1 * var(--detail-pad)) 0;
    padding: var(--aula-space-4) var(--detail-pad) var(--aula-space-2);
    background: var(
      --ha-dialog-surface-background,
      var(--mdc-theme-surface, var(--card-background-color, #fff))
    );
  }
  .detail-titles {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding-top: var(--aula-space-2);
  }
  .detail-title {
    display: flex;
    align-items: baseline;
    gap: var(--aula-space-2);
    font-size: var(--aula-font-xl);
    font-weight: var(--aula-medium);
    overflow-wrap: anywhere;
  }
  /* A lesson's subject has its colour, as in the timetable; nothing else in the window has one. */
  .detail-dot {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--subject);
  }
  .detail-meta,
  .detail-quiet,
  .detail-under,
  .detail-whole,
  .detail-row dt {
    color: var(--aula-text-2);
  }
  .detail-meta,
  .detail-quiet {
    font-size: var(--aula-font-s);
  }
  /* Its target is 48 px; its mark lines up with the window's edge and the title's first line. */
  .detail-close,
  .head-tool {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--aula-target);
    height: var(--aula-target);
    margin-inline-end: calc(-1 * var(--aula-space-3));
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    color: inherit;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --mdc-icon-size: 24px;
  }
  /* A thing's window: its icon in a round where a face would be, what it holds a line each. */
  .thing-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: var(--aula-fill-muted);
    --mdc-icon-size: 24px;
  }
  .thing-icon ha-icon {
    color: var(--aula-text);
  }
  .thing-contents {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .thing-contents li {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    overflow-wrap: anywhere;
  }
  .thing-contents ha-icon {
    flex: none;
    color: var(--aula-text-2);
  }
  .detail-close ha-icon,
  .head-tool ha-icon {
    color: var(--aula-text);
  }
  /* The arrow leads the head, back to the window this one was opened from. */
  .detail-back {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--aula-target);
    height: var(--aula-target);
    margin-inline: calc(-1 * var(--aula-space-3)) calc(-1 * var(--aula-space-2));
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    color: var(--aula-text);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --mdc-icon-size: 24px;
  }
  .detail-head > .kind-tile {
    margin-top: var(--aula-space-1);
  }
  .head-tool {
    margin-inline-end: 0;
  }
  .child-times {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-width: 0;
    margin: 0;
    --mdc-icon-size: 1.15em;
  }
  /* What changes the day stands by it: Ret at the end of its times, the hours under them. */
  .child-day {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--aula-space-2);
  }
  .child-times-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-2);
  }
  /* Nested, so that the buttons' own padding, wherever it is set, does not move them. */
  .child-day .child-edit,
  .child-day .child-hours {
    padding: 0 var(--aula-space-3);
    --mdc-icon-size: 20px;
  }
  .child-day .child-edit {
    margin-inline-end: calc(-1 * var(--aula-space-3));
  }
  .child-day .child-hours {
    align-self: flex-start;
    padding-inline-start: 0;
    color: var(--aula-text-2);
  }
  .child-links ha-icon {
    --mdc-icon-size: 20px;
  }
  @media (hover: hover) {
    .detail-close:hover,
    .head-tool:hover {
      background: var(--aula-fill-muted);
    }
  }
  .detail-close:active,
  .head-tool:active {
    background: var(--aula-fill-strong);
  }
  .detail-labels {
    display: flex;
    flex-wrap: wrap;
    gap: var(--aula-space-2);
  }
  /*
   * The time is what the window is opened for: a ticket on a plain surface, the day's tile beside
   * a dashed line, the time the largest text. Colours mean subjects on the card, so it has none.
   */
  .detail-ticket {
    display: flex;
    align-items: center;
    gap: var(--aula-space-4);
    padding: var(--aula-space-3) var(--aula-space-4) var(--aula-space-3) var(--aula-space-3);
    border: 1px solid var(--aula-line);
    border-radius: calc(var(--aula-radius) * 1.5);
    background: var(--aula-fill-faint);
  }
  .detail-ticket .tile {
    background: var(--aula-fill-strong);
  }
  .detail-stub {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding-inline-start: var(--aula-space-4);
    border-inline-start: 2px dashed var(--aula-line);
  }
  .detail-what,
  .detail-heading {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .detail-when {
    font-size: var(--aula-font-2xl);
    font-weight: var(--aula-bold);
    overflow-wrap: anywhere;
  }
  .detail-whole {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--aula-space-2);
    margin-top: calc(-1 * var(--aula-space-2));
    padding-inline: var(--aula-space-3);
    font-size: var(--aula-font-s);
  }
  .detail-whole-label {
    font-weight: var(--aula-medium);
  }
  /* The rest in sections under quiet headings, each a list of what it is beside what it says. */
  .detail-section {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    padding-top: var(--aula-space-4);
    border-top: 1px solid var(--aula-line);
  }
  .detail-list {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: var(--aula-space-2) var(--aula-space-4);
    margin: 0;
  }
  .detail-row {
    display: contents;
  }
  .detail-row dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .detail-line {
    display: block;
  }
  .detail-moment {
    white-space: nowrap;
  }
  .label.detail-answer {
    background: var(--aula-fill-muted);
    font-size: var(--aula-font-m);
  }
  .detail-row .label.warning {
    margin-inline-start: var(--aula-space-1);
  }
  .detail-row dd > .label.warning:first-child {
    margin-inline-start: 0;
  }
  .detail-text {
    margin-top: var(--aula-space-1);
    line-height: var(--aula-paragraph);
    overflow-wrap: anywhere;
  }
  /* A wait is shown in the text's colours too. */
  .detail .pulse {
    background: var(--aula-text-2);
  }
  /* What answers an invitation or books a meeting's time: its choices, then its one button. */
  .event-act {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
    padding-top: var(--aula-space-2);
  }
  .counters {
    display: flex;
    flex-wrap: wrap;
    gap: var(--aula-space-2) var(--aula-space-6);
  }
  .counter {
    display: flex;
    align-items: center;
    gap: var(--aula-space-1);
  }
  .counter-name {
    min-width: 4.5em;
  }
  .counter .icon-button {
    margin: 0;
    box-shadow: inset 0 0 0 1px var(--aula-line);
  }
  .counter-value {
    min-width: 2ch;
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
    text-align: center;
  }
  .choice-place {
    color: inherit;
    opacity: 0.7;
    font-size: var(--aula-font-s);
  }
`;

/** The week card. */
export const weekStyles = css`
  /* The steps sit at the end, in reach of a thumb; "I dag" at the start, only while away. */
  .week-nav {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: flex-end;
    gap: var(--aula-space-1);
    margin: calc(-1 * var(--aula-space-2)) calc(-1 * var(--aula-space-2)) var(--aula-space-2);
  }
  /* Beside the steps, the week's name and dates wrap rather than push them away. */
  .week-top {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
  }
  .week-top > .week-head {
    flex: 1;
    flex-wrap: wrap;
  }
  .week-top > .week-nav {
    margin: calc(-1 * var(--aula-space-3)) calc(-1 * var(--aula-space-2)) 0 0;
  }
  .nav-step,
  .nav-today {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: var(--aula-target);
    border: 0;
    border-radius: var(--aula-target);
    background: none;
    color: var(--aula-text-2);
    font: inherit;
    font-weight: var(--aula-medium);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .nav-step {
    width: var(--aula-target);
  }
  /* The target stays 48 px; the pill in it is no taller than a line of text. */
  .nav-today {
    margin-inline-end: auto;
    color: var(--aula-text);
  }
  .nav-today > span {
    padding: var(--aula-space-1) var(--aula-space-3);
    border-radius: var(--aula-target);
    background: var(--aula-fill-muted);
  }
  @media (hover: hover) {
    .nav-step:hover,
    .nav-today:hover > span {
      background: var(--aula-fill-strong);
    }
  }
  .nav-step:active,
  .nav-today:active > span {
    background: var(--aula-fill-strong);
  }
  .count {
    white-space: nowrap;
    --mdc-icon-size: 1.1em;
  }
  .count ha-icon {
    vertical-align: -0.2em;
    margin-inline-end: 2px;
  }
  .weeks {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-6);
  }
  .week-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--aula-space-2);
    margin-bottom: var(--aula-space-2);
    color: var(--aula-text-2);
    font-weight: var(--aula-medium);
  }
  .week-dates {
    font-size: var(--aula-font-s);
    font-weight: var(--aula-normal);
  }
  .not-yet {
    padding-bottom: var(--aula-space-2);
  }
  .rows > li + li {
    border-top: 1px solid var(--aula-line);
  }
  .day-row > summary {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    min-height: var(--aula-target);
    padding: var(--aula-space-2) var(--aula-space-3);
    box-sizing: border-box;
  }
  /* A row's fill, and an open day's frame, reach into the card's padding by as much. */
  .week {
    --aula-bleed: var(--aula-space-3);
  }
  @container aula (max-width: 359px) {
    .week {
      --aula-bleed: var(--aula-space-2);
    }
  }
  .day-row:not(.focus-day) > summary {
    margin-inline: calc(-1 * var(--aula-bleed));
  }
  .daycol {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 40px;
  }
  .daycol .number {
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
    font-variant-numeric: tabular-nums;
  }
  .daycol ha-icon {
    --mdc-icon-size: 24px;
  }
  .row-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .line-1 {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    font-variant-numeric: tabular-nums;
  }
  .line-1 .hours {
    font-weight: var(--aula-normal);
  }
  .line-1 .hours ha-icon {
    display: none;
  }
  .relation {
    margin-inline-start: auto;
  }
  .weekend-name,
  .holiday-name {
    font-weight: var(--aula-medium);
  }
  .line-2 {
    display: flex;
    flex-wrap: wrap;
    gap: 2px var(--aula-space-3);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .line-2 .fact {
    font-weight: var(--aula-normal);
  }
  .line-2 ha-icon {
    --mdc-icon-size: 14px;
  }
  .day-row > summary .chevron {
    flex: none;
  }
  .past .line-1,
  .past .number {
    color: var(--aula-text-2);
  }
  /* Today's bar is on the edge a row's fill and an open day's frame share, closed or open. */
  .today-row,
  .focus-day.today {
    position: relative;
  }
  .focus-day.today::before {
    inset-inline-start: 0;
  }
  .today-row::before {
    inset-inline-start: calc(-1 * var(--aula-bleed));
  }
  .today-row::before,
  .focus-day.today::before {
    content: "";
    position: absolute;
    inset-block: 0;
    width: 4px;
    border-radius: var(--aula-radius) 0 0 var(--aula-radius);
    background: var(--aula-accent);
  }
  .holiday-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    min-height: var(--aula-target);
    /* No fill to reach out, so its date steps in to the others'. */
    padding: var(--aula-space-2) calc(var(--aula-space-3) - var(--aula-bleed));
  }
  /*
   * An open day is framed, the focus day and any other the user opens alike. The frame reaches
   * out as far as a closed row's fill, so that its date stays in the column of the others.
   */
  .focus-day,
  .day-row[open] {
    container: day / inline-size;
    margin: var(--aula-space-2) calc(-1 * var(--aula-bleed));
    border-radius: var(--aula-radius);
    background: var(--aula-fill-faint);
  }
  .day-row[open] > summary {
    margin-inline: 0;
  }
  .focus-day > summary {
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-3);
    padding: var(--aula-space-3);
  }
  /* A step above the day's block headers. */
  .open-title,
  .weekend-title {
    font-size: var(--aula-font-xl);
    font-weight: var(--aula-medium);
  }
  /* The focus day's title is a line with how far ahead it is, a step below the week's weight. */
  .focus-day .heading {
    flex-direction: row;
    align-items: baseline;
  }
  .open-title {
    flex: 1;
    font-size: var(--aula-font-l);
  }
  /* An open day's timetable stands first, between lines. */
  .day-body [data-block="timetable"] {
    padding-block: var(--aula-space-3);
    border-block: 1px solid var(--aula-line);
  }
  .focus-day .hero-text {
    gap: var(--aula-space-1);
  }
  .day-body {
    padding: 0 var(--aula-space-3) var(--aula-space-3);
  }
  .day-row:not(.focus-day) > .day-body {
    padding-top: var(--aula-space-2);
  }
  /* An open day's Remember sits close under its bar, the timetable's line moving below it. */
  .day-body [data-block="timetable"]:has(+ [data-block="task"] .note-pack) {
    padding-bottom: 0;
    border-bottom: 0;
  }
  .day-body [data-block="timetable"] + [data-block="task"]:has(.note-pack) {
    margin-top: calc(-1 * var(--aula-space-3));
  }
  .weekend-day + .weekend-day {
    margin-top: var(--aula-space-6);
  }
  .facts + .blocks {
    margin-top: var(--aula-space-4);
  }
  .weekend-title {
    margin-bottom: var(--aula-space-2);
  }
  .weekend-item {
    min-width: 0;
  }
  .rows > li:has(> .focus-day, > .day-row[open]) + li,
  .rows > li + li:has(> .focus-day, > .day-row[open]) {
    border-top-color: transparent;
  }
  /* A week's rows need wider columns; one child's open day spreads its blocks. */
  .week .several {
    --aula-column: 340px;
  }
  @container day (min-width: 600px) {
    .week .one .day-body .blocks {
      display: block;
      columns: 2;
      column-gap: var(--aula-space-8);
    }
    .week .one .day-body .blocks > .block {
      break-inside: avoid;
      margin-bottom: var(--aula-space-6);
    }
  }
  /* The week's changes to what is brought, under its days, as quiet as a fold. */
  .week-changes {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
    margin-top: var(--aula-space-4);
    padding-top: var(--aula-space-3);
    border-top: 1px solid var(--aula-line);
  }
  .week-changes-head {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    margin: 0;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    --mdc-icon-size: 16px;
  }
`;

/** The rows of the cards that act, and their headings and folds. */
export const familyRows = css`
  /* The cards that act: a row for each child or thing, which opens its window. */
  .family-card {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .family-rows {
    display: flex;
    flex-direction: column;
    margin: 0 calc(-1 * var(--aula-space-2));
  }
  .family-head {
    margin: 0;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
  }
  .label.count {
    background: none;
    box-shadow: inset 0 0 0 1px var(--aula-line);
    color: var(--aula-text-2);
  }
  .family-fold > summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 44px;
    color: var(--aula-text-2);
    list-style: none;
    cursor: pointer;
  }
  .family-fold > summary::-webkit-details-marker {
    display: none;
  }
  .family-fold[open] > summary .chevron {
    transform: rotate(180deg);
  }
  .family-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-3);
    box-sizing: border-box;
    width: 100%;
    min-height: 56px;
    padding: var(--aula-space-2);
    border: 0;
    border-radius: var(--aula-radius);
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
  }
  li.family-row {
    border-radius: 0;
  }
  button.family-row {
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  @media (hover: hover) {
    button.family-row:hover {
      background: var(--aula-fill-muted);
    }
  }
  button.family-row:active {
    background: var(--aula-fill-strong);
  }
  .family-rows > li + li {
    border-top: 1px solid var(--aula-line);
  }
  /* A narrow card puts a row's label and chevron under its text rather than squeeze the text. */
  .family-text {
    display: flex;
    flex: 1 1 9em;
    flex-direction: column;
    gap: 2px;
    min-width: min(9em, 100%);
  }
  .family-title {
    font-weight: var(--aula-medium);
    overflow-wrap: anywhere;
  }
  .family-sub {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .chevron-end {
    margin-inline-start: auto;
  }
  .family-open {
    display: flex;
    flex: 1 1 9em;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .answered-mark {
    color: var(--success-color, #43a047);
  }
`;

/** The opening hours: today's, this week's and next week's, and the days closed ahead. */
export const hoursStyles = css`
  .hours-section {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
    margin-top: var(--aula-space-4);
    padding-top: var(--aula-space-4);
    border-top: 1px solid var(--aula-line);
  }
  /* The opening hours: today's at the top, the two weeks side by side where there is room, and
     the closed days as rows. */
  .hours-only {
    margin-inline-start: auto;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: normal;
    text-align: end;
  }
  .hours-place {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .hours-place + .hours-place {
    padding-top: var(--aula-space-3);
    border-top: 1px solid var(--aula-line);
  }
  .hours-place-head {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    margin: 0;
    font-size: inherit;
    font-weight: inherit;
  }
  .hours-today {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-2);
    margin: 0;
    padding: var(--aula-space-2) var(--aula-space-3);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-faint);
    font-size: var(--aula-font-l);
    --mdc-icon-size: 20px;
  }
  .hours-today.is-closed {
    background: var(--aula-warning-fill);
  }
  .hours-today strong {
    font-weight: var(--aula-medium);
  }
  .hours-weeks {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: var(--aula-space-3) var(--aula-space-4);
  }
  .hours-week-head {
    margin: 0 0 var(--aula-space-1);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
  }
  .hours-days {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .hours-days > li {
    display: flex;
    gap: var(--aula-space-3);
  }
  .hours-when {
    flex: 0 0 auto;
    min-width: 4.5em;
    color: var(--aula-text-2);
    white-space: nowrap;
  }
  .hours-days > li.is-today .hours-when {
    color: var(--aula-accent);
    font-weight: var(--aula-medium);
  }
  .hours-days > li.is-closed .hours-time {
    color: var(--aula-text-2);
  }
  .hours-time {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--aula-space-2);
    min-width: 0;
  }
  .hours-why {
    min-width: 0;
  }
  .hours-none {
    margin: 0;
    color: var(--aula-text-2);
  }
  .hours-closed-icon {
    color: var(--aula-text-2);
  }
`;

/**
 * The family's cards: children's faces, the children's bar, the overview's looks, the Important
 * page and the cards that act on Aula. Colour is only the subjects' and a warning's.
 */
export const family = css`
  /* Refresh stands quietly at the end of a line of its own, above what it reads again. */
  .refresh-line {
    display: flex;
    justify-content: flex-end;
    margin-block-end: var(--aula-space-2);
  }
  .text-button.refresh-button {
    min-height: 32px;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  :is(.refresh-button, .msg-send) .is-turning {
    animation: turn 1s linear infinite;
  }
  @keyframes turn {
    to {
      transform: rotate(360deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    :is(.refresh-button, .msg-send) .is-turning {
      animation: none;
    }
  }
  .face {
    flex: none;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: var(--aula-face, 40px);
    height: var(--aula-face, 40px);
    border-radius: 50%;
    object-fit: cover;
    /* As Aula shows a child's picture: an upright school photo has the face near its top. */
    object-position: 50% 4%;
    background: var(--aula-fill-strong);
    font-size: calc(var(--aula-face, 40px) * 0.4);
    font-weight: var(--aula-bold);
    line-height: 1;
  }

  /* The children's bar: a face for each child, a tick on each shown, and the looks. */
  .kids-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-2) var(--aula-space-4);
  }
  .kids-bar > .kids-back {
    flex: 0 0 100%;
    justify-content: flex-start;
    padding-inline: 0;
  }
  .kid-faces {
    display: flex;
    flex-wrap: wrap;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  .kid-face {
    --aula-face: 40px;
    display: inline-flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-height: var(--aula-target);
    padding: 0 var(--aula-space-4) 0 var(--aula-space-1);
    border: 0;
    border-radius: 999px;
    background: var(--aula-fill-muted);
    color: var(--aula-text);
    font: inherit;
    font-weight: var(--aula-medium);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .kid-face[aria-pressed="false"] {
    background: none;
    box-shadow: inset 0 0 0 1px var(--aula-line);
    color: var(--aula-text-2);
    font-weight: var(--aula-normal);
  }
  .kid-face[aria-pressed="false"] .face {
    filter: grayscale(1);
    opacity: 0.45;
  }
  .kid-pic {
    position: relative;
    display: inline-flex;
  }
  .kid-tick {
    position: absolute;
    inset-inline-end: -2px;
    bottom: -2px;
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--aula-text);
    box-shadow: 0 0 0 2px var(--aula-surface);
    --mdc-icon-size: 12px;
  }
  .kid-tick ha-icon {
    color: var(--aula-surface);
  }
  .looks {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: 999px;
    background: var(--aula-fill-muted);
  }
  .look {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--aula-space-2);
    min-width: calc(var(--aula-target) - 6px);
    min-height: calc(var(--aula-target) - 6px);
    padding: 0 var(--aula-space-3);
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--aula-text-2);
    font: inherit;
    font-weight: var(--aula-medium);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .look[aria-pressed="true"] {
    background: var(--aula-surface);
    box-shadow: var(--ha-box-shadow-s, 0 1px 2px rgba(0, 0, 0, 0.15));
    color: var(--aula-text);
  }
  .look[aria-pressed="true"] ha-icon {
    color: var(--aula-text);
  }
  @container aula (max-width: 559px) {
    .look {
      padding: 0;
    }
    .look-name {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }

  .face.mini {
    --aula-face: 24px;
    box-shadow: 0 0 0 2px var(--aula-surface);
  }
  .face.window-face {
    --aula-face: 48px;
  }

  /* Buttons of the windows and the cards that act: one filled for what is sent, the rest quiet. */
  .filled-button,
  .text-button,
  .choice {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--aula-space-2);
    min-height: var(--aula-target);
    padding: 0 var(--aula-space-6);
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--aula-text);
    font: inherit;
    font-weight: var(--aula-medium);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .filled-button {
    background: var(--aula-text);
    color: var(--aula-surface);
  }
  .filled-button ha-icon {
    color: inherit;
  }
  .filled-button.danger {
    background: var(--error-color, #db4437);
    color: #fff;
  }
  .filled-button.tonal {
    background: var(--aula-fill-muted);
    color: var(--aula-text);
  }
  /* Absence's two ways in side by side, as wide as the card allows. */
  .absence-actions {
    display: grid;
    max-width: 560px;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: var(--aula-space-3);
  }
  .absence-actions .filled-button {
    justify-content: center;
  }
  .text-button {
    padding: 0 var(--aula-space-4);
  }
  .done-action {
    align-items: center;
    min-height: var(--aula-target);
    margin: 0;
    padding: 0 var(--aula-space-6);
  }
  .choice {
    min-height: 40px;
    padding: 0 var(--aula-space-4);
    box-shadow: inset 0 0 0 1px var(--aula-line);
    font-weight: var(--aula-normal);
  }
  .choice[aria-pressed="true"] {
    background: var(--aula-text);
    box-shadow: none;
    color: var(--aula-surface);
    font-weight: var(--aula-medium);
  }
  /* A face in a chip shares the centre of the chip's round end, as in the children's bar: an
     inset as wide on its left as above and below it. */
  .face-choice {
    padding-inline-start: var(--aula-space-1);
  }
  .face-choice .face {
    --aula-face: calc(40px - 2 * var(--aula-space-1));
    box-shadow: none;
  }
  .icon-choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--aula-space-2);
  }
  .icon-choice {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--aula-target);
    height: var(--aula-target);
    border: 0;
    border-radius: var(--aula-radius);
    background: none;
    box-shadow: inset 0 0 0 1px var(--aula-line);
    color: var(--aula-text);
    cursor: pointer;
    --mdc-icon-size: 24px;
    -webkit-tap-highlight-color: transparent;
  }
  .icon-choice ha-icon {
    color: var(--aula-text);
  }
  /* A chosen icon, as a chosen choice's text, is the surface's colour on the text's. */
  .icon-choice[aria-pressed="true"] ha-icon,
  .choice[aria-pressed="true"] ha-icon {
    color: var(--aula-surface);
  }
  .icon-choice[aria-pressed="true"] {
    background: var(--aula-text);
    box-shadow: none;
  }
  .icon-more ha-icon {
    color: var(--aula-text-2);
  }
  .choice[aria-pressed="false"] .face {
    filter: grayscale(1);
    opacity: 0.5;
  }
  .icon-button {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--aula-target);
    height: var(--aula-target);
    margin-inline-end: calc(-1 * var(--aula-space-2));
    border: 0;
    border-radius: 50%;
    background: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  /* A button that waits for the connection looks as one that cannot be used. */
  :is(.filled-button, .text-button, .choice, .icon-button, .icon-choice):is(
    :disabled,
    [aria-disabled="true"]
  ),
  :is(.nx-chip-tick, .nx-task-tick, .nx-done-tick, .nx-tile-tick)[aria-disabled="true"] {
    opacity: 0.4;
    cursor: default;
  }
  @media (hover: hover) {
    :is(
        .text-button,
        .choice[aria-pressed="false"],
        .icon-button,
        .icon-choice:not([aria-pressed="true"])
      ):not(:disabled):hover {
      background: var(--aula-fill-muted);
    }
    .filled-button:not(:disabled):hover {
      opacity: 0.85;
    }
  }
  :is(
      .text-button,
      .choice[aria-pressed="false"],
      .icon-button,
      .icon-choice:not([aria-pressed="true"])
    ):not(:disabled):active {
    background: var(--aula-fill-strong);
  }

  /* The parts of a window that acts. */
  .window-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: var(--aula-fill-muted);
    --mdc-icon-size: 24px;
  }
  .window-icon ha-icon {
    color: var(--aula-text);
  }
  .window-note,
  .info-line,
  .done-line,
  .route,
  .empty-line {
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-2);
    line-height: var(--aula-paragraph);
  }
  .window-note,
  .empty-line {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .window-note ha-icon,
  .info-line ha-icon,
  .route ha-icon {
    margin-top: 0.15em;
  }
  .done-line,
  .route.aula,
  .route.tabulex {
    align-items: center;
    font-weight: var(--aula-medium);
  }
  .done-line ha-icon,
  .route.aula ha-icon,
  .route.tabulex ha-icon {
    color: var(--success-color, #43a047);
  }
  .done-line .text-button {
    margin-inline-start: auto;
  }
  .empty-line {
    align-items: center;
    font-size: var(--aula-font-m);
  }
  .window-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--aula-space-2);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  .field-label {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
  .field-help {
    margin: 0;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .field-count {
    align-self: flex-end;
    color: var(--aula-text-2);
    font-size: var(--aula-font-xs);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: var(--aula-space-2);
  }
  .text-input {
    box-sizing: border-box;
    width: 100%;
    min-height: var(--aula-target);
    padding: var(--aula-space-2) var(--aula-space-3);
    border: 1px solid var(--aula-line);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-faint);
    color: var(--aula-text);
    font: inherit;
    line-height: var(--aula-paragraph);
    color-scheme: light dark;
  }
  textarea.text-input {
    resize: vertical;
  }
  .text-input:focus-visible {
    outline: 2px solid var(--aula-text);
    outline-offset: -1px;
  }
  .date-fields {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: var(--aula-space-3);
  }
  .date-field {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  /* iOS gives a date field a width of its own, wider than its column, unless it drops its own look. */
  .date-field .text-input {
    min-width: 0;
    -webkit-appearance: none;
    appearance: none;
  }
  /* The sick window: what the report does, said once above the message. */
  .sick-summary {
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-3);
    padding: var(--aula-space-3) var(--aula-space-4);
    border-radius: var(--aula-radius);
    background: var(--aula-warning-fill);
    --mdc-icon-size: 22px;
  }
  .sick-summary-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .sick-summary-text strong {
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
  }
  .sick-summary-text > span {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-3);
    width: 100%;
    min-height: var(--aula-target);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .switch {
    position: relative;
    flex: none;
    width: 44px;
    height: 24px;
    border-radius: 999px;
    background: var(--aula-fill-strong);
  }
  .switch::after {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--aula-surface);
    content: "";
  }
  .switch-row[aria-checked="true"] .switch {
    background: var(--aula-text);
  }
  .switch-row[aria-checked="true"] .switch::after {
    left: auto;
    right: 3px;
  }
  .thread-chosen {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    padding: var(--aula-space-2) var(--aula-space-3);
    border: 1px solid var(--aula-line);
    border-radius: var(--aula-radius);
  }
  .thread-chosen .text-button {
    margin-inline-start: auto;
  }
  .threads {
    display: flex;
    flex-direction: column;
    border: 1px solid var(--aula-line);
    border-radius: var(--aula-radius);
  }
  .thread {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    min-height: var(--aula-target);
    padding: var(--aula-space-2) var(--aula-space-3);
    cursor: pointer;
  }
  .thread + .thread {
    border-top: 1px solid var(--aula-line);
  }
  .thread input {
    flex: none;
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--aula-text);
  }
  .thread.closed {
    color: var(--aula-text-2);
    cursor: default;
  }
  .thread-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .thread-subject {
    font-weight: var(--aula-medium);
    overflow-wrap: anywhere;
  }
  .thread-meta {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .answer-days {
    display: flex;
    flex-direction: column;
  }
  .answer-day {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-2) var(--aula-space-3);
    padding: var(--aula-space-2) 0;
  }
  .answer-day + .answer-day {
    border-top: 1px solid var(--aula-line);
  }
  .answer-date {
    flex: 1 1 8em;
    font-weight: var(--aula-medium);
  }
  .answer-times {
    display: flex;
    flex-basis: 100%;
    gap: var(--aula-space-3);
  }
  .answer-split {
    display: flex;
    flex-basis: 100%;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .answer-child {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-2) var(--aula-space-3);
  }
  .answer-who {
    display: inline-flex;
    flex: 1 1 6em;
    align-items: center;
    gap: var(--aula-space-2);
  }
  .answer-for {
    display: flex;
    flex-basis: 100%;
    align-items: center;
    gap: var(--aula-space-2);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .text-button.answer-split-toggle {
    min-height: 32px;
    margin-inline-start: auto;
    padding: 0 var(--aula-space-2);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-normal);
  }
  .answer-time {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--aula-space-1);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }

  ${familyRows}
  .family-card > .window-actions {
    justify-content: flex-start;
  }

  /* The overview. */
  .overview,
  .ov-main,
  .ov-aside {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-4);
  }
  /* A wide card: the children's day the whole height, the pages and what is coming beside it. Its
     width is in the card's own text size, so that larger text needs a wider card. */
  @container aula (min-width: 78em) {
    .overview {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 320px;
      align-items: start;
      column-gap: var(--aula-space-6);
    }
    .ov-aside {
      padding-inline-start: var(--aula-space-6);
      border-inline-start: 1px solid var(--aula-line);
    }
    .ov-aside .ov-nav {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--aula-space-1);
      padding-top: 0;
      border-top: 0;
    }
    .ov-aside .ov-tile {
      flex-direction: row;
      justify-content: flex-start;
      gap: var(--aula-space-3);
      min-height: 52px;
      padding: 0 var(--aula-space-3);
      background: var(--aula-fill-muted);
      font-size: var(--aula-font-m);
    }
    .ov-aside .ov-coming {
      padding-top: 0;
      border-top: 0;
    }
    /* In a row the count stands at the tile's end, not on its icon. */
    .ov-aside .ov-tile-icon {
      display: contents;
    }
    .ov-aside .ov-tile > span:not(.ov-tile-icon) {
      order: 1;
    }
    .ov-aside .ov-badge {
      position: static;
      order: 2;
      margin-inline-start: auto;
    }
  }
  .ov-title {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--aula-space-2);
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
  }
  .ov-title .quiet {
    font-size: var(--aula-font-s);
    font-weight: var(--aula-normal);
  }
  .ov-title-row {
    display: flex;
    align-items: center;
    min-height: 32px;
    gap: var(--aula-space-2);
  }
  .ov-title-row .ov-title {
    flex: 1;
    min-width: 0;
  }
  .ov-title.is-browsed .ov-day-word {
    text-decoration: underline 3px var(--aula-accent);
    text-underline-offset: 4px;
  }
  .ov-days {
    display: flex;
    align-items: center;
    gap: var(--aula-space-1);
    flex: none;
    margin-inline-start: auto;
    margin-block: -4px;
  }
  .ov-step {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--aula-fill-faint);
    color: var(--aula-text);
    cursor: pointer;
  }
  .ov-step:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .ov-step ha-icon {
    --mdc-icon-size: 20px;
  }
  .ov-back {
    height: 28px;
    padding: 0 var(--aula-space-3);
    border: 1.5px solid var(--aula-accent);
    border-radius: 14px;
    background: transparent;
    color: var(--aula-text);
    font: inherit;
    font-size: var(--aula-font-s);
    cursor: pointer;
  }
  .ov-rows,
  .ov-row,
  .ov-col,
  .ov-panel {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  .ov-rows {
    gap: var(--aula-space-3);
  }
  .ov-row + .ov-row {
    padding-top: var(--aula-space-3);
    border-top: 1px solid var(--aula-line);
  }
  .ov-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: start;
    column-gap: var(--aula-space-2);
    row-gap: var(--aula-space-1);
  }
  .ov-head-main {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  /* The presence stands under the name, beside the face. */
  .ov-head-who {
    display: grid;
    grid-template-columns: var(--ov-face) minmax(0, 1fr);
    grid-template-rows: auto auto;
    column-gap: var(--aula-space-3);
    --ov-face: 48px;
  }
  .ov-head-who > .ov-who {
    grid-area: 1 / 1 / 3 / 3;
    align-self: center;
    gap: var(--aula-space-3);
  }
  .ov-head-who > .ov-who .face {
    --aula-face: var(--ov-face);
  }
  .ov-head-state {
    display: flex;
    flex-wrap: wrap;
    grid-area: 2 / 2;
    align-items: center;
    gap: var(--aula-space-1) var(--aula-space-2);
    min-width: 0;
  }
  .ov-head-state:empty {
    display: none;
  }
  /* With the presence under it, the name keeps to the top half of the face. */
  .ov-head-who:has(> .ov-head-state:not(:empty)) .ov-name {
    margin-bottom: 34px;
  }
  .ov-head-state > .presence {
    min-height: 28px;
  }
  /* What the day waits for, large: the word light, the time bold. */
  .ov-big {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0 var(--aula-space-2);
    min-width: 0;
    font-variant-numeric: tabular-nums;
  }
  .ov-big-label {
    color: var(--aula-text-2);
    font-size: var(--aula-font-l);
  }
  .ov-big-value {
    font-size: var(--aula-font-xl);
    font-weight: var(--aula-bold);
  }
  /* The rest in one line across the whole head, ending in an ellipsis; a tap shows it whole. */
  .ov-head > .ov-small {
    grid-column: 1 / -1;
    display: block;
    overflow: hidden;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ov-small > .is-day {
    color: var(--aula-text);
    font-weight: var(--aula-medium);
  }
  .ov-small > :is(.is-early, .is-closed) {
    padding: 0 var(--aula-space-1);
    border-radius: 4px;
    background: var(--aula-warning-fill);
    color: var(--aula-text);
    font-weight: var(--aula-medium);
  }
  /* What the overview shows opens its window at a tap, looking as the text it is. */
  :is(.ov-who, .ov-school, .ov-sick, .ov-plan-open, .ov-big, .ov-small) {
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--aula-radius);
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  @media (hover: hover) {
    :is(.ov-who, .ov-school, .ov-plan-open, .ov-big, .ov-small):hover :is(.ov-name, span) {
      text-decoration: underline;
    }
  }
  .ov-school {
    font-variant-numeric: tabular-nums;
  }
  .ov-plan-open {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--aula-space-2);
    min-width: 0;
    min-height: 32px;
  }
  .ov-who {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-width: 0;
  }
  .ov-who .face {
    --aula-face: 36px;
  }
  /* A long name ends in an ellipsis rather than taking a second line. */
  .ov-name {
    min-width: 0;
    overflow: hidden;
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ov-clock {
    flex: none;
    width: 112px;
    height: 112px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    color: inherit;
  }
  button.ov-clock {
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .ov-clock-face {
    display: block;
    width: 100%;
    height: 100%;
  }
  .clock-rim {
    fill: var(--aula-fill-muted);
    stroke: var(--aula-line);
    stroke-width: 1;
  }
  .clock-zoom {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--aula-space-4);
    width: 100%;
    padding: var(--aula-space-4);
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
  }
  .clock-zoom .ov-clock-face {
    width: min(100%, 70vh, 440px);
    height: auto;
  }
  .clock-zoom-hours {
    font-size: calc(var(--aula-font-2xl) * 1.5);
    font-weight: var(--aula-bold);
    font-variant-numeric: tabular-nums;
  }
  .clock-school {
    fill: none;
    stroke: var(--aula-accent);
    stroke-width: 8;
    stroke-linecap: butt;
  }
  .clock-tick {
    stroke: var(--aula-text-2);
    stroke-width: 1;
  }
  .clock-mark {
    stroke: var(--aula-text);
    stroke-width: 2;
    stroke-linecap: round;
  }
  .clock-hour {
    fill: var(--aula-text);
    font-size: 9.5px;
    font-weight: 700;
    text-anchor: middle;
    dominant-baseline: central;
  }
  .clock-hour-hand,
  .clock-minute-hand {
    stroke: var(--aula-text);
    stroke-linecap: round;
  }
  .clock-hour-hand {
    stroke-width: 5;
  }
  .clock-minute-hand {
    stroke-width: 2.5;
  }
  .clock-pin {
    fill: var(--aula-text);
  }
  .clock-dot circle {
    fill: var(--aula-text-2);
    stroke: var(--aula-surface);
    stroke-width: 2.5;
  }
  .clock-dot.late circle {
    fill: var(--aula-warning);
  }
  .clock-dot.home circle {
    fill: var(--aula-success);
  }
  .clock-dot text {
    fill: var(--aula-surface);
    font-size: 9px;
    font-weight: 700;
    text-anchor: middle;
    dominant-baseline: central;
  }

  .pack-none {
    color: var(--aula-text-2);
  }

  /* The coming and going of the day that matters: one quiet line, Ret at its end. */
  .ov-plan {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    margin: 0;
    color: var(--aula-text-2);
    --mdc-icon-size: 1.15em;
  }
  /* The week's number and days at the start; the steps keep to the end, in reach of a thumb. */
  .plan-nav {
    margin: 0 calc(-1 * var(--aula-space-2));
  }
  .plan-week {
    margin-inline-end: auto;
    padding-inline-start: var(--aula-space-2);
    font-weight: var(--aula-medium);
  }
  .plan-nav .nav-today {
    margin-inline-end: 0;
  }
  .plan-nav .nav-step:disabled {
    opacity: 0.38;
    cursor: default;
  }
  .plan-child {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    margin-top: var(--aula-space-2);
  }
  .plan-edit {
    margin-inline-start: auto;
    color: var(--aula-text-2);
    --mdc-icon-size: 18px;
  }
  /* A repeat that overwrites times saved before is said in the warning's colour. */
  .window-note.overlap {
    padding: var(--aula-space-2) var(--aula-space-3);
    border-radius: var(--aula-radius);
    background: var(--aula-warning-fill);
    color: var(--aula-text);
  }
  .window-note.overlap ha-icon {
    color: var(--aula-warning);
  }
  .text-button.danger {
    align-self: flex-start;
    color: var(--error-color, #db4437);
  }
  @media (hover: hover) {
    button:is(.presence, .ov-tile):hover {
      background: var(--aula-fill-strong);
    }
  }
  button:is(.presence, .ov-tile):active {
    background: var(--aula-fill-strong);
  }
  .presence {
    display: inline-flex;
    align-items: center;
    gap: var(--aula-space-1);
    min-height: 32px;
    padding: 0 var(--aula-space-3) 0 var(--aula-space-2);
    border: 0;
    border-radius: 999px;
    background: var(--aula-fill-muted);
    color: var(--aula-text);
    font: inherit;
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --mdc-icon-size: 16px;
  }
  .presence ha-icon {
    color: var(--aula-text);
  }
  .presence.here {
    background: var(--aula-success-fill);
  }
  .presence.here ha-icon {
    color: var(--aula-success);
  }
  .presence.late {
    background: var(--aula-warning-fill);
  }
  .presence.late ha-icon {
    color: var(--aula-warning);
  }
  .presence.home,
  .presence.away,
  .presence.unknown {
    background: none;
    box-shadow: inset 0 0 0 1px var(--aula-line);
    color: var(--aula-text-2);
  }
  .presence:is(.sick, .ask) {
    background: var(--aula-warning-fill);
  }
  .presence:is(.sick, .ask) ha-icon {
    color: var(--aula-warning);
  }
  .ov-cols,
  .ov-board {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    gap: var(--aula-space-4) var(--aula-space-6);
  }
  .board-head {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  /* The change window: the day's list in parts, each thing a row with what can be done to it. */
  .pack-part {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .pack-part-title {
    margin: 0;
  }
  .pack-list {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .pack-line {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    min-height: var(--aula-target);
    padding-inline: var(--aula-space-3) var(--aula-space-1);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-faint);
    --mdc-icon-size: 20px;
  }
  /* Every line's icon in one box, so that the names stay in line whatever the icon's size. */
  .pack-line-lead {
    display: grid;
    flex: none;
    place-items: center;
    width: 30px;
    height: 30px;
    margin-inline: -5px;
    color: var(--aula-text-2);
  }
  .pack-line .icon-button {
    margin-inline-end: 0;
  }
  /* A thing's icon that can be chosen: on a tinted square, which tells it opens, with a full target. */
  .pack-line-icon {
    position: relative;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: var(--aula-fill-muted);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .pack-line-icon:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .pack-line-icon::before {
    position: absolute;
    inset: calc((30px - var(--aula-target)) / 2);
    content: "";
  }
  .pack-line-icon[aria-expanded="true"] {
    color: var(--primary-color);
    box-shadow: inset 0 0 0 1.5px var(--primary-color);
  }
  .pack-line-icons {
    padding: var(--aula-space-1) var(--aula-space-3) var(--aula-space-2);
  }
  .pack-line .text-button {
    flex: none;
    min-height: 36px;
    padding: 0 var(--aula-space-3);
  }
  .pack-line-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    padding-block: var(--aula-space-1);
    overflow-wrap: anywhere;
  }
  .pack-line-text small {
    color: var(--aula-text-2);
    font-size: var(--aula-font-xs);
  }
  .pack-line.gone .pack-line-name {
    color: var(--aula-text-2);
    text-decoration: line-through;
  }
  .pack-line.swapped {
    box-shadow: inset 0 0 0 1.5px var(--info-color, #039be5);
  }
  .pack-line.new {
    box-shadow: inset 0 0 0 1.5px var(--success-color, #43a047);
  }
  /* What a thing holds, under it. */
  .pack-holds {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    margin-inline-start: var(--aula-space-6);
  }
  .pack-add-line {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-height: 40px;
    padding: 0 var(--aula-space-3);
    border: 1px dashed var(--aula-line);
    border-radius: var(--aula-radius);
    background: none;
    color: var(--aula-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
    --mdc-icon-size: 18px;
  }
  .pack-add-line:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .text-button.pack-lesson {
    align-self: flex-start;
  }
  .pack-summary {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    margin: 0;
    padding: var(--aula-space-3);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-faint);
    list-style: none;
    font-size: var(--aula-font-s);
    overflow-wrap: anywhere;
  }
  .pack-idle {
    color: var(--aula-text-2);
  }
  .pack-parts {
    display: grid;
    gap: inherit;
    transition: opacity 0.15s;
  }
  .pack-parts[aria-busy="true"] {
    opacity: 0.6;
    transition-delay: 0.3s;
  }
  .pack-preview-failed {
    display: grid;
    gap: var(--aula-space-2);
    justify-items: start;
  }
  .pack-period {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
    gap: var(--aula-space-3);
  }
  .pack-pick-title {
    margin: 0;
    font-size: var(--aula-font-l);
  }

  .ov-panel {
    gap: var(--aula-space-3);
  }
  .ov-panel .ov-head-who {
    --ov-face: 64px;
  }
  .ov-panel .ov-name {
    font-size: var(--aula-font-2xl);
  }
  .ov-panel .ov-big-label {
    font-size: var(--aula-font-xl);
  }
  .ov-panel .ov-big-value {
    font-size: var(--aula-font-2xl);
  }
  .ov-panel .ov-clock {
    width: 104px;
    height: 104px;
  }
  .board-tiles {
    display: flex;
    flex-wrap: wrap;
    gap: var(--aula-space-2);
  }
  /* A child reads a tile by its icon, large beside the word at the card's own size; the word is
     always whole, and a tile grows wider for a long word rather than shrink it. */
  .board-subject,
  .board-thing {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--aula-space-1);
    box-sizing: border-box;
    min-width: 88px;
    max-width: 100%;
    height: 88px;
    padding: var(--aula-space-1) var(--aula-space-2);
    border: 0;
    border-radius: 12px;
    font: inherit;
    font-size: var(--aula-font-l);
    font-weight: var(--aula-bold);
    line-height: 1.1;
    text-align: center;
  }
  .board-subject > ha-icon,
  .board-thing > ha-icon {
    --mdc-icon-size: 44px;
  }
  .board-subject > span,
  .board-thing > span:not(.sr) {
    max-width: 100%;
    white-space: nowrap;
  }
  button.board-subject {
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .board-subject {
    background: var(--subject, var(--aula-fill-strong));
    color: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0);
  }
  .board-subject ha-icon {
    color: inherit;
  }
  .board-thing {
    position: relative;
    box-shadow: inset 0 0 0 3px var(--subject, var(--aula-text));
  }
  .board-thing-for {
    position: absolute;
    top: 6px;
    left: 6px;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--subject, var(--aula-fill-strong));
    color: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0);
  }
  .board-thing .board-thing-for ha-icon {
    --mdc-icon-size: 14px;
    color: inherit;
  }
  .board-thing > ha-icon {
    color: var(--aula-text);
  }
  button.board-thing {
    background: none;
    color: var(--aula-text);
  }
  .board-thing > .thing-more {
    position: absolute;
    top: 6px;
    right: 6px;
    --mdc-icon-size: 20px;
    color: var(--aula-text-2);
  }

  .due-day.is-later::before {
    background: var(--aula-line);
  }

  /* A line runs down from the flag through the first day's notes; a later day has a dot on a
     quiet line. The line sits under the flag's middle. */
  .due-day {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    padding-inline-start: 44px;
  }
  .due-day::before {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 14px;
    width: 4px;
    border-radius: 999px;
    background: var(--aula-line);
    content: "";
  }
  .due-day.is-first::before {
    background: var(--aula-warning);
  }

  .due-dot {
    position: absolute;
    top: 4px;
    inset-inline-start: 9px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--aula-text-2);
    box-shadow: 0 0 0 3px var(--aula-surface);
    content: "";
  }
  .due-head {
    margin: 0;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
  }
  .is-first > .due-head {
    color: var(--aula-text);
  }

  /* In the window, the flag starts the first day's line, and the heading stands beside it. */
  .due-day {
    gap: var(--aula-space-2);
    padding-block-end: var(--aula-space-3);
  }
  .due-day.is-first::before {
    top: 16px;
  }
  .due-node {
    position: absolute;
    top: 0;
    inset-inline-start: 0;
    z-index: 1;
  }
  .due-day .due-dot {
    top: 9px;
    z-index: 1;
  }
  .due-head {
    display: flex;
    align-items: center;
    min-height: 32px;
    font-size: var(--aula-font-m);
  }
  .due-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--aula-space-1);
    min-width: 0;
  }
  .note-due > li.due {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    padding: var(--aula-space-2) var(--aula-space-2) var(--aula-space-2) var(--aula-space-3);
    border-radius: var(--aula-radius);
    background: color-mix(in srgb, var(--subject, var(--aula-text-2)) 14%, var(--aula-surface));
  }
  .ov-nav {
    display: grid;
    grid-template-columns: repeat(var(--tiles, 3), minmax(0, 1fr));
    gap: var(--aula-space-2);
    padding-top: var(--aula-space-3);
    border-top: 1px solid var(--aula-line);
  }
  .ov-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--aula-space-1);
    min-height: 64px;
    border: 0;
    border-radius: var(--aula-radius);
    background: none;
    color: var(--aula-text);
    font: inherit;
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --mdc-icon-size: 24px;
  }
  .ov-tile ha-icon {
    color: var(--aula-text);
  }
  .ov-tile-icon {
    position: relative;
    display: inline-flex;
  }
  .ov-badge {
    position: absolute;
    top: -6px;
    inset-inline-start: calc(100% - 6px);
    display: grid;
    place-items: center;
    box-sizing: border-box;
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--aula-text);
    color: var(--aula-surface);
    font-size: var(--aula-font-xs);
    font-weight: var(--aula-bold);
  }
  .ov-coming {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    padding-top: var(--aula-space-3);
    border-top: 1px solid var(--aula-line);
  }
  .ov-coming .block-head .quiet {
    font-size: var(--aula-font-s);
    font-weight: var(--aula-normal);
  }
  .ov-coming-row {
    position: relative;
  }
  .ov-coming-row,
  .ov-coming-row > .opens {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    width: 100%;
    min-height: 44px;
  }
  .ov-coming-row + .ov-coming-row {
    border-top: 1px solid var(--aula-line);
  }
  .ov-coming-day {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 64px;
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
  }
  .ov-coming-day > span {
    color: var(--aula-text-2);
    font-weight: var(--aula-normal);
  }
  .ov-coming-text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ov-minis {
    display: flex;
    flex: none;
  }
  .ov-minis .face + .face {
    margin-inline-start: -6px;
  }
  .ov-nav.n-1 {
    --tiles: 1;
  }
  .ov-nav.n-2 {
    --tiles: 2;
  }
  .ov-nav.n-4 {
    --tiles: 4;
  }
  .ov-nav.n-5 {
    --tiles: 5;
  }
  /* The overview of what is unread: an area a line with its count, an area's items a line each,
     and clearing quietly at the foot, out of the way of a thumb. */
  .notif {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .notif-area,
  .notif-item {
    align-items: center;
  }
  .notif-item.is-plain {
    cursor: default;
  }
  .notif-back {
    display: flex;
  }
  .notif-head {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    margin: 0;
  }
  .notif-clear {
    display: flex;
    justify-content: center;
    padding-top: var(--aula-space-4);
  }
  .notif-clear .text-button {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-normal);
  }
  .notif-facts {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    margin: var(--aula-space-3) 0;
    padding-inline-start: var(--aula-space-6);
  }
  .notif-warning {
    font-weight: var(--aula-bold);
  }
  /* The contact lists: the groups as the device's own list, a search with its glass inside, and
     a child's guardians, each with their ways to be reached and what each does a tap away. */
  .contacts {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .contact-group {
    position: relative;
    display: flex;
    align-items: center;
  }
  .contact-group > select {
    flex: 1;
    min-width: 0;
    appearance: none;
    padding-inline-end: 40px;
  }
  .contact-group-chevron {
    position: absolute;
    inset-inline-end: var(--aula-space-3);
    color: var(--aula-text-2);
    pointer-events: none;
  }
  .contact-guardian + .contact-guardian {
    margin-top: var(--aula-space-3);
  }
  .contact-guardian-top {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    margin-bottom: var(--aula-space-2);
  }
  .contact-guardian-top .person {
    --person: 48px;
  }
  .contact-guardian-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--aula-space-2);
    margin: 0;
    font-size: var(--aula-font-m);
    font-weight: 600;
  }
  .contact-guardian-relation {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: 400;
  }
  .contact-search {
    position: relative;
    display: flex;
    align-items: center;
  }
  .contact-search ha-icon {
    position: absolute;
    inset-inline-start: var(--aula-space-3);
    color: var(--aula-text-2);
    pointer-events: none;
  }
  .contact-search .text-input {
    width: 100%;
    padding-inline-start: calc(var(--aula-space-3) * 2 + 24px);
  }
  .contact-ways {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .contact-way {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    padding: var(--aula-space-2) 0;
    border-bottom: 1px solid var(--aula-line);
  }
  .contact-way-row {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
  }
  .contact-way-ask {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-2);
    padding: var(--aula-space-2) var(--aula-space-3);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-muted);
  }
  a.filled-button {
    text-decoration: none;
  }
  .contact-way:last-child {
    border-bottom: 0;
  }
  .contact-way-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
  }
  .contact-way-name {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .contact-way-value {
    align-self: flex-start;
    padding: 0;
    border: 0;
    background: none;
    color: var(--aula-accent);
    font: inherit;
    text-align: start;
    text-decoration: none;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .contact-way-links {
    display: flex;
    gap: var(--aula-space-1);
  }
  .contact-way-links .icon-button {
    margin: 0;
    background: var(--aula-fill-muted);
    color: var(--aula-text);
    text-decoration: none;
  }

  /* The reply stays at the foot of the window while the conversation scrolls. */
  .msg-composer {
    position: sticky;
    bottom: 0;
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
    margin: 0 calc(-1 * var(--detail-pad)) calc(-1 * var(--detail-foot));
    padding: var(--aula-space-3) var(--detail-pad) var(--detail-foot);
    border-top: 1px solid var(--aula-line);
    background: var(
      --ha-dialog-surface-background,
      var(--mdc-theme-surface, var(--card-background-color, #fff))
    );
  }
  .is-item .msg-composer {
    margin-top: auto;
  }
  .msg-composer:not(:has(*)) {
    display: none;
  }
  .msg-composer:has(+ .undo-bar) {
    position: static;
  }
  .msg-write {
    display: flex;
    align-items: flex-end;
    gap: var(--aula-space-2);
  }
  .msg-send {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--aula-target);
    height: var(--aula-target);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--kind);
    color: var(--aula-surface);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --mdc-icon-size: 22px;
  }
  .msg-send:is(:disabled, [aria-disabled="true"]) {
    opacity: 0.45;
    cursor: default;
  }
  textarea.msg-input {
    flex: 1;
    min-width: 0;
    border-radius: 24px;
    padding-inline: var(--aula-space-4);
    max-height: 40dvh;
    field-sizing: content;
    resize: none;
  }
  .msg-files-note {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .msg-unread-from {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    color: var(--aula-accent);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
  }
  .msg-unread-from::before,
  .msg-unread-from::after {
    content: "";
    flex: 1;
    border-top: 2px solid var(--aula-accent);
  }
  .msg-end {
    height: 0;
    margin-top: calc(-1 * var(--aula-space-3));
  }
  .msg-list {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .msg-line {
    display: flex;
    align-items: flex-end;
    gap: var(--aula-space-2);
    max-width: 90%;
  }
  .msg-line.is-own {
    align-self: flex-end;
  }
  .msg-line > .writer {
    width: 32px;
    height: 32px;
    font-size: var(--aula-font-s);
    --mdc-icon-size: 18px;
  }
  .msg {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    min-width: 0;
    padding: var(--aula-space-2) var(--aula-space-3);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-faint);
  }
  .msg.is-own {
    background: var(--kind-fill);
  }
  .msg-head {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--aula-space-2);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .msg-from {
    font-weight: var(--aula-medium);
  }
  .msg-text {
    overflow-wrap: anywhere;
  }
  .msg-note {
    align-self: center;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  /* The gallery: the albums as tiles with a cover, an album's pictures as a grid of squares, and
     one of them as large as the window allows. */
  .gallery-albums,
  .gallery-grid {
    display: grid;
    gap: var(--aula-space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .gallery-albums {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }
  .gallery-grid {
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: var(--aula-space-1);
  }
  .gallery-album {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .gallery-cover,
  .gallery-thumb,
  .gallery-slot {
    position: relative;
    display: grid;
    place-items: center;
    overflow: hidden;
    border-radius: var(--aula-radius);
    background: var(--aula-fill-muted);
  }
  .gallery-covers {
    display: grid;
    aspect-ratio: 4 / 3;
    gap: 2px;
    overflow: hidden;
    border-radius: var(--aula-radius);
  }
  .gallery-covers.is-several {
    grid-template: 1fr 1fr / 2fr 1fr;
  }
  .gallery-covers.is-several > :first-child {
    grid-row: span 2;
  }
  .gallery-covers > .gallery-cover {
    min-width: 0;
    min-height: 0;
    border-radius: 0;
  }
  .gallery-skeleton > .gallery-cover,
  .gallery-cover.gallery-skeleton {
    aspect-ratio: 4 / 3;
  }
  .gallery-about {
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-2);
  }
  /* A box shimmers while its picture comes, and stands still once it came or failed. */
  .gallery-slot,
  .gallery-skeleton,
  .gallery-cover:has(> img:not([data-loaded])),
  .gallery-thumb:has(> img:not([data-loaded])) {
    background:
      linear-gradient(
          100deg,
          transparent 30%,
          color-mix(in srgb, var(--aula-text) 10%, transparent) 50%,
          transparent 70%
        )
        0 0 / 300% 100% no-repeat,
      var(--aula-fill-muted);
    animation: aula-shimmer 1.4s linear infinite;
  }
  @keyframes aula-shimmer {
    from {
      background-position-x: 100%;
    }
    to {
      background-position-x: 0%;
    }
  }
  .gallery-skeleton-line {
    width: 60%;
    height: 1em;
    border-radius: var(--aula-radius);
  }
  .gallery-cover img[data-loaded="failed"],
  .gallery-thumb img[data-loaded="failed"] {
    visibility: hidden;
  }
  @media (prefers-reduced-motion: reduce) {
    .gallery-slot,
    .gallery-skeleton,
    .gallery-cover:has(> img:not([data-loaded])),
    .gallery-thumb:has(> img:not([data-loaded])) {
      animation: none;
    }
  }
  .gallery-cover img,
  .gallery-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .gallery-none {
    color: var(--aula-text-2);
    --mdc-icon-size: 32px;
  }
  .label.gallery-badge {
    flex: none;
    background: var(--kind-fill);
    color: var(--kind);
    font-weight: var(--aula-bold);
  }
  .gallery-title {
    font-weight: var(--aula-medium);
    overflow-wrap: anywhere;
  }
  /* A tile is too narrow for who and when on one line, which would leave the dot between them last. */
  .gallery-meta {
    display: grid;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .gallery-thumb {
    width: 100%;
    aspect-ratio: 1;
    padding: 0;
    border: 0;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .gallery-slot {
    aspect-ratio: 1;
  }
  .label.gallery-count-slot {
    width: 5em;
    background: var(--aula-fill-muted);
  }
  .gallery-play {
    position: absolute;
    color: #fff;
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.5));
    --mdc-icon-size: 36px;
  }
  .gallery-dot {
    position: absolute;
    top: var(--aula-space-1);
    right: var(--aula-space-1);
    width: 10px;
    height: 10px;
    border: 2px solid #fff;
    border-radius: 50%;
    background: var(--kind-hue, var(--aula-accent));
  }
  /* How many pictures are unseen, marked as they are on their tiles, and marking them seen. */
  .gallery-seen {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-2);
    min-height: 40px;
  }
  .gallery-seen-count {
    display: inline-flex;
    align-items: center;
    gap: var(--aula-space-2);
    color: var(--aula-text-2);
  }
  .gallery-seen-count .gallery-dot {
    position: static;
    border: 0;
  }
  .gallery-seen .text-button {
    margin-inline-end: calc(-1 * var(--aula-space-4));
  }
  .gallery-seen .done-line {
    margin: 0;
  }
  /* The viewer, as photo viewers have it: the whole screen, black, the picture as large as it
     fits, zoomed by the fingers on it and moved about; the way back at the top left,
     what can be done with the picture at the top right, and its information in a sheet from the
     bottom, or a panel at the side on a wide screen, the picture moving aside for it. */
  .viewer {
    --viewer-panel: 360px;
    box-sizing: border-box;
    width: 100vw;
    max-width: none;
    height: 100dvh;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    background: #000;
    color: #fff;
    overflow: hidden;
  }
  .viewer[open] {
    display: flex;
    flex-direction: column;
  }
  .viewer::backdrop {
    background: #000;
  }
  .viewer-stage {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    /* The stage zooms its picture itself, as Home Assistant keeps the page from zooming. */
    touch-action: none;
  }
  /* Set in the stage's box, as a height in a grid would follow the picture's own. */
  .viewer-media {
    position: absolute;
    inset: 0;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: center / contain no-repeat;
    cursor: zoom-in;
    transition: transform 0.2s ease;
    animation: viewer-in 0.2s ease-out;
  }
  .viewer-media:has(> video) {
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .viewer-media > video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .viewer-play {
    position: relative;
    display: grid;
    place-items: center;
    width: 72px;
    height: 72px;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    pointer-events: none;
  }
  .viewer-play ha-icon {
    --mdc-icon-size: 44px;
    width: 44px;
    height: 44px;
    color: inherit;
  }
  .viewer-controls {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    font-size: var(--aula-font-s);
    font-variant-numeric: tabular-nums;
  }
  .viewer-controls input {
    flex: 1;
    min-width: 0;
    height: var(--aula-target);
    margin: 0;
    accent-color: #fff;
    cursor: pointer;
  }
  .viewer-media.is-from-next {
    animation-name: viewer-from-next;
  }
  .viewer-media.is-from-previous {
    animation-name: viewer-from-previous;
  }
  @keyframes viewer-in {
    from {
      opacity: 0;
      transform: scale(0.96);
    }
  }
  @keyframes viewer-from-next {
    from {
      opacity: 0;
      transform: translateX(15%);
    }
  }
  @keyframes viewer-from-previous {
    from {
      opacity: 0;
      transform: translateX(-15%);
    }
  }
  /* A PDF's pages under each other, scrolled both ways once zoomed; two fingers are the box's own. */
  .pdf-box {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    touch-action: pan-x pan-y;
    background: #2b2b2d;
    outline: none;
  }
  .pdf-pages {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    width: calc(min(100%, 960px) * var(--pdf-zoom, 1));
    margin: 0 auto;
    padding: calc(var(--aula-target) + max(var(--aula-space-4), env(safe-area-inset-top))) 0
      env(safe-area-inset-bottom);
  }
  .pdf-page {
    background: #fff;
  }
  .pdf-page canvas {
    display: block;
    width: 100%;
    height: 100%;
  }
  .viewer.is-pdf .viewer-bar {
    padding-bottom: var(--aula-space-2);
    background: rgba(0, 0, 0, 0.75);
  }
  .viewer-stage.is-zoomed .viewer-media {
    cursor: grab;
  }
  .viewer-none {
    color: rgba(255, 255, 255, 0.7);
  }
  .viewer-bar {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    display: flex;
    align-items: center;
    gap: var(--aula-space-1);
    padding: max(var(--aula-space-2), env(safe-area-inset-top))
      max(var(--aula-space-2), env(safe-area-inset-right)) var(--aula-space-6)
      max(var(--aula-space-2), env(safe-area-inset-left));
    background: linear-gradient(rgba(0, 0, 0, 0.55), transparent);
    transition:
      opacity 0.2s ease,
      visibility 0.2s,
      right 0.25s ease;
  }
  .viewer-count {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-left: var(--aula-space-1);
    font-size: var(--aula-font-s);
    color: rgba(255, 255, 255, 0.85);
  }
  .viewer-button {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--aula-target);
    height: var(--aula-target);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: #fff;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  a.viewer-button {
    text-decoration: none;
  }
  .viewer-button:disabled {
    opacity: 0.4;
  }
  .viewer-button ha-icon {
    color: inherit;
  }
  .viewer-button:hover,
  .viewer-button.is-on {
    background: rgba(255, 255, 255, 0.18);
  }
  .viewer-step {
    position: absolute;
    top: 50%;
    background: rgba(0, 0, 0, 0.35);
    transform: translateY(-50%);
    transition:
      opacity 0.2s ease,
      visibility 0.2s;
  }
  .viewer-step:hover {
    background: rgba(0, 0, 0, 0.55);
  }
  .viewer-step:disabled {
    visibility: hidden;
  }
  .viewer-step.is-previous {
    left: var(--aula-space-2);
  }
  .viewer-step.is-next {
    right: var(--aula-space-2);
  }
  /* A finger steps by swiping; arrows are for a mouse. */
  @media (hover: none) {
    .viewer-step {
      display: none;
    }
  }
  .viewer-stage.is-zoomed ~ .viewer-step,
  .viewer-stage.is-zoomed ~ .viewer-caption {
    display: none;
  }
  .viewer-caption {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    margin: 0;
    padding: var(--aula-space-8) var(--aula-space-4)
      max(var(--aula-space-4), env(safe-area-inset-bottom));
    background: linear-gradient(transparent, rgba(0, 0, 0, 0.6));
    transition:
      opacity 0.2s ease,
      visibility 0.2s;
  }
  /* A wheel over the picture while it comes, shown only where it is slow to, so that a picture
     the browser has does not flash it. */
  .viewer-spinner {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 40px;
    height: 40px;
    margin: -20px 0 0 -20px;
    border: 3px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.35);
    box-shadow: 0 0 0 4px rgba(0, 0, 0, 0.35);
    opacity: 0;
    pointer-events: none;
    animation:
      viewer-spinner-in 0.2s ease 0.3s forwards,
      turn 0.9s linear infinite;
  }
  @keyframes viewer-spinner-in {
    to {
      opacity: 1;
    }
  }
  /* A tap hides what is over the picture, fading. */
  .viewer.is-bare .viewer-bar,
  .viewer.is-bare .viewer-step,
  .viewer.is-bare .viewer-caption {
    opacity: 0;
    visibility: hidden;
  }
  .viewer-info {
    flex: none;
    box-sizing: border-box;
    max-height: 60%;
    overflow-y: auto;
    padding: var(--aula-space-2) var(--aula-space-4)
      max(var(--aula-space-4), env(safe-area-inset-bottom));
    border-radius: 16px 16px 0 0;
    background: #1c1c1e;
    animation: viewer-sheet 0.25s ease-out;
  }
  @keyframes viewer-sheet {
    from {
      transform: translateY(100%);
    }
  }
  @media (max-width: 899px) and (orientation: portrait),
    (max-width: 899px) and (min-height: 501px) {
    .viewer.is-info .viewer-step {
      display: none;
    }
  }
  .viewer-info-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-2);
    margin-bottom: var(--aula-space-2);
  }
  .viewer-info-head h2 {
    margin: 0;
    font-size: var(--aula-font-l, 1.125rem);
    font-weight: 500;
  }
  .viewer-facts {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: var(--aula-space-3) var(--aula-space-4);
    margin: 0;
  }
  .viewer-facts dt {
    color: rgba(255, 255, 255, 0.6);
  }
  .viewer-facts dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  /* A wide screen, and a phone on its side, have room beside the picture, not under it. */
  @media (min-width: 900px), (orientation: landscape) and (max-height: 500px) {
    .viewer[open] {
      flex-direction: row;
    }
    .viewer-info {
      width: var(--viewer-panel);
      max-height: none;
      padding-right: max(var(--aula-space-4), env(safe-area-inset-right));
      padding-top: max(var(--aula-space-2), env(safe-area-inset-top));
      border-radius: 0;
      animation-name: viewer-panel;
    }
    @keyframes viewer-panel {
      from {
        transform: translateX(100%);
      }
    }
    .viewer.is-info .viewer-bar {
      right: var(--viewer-panel);
    }
    .viewer.is-info .viewer-step.is-next {
      right: calc(var(--viewer-panel) + var(--aula-space-2));
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .viewer-media,
    .viewer-bar,
    .viewer-step,
    .viewer-caption,
    .viewer-info {
      transition: none;
      animation: none;
    }
    .viewer-spinner {
      animation: viewer-spinner-in 0s 0.3s forwards;
    }
  }
  /* An album's window is as tall as a window may be from the start, so that it does not grow as
     its pictures come. */
  .detail:has(.gallery-grid) {
    height: calc(100dvh - 2 * var(--aula-space-4));
  }
  @media (max-width: 600px) {
    .detail:has(.gallery-grid) {
      height: calc(100dvh - var(--aula-space-8));
    }
  }
  @media (min-width: 601px) {
    .detail:has(.gallery-grid) {
      width: min(calc(100vw - 2 * var(--aula-space-4)), 960px);
    }
  }

  .gallery-tagged {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
  }

  /* The news feed: a post a line, its day at the left, the unread marked in the accent and the
     important in the flag's colour. */
  .news-list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .news-list > li + li {
    border-top: 1px solid var(--aula-line);
  }
  /* The foot of the messages: quiet, under a line as a further row, the next page's place kept
     while it comes so that the list does not jump. */
  .read-on-status,
  .read-on-end,
  .read-on-failed {
    margin: 0;
    padding: var(--aula-space-3) var(--aula-space-1);
    border-top: 1px solid var(--aula-line);
  }
  .read-on-status {
    justify-content: center;
    min-height: var(--aula-target);
    box-sizing: border-box;
  }
  .read-on-end {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    text-align: center;
  }
  .read-on-failed {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--aula-space-2);
  }
  .read-on {
    height: 1px;
  }
  .news-item {
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-3);
    box-sizing: border-box;
    width: 100%;
    min-height: var(--aula-target);
    padding: var(--aula-space-3) var(--aula-space-1);
    border: 0;
    background: none;
    color: var(--aula-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  @media (hover: hover) {
    .news-item:hover {
      background: var(--aula-fill-faint);
    }
  }
  .news-item:is(.notif-area, .notif-item, .contact-item) {
    align-items: center;
  }
  .news-item.is-plain {
    cursor: default;
  }
  .news-item > .chevron-end {
    align-self: center;
  }
  .news-top {
    display: flex;
    align-items: baseline;
    gap: var(--aula-space-3);
  }
  .news-when {
    flex: none;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  /* What is unread is the same everywhere: its title bold, and a dot in its kind's colour. */
  .is-unread .news-when {
    color: var(--kind);
    font-weight: var(--aula-medium);
  }
  .is-unread :is(.news-title, .gallery-title) {
    font-weight: var(--aula-bold);
  }
  .is-unread .news-title::before {
    content: "";
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--kind-hue);
  }
  .news-main {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .news-title {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-1) var(--aula-space-2);
    min-width: 0;
    font-weight: var(--aula-medium);
  }
  .news-title > span:not(.label, .sr) {
    flex: 0 1 auto;
    min-width: 0;
    max-width: calc(100% - 16px);
    overflow-wrap: anywhere;
  }
  .news-excerpt {
    display: -webkit-box;
    overflow: hidden;
    color: var(--aula-text-2);
    line-height: 1.4;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }
  .item-picture {
    flex: none;
    width: 56px;
    height: 56px;
    overflow: hidden;
    border-radius: var(--aula-radius);
    background: var(--aula-fill-muted);
  }
  .item-picture img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .news-by {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .news-by .segs-in {
    align-items: center;
  }
  .news-clip {
    flex: none;
    color: var(--aula-text-2);
  }
  .news-files {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .attached-media {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
    gap: var(--aula-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .attached-media:has(> :only-child) {
    grid-template-columns: minmax(0, 260px);
  }
  .attached-media + .news-files {
    margin-top: var(--aula-space-2);
  }
  .attached-open,
  .attached-name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    text-align: start;
  }
  .attached-open {
    min-height: var(--aula-target);
    padding: 0;
    border: 0;
    background: none;
    color: var(--aula-accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .attached-save {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--aula-target);
    height: var(--aula-target);
    border-radius: 50%;
    color: var(--aula-accent);
  }
  .news-files a {
    color: var(--aula-accent);
  }
  .news-files audio {
    flex: 1 0 100%;
    min-width: 0;
    height: 40px;
  }
  .news-files li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-2);
  }
  /* A break the children are in or go into: its name once, and a line for each run of it. */
  /* What awaits an answer, between the children and the pages: Aula's request, said once. */
  .ov-band {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    padding-top: var(--aula-space-2);
    border-top: 1px solid var(--aula-line);
  }
  .ov-band-more {
    align-self: flex-start;
  }
  .ov-band-note {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  /* What waits for the family: beside the children on a wide card, a row of counts above them on
     a narrow one, each kind opening its list. */
  .attn {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .attn-count,
  .attn-chip-count {
    display: inline-grid;
    place-items: center;
    box-sizing: border-box;
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--error-color, #db4437);
    color: #fff;
    font-size: var(--aula-font-xs);
    font-weight: var(--aula-bold);
    line-height: 1;
  }
  .attn-head .attn-count {
    margin-inline-start: var(--aula-space-1);
  }
  .attn-head > ha-icon {
    color: var(--error-color, #db4437);
  }
  .attn-group {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    padding-top: var(--aula-space-3);
    border-top: 1px solid var(--aula-line);
  }
  .attn-group-head {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    margin: 0;
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
    --mdc-icon-size: 18px;
  }
  .attn-group-head > ha-icon {
    color: var(--kind);
  }
  .attn-more {
    align-self: flex-start;
  }
  /* One row that scrolls sideways where the words do not fit, as a wrapped row would push the
     children down by a line on some days and not on others. */
  .attn-strip {
    display: flex;
    gap: var(--aula-space-2);
    padding-top: 8px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
  }
  .attn-chip {
    position: relative;
    display: inline-flex;
    flex: none;
    flex-direction: column;
    gap: 2px;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    min-width: 52px;
    min-height: 52px;
    margin-inline-end: 6px;
    padding: 6px 12px 5px;
    border: 0;
    border-radius: 14px;
    background: var(--kind-fill);
    color: var(--kind);
    font: inherit;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --mdc-icon-size: 22px;
  }
  .attn-chip-word {
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
    line-height: 1.2;
    white-space: nowrap;
  }
  .attn-chip-count {
    position: absolute;
    top: -6px;
    inset-inline-end: -6px;
  }
  .ov-aside .attn {
    display: none;
  }
  @container aula (min-width: 78em) {
    .ov-aside .attn {
      display: flex;
    }
    .attn-strip,
    .ov-band {
      display: none;
    }
  }
  span.presence {
    cursor: default;
  }
  .family-faces .face.mini,
  .window-faces .face.mini {
    --aula-face: 40px;
  }
  .window-faces .face.mini {
    --aula-face: 48px;
  }
  .family-faces .face + .face,
  .window-faces .face + .face {
    margin-inline-start: -14px;
  }
  .note-due {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .note-due > li {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
  }
  /* On a wide screen a child's row has its face, its day's bar, and what to bring side by side. */
  @container aula (min-width: 840px) {
    /* The children's rows share their columns, so that their bars line up: the face and the name,
       as wide as the widest; the hours, the bar and what to bring; and what is important. */
    .look-rows .ov-rows {
      display: grid;
      grid-template-columns: fit-content(280px) minmax(0, 1fr);
      column-gap: var(--aula-space-6);
    }
    .look-rows .ov-row {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: subgrid;
      grid-auto-flow: dense;
      row-gap: var(--aula-space-2);
      align-items: start;
    }
    .look-rows .ov-row > .ov-head {
      grid-row: 1 / span 4;
      grid-column: 1;
    }
    .look-rows .ov-head > .ov-small {
      white-space: normal;
    }
    .look-rows .ov-row > :not(.ov-head) {
      grid-column: 2;
    }
    .ov-nav {
      grid-template-columns: repeat(var(--tiles, 3), minmax(0, 200px));
      justify-content: space-around;
    }
  }

  /* The Important page. */
  .note-page {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-4);
  }
  .note-pager {
    display: flex;
    align-items: center;
    gap: var(--aula-space-1);
    margin: calc(-1 * var(--aula-space-2)) calc(-1 * var(--aula-space-2)) 0;
  }
  .note-week {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }
  .note-week b {
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
  }
  .note-week .quiet {
    font-size: var(--aula-font-s);
  }
  .note-page .note-day {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .note-day-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 var(--aula-space-2);
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
  }
  .note-day-head .quiet {
    font-size: var(--aula-font-s);
    font-weight: var(--aula-normal);
  }
  .note-list {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .fold .note-list {
    padding-top: var(--aula-space-2);
    opacity: 0.75;
  }
  .note-entry {
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-3);
    padding: var(--aula-space-3);
    border: 1px solid var(--aula-line);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-faint);
  }
  .note-entry .face {
    --aula-face: 32px;
    box-shadow: none;
  }
  .note-entry-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--aula-space-1);
    min-width: 0;
  }
  .note-who {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
  }
  .note-none {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    color: var(--aula-text-2);
  }
  @container aula (min-width: 720px) {
    .note-page .note-list {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    }
  }
  ${hoursStyles}
  /* Where a list of days goes into another week: a thin line in the accent, the week's number at
     its start. The row or section after it needs no line of its own. */
  .week-break {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    margin: var(--aula-space-2) 0 0;
    padding: 0;
    color: var(--aula-accent);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
    list-style: none;
  }
  .week-break::after {
    flex: 1;
    border-top: 2px solid var(--aula-accent);
    content: "";
  }
  /* The lists draw a line between their rows; ":not(.x)" outranks it. */
  li.week-break:not(.x),
  .week-break + li:not(.x),
  .week-break + .detail-section {
    border-top: 0;
  }
  .week-break + .detail-section {
    padding-top: var(--aula-space-2);
  }
`;

/**
 * Coming and going: its tabs, Times's rows and days coming, the sheet that changes the times, and the
 * snackbar. The colours that must stay readable on any theme are worked out from it on the card.
 */
export const presence = css`
  :host {
    --kg-primary: var(--primary-color, #03a9f4);
    --kg-filled-text: var(--kg-on-primary, #000);
    --kg-ring: var(--kg-accent, var(--aula-text));
    --kg-bad: var(--kg-error, var(--error-color, #db4437));
  }
  .kg-card {
    gap: var(--aula-space-4);
  }
  :is(.kg-card, .kg-sheet, .kg-snackbar)
    :is(button, input, select, summary, [role="option"]):focus-visible {
    outline: 2px solid var(--kg-ring);
    outline-offset: 2px;
  }
  /* The tabs: Aula's three parts of Coming and going, the chosen one underlined. */
  .kg-tabs {
    display: flex;
    gap: var(--aula-space-1);
    margin: 0 calc(-1 * var(--aula-space-2));
    border-bottom: 1px solid var(--aula-line);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .kg-tab {
    flex: none;
    min-height: var(--aula-target);
    padding: 0 var(--aula-space-3);
    border: 0;
    border-bottom: 3px solid transparent;
    background: none;
    color: var(--aula-text-2);
    font: inherit;
    font-weight: var(--aula-medium);
    cursor: pointer;
  }
  .kg-tab[aria-selected="true"] {
    border-bottom-color: var(--kg-ring);
    color: var(--aula-text);
  }
  .kg-tab:focus-visible {
    outline-offset: -2px;
  }
  /* A part's own heading is the tab's name. */
  .kg-panel > .family-card > .block-head {
    display: none;
  }
  .kg-panel,
  .kg-tider {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .kg-banner,
  .kg-error,
  .kg-warning {
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-2);
    margin: 0;
    --mdc-icon-size: 18px;
  }
  .kg-banner {
    padding: var(--aula-space-2) var(--aula-space-3);
    border-radius: var(--aula-radius);
    background: var(--aula-fill-muted);
  }
  .kg-error {
    color: var(--kg-bad);
    font-size: var(--aula-font-s);
  }
  .kg-error ha-icon {
    color: inherit;
  }
  .kg-weekend {
    margin: 0;
    color: var(--aula-text-2);
  }
  /* The switch between today and the next school day. */
  .kg-switch {
    display: inline-flex;
    align-self: flex-start;
    border-radius: 999px;
    box-shadow: inset 0 0 0 1px var(--aula-line);
  }
  .kg-segment {
    display: inline-flex;
    align-items: center;
    gap: var(--aula-space-1);
    min-height: 40px;
    padding: 0 var(--aula-space-4);
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--aula-text);
    font: inherit;
    cursor: pointer;
    --mdc-icon-size: 16px;
  }
  .kg-segment[aria-pressed="true"] {
    background: var(--kg-primary);
    color: var(--kg-filled-text);
    font-weight: var(--aula-medium);
  }
  .kg-day {
    margin: 0;
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
  }
  .kg-hours {
    margin: 0;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  /* A child's row: its face, its day in a line, and a mark where a save went wrong. */
  .kg-rows {
    display: flex;
    flex-direction: column;
    margin: 0 calc(-1 * var(--aula-space-2));
    padding: 0;
    list-style: none;
  }
  .kg-row {
    box-sizing: border-box;
    display: flex;
    align-items: flex-start;
    gap: var(--aula-space-3);
    width: 100%;
    min-height: var(--aula-target);
    padding: var(--aula-space-2);
    border: 0;
    border-radius: var(--aula-radius);
    background: none;
    color: var(--aula-text);
    font: inherit;
    text-align: start;
    --aula-face: 32px;
  }
  button.kg-row {
    cursor: pointer;
  }
  button.kg-row[aria-disabled="true"] {
    cursor: default;
  }
  @media (hover: hover) {
    button.kg-row[aria-disabled="false"]:hover {
      background: var(--aula-fill-muted);
    }
  }
  .kg-row.lit {
    background: var(--aula-fill-strong);
    transition: background 1s ease-out;
  }
  .kg-row-text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .kg-row-name {
    font-weight: var(--aula-medium);
  }
  .kg-row-line,
  .kg-row-note {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    line-height: var(--aula-condensed);
  }
  .kg-now,
  .kg-written {
    display: block;
  }
  .kg-written {
    color: var(--aula-text);
  }
  .kg-hint {
    color: var(--kg-ring);
  }
  .kg-row-mark {
    flex: none;
    color: var(--kg-bad);
    --mdc-icon-size: 20px;
  }
  .kg-segment .kg-row-mark {
    --mdc-icon-size: 16px;
  }
  .kg-edit {
    justify-content: flex-start;
  }
  .kg-edit .window-note {
    flex-basis: 100%;
  }
  :is(.kg-edit-all, .kg-save, .kg-confirm .filled-button) {
    background: var(--kg-primary);
    color: var(--kg-filled-text);
  }
  :is(.kg-edit-all, .kg-save)[aria-disabled="true"] {
    opacity: 0.45;
    cursor: default;
  }
  .kg-sheet .filled-button.danger {
    background: var(--error-color, #db4437);
    color: var(--kg-on-error, #000);
  }
  /* The days coming, folded under one line that counts what is not saved. */
  .kg-coming {
    border-top: 1px solid var(--aula-line);
  }
  .kg-coming > summary {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-height: var(--aula-target);
    cursor: pointer;
    list-style: none;
  }
  .kg-more-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .kg-coming > summary::-webkit-details-marker {
    display: none;
  }
  .kg-more-title {
    font-weight: var(--aula-medium);
  }
  .kg-more-sum {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .kg-week {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
    margin-top: var(--aula-space-3);
  }
  .kg-week-head {
    display: flex;
    gap: var(--aula-space-2);
    margin: 0;
    font-size: var(--aula-font-m);
  }
  .kg-week-head span {
    color: var(--aula-text-2);
    font-weight: var(--aula-normal);
  }
  .kg-coming-day {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .kg-coming-day h5 {
    margin: 0;
    font-size: var(--aula-font-m);
    font-weight: var(--aula-medium);
  }
  .kg-coming-day p {
    margin: 0;
  }
  .kg-more-weeks {
    align-self: flex-start;
    margin-top: var(--aula-space-2);
  }

  /* The snackbar: under everything, over the page's foot, as Home Assistant's own. */
  .kg-snackbar {
    position: fixed;
    z-index: 4;
    left: 50%;
    bottom: calc(var(--aula-space-4) + env(safe-area-inset-bottom, 0px));
    box-sizing: border-box;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--aula-space-1) var(--aula-space-2);
    width: min(calc(100vw - 2 * var(--aula-space-4)), 560px);
    padding: var(--aula-space-2) var(--aula-space-2) var(--aula-space-2) var(--aula-space-4);
    border-radius: var(--aula-radius);
    background: var(--primary-text-color, #212121);
    box-shadow: var(--ha-box-shadow-l, 0 8px 16px rgba(0, 0, 0, 0.25));
    color: var(--card-background-color, #fff);
    transform: translateX(-50%);
  }
  .kg-snack-text {
    flex: 1 1 200px;
    margin: 0;
    line-height: var(--aula-condensed);
  }
  .kg-snackbar .text-button {
    color: inherit;
  }
  .kg-snackbar :is(button):focus-visible {
    outline: 2px solid currentColor;
    outline-offset: -4px;
  }

  /* The sheet: the whole height on a phone, its foot always in sight. */
  .detail.kg-sheet {
    width: min(calc(100vw - 2 * var(--aula-space-4)), 560px);
    height: calc(100dvh - 2 * var(--aula-space-4));
  }
  @media (max-width: 600px) {
    .detail.kg-sheet {
      width: 100vw;
      height: calc(100dvh - var(--aula-space-4));
    }
  }
  .kg-body {
    min-height: 100%;
    box-sizing: border-box;
    gap: var(--aula-space-3);
  }
  .kg-head .kg-sick-button {
    flex: none;
    margin-top: var(--aula-space-1);
  }
  .kg-sheet fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .kg-field {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .kg-sheet legend {
    padding: 0;
    margin-bottom: var(--aula-space-2);
  }
  .kg-sick {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-1);
    margin: 0;
    padding: 0;
    list-style: none;
    --aula-face: 24px;
  }
  .kg-sick li {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
  }
  .kg-mark,
  .kg-tag {
    padding: 0 var(--aula-space-2);
    border-radius: 999px;
    background: var(--aula-fill-muted);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-normal);
    text-transform: none;
    letter-spacing: 0;
  }
  /* What is changed, the day or its series, said under the title with the button that changes it. */
  .kg-head {
    flex-wrap: wrap;
    row-gap: 0;
  }
  /* Read after the title, shown under the head's buttons. */
  .kg-meta-row {
    order: 1;
    flex-basis: 100%;
    margin-top: calc(-1 * var(--aula-space-3));
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--aula-space-2);
  }
  .kg-scope-toggle {
    flex: none;
    gap: var(--aula-space-1);
    min-height: 32px;
    padding: 0 var(--aula-space-3);
    border-radius: 999px;
    box-shadow: inset 0 0 0 1px var(--aula-line);
    font-size: var(--aula-font-s);
    --mdc-icon-size: 16px;
  }
  .kg-radio,
  .kg-tick {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-height: 40px;
    cursor: pointer;
  }
  .kg-radio input,
  .kg-tick input {
    width: 20px;
    height: 20px;
    margin: 0;
    accent-color: var(--kg-primary);
  }
  .kg-time {
    max-width: 10em;
    font-size: var(--aula-font-l);
    font-variant-numeric: tabular-nums;
  }
  /* The day as it is changed: its times side by side, how it ends, then the rarer choices. */
  .kg-section {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  /* A part of the day is named above its fields' own labels, so it reads as theirs. */
  .kg-section-title {
    margin: 0;
    color: var(--aula-text);
    font-size: var(--aula-font-m);
    font-weight: var(--aula-medium);
  }
  .kg-times {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8.5em, 1fr));
    gap: var(--aula-space-3);
    align-items: start;
  }
  .kg-times .field-help:empty,
  .kg-time-field .field-help:empty {
    display: none;
  }
  .kg-times-help {
    margin-top: calc(-1 * var(--aula-space-1));
  }
  .kg-time-field .kg-time {
    max-width: none;
    width: 100%;
  }
  /* A button set in its field's end, and the short list it opens under the field. */
  .kg-adorned {
    position: relative;
    display: flex;
    align-items: center;
  }
  .kg-adorned > .text-input {
    flex: 1;
    min-width: 0;
    padding-inline-end: 48px;
  }
  .kg-suggest-open {
    position: absolute;
    inset-inline-end: 4px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--kg-primary);
  }
  .kg-suggest-open[aria-expanded="true"] {
    background: var(--aula-fill-strong);
  }
  .kg-suggest {
    position: absolute;
    z-index: 2;
    top: calc(100% + var(--aula-space-1));
    inset-inline-end: 0;
    display: flex;
    flex-direction: column;
    min-width: 11em;
    max-width: 100%;
    padding: var(--aula-space-1);
    border: 1px solid var(--aula-line);
    border-radius: var(--aula-radius);
    background: var(--aula-surface);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.25);
  }
  .kg-suggest-title {
    margin: 0;
    padding: var(--aula-space-1) var(--aula-space-2);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .kg-suggest-item {
    min-height: 40px;
    padding: 0 var(--aula-space-2);
    border: 0;
    border-radius: 8px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .kg-suggest-item:hover,
  .kg-suggest-item:focus-visible {
    background: var(--aula-fill-strong);
  }
  /* How the day ends: one choice, the device's own list, with what it takes right under it. */
  .kg-select {
    position: relative;
    display: flex;
    align-items: center;
  }
  .kg-select > select {
    flex: 1;
    min-width: 0;
    appearance: none;
    padding-inline-end: 40px;
  }
  .kg-select-chevron {
    position: absolute;
    inset-inline-end: var(--aula-space-3);
    color: var(--aula-text-2);
    pointer-events: none;
  }
  /* The rarer choices: a row each, saying what it is, opening a step of its own. */
  .kg-step-rows {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--aula-line);
  }
  .kg-step-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--aula-space-3);
    min-height: 44px;
    padding: var(--aula-space-1) 0;
    border: 0;
    border-bottom: 1px solid var(--aula-line);
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .kg-step-label {
    flex: none;
  }
  .kg-step-value {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--aula-text-2);
    text-align: end;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .kg-step-row .chevron {
    flex: none;
    color: var(--aula-text-2);
  }
  .kg-step-error {
    display: flex;
    flex-basis: 100%;
    align-items: center;
    gap: var(--aula-space-1);
    color: var(--error-color, #db4437);
    font-size: var(--aula-font-s);
    --mdc-icon-size: 16px;
  }
  .kg-step {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .kg-step-head {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--aula-space-1);
  }
  .kg-step-back {
    margin-inline-start: calc(-1 * var(--aula-space-3));
  }
  /* A destructive action stands apart from the repeat's choices. */
  .kg-delete-open {
    align-self: flex-start;
    margin-block-start: var(--aula-space-3);
    margin-inline-start: calc(-1 * var(--aula-space-4));
  }
  .kg-step-done {
    align-self: flex-end;
  }
  .kg-repeat {
    margin: 0;
    padding: 0;
    border: 0;
  }
  /* What was saved, shown in the window until it is closed or changed again. */
  .kg-receipt {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .kg-receipt-title {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    margin: 0;
    font-size: var(--aula-font-l);
    font-weight: var(--aula-medium);
  }
  .kg-receipt-title ha-icon {
    color: var(--success-color, #43a047);
  }
  .kg-receipt[aria-busy="true"] .kg-receipt-title ha-icon {
    color: var(--aula-text-2);
  }
  .kg-receipt-list {
    margin: 0;
    padding: 0;
    list-style: none;
    --aula-face: 36px;
  }
  .kg-receipt-list li {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    padding: var(--aula-space-2) 0;
    border-top: 1px solid var(--aula-line);
  }
  .kg-receipt-text {
    display: flex;
    flex-direction: column;
    color: var(--aula-text-2);
  }
  .kg-receipt-who {
    color: var(--aula-text);
    font-weight: var(--aula-medium);
  }
  .kg-receipt-text {
    flex: 1;
    min-width: 0;
  }
  /* How far a child's save is while the sheet saves: waiting, saving, then saved. */
  .kg-receipt-state {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--aula-space-1);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .kg-receipt-state ha-icon {
    --mdc-icon-size: 18px;
    color: var(--success-color, #43a047);
  }
  .kg-receipt-list li.is-waiting {
    opacity: 0.6;
  }
  .kg-receipt-list li.is-saving .kg-receipt-state {
    color: var(--aula-text);
  }
  .kg-changes {
    margin: 0;
    padding: 0;
    list-style: none;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .kg-who {
    position: relative;
  }
  .kg-status {
    margin: 0;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .kg-list {
    max-height: 320px;
    overflow-y: auto;
    border: 1px solid var(--aula-line);
    border-radius: var(--aula-radius);
    background: var(--aula-surface);
  }
  .kg-group {
    margin: 0;
    padding: var(--aula-space-2) var(--aula-space-3) var(--aula-space-1);
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
  }
  .kg-option {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 40px;
    justify-content: center;
    padding: var(--aula-space-1) var(--aula-space-3);
    cursor: pointer;
  }
  .kg-option[aria-selected="true"] {
    background: var(--aula-fill-strong);
    box-shadow: inset 3px 0 0 var(--kg-ring);
  }
  .kg-option-hint {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .kg-date {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .kg-date .text-input {
    flex: 1;
    min-width: 0;
  }
  /* The date input is not shown: its button opens its picker, which the browser places by it. */
  .kg-pick-wrap {
    position: relative;
    flex: none;
  }
  .kg-picker {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    opacity: 0;
    pointer-events: none;
    color-scheme: light dark;
  }
  .kg-foot {
    position: sticky;
    bottom: calc(-1 * var(--detail-foot));
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
    margin: auto calc(-1 * var(--detail-pad)) calc(-1 * var(--detail-foot));
    padding: var(--aula-space-3) var(--detail-pad) var(--detail-foot);
    border-top: 1px solid var(--aula-line);
    background: var(
      --ha-dialog-surface-background,
      var(--mdc-theme-surface, var(--card-background-color, #fff))
    );
  }
  .kg-foot p {
    margin: 0;
  }
  .kg-foot .window-actions {
    justify-content: flex-end;
  }
  .kg-result {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--aula-space-1);
  }
  .kg-result p {
    margin: 0;
  }
  .detail.kg-confirm {
    width: min(calc(100vw - 2 * var(--aula-space-4)), 400px);
    height: auto;
    margin: auto;
    border-radius: var(--ha-dialog-border-radius, var(--ha-border-radius-3xl, 24px));
  }

  /* The overview's line of the day: what Aula has, and what was not saved, with Ret at its end. */
  .ov-plan .kg-lines {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .ov-plan .kg-written {
    color: var(--aula-text);
  }
  .ov-plan .kg-row-mark {
    --mdc-icon-size: 18px;
  }
  .ov-plan .pack-edit {
    color: var(--kg-ring);
  }
  .kg-elsewhere {
    align-self: flex-start;
    color: var(--kg-bad);
  }
`;

/** The overview's children's parts: what to bring and the homework, each ticked by a tap. */
export const next = css`
  /* Text is centred by its capitals, as a font's line box leaves more room under the letters than
     over them, and a word looks set high in its pill. */
  :is(
    .nx-action > span,
    .nx-day-head > span,
    .nx-day-count > span,
    .nx-day-notes > span,
    .nx-all-packed > span,
    .nx-child .presence > span,
    .nx-panel .presence > span
  ) {
    text-box: trim-both cap alphabetic;
  }
  /* The large line stands at the end of the name's row, its word over its time, where the head
     has nothing else there. */
  .ov-head.is-side .ov-head-main {
    flex-direction: row;
    align-items: center;
    gap: var(--aula-space-3);
  }
  .ov-head.is-side .ov-head-who {
    flex: 1 1 auto;
    min-width: 0;
  }
  .ov-head.is-side .ov-big {
    flex: none;
    flex-direction: column;
    flex-wrap: nowrap;
    align-items: flex-end;
    gap: 2px;
    max-width: 50%;
    text-align: end;
  }
  .ov-head.is-side .ov-big-label {
    font-size: var(--aula-font-s);
  }
  .ov-head.is-side .ov-big-value {
    font-size: var(--aula-font-xl);
    line-height: 1.1;
  }
  .nx-panel .ov-head.is-side .ov-big-label {
    font-size: var(--aula-font-l);
  }
  .nx-panel .ov-head.is-side .ov-big-value {
    font-size: var(--aula-font-2xl);
  }
  /* A section's head: its name and count at the start, its one action at the very end. */
  .nx-pack-head,
  .nx-days-head {
    display: flex;
    align-items: center;
    gap: var(--aula-space-1);
    min-height: 32px;
    margin: 0;
    font: inherit;
  }
  .nx-action {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--aula-space-1);
    min-height: 32px;
    margin: 0;
    margin-inline: auto calc(-1 * var(--aula-space-2));
    padding: 0 var(--aula-space-2);
    border: 0;
    border-radius: 999px;
    background: none;
    color: var(--aula-text-2);
    font: inherit;
    font-size: var(--aula-font-s);
    font-weight: var(--aula-medium);
    letter-spacing: normal;
    text-transform: none;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    --mdc-icon-size: 18px;
  }
  @media (hover: hover) {
    .nx-action:hover {
      background: var(--aula-fill-muted);
    }
  }
  .nx-label {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
  }
  .nx-count {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
  }
  .nx-count::before {
    content: "· ";
  }
  .nx-pack,
  .nx-board-pack {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .nx-days {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-3);
  }
  .nx-day {
    display: flex;
    flex-direction: column;
    gap: var(--aula-space-2);
  }
  .nx-day-head {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    margin: 0;
  }
  /* In rows a day is a line that opens it; the whole line is the target. */
  button.nx-day-head {
    box-sizing: border-box;
    width: 100%;
    min-height: var(--aula-target);
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .nx-day-word {
    flex: none;
    font-weight: var(--aula-bold);
  }
  /* Clipped with room above and below, as the line is trimmed to its capitals and would cut the
     descenders; Safari has no clip margin. */
  .nx-day-date {
    min-width: 0;
    overflow: clip;
    padding-block: 0.3em;
    margin-block: -0.3em;
    color: var(--aula-text-2);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* What a day holds stands at the end of its line, the first of it pushed there. */
  .nx-day-date + * {
    margin-inline-start: auto;
  }
  .nx-day-notes,
  .nx-day-chev {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
    --mdc-icon-size: 15px;
  }
  .nx-day-chev {
    --mdc-icon-size: 20px;
  }
  /* The days folded one after the other are a list. */
  .nx-day:not(.is-open) + .nx-day:not(.is-open) {
    margin-top: calc(-1 * var(--aula-space-3));
    border-top: 1px solid var(--aula-line);
  }
  /* The day that matters is flagged at its count, out of the way of its name. */
  .nx-day-count {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 4px 0;
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
    --mdc-icon-size: 15px;
  }
  .nx-day.is-flagged .nx-day-count {
    padding: 4px 10px 4px 8px;
    border-radius: 999px;
    background: var(--aula-warning);
    color: lch(from var(--aula-warning) calc((49.4 - l) * 1e9) 0 0);
  }
  .nx-day.is-flagged .nx-day-count ha-icon {
    color: inherit;
  }
  .nx-tasks {
    flex-direction: column;
  }
  /* A note cut to its first lines spends none of them on the space between its paragraphs. */
  .nx-day .plan-text.clamp > * + * {
    margin-top: 0;
  }
  .nx-task {
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    padding: var(--aula-space-2) var(--aula-space-2) var(--aula-space-2) var(--aula-space-3);
    border-radius: 12px;
    background: var(--aula-fill-muted);
    box-shadow: inset 4px 0 0 var(--subject, var(--aula-text-2));
  }
  .nx-task-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .nx-task-subject {
    color: var(--aula-text-2);
    font-size: var(--aula-font-s);
    font-weight: var(--aula-bold);
  }
  .nx-task-title {
    font-weight: var(--aula-bold);
  }
  .nx-task-body {
    font-size: var(--aula-font-l);
    line-height: 1.35;
  }
  .nx-task-body p {
    margin: 0;
  }
  .nx-task-icon {
    display: grid;
    flex: none;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: 12px;
    background: var(--subject, var(--aula-fill-strong));
    color: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0);
  }
  .nx-task-icon > ha-icon {
    --mdc-icon-size: 28px;
    color: inherit;
  }
  /* The children's board: large tiles a finger ticks, in the colours they know their subjects by. */
  .nx-panel .ov-big-label,
  .nx-panel .ov-big-value {
    font-size: var(--aula-font-l);
  }
  .nx-panel .ov-big-value {
    font-weight: var(--aula-bold);
  }
  .nx-tile {
    position: relative;
    display: flex;
  }
  .nx-tile-tick {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--aula-space-2);
    box-sizing: border-box;
    min-width: 104px;
    min-height: 104px;
    padding: var(--aula-space-6) var(--aula-space-3);
    border: 0;
    border-radius: 16px;
    background: var(--aula-surface);
    box-shadow: inset 0 0 0 3px var(--subject, var(--aula-text-2));
    color: var(--aula-text);
    font: inherit;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  .nx-tile-tick > .board-thing-for {
    position: absolute;
    top: 6px;
    left: 6px;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--subject, var(--aula-fill-strong));
    color: lch(from var(--subject) calc((49.4 - l) * 1e9) 0 0);
  }
  .nx-tile-tick > .board-thing-for ha-icon {
    --mdc-icon-size: 14px;
    color: inherit;
  }
  .nx-tile-tick > .nx-mark {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 26px;
    height: 26px;
  }
  .nx-tile-main {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--aula-space-1);
    font-size: var(--aula-font-l);
    font-weight: var(--aula-bold);
  }
  .nx-tile-main > ha-icon {
    --mdc-icon-size: 44px;
    color: var(--aula-text);
  }
  .nx-tile-holds {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-inline-start: var(--aula-space-2);
    border-inline-start: 2px dashed
      color-mix(in srgb, var(--subject, var(--aula-text-2)) 40%, transparent);
    font-size: var(--aula-font-s);
    text-align: start;
  }
  .nx-tile-holds ha-icon {
    --mdc-icon-size: 20px;
    color: var(--aula-text);
  }
  .nx-tile-held {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .nx-tile.is-packed .nx-tile-tick {
    background: var(--aula-success-fill);
    box-shadow: inset 0 0 0 3px var(--aula-success);
  }
  .nx-tile.is-packed .nx-tile-main,
  .nx-tile.is-packed .nx-tile-holds {
    opacity: 0.5;
  }
  /* A tile's window opens from a round button of its own in the corner, apart from its name. */
  .nx-tile-more {
    position: absolute;
    right: 6px;
    bottom: 6px;
    min-width: 30px;
    min-height: 30px;
    border-radius: 50%;
    background: var(--aula-fill-muted);
    color: var(--aula-text);
    --mdc-icon-size: 20px;
  }
  .nx-tile-tick:has(+ .nx-tile-more) {
    padding-bottom: calc(var(--aula-space-6) + 12px);
  }
  .nx-all-packed {
    display: flex;
    align-items: center;
    gap: var(--aula-space-2);
    min-height: var(--aula-target);
    padding: 0 var(--aula-space-3);
    border: 0;
    border-radius: 14px;
    background: var(--aula-success-fill);
    color: var(--aula-success);
    font: inherit;
    font-size: var(--aula-font-l);
    font-weight: var(--aula-bold);
    cursor: pointer;
  }
  .nx-all-packed > ha-icon {
    margin-inline-start: auto;
  }
  .nx-away {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--aula-space-3);
    margin: 0;
    padding: var(--aula-space-4);
    border-radius: 16px;
    background: var(--aula-fill-muted);
    overflow: hidden;
  }
  .nx-away > ha-icon {
    --mdc-icon-size: 40px;
    color: var(--aula-text);
  }
  .nx-away > span {
    display: flex;
    flex-direction: column;
  }
  .nx-away-title {
    font-size: var(--aula-font-xl);
    font-weight: var(--aula-bold);
  }
  .nx-away-until {
    color: var(--aula-text-2);
  }
  /* Along the tile's foot, so that it takes no height of its own. */
  .nx-away-bar {
    position: absolute;
    inset: auto 0 0;
    height: 4px;
    background: var(--aula-line);
  }
  .nx-away-bar > span {
    display: block;
    height: 100%;
    background: var(--aula-accent);
  }
  .nx-child > .nx-away {
    padding: var(--aula-space-2) var(--aula-space-3) calc(var(--aula-space-2) + 4px);
    border-radius: var(--aula-radius);
  }
  .nx-child > .nx-away > ha-icon {
    --mdc-icon-size: 24px;
  }
  .nx-child .nx-away-title {
    font-size: var(--aula-font-m);
  }
  .nx-child .nx-away-until {
    font-size: var(--aula-font-s);
  }
`;
