/**
 * The main process's part of merging by itself (issue 1554): the person's
 * `gh` reads and merges a pull request, `timber rebase` and `timber publish`
 * bring one that fell behind up to date. What is merged, and when, is
 * ../shared/auto-merge-runner.ts's to say.
 */
import { type MergeRead, mergeArguments, mergeCommand, mergeReadArguments, readMergeFacts } from "../shared/auto-merge";
import type { MergeAttempt, MergeMachine } from "../shared/auto-merge-runner";
import { type FinishOperationRequest, type FinishOperationResult, finishArguments } from "../shared/conflicts";
import { hideSecrets } from "../shared/secrets";
import type { SyncActionRequest, SyncActionResult } from "../shared/sync-actions";
import { publishResultArguments } from "../shared/timber-publish";
import { type RebaseRequest, type RebaseResult, rebaseResultArguments } from "../shared/timber-rebase";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";
import { type GitRun, createGitRunner } from "./fetch-git";
import { findExecutable } from "./find-executable";
import { readHeadCommit, readRebaseOrigin, readRebasingBranch } from "./git-engine";
import { searchPath } from "./timber";

export interface MergeMachineOptions {
	/** `gh` is looked for on its PATH, and runs with it. */
	environment?: Record<string, string | undefined>;
	rebase(request: RebaseRequest): Promise<RebaseResult>;
	finishOperation(request: FinishOperationRequest): Promise<FinishOperationResult>;
	sync(request: SyncActionRequest): Promise<SyncActionResult>;
	/** Where each command that changes something is written before it runs. */
	log(text: string): void;
}

const GH_WORDS = { what: "the GitHub CLI", command: "gh", section: "your PATH" };
export const NO_GH = "Install the GitHub CLI (gh) and sign in to it, to merge by itself.";

/** `gh` asks for nothing and says nothing of its own updates. */
const GH_ENVIRONMENT = { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" };
/** A read of one pull request. */
const READ_LIMIT = 30_000;
/** A merge waits for GitHub to make the commit. */
const MERGE_LIMIT = 2 * 60_000;

/** What `gh` said of a failure, short and with no secret. */
const said = ({ stderr, exitCode }: GitRun): string => hideSecrets(stderr.trim()) || `gh ended with code ${exitCode}.`;

export function createMergeMachine({ environment = process.env, rebase, finishOperation, sync, log }: MergeMachineOptions): MergeMachine {
	const find = () => findExecutable("gh", searchPath(environment), GH_WORDS);

	async function gh(repository: string, args: string[], limitMilliseconds: number): Promise<GitRun | null> {
		const found = find();
		if (!found.ok) return null;
		return createGitRunner(found.path, environment, "gh")(args, { network: true, cwd: repository, env: GH_ENVIRONMENT, limitMilliseconds });
	}

	async function pushed(repository: string, worktree: string, { from, to, branch, target }: Parameters<MergeMachine["push"]>[2]): Promise<MergeAttempt> {
		const result = await sync({ action: "force-push", repository, worktree, target: { ...target, branch, commit: to, lease: from } });
		return result.outcome === "done" ? { ok: true } : { ok: false, message: result.failure.diagnostic };
	}

	return {
		unavailable: async () => find().ok ? null : NO_GH,

		async read(repository, request): Promise<MergeRead> {
			const run = await gh(repository, mergeReadArguments(request), READ_LIMIT);
			if (run === null) return { ok: false, message: NO_GH };
			if (run.exitCode !== 0) return { ok: false, message: `GitHub could not be read: ${said(run)}` };
			let facts = null;
			try {
				facts = readMergeFacts(JSON.parse(run.stdout));
			} catch {
				// Not JSON: said below.
			}
			return facts === null ? { ok: false, message: "GitHub's answer about the pull request could not be read." } : { ok: true, facts };
		},

		async merge(repository, facts) {
			log(`Merging when ready: ${mergeCommand(facts)}`);
			const run = await gh(repository, mergeArguments(facts), MERGE_LIMIT);
			if (run === null) return { ok: false, message: NO_GH };
			return run.exitCode === 0 ? { ok: true } : { ok: false, message: said(run) };
		},

		rebase(request) {
			log(`Merging when ready: ${describeTimberCommand(rebaseResultArguments(request, RESULT_FILE_PLACEHOLDER))}`);
			return rebase(request);
		},

		async abort(repository, worktree, { branch, head }) {
			const [rebasing, origin] = await Promise.all([readRebasingBranch(worktree), readRebaseOrigin(worktree)]);
			// Only the rebase the app started: one a person or an agent has since taken over is left alone.
			if (rebasing !== branch || origin !== head) return false;
			log(`Merging when ready: git ${finishArguments("rebase", "abort").join(" ")}, in ${worktree}`);
			const result = await finishOperation({ repository, worktree, operation: "rebase", action: "abort", shown: finishArguments("rebase", "abort") });
			return result.outcome === "finished" && await readRebasingBranch(worktree) === null && await readHeadCommit(worktree) === head;
		},

		push(repository, worktree, push) {
			log(`Merging when ready: ${describeTimberCommand(publishResultArguments(worktree, RESULT_FILE_PLACEHOLDER, push.from))}`);
			return pushed(repository, worktree, push);
		},
	};
}
