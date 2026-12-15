/**
 * What every test starts from: the page at its root, its address naming no window or week.
 *
 * @packageDocumentation
 */

import { beforeEach } from "vitest";

beforeEach(() => {
  history.replaceState(null, "", "/");
});
