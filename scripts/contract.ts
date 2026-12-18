/**
 * Copies Aula Connect's API contract into `contract/`, fetched with git from GitHub:
 * `aula_connect.api.json`, the golden transcripts in `transcripts/`, and `source.json`, naming the
 * integration's tag or commit they came from and their hash. Run `npm run contract -- <tag or commit sha>`; the tests then hold the
 * card to that copy, and check that it was not edited by hand.
 *
 * @packageDocumentation
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

/** The integration's repository on GitHub. */
export const REPOSITORY = "HairingX/ha_aula_connect";

/** Where the copy is kept, from the repository's root. */
export const CONTRACT_DIR = "contract";

/** The contract's file, in the integration's `api/` and in the copy. */
export const CONTRACT_FILE = "aula_connect.api.json";

/** Where the copy came from: a tag or a commit sha, and the hash of what was copied. */
export interface Source {
  /** The integration's tag, such as `v0.3.0`, or the full sha of a commit. */
  readonly ref: string;
  /** The hash of the copy, as `contractHash` makes it. */
  readonly sha256: string;
}

/**
 * Returns the sha256 of the copy in `dir`: of the contract and each transcript, by their paths in
 * order, each path and its bytes, so that an edit, a file added or a file dropped changes it.
 */
export function contractHash(dir: string): string {
  const hash = createHash("sha256");
  const transcripts = readdirSync(join(dir, "transcripts"))
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => `transcripts/${name}`);
  for (const path of [CONTRACT_FILE, ...transcripts]) {
    hash.update(`${path}\0`);
    hash.update(readFileSync(join(dir, path)));
    hash.update("\0");
  }
  return hash.digest("hex");
}

/** Tells whether `ref` names a tag or a full commit sha, and nothing a path could be made of. */
export function validRef(ref: string): boolean {
  return /^(v\d+\.\d+\.\d+([a-z]+\d+)?|[0-9a-f]{40})$/.test(ref);
}

// Runs git in `dir`, returning what it writes.
function git(dir: string, ...args: string[]): Buffer {
  return execFileSync("git", args, { cwd: dir, maxBuffer: 64 * 1024 * 1024 });
}

/** Copies the contract and its transcripts of `ref` from GitHub into `dir`, with `source.json`. */
export function copyContract(ref: string, dir: string): Source {
  if (!validRef(ref)) throw new Error(`Not a tag or a full commit sha: ${ref}`);
  const work = mkdtempSync(join(tmpdir(), "aula-contract-"));
  try {
    git(work, "init", "--quiet");
    git(work, "fetch", "--quiet", "--depth", "1", `https://github.com/${REPOSITORY}.git`, ref);
    const names = git(work, "ls-tree", "--name-only", "FETCH_HEAD", "api/transcripts/")
      .toString("utf8")
      .split("\n")
      .map((path) => path.replace("api/transcripts/", ""))
      .filter((name) => /^[\w.-]+\.json$/.test(name));
    rmSync(join(dir, "transcripts"), { recursive: true, force: true });
    mkdirSync(join(dir, "transcripts"), { recursive: true });
    writeFileSync(join(dir, CONTRACT_FILE), git(work, "show", `FETCH_HEAD:api/${CONTRACT_FILE}`));
    for (const name of names)
      writeFileSync(
        join(dir, "transcripts", name),
        git(work, "show", `FETCH_HEAD:api/transcripts/${name}`),
      );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const source: Source = { ref, sha256: contractHash(dir) };
  writeFileSync(join(dir, "source.json"), `${JSON.stringify(source, null, 2)}\n`);
  return source;
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(invoked).href) {
  const ref = process.argv[2] ?? "";
  try {
    const source = copyContract(ref, CONTRACT_DIR);
    process.stdout.write(`Copied the contract of ${source.ref}.\n`);
  } catch (error) {
    process.stderr.write(`${String(error)}\n`);
    process.exitCode = 1;
  }
}
