import { NOTE_LIMIT, type ReportDecision, type ReviewDecideRequest, type ReviewRoundRequest, type ReviewShotRequest, SHOT_NAME } from "../review-artifact";
import type { ReviewSeen } from "../review-rounds";
import type { SendReviewDecisionsRequest } from "../review-send";
import { MAX_NAME_LENGTH, limited } from "./action-params";
import { SHOWN_LENGTH } from "./dispatch-shown";
import { isRecord, readWorktreeRequestParams, text } from "./changes-params";

/**
 * Reads what a phone sent for the Review tab (issue 1520). The read and the
 * sync take a worktree as `readWorktreeRequestParams` does. Nothing is ever
 * cut to fit: a text over Timber's limit is refused with the reason. Pure; a
 * bad shape throws an Error, which the bridge answers as an error.
 */

const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** A note or an answer: text within Timber's limit. */
function written(record: Record<string, unknown>, key: string): string {
	const value = text(record, key);
	if (value.length > NOTE_LIMIT) throw new Error("The text is longer than 20,000 characters. Nothing was saved.");
	return value;
}

function readDecision(value: unknown): ReportDecision {
	if (!isRecord(value)) throw new Error("The request needs a decision.");
	const slug = text(value, "slug");
	if (value.kind === "question") return { kind: "question", slug, answer: written(value, "answer") };
	if (value.kind !== "finding") throw new Error("A decision is on a finding or a question.");
	return { kind: "finding", slug, pick: text(value, "pick"), note: value.note === null ? null : written(value, "note") };
}

export function readDecideReviewParams(params: unknown): ReviewDecideRequest {
	const request = readWorktreeRequestParams(params);
	return { ...request, decision: readDecision((params as Record<string, unknown>).decision) };
}

export function readReviewRoundParams(params: unknown): ReviewRoundRequest {
	const request = readWorktreeRequestParams(params);
	const { commit, round } = params as Record<string, unknown>;
	if (typeof commit !== "string" || !COMMIT.test(commit)) throw new Error("The request needs commit as a full commit hash.");
	if (typeof round !== "number" || !Number.isSafeInteger(round) || round < 1) throw new Error("The request needs round as a number from 1.");
	return { ...request, commit, round };
}

export function readReviewShotParams(params: unknown): ReviewShotRequest {
	const request = readReviewRoundParams(params);
	const { name } = params as Record<string, unknown>;
	if (typeof name !== "string" || !SHOT_NAME.test(name)) throw new Error("The request needs name as a shot's name.");
	return { ...request, name };
}

/** A send of a review's decisions (issue 1521): names and digests only, never the text to paste. */
export function readSendDecisionsParams(params: unknown): SendReviewDecisionsRequest {
	const request = readWorktreeRequestParams(params);
	const { session, agent } = params as Record<string, unknown>;
	const record = params as Record<string, unknown>;
	const digest = limited(record, "digest", SHOWN_LENGTH);
	if (session !== null && typeof session !== "string") throw new Error("The request needs session as a session's id, or null.");
	const named = { ...request, digest, session: session === null ? null : limited(record, "session", MAX_NAME_LENGTH) };
	if (agent === undefined) return named;
	if (!isRecord(agent)) throw new Error("The request needs agent as the new agent that was shown.");
	return { ...named, agent: { name: limited(agent, "name", MAX_NAME_LENGTH), command: text(agent, "command") } };
}

/** The round a phone's Review tab showed. */
export function readReviewSeenParams(params: unknown): ReviewSeen {
	if (!isRecord(params)) throw new Error("The request needs repository, branch, and round.");
	const repository = text(params, "repository");
	const branch = text(params, "branch");
	const { round } = params;
	if (repository === "" || branch === "" || typeof round !== "number" || !Number.isSafeInteger(round) || round < 1) throw new Error("The request needs a repository, a branch, and a round from 1.");
	return { repository, branch, round };
}
