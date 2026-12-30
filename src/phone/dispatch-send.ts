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

/** `after` is what is said after a write with no answer. */
export async function sent(answer: Promise<{ outcome: string } | { outcome: "refused"; message: string }>, after = LOOK_BEFORE_AGAIN): Promise<Sent> {
	try {
		const result = await answer;
		return "message" in result ? { outcome: "refused", message: result.message } : { outcome: "done" };
	} catch (error) {
		const message = messageOf(error);
		return isWriteUnknown(message) ? { outcome: "unknown", message: `${message} ${after}` } : { outcome: "refused", message };
	}
}

export const sendDispatch = (engine: Pick<PhoneEngine, "dispatchIssues">, request: DispatchRequest): Promise<Sent> => sent(engine.dispatchIssues(request));
export const sendQueueChange = (engine: Pick<PhoneEngine, "changeDispatchQueue">, request: DispatchQueueRequest): Promise<Sent> => sent(engine.changeDispatchQueue(request));
