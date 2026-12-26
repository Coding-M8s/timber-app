import { type CrewAnswerRequest, whyNotAnswer } from "../crew";
import { isRecord, text } from "./changes-params";

/** A session's id is far shorter. */
const MAX_SESSION = 200;
const REQUEST_ID = /^[0-9a-f]{32}$/;

/**
 * Reads the answer a phone sent to a `timber crew ask` question (issue 1236): the session that asked, the question's
 * id, and the words. Never who answers: a phone's answer is the person's. Pure; a bad shape throws an Error, which the
 * bridge answers without calling the handler.
 */
export function readCrewAnswerParams(params: unknown): CrewAnswerRequest {
	const keys = ["session", "id", "text"];
	if (!isRecord(params) || Object.keys(params).length !== keys.length || !keys.every(key => Object.hasOwn(params, key))) throw new Error("The answer needs session, id, text, and nothing else.");
	const [session, id, words] = [text(params, "session"), text(params, "id"), text(params, "text")];
	if (session === "" || session.length > MAX_SESSION) throw new Error("The answer needs session as short text.");
	if (!REQUEST_ID.test(id)) throw new Error("The answer needs the question's id.");
	const why = whyNotAnswer(words);
	if (why !== null) throw new Error(why);
	return { session, id, text: words };
}
