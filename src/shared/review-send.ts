/**
 * Sending a review's decided findings to an agent for one who cannot build
 * the message itself (issue 1521): a phone names the review, and this reads
 * it, builds the message with the window's `buildDecisionsMessage`, and
 * pastes it into a running agent or starts the default agent with it. No
 * text to paste is ever taken from a phone: it sends back a digest of what it
 * was shown, and a message that is another now is not sent. The main process
 * and the mock engine both use it, each with its own parts.
 */
import { REVIEW_WAITS_WARNING, noNewReviewAgent, reviewAlreadyWaiting, reviewTooLong } from "../mainview/review-format";
import { actSummary, buildDecisionsMessage, noReviewText, splitDecisions } from "../mainview/review-artifact-format";
import { reviewWaiting, runningAgents, waitsOnPerson } from "../mainview/agent-sessions";
import { type AgentSetting, describeAgentCommand } from "./agent";
import { type AgentLocation, type NoDefaultAgent, type RepositoryPick, defaultAgent, whyNoDefaultAgent } from "./agent-lookup";
import { PHONE_COLS, PHONE_ROWS } from "./phone/action-params";
import { digestOf } from "./phone/dispatch-shown";
import { BEING_REMOVED_ALREADY } from "./removals";
import type { ReviewLookup, ReviewRequest } from "./review-artifact";
import type { StartGate } from "./sleeping-sessions";
import { type OpenTerminalRequest, type OpenTerminalResult, PASTE_TEXT_LIMIT, type PasteResult, type TerminalSession, pasteProblem } from "./terminal";

/** The default agent as it would start now, with the command that starts it, or why there is none. */
export type NewAgentOffer =
	| { name: string; command: string; why: null }
	| { name: null; command: null; why: NoDefaultAgent };

/** What a send of a review's decisions would send now, and which new agent it could start. */
export type ReviewSendOffer =
	/** `message` is null when there is nothing to act on. `digest` names it, to send back. */
	| { ok: true; message: string | null; digest: string; newAgent: NewAgentOffer }
	| { ok: false; message: string };

export interface SendReviewDecisionsRequest extends ReviewRequest {
	/** The running agent to paste into, or null for a new one. */
	session: string | null;
	/** The digest of the message as it was shown. */
	digest: string;
	/** For a new agent, the default agent as it was shown. */
	agent?: { name: string; command: string };
}

export type SendReviewDecisionsResult =
	| { outcome: "sent"; session: TerminalSession }
	/** The message, or the agent that would start, is another than the one shown: nothing was sent. */
	| { outcome: "changed"; message: string }
	| { outcome: "refused"; message: string };

export const DECISIONS_CHANGED = "The review or your decisions changed since this was shown. Read the message again. Nothing was sent.";
export const NEW_AGENT_CHANGED = "Another agent or command would start now than the one shown. Look again. Nothing was sent.";
export const NOT_A_RUNNING_AGENT = "That session is not a running agent of this worktree. Nothing was sent.";

export interface ReviewSendDependencies {
	/** The listed worktree at the request's path, or why there is none. Asked first, so nothing runs for an unlisted one. */
	find(request: ReviewRequest): Promise<{ ok: true } | { ok: false; message: string }>;
	/** The review as it is here, with no network, naming the person's login when it is known. */
	review(request: ReviewRequest): Promise<ReviewLookup>;
	/** The saved agents, which were found, and the repository's pick. */
	agents(repository: string): Promise<{ saved: readonly AgentSetting[]; locations: readonly AgentLocation[] | null; pick: RepositoryPick }>;
	sessions(): readonly TerminalSession[];
	/** `Engine.pasteTerminal`: no Enter, and nothing while the program asks something. */
	paste(id: string, text: string): PasteResult | Promise<PasteResult>;
	/** Start a session. `gate` is asked right before its program starts, and its reason not to is answered as a failure. */
	open(request: OpenTerminalRequest, gate: StartGate): Promise<OpenTerminalResult>;
	/** Whether the worktree waits to be removed or is being removed, whoever asked (src/bun/removals.ts). */
	removing(request: ReviewRequest): boolean;
	/** Sends of one worktree take turns, so two never start two agents. */
	inTurn<Result>(worktree: string, task: () => Promise<Result>): Promise<Result>;
}

export interface ReviewSend {
	read(request: ReviewRequest): Promise<ReviewSendOffer>;
	/** `whyGone` is a phone's, asked after everything is read and right before anything is written. */
	send(request: SendReviewDecisionsRequest, whyGone?: () => string | null): Promise<SendReviewDecisionsResult>;
}

/** The message of the latest round with the person's saved decisions, or why the review cannot be read. */
function messageOfReview(lookup: ReviewLookup): { ok: true; message: string | null } | { ok: false; message: string } {
	if (!lookup.ok) return { ok: false, message: lookup.message };
	const { record } = lookup;
	if (record.review === null) return { ok: false, message: noReviewText({ record, problem: null }).text };
	const split = splitDecisions(record.decisions, record.me?.login ?? null);
	return { ok: true, message: buildDecisionsMessage({ record, review: record.review, ...split, pending: {} }) };
}

function newAgentOffer({ saved, locations, pick }: Awaited<ReturnType<ReviewSendDependencies["agents"]>>): NewAgentOffer {
	const agent = defaultAgent(saved, locations, pick);
	return agent === null
		? { name: null, command: null, why: whyNoDefaultAgent(saved, locations, pick) }
		: { name: agent.name, command: describeAgentCommand(agent) ?? agent.command, why: null };
}

const refused = (message: string): SendReviewDecisionsResult => ({ outcome: "refused", message });
const changed = (message: string): SendReviewDecisionsResult => ({ outcome: "changed", message });

/** Why this message cannot be pasted at all, or null. */
function unpastable(message: string): string | null {
	if (message.length > PASTE_TEXT_LIMIT) return reviewTooLong(message.length);
	const problem = pasteProblem(message);
	return problem === null ? null : `The review cannot be pasted: ${problem} Nothing was sent.`;
}

export function createReviewSend(deps: ReviewSendDependencies): ReviewSend {
	async function read(request: ReviewRequest): Promise<ReviewSendOffer> {
		const listed = await deps.find(request);
		if (!listed.ok) return listed;
		const [lookup, agents] = await Promise.all([deps.review(request), deps.agents(request.repository)]);
		const built = messageOfReview(lookup);
		return built.ok ? { ok: true, message: built.message, digest: digestOf(built.message), newAgent: newAgentOffer(agents) } : built;
	}

	const here = (request: ReviewRequest) => deps.sessions().filter(session => session.repository === request.repository && session.path === request.worktree);

	async function pasteInto(request: SendReviewDecisionsRequest, id: string, message: string): Promise<SendReviewDecisionsResult> {
		const session = here(request).find(candidate => candidate.id === id);
		if (!session || session.endedAgent !== undefined || runningAgents([session], session.worktree).length === 0) return refused(NOT_A_RUNNING_AGENT);
		if (waitsOnPerson(session)) return refused(REVIEW_WAITS_WARNING);
		const result = await deps.paste(id, message);
		return result.outcome === "pasted" ? { outcome: "sent", session } : refused(result.message);
	}

	async function startWith(request: SendReviewDecisionsRequest, newAgent: NewAgentOffer, message: string, whyNot: () => string | null): Promise<SendReviewDecisionsResult> {
		if (newAgent.name === null) return refused(noNewReviewAgent(newAgent.why));
		if (request.agent?.name !== newAgent.name || request.agent.command !== newAgent.command) return changed(NEW_AGENT_CHANGED);
		const sessions = here(request);
		const waiting = sessions[0] === undefined ? null : reviewWaiting(sessions, sessions[0].worktree);
		if (waiting !== null) return refused(reviewAlreadyWaiting(waiting.name));
		const { repository, worktree } = request;
		const result = await deps.open({ repository, worktree, cols: PHONE_COLS, rows: PHONE_ROWS, agent: newAgent.name, review: message }, whyNot);
		return result.outcome === "opened" ? { outcome: "sent", session: result.session } : refused(result.message);
	}

	return {
		read,
		send: (request, whyGone = () => null) => deps.inTurn(request.worktree, async () => {
			const whyNot = () => {
				const reason = whyGone() ?? (deps.removing(request) ? BEING_REMOVED_ALREADY : null);
				return reason === null ? null : `${reason} Nothing was sent.`;
			};
			// Asked before anything is read too, so a removal that ends while the review is read cannot slip through.
			const before = whyNot();
			if (before !== null) return refused(before);
			const offer = await read(request);
			// Nothing is awaited between here and a paste. A new agent's start waits, so it asks once more right before its program starts.
			const after = whyNot();
			if (after !== null) return refused(after);
			if (!offer.ok) return refused(offer.message);
			if (offer.digest !== request.digest) return changed(DECISIONS_CHANGED);
			if (offer.message === null) return refused(actSummary(0, true));
			const problem = unpastable(offer.message);
			if (problem !== null) return refused(problem);
			return request.session === null ? startWith(request, offer.newAgent, offer.message, whyNot) : pasteInto(request, request.session, offer.message);
		}),
	};
}
