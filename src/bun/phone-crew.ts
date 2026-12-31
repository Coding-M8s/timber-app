import { choiceOf } from "../shared/agent-model";
import type { Engine } from "../shared/engine";
import type { CrewPlanRunner } from "../shared/crew-plan-runner";
import type { CrewDecisionAnswer } from "../shared/crew-plan";
import type { PlanResult } from "../shared/orchestrator";
import type { OrchestratorOffer } from "../shared/orchestrator-start";
import { removalRefusal } from "../shared/removals";
import type { SessionWakes } from "../shared/session-wakes";
import type { OpenTerminalRequest, OpenTerminalResult } from "../shared/terminal";
import { ORCHESTRATION_OFF } from "./phone-dispatch";
import type { ListedIssues } from "./phone-issues";
import type { Removals } from "./removals";
import type { WhyNot } from "./repository-list";

/**
 * The orchestrator and its plan as a phone may use them (issue 1243). The work
 * is the window's own; what is here narrows it: nothing while Orchestration is
 * off, only ticked issues that a list answered to a phone holds, and a start
 * only of the agent and command the phone showed. Every start of a session a
 * phone asks for comes through here, so none starts in a worktree that is being
 * removed (issue 1623).
 */

/** Why a phone starts nothing in this worktree now: it waits to be removed or is being removed (issue 1623). Or null. */
export const whyNotWhileRemoved = (removals: Pick<Removals, "holds">, { repository, worktree }: { repository: string; worktree: string }): string | null =>
	removals.holds(repository, worktree) ? removalRefusal("started") : null;

type Shared = Pick<Engine, "readShowOrchestration" | "readOrchestrator" | "planWithOrchestrator" | "readCrewPlan" | "pauseCrew">;

export interface PhoneCrewParts {
	repositories: { includes(path: string): Promise<boolean> };
	listed: Pick<ListedIssues, "allowsAll">;
	/** The one start of a session, the window's and a phone's, with the gate that stops it. */
	wakes: Pick<SessionWakes, "open">;
	removals: Pick<Removals, "holds">;
	crewPlans: Pick<CrewPlanRunner, "decide" | "decideAsk" | "changeMerge">;
}

/** Why a phone's plan was refused: no list answered to a phone holds every one of its issues. */
export const NOT_LISTED_TO_PLAN = "One of these issues is not in a list read on this device, or is of another repository. Open Plan again to read the issues. Nothing was sent.";
/** Why a phone's start was refused: the desktop would now start something else. */
export const ORCHESTRATOR_CHANGED = "What the orchestrator starts changed at the desktop. Read the command again. Nothing was started.";
export const ORCHESTRATOR_SLEEPS = "The orchestrator is asleep. Wake it first. Nothing was started.";

/** Why a plan's ticked issues are not taken, or null. */
async function whyNotIssues(parts: PhoneCrewParts, repository: string, issues: readonly { tracker: string; key: string }[]): Promise<string | null> {
	if (!await parts.repositories.includes(repository)) return `${repository} is not a repository in this app's list. Nothing was sent.`;
	return issues.length === 0 || await parts.listed.allowsAll(repository, issues as Parameters<ListedIssues["allowsAll"]>[1]) ? null : NOT_LISTED_TO_PLAN;
}

async function planFromPhone(shared: Shared, parts: PhoneCrewParts, request: Parameters<Engine["planWithOrchestrator"]>[0], whyGone: WhyNot): Promise<PlanResult> {
	const refused = (message: string): PlanResult => ({ outcome: "refused", message });
	if (!await shared.readShowOrchestration()) return refused(ORCHESTRATION_OFF);
	const why = await whyNotIssues(parts, request.repository, request.issues);
	if (why !== null) return refused(why);
	const gone = whyGone();
	return gone === null ? shared.planWithOrchestrator(request) : refused(gone);
}

type Orchestrated = NonNullable<OpenTerminalRequest["orchestrator"]>;
/** The request the desktop starts, or why it starts none. */
type Start = { request: OpenTerminalRequest } | { why: string };

/** The start with the desktop's own agent and model, when that is what the phone showed. */
function startShown(start: OpenTerminalRequest, plan: Orchestrated["plan"], shown: Orchestrated["shown"], offer: OrchestratorOffer | null): Start {
	if (offer?.asleep === true) return { why: ORCHESTRATOR_SLEEPS };
	if (offer?.start === null) return { why: `${offer.why} Nothing was started.` };
	if (offer === null || offer.start.agent !== shown?.agent || offer.start.command !== shown.command) return { why: ORCHESTRATOR_CHANGED };
	return { request: { ...start, agent: offer.start.agent, ...choiceOf(offer.start), orchestrator: { plan: plan! } } };
}

async function orchestratorFromPhone(shared: Shared, parts: PhoneCrewParts, start: OpenTerminalRequest, { plan, shown }: Orchestrated): Promise<Start> {
	if (!await shared.readShowOrchestration()) return { why: ORCHESTRATION_OFF };
	if (plan === undefined || shown === undefined || start.worktree !== start.repository) return { why: "A paired device starts the orchestrator in the main checkout, with a plan. Nothing was started." };
	const why = await whyNotIssues(parts, start.repository, plan.issues);
	return why === null ? startShown(start, plan, shown, await shared.readOrchestrator(start.repository)) : { why };
}

/**
 * A phone's start of a session. The orchestrator's gets the desktop's agent filled in; any other is the window's own,
 * but that right before its program starts the phone and the worktree are asked about again.
 */
async function openFromPhone(shared: Shared, parts: PhoneCrewParts, request: OpenTerminalRequest, whyGone: WhyNot): Promise<OpenTerminalResult> {
	const { orchestrator, ...start } = request;
	const made: Start = orchestrator === undefined ? { request } : await orchestratorFromPhone(shared, parts, start, orchestrator);
	if ("why" in made) return { outcome: "failed", message: made.why };
	const whyNot = () => whyGone() ?? whyNotWhileRemoved(parts.removals, request);
	const refusal = whyNot();
	return refusal === null ? parts.wakes.open(made.request, whyNot) : { outcome: "failed", message: refusal };
}

export interface PhoneCrewHandlers extends Pick<Engine, "readOrchestrator" | "readCrewPlan" | "pauseCrew"> {
	planWithOrchestrator(request: Parameters<Engine["planWithOrchestrator"]>[0], whyGone: WhyNot): Promise<PlanResult>;
	openTerminal(request: OpenTerminalRequest, whyGone: WhyNot): Promise<OpenTerminalResult>;
	decideCrewPlan(decision: Parameters<Engine["decideCrewPlan"]>[0], whyGone: WhyNot): Promise<CrewDecisionAnswer>;
	decideCrewTask(decision: Parameters<Engine["decideCrewTask"]>[0], whyGone: WhyNot): Promise<CrewDecisionAnswer>;
	changeCrewMerge(request: Parameters<Engine["changeCrewMerge"]>[0], whyGone: WhyNot): Promise<CrewDecisionAnswer>;
}

export function crewHandlers(shared: Shared, parts: PhoneCrewParts): PhoneCrewHandlers {
	const off: CrewDecisionAnswer = { outcome: "refused", message: ORCHESTRATION_OFF };
	// The runner asks `whyGone` in the decision's own turn, which can be long after it was asked for.
	return {
		readOrchestrator: async repository => await shared.readShowOrchestration() ? shared.readOrchestrator(repository) : null,
		readCrewPlan: async repository => await shared.readShowOrchestration() ? shared.readCrewPlan(repository) : null,
		pauseCrew: async request => await shared.readShowOrchestration() ? shared.pauseCrew(request) : off,
		changeCrewMerge: async (request, whyGone) => await shared.readShowOrchestration() ? parts.crewPlans.changeMerge(request, whyGone) : off,
		planWithOrchestrator: (request, whyGone) => planFromPhone(shared, parts, request, whyGone),
		openTerminal: (request, whyGone) => openFromPhone(shared, parts, request, whyGone),
		decideCrewPlan: async (decision, whyGone) => await shared.readShowOrchestration() ? parts.crewPlans.decide(decision, whyGone) : off,
		decideCrewTask: async (decision, whyGone) => await shared.readShowOrchestration() ? parts.crewPlans.decideAsk(decision, whyGone) : off,
	};
}
