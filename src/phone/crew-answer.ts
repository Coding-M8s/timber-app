import type { CrewAnswerRequest } from "../shared/crew";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import { NOT_CONNECTED, isWriteUnknown } from "./socket-engine";

/** Said when no word came back after an answer: it may have arrived. The first answer wins, so sending again is safe. */
export const CREW_LOST = "The phone did not hear whether the answer arrived. If the question is still there, send it again.";

/** What an error of the send says on a card. */
function problemOf(error: unknown): string {
	const message = messageOf(error);
	if (message === NOT_CONNECTED) return `${NOT_CONNECTED} Nothing was sent.`;
	return isWriteUnknown(message) ? CREW_LOST : message;
}

/** Sends the person's answer to a `timber crew ask` question, once. Answers null when it arrived, or why not. */
export const sendCrewAnswer = (engine: Pick<PhoneEngine, "answerCrewQuestion">, request: CrewAnswerRequest): Promise<string | null> =>
	engine.answerCrewQuestion(request).then(result => result.outcome === "sent" ? null : result.message, problemOf);
