import { type ArenaToolList, offeredArenaTools } from "../shared/arenas";
import { type DispatchAgent, type DispatchRequest, type DispatchState, crewRolesOf, judgedAgents } from "../shared/dispatch";
import { type NotOffered } from "../shared/dispatch-offer";
import { describeNotDispatched } from "../shared/agent-rules";
import { fitsOneMessage } from "../shared/phone/protocol";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTrackers } from "../shared/issue-trackers";
import type { Repository } from "../shared/model";
import type { Workflow } from "../shared/workflows";
import { startingAgent } from "../mainview/components/worktree-modes/agent-choice";
import { type DispatchRow, type DispatchSources, type RowChoice, type RowChoices, UNTOUCHED, dispatchRows } from "../mainview/dispatch-format";
import { freePlaces } from "../mainview/dispatch-queue-format";
import type { RaceSources } from "../mainview/race-format";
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
	/** What a race is judged against (issue 1324): Timber's arena tools, null until read, and whether it has arenas at all. Left out, nothing can be raced. */
	race?: { tools: ArenaToolList | null; unsupported: boolean };
}

/** Said when the request would not fit in one message to the desktop, which would close the connection. */
export const DISPATCH_TOO_LARGE = "This dispatch is too large to send from this device. Tick fewer issues, or dispatch them at the desktop.";

/** Why this request cannot be sent, or null: a message over the bridge's limit closes the connection instead of being answered. */
export const whyTooLarge = (request: DispatchRequest): string | null => fitsOneMessage(request) ? null : DISPATCH_TOO_LARGE;

/** Why a saved agent is not there to start on the desktop, or null. */
export function whyNotThere(name: string, lookup: DispatchAgent["lookup"] | null): string | null {
	if (lookup === null || lookup.state === "found") return null;
	return lookup.state === "unusable" ? lookup.message : `${name} was not found on the desktop.`;
}

/**
 * The desktop dialog's rules for a race, over what a phone reads. No sign-in is
 * sent: none keeps an agent out of Dispatch, and what the desktop does not
 * offer is in its own list, asked first.
 */
function phoneRaceSources({ tools, unsupported }: NonNullable<PhoneDispatchReads["race"]>, saved: readonly DispatchAgent[], notOffered: readonly NotOffered[], limit: number): RaceSources {
	const barred = (name: string) => {
		const gone = whyNotThere(name, saved.find(agent => agent.name === name)?.lookup ?? null);
		if (gone !== null) return gone;
		const out = notOffered.find(agent => agent.name === name);
		return out === undefined ? null : describeNotDispatched(name, out.why);
	};
	return { kinds: {}, tools: tools === null ? null : offeredArenaTools(tools), limit, unsupported, by: "dispatch", barred };
}

/** `crew` is the one picked for this Dispatch, or undefined for the repository's own. */
export function phoneDispatchSources({ repository, trackers, dispatches, agents, workflows, race }: PhoneDispatchReads, limit: number, crew?: string, models?: DispatchSources["models"]): DispatchSources {
	const fallback = workflows.result?.fallback;
	return {
		githubRepository: trackers?.ok ? trackers.githubRepository : null,
		worktrees: repository.worktrees,
		starting: dispatches?.starting ?? [],
		queue: dispatches?.queue ?? [],
		free: freePlaces(dispatches ?? undefined, limit),
		agents: judgedAgents(agents.saved),
		// Null until read, so a label rule's agent is not taken for one that is missing.
		locations: agents.read ? agents.saved.map(({ name, command, lookup }) => ({ name, command, lookup })) : null,
		// Not known, and not "names none": with no default agent, none of the others takes its place.
		repositoryAgent: fallback !== undefined && "name" in fallback ? fallback.name : undefined,
		workflows: workflowOptions(workflows),
		notOffered: dispatches?.notOffered ?? [],
		...crewRolesOf(dispatches, crew),
		...(models === undefined ? {} : { models }),
		...(race === undefined ? {} : { race: phoneRaceSources(race, agents.saved, dispatches?.notOffered ?? [], limit) }),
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
	// A race runs no workflow and names its own agents, so only its own problem stands.
	if (row.race !== null) return reads.agents.read ? row.problem : whyNoDefault(reads);
	const gone = pickProblem(workflowOptions(reads.workflows), choice.workflow);
	if (gone !== null) return gone;
	// The provider's reason stands.
	return row.barred !== null ? row.problem : saidOnPhone(row, reads);
}

/** The desktop dialog's rows, each problem in words that fit what a phone knows. */
export const phoneDispatchRows = (issues: readonly SuggestedIssue[], choices: RowChoices, reads: PhoneDispatchReads, sources: DispatchSources): DispatchRow[] =>
	dispatchRows(issues, choices, sources).map(row => ({ ...row, problem: problemOf(row, choices[row.key] ?? UNTOUCHED, reads) }));
