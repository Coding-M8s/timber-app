import { readFile } from "node:fs/promises";
import { resolve as resolvePath } from "node:path";
import type { AgentSetting } from "../shared/agent";
import { type AgentLookup, defaultAgent, describeNoDefaultAgent, whyNoDefaultAgent } from "../shared/agent-lookup";
import { messageOf } from "../shared/error-message";
import { isCommitHash } from "../shared/file-changes";
import { type ResolveRebaseConflictsRequest, conflictedPathsOf, isPromptBase, paneSizeOr, rebaseConflictsPrompt } from "../shared/rebase-agent";
import { type OpenTerminalRequest, type OpenTerminalResult, pasteProblem } from "../shared/terminal";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import { type ReadGitRun, readGit as runGit } from "./read-git";
import { readAgentChoice } from "./saved-agents";
import type { ChopInput } from "./terminals";

/**
 * Start the repository's default agent in a worktree whose rebase stopped on
 * conflicts, and send it the prompt to resolve them once it is ready, as a
 * prompt chop's is sent (see ../shared/rebase-agent.ts). Everything in the
 * prompt is read here, never taken from the window: the conflicted files,
 * with read-only Git, and the commit the rebase goes onto, from Git's own
 * file for the paused rebase, found with `git rev-parse --git-path`. The base the window
 * names is only a name for that commit: it is used when Git resolves it to
 * exactly that commit, and otherwise the prompt names the commit itself.
 * Nothing starts unless Git says the rebase is paused there.
 */
export interface RebaseAgentOptions {
	findRepository: FindRepository;
	openTerminal: (request: OpenTerminalRequest, chop: ChopInput) => Promise<OpenTerminalResult>;
	agents: () => Promise<readonly AgentSetting[]>;
	locate: (agent: AgentSetting) => AgentLookup;
	repositoryAgent: (checkout: string) => Promise<string | null>;
	/** Read-only Git, in the worktree. Tests may pass another. */
	readGit?: (args: readonly string[], cwd: string) => Promise<ReadGitRun>;
}

const NOTHING_STARTED = "No agent was started.";
const GIT_TIMEOUT_MS = 10_000;
const GIT_LIMIT_BYTES = 1_000_000;

/** Whether the request has the shape the window sends: only its strings are read. */
function readableRequest(request: unknown): request is ResolveRebaseConflictsRequest {
	if (typeof request !== "object" || request === null) return false;
	const { repository, worktree } = request as Partial<ResolveRebaseConflictsRequest>;
	return typeof repository === "string" && typeof worktree === "string";
}

/** What a paused rebase is waiting on: its conflicted files, and the commit it goes onto, or null when Git does not say. */
type PausedRebase = { ok: true; paths: string[]; onto: string | null } | { ok: false; message: string };

export function createRebaseAgent(options: RebaseAgentOptions): (request: ResolveRebaseConflictsRequest) => Promise<OpenTerminalResult> {
	const { findRepository, openTerminal, agents, locate, repositoryAgent } = options;
	const readGit = options.readGit ?? ((args, cwd) => runGit(args, { cwd, timeoutMs: GIT_TIMEOUT_MS, limitBytes: GIT_LIMIT_BYTES }));
	const failed = (message: string): OpenTerminalResult => ({ outcome: "failed", message });

	/** One line Git printed, or null when it did not exit with 0 by itself. */
	async function gitLine(args: readonly string[], worktree: string): Promise<string | null> {
		const run = await readGit(args, worktree);
		return run.started && run.exitCode === 0 && !run.truncated ? run.stdout.trim() : null;
	}

	/** The commit the paused rebase goes onto, from Git's own state for it, or null when it cannot be read. */
	async function ontoOf(worktree: string): Promise<string | null> {
		for (const state of ["rebase-merge/onto", "rebase-apply/onto"]) {
			const path = await gitLine(["rev-parse", "--git-path", state], worktree);
			if (path === null || path === "") continue;
			const commit = await readFile(resolvePath(worktree, path), "utf8").then(text => text.trim().toLowerCase(), () => null);
			if (commit !== null && isCommitHash(commit)) return commit;
		}
		return null;
	}

	/** The conflicted files and the commit of a paused rebase, or why there is none to resolve. */
	async function pausedIn(worktree: string): Promise<PausedRebase> {
		// REBASE_HEAD is there only while a rebase stopped, waiting for the person.
		const paused = await readGit(["rev-parse", "--quiet", "--verify", "REBASE_HEAD"], worktree);
		if (!paused.started) return { ok: false, message: `Could not run Git in ${worktree}: ${messageOf(paused.error)}. ${NOTHING_STARTED}` };
		if (paused.timedOut || paused.exitCode === null) return { ok: false, message: `Git did not answer in ${worktree} in time. ${NOTHING_STARTED}` };
		if (paused.exitCode !== 0) return { ok: false, message: `No rebase is paused in ${worktree} now. ${NOTHING_STARTED}` };
		const listed = await readGit(["diff", "--name-only", "--diff-filter=U", "-z"], worktree);
		if (!listed.started || listed.exitCode !== 0 || listed.truncated) return { ok: false, message: `Git could not list the conflicted files in ${worktree}. ${NOTHING_STARTED}` };
		return { ok: true, paths: conflictedPathsOf(listed.stdout), onto: await ontoOf(worktree) };
	}

	/**
	 * How the prompt names the base: as the window named it when Git resolves
	 * that name to the commit the rebase goes onto, else by that commit, else
	 * as its saved base.
	 */
	async function baseName(worktree: string, named: unknown, onto: string | null): Promise<string | null> {
		if (onto === null || !isPromptBase(named)) return onto;
		const commit = await gitLine(["rev-parse", "--verify", "--quiet", "--end-of-options", `${named}^{commit}`], worktree);
		return commit?.toLowerCase() === onto ? named : onto;
	}

	return async request => {
		if (!readableRequest(request)) return failed(`The request to resolve a rebase is not complete. ${NOTHING_STARTED}`);
		const { repository, worktree } = request;
		const listed = await findListedWorktree(findRepository, repository, worktree, NOTHING_STARTED);
		if (!listed.ok) return { outcome: "not-listed", message: listed.message };
		const paused = await pausedIn(worktree);
		if (!paused.ok) return failed(paused.message);
		const choice = await readAgentChoice(agents, repositoryAgent, locate, repository);
		if (!choice.ok) return failed(choice.message);
		const agent = defaultAgent(choice.saved, choice.locations, choice.pick);
		if (agent === null) return { outcome: "not-configured", message: `${describeNoDefaultAgent(whyNoDefaultAgent(choice.saved, choice.locations, choice.pick))} ${NOTHING_STARTED}` };
		const text = rebaseConflictsPrompt(await baseName(worktree, request.base, paused.onto), paused.paths);
		const problem = pasteProblem(text);
		if (problem !== null) return failed(`The prompt cannot be sent to an agent: ${problem} ${NOTHING_STARTED}`);
		return openTerminal({ repository, worktree, cols: paneSizeOr(request.cols, 80), rows: paneSizeOr(request.rows, 24), agent: agent.name }, { kind: "prompt", text, rebase: true });
	};
}
