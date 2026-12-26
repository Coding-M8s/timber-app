import { type CrewAnswerRequest, whyNotAnswer } from "../crew";
import { type CrewAskDecision, type CrewPauseRequest, type CrewPlanDecision, readPlanDecision, readRows } from "../crew-plan";
import { type PlanSessionRequest, readPlan } from "../orchestrator";
import { MAX_NAME_LENGTH, asRecord, limited, only, path } from "./action-params";
import type { PhonePermission } from "./settings";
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

/**
 * Reads a decision of the plan a phone sent (issue 1243): approve, with whole
 * rows, or send back, with a comment. Whole rows, so what the approval does,
 * such as creating issues, can be read from the request alone. A phone does
 * not clear an approved plan. Pure; a bad shape throws.
 */
export function readCrewPlanDecisionParams(params: unknown): CrewPlanDecision {
	const record = asRecord(params, "a decision on the plan");
	const approving = record.decision === "approve";
	only(record, ["repository", "planId", "decision", "revision", approving ? "rows" : "comment"], "a decision on the plan");
	const decision = readPlanDecision(record);
	if (decision === null || decision.decision === "clear") throw new Error("The request needs a decision of approve or send-back, on the plan and revision the phone showed.");
	if (decision.decision === "send-back") return decision;
	const rows = readRows(decision.rows);
	if (!rows.ok) throw new Error(rows.reason);
	return { ...decision, rows: rows.value };
}

/** The permission a decision needs: an approval that creates an issue needs what creating one from the phone does. */
export const crewPlanPermission = (params: unknown): PhonePermission | null => {
	const decision = params as CrewPlanDecision;
	return decision.decision === "approve" && decision.rows.some(row => row.issue.kind === "new") ? "issues" : null;
};

/** Start or refuse a task outside the plan. */
export function readCrewTaskParams(params: unknown): CrewAskDecision {
	const record = asRecord(params, "a task outside the plan");
	only(record, ["repository", "id", "approve"], "a task outside the plan");
	const { approve } = record;
	if (typeof approve !== "boolean") throw new Error("The request needs approve as true or false.");
	return { repository: path(record, "repository"), id: limited(record, "id", MAX_NAME_LENGTH), approve };
}

export function readCrewPauseParams(params: unknown): CrewPauseRequest {
	const record = asRecord(params, "a pause");
	only(record, ["repository", "paused"], "a pause");
	const { paused } = record;
	if (typeof paused !== "boolean") throw new Error("The request needs paused as true or false.");
	return { repository: path(record, "repository"), paused };
}

/** A plan sent from the phone to the running orchestrator: the session it showed, the ticked issues, and the goal. */
export function readPlanSessionParams(params: unknown): PlanSessionRequest {
	const record = asRecord(params, "a plan");
	only(record, ["repository", "session", "issues", "goal"], "a plan");
	const read = readPlan(record);
	if (!read.ok) throw new Error(read.message);
	return { repository: path(record, "repository"), session: limited(record, "session", MAX_SESSION), ...read.plan };
}
