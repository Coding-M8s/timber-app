import type { DispatchAnswer, DispatchIssue, DispatchRequest, DispatchState } from "../shared/dispatch";
import type { DispatchQueueAnswer, DispatchQueueRequest } from "../shared/dispatch-queue";
import type { Engine } from "../shared/engine";
import type { ListedIssues } from "./phone-issues";
import type { WhyNot } from "./repository-list";

/**
 * Dispatch and its queue as a phone may use them (issue 1094). The work is
 * the window's own, on the one queue the main process keeps; what is here
 * narrows it: nothing while Orchestration is off, only issues that a list
 * answered to a phone holds, and only agents the desktop offers. That the
 * workflow is one Timber lists is the runner's own check, for the window too.
 */

type Shared = Pick<Engine, "readShowOrchestration" | "listStartableAgents" | "listWorkflows" | "dispatchIssues" | "changeDispatchQueue" | "readDispatches">;

export interface PhoneDispatchParts {
	repositories: { includes(path: string): Promise<boolean> };
	listed: Pick<ListedIssues, "allowsAll">;
}

/** What a phone is told while Orchestration is off at the desktop. */
export const ORCHESTRATION_OFF = "Orchestration is off at the desktop. Nothing was changed.";

/** Why a phone's dispatch was refused: no list answered to a phone holds every one of its issues. */
export const NOT_LISTED_TO_DISPATCH = "One of these issues is not in a list read on a phone, or is of another repository. Open Dispatch again to read the issues. Nothing was started.";

/**
 * The agents the crew puts in place of a workflow's own: its implementer
 * (issue 1231) and those of its label rules (issue 1240), which the person
 * chose for that at the desktop. A rule's agent may for any issue, since the
 * request carries no labels. One the desktop judged deleted or barred from the
 * role takes no one's place.
 */
function crewAgents(state: DispatchState | null): string[] {
	return [state?.implementer, ...state?.labelRules ?? []].flatMap(role => role === undefined || role.deleted || role.why !== undefined ? [] : [role.agent]);
}

/**
 * Why an issue's agent or workflow cannot be a phone's pick, or null. An agent
 * in place of a workflow's own is the window's alone, since it would get the
 * workflow's prompt: except those of the repository's crew (see `crewAgents`).
 */
async function whyNotPicked(shared: Shared, repository: string, issues: readonly DispatchIssue[]): Promise<string | null> {
	const picked = issues.filter(({ agent }) => agent !== null);
	if (picked.length === 0) return null;
	const offered = await shared.listStartableAgents();
	const missing = picked.find(({ agent }) => !offered.includes(agent!));
	if (missing !== undefined) return `${missing.agent} is not an agent the desktop can start. Nothing was started.`;
	if (picked.every(({ workflow }) => workflow === null)) return null;
	const list = await shared.listWorkflows(repository);
	const own = list.ok ? list.workflows.filter(({ agent }) => agent.kind === "command").map(({ name }) => name) : [];
	const taking = picked.filter(({ workflow }) => workflow !== null && own.includes(workflow));
	if (taking.length === 0) return null;
	const allowed = crewAgents(await shared.readDispatches(repository));
	const taken = taking.find(({ agent }) => !allowed.includes(agent!));
	return taken === undefined ? null : `The ${taken.workflow} workflow sets its own agent. Open Dispatch again to read the workflows. Nothing was started.`;
}

async function dispatchListed(shared: Shared, parts: PhoneDispatchParts, request: DispatchRequest, whyGone: WhyNot): Promise<DispatchAnswer> {
	const { repository, issues } = request;
	const refused = (message: string): DispatchAnswer => ({ outcome: "refused", message });
	if (!await shared.readShowOrchestration()) return refused(ORCHESTRATION_OFF);
	if (!await parts.repositories.includes(repository) || !await parts.listed.allowsAll(repository, issues)) return refused(NOT_LISTED_TO_DISPATCH);
	const why = await whyNotPicked(shared, repository, issues);
	if (why !== null) return refused(why);
	// Those reads can take a while: the switch may be off by now, or the phone removed. One that only disconnected still dispatches.
	if (!await shared.readShowOrchestration()) return refused(ORCHESTRATION_OFF);
	const gone = whyGone();
	return gone === null ? shared.dispatchIssues(request) : refused(gone);
}

/** Start now and Remove, on what is in the queue: the bridge took no other change (readQueueChangeParams), and the runner answers for an issue that left it. */
async function changeQueue(shared: Shared, request: DispatchQueueRequest): Promise<DispatchQueueAnswer> {
	return await shared.readShowOrchestration() ? shared.changeDispatchQueue(request) : { outcome: "refused", message: ORCHESTRATION_OFF };
}

export interface PhoneDispatchHandlers extends Pick<Engine, "changeDispatchQueue"> {
	/** `whyGone` is asked right before the dispatch, and its reason stops it. */
	dispatchIssues(request: DispatchRequest, whyGone: WhyNot): Promise<DispatchAnswer>;
}

export const dispatchHandlers = (shared: Shared, parts: PhoneDispatchParts): PhoneDispatchHandlers => ({
	dispatchIssues: (request, whyGone) => dispatchListed(shared, parts, request, whyGone),
	changeDispatchQueue: request => changeQueue(shared, request),
});
