import type { AgentSetting } from "../../shared/agent";
import { type AgentLocation, type RepositoryPick, defaultAgent, describeNoDefaultAgent, whyNoDefaultAgent } from "../../shared/agent-lookup";
import { isCommitHash } from "../../shared/file-changes";
import { type ResolveRebaseConflictsRequest, isPromptBase, paneSizeOr, rebaseConflictsPrompt } from "../../shared/rebase-agent";
import { type OpenTerminalRequest, type OpenTerminalResult, pasteProblem } from "../../shared/terminal";
import type { MockChopInput } from "./mock-terminals";
import type { Repository, Worktree } from "../../shared/model";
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

/** The result of a rebase that ran: the record Timber writes, read as the main process reads it. */
function writtenRebase(
	repository: Repository, worktree: Worktree, shown: string,
	rebase: Record<string, unknown>, outcome: "succeeded" | "failed", diagnostic: string | null, printed: string,
): RebaseResult {
	const exitCode = outcome === "failed" ? 1 : 0;
	const text = JSON.stringify({
		schemaVersion: 1, command: "rebase", outcome, exitCode, materialized: false, diagnostic,
		repository: { commonGitDir: `${repository.path}/.git`, primaryWorktreeRoot: repository.path, currentWorktreeRoot: repository.path },
		worktree: worktreeRecord(worktree),
		rebase,
	});
	const run: TimberRun = { command: shown, result: readTimberResult("rebase", text, exitCode), output: { text: printed, truncated: false } };
	return readRebaseResult(run, worktree.path);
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
		writtenRebase(repository, worktree, shown, rebase, outcome, diagnostic, printed);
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

/**
 * What the pretend main process starts for `resolveRebaseConflicts`, as
 * ../../bun/rebase-agent.ts decides it: the worktree as the list has it, or
 * null when it is not listed with its folder there; the files of its paused
 * rebase, or null when none is paused; and the saved agents, where they were
 * found, and the repository's pick. The prompt is built from those files,
 * never from the request. The pretend rebase goes onto the base Timber
 * reported, so a base worth naming (`isPromptBase`) is named; any other is
 * named as the saved base.
 */
export function resolveRebaseStart(
	request: ResolveRebaseConflictsRequest, worktree: Worktree | null, conflicts: readonly string[] | null,
	choice: { agents: readonly AgentSetting[]; locations: readonly AgentLocation[]; pick: RepositoryPick },
): { ok: true; request: OpenTerminalRequest; chop: MockChopInput } | { ok: false; refusal: OpenTerminalResult } {
	const nothing = "No agent was started.";
	const refuse = (outcome: "failed" | "not-listed" | "not-configured", message: string) => ({ ok: false as const, refusal: { outcome, message } });
	if (worktree === null) return refuse("not-listed", `Timber lists no worktree at ${request.worktree} in ${request.repository}. ${nothing} Refresh the list.`);
	if (conflicts === null) return refuse("failed", `No rebase is paused in ${worktree.path} now. ${nothing}`);
	const agent = defaultAgent(choice.agents, choice.locations, choice.pick);
	if (agent === null) return refuse("not-configured", `${describeNoDefaultAgent(whyNoDefaultAgent(choice.agents, choice.locations, choice.pick))} ${nothing}`);
	const text = rebaseConflictsPrompt(isPromptBase(request.base) ? request.base : null, conflicts);
	const problem = pasteProblem(text);
	if (problem !== null) return refuse("failed", `The prompt cannot be sent to an agent: ${problem} ${nothing}`);
	return {
		ok: true,
		request: { repository: request.repository, worktree: worktree.path, cols: paneSizeOr(request.cols, 80), rows: paneSizeOr(request.rows, 24), agent: agent.name },
		chop: { kind: "prompt", text, rebase: true },
	};
}
