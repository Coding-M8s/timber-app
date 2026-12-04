import type { AgentSetting } from "./agent";
import { type AgentLocation, type RepositoryPick, defaultAgent, describeNoDefaultAgent, whyNoDefaultAgent } from "./agent-lookup";
import type { ChopInput } from "./open-request";
import { cleanLine } from "./safe-text";
import { type OpenTerminalRequest, type OpenTerminalResult, pasteProblem } from "./terminal";
import { shortBase } from "./timber-rebase";

/**
 * Resolving a paused rebase with the repository's default agent, from the
 * Rebase dialog's conflicts view (`Engine.resolveRebaseConflicts`). Pure, so
 * the prompt can be tested without a window or a terminal. The main process
 * reads the conflicted files and the commit the rebase goes onto from Git
 * itself and builds the prompt here; the window only names the worktree and
 * the base Timber reported.
 */

/** Start the default agent in a worktree whose rebase stopped on conflicts, with a prompt to resolve them. */
export interface ResolveRebaseConflictsRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	/**
	 * The base the rebase went onto, as Timber reported it, or null when it
	 * reported none. Only a name for the commit the rebase goes onto: the
	 * prompt uses it when Git resolves it to that commit, else the commit.
	 */
	base: string | null;
	/** The size of the pane, so the agent's first screen is drawn for it. */
	cols: number;
	rows: number;
}

/**
 * Whether a base is worth asking Git about: a branch, a remote branch, a full
 * ref, or a commit, as Timber reports one, with no spaces, no `..`, and
 * nothing outside the characters most refs use. Not enough by itself: the
 * main process names it in the prompt only once Git resolves it to the commit
 * the rebase goes onto.
 */
export function isPromptBase(base: unknown): base is string {
	return typeof base === "string" && /^[A-Za-z0-9][A-Za-z0-9._/@+-]{0,254}$/.test(base) && !base.includes("..");
}

/** A pane size from the request when it is a whole number from 1 to 1000, else `fallback`. */
export function paneSizeOr(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 1000 ? value : fallback;
}

/** The conflicted paths in what `git diff --name-only --diff-filter=U -z` printed, each once, in Git's order. */
export function conflictedPathsOf(stdout: string): string[] {
	return [...new Set(stdout.split("\0").filter(path => path !== ""))];
}

/**
 * The one prompt the agent gets: the base, every conflicted file, the steps
 * to resolve, stage, and continue, repeated while new conflicts come up, and
 * the rule to stop and ask rather than guess. It never asks the agent to
 * abort. A path with a character that could act in a terminal shows it as
 * U+FFFD (`cleanLine`), so the prompt can always be sent.
 */
export function rebaseConflictsPrompt(base: string | null, conflicts: readonly string[]): string {
	const files = conflicts.length === 0
		? ["Git lists no conflicted files right now."]
		: ["Conflicted files:", ...conflicts.map(path => `- ${cleanLine(path)}`)];
	return [
		`The rebase of this worktree onto ${shortBase(base)} stopped on conflicts. Git paused it, and it is still paused.`,
		"",
		...files,
		"",
		"Please finish the rebase:",
		"1. Run `git status` to see where the rebase stands now, since the list above may be out of date.",
		"2. Resolve each conflicted file, keeping what this branch meant to do together with the changes from the base, then stage it with `git add`.",
		"3. Run `git -c core.editor=true rebase --continue`, so Git keeps each commit's message without opening an editor.",
		"4. If Git stops on new conflicts, repeat these steps until the rebase finishes.",
		"",
		"If the intent of a conflict is unclear, stop and ask me before you change it, rather than guess.",
		"Never run `git rebase --abort`, `git rebase --skip`, or `git reset` on your own: going back or dropping a commit is my decision.",
	].join("\n");
}

/** What ends a refusal to start the agent that resolves a rebase. */
export const REBASE_AGENT_NOT_STARTED = "No agent was started.";

/** Whether the request has the shape the window sends: only its strings are read. */
export function rebaseRequestReadable(request: unknown): request is ResolveRebaseConflictsRequest {
	if (typeof request !== "object" || request === null) return false;
	const { repository, worktree } = request as Partial<ResolveRebaseConflictsRequest>;
	return typeof repository === "string" && typeof worktree === "string";
}

/**
 * What starts to resolve a paused rebase, once each engine has read the
 * rebase and the agents: the repository's default agent in `worktree` with
 * the prompt for `conflicts`, the files Git reports, never the request's, and
 * `base` named when it is worth naming. Or why no agent starts. The main
 * process (../bun/rebase-agent.ts) and the mock engine both decide with it.
 */
export function rebaseAgentStart(
	request: ResolveRebaseConflictsRequest,
	worktree: string,
	base: string | null,
	conflicts: readonly string[],
	choice: { agents: readonly AgentSetting[]; locations: readonly AgentLocation[]; pick: RepositoryPick },
): { ok: true; request: OpenTerminalRequest; chop: ChopInput } | { ok: false; refusal: OpenTerminalResult } {
	const agent = defaultAgent(choice.agents, choice.locations, choice.pick);
	if (agent === null) {
		return { ok: false, refusal: { outcome: "not-configured", message: `${describeNoDefaultAgent(whyNoDefaultAgent(choice.agents, choice.locations, choice.pick))} ${REBASE_AGENT_NOT_STARTED}` } };
	}
	const text = rebaseConflictsPrompt(base, conflicts);
	const problem = pasteProblem(text);
	if (problem !== null) return { ok: false, refusal: { outcome: "failed", message: `The prompt cannot be sent to an agent: ${problem} ${REBASE_AGENT_NOT_STARTED}` } };
	return {
		ok: true,
		request: { repository: request.repository, worktree, cols: paneSizeOr(request.cols, 80), rows: paneSizeOr(request.rows, 24), agent: agent.name },
		chop: { kind: "prompt", text, rebase: true },
	};
}
