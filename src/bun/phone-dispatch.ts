import { type DispatchAnswer, type DispatchRequest, judgedAgents } from "../shared/dispatch";
import type { DispatchQueueAnswer, DispatchQueueRequest } from "../shared/dispatch-queue";
import { dispatchedName } from "../shared/dispatch-offer";
import type { Engine } from "../shared/engine";
import { shownStart } from "../shared/phone/dispatch-shown";
import type { ListedIssues } from "./phone-issues";
import type { WhyNot } from "./repository-list";

/**
 * Dispatch and its queue as a phone may use them (issue 1094). The work is
 * the window's own, on the one queue the main process keeps; what is here
 * narrows it: nothing while Orchestration is off, only issues that a list
 * answered to a phone holds, only agents the desktop offers, and only what
 * starts as the phone showed it. That the workflow is one Timber lists is the runner's own check, for the window too.
 */

type Shared = Pick<Engine, "readShowOrchestration" | "readDispatchAgents" | "listWorkflows" | "dispatchIssues" | "changeDispatchQueue">;

type PhoneIssues = DispatchRequest["issues"];

export interface PhoneDispatchParts {
	repositories: { includes(path: string): Promise<boolean> };
	listed: Pick<ListedIssues, "allowsAll">;
}

/** What a phone is told while Orchestration is off at the desktop. */
export const ORCHESTRATION_OFF = "Orchestration is off at the desktop. Nothing was changed.";

/** Why a phone's dispatch was refused: no list answered to a phone holds every one of its issues. */
export const NOT_LISTED_TO_DISPATCH = "One of these issues is not in a list read on this device, or is of another repository. Open Dispatch again to read the issues. Nothing was started.";

/**
 * Why a phone's dispatch does not start as the phone showed it, or null: an
 * agent it names that is not there to start, workflows that cannot be read to
 * compare, or a command or prompt that changed at the desktop since (issue
 * 1237).
 */
async function whyNotAsShown(shared: Shared, repository: string, issues: PhoneIssues): Promise<string | null> {
	const agents = await shared.readDispatchAgents();
	const named = issues.flatMap(({ agent, racers }) => racers?.map(racer => racer.agent) ?? agent ?? []);
	const missing = named.find(name => !agents.some(one => one.name === name && one.lookup.state === "found"));
	if (missing !== undefined) return `${missing} is not an agent the desktop can start. Nothing was started.`;
	const list = issues.some(({ workflow }) => workflow !== null) ? await shared.listWorkflows(repository) : null;
	if (list !== null && !list.ok) return `${list.message} Nothing was started.`;
	const changed = issues.find(issue => {
		const now = shownStart(issue, judgedAgents(agents), list?.workflows.find(({ name }) => name === issue.workflow) ?? null);
		return now !== null && now !== issue.shown;
	});
	if (changed === undefined) return null;
	const what = changed.racers === undefined ? dispatchedName(changed) : `the race for ${changed.key}`;
	return `What ${what} starts changed at the desktop. Read the commands again. Nothing was started.`;
}

async function dispatchListed(shared: Shared, parts: PhoneDispatchParts, request: DispatchRequest, whyGone: WhyNot): Promise<DispatchAnswer> {
	const { repository, issues } = request;
	const refused = (message: string): DispatchAnswer => ({ outcome: "refused", message });
	if (!await shared.readShowOrchestration()) return refused(ORCHESTRATION_OFF);
	if (!await parts.repositories.includes(repository) || !await parts.listed.allowsAll(repository, issues)) return refused(NOT_LISTED_TO_DISPATCH);
	const why = await whyNotAsShown(shared, repository, issues);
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
