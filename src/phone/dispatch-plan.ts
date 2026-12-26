import { type DispatchAgent, type DispatchState, crewRolesOf } from "../shared/dispatch";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTrackers } from "../shared/issue-trackers";
import type { Repository } from "../shared/model";
import type { Workflow } from "../shared/workflows";
import { startingAgent } from "../mainview/components/worktree-modes/agent-choice";
import { type DispatchRow, type DispatchSources, type RowChoice, type RowChoices, UNTOUCHED, dispatchRows } from "../mainview/dispatch-format";
import { freePlaces } from "../mainview/dispatch-queue-format";
import { type RepositoryWorkflows, pickProblem, workflowOptions } from "./workflow-plan";

/**
 * The Dispatch screen's rows (issues 1094 and 1237): the desktop dialog's own
 * (src/mainview/dispatch-format.ts), over what a phone reads: the saved agents
 * with their commands, and the repository's default agent or the desktop's
 * reason that there is none. Pure.
 */

/** Where the commands go while no issue is ticked. */
export const TICK_FOR_COMMAND = "Tick an issue to see its command.";

/** What the phone read for the screen. */
export interface PhoneDispatchReads {
	repository: Pick<Repository, "path" | "worktrees">;
	trackers: IssueTrackers | undefined;
	/** Undefined until read, and null when it could not be. */
	dispatches: DispatchState | null | undefined;
	/** The saved agents, and whether the newest read of them worked. */
	agents: { saved: readonly DispatchAgent[]; read: boolean };
	workflows: { result: RepositoryWorkflows | null; problem: string | null };
}

/** `crew` is the one picked for this Dispatch, or undefined for the repository's own. */
export function phoneDispatchSources({ repository, trackers, dispatches, agents, workflows }: PhoneDispatchReads, limit: number, crew?: string, models?: DispatchSources["models"]): DispatchSources {
	const fallback = workflows.result?.fallback;
	return {
		githubRepository: trackers?.ok ? trackers.githubRepository : null,
		worktrees: repository.worktrees,
		starting: dispatches?.starting ?? [],
		queue: dispatches?.queue ?? [],
		free: freePlaces(dispatches ?? undefined, limit),
		agents: agents.saved.map(({ name, command, agent }) => ({ name, command, ...(agent === undefined ? {} : { agent }) })),
		// Null until read, so a label rule's agent is not taken for one that is missing.
		locations: agents.read ? agents.saved.map(({ name, command, lookup }) => ({ name, command, lookup })) : null,
		// Not known, and not "names none": with no default agent, none of the others takes its place.
		repositoryAgent: fallback !== undefined && "name" in fallback ? fallback.name : undefined,
		workflows: workflowOptions(workflows),
		notOffered: dispatches?.notOffered ?? [],
		...crewRolesOf(dispatches, crew),
		...(models === undefined ? {} : { models }),
	};
}

/** The workflows to pick from, and why there are none when they could not be read. */
export function offeredWorkflows({ result, problem }: PhoneDispatchReads["workflows"]): { workflows: readonly Workflow[]; unread: string | null } {
	if (result === null) return { workflows: [], unread: problem };
	return result.list.ok ? { workflows: result.list.workflows, unread: null } : { workflows: [], unread: result.list.message };
}

/** Why no agent is chosen where the repository's default would be. */
function whyNoDefault({ agents, workflows }: PhoneDispatchReads): string {
	if (!agents.read) return "The desktop's agents are not read yet.";
	const fallback = workflows.result?.fallback;
	const why = fallback !== undefined && "reason" in fallback ? `${fallback.reason} ` : "";
	return !agents.saved.some(({ lookup }) => lookup.state === "found") ? why.trim() || "The desktop found no agent." : `${why}Pick an agent.`;
}

/** A row's problem, in the phone's words where it is about the default agent or about agents not read yet. */
function saidOnPhone(row: DispatchRow, reads: PhoneDispatchReads): string | null {
	if (row.problem === null) return null;
	// The crew's agent has its own reason.
	const noDefault = row.plan.source === "pick" && startingAgent(row.plan) === null && !row.fromCrew;
	return !reads.agents.read || noDefault ? whyNoDefault(reads) : row.problem;
}

/** Why a ticked issue cannot be dispatched as it is chosen, or null. A picked workflow that left the list is never dropped without a word. */
function problemOf(row: DispatchRow, choice: RowChoice, reads: PhoneDispatchReads): string | null {
	if (!row.ticked) return null;
	const gone = pickProblem(workflowOptions(reads.workflows), choice.workflow);
	if (gone !== null) return gone;
	// The provider's reason stands.
	return row.barred !== null ? row.problem : saidOnPhone(row, reads);
}

/** The desktop dialog's rows, each problem in words that fit what a phone knows. */
export const phoneDispatchRows = (issues: readonly SuggestedIssue[], choices: RowChoices, reads: PhoneDispatchReads, sources: DispatchSources): DispatchRow[] =>
	dispatchRows(issues, choices, sources).map(row => ({ ...row, problem: problemOf(row, choices[row.key] ?? UNTOUCHED, reads) }));
