/**
 * What Coming and going measures and moves on the page after a render: the live region into an open sheet,
 * the sheet's room for its foot, the page's room for the snackbar, and the focus where the button
 * that had it is gone.
 *
 * @packageDocumentation
 */

import type { PlanRecords } from "./records.ts";

/**
 * Puts the live region in the topmost open dialog of `root`, as a modal dialog hides everything
 * behind it from a screen reader, else back on the page; and keeps a field the focus goes to in
 * the open sheet clear of its sticky head and foot.
 */
export function placeRegion(records: PlanRecords, root: ShadowRoot): void {
  const open = [...root.querySelectorAll("dialog[open]")];
  records.place(open.at(-1), root);
  const sheet = root.querySelector<HTMLElement>("dialog.kg-sheet[open]");
  if (!sheet) return;
  const head = sheet.querySelector<HTMLElement>(".kg-head");
  const foot = sheet.querySelector<HTMLElement>(".kg-foot");
  sheet.style.scrollPaddingTop = head ? `${String(head.offsetHeight + 16)}px` : "";
  sheet.style.scrollPaddingBottom = foot ? `${String(foot.offsetHeight + 16)}px` : "";
}

/** Gives the page room under the snackbar, so that nothing with the focus lies under it. */
export function padForSnackbar(root: ShadowRoot): void {
  const bar = root.querySelector<HTMLElement>(".kg-snackbar");
  const body = root.querySelector<HTMLElement>(".aula");
  if (body) body.style.paddingBottom = bar ? `${String(bar.offsetHeight + 16)}px` : "";
}

/**
 * Gives the focus to the first of `selectors` in `root` once it is drawn, where nothing in `root`
 * has it, as when the button that had it is gone.
 */
export function settleFocus(root: ShadowRoot, selectors: readonly string[]): void {
  setTimeout(() => {
    if (root.activeElement) return;
    for (const selector of selectors) {
      const found = root.querySelector<HTMLElement>(selector);
      if (found) {
        found.focus();
        return;
      }
    }
  }, 0);
}
