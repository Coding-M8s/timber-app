import { type BaseUpdateResult, readBaseUpdateResult } from "./timber-base-update";
import type { TimberStatus } from "./model";
import type { TimberRun } from "./timber-result";
import { whyTimberTooOld } from "./timber-version";

/**
 * `timber merge` with a result file (Coding-M8s/timber#381): it merges a
 * worktree's base into its branch. The base never changes, and the branch is
 * never merged into its base. Pure: the interface words the command from the
 * same function the main process runs it from (see
 * src/bun/worktree-commands.ts), so the command shown is the command that
 * runs.
 *
 * Timber owns every rule about when a merge may run and what it leaves behind.
 * The app runs no Git command that changes anything for it, so a merge that
 * stopped on conflicts is left exactly as Git left it, for the Changes view to
 * continue or abort.
 */

/** Merge one worktree's base into its branch and report how it ended. */
export interface MergeRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. It is the selector given to Timber. */
	worktree: string;
	/** What to merge in, given to Timber as `--base`. Null for the base Timber saved for the worktree. */
	onto: string | null;
}

/** Everything after `timber`, in the order `rebaseResultArguments` (./timber-rebase.ts) has it. */
export function mergeResultArguments(request: Pick<MergeRequest, "worktree" | "onto">, resultFile: string): string[] {
	const base = request.onto === null ? [] : ["--base", request.onto];
	return ["merge", ...base, "--result-file", resultFile, "--", request.worktree];
}

/** The first Timber release with `timber merge`. */
export const MERGE_TIMBER_VERSION = "0.5.11";

/** Why nothing can be merged in with the Timber the app found, or null when it can (`whyTimberTooOld`). */
export function whyNoMerge(status: TimberStatus | null): string | null {
	return whyTimberTooOld(status, MERGE_TIMBER_VERSION);
}

type Recorded = BaseUpdateResult<"merged">;

/**
 * How one merge ended (`BaseUpdateResult`). "merged": the branch gained one
 * merge commit, or, with no commit of its own, moved forward to the base.
 * Timber records both the same, so `fastForward` is read from the worktree
 * after it ran.
 */
export type MergeResult = Exclude<Recorded, { outcome: "merged" }> | (Extract<Recorded, { outcome: "merged" }> & { fastForward: boolean });

/** What one run of `timber merge --result-file` came to (`readBaseUpdateResult`). `fastForward` is false until the caller has read the worktree. */
export function readMergeResult(run: TimberRun, worktreePath: string): MergeResult {
	const result = readBaseUpdateResult(run, worktreePath, "merge", "merged");
	return result.outcome === "merged" ? { ...(result as Extract<Recorded, { outcome: "merged" }>), fastForward: false } : result as MergeResult;
}
