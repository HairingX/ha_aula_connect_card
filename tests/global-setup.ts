/**
 * Holds the whole run to the contract's commands: once every test file has run, each command of
 * the contract is sent by some test, but those the card has no use for, and the card sends none
 * the contract does not have.
 *
 * @packageDocumentation
 */

import { globSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { TestProject } from "vitest/node";

import { REQUIRED_REVISION } from "../src/core/api.ts";
import { CONTRACT, PENDING, RETIRING, UNSENT, isPending } from "./contract.ts";

declare module "vitest" {
  export interface ProvidedContext {
    /** Where each test file writes the commands it sent. */
    sentDir: string;
  }
}

/**
 * Returns what is wrong with the commands a whole run sent, by a card that needs `revision` of
 * the API and still sends the commands `retiring` beside the contract's; empty where nothing is.
 */
export function coverageProblems(
  sent: ReadonlySet<string>,
  revision: number = REQUIRED_REVISION,
  retiring: ReadonlySet<string> = RETIRING,
): string[] {
  const problems: string[] = [];
  for (const type of sent) {
    if (!type.startsWith("aula_connect/") || isPending(type)) continue;
    const since = CONTRACT.commands[type]?.since;
    if (since === undefined) problems.push(`${type} is not in the contract`);
    else if (since > revision) problems.push(`${type} needs revision ${String(since)}`);
  }
  for (const type of Object.keys(CONTRACT.commands)) {
    const now = type in PENDING ? PENDING[type] : type;
    if (now === null || UNSENT.has(type) || (now !== undefined && sent.has(now))) continue;
    problems.push(`${type} is never sent`);
  }
  for (const type of retiring) if (!sent.has(type)) problems.push(`${type} is never sent`);
  return problems;
}

/** Gives the files a place to write what they sent, and checks it after a whole run. */
export default function setup(project: TestProject): () => void {
  const dir = mkdtempSync(join(tmpdir(), "aula-sent-"));
  project.provide("sentDir", dir);
  return () => {
    const written = readdirSync(dir);
    const files = globSync("tests/**/*.test.ts");
    const sent = new Set(
      written.flatMap((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as string[]),
    );
    rmSync(dir, { recursive: true, force: true });
    // A run of some of the files cannot tell what the others send.
    if (written.length < files.length) return;
    const problems = coverageProblems(sent);
    if (problems.length > 0) throw new Error(`Commands and the contract:\n${problems.join("\n")}`);
  };
}
