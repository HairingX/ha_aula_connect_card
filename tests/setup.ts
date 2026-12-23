/**
 * What every test starts from: the page at its root, its address naming no window or week, and the
 * API read strictly; what every test ends with: nothing sent or answered outside the contract.
 *
 * @packageDocumentation
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, afterEach, beforeEach, expect, inject } from "vitest";

import { forgetReadMarks } from "../src/ui/read-marks.ts";
import { SENT } from "./contract.ts";
import { holdingToContract, REFUSALS, VIOLATIONS } from "./fake-hass.ts";

beforeEach(() => {
  forgetReadMarks();
  holdingToContract();
  history.replaceState(null, "", "/");
  REFUSALS.length = 0;
  VIOLATIONS.length = 0;
});

afterEach(() => {
  expect(REFUSALS, "commands core would refuse").toEqual([]);
  expect(VIOLATIONS, "answers outside the contract").toEqual([]);
});

// Each file tells the run which commands it sent, for the check that every command is sent.
afterAll(() => {
  const dir = inject("sentDir");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${String(expect.getState().testPath).replaceAll(/[^\w.-]/g, "_")}.json`),
    JSON.stringify([...SENT]),
  );
});
