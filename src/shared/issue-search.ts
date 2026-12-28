import { type Issue, readIssueValue } from "./issues";
import { type IssueMilestoneField, readIssueMilestone } from "./issue-milestone";
import { isHttpsLink } from "./timber-ls";
import type { IssueTracker } from "./model";
import { describeExit, displayText, failureText, type Fields, isFields, openRecord } from "./timber-record";

/**
 * Searching a tracker's issues with `timber __app-issues search`, version 1
 * of Timber's issue list record (docs/ide-contract.md in the Timber
 * repository), for suggestions while a worktree's name is typed. Pure: the
 * main process runs Timber and hands the output here (see
 * src/bun/issue-search.ts).
 *
 * Timber reads the tracker with its own login, so the app never holds a
 * token. It matches the text itself: key prefixes and title words.
 */
export const APP_ISSUES_COMMAND = "timber __app-issues";
export const SUPPORTED_APP_ISSUES_SCHEMA_VERSION = 1;
/** Timber takes at most this many characters of search text. */
export const SEARCH_TEXT_LIMIT = 200;
/** How many suggestions are asked for. Timber's own default for a search. */
export const SEARCH_LIMIT = 10;

/** The search command's arguments. The text is one argument after `--`, so it is never read as an option. */
export function issueSearchArguments(tracker: IssueTracker, text: string, limit: number = SEARCH_LIMIT): string[] {
	return ["__app-issues", "search", "--tracker", tracker, "--limit", String(limit), "--", text];
}

/**
 * Why Timber could not search.
 * - `offline`: the tracker could not be reached, or did not answer in time.
 * - `sign-in-needed`: no usable login, a rejected one, or, for Jira, no configured site.
 * - `not-configured`: a setting the search needs is missing.
 * - `not-found`: the configured project or team does not exist, or is hidden from this login.
 * - `forbidden`: the login may not read the issues.
 * - `failed`: anything else, such as a rate limit.
 */
export type IssueSearchFailureReason = "offline" | "sign-in-needed" | "not-configured" | "not-found" | "forbidden" | "failed";

/**
 * An open pull request the tracker itself links to an issue, as Timber
 * lists it. `branch` is the pull request's head branch, untrusted text from
 * the tracker: it is passed to Timber as one argument after `--`, and shown
 * through `displayText`. `fromFork` and `draft` are null when the tracker
 * cannot tell.
 */
export interface LinkedPullRequest {
	number: number;
	url: string;
	branch: string;
	fromFork: boolean | null;
	draft: boolean | null;
}

/**
 * An open issue the tracker links as blocking a listed one. `key` is a
 * GitHub number without `#`, or a Jira or Linear key; on GitHub the `url`
 * says which repository holds it. All three are untrusted text from the
 * tracker, shown through `displayText`.
 */
export interface Blocker {
	key: string;
	title: string;
	url: string;
}

/**
 * One issue Timber found, the worktree already linked to it, if any, and the
 * open pull requests the tracker links to it. `pullRequests` is null when
 * they could not be read, including from a Timber older than the field.
 * `assignedToMe` says whether the issue is assigned to the signed-in
 * account of its tracker: false also when it is unassigned, null when
 * Timber could not tell or is older than the field.
 *
 * `blockedBy` holds the open issues the tracker links as blocking it, `[]`
 * when none, null when the links could not be read. `blocked` is true when
 * an open issue blocks it or it has a label named `blocked`, false when
 * neither, and null when Timber could not tell or is older than the field.
 * So `blocked: true` with no blocker listed means the label.
 *
 * `labels` holds the tracker's label names in its order, `[]` when the
 * issue has none, null when they could not be read or Timber is older than
 * the field. `projectStatus` is the Status option of the issue's item in
 * the GitHub Project `[github].project` names, set only on a GitHub sprint
 * read from a Project iteration (null for an item with no Status), and
 * null on every other list and tracker. Both are tracker text, made safe
 * to show with `displayText`.
 *
 * `milestone` is its GitHub milestone, Jira fix version, or Linear project
 * (./issue-milestones.ts): `"none"` when Timber says it has none, null when
 * Timber is older than the field.
 *
 * `priority` is the tracker's priority name as `--priority` takes it back
 * (issue 634): null when the issue has none, Timber could not read it, or
 * the name is not safe to show as given; left out when Timber is older
 * than the field.
 *
 * `generatedBranch` is the record's `branch`: the name `timber new
 * <tracker>:<key>` would generate for the issue, a prediction to fill a name
 * field with. Null when Timber would ask first or cannot say, and when it is
 * older than the field. The app never makes this name itself. It is not
 * called `branch` here because a task with a `branch` is a quick fix
 * (`isFix` in ./dispatch.ts), and issues are passed where tasks are.
 */
export interface SuggestedIssue extends Issue {
	worktree: { path: string; branch: string | null } | null;
	pullRequests: LinkedPullRequest[] | null;
	assignedToMe: boolean | null;
	blockedBy: Blocker[] | null;
	blocked: boolean | null;
	labels: string[] | null;
	projectStatus: string | null;
	milestone: IssueMilestoneField;
	priority?: string | null;
	generatedBranch: string | null;
}

/** Words of a text as Timber matches them: letters and digits, in lower case. */
export const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word !== "");

/**
 * How an issue matches typed text, roughly as Timber's search matches it:
 * "key" when its key starts with the text (a leading `#` left out), "title"
 * when its title holds every word of the text, case ignored, or null.
 */
export function issueMatch(issue: Pick<Issue, "key" | "title">, text: string): "key" | "title" | null {
	const typed = text.trim().replace(/^#/, "").toLowerCase();
	if (typed !== "" && issue.key.toLowerCase().startsWith(typed)) return "key";
	const words = wordsOf(text);
	const title = issue.title.toLowerCase();
	return words.length > 0 && words.every(word => title.includes(word)) ? "title" : null;
}

/** What to search: a repository in the app's list, by its primary checkout, one tracker, and the typed text. */
export interface IssueSearchRequest {
	repository: string;
	tracker: IssueTracker;
	text: string;
}

/** What Timber answered, or why there is no answer. */
export type IssueSearchResult =
	/** `truncated` is true when the tracker had more matches, or, on GitHub, more open issues than Timber searched. */
	| { ok: true; outcome: "found"; issues: SuggestedIssue[]; truncated: boolean }
	| { ok: true; outcome: "failed"; reason: IssueSearchFailureReason; diagnostic: string }
	/** The Timber found has no `__app-issues`. It is on Timber's main branch and in no release yet. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

const REASONS: readonly IssueSearchFailureReason[] = ["offline", "sign-in-needed", "not-configured", "not-found", "forbidden", "failed"];
const DIAGNOSTIC_LIMIT = 300;
/** A Timber without the command exits with 1, prints nothing, and says so on standard error. */
const UNKNOWN_TO_TIMBER = /^error: unknown command '__app-issues'/m;

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);
const failed = (message: string): IssueSearchResult => ({ ok: false, unsupported: false, message });
const unreadable = (detail: string) => failed(`${APP_ISSUES_COMMAND} did not answer with a record this app can read: ${detail}.`);

/** Git allows no control character in a branch name, and no tracker branch is longer than this. */
const BRANCH_LIMIT = 255;
const CONTROL = /[\u0000-\u001f\u007f]/;
/** A branch name that can be one argument: not blank, not too long, no control character. */
const isBranchText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= BRANCH_LIMIT && !CONTROL.test(value);
const optionalFlag = (value: unknown): value is boolean | null => value === null || typeof value === "boolean";

function readLinkedPullRequest(value: unknown): LinkedPullRequest | null {
	if (!isFields(value)) return null;
	const { number, url, branch, fromFork, draft } = value;
	if (typeof number !== "number" || !Number.isSafeInteger(number) || number <= 0) return null;
	if (typeof url !== "string" || !isHttpsLink(url)) return null;
	if (!isBranchText(branch)) return null;
	if (!optionalFlag(fromFork) || !optionalFlag(draft)) return null;
	return { number, url, branch, fromFork, draft };
}

function readBlocker(value: unknown): Blocker | null {
	if (!isFields(value)) return null;
	const { key, title, url } = value;
	if (typeof key !== "string" || key.trim() === "" || typeof title !== "string") return null;
	if (typeof url !== "string" || !isHttpsLink(url)) return null;
	return { key, title, url };
}

/** Timber takes label and status names of at most 100 characters. */
const NAME_LIMIT = 100;

/** A label or status name, made safe to show. Null when it is not text, or blank. */
function readName(value: unknown): string | null {
	return typeof value === "string" && value.trim() !== "" ? displayText(value, NAME_LIMIT) : null;
}

/** A listed issue's priority, kept exactly as Timber gave it, since `--priority` matches the name; undefined when the record has no such field. */
function readListedPriority(value: unknown): string | null | undefined {
	if (value === undefined) return undefined;
	const name = isFields(value) ? value.name : undefined;
	return typeof name === "string" && name.trim() !== "" && displayText(name, NAME_LIMIT) === name ? name : null;
}

/**
 * A list of links read leniently, as the pull requests and the blockers
 * are: Timber never fails a list over its links and an older Timber leaves
 * the field out, so a field that is missing or cannot be read leaves only
 * this issue without links, never the list unread. Within the field it is
 * strict: one entry that cannot be read makes the whole field null, never a
 * partial list.
 */
function readLinks<Link>(value: unknown, readOne: (entry: unknown) => Link | null): Link[] | null {
	if (!Array.isArray(value)) return null;
	const read = value.map(readOne);
	return read.some(entry => entry === null) ? null : read as Link[];
}

/** Null when the value is not one listed issue. Shared with the board's lists (./issue-lists.ts). */
export function readListedIssue(value: unknown): SuggestedIssue | null {
	const issue = readIssueValue(value);
	if (issue === null || !isFields(value)) return null;
	const { worktree } = value;
	const priority = readListedPriority(value.priority);
	// Additive like the links: missing or unreadable is unknown, never a list that cannot be read.
	const additive = {
		pullRequests: readLinks(value.pullRequests, readLinkedPullRequest),
		assignedToMe: typeof value.assignedToMe === "boolean" ? value.assignedToMe : null,
		blockedBy: readLinks(value.blockedBy, readBlocker),
		blocked: typeof value.blocked === "boolean" ? value.blocked : null,
		labels: readLinks(value.labels, readName),
		projectStatus: readName(value.projectStatus),
		milestone: readIssueMilestone(value.milestone),
		...(priority === undefined ? {} : { priority }),
		// It becomes the value of `--branch`, where a leading dash would read as an option.
		generatedBranch: isBranchText(value.branch) && !value.branch.startsWith("-") ? value.branch : null,
	};
	if (worktree === null) return { ...issue, worktree: null, ...additive };
	if (!isFields(worktree) || typeof worktree.path !== "string" || worktree.path === "") return null;
	if (worktree.branch !== null && typeof worktree.branch !== "string") return null;
	return { ...issue, worktree: { path: worktree.path, branch: worktree.branch }, ...additive };
}

/** A run of `timber __app-issues` that cannot be read, said as every reader of its records says it. */
export type IssuesRecordFailure = { ok: false; unsupported: true; message: string } | { ok: false; unsupported: false; message: string };

/**
 * The record one run of `timber __app-issues` printed, or why there is
 * none. A Timber without the command is `unsupported`, said with
 * `unsupportedMessage`. Shared with the board's lists (./issue-lists.ts).
 */
export function openIssuesRecord(stdout: string, stderr: string, exitCode: number | null, unsupportedMessage: string): { ok: true; record: Fields } | IssuesRecordFailure {
	if (exitCode === 1 && stdout.trim() === "" && UNKNOWN_TO_TIMBER.test(stderr)) return { ok: false, unsupported: true, message: unsupportedMessage };
	const opened = openRecord(stdout, stderr, exitCode, APP_ISSUES_COMMAND, SUPPORTED_APP_ISSUES_SCHEMA_VERSION);
	if (opened.ok) return opened;
	const message = "message" in opened ? opened.message : `${APP_ISSUES_COMMAND} did not answer with a record this app can read: ${opened.detail}.`;
	return { ok: false, unsupported: false, message };
}

/**
 * Read what one run of `timber __app-issues search --tracker <tracker>`
 * printed. `exitCode` is that process's, or null when it did not exit by
 * itself.
 *
 * Timber exits with 0 for found or none and with 1 for failed, printing its
 * record either way. An answer is accepted only when it is one version 1
 * search record for the tracker asked about, whose outcome, fields, and exit
 * code agree, with every issue readable. Anything else is a failure, never a
 * guess.
 */
export function readIssueSearchRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker): IssueSearchResult {
	const opened = openIssuesRecord(stdout, stderr, exitCode, `This Timber has no ${APP_ISSUES_COMMAND}. Issue suggestions need a Timber built from its main branch.`);
	if (!opened.ok) return opened;
	const { record } = opened;
	const { query, outcome, issues, truncated } = record;
	if (query !== "search") return unreadable("it is not a search");
	if (record.tracker !== tracker) return unreadable("it is about another tracker");
	if (!Array.isArray(issues) || typeof truncated !== "boolean") return unreadable("its issues cannot be read");

	if (outcome === "found" || outcome === "none") return readFoundSearch(record, issues, truncated, exitCode);
	if (outcome === "failed") return readFailedSearch(record, issues, exitCode);
	return unreadable("its outcome is not one this app knows");
}

/** A found or none search record: every issue in it, read. */
function readFoundSearch(record: Fields, issues: unknown[], truncated: boolean, exitCode: number | null): IssueSearchResult {
	if (exitCode !== 0) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	if (record.reason !== null || record.diagnostic !== null) return unreadable("its fields do not match its outcome");
	const read = issues.map(readListedIssue);
	if (read.some(issue => issue === null)) return unreadable("an issue in it cannot be read");
	return { ok: true, outcome: "found", issues: read as SuggestedIssue[], truncated };
}

/** A failed search record's reason and diagnostic. */
function readFailedSearch(record: Fields, issues: unknown[], exitCode: number | null): IssueSearchResult {
	const { reason, diagnostic } = record;
	if (exitCode !== 1) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	if (issues.length !== 0 || !oneOf(REASONS, reason) || typeof diagnostic !== "string") return unreadable("its fields do not match its outcome");
	return { ok: true, outcome: "failed", reason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as issueSearchFailed };
