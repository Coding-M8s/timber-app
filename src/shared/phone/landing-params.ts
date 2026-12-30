import type { LandingApproveRequest, LandingChangeRequest, LandingMergeRequest, LandingPlanRequest, LandingStartRequest } from "../landing";
import { MAX_COMMAND_LENGTH, MAX_NAME_LENGTH, asRecord, limited, only, path } from "./action-params";
import { text } from "./changes-params";
import { fitsOneMessage } from "./protocol";

/**
 * Reads what a phone sent for the calls of issue 1549: planning, starting,
 * changing, and approving a landing, and reading one of its merged files. Each
 * must be exactly the request the window sends: a key that is not named here
 * is refused. The runner (src/bun/landing.ts) then checks them again, as it
 * does the window's. Pure; a bad shape throws an Error, which the bridge
 * answers as an error without calling the handler.
 */

/** What a phone is told while Landing is off at the desktop. */
export const LANDING_OFF = "Mass-merge is off in Settings, Mass-merge on the desktop. Nothing was done.";

/** The most branches one plan or start from a phone may name, so the message stays inside what the bridge takes. */
export const MAX_PHONE_LANDING_BRANCHES = 200;

/**
 * The most bytes a pull request's title and description may take together when a phone approves. An approval carries
 * them twice, in `body` and quoted inside `command`, and a message is at most `MAX_MESSAGE_BYTES` (64 KiB), of which
 * a request's JSON may be three quarters. Twice 20,000 bytes leaves room for the quoting, the line breaks JSON writes
 * as two bytes, and the rest of the request.
 */
export const MAX_PHONE_APPROVE_TEXT_BYTES = 20_000;

/** What a phone is told of a description too long to send. The page shows it before it sends. */
export const APPROVE_TOO_LONG = "This title and description are too long to send from a phone. Shorten them, or approve at the desktop.";

/** Why a phone cannot send this approval, or null. Quoting can make a command far longer than its text, so the whole message is measured too. */
export function whyTooLongToApprove(request: LandingApproveRequest): string | null {
	const bytes = new TextEncoder().encode(request.title + request.body).length;
	return bytes <= MAX_PHONE_APPROVE_TEXT_BYTES && fitsOneMessage(request) ? null : APPROVE_TOO_LONG;
}

/** A list of at most `MAX_PHONE_LANDING_BRANCHES`, which is not empty. */
function branchList(record: Record<string, unknown>): unknown[] {
	const { branches } = record;
	if (!Array.isArray(branches) || branches.length === 0 || branches.length > MAX_PHONE_LANDING_BRANCHES) throw new Error(`A mass-merge takes 1 to ${MAX_PHONE_LANDING_BRANCHES} branches.`);
	return branches;
}

export function readLandingPlanParams(params: unknown): LandingPlanRequest {
	const record = asRecord(params, "a landing's plan");
	only(record, ["repository", "branches"], "a landing's plan");
	const branches = branchList(record).map(branch => {
		if (typeof branch !== "string" || branch === "" || branch.length > MAX_NAME_LENGTH) throw new Error("A landing's plan needs each branch as its name.");
		return branch;
	});
	return { repository: path(record, "repository"), branches };
}

/** A start: what the plan showed, and the check, which is empty for none. */
export function readLandingStartParams(params: unknown): LandingStartRequest {
	const record = asRecord(params, "a landing");
	only(record, ["repository", "branches", "main", "branch", "check", "command"], "a landing");
	const branches = branchList(record).map(each => {
		const branch = asRecord(each, "a branch to land");
		only(branch, ["name", "head"], "a branch to land");
		return { name: limited(branch, "name", MAX_NAME_LENGTH), head: limited(branch, "head", MAX_NAME_LENGTH) };
	});
	const main = asRecord(record.main, "main");
	only(main, ["ref", "commit"], "main");
	const check = text(record, "check");
	if (check.length > MAX_COMMAND_LENGTH) throw new Error(`The request needs check of at most ${MAX_COMMAND_LENGTH} characters.`);
	return {
		repository: path(record, "repository"),
		branches,
		main: { ref: limited(main, "ref", MAX_NAME_LENGTH), commit: limited(main, "commit", MAX_NAME_LENGTH) },
		branch: limited(record, "branch", MAX_NAME_LENGTH),
		check,
		command: limited(record, "command", MAX_COMMAND_LENGTH),
	};
}

const ACTIONS: readonly LandingChangeRequest["action"][] = ["stop", "continue", "again", "forget"];

export function readLandingChangeParams(params: unknown): LandingChangeRequest {
	const record = asRecord(params, "a change of a landing");
	only(record, ["repository", "id", "action"], "a change of a landing");
	const action = ACTIONS.find(each => each === record.action);
	if (action === undefined) throw new Error(`The request needs an action of ${ACTIONS.join(", ")}.`);
	return { repository: path(record, "repository"), id: limited(record, "id", MAX_NAME_LENGTH), action };
}

export function readLandingApproveParams(params: unknown): LandingApproveRequest {
	const record = asRecord(params, "an approval");
	only(record, ["repository", "id", "commit", "title", "body", "command"], "an approval");
	const request = {
		repository: path(record, "repository"),
		id: limited(record, "id", MAX_NAME_LENGTH),
		commit: limited(record, "commit", MAX_NAME_LENGTH),
		title: text(record, "title"),
		body: text(record, "body"),
		command: text(record, "command"),
	};
	const why = whyTooLongToApprove(request);
	if (why !== null) throw new Error(why);
	return request;
}

export function readLandingMergeParams(params: unknown): LandingMergeRequest {
	const record = asRecord(params, "a merged file");
	only(record, ["repository", "id", "branch", "path"], "a merged file");
	return { repository: path(record, "repository"), id: limited(record, "id", MAX_NAME_LENGTH), branch: limited(record, "branch", MAX_NAME_LENGTH), path: path(record, "path") };
}
