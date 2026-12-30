import { type CrewMergeRequest, readCrewMergeRequest } from "../crew-merge";
import { type CrewAnswerRequest, whyNotAnswer } from "../crew";
import { type CrewAskDecision, type CrewPauseRequest, type CrewPlanDecision, readPlanDecision, readRows } from "../crew-plan";
import { type FollowUpChange, readFollowUpRequest } from "../follow-up";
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
 * rows, send back, with a comment, or clear the approved plan (issue 1560),
 * which names that plan alone. Whole rows, so what the approval does, such as
 * creating issues, can be read from the request alone. Pure; a bad shape
 * throws.
 */
export function readCrewPlanDecisionParams(params: unknown): CrewPlanDecision {
	const record = asRecord(params, "a decision on the plan");
	const approving = record.decision === "approve";
	const own = record.decision === "clear" ? [] : ["revision", approving ? "rows" : "comment"];
	only(record, ["repository", "planId", "decision", ...own], "a decision on the plan");
	const decision = readPlanDecision(record);
	if (decision === null) throw new Error("The request needs a decision of approve, send-back, or clear, on the plan the phone showed.");
	if (decision.decision !== "approve") return decision;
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

/** The tick "Merge when ready" and "Do not merge this one" (issue 1554), as the window asks for them. */
export function readCrewMergeParams(params: unknown): CrewMergeRequest {
	const record = asRecord(params, "a change to merging");
	only(record, ["repository", "planId", "change"], "a change to merging");
	const request = readCrewMergeRequest(record);
	if (request === null) throw new Error("The request needs a change to merging, on the plan the phone showed.");
	return { ...request, repository: path(record, "repository") };
}

/** What a phone may ask of a waiting message (issue 1529): Send and Remove. Writing, editing, and holding stay on the desktop. */
export interface PhoneFollowUpRequest {
	repository: string;
	change: Extract<FollowUpChange, { kind: "send" | "remove" }>;
}

/** The fields each of the two changes has. */
const FOLLOW_UP_FIELDS = { send: ["kind", "id", "paste", "again"], remove: ["kind", "id"] };

export function readFollowUpParams(params: unknown): PhoneFollowUpRequest {
	const record = asRecord(params, "a change to a message");
	only(record, ["repository", "change"], "a change to a message");
	const change = asRecord(record.change, "a change to a message");
	if (change.kind !== "send" && change.kind !== "remove") throw new Error("A phone can only send or remove a waiting message.");
	only(change, FOLLOW_UP_FIELDS[change.kind], "a change to a message");
	const read = readFollowUpRequest(record);
	if (read === null) throw new Error("The request names no message, or no way to send it.");
	return { repository: path(record, "repository"), change: read.change as PhoneFollowUpRequest["change"] };
}

/** A plan sent from the phone to the running orchestrator: the session it showed, the ticked issues, and the goal. */
export function readPlanSessionParams(params: unknown): PlanSessionRequest {
	const record = asRecord(params, "a plan");
	only(record, ["repository", "session", "issues", "goal"], "a plan");
	const read = readPlan(record);
	if (!read.ok) throw new Error(read.message);
	return { repository: path(record, "repository"), session: limited(record, "session", MAX_SESSION), ...read.plan };
}
