import { readPlan } from "../orchestrator";
import { isRecord, text } from "./changes-params";
import type { CreatePullRequestRequest, HeadSubjectRequest } from "../timber-pr";
import type { IssueUpdate } from "../bots";
import { ISSUE_LISTS, type IssueListRequest, canAskForLabel, isLabelName } from "../issue-lists";
import { isIssueKeyOf } from "../issue-statuses";
import { type IssueSearchRequest, SEARCH_TEXT_LIMIT } from "../issue-search";
import { ISSUE_TRACKERS, isIssueLinkSelector } from "../issue-trackers";
import type { IssueTracker, NewWorktreeRequest, OpenWorktreeRequest } from "../model";
import { type OpenTerminalRequest, COMMAND_TEXT_LIMIT, cleanSessionName, typedCommandProblem } from "../terminal";
import type { MergeRequest } from "../timber-merge";
import type { RebaseRequest } from "../timber-rebase";
import { type HeaderTarget, type SetWorktreeTagRequest, type TagColor, isTagColor } from "../worktree-tags";
import { isWorkflowName } from "../workflows";

/**
 * Reads what a phone sent for the calls of issue 455: startable agents, the
 * setup wait rule, a worktree's head subject, a new worktree, its tag, a
 * terminal (since issue 950 also a saved multiplexer or a typed command), a
 * rebase, and a pull request. Each must be exactly the request
 * the window sends, with the fields a phone never fills fixed to the values
 * it may send: a key that is not named here is refused, so a field added to
 * a request later is refused until it is read here. The main process then
 * checks the request again as it does for the window (the repository and
 * worktree are listed). Pure; a bad shape throws an Error, which the bridge
 * answers as an error without calling the handler.
 */

/** The longest a name, title, or base may be, in UTF-16 code units. */
export const MAX_NAME_LENGTH = 1000;
/** The longest a pull request's description may be. Well inside one bridge message. */
export const MAX_BODY_LENGTH = 16000;
/** The longest command line a phone may say it showed. */
export const MAX_COMMAND_LENGTH = 16000;
/** The longest path a phone may name. */
export const MAX_PATH_LENGTH = 4096;

/** The size a phone's terminal starts at: it never sizes a terminal, and draws at whatever the desktop reports. */
export const PHONE_COLS = 80;
export const PHONE_ROWS = 24;

/** Refuses a record that holds a key outside `allowed`. */
export function only(record: Record<string, unknown>, allowed: readonly string[], what: string): void {
	const extra = Object.keys(record).find(key => !allowed.includes(key));
	if (extra !== undefined) throw new Error(`A phone may not send ${extra} with ${what}.`);
}

export function asRecord(params: unknown, what: string): Record<string, unknown> {
	if (!isRecord(params)) throw new Error(`The request for ${what} needs its fields.`);
	return params;
}

/** A non-empty text of at most `limit` code units. */
export function limited(record: Record<string, unknown>, key: string, limit: number): string {
	const value = text(record, key);
	if (value.trim() === "") throw new Error(`The request needs ${key} as text that is not empty.`);
	if (value.length > limit) throw new Error(`The request needs ${key} of at most ${limit} characters.`);
	return value;
}

/** A path of at most `MAX_PATH_LENGTH` code units. */
export const path = (record: Record<string, unknown>, key: string): string => limited(record, key, MAX_PATH_LENGTH);

/** The path of a repository, as readSetupWait takes it. */
export function readRepositoryParam(params: unknown): string {
	if (typeof params !== "string" || params === "") throw new Error("The request needs the repository's path.");
	if (params.length > MAX_PATH_LENGTH) throw new Error(`The request needs a path of at most ${MAX_PATH_LENGTH} characters.`);
	return params;
}

/** A session's new name (issue 1493): its id, and a name `cleanSessionName` leaves something of. Throws when it is not exactly that. */
export function readRenameTerminalParams(params: unknown): { id: string; name: string } {
	const record = asRecord(params, "a session's name");
	only(record, ["id", "name"], "a session's name");
	const name = limited(record, "name", MAX_NAME_LENGTH);
	if (cleanSessionName(name) === null) throw new Error("The request needs name as text that is not empty.");
	return { id: path(record, "id"), name };
}

/** The head subject read of one worktree. Throws when it is not exactly that. */
export function readHeadSubjectParams(params: unknown): HeadSubjectRequest {
	const record = asRecord(params, "a head subject");
	only(record, ["repository", "worktree"], "a head subject");
	return { repository: path(record, "repository"), worktree: path(record, "worktree") };
}

/** The named workflow a request may carry, left out for none. Timber's own rule for names, so it never reads as an option. */
function workflowOf(record: Record<string, unknown>): { workflow?: string } {
	if (!Object.hasOwn(record, "workflow")) return {};
	const { workflow } = record;
	if (!isWorkflowName(workflow) || workflow.length > MAX_NAME_LENGTH) throw new Error("The request needs workflow as the name of a workflow.");
	return { workflow };
}

/**
 * A base in the form the window sends it: null for Timber's own choice, or any text that is not blank (issue 820). It is
 * not held to the listed branches, since the window takes a typed ref or a full commit hash too, and Timber judges it.
 */
function baseOf(record: Record<string, unknown>, key: string): string | null {
	return record[key] === null ? null : limited(record, key, MAX_NAME_LENGTH);
}

/**
 * A new worktree from a name, on Timber's base or the one named, with a workflow or none, and no assignment or closed issue. A branch is
 * taken only beside a whole issue selector, as the window sends a picked issue's (issue 1469). Throws when it is not exactly that.
 */
export function readNewWorktreeParams(params: unknown): NewWorktreeRequest {
	const record = asRecord(params, "a new worktree");
	only(record, ["repository", "name", "base", "workflow", "branch"], "a new worktree");
	const name = limited(record, "name", MAX_NAME_LENGTH);
	return { repository: path(record, "repository"), name, base: baseOf(record, "base"), ...workflowOf(record), ...issueBranchOf(record, name) };
}

/** The branch for the issue `name` selects, left out for Timber's. A leading dash could read as an option. */
function issueBranchOf(record: Record<string, unknown>, name: string): { branch?: string } {
	if (!Object.hasOwn(record, "branch")) return {};
	const branch = limited(record, "branch", MAX_NAME_LENGTH);
	if (branch.startsWith("-") || !isIssueLinkSelector(name)) throw new Error("A phone may send branch only as a branch name, with an issue as the name.");
	return { branch };
}

/** The tracker a phone names: one the app knows. */
export function trackerOf(record: Record<string, unknown>): IssueTracker {
	const { tracker } = record;
	if (typeof tracker !== "string" || !(ISSUE_TRACKERS as readonly string[]).includes(tracker)) throw new Error("The request needs tracker as github, jira, or linear.");
	return tracker as IssueTracker;
}

/**
 * One list of a tracker's issues, as the issues board reads it (issue 919): any of its four lists, and on Open issues one
 * label the tracker takes. No board filter, saved filter, or milestone, which the phone does not offer. Throws when it is
 * not exactly that.
 */
export function readIssueListParams(params: unknown): IssueListRequest {
	const record = asRecord(params, "an issue list");
	only(record, ["repository", "tracker", "list", "label"], "an issue list");
	const { list, label } = record;
	if (typeof list !== "string" || !(ISSUE_LISTS as readonly string[]).includes(list)) throw new Error(`The request needs list as ${ISSUE_LISTS.join(", ")}.`);
	const request: IssueListRequest = { repository: path(record, "repository"), tracker: trackerOf(record), list: list as IssueListRequest["list"] };
	if (!Object.hasOwn(record, "label")) return request;
	if (list !== "open") throw new Error("A phone asks for a label only with the open issues.");
	if (!isLabelName(label) || !canAskForLabel(request.tracker, label)) throw new Error("The request needs label as a name the tracker takes.");
	return { ...request, label };
}

/** Which moves Timber makes for a tracker's issues in a repository. Throws when it is not exactly that. */
export function readMoveSupportParams(params: unknown): { repository: string; tracker: IssueTracker } {
	const record = asRecord(params, "which moves Timber makes");
	only(record, ["repository", "tracker"], "which moves Timber makes");
	return { repository: path(record, "repository"), tracker: trackerOf(record) };
}

/** What a phone may change of an issue: its status, with the tracker always named. */
export type PhoneIssueMove = { repository: string; key: string; update: IssueUpdate & { tracker: IssueTracker; status: string; anyDirection: boolean } };

/**
 * Moving one issue to another status (issue 919), as the issues board asks for it: never a comment, a label, an
 * assignee, a field, or closing. Throws when it is not exactly that.
 */
export function readIssueMoveParams(params: unknown): PhoneIssueMove {
	const record = asRecord(params, "an issue's status");
	only(record, ["repository", "key", "update"], "an issue's status");
	const update = asRecord(record.update, "an issue's status");
	only(update, ["tracker", "status", "anyDirection"], "an issue's status");
	const tracker = trackerOf(update);
	const key = limited(record, "key", MAX_NAME_LENGTH);
	if (!isIssueKeyOf(tracker, key)) throw new Error("The request needs key in the shape of that tracker's issue keys.");
	const { status, anyDirection } = update;
	// A status name has the limits of a label's: at most 100 characters, with none that break a line.
	if (!isLabelName(status)) throw new Error("The request needs status as a name of at most 100 characters.");
	if (typeof anyDirection !== "boolean") throw new Error("The request needs anyDirection as true or false.");
	return { repository: path(record, "repository"), key, update: { tracker, status, anyDirection } };
}

/** A search of one tracker's issues for typed text of 1 to SEARCH_TEXT_LIMIT characters. Throws when it is not exactly that. */
export function readIssueSearchParams(params: unknown): IssueSearchRequest {
	const record = asRecord(params, "an issue search");
	only(record, ["repository", "tracker", "text"], "an issue search");
	const text = limited(record, "text", Number.MAX_SAFE_INTEGER);
	if (Array.from(text).length > SEARCH_TEXT_LIMIT) throw new Error(`The request needs text of at most ${SEARCH_TEXT_LIMIT} characters.`);
	return { repository: path(record, "repository"), tracker: trackerOf(record), text };
}

/** Opening an existing branch: the repository and the branch as listed, with a workflow or none, and no base or issue. Throws when it is not exactly that. */
export function readOpenWorktreeParams(params: unknown): OpenWorktreeRequest {
	const record = asRecord(params, "an open worktree");
	only(record, ["repository", "selector", "workflow"], "an open worktree");
	return { repository: path(record, "repository"), selector: limited(record, "selector", MAX_NAME_LENGTH), ...workflowOf(record) };
}

/** A tag for a worktree. Throws when it is not exactly that. */
export function readWorktreeTagParams(params: unknown): SetWorktreeTagRequest {
	const record = asRecord(params, "a tag");
	only(record, ["repository", "worktree", "tag"], "a tag");
	return { repository: path(record, "repository"), worktree: path(record, "worktree"), tag: limited(record, "tag", MAX_NAME_LENGTH) };
}

/** What a phone sends to color a header: the repository or group, and a color or null for none. Never an arena's header (issue 891), which the phone does not show. */
export interface HeaderColorRequest {
	target: Extract<HeaderTarget, { kind: "repository" | "group" }>;
	color: TagColor | null;
}

/**
 * A color for a repository's or group's header (issue 912): exactly a target and a color, the target exactly a
 * repository by its path or a group by its id, and the color one of the five theme colors, a custom `#rrggbb`, or
 * null for none. Throws when it is not exactly that.
 */
export function readHeaderColorParams(params: unknown): HeaderColorRequest {
	const record = asRecord(params, "a header color");
	only(record, ["target", "color"], "a header color");
	const target = asRecord(record.target, "a header color's target");
	const color = record.color;
	if (color !== null && !isTagColor(color)) throw new Error("The request needs color as one of the theme colors, a custom color like #12ab34, or null.");
	if (target.kind === "repository") {
		only(target, ["kind", "path"], "a header color's target");
		return { target: { kind: "repository", path: path(target, "path") }, color };
	}
	if (target.kind === "group") {
		only(target, ["kind", "id"], "a header color's target");
		return { target: { kind: "group", id: limited(target, "id", MAX_NAME_LENGTH) }, color };
	}
	throw new Error("The request needs target as a repository or a group.");
}

/** What a phone may start in place of a plain shell: at most one of these, each read by its own rule. */
const STARTS = ["agent", "multiplexer", "timberWorktreeSetup", "workflowAgent", "command", "orchestrator"] as const;

/**
 * A shell, one saved agent, one saved multiplexer (issue 950), the
 * worktree's setup scripts (with a workflow's or without), a workflow's agent
 * (issue 918), a typed command (issue 950), or the orchestrator with its plan
 * (issue 1243), at the size a phone starts a terminal. Never more than one of them, and never an arena attempt, an agent
 * in place of a workflow's, a prompt for one, a resumed or restored session,
 * a name, or a review. A typed command is one line with no tab, at
 * most COMMAND_TEXT_LIMIT characters, as the main process checks it again.
 */
export function readOpenTerminalParams(params: unknown): OpenTerminalRequest {
	const record = asRecord(params, "a terminal");
	only(record, ["repository", "worktree", "cols", "rows", ...STARTS], "a terminal");
	if (record.cols !== PHONE_COLS || record.rows !== PHONE_ROWS) throw new Error(`A phone starts a terminal at ${PHONE_COLS} by ${PHONE_ROWS}.`);
	const request: OpenTerminalRequest = { repository: path(record, "repository"), worktree: path(record, "worktree"), cols: PHONE_COLS, rows: PHONE_ROWS };
	const asked = STARTS.filter(key => Object.hasOwn(record, key));
	if (asked.length > 1) throw new Error("A phone starts one of an agent, a multiplexer, setup, a workflow's agent, a command, or the orchestrator, not more.");
	if (asked[0] === "agent") request.agent = limited(record, "agent", MAX_NAME_LENGTH);
	if (asked[0] === "multiplexer") request.multiplexer = limited(record, "multiplexer", MAX_NAME_LENGTH);
	if (asked[0] === "timberWorktreeSetup") request.timberWorktreeSetup = setupOf(record.timberWorktreeSetup);
	if (asked[0] === "workflowAgent") request.workflowAgent = workflowAgentOf(record.workflowAgent);
	if (asked[0] === "command") {
		const problem = typedCommandProblem(record.command);
		if (problem !== null) throw new Error(`The request needs command as one line of text, at most ${COMMAND_TEXT_LIMIT} characters: ${problem}`);
		request.command = record.command as string;
	}
	if (asked[0] === "orchestrator") request.orchestrator = orchestratorOf(record.orchestrator);
	return request;
}

/** The orchestrator with a plan, and the agent and command the phone showed, which the desktop compares. It starts with no plan only at the desktop. */
function orchestratorOf(value: unknown): NonNullable<OpenTerminalRequest["orchestrator"]> {
	const start = asRecord(value, "the orchestrator");
	only(start, ["plan", "shown"], "the orchestrator");
	const read = readPlan(start.plan);
	if (!read.ok) throw new Error(read.message);
	const shown = asRecord(start.shown, "the orchestrator's agent");
	only(shown, ["agent", "command"], "the orchestrator's agent");
	return { plan: read.plan, shown: { agent: limited(shown, "agent", MAX_NAME_LENGTH), command: limited(shown, "command", MAX_COMMAND_LENGTH) } };
}

/** Setup with a workflow's scripts after the ordinary ones, or with none. */
function setupOf(value: unknown): { workflow?: string } {
	const setup = asRecord(value, "setup");
	only(setup, ["workflow"], "setup");
	return workflowOf(setup);
}

/**
 * A workflow's agent, with what the phone showed of it (`shown`): its command line, or null for a workflow that sets
 * none, and only then the saved agent to start.
 */
function workflowAgentOf(value: unknown): { workflow: string; agent?: string; shown: string | null } {
	const start = asRecord(value, "a workflow's agent");
	only(start, ["workflow", "agent", "shown"], "a workflow's agent");
	const { workflow } = workflowOf(start);
	if (workflow === undefined) throw new Error("The request needs workflow as the name of a workflow.");
	if (start.shown === null) return { workflow, agent: limited(start, "agent", MAX_NAME_LENGTH), shown: null };
	if (Object.hasOwn(start, "agent")) throw new Error("A phone names an agent only for a workflow shown to set none (shown: null).");
	return { workflow, shown: limited(start, "shown", MAX_COMMAND_LENGTH) };
}

/** A rebase onto the base named, or onto Timber's choice (null). Throws when it is not exactly that. */
export function readRebaseParams(params: unknown): RebaseRequest {
	return baseUpdateParams(params, "a rebase");
}

/** A merge of the base named, or of Timber's choice (null). Throws when it is not exactly that. */
export function readMergeParams(params: unknown): MergeRequest {
	return baseUpdateParams(params, "a merge");
}

function baseUpdateParams(params: unknown, what: "a rebase" | "a merge"): RebaseRequest {
	const record = asRecord(params, what);
	only(record, ["repository", "worktree", "onto"], what);
	return { repository: path(record, "repository"), worktree: path(record, "worktree"), onto: baseOf(record, "onto") };
}

/** A pull request with no reviewers. Throws when it is not exactly that. */
export function readPullRequestParams(params: unknown): CreatePullRequestRequest {
	const record = asRecord(params, "a pull request");
	only(record, ["repository", "worktree", "title", "body", "base", "draft", "reviewers"], "a pull request");
	const title = text(record, "title");
	const body = text(record, "body");
	if (title.length > MAX_NAME_LENGTH) throw new Error(`The request needs title of at most ${MAX_NAME_LENGTH} characters.`);
	if (body.length > MAX_BODY_LENGTH) throw new Error(`The request needs body of at most ${MAX_BODY_LENGTH} characters.`);
	const base = record.base;
	if (base !== null && (typeof base !== "string" || base.length > MAX_NAME_LENGTH)) throw new Error(`The request needs base as text of at most ${MAX_NAME_LENGTH} characters, or null.`);
	if (typeof record.draft !== "boolean") throw new Error("The request needs draft as true or false.");
	if (!Array.isArray(record.reviewers) || record.reviewers.length !== 0) throw new Error("A phone asks for no reviewers (reviewers: []).");
	return { repository: path(record, "repository"), worktree: path(record, "worktree"), title, body, base, draft: record.draft, reviewers: [] };
}
