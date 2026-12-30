import type { DispatchRequest } from "../shared/dispatch";
import type { DispatchQueueRequest } from "../shared/dispatch-queue";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import { isWriteUnknown } from "./socket-engine";

/**
 * Sends a dispatch, or a change to the queue, once (issue 1094). An answer
 * that never came leaves open whether it ran on the desktop, and nothing here
 * sends it again: the board, read again, shows what started.
 */
export type Sent =
	| { outcome: "done" }
	/** Nothing ran, and `message` says why. */
	| { outcome: "refused"; message: string }
	/** It may have run. */
	| { outcome: "unknown"; message: string };

/** Said after a write with no answer: the page sends nothing again by itself, and neither should the person before they look. */
export const LOOK_BEFORE_AGAIN = "The board shows what started. Look at it before you try again.";

/** The answer of a write asked once, or why there is none. `after` is what is said after a write with no answer. */
export async function heard<Result>(answer: Promise<Result>, after: string): Promise<Result | Exclude<Sent, { outcome: "done" }>> {
	try {
		return await answer;
	} catch (error) {
		const message = messageOf(error);
		return isWriteUnknown(message) ? { outcome: "unknown", message: `${message} ${after}` } : { outcome: "refused", message };
	}
}

/** As `heard`, for a write whose answer says no more than done or why not. */
export async function sent(answer: Promise<{ outcome: string } | { outcome: "refused"; message: string }>, after = LOOK_BEFORE_AGAIN): Promise<Sent> {
	const result = await heard(answer, after);
	if (result.outcome === "unknown" && "message" in result) return { outcome: "unknown", message: result.message };
	return "message" in result ? { outcome: "refused", message: result.message } : { outcome: "done" };
}

export const sendDispatch = (engine: Pick<PhoneEngine, "dispatchIssues">, request: DispatchRequest): Promise<Sent> => sent(engine.dispatchIssues(request));
export const sendQueueChange = (engine: Pick<PhoneEngine, "changeDispatchQueue">, request: DispatchQueueRequest): Promise<Sent> => sent(engine.changeDispatchQueue(request));
