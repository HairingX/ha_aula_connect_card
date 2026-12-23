/**
 * Going to another view of the dashboard, as Home Assistant's own `navigate` action does.
 *
 * @packageDocumentation
 */

import { linkStep, type Origin } from "./address.ts";

/**
 * Returns the address of a view: `path` as it is when it begins with "/", else the view of that
 * path on the dashboard the page shows.
 */
export function viewPath(path: string, current: string): string {
  if (path.startsWith("/")) return path;
  const dashboard = current.split("/").find((part) => part !== "") ?? "lovelace";
  return `/${dashboard}/${path}`;
}

/**
 * Goes to a view from the page `origin`, on a step of the history that says so; with `replace`, in
 * place of the current step. Home Assistant follows the address once it hears `location-changed`.
 */
export function navigate(path: string, origin: Origin, replace = false): void {
  const url = viewPath(path, location.pathname);
  const step = linkStep(origin, url);
  if (replace) history.replaceState(step, "", url);
  else history.pushState(step, "", url);
  window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace } }));
}
