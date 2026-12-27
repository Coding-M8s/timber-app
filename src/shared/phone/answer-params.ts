import { ANSWER_KEYS, type AnswerTerminalRequest } from "../terminal-answer";
import { isRecord, text } from "./changes-params";

/** The question's text, `questionId` in src/shared/agent-question.ts, is far shorter. */
const MAX_TEXT = 200;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

/**
 * Reads the answer a phone sent to an agent's question (issue 1163): one key of `ANSWER_KEYS`, for a session, with the
 * question it was read from, and for a tap that takes several (issue 1209) `step` and `after`. Never any other key.
 * Pure; a bad shape throws an Error, which the bridge answers without calling the handler.
 */
export function readAnswerTerminalParams(params: unknown): AnswerTerminalRequest {
	const keys = ["id", "seq", "question", "key"];
	const also = ["step", "after"];
	if (!isRecord(params) || !keys.every(key => Object.hasOwn(params, key)) || !Object.keys(params).every(key => keys.includes(key) || also.includes(key))) throw new Error("The request to answer needs id, seq, question, key, and may say step and after.");
	const [id, question, key] = [text(params, "id"), text(params, "question"), text(params, "key")];
	if ([id, question].some(value => value === "" || value.length > MAX_TEXT)) throw new Error("The request needs id and question as short text.");
	if (!ANSWER_KEYS.includes(key)) throw new Error("The request needs key as a digit from 1 to 9 or one of a question's keys.");
	const { seq, step, after } = params;
	if (!isCount(seq)) throw new Error("The request needs seq as a part's number.");
	if (step !== undefined && step !== true) throw new Error("The request's step, when given, is true.");
	if (after !== undefined && !isCount(after)) throw new Error("The request's after, when given, is an input's number.");
	return { id, seq, question, key, ...(step === true ? { step } : {}), ...(after === undefined ? {} : { after }) };
}
