import { baseName } from "./base-name";
import { type BaseUpdateResult, readBaseUpdateResult } from "./timber-base-update";
import type { TimberRun } from "./timber-result";

/**
 * `timber rebase` with a result file, and what its record means to the
 * interface. Pure: the interface words the command from the same function the
 * main process runs it from (see src/bun/worktree-commands.ts), so the command
 * shown is the command that runs.
 *
 * Timber owns every rule about when a rebase may run and what it leaves
 * behind. Nothing here repeats one: the record says how the rebase ended, and
 * this reads it. The app never runs a Git command for a rebase, so a rebase
 * that stopped on conflicts is left exactly as Git left it. The one exception
 * to leaving it: a rebase the app started by itself to merge a plan's pull
 * request (issue 1554, ./auto-merge-runner.ts) is aborted, through the same
 * action the person's Abort button uses, before the worker is asked to resolve
 * the conflicts.
 */

/** Rebase one worktree and report how it ended. */
export interface RebaseRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. It is the selector given to Timber. */
	worktree: string;
	/** What to rebase onto, given to Timber as `--base`. Null for the base Timber saved for the worktree. */
	onto: string | null;
}

/**
 * Everything after `timber`: the options first, then `--`, then the
 * worktree's registered path as one argument, so a path that starts with a
 * dash is never read as an option. `resultFile` is put in as it is.
 */
export function rebaseResultArguments(request: Pick<RebaseRequest, "worktree" | "onto">, resultFile: string): string[] {
	const base = request.onto === null ? [] : ["--base", request.onto];
	return ["rebase", ...base, "--result-file", resultFile, "--", request.worktree];
}

/** The longest note for the agent Timber takes, counted as Timber counts it: with spaces at either end trimmed. */
export const RESOLVE_NOTE_LIMIT = 4000;

/**
 * The note for the agent as Timber gets it: the text as typed, or null when
 * it is blank or whitespace only, so `--resolve-note` is left out. Undefined
 * when Timber would refuse it (longer than `RESOLVE_NOTE_LIMIT` once trimmed,
 * or with a NUL, which no argument can hold).
 */
export function resolveNoteOf(text: string): string | null | undefined {
	const trimmed = text.trim();
	if (trimmed === "") return null;
	if (trimmed.length > RESOLVE_NOTE_LIMIT || text.includes("\0")) return undefined;
	return text;
}

/**
 * Everything after `timber` to hand a paused rebase to Timber's configured
 * `[agent]` (`timber rebase --resolve`): Timber backs the worktree up, starts
 * the agent in the same terminal, and asks before it continues. The note goes
 * in the same argument as its option (`--resolve-note=<note>`), so a note that
 * starts with a dash is never read as an option, and it is one argument that
 * no shell reads. A null note leaves the option out. The worktree's
 * registered path comes after `--`, as for `rebaseResultArguments`.
 */
export function rebaseResolveArguments(worktree: string, note: string | null): string[] {
	return ["rebase", "--resolve", ...(note === null ? [] : [`--resolve-note=${note}`]), "--", worktree];
}

/**
 * How one rebase ended, as the record says (`BaseUpdateResult` in
 * ./timber-base-update.ts). "rebased": the branch was rebased onto `base`.
 */
export type RebaseResult = BaseUpdateResult<"rebased">;

/** What one run of `timber rebase --result-file` came to (`readBaseUpdateResult`). */
export function readRebaseResult(run: TimberRun, worktreePath: string): RebaseResult {
	return readBaseUpdateResult(run, worktreePath, "rebase", "rebased");
}

/**
 * A base ref as a person says it (`baseName` in ./base-name.ts, which takes
 * the repository's `remotes`): `refs/remotes/origin/main` is `origin/main`,
 * `refs/heads/main` is `main`, and a commit's full hash is `a1b2c3d`. Null,
 * which means the base Timber saved for the worktree, reads as "its saved
 * base".
 */
export function shortBase(ref: string | null, remotes?: readonly string[]): string {
	return ref === null ? "its saved base" : baseName(ref, remotes);
}
