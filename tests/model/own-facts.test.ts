import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { CONTRACT } from "../contract.ts";

const SRC = join(import.meta.dirname, "..", "..", "src");

// Every source file of the cards, by its path under `src/`.
function sources(dir = SRC): [string, string][] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry): [string, string][] => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith(".ts")
      ? [[path.slice(SRC.length + 1), readFileSync(path, "utf8")]]
      : [];
  });
}

// The states of a presence only a presence has, as the contract names them.
const STATES = (CONTRACT.$defs.presence_state?.enum ?? []).filter(
  (state) => !["unknown", "vacation", "off"].includes(state),
);
const STATE = `"(?:${STATES.join("|")})"`;

// Each line of the sources that `pattern` finds, with its file.
function found(pattern: RegExp, skip: readonly string[] = []): string[] {
  return sources()
    .filter(([file]) => !skip.includes(file))
    .flatMap(([file, text]) =>
      text
        .split("\n")
        .filter((line) => pattern.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    );
}

describe("the cards add no fact of a child's day of their own", () => {
  it("names the presence states it reads", () => {
    expect(STATES).toContain("gone");
    expect(STATES).toContain("not_arrived");
  });

  it("reads no presence status of Aula's", () => {
    expect(found(/presence_status|"not_present"|"checked_out"/)).toEqual([]);
  });

  it("chooses no state by when the child came or went", () => {
    expect(
      found(
        new RegExp(
          `(?:check_?[iI]n|check_?[oO]ut).*${STATE}|${STATE}.*(?:check_?[iI]n|check_?[oO]ut)`,
        ),
      ),
    ).toEqual([]);
  });

  it("groups no presence states into one of its own", () => {
    expect(found(new RegExp(`state\\s*[!=]==\\s*${STATE}.*state\\s*[!=]==\\s*${STATE}`))).toEqual(
      [],
    );
    // The client reads the API's set of states, which lists them all.
    expect(found(new RegExp(`${STATE}\\s*,\\s*${STATE}`), ["core/api.ts"])).toEqual([]);
    // Nor do the cases of a switch fall through from one state to another.
    const through = new RegExp(`case ${STATE}:\\s*case ${STATE}:`);
    expect(
      sources()
        .filter(([, text]) => through.test(text))
        .map(([file]) => file),
    ).toEqual([]);
  });
});
