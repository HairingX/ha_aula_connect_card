import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vitest";

describe("the screenshot script", () => {
  it("refuses a set but the documentation's without a directory outside the repository", () => {
    const run = spawnSync(process.execPath, ["scripts/screenshot.ts", "--set", "review"], {
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain(
      "the set review is written outside the repository: give --out DIR",
    );
  }, 60_000);

  it("refuses to run without a set", () => {
    const run = spawnSync(process.execPath, ["scripts/screenshot.ts"], {
      encoding: "utf8",
      timeout: 60_000,
    });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("give the set to render: --set docs, or another with --out DIR");
  }, 60_000);
});
