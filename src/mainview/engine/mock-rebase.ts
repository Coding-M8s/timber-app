import { isCommitHash } from "../../shared/file-changes";
import type { Repository, Worktree } from "../../shared/model";
import { type MergeRequest, type MergeResult, mergeResultArguments, readMergeResult } from "../../shared/timber-merge";
import { type RebaseRequest, type RebaseResult, readRebaseResult, rebaseResultArguments } from "../../shared/timber-rebase";
import { hasLocalChanges } from "../rebase-format";
import { worktreeRecord } from "./mock-pr";
import { RESULT_FILE_PLACEHOLDER, type TimberRun, describeTimberCommand, readTimberResult } from "../../shared/timber-result";

/**
 * Acting out `timber rebase --result-file` for the mock engine. Nothing runs
 * and no branch changes. Each ending writes the record Timber would write, and
 * the record is read exactly as the main process reads a real one, so the
 * interface is tried against the same results it gets in the desktop app.
 */

/** How the acted rebases end. */
export const rebaseEndings = {
	"rebased": "Timber rebases the branch",
	"up-to-date": "The branch already contains its base",
	"conflicts": "Git stops on conflicts, and the rebase is left paused",
	"refused": "Timber refuses before it starts",
	"failed": "Git fails for a reason other than conflicts",
	"no-result": "Timber exits with 1 but leaves no result",
} as const;

export type RebaseEnding = keyof typeof rebaseEndings;

export const isRebaseEnding = (value: unknown): value is RebaseEnding => typeof value === "string" && Object.hasOwn(rebaseEndings, value);

/** The paths the pretend conflicts name. */
export const MOCK_CONFLICTS = ["src/app.ts", "docs/read me.md"];

const TIP = "1111111111111111111111111111111111111111";
const BASE_COMMIT = "2222222222222222222222222222222222222222";

/**
 * The base the pretend Timber rebases onto: what was typed, or
 * `refs/heads/main` for the saved one. A full commit hash stays a hash, in
 * lowercase; a ref stays as it is; a remote branch is named under
 * `refs/remotes`, under `origin` when no remote is given.
 */
export function rebaseBaseOf(requested: string | null): string {
	if (requested === null) return "refs/heads/main";
	if (isCommitHash(requested.toLowerCase())) return requested.toLowerCase();
	if (requested.startsWith("refs/")) return requested;
	return requested.includes("/") ? `refs/remotes/${requested}` : `refs/remotes/origin/${requested}`;
}

/** The run of a rebase or a merge that ran: the record Timber writes, for it to be read as the main process reads it. */
function writtenRun(
	command: "rebase" | "merge", repository: Repository, worktree: Worktree, shown: string,
	fields: Record<string, unknown>, outcome: "succeeded" | "failed", diagnostic: string | null, printed: string,
): TimberRun {
	const exitCode = outcome === "failed" ? 1 : 0;
	const text = JSON.stringify({
		schemaVersion: 1, command, outcome, exitCode, materialized: false, diagnostic,
		repository: { commonGitDir: `${repository.path}/.git`, primaryWorktreeRoot: repository.path, currentWorktreeRoot: repository.path },
		worktree: worktreeRecord(worktree),
		[command]: fields,
	});
	return { command: shown, result: readTimberResult(command, text, exitCode), output: { text: printed, truncated: false } };
}

/**
 * Act out one `timber rebase`. The repository is the one from the pretend
 * list and `worktree` is one it lists whose folder is there. A worktree with
 * modified or untracked files is refused whatever the ending, as Timber does.
 * The base is what was typed, or `refs/heads/main` for the saved one. A full
 * commit hash stays a hash, in lowercase, as Timber reports a commit base.
 */
export function actOutRebase(repository: Repository, worktree: Worktree, request: RebaseRequest, ending: RebaseEnding): RebaseResult {
	const shown = describeTimberCommand(rebaseResultArguments(request, RESULT_FILE_PLACEHOLDER));
	const dirty = hasLocalChanges(worktree);
	const base = rebaseBaseOf(request.onto);
	const baseFields = { base, baseCommit: BASE_COMMIT, originalTip: TIP, conflicts: [] as string[], baseSaved: true };

	const written = (rebase: Record<string, unknown>, outcome: "succeeded" | "failed", diagnostic: string | null, printed: string): RebaseResult =>
		readRebaseResult(writtenRun("rebase", repository, worktree, shown, rebase, outcome, diagnostic, printed), worktree.path);
	const refused = (diagnostic: string) =>
		written({ result: "refused", base: null, baseCommit: null, originalTip: null, conflicts: [], baseSaved: false }, "failed", diagnostic, `error: ${diagnostic}\n`);

	if (ending === "no-result") {
		const run: TimberRun = { command: shown, result: readTimberResult("rebase", null, 1), output: { text: "error: something went wrong\n", truncated: false } };
		return readRebaseResult(run, worktree.path);
	}
	if (dirty) return refused("Rebase requires a clean index/worktree with no staged, unstaged, unmerged or untracked files; preserve them first.");
	if (ending === "refused") return refused(`Base ${base} is missing or ambiguous. Select an exact branch.`);
	const named = worktree.branch ?? worktree.path;
	switch (ending) {
		case "rebased":
			return written({ result: "rebased", ...baseFields }, "succeeded", null, `Rebased ${named} onto ${base}\n`);
		case "up-to-date":
			return written({ result: "up-to-date", ...baseFields }, "succeeded", null, `${named} is already up to date with ${base}\n`);
		case "conflicts": {
			const diagnostic = "Rebase paused with conflicts; resolve and stage them, then continue or abort with Git in the worktree.";
			const printed = `error: Rebase paused with conflicts. Workspace retained at ${worktree.path}; branch ${worktree.branch ?? ""}, base ${base}.\n${MOCK_CONFLICTS.map(path => `  "${path}"`).join("\n")}\n`;
			return written({ result: "conflicts", ...baseFields, conflicts: MOCK_CONFLICTS }, "failed", diagnostic, printed);
		}
		default: {
			const diagnostic = "Git rebase failed or was interrupted; inspect the worktree with Git before retrying.";
			return written({ result: "failed", ...baseFields, baseSaved: false }, "failed", diagnostic, "error: Git rebase failed (hook rejection or another non-conflict error).\n");
		}
	}
}

/** How the acted merges end. */
export const mergeEndings = {
	"merged": "Timber merges the base in, or moves a branch with no commit of its own forward",
	"up-to-date": "The branch already contains its base",
	"conflicts": "Git stops on conflicts, and the merge is left paused",
	"hook": "A hook rejects the merge commit, and the merge is left in progress",
	"refused": "Timber refuses before it starts",
	"failed": "Git fails before the merge is in progress",
	"no-result": "Timber exits with 1 but leaves no result",
} as const;

export type MergeEnding = keyof typeof mergeEndings;

export const isMergeEnding = (value: unknown): value is MergeEnding => typeof value === "string" && Object.hasOwn(mergeEndings, value);

/** Whether the pretend branch has no commit its base lacks, so a merge only moves it forward. */
export const movesForward = (worktree: Pick<Worktree, "baseCounts">): boolean => worktree.baseCounts?.kind === "counted" && worktree.baseCounts.ahead === 0 && worktree.baseCounts.behind > 0;

/**
 * Act out one `timber merge`, as `actOutRebase` acts out a rebase. A worktree
 * with modified or untracked files is refused whatever the ending, as is one
 * with an operation in progress (`busy`).
 */
export function actOutMerge(repository: Repository, worktree: Worktree, request: MergeRequest, ending: MergeEnding, busy: string | null): MergeResult {
	const shown = describeTimberCommand(mergeResultArguments(request, RESULT_FILE_PLACEHOLDER));
	const base = rebaseBaseOf(request.onto);
	const baseFields = { base, baseCommit: BASE_COMMIT, originalTip: TIP, conflicts: [] as string[], baseSaved: true };
	const written = (merge: Record<string, unknown>, outcome: "succeeded" | "failed", diagnostic: string | null, printed: string): MergeResult =>
		readMergeResult(writtenRun("merge", repository, worktree, shown, merge, outcome, diagnostic, printed), worktree.path);
	const refused = (diagnostic: string) =>
		written({ result: "refused", base: null, baseCommit: null, originalTip: null, conflicts: [], baseSaved: false }, "failed", diagnostic, `error: ${diagnostic}\n`);
	const failed = (diagnostic: string, printed: string) => written({ result: "failed", ...baseFields, baseSaved: false }, "failed", diagnostic, printed);

	if (ending === "no-result") {
		return readMergeResult({ command: shown, result: readTimberResult("merge", null, 1), output: { text: "error: something went wrong\n", truncated: false } }, worktree.path);
	}
	if (busy !== null) return refused(`An existing ${busy} operation is in progress at ${worktree.path}; finish or abort it explicitly before retrying.`);
	if (hasLocalChanges(worktree)) return refused("Merge requires a clean index/worktree with no staged, unstaged, unmerged or untracked files; preserve them first.");
	const named = worktree.branch ?? worktree.path;
	// A branch that already has its base's commits is up to date, as Timber would find.
	const nothingToMerge = worktree.baseCounts?.kind === "counted" && worktree.baseCounts.behind === 0;
	switch (ending === "merged" && nothingToMerge ? "up-to-date" : ending) {
		case "merged": {
			const result = written({ result: "merged", ...baseFields }, "succeeded", null, `Merge completed.\n`);
			return result.outcome === "merged" ? { ...result, fastForward: movesForward(worktree) } : result;
		}
		case "up-to-date":
			return written({ result: "up-to-date", ...baseFields }, "succeeded", null, `${named} is already up to date with ${base}\n`);
		case "conflicts": {
			const diagnostic = "Merge paused with conflicts; resolve and stage them, then continue or abort with Git in the worktree.";
			const printed = `error: Merge paused with conflicts. Workspace retained at ${worktree.path}; branch ${worktree.branch ?? ""}, base ${base}.\n${MOCK_CONFLICTS.map(path => `  "${path}"`).join("\n")}\n`;
			return written({ result: "conflicts", ...baseFields, conflicts: MOCK_CONFLICTS }, "failed", diagnostic, printed);
		}
		case "hook":
			return failed("Git merge failed or was interrupted and left the merge in progress; inspect the worktree with Git before retrying.", "error: the commit-msg hook rejected the merge commit.\n");
		case "failed":
			return failed("Git merge failed or was interrupted; inspect the worktree with Git before retrying.", "error: Git merge failed.\n");
		case "refused":
			return refused(`Base ${base} is missing or ambiguous. Select an exact branch.`);
	}
}
