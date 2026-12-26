import type { AnswerTerminalRequest } from "../terminal-answer";
import { isRecord, text } from "./changes-params";

/** The question's text, `questionId` in src/shared/agent-question.ts, is far shorter. */
const MAX_TEXT = 200;

/**
 * Reads the answer a phone sent to an agent's question (issue 1163): one digit, for a session, with the question it
 * was read from. Never any other key. Pure; a bad shape throws an Error, which the bridge answers without calling the handler.
 */
export function readAnswerTerminalParams(params: unknown): AnswerTerminalRequest {
	const keys = ["id", "seq", "question", "key"];
	if (!isRecord(params) || Object.keys(params).length !== keys.length || !keys.every(key => Object.hasOwn(params, key))) throw new Error("The request to answer needs id, seq, question, key, and nothing else.");
	const [id, question, key] = [text(params, "id"), text(params, "question"), text(params, "key")];
	if ([id, question].some(value => value === "" || value.length > MAX_TEXT)) throw new Error("The request needs id and question as short text.");
	if (!/^[1-9]$/.test(key)) throw new Error("The request needs key as one digit from 1 to 9.");
	const { seq } = params;
	if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) throw new Error("The request needs seq as a part's number.");
	return { id, seq, question, key };
}
