import type { DispatchState } from "../shared/dispatch";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTrackers } from "../shared/issue-trackers";
import type { Repository } from "../shared/model";
import type { SetupWait } from "../shared/setup-wait";
import type { Workflow } from "../shared/workflows";
import { type DispatchRow, type DispatchSources, type RowChoice, type RowChoices, PICK_ANOTHER_WORKFLOW, UNTOUCHED, dispatchFollowUps, dispatchRows } from "../mainview/dispatch-format";
import { freePlaces } from "../mainview/dispatch-queue-format";
import type { Agents } from "./use-agents";
import { type RepositoryWorkflows, type RunStep, pickProblem, workflowOptions } from "./workflow-plan";

/**
 * The Dispatch screen's rows and commands (issue 1094): the desktop dialog's
 * own (src/mainview/dispatch-format.ts), over what a phone knows. A phone has
 * the saved agents that were found by name alone, never their commands, and
 * the repository's default agent or the desktop's reason that there is none.
 * Pure.
 */

/** Where the commands go while no issue is ticked. */
export const TICK_FOR_COMMAND = "Tick an issue to see its command.";

/** What the phone read for the screen. */
export interface PhoneDispatchReads {
	repository: Pick<Repository, "worktrees">;
	trackers: IssueTrackers | undefined;
	/** Undefined until read, and null when it could not be. */
	dispatches: DispatchState | null | undefined;
	agents: Agents;
	workflows: { result: RepositoryWorkflows | null; problem: string | null };
}

export function phoneDispatchSources({ repository, trackers, dispatches, agents, workflows }: PhoneDispatchReads, limit: number): DispatchSources {
	const fallback = workflows.result?.fallback;
	return {
		githubRepository: trackers?.ok ? trackers.githubRepository : null,
		worktrees: repository.worktrees,
		starting: dispatches?.starting ?? [],
		queue: dispatches?.queue ?? [],
		free: freePlaces(dispatches ?? undefined, limit),
		agents: agents.agents.map(name => ({ name, command: "" })),
		locations: agents.agents.map(name => ({ name, command: "", lookup: { state: "found", path: "" } })),
		// Not known, and not "names none": with no default agent, none of the others takes its place.
		repositoryAgent: fallback !== undefined && "name" in fallback ? fallback.name : undefined,
		workflows: workflowOptions(workflows),
		notOffered: dispatches?.notOffered ?? [],
		implementer: dispatches?.implementer,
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
	return agents.agents.length === 0 ? why.trim() || "The desktop found no agent." : `${why}Pick an agent.`;
}

/** Whether a row's agent is the crew's implementer, whose own reason stands. */
const byCrew = ({ agent }: RowChoice, { implementer }: DispatchSources) => agent === undefined && implementer !== undefined && !implementer.deleted;

/** A row's problem, in the phone's words where it is about the default agent or about agents not read yet. */
function saidOnPhone(row: DispatchRow, choice: RowChoice, reads: PhoneDispatchReads, sources: DispatchSources): string | null {
	if (row.problem === null) return null;
	return !reads.agents.read || (row.plan.source === "pick" && !byCrew(choice, sources)) ? whyNoDefault(reads) : row.problem;
}

/** Why a ticked issue cannot be dispatched as it is chosen, or null. A picked workflow that left the list is never dropped without a word. */
function problemOf(row: DispatchRow, choice: RowChoice, reads: PhoneDispatchReads, sources: DispatchSources): string | null {
	if (!row.ticked) return null;
	const gone = pickProblem(workflowOptions(reads.workflows), choice.workflow);
	if (gone !== null) return gone;
	// The provider's reason stands. A phone cannot put an agent in place of a workflow's own, so it picks another workflow there.
	if (row.barred !== null) return row.plan.source === "workflow" ? `${row.barred} ${PICK_ANOTHER_WORKFLOW}` : row.problem;
	return saidOnPhone(row, choice, reads, sources);
}

/** The desktop dialog's rows, each problem in words that fit what a phone knows. */
export const phoneDispatchRows = (issues: readonly SuggestedIssue[], choices: RowChoices, reads: PhoneDispatchReads, sources: DispatchSources): DispatchRow[] =>
	dispatchRows(issues, choices, sources).map(row => ({ ...row, problem: problemOf(row, choices[row.key] ?? UNTOUCHED, reads, sources) }));

/** What starts after the worktrees, as the desktop's dialog says it. A saved agent is named, without the command a phone does not have. */
export const phoneFollowUps = (rows: readonly DispatchRow[], wait: SetupWait | null): RunStep[] =>
	dispatchFollowUps(rows, wait ?? undefined).map(({ note, command }) => command === "" ? { note: note.replace(/:$/, "."), command: null } : { note, command });
