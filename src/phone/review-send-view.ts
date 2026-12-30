import { REVIEW_PASTE_NOTE, REVIEW_WAITS_WARNING, NEW_REVIEW_AGENT_NOTE, describeNewReviewAgent, noNewReviewChoice, noReviewAgent, reviewAlreadyWaiting, reviewTooLong } from "../mainview/review-format";
import { reviewWaiting, runningAgents } from "../mainview/agent-sessions";
import type { RunStep } from "../mainview/workflow-start-format";
import type { PhoneEngine } from "../shared/phone/methods";
import type { ReviewRequest } from "../shared/review-artifact";
import type { NewAgentOffer, ReviewSendOffer, SendReviewDecisionsRequest, SendReviewDecisionsResult } from "../shared/review-send";
import { PASTE_TEXT_LIMIT, type TerminalSession } from "../shared/terminal";
import type { ActionOutcome } from "./action-plan";
import { NEW_AGENT, type PromptPlaces, agentPlaces } from "./agent-places";
import { heard } from "./dispatch-send";

/**
 * What the phone's Send decisions sheet shows and does (issue 1521), without
 * React: where the review can go, what goes there, and one send of it. The
 * words are the desktop's Send decisions dialog's.
 */

/** Said after a send with no answer: the page sends nothing again by itself. */
export const LOOK_AT_THE_AGENT = "The review may have been sent. Look at the agent before you send it again.";

type Offered = Extract<ReviewSendOffer, { ok: true }>;

export interface ReviewPlaces {
	places: PromptPlaces;
	/** What to say under the choices, as the desktop's dialog does. */
	notes: string[];
}

/** Where the review can go, and where it goes now. An agent that waits on the person is never sent to. */
export function reviewPlaces(offer: Offered, sessions: readonly TerminalSession[], worktree: string, first: string | null, tapped: string | null): ReviewPlaces {
	const { newAgent, message } = offer;
	const running = runningAgents(sessions, worktree);
	const waiting = reviewWaiting(sessions, worktree);
	const already = waiting === null ? null : reviewAlreadyWaiting(waiting.name);
	const chosen = agentPlaces({
		sessions, worktree, first, tapped,
		newAgent: newAgent.name === null ? null : { label: describeNewReviewAgent(newAgent.name), blocked: already },
		alone: newAgent.name === null ? noReviewAgent(newAgent.why) : already,
		unchosen: "Choose where the review goes.",
	});
	const tooLong = message !== null && message.length > PASTE_TEXT_LIMIT ? reviewTooLong(message.length) : null;
	const blocker = chosen.blocker ?? (chosen.waiting === null ? tooLong : REVIEW_WAITS_WARNING);
	return {
		places: { choices: chosen.choices, chosen: chosen.chosen, blocker, warning: null },
		notes: running.length > 0 && newAgent.name === null && typeof newAgent.why === "object" ? [noNewReviewChoice(newAgent.why)] : [],
	};
}

/** What Send does, to show before it does it: the command of a new agent, then the message as it is pasted. */
export function reviewSteps(message: string, newAgent: NewAgentOffer, chosen: string | null): RunStep[] {
	if (chosen !== NEW_AGENT || newAgent.name === null) return [{ note: REVIEW_PASTE_NOTE, command: message }];
	return [{ note: NEW_REVIEW_AGENT_NOTE, command: newAgent.command }, { note: "The review, exactly as it will be pasted:", command: message }];
}

/** The send of what the sheet shows, to the place chosen: names and the message's digest, never its text. */
export function sendRequest(place: ReviewRequest, offer: Offered, chosen: string): SendReviewDecisionsRequest {
	const { digest, newAgent } = offer;
	if (chosen !== NEW_AGENT) return { ...place, session: chosen, digest };
	return { ...place, session: null, digest, ...(newAgent.name === null ? {} : { agent: { name: newAgent.name, command: newAgent.command } }) };
}

export type PhoneReviewSent = SendReviewDecisionsResult | { outcome: "unknown"; message: string };

/** Sends once. With no answer it may have been sent, which is said, and nothing here sends it again. */
export const sendShownDecisions = (engine: Pick<PhoneEngine, "sendReviewDecisions">, request: SendReviewDecisionsRequest): Promise<PhoneReviewSent> =>
	heard(engine.sendReviewDecisions(request), LOOK_AT_THE_AGENT);

/**
 * One send, and how it ended: the session it went to, or what the sheet says.
 * For a message that changed, `changed` reads it again before that is said.
 */
export async function endOfSend(engine: Pick<PhoneEngine, "sendReviewDecisions">, request: SendReviewDecisionsRequest, changed: () => void): Promise<{ session: TerminalSession } | { outcome: ActionOutcome }> {
	const result = await sendShownDecisions(engine, request);
	if (result.outcome === "sent") return { session: result.session };
	if (result.outcome === "changed") changed();
	const unsure = result.outcome === "unknown" ? { unsure: true as const } : {};
	return { outcome: { tone: "failed", title: null, text: result.message, files: [], link: null, shell: false, ...unsure } };
}
