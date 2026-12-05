/**
 * What Komme/gå measures and moves on the page after a render: the live region into an open sheet,
 * the sheet's room for its foot, and the page's room for the snackbar.
 *
 * @packageDocumentation
 */

import type { PlanRecords } from "./records.ts";

/**
 * Puts the live region in the open sheet of `root`, as a modal dialog hides the page from a screen
 * reader, else back on the page.
 */
export function placeRegion(records: PlanRecords, root: ShadowRoot): void {
  const sheet = root.querySelector("dialog.kg-sheet[open]") ?? undefined;
  records.place(sheet, root);
  // The sheet's foot stays in sight; a field the focus goes to is scrolled clear of it.
  const foot = sheet?.querySelector<HTMLElement>(".kg-foot");
  if (sheet instanceof HTMLElement && foot)
    sheet.style.scrollPaddingBottom = `${String(foot.offsetHeight + 16)}px`;
}

/** Gives the page room under the snackbar, so that nothing with the focus lies under it. */
export function padForSnackbar(root: ShadowRoot): void {
  const bar = root.querySelector<HTMLElement>(".kg-snackbar");
  const body = root.querySelector<HTMLElement>(".aula");
  if (body) body.style.paddingBottom = bar ? `${String(bar.offsetHeight + 16)}px` : "";
}
